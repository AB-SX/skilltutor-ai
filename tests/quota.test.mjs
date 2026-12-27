import assert from "node:assert/strict";
import test from "node:test";
import Fastify from "fastify";

test("daily budgets across two instances with a simulated Upstash REST store", async t => {
  Object.assign(process.env, {
    KV_REST_API_URL: "https://redis.invalid", KV_REST_API_TOKEN: "test",
    SPEND_TZ: "Asia/Kolkata", USER_DAILY_LIMIT_INR: "1",
    NETWORK_DAILY_LIMIT_INR: "2", DAILY_SPEND_LIMIT_INR: "3"
  });
  const { tutorRoutes } = await import("../src/server/routes/tutor.ts");
  const { period } = await import("../src/server/quota.ts");
  const before = period(Date.parse("2026-12-31T18:29:59Z"));
  assert.equal(before.resetAt, "2026-12-31T18:30:00.000Z");
  assert.equal(period(Date.parse(before.resetAt)).day, "2027-01-01");

  const db = new Map();
  let down = false, paidCalls = 0;
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    if (url === "https://redis.invalid") {
      if (down) return new Response("unavailable", {status:503});
      const [cmd, lua, keys, day, amount, expire, ...args] = JSON.parse(opts.body);
      assert.equal(cmd, "EVAL");
      assert.equal(keys, 1);
      assert.match(lua, /EXPIREAT/);
      assert.equal(expire, period().end + 3600);
      const fields = args.slice(0,3).map(k => day + k);
      const values = fields.map(k => (db.get(k) ?? 0) + amount);
      const i = values.findIndex((v,j) => args[6] === "reserve" && amount > 0 && v > args[j+3]);
      if (i >= 0) return Response.json({result:[i+1]});
      fields.forEach((k,j) => db.set(k,values[j]));
      return Response.json({result:[0,...values]});
    }
    paidCalls++;
    await new Promise(resolve => setTimeout(resolve, 30));
    if (url.endsWith("/chat/completions")) return Response.json({
      choices:[{message:{content:"x".repeat(600)}}],usage:{prompt_tokens:100, completion_tokens:100}
    });
    return Response.json({audios:["clip"]});
  });
  const servers = [Fastify(),Fastify()];
  for (const server of servers) {
    await server.register(tutorRoutes);
    t.after(() => server.close());
  }
  async function identity(ip) {
    const r = await servers[0].inject({url:"/api/spend",remoteAddress:ip});
    assert.equal(r.json().storage,"redis");
    assert.match(r.headers["set-cookie"],/HttpOnly/);
    return { remoteAddress:ip, headers:{cookie:r.headers["set-cookie"].split(";")[0]} };
  }
  const a = await identity("10.0.0.1"), b = await identity("10.0.0.2");
  const ask = (who, i, aloud=false) => servers[i % 2].inject({
    ...who, url:"/api/tutor",method:"POST",payload:{skill:"cooking",sessionId:"session-"+i, message:"Tips?",aloud}
  });
  const first = (await ask(a,0,true)).json();
  assert.equal(first.reply.length,600);
  assert.equal(first.quota.error,"user_limit_reached");
  const read = async who => (await servers[1].inject({...who,url:"/api/spend"})).json();
  assert.equal((await read(a)).userSpentInr,0.0035);
  assert.equal((await read(b)).userSpentInr,0);
  const batch = await Promise.all(Array.from({length:30},(_,i)=>ask(a,i)));
  assert.ok(batch.some(r=>r.statusCode===429));
  assert.ok((await read(a)).userSpentInr <= 1);
  process.env.USER_DAILY_LIMIT_INR="0.05";
  const denied=await ask(a,32);
  assert.equal(denied.json().error,"user_limit_reached");
  assert.ok(Number(denied.headers["retry-after"])>0);
  assert.equal(denied.json().resetAt,period().resetAt);
  process.env.USER_DAILY_LIMIT_INR="1";
  process.env.NETWORK_DAILY_LIMIT_INR="0.08";
  assert.equal((await ask(await identity("10.0.0.1"),35)).json().error,"network_limit_reached");
  assert.equal((await ask(b,36)).statusCode,200);
  process.env.DAILY_SPEND_LIMIT_INR="0.08";
  assert.equal((await ask(b,37)).json().error,"daily_limit_reached");
  const n=paidCalls;
  down=true;
  assert.equal((await ask(b,38)).json().error,"quota_unavailable");
  assert.equal((await read(a)).error,"quota_unavailable");
  assert.equal(paidCalls,n);
});
