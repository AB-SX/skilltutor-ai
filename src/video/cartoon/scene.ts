// Backgrounds per skill (drawn once) and the animated teaching board (drawn every frame).
import type { SKRSContext2D } from "@napi-rs/canvas";
import type { Segment } from "../common";

type Ctx = SKRSContext2D;

export const W = 1280, H = 720;
export const FEET_Y = 604;
export const BOARD = { x: 366, y: 34, w: 548, h: 392 };
export const FONT = "TutorSans", FONT_BOLD = "TutorSansBold";

export interface Theme { accent: string; accentDark: string; label: string }
export const THEMES: Record<string, Theme> = {
  contentCreation: { accent: "#5b6cf0", accentDark: "#3e4bc4", label: "Content Creation" },
  photography: { accent: "#22a06b", accentDark: "#177a50", label: "Photography" },
  cooking: { accent: "#e8892b", accentDark: "#bf6a16", label: "Cooking" },
};
export const DEFAULT_THEME: Theme = { accent: "#5b6cf0", accentDark: "#3e4bc4", label: "SkillTutor AI" };

const rr = (ctx: Ctx, x: number, y: number, w: number, h: number, r: number) => { ctx.beginPath(); ctx.roundRect(x, y, w, h, r); };
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeOut = (k: number) => 1 - Math.pow(1 - clamp01(k), 3);

// ---------------------------------------------------------------- backgrounds

export function drawBackground(ctx: Ctx, skill: string | undefined) {
  if (skill === "photography") return outdoor(ctx);
  if (skill === "cooking") return kitchen(ctx);
  return studio(ctx);
}

