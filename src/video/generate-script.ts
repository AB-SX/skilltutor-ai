// STEP 1 — lesson script + shot list as JSON via sarvam-105b.
// usage: npm run video:script -- docs/specs/sample-lesson.json > build/script.json
import { readFileSync, mkdirSync, writeFileSync } from "fs";
import { chat, config } from "../server/sarvam/client";

mkdirSync("build", { recursive: true });
const specPath = process.argv[2] ?? "docs/specs/sample-lesson.json";
const spec = JSON.parse(readFileSync(specPath, "utf8"));

const { text } = await chat((config.video as any).scriptModel, [
  {
    role: "system",
    content:
      "You write tutoring video scripts for a 3-7 minute lesson. Return ONLY JSON: " +
      '{"title": string, "segments": [{"narration": string, "onScreenText": string, "visualCue": string, "durationSec": number}]}. ' +
      "visualCue must be one of: slide, diagram, stock_clip, split_screen, screen_demo.",
  },
  { role: "user", content: JSON.stringify(spec) },
]);

// extract JSON even if the model wraps it in prose
const json = text.match(/\{[\s\S]*\}/)?.[0] ?? text;
writeFileSync("build/script.json", JSON.stringify(JSON.parse(json), null, 2));
console.log("script written to build/script.json");
