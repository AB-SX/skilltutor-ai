// Renders a scenario script as a cartoon video: tutor + learner in a skill-themed scene, a teaching board,
// lip movement driven by the narration's loudness, and subtitles. Frames are drawn with @napi-rs/canvas
// and piped straight into ffmpeg (no shell, no temporary images).
import { createCanvas, GlobalFonts } from "@napi-rs/canvas";
import { execFileSync, spawn } from "child_process";
import { once } from "events";
import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import { config } from "../../server/sarvam/client";
import { fail, findFont, type LessonScript, type Pose, type Speaker } from "../common";
import { blinkAt, drawCharacter, LEARNER_LOOK, TUTOR_LOOK, type CharState } from "./character";
import {
  BoardContent, DEFAULT_THEME, drawBackground, drawBoard, drawSubtitle, FEET_Y, FONT, FONT_BOLD, H, THEMES, W,
} from "./scene";

const FPS = 25;
const SR = 24000; // narration sample rate used for the mixed track
const INTRO = 2.6, GAP = 0.45, OUTRO = 2.4, POSE_BLEND = 0.35;

const CHAR = {
  learner: { look: LEARNER_LOOK, x: 222, facing: 1 as const, seed: 0.0, color: "#d9772a" },
  tutor: { look: TUTOR_LOOK, x: 1058, facing: -1 as const, seed: 1.7, color: "#21867a" },
};

/** Decodes any audio file to mono 16-bit PCM at SR (no shell). */
function decodePcm(file: string): Int16Array {
  try {
    const buf = execFileSync("ffmpeg", ["-v", "error", "-i", file, "-f", "s16le", "-ac", "1", "-ar", String(SR), "pipe:1"], {
      maxBuffer: 1024 * 1024 * 1024,
    });
    return new Int16Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 2));
  } catch (e: any) {
    if (e.code === "ENOENT") fail("ffmpeg is not installed or not on PATH.");
    throw new Error(`could not decode ${file}: ${String(e.stderr ?? e.message).trim().split("\n").pop()}`);
  }
}

