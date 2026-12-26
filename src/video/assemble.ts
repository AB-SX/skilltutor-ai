// STEP 3 — assemble MP4.
//   scenario scripts (config video.style = "cartoon"): animated tutor + learner cartoon (src/video/cartoon/)
//   slide scripts: one designed caption slide per segment, timed to its narration, then concatenated.
// usage: npm run video:assemble -- <lessonId>      (requires ffmpeg + ffprobe on PATH)
// output: media/lessons/<lessonId>.mp4, which the app links to that lesson automatically.
//
// ffmpeg is always called without a shell (execFile) and slide text is passed through files,
// so quotes, colons, % or $(...) in LLM-written text can neither break the render nor run commands.
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync, writeFileSync } from "fs";
import path from "path";
import {
  audioDuration, fail, filterValue, findFont, lessonDir, lessonIdFromArgs, outputPath, readScript, run, wrap,
} from "./common";

const W = 1280, H = 720, FPS = 30;
const TAIL_SEC = 0.6; // short pause after each segment's narration

// background / accent per skill
const THEMES: Record<string, { bg: string; accent: string }> = {
  contentCreation: { bg: "0x1d2550", accent: "0x5b7cfa" },
  photography: { bg: "0x16302a", accent: "0x3ccf91" },
  cooking: { bg: "0x3a1f12", accent: "0xf5a524" },
};
const DEFAULT_THEME = { bg: "0x1f2933", accent: "0x5b7cfa" };

const lessonId = lessonIdFromArgs();
const script = readScript(lessonId);
const dir = lessonDir(lessonId);
const theme = THEMES[script.skill ?? ""] ?? DEFAULT_THEME;
const font = findFont(false);
const fontBold = findFont(true) ?? font;
const fontOpt = (f?: string) => (f ? `fontfile=${filterValue(f)}:` : "");
if (!font) console.warn("⚠ no font file found; relying on ffmpeg's fontconfig. Set VIDEO_FONT_FILE if text is missing.");

// Render next to the final file, then rename: an interrupted render never shows up in the app as a broken video.
const out = outputPath(lessonId);
const partial = out.replace(/\.mp4$/, ".partial.mp4");
mkdirSync(path.dirname(out), { recursive: true });

const n = script.segments.length;
for (let i = 0; i < n; i++) {
  if (!existsSync(path.join(dir, `narration-${String(i).padStart(2, "0")}.mp3`))) {
    fail(`Narration for segment ${i + 1} is missing. Run: npm run video:narrate -- ${lessonId}`);
  }
}

if (script.style === "scenario") {
  const { renderCartoon } = await import("./cartoon/render");
  console.log(`rendering cartoon scenario (${n} lines)…`);
  try {
    const r = await renderCartoon(script, dir, partial);
    renameSync(partial, out);
    console.log(`assembled ${out} (${r.seconds.toFixed(1)}s) — the app now plays it for lesson ${lessonId}`);
  } catch (e: any) {
    fail(`Cartoon render failed: ${e.message}`);
  }
  process.exit(0);
}

// clear clips and text files from an earlier run, so a shorter script can't pick up stale clips
for (const f of readdirSync(dir)) if (/^(clip-\d+\.mp4|text-\d+\.txt|meta-\d+\.txt|title\.txt|concat\.txt)$/.test(f)) rmSync(path.join(dir, f));

writeFileSync(path.join(dir, "title.txt"), wrap(script.title, 60, 1));

script.segments.forEach((seg, i) => {
  const nn = String(i).padStart(2, "0");
  const body = seg.onScreenText.trim() || script.title;
  writeFileSync(path.join(dir, `text-${nn}.txt`), wrap(body, 28, 5));
  writeFileSync(path.join(dir, `meta-${nn}.txt`), `${i + 1} / ${n}`);

  const audio = `narration-${nn}.mp3`;
  const dur = (audioDuration(path.join(dir, audio)) + TAIL_SEC).toFixed(2);
  const progressW = Math.round((W * (i + 1)) / n);

  const video = [
    // header band with the lesson title, accent rule underneath
    `drawbox=x=0:y=0:w=iw:h=96:color=black@0.28:t=fill`,
    `drawbox=x=0:y=96:w=iw:h=4:color=${theme.accent}:t=fill`,
    `drawtext=${fontOpt(fontBold)}textfile=${filterValue("title.txt")}:expansion=none:fontsize=34:fontcolor=white@0.92:x=60:y=(96-text_h)/2`,
    // key point, centred, fading in over 0.6 s
    `drawtext=${fontOpt(fontBold)}textfile=${filterValue(`text-${nn}.txt`)}:expansion=none:fontsize=62:line_spacing=20:fontcolor=white` +
      `:x=(w-text_w)/2:y=(h-text_h)/2+30:alpha='min(1,t/0.6)'`,
    // footer: segment counter and lesson progress bar
    `drawtext=${fontOpt(font)}textfile=${filterValue(`meta-${nn}.txt`)}:expansion=none:fontsize=26:fontcolor=white@0.6:x=w-text_w-60:y=h-62`,
    `drawbox=x=0:y=ih-8:w=iw:h=8:color=white@0.12:t=fill`,
    `drawbox=x=0:y=ih-8:w=${progressW}:h=8:color=${theme.accent}:t=fill`,
  ].join(",");

  try {
    run("ffmpeg", [
      "-y", "-loglevel", "error",
      "-f", "lavfi", "-i", `color=c=${theme.bg}:s=${W}x${H}:r=${FPS}`,
      "-i", audio,
      "-filter_complex", `[0:v]${video}[v];[1:a]aresample=44100,aformat=channel_layouts=stereo,apad[a]`,
      "-map", "[v]", "-map", "[a]", "-t", dur,
      "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-tune", "stillimage", "-pix_fmt", "yuv420p",
      "-c:a", "aac", "-b:a", "128k",
      `clip-${nn}.mp4`,
    ], dir);
  } catch (e: any) {
    fail(`Rendering segment ${i + 1}/${n} failed.\n${e.message}`);
  }
  console.log(`rendered segment ${i + 1}/${n} (${dur}s)`);
});

// concat the clips (entries are relative to the list file's own folder)
writeFileSync(
  path.join(dir, "concat.txt"),
  script.segments.map((_, i) => `file 'clip-${String(i).padStart(2, "0")}.mp4'`).join("\n") + "\n"
);
run("ffmpeg", ["-y", "-loglevel", "error", "-f", "concat", "-safe", "0", "-i", path.join(dir, "concat.txt"), "-c", "copy", "-movflags", "+faststart", partial]);
renameSync(partial, out);
console.log(`assembled ${out} (${audioDuration(out).toFixed(1)}s) — the app now plays it for lesson ${lessonId}`);
