// Shared helpers for the lesson video pipeline.
// Each lesson gets its own working folder build/<lessonId>/ and its own output media/lessons/<lessonId>.mp4.
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { execFileSync } from "child_process";
import path from "path";

// ---- scenario (cartoon) vocabulary: the LLM must pick from these lists ----
export const SPEAKERS = ["tutor", "learner"] as const;
export const PHASES = ["situation", "question", "answer", "recap"] as const;
export const POSES = ["idle", "explain", "point", "think", "thumbsup", "wave", "confused", "ask", "happy", "shrug"] as const;
export const VISUALS = ["keyword", "question", "checklist", "compare", "thirds_grid", "leading_lines", "framing", "hook_timeline", "heat_dial"] as const;
export type Speaker = (typeof SPEAKERS)[number];
export type Pose = (typeof POSES)[number];
export type Visual = (typeof VISUALS)[number];

export interface Segment {
  narration: string; // what is spoken (TTS text)
  onScreenText: string; // short key point shown on screen
  visualCue?: string; // slide style only
  durationSec?: number;
  // scenario style only
  speaker?: Speaker;
  phase?: (typeof PHASES)[number];
  subtitle?: string; // on-screen caption of the spoken line (Roman-script Hinglish)
  pose?: Pose;
  visual?: Visual;
  points?: string[]; // checklist items, or [wrong way, right way] for compare
  level?: "low" | "medium" | "high"; // heat_dial
}
export type VideoLanguage = "english" | "hinglish";
export interface LessonScript { lessonId: string; skill?: string; title: string; style: "slides" | "scenario"; language: VideoLanguage; segments: Segment[] }

export const BUILD_ROOT = "build";
export const lessonDir = (lessonId: string) => path.join(BUILD_ROOT, lessonId);
export const outputPath = (lessonId: string) => path.join("media", "lessons", `${lessonId}.mp4`);
export const SAFE_ID = /^[A-Za-z0-9_-]{1,64}$/;

/** Lesson id from the command line; if omitted and build/ holds exactly one lesson, use that one. */
export function lessonIdFromArgs(): string {
  const arg = process.argv[2];
  if (arg) {
    if (!SAFE_ID.test(arg)) fail(`"${arg}" is not a valid lesson id (letters, digits, - and _ only).`);
    return arg;
  }
  const dirs = existsSync(BUILD_ROOT)
    ? readdirSync(BUILD_ROOT).filter((d) => statSync(path.join(BUILD_ROOT, d)).isDirectory())
    : [];
  if (dirs.length === 1) return dirs[0];
  fail(
    dirs.length === 0
      ? "No lesson in build/ yet. Run: npm run video:script -- docs/specs/<lesson>.json"
      : `Several lessons in build/ (${dirs.join(", ")}). Name one, e.g.: npm run ${process.env.npm_lifecycle_event ?? "video:assemble"} -- ${dirs[0]}`
  );
}

export function readScript(lessonId: string): LessonScript {
  const file = path.join(lessonDir(lessonId), "script.json");
  if (!existsSync(file)) fail(`${file} not found. Run: npm run video:script -- docs/specs/<lesson>.json`);
  return validateScript(JSON.parse(readFileSync(file, "utf8")), lessonId);
}

