// STEP 1 — lesson script as JSON via sarvam-105b: a two-character Hinglish scenario (video.style "cartoon",
// the default) or a narrated slide script (video.style "slides").
// usage: npm run video:script -- docs/specs/sample-lesson.json      (writes build/<lessonId>/script.json)
// Then REVIEW and edit that file (mandatory human gate) before running video:narrate.
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "fs";
import path from "path";
import { chat, config } from "../server/sarvam/client";
import { courses } from "../server/seed";
import { POSES, SAFE_ID, VISUALS, fail, lessonDir, validateScript } from "./common";

const specPath = process.argv[2] ?? "docs/specs/sample-lesson.json";
if (!existsSync(specPath)) fail(`Lesson spec not found: ${specPath}`);
const spec = JSON.parse(readFileSync(specPath, "utf8"));

const lessonId: string = spec.lessonId;
if (typeof lessonId !== "string" || !SAFE_ID.test(lessonId)) fail(`${specPath}: "lessonId" must be set (letters, digits, - and _ only).`);
const known = courses.flatMap((c) => c.lessons.map((l) => l.id));
if (!known.includes(lessonId)) {
  console.warn(`⚠ lessonId "${lessonId}" is not a lesson in src/server/seed.ts, so the app won't link this video. Known ids look like: ${known.slice(0, 4).join(", ")} …`);
}

const vc = config.video as any;
const style: "cartoon" | "slides" = vc.style === "slides" ? "slides" : "cartoon";
const tutorName = vc.characters?.tutor?.name ?? "Asha";
const learnerName = vc.characters?.learner?.name ?? "Rohan";

const SLIDES_PROMPT =
  "You write tutoring video scripts for a 3-7 minute lesson. Return ONLY JSON, no prose: " +
  '{"title": string, "segments": [{"narration": string, "onScreenText": string, "visualCue": string, "durationSec": number}]}. ' +
  "Use 6-12 segments. narration: what the tutor says, under 600 characters per segment. " +
  "onScreenText: the key point shown on screen, under 12 words. " +
  "visualCue must be one of: slide, diagram, stock_clip, split_screen, screen_demo.";

const SCENARIO_PROMPT = [
  `You write short animated scenario lessons (2-4 minutes) with two cartoon characters:`,
  `${tutorName} (the tutor, "tutor") and ${learnerName} (the learner, "learner").`,
  `Structure: 1) situation: ${learnerName} is in a realistic situation and makes one of the lesson's common mistakes;`,
  `2) question: ${learnerName} or ${tutorName} asks what went wrong; 3) answer: ${tutorName} explains the answer step by step,`,
  `covering every key point, with ${learnerName} reacting briefly; 4) recap: ${tutorName} sums up and ${learnerName} confirms.`,
  `Language: natural Hinglish, the way young Indians talk. Each line is spoken by one character and stays short (under 300 characters).`,
  `Return ONLY JSON, no prose:`,
  `{"title": string, "segments": [{`,
  `"speaker": "tutor" | "learner",`,
  `"phase": "situation" | "question" | "answer" | "recap",`,
  `"narration": the spoken line with every Hindi word in Devanagari script and every English word in Latin script (for example: "अरे Rohan, ये photo थोड़ी boring लग रही है"),`,
  `"subtitle": the same line written fully in Roman script (for example: "Arre Rohan, ye photo thodi boring lag rahi hai"),`,
  `"onScreenText": the key point in simple English, at most 8 words,`,
  `"pose": one of ${POSES.join(", ")} (tutor usually explain/point/think/thumbsup; learner usually idle/confused/ask/happy),`,
  `"visual": one of ${VISUALS.join(", ")}`,
  ` (question = a question card; checklist = 2-4 short "points"; compare = "points": [wrong way, right way];`,
  ` thirds_grid/leading_lines/framing = photography diagrams; hook_timeline = first-3-seconds hook diagram;`,
  ` heat_dial = stove heat with "level": low|medium|high; keyword = just the key point),`,
  `"points": [string] (only for checklist/compare, each at most 5 words),`,
  `"level": "low" | "medium" | "high" (only for heat_dial)}]}`,
  `Use 8-14 segments. Pick visuals that match the lesson's skill. Keep advice accurate; for cooking never guess about raw meat or allergens.`,
].join("\n");

const { text } = await chat(vc.scriptModel, [
  { role: "system", content: style === "slides" ? SLIDES_PROMPT : SCENARIO_PROMPT },
  { role: "user", content: JSON.stringify(spec) },
]);

// extract JSON even if the model wraps it in prose or a code fence
const raw = text.match(/\{[\s\S]*\}/)?.[0];
let script;
try {
  const parsed = JSON.parse(raw ?? "");
  if (style === "cartoon") parsed.style = "scenario";
  script = validateScript(parsed, lessonId);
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
