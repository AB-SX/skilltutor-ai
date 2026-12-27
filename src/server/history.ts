import { randomUUID } from "node:crypto";
import type { FastifyInstance } from "fastify";
import { historyCommand, learnerKey } from "./quota.js";

type Turn = { user: string; reply: string; host: string; at: number };
type Thread = {
  id: string; skill: string; lessonId?: string; language: string; host: string;
  updated: number; title: string; turns: Turn[]; revision: string;
};
type Request = {
  saveHistory?: boolean; revision?: string; sessionId?: string; skill: string;
  lessonId?: string; language?: string; host?: string;
};
const validId = (id: unknown): id is string => typeof id === "string" && /^[a-zA-Z0-9_-]{8,64}$/.test(id);
const index = () => "skilltutor:history:{" + learnerKey() + "}";
const ttl = 30 * 86400;

// One expiring key per conversation. Keep the index bounded and compare revisions
// atomically so an old tab cannot overwrite a newer turn or restore a deleted chat.
const update = `
local key = KEYS[1] .. ':' .. ARGV[1]
local old = redis.call('GET', key)
if (old and cjson.decode(old).revision or '') ~= ARGV[2] then return 0 end
redis.call('SET', key, ARGV[3], 'EXAT', ARGV[4])
redis.call('ZADD', KEYS[1], ARGV[5], ARGV[1])
redis.call('EXPIRE', KEYS[1], ARGV[6])
for _,id in ipairs(redis.call('ZRANGE',KEYS[1],0,-31)) do
  redis.call('DEL',KEYS[1] .. ':' .. id)
  redis.call('ZREM',KEYS[1],id)
end
return 1`;
const list = `
local rows = {}
for _,id in ipairs(redis.call('ZREVRANGE',KEYS[1],0,29)) do
  local value = redis.call('GET',KEYS[1] .. ':' .. id)
  if value then
    local row = cjson.decode(value)
    row.turns = nil
    table.insert(rows,cjson.encode(row))
  end
end
return rows`;
const remove = `
local ids = ARGV[1] == '' and redis.call('ZRANGE',KEYS[1],0,-1) or {ARGV[1]}
for _,id in ipairs(ids) do
  redis.call('DEL',KEYS[1] .. ':' .. id)
  redis.call('ZREM',KEYS[1],id)
end
return 1`;

async function read(id: string): Promise<Thread | null> {
  const raw = await historyCommand("GET", index() + ":" + id);
  return raw === null ? null : JSON.parse(String(raw));
}
async function write(row: Thread, expected: string) {
  return await historyCommand("EVAL", update, 1, index(), row.id, expected, JSON.stringify(row),
    Math.ceil(row.updated / 1000) + ttl, row.updated, ttl + 1) === 1;
}

export async function savedReply(id: string, revision: string) {
  if (!validId(id)) return;
  const row = await read(id);
  if (row?.revision === revision) return {text:row.turns.at(-1)?.reply, language:row.language};
}

export async function savedChat(body: Request) {
  const id = body.sessionId;
  if (!validId(id)) return null;
  const row = body.revision ? await read(id) : null;
  if (body.revision && (!row || row.revision !== body.revision || row.skill !== body.skill)) return null;
  return {
    messages: (row?.turns ?? []).slice(-3).flatMap(t => [
      {role: "user" as const, content: t.user}, {role: "assistant" as const, content: t.reply}
    ]),
    async append(user: string, reply: string) {
      const updated = Date.now(), revision = randomUUID();
      const host = body.host === "rohan" ? "rohan" : "asha";
      const turns = [...(row?.turns ?? []), {user, reply, host, at: updated}].slice(-50);
      while (turns.length > 1 && Buffer.byteLength(JSON.stringify(turns)) > 120000) turns.shift();
      const language = typeof body.language === "string" && /^(en|hi|bn|ta|te|mr|kn)$/.test(body.language) ? body.language : "en";
      const next = {id, skill: body.skill, lessonId: body.lessonId, language,
        host, updated, revision, turns,
        title: row?.title ?? Array.from(user.trim()).slice(0,64).join("")};
      try {
        if (await write(next, row?.revision ?? "")) return {revision};
      } catch { /* Deliver the tutor response even if persistence failed. */ }
      return {historyError:true};
    }
  };
}

export function historyRoutes(app: FastifyInstance) {
  app.get("/api/history", async (_req, reply) => {
    try {
      const rows = await historyCommand("EVAL", list, 1, index()) as string[];
      return rows.map(r => JSON.parse(r));
    } catch { return reply.code(503).send({error:"history_unavailable"}); }
  });
  app.post<{Body:{action:string; id?:string; title?:string}}>("/api/history", {bodyLimit:2048}, async (req, reply) => {
    const {action,id,title} = req.body ?? {};
    if (!req.headers["content-type"]?.startsWith("application/json") ||
        (action !== "clear" && !validId(id))) return reply.code(400).send({error:"invalid_history"});
    try {
      if (action === "clear" || action === "delete") {
        await historyCommand("EVAL", remove, 1, index(), action === "clear" ? "" : id!);
        return {ok:true};
      }
      const row = await read(id!);
      if (!row) return reply.code(404).send({error:"history_missing"});
      if (action === "open") return row;
      if (action === "rename" && typeof title === "string" && title.trim() && title.length <= 80) {
        const next = {...row, title:title.trim(), revision:randomUUID()};
        if (await write(next, row.revision)) return {revision:next.revision};
        return reply.code(409).send({error:"history_changed"});
      }
      return reply.code(400).send({error:"invalid_history"});
    } catch { return reply.code(503).send({error:"history_unavailable"}); }
  });
}