/** Checks the shape the rest of the pipeline relies on; throws a readable error otherwise. */
export function validateScript(s: any, lessonId: string): LessonScript {
  if (!s || typeof s !== "object") throw new Error("script is not a JSON object");
  if (!Array.isArray(s.segments) || s.segments.length === 0) throw new Error("script has no segments");
  const scenario = s.style === "scenario" || s.segments.some((seg: any) => seg?.speaker);
  s.segments.forEach((seg: any, i: number) => {
    if (typeof seg?.narration !== "string" || !seg.narration.trim()) throw new Error(`segment ${i + 1} has no narration`);
    if (typeof seg.onScreenText !== "string") seg.onScreenText = "";
    if (!scenario) return;
    // scenario fields: repair anything outside the allowed lists instead of failing the whole render
    if (!SPEAKERS.includes(seg.speaker)) seg.speaker = i === 0 ? "learner" : "tutor";
    if (!PHASES.includes(seg.phase)) seg.phase = "answer";
    if (!POSES.includes(seg.pose)) seg.pose = seg.speaker === "tutor" ? "explain" : "idle";
    if (!VISUALS.includes(seg.visual)) seg.visual = "keyword";
    if (typeof seg.subtitle !== "string" || !seg.subtitle.trim()) seg.subtitle = seg.narration;
    seg.points = Array.isArray(seg.points) ? seg.points.filter((p: any) => typeof p === "string" && p.trim()).slice(0, 4) : [];
    if (!["low", "medium", "high"].includes(seg.level)) seg.level = "medium";
  });
  return {
    lessonId,
    skill: s.skill,
    title: typeof s.title === "string" ? s.title : lessonId,
    style: scenario ? "scenario" : "slides",
    language: s.language === "hinglish" ? "hinglish" : "english",
    segments: s.segments,
  };
}

export function fail(msg: string): never {
  console.error(`\n✖ ${msg}\n`);
  process.exit(1);
}

/** Runs ffmpeg/ffprobe without a shell, so text from the LLM can never be run as a command. */
export function run(cmd: "ffmpeg" | "ffprobe", args: string[], cwd?: string): string {
  try {
    return execFileSync(cmd, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
  } catch (e: any) {
    if (e.code === "ENOENT") fail(`${cmd} is not installed or not on PATH. Install ffmpeg (it includes ffprobe) and try again.`);
    const tail = String(e.stderr ?? "").trim().split("\n").slice(-6).join("\n");
    throw new Error(`${cmd} failed:\n${tail}`);
  }
}

export function audioDuration(file: string): number {
  const out = run("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file]);
  const d = parseFloat(out);
  if (!Number.isFinite(d) || d <= 0) throw new Error(`could not read the duration of ${file}`);
  return d;
}

/** A TrueType/OpenType font for drawtext. VIDEO_FONT_FILE wins; otherwise common system fonts; else ffmpeg's fontconfig default. */
export function findFont(bold = false): string | undefined {
  const env = bold ? process.env.VIDEO_FONT_FILE_BOLD ?? process.env.VIDEO_FONT_FILE : process.env.VIDEO_FONT_FILE;
  if (env) {
    if (!existsSync(env)) fail(`VIDEO_FONT_FILE points to a missing file: ${env}`);
    return env;
  }
  const candidates = bold
    ? [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
        "/System/Library/Fonts/Supplemental/Arial Bold.ttf",
        "/Library/Fonts/Arial Bold.ttf",
        "C:/Windows/Fonts/arialbd.ttf",
      ]
    : [
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
        "/System/Library/Fonts/Supplemental/Arial.ttf",
        "/Library/Fonts/Arial.ttf",
        "C:/Windows/Fonts/arial.ttf",
      ];
  return candidates.find((f) => existsSync(f));
}

/** Quotes a value for use inside an ffmpeg filter option (handles Windows drive letters and quotes). */
export const filterValue = (v: string) => `'${v.replace(/\\/g, "/").replace(/:/g, "\\:").replace(/'/g, "\\'")}'`;

/** Word-wraps text to lines of at most `width` characters, keeping at most `maxLines` lines. */
export function wrap(text: string, width: number, maxLines: number): string {
  const lines: string[] = [];
  let line = "";
  for (const word of text.replace(/\s+/g, " ").trim().split(" ")) {
    if (!word) continue;
    if ((line + " " + word).trim().length > width && line) {
      lines.push(line);
      line = word;
    } else {
      line = (line + " " + word).trim();
    }
  }
  if (line) lines.push(line);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = lines[maxLines - 1].replace(/\s*\S*$/, "") + " …";
  }
  return lines.join("\n");
}