function studio(ctx: Ctx) {
  let g = ctx.createLinearGradient(0, 0, 0, 470);
  g.addColorStop(0, "#f6ecdf"); g.addColorStop(1, "#efdfcb");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, 470);
  // wooden floor
  ctx.fillStyle = "#c99c72"; ctx.fillRect(0, 470, W, H - 470);
  ctx.strokeStyle = "rgba(90,55,30,0.18)"; ctx.lineWidth = 2;
  for (let y = 500; y < H; y += 34) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.fillStyle = "#e2cdb2"; ctx.fillRect(0, 462, W, 10);
  // ring light (left)
  ctx.strokeStyle = "#555"; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(86, 250); ctx.lineTo(86, 520); ctx.moveTo(86, 520); ctx.lineTo(56, 560); ctx.moveTo(86, 520); ctx.lineTo(116, 560); ctx.stroke();
  ctx.strokeStyle = "#fffbe8"; ctx.lineWidth = 16; ctx.beginPath(); ctx.arc(86, 200, 52, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = "rgba(255,240,180,0.45)"; ctx.lineWidth = 34; ctx.beginPath(); ctx.arc(86, 200, 52, 0, Math.PI * 2); ctx.stroke();
  // camera on tripod (right)
  ctx.strokeStyle = "#444"; ctx.lineWidth = 5;
  ctx.beginPath(); ctx.moveTo(1196, 300); ctx.lineTo(1160, 560); ctx.moveTo(1196, 300); ctx.lineTo(1232, 560); ctx.moveTo(1196, 300); ctx.lineTo(1196, 560); ctx.stroke();
  ctx.fillStyle = "#2d2d2d"; rr(ctx, 1160, 262, 74, 46, 8); ctx.fill();
  ctx.fillStyle = "#555"; ctx.beginPath(); ctx.arc(1154, 285, 17, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#e5484d"; ctx.beginPath(); ctx.arc(1222, 274, 5, 0, Math.PI * 2); ctx.fill();
  // wall posters
  ctx.fillStyle = "#ffd6a5"; rr(ctx, 980, 80, 110, 76, 6); ctx.fill();
  ctx.fillStyle = "#e5484d"; ctx.beginPath(); ctx.moveTo(1022, 100); ctx.lineTo(1050, 118); ctx.lineTo(1022, 136); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#cdeac0"; rr(ctx, 186, 96, 90, 64, 6); ctx.fill();
}

function outdoor(ctx: Ctx) {
  let g = ctx.createLinearGradient(0, 0, 0, 470);
  g.addColorStop(0, "#8fd0f3"); g.addColorStop(1, "#dff2fb");
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, 470);
  ctx.fillStyle = "#ffe08a"; ctx.beginPath(); ctx.arc(1130, 92, 44, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "rgba(255,255,255,0.9)";
  for (const [x, y, s] of [[180, 90, 1], [980, 150, 0.8], [300, 170, 0.7]]) {
    ctx.beginPath(); ctx.ellipse(x, y, 52 * s, 20 * s, 0, 0, Math.PI * 2); ctx.ellipse(x + 30 * s, y - 12 * s, 36 * s, 20 * s, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.fillStyle = "#9fd18b";
  ctx.beginPath(); ctx.moveTo(0, 430); ctx.quadraticCurveTo(260, 330, 560, 420); ctx.quadraticCurveTo(860, 340, W, 410); ctx.lineTo(W, 480); ctx.lineTo(0, 480); ctx.fill();
  ctx.fillStyle = "#7fbf6a"; ctx.fillRect(0, 470, W, H - 470);
  ctx.fillStyle = "#e8d7b0"; // path
  ctx.beginPath(); ctx.moveTo(560, 470); ctx.lineTo(720, 470); ctx.lineTo(900, H); ctx.lineTo(380, H); ctx.closePath(); ctx.fill();
  for (const [x, s] of [[70, 1.1], [1210, 1]]) { // trees
    ctx.fillStyle = "#8a5a3b"; rr(ctx, x - 12 * s, 300, 24 * s, 200, 6); ctx.fill();
    ctx.fillStyle = "#4f9a4a";
    ctx.beginPath(); ctx.arc(x, 270, 70 * s, 0, Math.PI * 2); ctx.arc(x - 44 * s, 310, 50 * s, 0, Math.PI * 2); ctx.arc(x + 44 * s, 310, 50 * s, 0, Math.PI * 2); ctx.fill();
  }
}

function kitchen(ctx: Ctx) {
  ctx.fillStyle = "#f7f1e6"; ctx.fillRect(0, 0, W, 470);
  ctx.strokeStyle = "rgba(160,140,110,0.22)"; ctx.lineWidth = 2; // tiles
  for (let x = 0; x < W; x += 48) { ctx.beginPath(); ctx.moveTo(x, 150); ctx.lineTo(x, 420); ctx.stroke(); }
  for (let y = 150; y < 420; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
  ctx.fillStyle = "#3f8f88"; // upper cabinets at the sides
  rr(ctx, -10, 20, 300, 120, 8); ctx.fill(); rr(ctx, 990, 20, 300, 120, 8); ctx.fill();
  ctx.fillStyle = "#d9b45a";
  for (const x of [140, 1140]) { rr(ctx, x - 20, 120, 40, 7, 3); ctx.fill(); }
  // counter
  ctx.fillStyle = "#e7d2b4"; ctx.fillRect(0, 400, W, 26);
  ctx.fillStyle = "#b98b5e"; ctx.fillRect(0, 426, W, H - 426);
  ctx.strokeStyle = "rgba(70,40,20,0.25)"; ctx.lineWidth = 3;
  for (let x = 160; x < W; x += 240) { ctx.beginPath(); ctx.moveTo(x, 440); ctx.lineTo(x, H); ctx.stroke(); }
  // stove + pot (right)
  ctx.fillStyle = "#3b3b3b"; rr(ctx, 1080, 386, 170, 18, 4); ctx.fill();
  ctx.fillStyle = "#9aa3ad"; rr(ctx, 1110, 330, 110, 58, 10); ctx.fill();
  ctx.fillStyle = "#7b858f"; rr(ctx, 1100, 324, 130, 12, 6); ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.75)"; ctx.lineWidth = 5; ctx.lineCap = "round";
  for (const x of [1140, 1168, 1196]) { ctx.beginPath(); ctx.moveTo(x, 312); ctx.bezierCurveTo(x - 12, 292, x + 12, 278, x, 256); ctx.stroke(); }
  // hanging ladle and spoon (left)
  ctx.strokeStyle = "#8a6d4c"; ctx.lineWidth = 6;
  for (const x of [70, 110, 150]) { ctx.beginPath(); ctx.moveTo(x, 170); ctx.lineTo(x, 270); ctx.stroke(); }
  ctx.fillStyle = "#8a6d4c";
  ctx.beginPath(); ctx.ellipse(70, 282, 15, 18, 0, 0, Math.PI * 2); ctx.ellipse(150, 280, 10, 14, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#c0392b"; ctx.beginPath(); ctx.arc(110, 286, 16, 0, Math.PI * 2); ctx.fill(); // chilli/tomato
}

// ---------------------------------------------------------------- text helpers

export function wrapLines(ctx: Ctx, text: string, maxW: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ").filter(Boolean);
  const lines: string[] = [];
  let cur = "";
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(next).width > maxW && cur) { lines.push(cur); cur = w; } else cur = next;
  }
  if (cur) lines.push(cur);
  if (lines.length > maxLines) {
    lines.length = maxLines;
    let last = lines[maxLines - 1];
    while (last && ctx.measureText(last + "…").width > maxW) last = last.slice(0, -1);
    lines[maxLines - 1] = last.trimEnd() + "…";
  }
  return lines;
}

/** Draws wrapped text centred on cx, top at y; shrinks the font until it fits maxLines. Returns the height used. */
function textBlock(ctx: Ctx, text: string, cx: number, y: number, maxW: number, size: number, maxLines: number, color: string, bold = true): number {
  let lines: string[] = [];
  for (; size >= 18; size -= 2) {
    ctx.font = `${size}px ${bold ? FONT_BOLD : FONT}`;
    lines = wrapLines(ctx, text, maxW, 99);
    if (lines.length <= maxLines) break;
  }
  lines = wrapLines(ctx, text, maxW, maxLines);
  ctx.fillStyle = color; ctx.textAlign = "center"; ctx.textBaseline = "top";
  const lh = size * 1.22;
  lines.forEach((l, i) => ctx.fillText(l, cx, y + i * lh));
  ctx.textAlign = "left";
  return lines.length * lh;
}

function tick(ctx: Ctx, x: number, y: number, s: number, color: string, k = 1) {
  ctx.strokeStyle = color; ctx.lineWidth = s * 0.22; ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.beginPath(); ctx.moveTo(x - s * 0.4, y);
  const k1 = clamp01(k * 2), k2 = clamp01(k * 2 - 1);
  ctx.lineTo(x - s * 0.4 + s * 0.3 * k1, y + s * 0.3 * k1);
  if (k2 > 0) ctx.lineTo(x - s * 0.1 + s * 0.55 * k2, y + s * 0.3 - s * 0.6 * k2);
  ctx.stroke();
}

function cross(ctx: Ctx, x: number, y: number, s: number, color: string) {
  ctx.strokeStyle = color; ctx.lineWidth = s * 0.22; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(x - s * 0.3, y - s * 0.3); ctx.lineTo(x + s * 0.3, y + s * 0.3);
  ctx.moveTo(x + s * 0.3, y - s * 0.3); ctx.lineTo(x - s * 0.3, y + s * 0.3); ctx.stroke();
}

// ---------------------------------------------------------------- the board

const PHASE_LABEL: Record<string, string> = { situation: "SCENARIO", question: "QUESTION", answer: "ANSWER", recap: "RECAP" };

export type BoardContent =
  | { kind: "title"; title: string; subtitle: string }
  | { kind: "segment"; seg: Segment }
  | { kind: "outro"; title: string };

/** Board frame + content. `local` is seconds since this content appeared, `span` its total duration. */
export function drawBoard(ctx: Ctx, theme: Theme, content: BoardContent, local: number, span: number) {
  const { x, y, w, h } = BOARD;
  // stand
  ctx.fillStyle = "#6b5a4b";
  ctx.fillRect(x + 70, y + h - 4, 10, 150); ctx.fillRect(x + w - 80, y + h - 4, 10, 150);
  // shadow + frame
  ctx.fillStyle = "rgba(0,0,0,0.12)"; rr(ctx, x + 6, y + 8, w, h, 18); ctx.fill();
  ctx.fillStyle = "#ffffff"; rr(ctx, x, y, w, h, 18); ctx.fill();
  ctx.strokeStyle = "#2f3640"; ctx.lineWidth = 6; rr(ctx, x, y, w, h, 18); ctx.stroke();

  const label = content.kind === "segment" ? PHASE_LABEL[content.seg.phase ?? "answer"] : content.kind === "title" ? theme.label.toUpperCase() : "WELL DONE";
  ctx.font = `18px ${FONT_BOLD}`;
  ctx.fillStyle = theme.accent; rr(ctx, x + 24, y + 18, ctx.measureText(label).width + 26, 34, 17); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.textBaseline = "middle";
  ctx.fillText(label, x + 37, y + 36); ctx.textBaseline = "alphabetic";

  const appear = easeOut(local / 0.35);
  ctx.save();
  ctx.globalAlpha = appear;
  ctx.translate(0, (1 - appear) * 12);
  const cx = x + w / 2, top = y + 68, innerW = w - 70;

  if (content.kind === "title") {
    textBlock(ctx, content.title, cx, top + 70, innerW, 46, 3, "#1f2933");
    textBlock(ctx, content.subtitle, cx, y + h - 70, innerW, 22, 1, "#6b7785", false);
  } else if (content.kind === "outro") {
    tick(ctx, cx, top + 90, 110, theme.accent, local / 0.6);
    textBlock(ctx, content.title, cx, top + 170, innerW, 38, 2, "#1f2933");
  } else {
    const seg = content.seg;
    const visual = seg.visual ?? "keyword";
    if (visual === "keyword") {
      textBlock(ctx, seg.onScreenText || "…", cx, top + 70, innerW, 50, 4, "#1f2933");
    } else {
      const used = textBlock(ctx, seg.onScreenText, cx, top, innerW, 32, 2, "#1f2933");
      const area = { x: x + 40, y: top + used + 14, w: w - 80, h: y + h - 26 - (top + used + 14) };
      const k = clamp01(local / Math.max(1.2, span * 0.8)); // progress of the diagram animation
      drawVisual(ctx, theme, seg, area, k, local);
    }
  }
  ctx.restore();
}

type Area = { x: number; y: number; w: number; h: number };

function drawVisual(ctx: Ctx, theme: Theme, seg: Segment, a: Area, k: number, t: number) {
  switch (seg.visual) {
    case "question": return questionCard(ctx, theme, a, t);
    case "checklist": return checklist(ctx, theme, a, seg.points ?? [], k);
    case "compare": return compare(ctx, a, seg.points ?? [], k);
    case "thirds_grid": return photoFrame(ctx, a, k, "thirds");
    case "leading_lines": return photoFrame(ctx, a, k, "lines");
    case "framing": return photoFrame(ctx, a, k, "framing");
    case "hook_timeline": return hookTimeline(ctx, theme, a, k, t);
    case "heat_dial": return heatDial(ctx, a, seg.level ?? "medium", k);
  }
}

function questionCard(ctx: Ctx, theme: Theme, a: Area, t: number) {
  const cx = a.x + a.w / 2, cy = a.y + a.h / 2, r = Math.min(a.h, a.w) * 0.36 * (1 + Math.sin(t * 3) * 0.03);
  ctx.fillStyle = theme.accent; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.font = `${Math.round(r * 1.3)}px ${FONT_BOLD}`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
  ctx.fillText("?", cx, cy + r * 0.05); ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
}

function checklist(ctx: Ctx, theme: Theme, a: Area, points: string[], k: number) {
  const items = points.length ? points : ["…"];
  const rowH = Math.min(52, a.h / items.length);
  items.forEach((p, i) => {
    const appear = clamp01(k * (items.length + 0.6) - i);
    if (appear <= 0) return;
    const y = a.y + i * rowH + rowH / 2;
    ctx.globalAlpha = appear;
    ctx.fillStyle = "#eef0ff"; rr(ctx, a.x + 30, y - 17, 34, 34, 8); ctx.fill();
    ctx.strokeStyle = theme.accent; ctx.lineWidth = 3; rr(ctx, a.x + 30, y - 17, 34, 34, 8); ctx.stroke();
    tick(ctx, a.x + 48, y - 2, 26, theme.accent, appear);
    ctx.fillStyle = "#1f2933"; ctx.font = `26px ${FONT}`; ctx.textBaseline = "middle";
    ctx.fillText(wrapLines(ctx, p, a.w - 110, 1)[0] ?? "", a.x + 80, y); ctx.textBaseline = "alphabetic";
  });
  ctx.globalAlpha = 1;
}

function compare(ctx: Ctx, a: Area, points: string[], k: number) {
  const [bad = "Wrong way", good = "Right way"] = points;
  const gap = 18, pw = (a.w - gap) / 2;
  const panel = (px: number, color: string, bg: string, text: string, good: boolean, appear: number) => {
    if (appear <= 0) return;
    ctx.globalAlpha = appear;
    ctx.fillStyle = bg; rr(ctx, px, a.y, pw, a.h, 14); ctx.fill();
    ctx.strokeStyle = color; ctx.lineWidth = 3; rr(ctx, px, a.y, pw, a.h, 14); ctx.stroke();
    if (good) tick(ctx, px + pw / 2, a.y + 38, 40, color, appear); else cross(ctx, px + pw / 2, a.y + 38, 40, color);
    textBlock(ctx, text, px + pw / 2, a.y + 76, pw - 28, 24, 3, "#1f2933", false);
  };
  panel(a.x, "#d64545", "#fdeeee", bad, false, clamp01(k * 3));
  panel(a.x + pw + gap, "#1f9d55", "#eaf7ef", good, true, clamp01(k * 3 - 1.2));
  ctx.globalAlpha = 1;
}

/** A small "photo" with a subject, demonstrating thirds / leading lines / framing. */
function photoFrame(ctx: Ctx, a: Area, k: number, mode: "thirds" | "lines" | "framing") {
  const fh = Math.min(a.h, (a.w * 2) / 3), fw = fh * 1.5;
  const fx = a.x + (a.w - fw) / 2, fy = a.y + (a.h - fh) / 2;
  ctx.save();
  rr(ctx, fx, fy, fw, fh, 8); ctx.clip();
  const sky = ctx.createLinearGradient(0, fy, 0, fy + fh);
  sky.addColorStop(0, "#9ad4f5"); sky.addColorStop(0.62, "#e6f5fc"); sky.addColorStop(0.62, "#8bc47a"); sky.addColorStop(1, "#6faa5e");
  ctx.fillStyle = sky; ctx.fillRect(fx, fy, fw, fh);

  let sx = fx + fw / 2, sy = fy + fh * 0.62;
  if (mode === "thirds") {
    const m = easeOut((k - 0.25) / 0.45); // subject slides from centre to the right third
    sx = fx + fw * (0.5 + (2 / 3 - 0.5) * m);
  }
  if (mode === "lines") {
    const m = easeOut(k / 0.6);
    ctx.fillStyle = "#cdb58a";
    ctx.beginPath(); ctx.moveTo(fx + fw * 0.2, fy + fh); ctx.lineTo(fx + fw * 0.8, fy + fh);
    ctx.lineTo(fx + fw * 0.53, fy + fh * 0.62); ctx.lineTo(fx + fw * 0.47, fy + fh * 0.62); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = "#e5484d"; ctx.lineWidth = 4; ctx.setLineDash([10, 8]);
    for (const [x0, x1] of [[0.2, 0.47], [0.8, 0.53]]) {
      ctx.beginPath(); ctx.moveTo(fx + fw * x0, fy + fh);
      ctx.lineTo(fx + fw * (x0 + (x1 - x0) * m), fy + fh - fh * 0.38 * m); ctx.stroke();
    }
    ctx.setLineDash([]);
  }
  if (mode === "framing") {
    const m = easeOut(k / 0.6);
    ctx.fillStyle = "#7a5a3e"; // an archway closing in around the subject
    const inset = fw * 0.16 * m;
    ctx.fillRect(fx, fy, inset, fh); ctx.fillRect(fx + fw - inset, fy, inset, fh);
    ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx + fw, fy); ctx.lineTo(fx + fw, fy + fh * 0.18 * m + 1);
    ctx.quadraticCurveTo(fx + fw / 2, fy + fh * 0.05, fx, fy + fh * 0.18 * m + 1); ctx.closePath(); ctx.fill();
  }
  // subject: a little person
  const s = fh / 200;
  ctx.fillStyle = "#e5484d"; rr(ctx, sx - 14 * s, sy - 46 * s, 28 * s, 46 * s, 10 * s); ctx.fill();
  ctx.fillStyle = "#c68a5c"; ctx.beginPath(); ctx.arc(sx, sy - 60 * s, 14 * s, 0, Math.PI * 2); ctx.fill();

  if (mode === "thirds") { // grid fades in
    ctx.globalAlpha = clamp01(k / 0.25);
    ctx.strokeStyle = "rgba(255,255,255,0.95)"; ctx.lineWidth = 2.5; ctx.setLineDash([8, 6]);
    for (const f of [1 / 3, 2 / 3]) {
      ctx.beginPath(); ctx.moveTo(fx + fw * f, fy); ctx.lineTo(fx + fw * f, fy + fh); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(fx, fy + fh * f); ctx.lineTo(fx + fw, fy + fh * f); ctx.stroke();
    }
    ctx.setLineDash([]); ctx.globalAlpha = 1;
    const hit = clamp01((k - 0.7) / 0.15);
    if (hit > 0) { ctx.strokeStyle = "#ffd43b"; ctx.lineWidth = 5; ctx.beginPath(); ctx.arc(fx + fw * (2 / 3), fy + fh * (2 / 3) - 20 * s, 26 * s * hit + 4, 0, Math.PI * 2); ctx.stroke(); }
  }
  ctx.restore();
  ctx.strokeStyle = "#2f3640"; ctx.lineWidth = 4; rr(ctx, fx, fy, fw, fh, 8); ctx.stroke();
}

function hookTimeline(ctx: Ctx, theme: Theme, a: Area, k: number, t: number) {
  const bx = a.x + 20, bw = a.w - 40, by = a.y + a.h * 0.45, bh = 34;
  ctx.fillStyle = "#e7e9ee"; rr(ctx, bx, by, bw, bh, 17); ctx.fill();
  const hookW = bw * 0.12;
  ctx.fillStyle = theme.accent; ctx.globalAlpha = 0.75 + 0.25 * Math.sin(t * 5);
  rr(ctx, bx, by, hookW, bh, 17); ctx.fill(); ctx.globalAlpha = 1;
  // playhead sweeps across
  const px = bx + bw * clamp01(k);
  ctx.fillStyle = "#1f2933"; ctx.fillRect(px - 2, by - 14, 4, bh + 28);
  ctx.font = `22px ${FONT_BOLD}`; ctx.fillStyle = theme.accentDark; ctx.textAlign = "center";
  ctx.fillText("0–3s: HOOK", bx + hookW / 2 + 40, by - 24);
  ctx.font = `20px ${FONT}`; ctx.fillStyle = "#6b7785";
  ctx.fillText("0s", bx + 8, by + bh + 30); ctx.fillText("30s", bx + bw - 14, by + bh + 30);
  ctx.textAlign = "left";
}

function heatDial(ctx: Ctx, a: Area, level: "low" | "medium" | "high", k: number) {
  const cx = a.x + a.w / 2, cy = a.y + a.h * 0.86, r = Math.min(a.w * 0.36, a.h * 0.78);
  const zones: [string, string][] = [["#4c9be8", "LOW"], ["#f0a030", "MEDIUM"], ["#e5484d", "HIGH"]];
  zones.forEach(([c], i) => {
    ctx.strokeStyle = c; ctx.lineWidth = 26;
    ctx.beginPath(); ctx.arc(cx, cy, r, Math.PI + (i * Math.PI) / 3 + 0.03, Math.PI + ((i + 1) * Math.PI) / 3 - 0.03); ctx.stroke();
  });
  ctx.font = `18px ${FONT_BOLD}`; ctx.fillStyle = "#4a5562"; ctx.textAlign = "center";
  zones.forEach(([, l], i) => {
    const ang = Math.PI + ((i + 0.5) * Math.PI) / 3;
    ctx.fillText(l, cx + Math.cos(ang) * (r - 44), cy + Math.sin(ang) * (r - 44) + 6);
  });
  ctx.textAlign = "left";
  const target = { low: 1 / 6, medium: 0.5, high: 5 / 6 }[level];
  const ang = Math.PI + Math.PI * target * easeOut(k / 0.5);
  ctx.strokeStyle = "#1f2933"; ctx.lineWidth = 7; ctx.lineCap = "round";
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * (r - 20), cy + Math.sin(ang) * (r - 20)); ctx.stroke();
  ctx.fillStyle = "#1f2933"; ctx.beginPath(); ctx.arc(cx, cy, 12, 0, Math.PI * 2); ctx.fill();
}

