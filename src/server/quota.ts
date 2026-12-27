import "./env.js";
import { AsyncLocalStorage } from "node:async_hooks";
import { createHmac, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { FastifyInstance } from "fastify";

const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
const shared = Boolean(url || token || process.env.VERCEL || process.env.NODE_ENV === "production");
const key = process.env.QUOTA_SECRET || process.env.SARVAM_API_KEY || token || randomUUID();
const sign = (s: string) => createHmac("sha256", key).update("skilltutor:" + s).digest("hex");
const context = new AsyncLocalStorage<{ user: string; network: string }>();
const unit = 1_000_000; // integer millionths of a rupee
const tz = process.env.SPEND_TZ || "Asia/Kolkata";
const calendar = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" });

export function period(now = Date.now()) {
  const day = calendar.format(now);
  // Find the first second of the next local day, including across DST changes.
  let lo = Math.floor(now / 1000), hi = lo + 36 * 3600;
  while (hi - lo > 1) {
    const mid = Math.floor((lo + hi) / 2);
    if (calendar.format(mid * 1000) === day) lo = mid;
    else hi = mid;
  }
  return { day, end: hi, resetAt: new Date(hi * 1000).toISOString(), timeZone: tz };
}

export class QuotaError extends Error {
  constructor(readonly code: string, readonly resetAt?: string) { super(code); }
  details() { return { error: this.code, resetAt: this.resetAt, timeZone: tz }; }
}
const unavailable = () => new QuotaError("quota_unavailable");

export function registerQuota(app: FastifyInstance) {
  app.addHook("onRequest", (req, reply, done) => {
    reply.header("Cache-Control", "private, no-store");
    const cookie = req.headers.cookie?.match(/(?:^|;\s*)st_learner=([a-f0-9-]{36})\.([a-f0-9]{64})(?:;|$)/);
    const valid = cookie && sign("id:" + cookie[1]) === cookie[2];
    const id = valid ? cookie[1] : randomUUID();
    if (!valid || req.url.startsWith("/api/history") || req.url.startsWith("/api/tutor")) {
      const secure = process.env.VERCEL || req.protocol === "https" ? "; Secure" : "";
      reply.header("Set-Cookie", "st_learner=" + id + "." + sign("id:" + id) +
        "; Path=/api; HttpOnly; SameSite=Lax; Max-Age=2592000" + secure);
    }
    // Never trust a client-supplied chat/session ID for billing. Vercel overwrites x-real-ip.
    const ip = process.env.VERCEL ? req.headers["x-real-ip"] || req.ip : req.ip;
    context.run({ user: id, network: String(ip) }, done);
  });
  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof QuotaError) return reply.code(503).send(err.details());
    throw err;
  });
}

function limit(value: string | undefined, fallback: number) {
  const n = Math.floor(Number(value ?? fallback) * unit);
  if (!Number.isSafeInteger(n) || n < 0) throw unavailable();
  return n;
}

// A single Lua call tests every limit and debits all counters together. Reservations
// stay charged on an ambiguous timeout. Refunds use the original day and identity.
const script = `
local amount = tonumber(ARGV[1])
local values = {}
for i=1,3 do
  local current = tonumber(redis.call('HGET', KEYS[1], ARGV[i+2]) or '0')
  values[i] = current + amount
  if ARGV[9] == 'reserve' and amount > 0 and values[i] > tonumber(ARGV[i+5]) then return {i} end
  if values[i] < 0 then return {4} end
end
if amount ~= 0 then
  redis.call('HSET', KEYS[1], ARGV[3], values[1], ARGV[4], values[2], ARGV[5], values[3])
  redis.call('EXPIREAT', KEYS[1], ARGV[2])
end
return {0, values[1], values[2], values[3]}`;

