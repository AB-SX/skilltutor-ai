// STEP 2 — Bulbul v4 Flash narration per segment (one-line fix = one segment re-render).
// usage: npm run video:narrate -- <lessonId>          (reads build/<lessonId>/script.json)
import { readdirSync, rmSync, writeFileSync } from "fs";
import path from "path";
import { tts, config } from "../server/sarvam/client";
import { fail, lessonDir, lessonIdFromArgs, readScript, run } from "./common";

// Bulbul's REST endpoint takes at most 2,500 characters per request; stay safely under it.
const MAX_TTS_CHARS = 2400;

/** Splits text at sentence (then word) boundaries into pieces of at most `max` characters. */
function chunk(text: string, max: number): string[] {
  const sentences = text.replace(/\s+/g, " ").trim().match(/[^.!?।]+[.!?।]*\s*/g) ?? [text];
  const parts: string[] = [];
  let cur = "";
  for (const s of sentences) {
    if ((cur + s).length <= max) { cur += s; continue; }
    if (cur) parts.push(cur.trim());
    if (s.length <= max) { cur = s; continue; }
    // a single very long sentence: break on words
    cur = "";
    for (const w of s.split(" ")) {
      if ((cur + " " + w).length > max && cur) { parts.push(cur.trim()); cur = w; } else cur = `${cur} ${w}`;
    }
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

const lessonId = lessonIdFromArgs();
const script = readScript(lessonId);
const dir = lessonDir(lessonId);
const vc = config.video as any;

// remove narration from an earlier run so a shorter script can't leave stale segments behind
for (const f of readdirSync(dir)) if (/^narration-\d+(-part\d+)?\.mp3$/.test(f)) rmSync(path.join(dir, f));

// Scenario (cartoon) scripts: each character has its own Bulbul voice, chosen for the script's language
// (config video.voices.<language>). Slide scripts: one English narrator.
function voiceFor(speaker?: string): { speaker: string; lang: string } {
  if (script.style === "scenario") {
    const v = vc.voices?.[script.language] ?? vc.voices?.english ?? {};
    return {
      speaker: v[speaker ?? "tutor"] ?? "shubh_enhi_ads",
      lang: v.ttsLanguageCode ?? (script.language === "hinglish" ? "hi-IN" : "en-IN"),
    };
  }
  return { speaker: vc.narrationSpeaker, lang: "en-IN" };
}

for (const [i, seg] of script.segments.entries()) {
  const n = String(i).padStart(2, "0");
  const voice = voiceFor(seg.speaker);
  const out = path.join(dir, `narration-${n}.mp3`);
  const parts = chunk(seg.narration, MAX_TTS_CHARS);
  try {
    if (parts.length === 1) {
      writeFileSync(out, Buffer.from(await tts(parts[0], voice.speaker, voice.lang), "base64"));
    } else {
      const files: string[] = [];
      for (const [p, text] of parts.entries()) {
        const f = path.join(dir, `narration-${n}-part${p}.mp3`);
        writeFileSync(f, Buffer.from(await tts(text, voice.speaker, voice.lang), "base64"));
        files.push(f);
      }
      // join the parts into one segment file
      run("ffmpeg", ["-y", "-loglevel", "error", ...files.flatMap((f) => ["-i", f]),
        "-filter_complex", `${files.map((_, k) => `[${k}:a]`).join("")}concat=n=${files.length}:v=0:a=1`, out]);
      files.forEach((f) => rmSync(f));
    }
  } catch (e: any) {
    fail(`Narration failed on segment ${i + 1}/${script.segments.length}: ${e.message}`);
  }
  console.log(`narrated segment ${i + 1}/${script.segments.length}${parts.length > 1 ? ` (${parts.length} parts)` : ""}`);
}
console.log(`next: npm run video:assemble -- ${lessonId}`);