function wav(pcm: Int16Array): Buffer {
  const data = Buffer.from(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const h = Buffer.alloc(44);
  h.write("RIFF", 0); h.writeUInt32LE(36 + data.length, 4); h.write("WAVE", 8);
  h.write("fmt ", 12); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22);
  h.writeUInt32LE(SR, 24); h.writeUInt32LE(SR * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34);
  h.write("data", 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

function registerFonts() {
  const regular = findFont(false), bold = findFont(true) ?? regular;
  if (!regular) fail("No font found for the cartoon text. Set VIDEO_FONT_FILE to a .ttf file (e.g. Arial or DejaVu Sans).");
  GlobalFonts.registerFromPath(regular, FONT);
  GlobalFonts.registerFromPath(bold!, FONT_BOLD);
}

interface Span { start: number; end: number } // seconds

/** Splits a line into caption chunks of at most `max` characters, breaking at sentence ends, then commas, then words. */
function subtitleChunks(text: string, max: number): string[] {
  const pieces = text.replace(/\s+/g, " ").trim().match(/[^.!?।]+[.!?।]+["')]*\s*|[^.!?।]+$/g) ?? [text];
  const parts: string[] = [];
  for (const p of pieces.map((x) => x.trim()).filter(Boolean)) {
    if (p.length <= max) { parts.push(p); continue; }
    const clauses = p.split(/(?<=[,;:])\s+/);
    let cur = "";
    for (const c of clauses) {
      if (c.length > max) { // still too long: break on words
        if (cur) { parts.push(cur); cur = ""; }
        for (const w of c.split(" ")) { if ((cur + " " + w).trim().length > max && cur) { parts.push(cur); cur = w; } else cur = cur ? `${cur} ${w}` : w; }
        continue;
      }
      if ((cur + " " + c).trim().length > max && cur) { parts.push(cur); cur = c; } else cur = cur ? `${cur} ${c}` : c;
    }
    if (cur) parts.push(cur);
  }
  // join short neighbours back together so captions don't flash by
  const chunks: string[] = [];
  for (const p of parts) {
    const last = chunks[chunks.length - 1];
    if (last && (last + " " + p).length <= max) chunks[chunks.length - 1] = `${last} ${p}`; else chunks.push(p);
  }
  return chunks;
}

export async function renderCartoon(script: LessonScript, dir: string, out: string) {
  registerFonts();
  const vc = config.video as any;
  const names: Record<Speaker, string> = {
    tutor: vc.characters?.tutor?.name ?? "Asha",
    learner: vc.characters?.learner?.name ?? "Rohan",
  };
  const theme = THEMES[script.skill ?? ""] ?? DEFAULT_THEME;
  const segs = script.segments;

  // ---- audio: intro silence, each line, a short gap, outro silence — sample-exact timeline
  const pieces: Int16Array[] = [new Int16Array(Math.round(INTRO * SR))];
  const spans: Span[] = [];
  let cursor = INTRO;
  segs.forEach((_, i) => {
    const pcm = decodePcm(path.join(dir, `narration-${String(i).padStart(2, "0")}.mp3`));
    const dur = pcm.length / SR;
    spans.push({ start: cursor, end: cursor + dur });
    pieces.push(pcm, new Int16Array(Math.round(GAP * SR)));
    cursor += dur + GAP;
  });
  const outroStart = cursor;
  pieces.push(new Int16Array(Math.round(OUTRO * SR)));
  const total = outroStart + OUTRO;
  const mix = new Int16Array(pieces.reduce((n, p) => n + p.length, 0));
  let off = 0;
  for (const p of pieces) { mix.set(p, off); off += p.length; }
  const audioFile = path.join(dir, "lesson-audio.wav");
  writeFileSync(audioFile, wav(mix));

  // ---- loudness per video frame -> mouth opening
  const frames = Math.ceil(total * FPS);
  const per = SR / FPS;
  const rms = new Float32Array(frames);
  for (let f = 0; f < frames; f++) {
    let s = 0, n = 0;
    for (let i = Math.floor(f * per); i < Math.min(mix.length, Math.floor((f + 1) * per)); i++) { s += mix[i] * mix[i]; n++; }
    rms[f] = n ? Math.sqrt(s / n) : 0;
  }
  const voiced = Array.from(rms).filter((v) => v > 300).sort((a, b) => a - b);
  const ref = voiced.length ? voiced[Math.floor(voiced.length * 0.9)] : 1;

  // ---- pose schedules: [time, pose] per character
  const schedule: Record<Speaker, [number, Pose][]> = { tutor: [[0, "wave"], [INTRO - 0.4, "idle"]], learner: [[0, "wave"], [INTRO - 0.4, "idle"]] };
  segs.forEach((seg, i) => {
    const who = seg.speaker ?? "tutor", other: Speaker = who === "tutor" ? "learner" : "tutor";
    schedule[who].push([spans[i].start, seg.pose ?? "idle"]);
    const last = schedule[other][schedule[other].length - 1][1];
    // the listener relaxes, except when the learner just got it right ("happy"/"thumbsup")
    if (!["idle", "happy", "thumbsup"].includes(last) || seg.phase === "question") schedule[other].push([spans[i].start, "idle"]);
  });
  schedule.tutor.push([outroStart, "thumbsup"]);
  schedule.learner.push([outroStart, "happy"]);
  const poseAt = (who: Speaker, t: number) => {
    const s = schedule[who];
    let i = 0;
    while (i + 1 < s.length && s[i + 1][0] <= t) i++;
    return { pose: s[i][1], prevPose: i > 0 ? s[i - 1][1] : s[i][1], blend: i > 0 ? (t - s[i][0]) / POSE_BLEND : 1 };
  };

  // ---- subtitle chunks (about two lines each), timed by length within each line
  const subs: { start: number; end: number; text: string; who: Speaker }[] = [];
  segs.forEach((seg, i) => {
    const chunks = subtitleChunks(seg.subtitle ?? seg.narration, 95);
    const totalLen = chunks.reduce((n, c) => n + c.length, 0) || 1;
    let t0 = spans[i].start;
    for (const c of chunks) {
      const d = ((spans[i].end - spans[i].start) * c.length) / totalLen;
      subs.push({ start: t0, end: t0 + d + (c === chunks[chunks.length - 1] ? GAP : 0), text: c, who: seg.speaker ?? "tutor" });
      t0 += d;
    }
  });

  // ---- render
  const bg = createCanvas(W, H);
  drawBackground(bg.getContext("2d"), script.skill);
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext("2d");

  mkdirSync(path.dirname(out), { recursive: true });
  const ff = spawn("ffmpeg", [
    "-y", "-loglevel", "error",
    "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${W}x${H}`, "-r", String(FPS), "-i", "pipe:0",
    "-i", audioFile,
    "-map", "0:v", "-map", "1:a",
    "-c:v", "libx264", "-preset", "veryfast", "-crf", "21", "-pix_fmt", "yuv420p",
    "-c:a", "aac", "-b:a", "128k", "-shortest", "-movflags", "+faststart", out,
  ], { stdio: ["pipe", "ignore", "pipe"] });
  let ffErr = "";
  ff.stderr.on("data", (d) => (ffErr += d));
  const exited = once(ff, "close");
  ff.on("error", (e: any) => fail(e.code === "ENOENT" ? "ffmpeg is not installed or not on PATH." : e.message));

  const mouth: Record<Speaker, number> = { tutor: 0, learner: 0 };
  const started = Date.now();
  for (let f = 0; f < frames; f++) {
    const t = f / FPS;
    const active = spans.findIndex((s) => t >= s.start && t < s.end);
    const speaker: Speaker | null = active >= 0 ? segs[active].speaker ?? "tutor" : null;

    ctx.drawImage(bg, 0, 0);

    // board content
    let content: BoardContent, local: number, span: number;
    if (t < INTRO || !segs.length) {
      content = { kind: "title", title: script.title, subtitle: `SkillTutor AI · ${names.tutor} & ${names.learner}` };
      local = t; span = INTRO;
    } else if (t >= outroStart) {
      content = { kind: "outro", title: "Lesson complete!" }; local = t - outroStart; span = OUTRO;
    } else {
      let i = spans.length - 1;
      while (i > 0 && spans[i].start > t) i--;
      // keep the previous board when the new line shows the same key point and visual
      let since = i;
      while (since > 0 && segs[since - 1].onScreenText === segs[i].onScreenText && segs[since - 1].visual === segs[i].visual) since--;
      content = { kind: "segment", seg: segs[i] };
      // diagrams animate during the line that introduces them, so they finish while it is being explained
      local = t - spans[since].start; span = spans[since].end - spans[since].start;
    }
    drawBoard(ctx, theme, content, local, span);

    for (const who of ["learner", "tutor"] as Speaker[]) {
      const c = CHAR[who];
      const talking = speaker === who;
      const target = talking ? Math.max(0, Math.min(1, (rms[f] / ref - 0.1) * 1.3)) : 0;
      mouth[who] += (target - mouth[who]) * (target > mouth[who] ? 0.65 : 0.4);
      const p = poseAt(who, t);
      const st: CharState = {
        x: c.x, y: FEET_Y, scale: 0.92, facing: c.facing, t, seed: c.seed,
        pose: p.pose, prevPose: p.prevPose, blend: p.blend,
        mouth: mouth[who], blink: blinkAt(t, c.seed), talking,
      };
      drawCharacter(ctx, c.look, st);
    }

    const sub = subs.find((s) => t >= s.start && t < s.end);
    if (sub) drawSubtitle(ctx, names[sub.who], CHAR[sub.who].color, sub.text);

    const fade = Math.min(1, t / 0.35, (total - t) / 0.45);
    if (fade < 1) { ctx.fillStyle = `rgba(0,0,0,${1 - Math.max(0, fade)})`; ctx.fillRect(0, 0, W, H); }

    if (!ff.stdin.write(Buffer.from(canvas.data()))) await once(ff.stdin, "drain");
    if (f % (FPS * 10) === 0 && f) {
      const fps = f / ((Date.now() - started) / 1000);
      console.log(`  rendering ${Math.round((100 * f) / frames)}% (${fps.toFixed(0)} frames/s)`);
    }
  }
  ff.stdin.end();
  const [code] = await exited;
  if (code !== 0) throw new Error(`ffmpeg failed:\n${ffErr.trim().split("\n").slice(-6).join("\n")}`);
  return { seconds: total, frames };
}
