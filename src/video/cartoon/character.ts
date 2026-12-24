// Original flat 2D cartoon characters, drawn from vector shapes (no image assets).
// Coordinates are local to the character: origin at the feet, facing right (+x), y up is negative.
import type { SKRSContext2D } from "@napi-rs/canvas";
import type { Pose } from "../common";

type Ctx = SKRSContext2D;
type V = [number, number];

export interface Look {
  skin: string; skinShade: string; blush: string;
  hair: string; hairStyle: "bun" | "short";
  top: string; topShade: string; topStyle: "kurta" | "hoodie";
  bottom: string; shoes: string;
  glasses?: boolean;
  trim: string; // kurta border / hoodie strings
}

export const TUTOR_LOOK: Look = {
  skin: "#c68a5c", skinShade: "#ad744a", blush: "#e0846f",
  hair: "#2a1b14", hairStyle: "bun",
  top: "#2a9d8f", topShade: "#21867a", topStyle: "kurta",
  bottom: "#f1e3c6", shoes: "#6b3f26",
  glasses: true, trim: "#e9c46a",
};

export const LEARNER_LOOK: Look = {
  skin: "#dba57b", skinShade: "#c48d63", blush: "#ea8d78",
  hair: "#1d1714", hairStyle: "short",
  top: "#f28c38", topShade: "#d9772a", topStyle: "hoodie",
  bottom: "#33507a", shoes: "#f5f5f5",
  trim: "#ffffff",
};

type Mood = "neutral" | "happy" | "confused" | "think" | "curious";

// Hand targets for the front arm (towards the board) and the back arm, plus elbow bend direction and mood.
interface PoseDef { front: V; back: V; frontBend: 1 | -1; backBend: 1 | -1; mood: Mood; frontHand?: "open" | "point" | "thumb" }
const POSES: Record<Pose, PoseDef> = {
  idle:     { front: [64, -126], back: [-64, -126], frontBend: -1, backBend: 1, mood: "neutral" },
  explain:  { front: [150, -236], back: [-64, -126], frontBend: 1, backBend: 1, mood: "neutral", frontHand: "open" },
  point:    { front: [138, -392], back: [-64, -126], frontBend: 1, backBend: 1, mood: "curious", frontHand: "point" },
  think:    { front: [30, -300], back: [16, -214], frontBend: -1, backBend: -1, mood: "think" },
  thumbsup: { front: [118, -250], back: [-64, -126], frontBend: 1, backBend: 1, mood: "happy", frontHand: "thumb" },
  wave:     { front: [104, -412], back: [-64, -126], frontBend: 1, backBend: 1, mood: "happy", frontHand: "open" },
  confused: { front: [74, -402], back: [-64, -126], frontBend: 1, backBend: 1, mood: "confused" },
  ask:      { front: [66, -478], back: [-64, -126], frontBend: 1, backBend: 1, mood: "curious", frontHand: "open" },
  happy:    { front: [118, -424], back: [-118, -424], frontBend: 1, backBend: -1, mood: "happy", frontHand: "open" },
  shrug:    { front: [112, -214], back: [-112, -214], frontBend: -1, backBend: 1, mood: "confused", frontHand: "open" },
};

export interface CharState {
  x: number; y: number; scale: number; facing: 1 | -1;
  t: number; // seconds, drives idle motion
  pose: Pose; prevPose: Pose; blend: number; // 0 = prevPose, 1 = pose
  mouth: number; // 0 closed .. 1 wide open (talking)
  blink: number; // 0 open .. 1 closed
  talking: boolean;
  seed: number;
}

const SHOULDER_Y = -272, SHOULDER_X = 46, UPPER = 76, FORE = 72;
const HEAD: V = [6, -352], HEAD_R = 64;

const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const ease = (k: number) => (k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);

/** Two-bone IK: elbow and hand positions reaching for target (clamped to arm length). */
function reach(s: V, target: V, bend: 1 | -1): { e: V; h: V } {
  let dx = target[0] - s[0], dy = target[1] - s[1];
  let d = Math.hypot(dx, dy);
  const max = UPPER + FORE - 1, min = Math.abs(UPPER - FORE) + 8;
  const c = Math.min(max, Math.max(min, d)) / (d || 1);
  dx *= c; dy *= c; d = Math.hypot(dx, dy);
  const base = Math.atan2(dy, dx);
  const cosB = Math.min(1, Math.max(-1, (UPPER * UPPER + d * d - FORE * FORE) / (2 * UPPER * d)));
  const ang = base + bend * Math.acos(cosB);
  return { e: [s[0] + UPPER * Math.cos(ang), s[1] + UPPER * Math.sin(ang)], h: [s[0] + dx, s[1] + dy] };
}

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function limb(ctx: Ctx, a: V, b: V, c: V, width: number, color: string, foreColor = color) {
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.strokeStyle = color; ctx.lineWidth = width;
  ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...b); ctx.stroke();
  ctx.strokeStyle = foreColor; ctx.lineWidth = width - 3;
  ctx.beginPath(); ctx.moveTo(...b); ctx.lineTo(...c); ctx.stroke();
}

