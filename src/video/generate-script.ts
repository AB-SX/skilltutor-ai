// STEP 1 — lesson script as JSON via sarvam-105b: a two-character scenario (video.style "cartoon", the default)
// or a narrated slide script (video.style "slides"). Language: video.language, "english" (default) or "hinglish".
// usage: npm run video:script -- docs/specs/sample-lesson.json      (writes build/<lessonId>/script.json)
// Then REVIEW and edit that file (mandatory human gate) before running video:narrate.
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "fs";
import path from "path";
import { chat, config, type ChatMessage } from "../server/sarvam/client";
import { courses } from "../server/seed";
import { POSES, SAFE_ID, VISUALS, fail, lessonDir, validateScript, type LessonScript, type VideoLanguage } from "./common";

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
const language: VideoLanguage = vc.language === "hinglish" ? "hinglish" : "english";
const tutorName = vc.characters?.tutor?.name ?? "Asha";
const learnerName = vc.characters?.learner?.name ?? "Rohan";

const SLIDES_PROMPT =
  "You write tutoring video scripts for a 3-7 minute lesson. Return ONLY JSON, no prose: " +
  '{"title": string, "segments": [{"narration": string, "onScreenText": string, "visualCue": string, "durationSec": number}]}. ' +
  "Use 6-12 segments. narration: what the tutor says, under 600 characters per segment. " +
  "onScreenText: the key point shown on screen, under 12 words. " +
  "visualCue must be one of: slide, diagram, stock_clip, split_screen, screen_demo.";

const SCENARIO_PROMPT = [
  `You write short animated scenario lessons (2-4 minutes) hosted by two cartoon characters who BOTH teach:`,
  `${tutorName} ("tutor") and ${learnerName} ("learner" in the JSON, but in the video he is a confident co-teacher, not a confused student).`,
  `Structure:`,
  `1) situation: a realistic problem from the lesson's common mistakes (for example ${learnerName}'s friend's attempt, or a question a viewer sent them);`,
  `2) question: one of them states the question clearly;`,
  `3) answer: ${tutorName} and ${learnerName} TAKE TURNS TEACHING. Split the key points between them roughly equally and alternate:`,
  `   each key point is explained fully by one of them (what to do, why it works, a quick example), and the other adds a short`,
  `   follow-up, tip or check question. ${learnerName} must explain about half of the key points himself, accurately and clearly;`,
  `4) recap: they alternate, each summing up the points they explained.`,
  ...(language === "english"
    ? [`Language: ENGLISH ONLY. Clear, friendly, simple English as spoken in India; no Hindi words. Each line is spoken by one character and stays short (under 300 characters).`]
    : [`Language: natural Hinglish, the way young Indians talk. Each line is spoken by one character and stays short (under 300 characters).`]),
  `Return ONLY JSON, no prose:`,
  `{"title": string, "segments": [{`,
  `"speaker": "tutor" | "learner",`,
  `"phase": "situation" | "question" | "answer" | "recap",`,
  ...(language === "english"
    ? [`"narration": the spoken line in English (it is also shown as the subtitle),`]
    : [
        `"narration": the spoken line with every Hindi word in Devanagari script and every English word in Latin script (for example: "अरे Rohan, ये photo थोड़ी boring लग रही है"),`,
        `"subtitle": the same line written fully in Roman script (for example: "Arre Rohan, ye photo thodi boring lag rahi hai"),`,
      ]),
  `"onScreenText": the key point in simple English, at most 8 words,`,
  `"pose": one of ${POSES.join(", ")} (whoever is explaining uses explain/point/think/thumbsup; the other uses idle/happy/ask/confused),`,
  `"visual": one of ${VISUALS.join(", ")}`,
  ` (question = a question card; checklist = 2-4 short "points"; compare = "points": [wrong way, right way];`,
  ` thirds_grid/leading_lines/framing = photography diagrams; hook_timeline = first-3-seconds hook diagram;`,
  ` heat_dial = stove heat with "level": low|medium|high; keyword = just the key point),`,
  `"points": [string] (only for checklist/compare, each at most 5 words),`,
  `"level": "low" | "medium" | "high" (only for heat_dial)}]}`,
  `Use 10-16 segments. Pick visuals that match the lesson's skill. Keep advice accurate; for cooking never guess about raw meat or allergens.`,
].join("\n");

