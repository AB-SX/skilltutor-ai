// Sarvam AI client — one key (SARVAM_API_KEY) covers every model below.
// LLMs: Token Factory, OpenAI-compatible POST {LLM_BASE}/chat/completions
// Speech/translate/dub: REST on {API_BASE}. Docs: https://docs.sarvam.ai
import "../env.js";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "fs";
import models from "../../../config/models.json" with { type: "json" };

export const config = models;

const LLM_BASE = process.env.SARVAM_LLM_BASE_URL ?? "https://api.sarvam.ai/v2";
const API_BASE = process.env.SARVAM_API_BASE_URL ?? "https://api.sarvam.ai";
const KEY = process.env.SARVAM_API_KEY ?? "";

// ---- spend meter (protects the credit balance) ----
const PRICES_INR: Record<string, [number, number]> = {
  "sarvam-105b": [10 / 1e6, 25 / 1e6],
  "sarvam-105b-conversations": [10 / 1e6, 25 / 1e6],
  "glm5.3": [126 / 1e6, 390 / 1e6],
  "glm5.3-flash": [13.5 / 1e6, 45 / 1e6],
  "kimi-k3.1-pro": [25 / 1e6, 105 / 1e6],
  "sarvam-prism": [1 / 1e6, 3 / 1e6],
};
// The day rolls over in SPEND_TZ (default IST), and the running total is saved to
// SPEND_FILE so a restart doesn't reset it. That covers one process. On Vercel several
// instances run at once, so with KV_REST_API_URL/TOKEN set (Upstash Redis) they share one total.
const SPEND_TZ = process.env.SPEND_TZ ?? "Asia/Kolkata";
const SPEND_FILE = process.env.SPEND_FILE ?? "data/spend.json";
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: SPEND_TZ }); // YYYY-MM-DD

let spendDay = today();
let spendToday = 0;
try {
  if (existsSync(SPEND_FILE)) {
    const saved = JSON.parse(readFileSync(SPEND_FILE, "utf8"));
    if (saved.day === spendDay && Number.isFinite(saved.spentInr)) spendToday = saved.spentInr;
  }
} catch {
  console.warn(`[spend] could not read ${SPEND_FILE}; starting from ₹0`);
}

function rollover() {
  const d = today();
  if (d !== spendDay) {
    spendDay = d; // update the key too, otherwise every later call resets the total
    spendToday = 0;
  }
}

const KV_URL = process.env.KV_REST_API_URL;
const KV_TOKEN = process.env.KV_REST_API_TOKEN;
let sharedReadAt = 0;

/** Runs Redis commands and takes over the shared total (the last command's result). If Redis can't be reached, this instance's own count applies. */
async function shared(...commands: (string | number)[][]) {
  if (!KV_URL || !KV_TOKEN) return;
  const day = spendDay;
  try {
    const res = await fetch(`${KV_URL}/pipeline`, {
      method: "POST",
      headers: { authorization: `Bearer ${KV_TOKEN}`, "content-type": "application/json" },
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(3000),
    });
    const results = (await res.json()) as any;
    const total = Number(results?.at?.(-1)?.result ?? 0);
    if (!res.ok || results.some((r: any) => r.error) || !Number.isFinite(total)) throw new Error(`status ${res.status}`);
    if (day === spendDay) spendToday = Math.max(spendToday, total);
    sharedReadAt = Date.now();
  } catch (e: any) {
    console.warn(`[spend] shared total unavailable (${e.message}); using this instance's count`);
  }
}
const sharedKey = () => `spend:${spendDay}`;

async function addSpend(inr: number, label: string) {
  rollover();
  spendToday += inr;
  // awaited by the callers: a serverless instance can be frozen as soon as the reply is sent
  await shared(["INCRBYFLOAT", sharedKey(), inr.toFixed(6)], ["EXPIRE", sharedKey(), 172_800], ["GET", sharedKey()]);
  console.log(`[spend] ${label} +₹${inr.toFixed(4)} (today ₹${spendToday.toFixed(2)})`);
  if (KV_URL) return;
  try {
    mkdirSync(SPEND_FILE.replace(/[\\/][^\\/]*$/, "") || ".", { recursive: true });
    writeFileSync(SPEND_FILE, JSON.stringify({ day: spendDay, spentInr: spendToday }));
  } catch {
    console.warn(`[spend] could not write ${SPEND_FILE}`);
  }
}

/** Refuses new paid calls once today's spend reaches the limit (can overshoot by the calls already running). */
export async function spendGuard() {
  rollover();
  await shared(["GET", sharedKey()]);
  const limit = Number(process.env.DAILY_SPEND_LIMIT_INR ?? 50);
  if (spendToday >= limit) throw new Error("daily_spend_limit_reached");
}
export async function recordLlmSpend(model: string, usage: any) {
  const p = PRICES_INR[model] ?? [10 / 1e6, 25 / 1e6];
  await addSpend((usage?.prompt_tokens ?? 0) * p[0] + (usage?.completion_tokens ?? 0) * p[1], model);
}
export const getSpend = async () => {
  rollover();
  if (Date.now() - sharedReadAt > 30_000) await shared(["GET", sharedKey()]); // open pages poll this
  return { day: spendDay, spentInr: +spendToday.toFixed(2) };
};

