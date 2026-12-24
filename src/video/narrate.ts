// STEP 2 — Bulbul v4 Flash narration per segment (one-line fix = one segment re-render).
// usage: npm run video:narrate
import { readFileSync, writeFileSync, mkdirSync } from "fs";
import { tts, config } from "../server/sarvam/client";

mkdirSync("build", { recursive: true });
const script = JSON.parse(readFileSync("build/script.json", "utf8"));
const vc = config.video as any;
let i = 0;
for (const seg of script.segments) {
  const b64 = await tts(seg.narration, vc.narrationSpeaker, "en-IN");
  writeFileSync(`build/narration-${String(i++).padStart(2, "0")}.mp3`, Buffer.from(b64, "base64"));
}
writeFileSync("build/manifest.json", JSON.stringify({ segments: script.segments.length }));
console.log(`narrated ${i} segments -> build/narration-*.mp3`);
