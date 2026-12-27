import test from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { courses } from "../src/server/seed.ts";
import { rubrics } from "../src/server/routes/rubrics.ts";

test("tutor routes with simulated Sarvam responses", async t => {
  const dir = mkdtempSync(join(tmpdir(), "skilltutor-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  process.env.SPEND_FILE = join(dir, "meter.json");
  process.env.DAILY_SPEND_LIMIT_INR = "50";
  const { tutorRoutes } = await import("../src/server/routes/tutor.ts");
  const app = Fastify();
  t.after(() => app.close());
  await app.register(tutorRoutes);
  const post = async (url, payload) => (await app.inject({method:"POST",url,payload})).json();
  const calls = [];
  let invalid = false;
  t.mock.method(globalThis, "fetch", async (url, {body}) => {
    if (url.endsWith("/speech-to-text")) {
      assert.equal(body.get("model"), "saaras:v4");
      return Response.json({transcript:"Help"});
    }
    const data = JSON.parse(body);
    calls.push(data);
    if (url.endsWith("/chat/completions")) return Response.json({choices:[{message:{content:"Try again."}}]});
    if (new URL(url).pathname === "/translate") return Response.json({translated_text:data.target_language_code});
    if (url.endsWith("/text-to-speech")) return Response.json({audios:["clip"]});
    assert.ok(url.endsWith("/systemone"));
    assert.equal(data.model,"sarvam-prism");
    assert.equal(Object.keys(data.questions).length,4);
    return Response.json({answers:Object.fromEntries(Object.keys(data.questions).map((k,i)=>[k,{score:invalid ? 7 : [0,1,2.5,5][i]}]))});
  });
  for (const {id:skill,lessons} of courses) {
    for (const lesson of lessons) assert.equal(rubrics.get(lesson.id)?.length,4);
    for (const language of ["en","hi","bn","ta","te","mr","kn"]) {
      const payload = {skill,language,sessionId:"test-session",aloud:true};
      for (const voice of [false,true]) {
        const result = await post(voice ? "/api/tutor/voice" : "/api/tutor", {...payload,message:"Help",audioBase64:"YQ=="});
        assert.equal(result.audio,"clip");
        assert.equal(calls.at(-1).language_code,language+"-IN");
        if (!["en","hi"].includes(language)) {
          assert.equal(result.reply,language+"-IN");
          assert.match(calls.at(-3).messages[0].content,/only in English/);
          assert.equal(calls.at(-2).model,"mayura:v1");
          assert.ok(calls.at(-1).speaker.includes("_"+language+"_"));
        }
      }
    }
    const submission = {skill,lessonId:lessons[0].id,text:"My work",sessionId:"test-session"};
    const review = await post("/api/submissions",submission);
    assert.deepEqual(Object.values(review.score),[0,2,5,10]);
    assert.equal(review.sessionId,undefined);
    invalid = true;
    const partial = await post("/api/submissions",submission);
    assert.equal(partial.score,null);
    assert.equal(partial.feedback,"Try again.");
    invalid = false;
  }
});