const file = process.env.SPEND_FILE || "data/spend.json";
function local(day: string, fields: string[], caps: number[], amount: number, reserve: boolean) {
  const saved = existsSync(file) ? JSON.parse(readFileSync(file, "utf8")) : {};
  const counters: Record<string, number> = saved.day === day
    ? saved.counters ?? { total: Math.round((saved.spentInr || 0) * unit) } : {};
  const values = fields.map(f => (counters[f] ?? 0) + amount);
  const blocked = caps.findIndex((cap, i) => reserve && amount > 0 && values[i] > cap);
  if (blocked >= 0) return [blocked + 1];
  if (amount && values.every(n => n >= 0) && (!saved.day || saved.day <= day)) {
    fields.forEach((f, i) => { counters[f] = values[i]; });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ day, spentInr: values[0] / unit, counters }));
  }
  return [0, ...values];
}

function meter() {
  const { day, end, resetAt, timeZone } = period();
  const who = context.getStore();
  const fields = ["total", "u:" + sign(day + ":" + who?.user), "n:" + sign(day + ":" + who?.network)];
  const total = limit(process.env.DAILY_SPEND_LIMIT_INR, 50);
  const personal = who ? limit(process.env.USER_DAILY_LIMIT_INR, 15) : total;
  const network = who ? limit(process.env.NETWORK_DAILY_LIMIT_INR, 60) : total;
  const caps = [total, personal, network];
  async function adjust(amount: number, reserve = true) {
    let result: number[];
    try {
      if (shared) {
        if (!url?.startsWith("https://") || !token) throw unavailable();
        const res = await fetch(url, {
          method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify(["EVAL", script, 1, "skilltutor:inr:" + day, amount, end + 3600, ...fields, ...caps, reserve ? "reserve" : "settle"]),
          signal: AbortSignal.timeout(3500), redirect: "error",
        });
        if (!res.ok) throw unavailable();
        result = (await res.json() as { result: number[] }).result;
      } else result = local(day, fields, caps, amount, reserve);
      if (!Array.isArray(result) || !result.every(Number.isSafeInteger)) throw unavailable();
    } catch { throw unavailable(); }
    const [status, globalUsed, used, networkUsed] = result;
    if (status >= 1 && status <= 3) {
      throw new QuotaError(["", "daily_limit_reached", "user_limit_reached", "network_limit_reached"][status], resetAt);
    }
    if (status !== 0 || result.length !== 4) throw unavailable();
    return { day, resetAt, timeZone, spentInr: globalUsed / unit, userSpentInr: used / unit,
      userLimitInr: Math.min(personal, total, network) / unit,
      remainingInr: Math.max(0, Math.min(total-globalUsed, personal-used, network-networkUsed)) / unit,
      storage: shared ? "redis" : "local" };
  }
  return adjust;
}

export const getSpend = () => meter()(0);

export async function paid<T>(estimate: number, operation: () => Promise<T>, actual?: (data: T) => number) {
  const adjust = meter();
  const hold = Math.ceil(estimate * unit);
  if (!Number.isSafeInteger(hold) || hold <= 0) throw unavailable();
  await adjust(hold);
  let data: T;
  try { data = await operation(); }
  catch (err) {
    // A rejected request was not served. A timeout may have been billed.
    if (err instanceof Error && /^(llm|prism|sarvam|sarvam_stt)_4\d\d/.test(err.message)) {
      await adjust(-hold).catch(() => console.warn("Quota refund unavailable"));
    }
    throw err;
  }
  const cost = actual ? Math.ceil(actual(data) * unit) : hold;
  if (Number.isSafeInteger(cost) && cost >= 0 && cost !== hold) {
    await adjust(cost - hold, false).catch(() => console.warn("Quota settlement unavailable"));
  }
  return data;
}

// History and quotas use the same signed learner cookie, never the network or a client ID.
export function learnerKey() {
  const learner = context.getStore();
  if (!learner) throw unavailable();
  return sign("history:" + learner.user);
}

export async function historyCommand(...args: (string | number)[]) {
  if (!url?.startsWith("https://") || !token) throw unavailable();
  const response = await fetch(url, {
    method: "POST", headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    body: JSON.stringify(args), signal: AbortSignal.timeout(3500), redirect: "error",
  });
  if (!response.ok) throw unavailable();
  const data = await response.json() as {result?: unknown};
  if (data.result === undefined) throw unavailable();
  return data.result;
}