/** Share of the teaching (answer + recap lines, by length) spoken by the second character. */
function learnerTeachingShare(script: LessonScript): number {
  let learner = 0, all = 0;
  for (const seg of script.segments) {
    if (seg.phase !== "answer" && seg.phase !== "recap") continue;
    all += seg.narration.length;
    if (seg.speaker === "learner") learner += seg.narration.length;
  }
  return all ? learner / all : 0;
}
const BALANCED = (share: number) => share >= 0.3 && share <= 0.7;

/** Pulls the JSON out of a reply (even inside prose or a code fence) and validates it. */
function parseReply(text: string): LessonScript {
  const raw = text.match(/\{[\s\S]*\}/)?.[0];
  const parsed = JSON.parse(raw ?? "");
  if (style === "cartoon") parsed.style = "scenario";
  parsed.language = language;
  if (language === "english") for (const seg of parsed.segments ?? []) if (seg) delete seg.subtitle; // subtitles = narration
  return validateScript(parsed, lessonId);
}

const messages: ChatMessage[] = [
  { role: "system", content: style === "slides" ? SLIDES_PROMPT : SCENARIO_PROMPT },
  { role: "user", content: JSON.stringify(spec) },
];
/** Calls the script model; network or API errors end the run with a readable message. */
async function ask(): Promise<string> {
  try {
    return (await chat(vc.scriptModel, messages)).text;
  } catch (e: any) {
    const cause = e?.cause?.code ?? e?.message ?? String(e);
    fail(`Could not get a script from Sarvam (${cause}). Check SARVAM_API_KEY, your connection and today's spend limit, then try again.`);
  }
}
let text = await ask();
let script: LessonScript;
try {
  script = parseReply(text);
} catch (e: any) {
  const dir = lessonDir(lessonId);
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, "script.raw.txt"), text);
  fail(`The model did not return a usable script (${e.message}). Its reply is saved in ${dir}/script.raw.txt. Run the command again.`);
}

// Both characters must teach. If the model gave nearly all the explaining to one of them, ask once more.
if (script.style === "scenario") {
  let share = learnerTeachingShare(script);
  if (!BALANCED(share)) {
    console.log(`${learnerName} explains ${Math.round(share * 100)}% of the lesson; asking the model to split the teaching more evenly…`);
    messages.push(
      { role: "assistant", content: text },
      {
        role: "user",
        content:
          `${learnerName} speaks only ${Math.round(share * 100)}% of the answer and recap lines. Rewrite the script so ` +
          `${tutorName} and ${learnerName} take turns teaching and each explains about half of the key points in full. ` +
          `Same JSON format, return ONLY the JSON.`,
      }
    );
    try {
      text = await ask();
      const retry = parseReply(text);
      const retryShare = learnerTeachingShare(retry);
      if (Math.abs(retryShare - 0.5) < Math.abs(share - 0.5)) { script = retry; share = retryShare; }
    } catch {
      /* keep the first script */
    }
    if (!BALANCED(share)) {
      console.warn(`⚠ ${learnerName} still explains only ${Math.round(share * 100)}% of the lesson. Edit the script, or run video:script again.`);
    }
  }
  console.log(`teaching split: ${tutorName} ${Math.round((1 - share) * 100)}% · ${learnerName} ${Math.round(share * 100)}%`);
}

const dir = lessonDir(lessonId);
mkdirSync(dir, { recursive: true });
const out = path.join(dir, "script.json");
writeFileSync(out, JSON.stringify({ ...script, skill: spec.skill, lessonId }, null, 2));
console.log(`script written to ${out} (${script.segments.length} segments)`);
console.log(`next: review/edit it, then  npm run video:narrate -- ${lessonId}`);