async function call(path: string, body: any, method = "POST") {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { "content-type": "application/json", "api-subscription-key": KEY },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`sarvam_${res.status}${await errorDetail(res)}`);
  return res.json();
}

/** Sarvam's own error message (e.g. an unknown speaker name), so failures say what to fix. */
async function errorDetail(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as any;
    const msg = body?.error?.message ?? body?.message ?? body?.detail;
    return msg ? `: ${String(msg).slice(0, 300)}` : "";
  } catch {
    return "";
  }
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string | Array<{ type: string; text?: string; image_url?: { url: string } }>;
}

/** Chat completion against any Token Factory model. Returns text + usage for metering. */
export async function chat(model: string, messages: ChatMessage[]): Promise<{ text: string; usage: any }> {
  await spendGuard();
  const res = await fetch(`${LLM_BASE}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", "api-subscription-key": KEY },
    body: JSON.stringify({ model, messages }),
  });
  if (!res.ok) throw new Error(`llm_${res.status}`);
  const data = (await res.json()) as any;
  await recordLlmSpend(model, data.usage);
  return { text: data.choices[0].message.content, usage: data.usage };
}

/** Max size of one voice clip. The REST endpoint takes at most 30 s; 30 s of browser Opus is well under this. */
export const MAX_AUDIO_BYTES = 1.5 * 1024 * 1024;

/**
 * Saaras v4 speech-to-text. mode: transcribe|translate|verbatim|translit|codemix.
 * The REST endpoint is multipart/form-data with the audio as a `file` part (≤30 s per request).
 */
export async function stt(
  audio: Buffer,
  mimeType = "audio/webm",
  mode = "codemix",
  languageCode?: string
): Promise<string> {
  await spendGuard();
  if (audio.length === 0) throw new Error("stt_empty_audio");
  if (audio.length > MAX_AUDIO_BYTES) throw new Error("stt_audio_too_large");
  const ext = mimeType.includes("ogg") ? "ogg" : mimeType.includes("mp4") ? "m4a" : mimeType.includes("wav") ? "wav" : "webm";
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(audio)], { type: mimeType }), `clip.${ext}`);
  form.append("model", "saaras:v4");
  form.append("mode", mode);
  if (languageCode) form.append("language_code", languageCode);

  // No content-type header: fetch sets multipart/form-data with the boundary itself.
  const res = await fetch(`${API_BASE}/speech-to-text`, {
    method: "POST",
    headers: { "api-subscription-key": KEY },
    body: form,
  });
  if (!res.ok) throw new Error(`sarvam_stt_${res.status}${await errorDetail(res)}`);
  const data = (await res.json()) as any;
  await addSpend(0.49 * 0.5, "saaras:v4"); // clips are capped at 30 s, so this is the upper bound
  return data.transcript ?? "";
}

/** Bulbul v4 Flash TTS. Returns base64 audio. */
export async function tts(text: string, speaker = "aparna_en_education", languageCode = "en-IN"): Promise<string> {
  await spendGuard();
  const data = (await call("/text-to-speech", {
    text,
    model: "bulbul:v4-flash",
    speaker,
    pace: 0.9,
    language_code: languageCode,
    output_audio_codec: "mp3",
  })) as any;
  await addSpend((text.length / 1000) * 2, "bulbul:v4-flash");
  return data.audios.join("");
}

/** Mayura: colloquial / code-mixed translation (Hinglish-friendly). */
export async function translateColloquial(text: string, target = "en-IN", source = "auto"): Promise<string> {
  const data = (await call("/text/translate", {
    input: text, source_language_code: source, target_language_code: target, model: "mayura:v1", mode: "modern-colloquial",
  })) as any;
  return data.translated_text ?? "";
}

/** Sarvam Dubbing API: localize a video into target languages (voice-cloned). */
export async function dubVideo(filePath: string, targetLanguages: string[]): Promise<{ job_id: string }> {
  await spendGuard();
  // create job (upload URL flow) — see docs.sarvam.ai/api/api-guides-tutorials/dubbing
  const created = (await call("/dubbing/jobs", {
    target_languages: targetLanguages,
    mode: "translate",
    export_options: ["video", "srt"],
    voice_cloning: true,
    num_speakers: 1,
    job_name: `lesson-${Date.now()}`,
  })) as any;
  // NOTE: upload the file to created.upload_url with PUT, then POST /dubbing/jobs/{id}/start
  return { job_id: created.data?.job_id ?? "pending" };
}