function hand(ctx: Ctx, look: Look, e: V, h: V, kind: PoseDef["frontHand"]) {
  const ang = Math.atan2(h[1] - e[1], h[0] - e[0]);
  ctx.save();
  ctx.translate(...h); ctx.rotate(ang);
  ctx.fillStyle = look.skin;
  if (kind === "thumb") {
    ctx.beginPath(); ctx.arc(4, 0, 16, 0, Math.PI * 2); ctx.fill();
    ctx.save(); ctx.rotate(-ang); roundRect(ctx, -2, -34, 12, 26, 6); ctx.fill(); ctx.restore(); // thumb straight up
  } else if (kind === "point") {
    ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fill();
    roundRect(ctx, 6, -4, 24, 9, 4.5); ctx.fill();
  } else if (kind === "open") {
    ctx.beginPath(); ctx.ellipse(3, 0, 15, 13, 0, 0, Math.PI * 2); ctx.fill();
    for (let i = -1; i <= 1; i++) { roundRect(ctx, 10, i * 6.5 - 3, 14, 6, 3); ctx.fill(); }
  } else {
    ctx.beginPath(); ctx.arc(0, 0, 13, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}

function arm(ctx: Ctx, look: Look, side: 1 | -1, target: V, bend: 1 | -1, kind?: PoseDef["frontHand"]) {
  const s: V = [side * SHOULDER_X, SHOULDER_Y];
  const { e, h } = reach(s, target, bend);
  const sleeve = side === 1 ? look.top : look.topShade;
  const cuff: V = [lerp(e[0], h[0], 0.62), lerp(e[1], h[1], 0.62)];
  // darker outline first, so an arm in front of the body stays visible against the same-coloured shirt
  if (side === 1) limb(ctx, s, e, cuff, 31, look.topShade);
  // kurta/hoodie sleeve covers the upper arm and most of the forearm
  limb(ctx, s, e, cuff, 26, sleeve);
  ctx.strokeStyle = look.skin; ctx.lineWidth = 17; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(lerp(e[0], h[0], 0.6), lerp(e[1], h[1], 0.6)); ctx.lineTo(...h); ctx.stroke();
  hand(ctx, look, e, h, kind);
}

function legs(ctx: Ctx, look: Look) {
  ctx.fillStyle = look.bottom;
  roundRect(ctx, -40, -160, 32, 150, 14); ctx.fill();
  roundRect(ctx, 6, -160, 32, 150, 14); ctx.fill();
  ctx.fillStyle = look.shoes;
  ctx.beginPath(); ctx.ellipse(-22, -6, 26, 12, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(30, -6, 26, 12, 0, 0, Math.PI * 2); ctx.fill();
}

function torso(ctx: Ctx, look: Look) {
  if (look.topStyle === "kurta") {
    ctx.fillStyle = look.top;
    ctx.beginPath();
    ctx.moveTo(-58, -282); ctx.quadraticCurveTo(0, -300, 64, -282);
    ctx.lineTo(80, -96); ctx.quadraticCurveTo(4, -84, -74, -96); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = look.trim; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(-72, -104); ctx.quadraticCurveTo(4, -92, 78, -104); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(6, -290); ctx.lineTo(6, -236); ctx.stroke(); // placket
  } else {
    ctx.fillStyle = look.top;
    roundRect(ctx, -60, -292, 126, 150, 34); ctx.fill();
    ctx.fillStyle = look.topShade;
    roundRect(ctx, -34, -196, 76, 34, 12); ctx.fill(); // pocket
    ctx.strokeStyle = look.trim; ctx.lineWidth = 4; ctx.lineCap = "round";
    ctx.beginPath(); ctx.moveTo(-6, -284); ctx.lineTo(-10, -246); ctx.moveTo(18, -284); ctx.lineTo(22, -246); ctx.stroke();
    ctx.fillStyle = look.topShade; // hood behind neck
    ctx.beginPath(); ctx.ellipse(2, -290, 46, 14, 0, 0, Math.PI * 2); ctx.fill();
  }
}

function hairBack(ctx: Ctx, look: Look) {
  ctx.fillStyle = look.hair;
  if (look.hairStyle === "bun") {
    ctx.beginPath(); ctx.arc(-14, -430, 30, 0, Math.PI * 2); ctx.fill(); // bun
    ctx.beginPath(); ctx.arc(HEAD[0], HEAD[1] - 4, HEAD_R + 6, Math.PI * 0.9, Math.PI * 2.1); ctx.fill();
    ctx.beginPath(); ctx.ellipse(-44, -330, 26, 52, 0.15, 0, Math.PI * 2); ctx.fill(); // back of hair
  }
}

function hairFront(ctx: Ctx, look: Look) {
  ctx.fillStyle = look.hair;
  ctx.beginPath();
  if (look.hairStyle === "bun") {
    // side-parted top that sweeps back
    ctx.moveTo(-58, -352);
    ctx.quadraticCurveTo(-56, -424, 10, -422);
    ctx.quadraticCurveTo(66, -418, 70, -372);
    ctx.quadraticCurveTo(30, -398, -10, -386);
    ctx.quadraticCurveTo(-36, -378, -58, -352);
  } else {
    // short spiky fringe
    ctx.moveTo(-60, -344);
    ctx.quadraticCurveTo(-64, -420, 4, -424);
    ctx.quadraticCurveTo(70, -424, 72, -366);
    ctx.lineTo(56, -380); ctx.lineTo(46, -364); ctx.lineTo(30, -384); ctx.lineTo(16, -366);
    ctx.lineTo(0, -386); ctx.lineTo(-14, -368); ctx.lineTo(-30, -384); ctx.lineTo(-42, -360);
    ctx.closePath();
  }
  ctx.fill();
}

function face(ctx: Ctx, look: Look, st: CharState, mood: Mood) {
  const fx = HEAD[0] + 8; // features sit slightly forward: a three-quarter look towards the board
  // ears
  ctx.fillStyle = look.skinShade;
  ctx.beginPath(); ctx.ellipse(-54, -348, 11, 15, 0, 0, Math.PI * 2); ctx.fill();
  // head
  ctx.fillStyle = look.skin;
  ctx.beginPath(); ctx.arc(HEAD[0], HEAD[1], HEAD_R, 0, Math.PI * 2); ctx.fill();
  // cheeks
  ctx.fillStyle = look.blush; ctx.globalAlpha = 0.35;
  ctx.beginPath(); ctx.ellipse(fx - 30, -326, 11, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.ellipse(fx + 38, -326, 11, 7, 0, 0, Math.PI * 2); ctx.fill();
  ctx.globalAlpha = 1;

  // eyes (blink squashes them)
  const lookUp = mood === "think" ? -4 : 0;
  const eh = Math.max(1.5, 9 * (1 - st.blink));
  ctx.fillStyle = "#1c1412";
  for (const ex of [fx - 20, fx + 24]) {
    ctx.beginPath(); ctx.ellipse(ex, -352 + lookUp, 6.5, eh, 0, 0, Math.PI * 2); ctx.fill();
  }
  if (st.blink < 0.5) {
    ctx.fillStyle = "#ffffff";
    for (const ex of [fx - 20, fx + 24]) { ctx.beginPath(); ctx.arc(ex + 2, -355 + lookUp, 2.2, 0, Math.PI * 2); ctx.fill(); }
  }

  // brows
  ctx.strokeStyle = look.hair; ctx.lineWidth = 5; ctx.lineCap = "round";
  const brow = (x: number, lift: number, tilt: number) => {
    ctx.beginPath(); ctx.moveTo(x - 10, -370 - lift + tilt); ctx.quadraticCurveTo(x, -376 - lift, x + 10, -370 - lift - tilt); ctx.stroke();
  };
  if (mood === "confused") { brow(fx - 20, 2, 3); brow(fx + 24, 9, -1); }
  else if (mood === "curious" || mood === "think") { brow(fx - 20, 6, 0); brow(fx + 24, 6, 0); }
  else if (mood === "happy") { brow(fx - 20, 5, 0); brow(fx + 24, 5, 0); }
  else { brow(fx - 20, 2, 0); brow(fx + 24, 2, 0); }

  // glasses
  if (look.glasses) {
    ctx.strokeStyle = "#3a2a22"; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(fx - 20, -352, 15, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(fx + 24, -352, 15, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(fx - 5, -354); ctx.quadraticCurveTo(fx + 2, -358, fx + 9, -354); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(fx - 35, -354); ctx.lineTo(-50, -356); ctx.stroke();
  }

  // nose
  ctx.strokeStyle = look.skinShade; ctx.lineWidth = 3.5;
  ctx.beginPath(); ctx.moveTo(fx + 4, -342); ctx.quadraticCurveTo(fx + 10, -332, fx + 2, -330); ctx.stroke();

  // mouth
  const mx = fx + 4, my = -314;
  if (st.mouth > 0.06) {
    const open = st.mouth;
    ctx.fillStyle = "#5b1f1d";
    ctx.beginPath(); ctx.ellipse(mx, my, 15 - 3 * open, 3 + 13 * open, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#e07a73";
    ctx.beginPath(); ctx.ellipse(mx, my + 2 + 8 * open, 8 - 2 * open, 2 + 4 * open, 0, 0, Math.PI); ctx.fill();
  } else {
    ctx.strokeStyle = "#5b1f1d"; ctx.lineWidth = 4; ctx.lineCap = "round";
    ctx.beginPath();
    if (mood === "happy") {
      ctx.moveTo(mx - 15, my - 4); ctx.quadraticCurveTo(mx, my + 12, mx + 15, my - 4);
    } else if (mood === "confused") {
      ctx.moveTo(mx - 10, my + 2); ctx.quadraticCurveTo(mx - 3, my - 3, mx + 3, my + 1); ctx.quadraticCurveTo(mx + 8, my + 4, mx + 12, my - 1);
    } else if (mood === "think") {
      ctx.moveTo(mx - 6, my + 1); ctx.lineTo(mx + 8, my - 1);
    } else {
      ctx.moveTo(mx - 12, my - 2); ctx.quadraticCurveTo(mx, my + 6, mx + 12, my - 2);
    }
    ctx.stroke();
  }
}

/** Front-arm target with per-pose motion (waving, scratching, talking gestures). */
function animatedTargets(pose: Pose, st: CharState): { front: V; back: V } {
  const d = POSES[pose];
  const f: V = [...d.front], b: V = [...d.back];
  const t = st.t + st.seed;
  if (pose === "wave") { f[0] += Math.sin(t * 9) * 22; }
  if (pose === "confused") { f[0] += Math.sin(t * 14) * 5; f[1] += Math.cos(t * 14) * 4; }
  if (st.talking && (pose === "explain" || pose === "shrug")) { f[0] += Math.sin(t * 3.1) * 10; f[1] += Math.sin(t * 4.3) * 9; }
  if (st.talking && pose === "idle") { f[0] += 18 + Math.sin(t * 3) * 6; f[1] -= 30; }
  return { front: f, back: b };
}

export function drawCharacter(ctx: Ctx, look: Look, st: CharState) {
  const k = ease(Math.min(1, Math.max(0, st.blend)));
  const a = animatedTargets(st.prevPose, st), b = animatedTargets(st.pose, st);
  const front: V = [lerp(a.front[0], b.front[0], k), lerp(a.front[1], b.front[1], k)];
  const back: V = [lerp(a.back[0], b.back[0], k), lerp(a.back[1], b.back[1], k)];
  const def = k < 0.5 ? POSES[st.prevPose] : POSES[st.pose];
  const mood = st.talking && def.mood === "neutral" ? "neutral" : def.mood;

  const t = st.t + st.seed;
  const breathe = Math.sin(t * 2.1) * 2.2;
  const headTilt = (mood === "confused" ? 0.1 : mood === "think" ? -0.07 : 0) + (st.talking ? Math.sin(t * 5.3) * 0.025 : Math.sin(t * 0.9) * 0.015);

  ctx.save();
  ctx.translate(st.x, st.y);
  ctx.scale(st.facing * st.scale, st.scale);

  // soft shadow
  ctx.fillStyle = "rgba(0,0,0,0.14)";
  ctx.beginPath(); ctx.ellipse(4, 0, 82, 13, 0, 0, Math.PI * 2); ctx.fill();

  ctx.translate(0, breathe);
  arm(ctx, look, -1, back, def.backBend);
  legs(ctx, look);
  ctx.translate(0, -breathe * 0.5);
  torso(ctx, look);
  // neck
  ctx.fillStyle = look.skinShade;
  roundRect(ctx, -10, -306, 30, 26, 8); ctx.fill();

  ctx.save();
  ctx.translate(HEAD[0], HEAD[1] + 50); ctx.rotate(headTilt); ctx.translate(-HEAD[0], -(HEAD[1] + 50));
  hairBack(ctx, look);
  face(ctx, look, st, mood);
  hairFront(ctx, look);
  ctx.restore();

  arm(ctx, look, 1, front, def.frontBend, def.frontHand);
  ctx.restore();
}

/** Deterministic blinking: a ~0.14 s blink every 2.6–4.6 s, different per character. */
export function blinkAt(t: number, seed: number): number {
  let start = 0.8 + seed;
  let i = 0;
  while (start < t - 0.2) start += 2.6 + ((Math.sin((i++ + seed) * 12.9898) * 43758.5453) % 1 + 1) % 1 * 2.0;
  const p = (t - start) / 0.14;
  return p >= 0 && p <= 1 ? Math.sin(p * Math.PI) : 0;
}
