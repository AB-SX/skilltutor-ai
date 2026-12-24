// STEP 1 — lesson script + shot list as JSON via sarvam-105b.
// usage: npm run video:script -- docs/specs/sample-lesson.json      (writes build/<lessonId>/script.json)
// Then REVIEW and edit that file (mandatory human gate) before running video:narrate.
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "fs";
import path from "path";
import { chat, config } from "../server/sarvam/client";
import { courses } from "../server/seed";
import { SAFE_ID, fail, lessonDir, validateScript } from "./common";

const specPath = process.argv[2] ?? "docs/specs/sample-lesson.json";
if (!existsSync(specPath)) fail(`Lesson spec not found: ${specPath}`);
const spec = JSON.parse(readFileSync(specPath, "utf8"));

const lessonId: string = spec.lessonId;
if (typeof lessonId !== "string" || !SAFE_ID.test(lessonId)) fail(`${specPath}: "lessonId" must be set (letters, digits, - and _ only).`);
const known = courses.flatMap((c) => c.lessons.map((l) => l.id));
if (!known.includes(lessonId)) {
  console.warn(`⚠ lessonId "${lessonId}" is not a lesson in src/server/seed.ts, so the app won't link this video. Known ids look like: ${known.slice(0, 4).join(", ")} …`);
}

const { text } = await chat((config.video as any).scriptModel, [
  {
    role: "system",
    content:
      "You write tutoring video scripts for a 3-7 minute lesson. Return ONLY JSON, no prose: " +
      '{"title": string, "segments": [{"narration": string, "onScreenText": string, "visualCue": string, "durationSec": number}]}. ' +
      "Use 6-12 segments. narration: what the tutor says, under 600 characters per segment. " +
      "onScreenText: the key point shown on screen, under 12 words. " +
      "visualCue must be one of: slide, diagram, stock_clip, split_screen, screen_demo.",
  },
  { role: "user", content: JSON.stringify(spec) },
]);

// extract JSON even if the model wraps it in prose or a code fence
const raw = text.match(/\{[\s\S]*\}/)?.[0];
let script;
try {
  script = validateScript(JSON.parse(raw ?? ""), lessonId);
} catch (e: any) {
  const dir = lessonDir(lessonId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "script.raw.txt"), text);
  fail(`The model did not return a usable script (${e.message}). Its reply is saved in ${dir}/script.raw.txt. Run the command again.`);
}

const dir = lessonDir(lessonId);
mkdirSync(dir, { recursive: true });
const out = path.join(dir, "script.json");
writeFileSync(out, JSON.stringify({ ...script, skill: spec.skill, lessonId }, null, 2));
console.log(`script written to ${out} (${script.segments.length} segments)`);
console.log(`next: review/edit it, then  npm run video:narrate -- ${lessonId}`);
