// Draws the web app's artwork (public/img/) with the same characters and scenes as the lesson videos.
// usage: npm run ui:art      (only needed after changing character.ts or scene.ts; the images are in git)
import { createCanvas } from "@napi-rs/canvas";
import { mkdirSync, writeFileSync } from "fs";
import path from "path";
import type { Pose } from "../common";
import { drawCharacter, LEARNER_LOOK, TUTOR_LOOK } from "./character";
import { drawBackground, H, W } from "./scene";

const OUT = path.join("public", "img");
mkdirSync(OUT, { recursive: true });

for (const skill of ["contentCreation", "photography", "cooking"]) {
  const c = createCanvas(W, H);
  drawBackground(c.getContext("2d"), skill);
  writeFileSync(path.join(OUT, `scene-${skill}.webp`), c.toBuffer("image/webp", 85));
}

const CAST = { asha: { look: TUTOR_LOOK, facing: -1 as const }, rohan: { look: LEARNER_LOOK, facing: 1 as const } };
function character(who: keyof typeof CAST, pose: Pose, mouth = 0) {
  const c = createCanvas(420, 560); // same box for every pose, feet at the bottom, so poses can be swapped in place
  drawCharacter(c.getContext("2d"), CAST[who].look, {
    x: 210, y: 545, scale: 1.05, facing: CAST[who].facing, t: 0, pose, prevPose: pose, blend: 1, mouth, blink: 0, talking: false, seed: 0,
  });
  return c;
}
for (const who of ["asha", "rohan"] as const) {
  for (const pose of ["wave", "explain", "happy", "idle"] as Pose[]) {
    writeFileSync(path.join(OUT, `${who}-${pose}.webp`), character(who, pose).toBuffer("image/webp", 90));
  }
  // the same pose with the mouth closed, half open and open: the app swaps these while an answer is read aloud
  for (const [i, mouth] of [0, 0.4, 0.85].entries()) {
    writeFileSync(path.join(OUT, `${who}-talk${i}.webp`), character(who, "explain", mouth).toBuffer("image/webp", 90));
  }
  // round chat avatar: head and shoulders
  const a = createCanvas(160, 160);
  a.getContext("2d").drawImage(character(who, "happy"), 120, 85, 180, 180, 0, 0, 160, 160);
  writeFileSync(path.join(OUT, `${who}-face.webp`), a.toBuffer("image/webp", 90));
}
// app icon: both faces stay inside the middle 80%, which round and square phone masks never cut
const icon = createCanvas(512, 512);
const g = icon.getContext("2d");
g.fillStyle = "#ffd24a";
g.fillRect(0, 0, 512, 512);
g.drawImage(character("rohan", "idle"), 172 - 210 * 1.4, 10, 420 * 1.4, 560 * 1.4); // the bodies run off the bottom edge
g.drawImage(character("asha", "idle"), 335 - 210 * 1.4, 10, 420 * 1.4, 560 * 1.4);
for (const size of [180, 192, 512]) {
  const c = createCanvas(size, size);
  c.getContext("2d").drawImage(icon, 0, 0, size, size);
  writeFileSync(path.join(OUT, `app-${size}.png`), c.toBuffer("image/png"));
}
console.log(`artwork written to ${OUT}`);
process.exit(0);