// ---------------------------------------------------------------- subtitles

export function drawSubtitle(ctx: Ctx, name: string, color: string, text: string) {
  if (!text) return;
  ctx.font = `27px ${FONT}`;
  // two-line captions are balanced so a single word never sits alone on the second line
  const full = ctx.measureText(text).width;
  const lines = wrapLines(ctx, text, full > 1000 ? Math.min(1000, full / 2 + 60) : 1000, 2);
  const h = 22 + lines.length * 34;
  const y = H - 14 - h;
  ctx.fillStyle = "rgba(20,24,30,0.78)"; rr(ctx, 64, y, W - 128, h, 16); ctx.fill();
  ctx.font = `20px ${FONT_BOLD}`;
  const tw = ctx.measureText(name).width + 26;
  ctx.fillStyle = color; rr(ctx, 84, y - 16, tw, 30, 15); ctx.fill();
  ctx.fillStyle = "#fff"; ctx.textBaseline = "middle"; ctx.fillText(name, 97, y - 1);
  ctx.font = `27px ${FONT}`; ctx.textBaseline = "top"; ctx.textAlign = "center";
  lines.forEach((l, i) => ctx.fillText(l, W / 2, y + 14 + i * 34));
  ctx.textAlign = "left"; ctx.textBaseline = "alphabetic";
}
