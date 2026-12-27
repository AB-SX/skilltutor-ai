import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";

test("opt-in history across instances, signed ownership, stale tabs and removal", async t => {
  const redis = "https://redis.invalid";
  Object.assign(process.env, {KV_REST_API_URL:redis, KV_REST_API_TOKEN:"test"});
  const {tutorRoutes} = await import("../src/server/routes/tutor.ts");
  const a = Fastify(), b = Fastify();
  for (const app of [a,b]) {
    await app.register(tutorRoutes);
    t.after(() => app.close());
  }
  let empty = false;
  const db = new Map(), prompts = [];
  const result = value => Response.json({result:value});
  t.mock.method(globalThis,"fetch",async (url,{body}) => {
    if (url.endsWith("/speech-to-text")) return Response.json({transcript:"More tips?"});
    if (url.endsWith("/chat/completions")) {
      prompts.push(JSON.parse(body).messages);
      return Response.json({choices:[{message:{content:empty ? null : "Use a tripod."}}]});
    }
    if (url.endsWith("/translate")) return Response.json({translated_text:"டிரைபாட் பயன்படுத்துங்கள்."});
    assert.equal(url,redis);
    const [cmd,script,,key,id,expected,raw,expiry] = JSON.parse(body);
    if (cmd === "GET") return result(db.get(script) ?? null);
    if (key.startsWith("skilltutor:inr:")) return result([0,0,0,0]);
    const members = [...db.keys()].filter(k=>k.startsWith(key+":"));
    if (script.includes("ZREVRANGE")) return result(members.map(k=>{
      const {turns,...meta} = JSON.parse(db.get(k));
      return JSON.stringify(meta);
    }));
    const name = key+":"+id;
    if (script.includes("ZADD")) {
      assert.equal(expiry,Math.ceil(JSON.parse(raw).updated/1000)+2592000);
      if ((JSON.parse(db.get(name) ?? "null")?.revision ?? "") !== expected) return result(0);
      db.set(name,raw);
    } else for (const k of members) if (!id || k===name) db.delete(k);
    return result(1);
  });
  const cookie = (await a.inject("/api/spend")).headers["set-cookie"].split(";")[0];
  const body = {skill:"photography",lessonId:"ph-2",language:"ta",host:"rohan",aloud:false,
    sessionId:"history-test",message:"How to avoid blur?"};
  const post = async (app,url,payload,token=cookie) =>
    (await app.inject({method:"POST",url,payload,headers:{cookie:token}})).json();
  const history = (action,title,token) => post(b,"/api/history",{action,id:body.sessionId,title},token);
  await post(a,"/api/tutor",body);
  assert.equal(db.size,0);
  body.saveHistory=true;
  const first = await post(a,"/api/tutor",body);
  assert.ok(first.revision);
  const rows = (await b.inject({url:"/api/history",headers:{cookie}})).json();
  assert.equal(rows.length,1);
  assert.equal(rows[0].turns,undefined);
  assert.equal((await history("open",undefined,cookie+"x")).error,"history_missing");
  const voice = await post(b,"/api/tutor/voice",{...body,revision:first.revision,audioBase64:"YQ=="});
  assert.ok(voice.revision);
  assert.equal(prompts.at(-1)[1].content,body.message);
  const row = await history("open");
  assert.equal(row.turns.length,2);
  assert.equal(row.turns[1].user,"More tips?");
  assert.equal(row.turns[0].reply,"டிரைபாட் பயன்படுத்துங்கள்.");
  assert.equal(row.lessonId,"ph-2");
  assert.equal(row.host,"rohan");
  assert.ok(!JSON.stringify(row).includes("YQ=="));
  assert.equal((await post(a,"/api/tutor",{...body,revision:first.revision})).error,"history_changed");
  await history("rename","Camera basics");
  assert.equal((await history("open")).title,"Camera basics");
  await history("delete");
  assert.equal(db.size,0);
  assert.equal((await post(a,"/api/tutor",{...body,revision:voice.revision})).error,"history_changed");
  await post(a,"/api/tutor",body);
  await post(a,"/api/tutor",{...body,sessionId:"second-thread"});
  assert.equal(db.size,2);
  await history("clear");
  empty = true;
  assert.equal((await post(a,"/api/tutor",body)).error,"tutor_unavailable");
  assert.equal(db.size,0);
});
