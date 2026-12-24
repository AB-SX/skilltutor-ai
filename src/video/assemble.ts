// STEP 3 — assemble MP4: narration audio + caption slides rendered from the same script JSON.
// usage: npm run video:assemble   (requires ffmpeg installed)
import { readFileSync, writeFileSync, mkdirSync, readdirSync } from "fs";
import { execSync } from "child_process";

mkdirSync("media/lessons", { recursive: true });
const script = JSON.parse(readFileSync("build/script.json", "utf8"));

// 3a. one caption slide (PNG) per segment via ffmpeg drawtext
script.segments.forEach((seg: any, i: number) => {
  const n = String(i).padStart(2, "0");
  const label = seg.onScreenText.replace(/["\\]/g, "").slice(0, 80);
  execSync(
    `ffmpeg -y -f lavfi -i color=c=white:s=1280x720:d=${seg.durationSec} -vf "drawtext=text='${label}':fontsize=48:x=60:y=600" build/slide-${n}.png`
  );
  // 3b. pair slide + narration into one clip
  execSync(
    `ffmpeg -y -loop 1 -i build/slide-${n}.png -i build/narration-${n}.mp3 -c:v libx264 -c:a aac -shortest -pix_fmt yuv420p build/clip-${n}.mp4`
  );
});

// 3c. concat clips
const list = readdirSync("build").filter((f) => f.startsWith("clip-")).sort()
  .map((f) => `file 'build/${f}'`).join("\n");
writeFileSync("build/concat.txt", list);
execSync(`ffmpeg -y -f concat -safe 0 -i build/concat.txt -c copy media/lessons/lesson.mp4`);
console.log("assembled media/lessons/lesson.mp4");
