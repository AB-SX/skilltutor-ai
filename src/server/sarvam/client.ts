// Sarvam AI client — one key (SARVAM_API_KEY) covers every model below.
// LLMs: Token Factory, OpenAI-compatible POST {LLM_BASE}/chat/completions
// Speech/translate/dub: REST on {API_BASE}. Docs: https://docs.sarvam.ai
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
let spendToday = 0;
const dayKey = new Date().toISOString().slice(0, 10);
export function spendGuard() {
  if (new Date().toISOString().slice(0, 10) !== dayKey) spendToday = 0;
  const limit = Number(process.env.DAILY_SPEND_LIMIT_INR ?? 50);
  if (spendToday > limit) throw new Error("daily_spend_limit_reached");
}
export function recordLlmSpend(model: string, usage: any) {
  const p = PRICES_INR[model] ?? [10 / 1e6, 25 / 1e6];
  spendToday += (usage?.prompt_tokens ?? 0) * p[0] + (usage?.completion_tokens ?? 0) * p[1];
  console.log(`[spend] ${model} +₹${((usage?.prompt_tokens ?? 0) * p[0] + (usage?.completion_tokens ?? 0) * p[1]).toFixed(4)} (today ₹${spendToday.toFixed(2)})`);
}
export const getSpend = () => ({ day: dayKey, spentInr: +spendToday.toFixed(2) });

async function call(path: string, body: any, method = "POST") {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: { "content-type": "application/json", "api-subscription-key": KEY },
    body: method === "GET" ? undefined : JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`sarvam_${res.status}`);
  return res.json();
}

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string | Array<{ type: string; text?: string; image_url?: { url: string } }>;
}

/** Chat completion against any Token Factory model. Returns text + usage for metering. */
export async function chat(model: string, messages: ChatMessage[]): Promise<{ text: string; usage: any }> {
  spendGuard();
  const res = await fetch(`${LLM_BASE}/chat/completions`, {
    method: "POST",
    headers: { "content-type": "application/json", "api-subscription-key": KEY },
    body: JSON.stringify({ model, messages }),
  });
  if (!res.ok) throw new Error(`llm_${res.status}`);
  const data = (await res.json()) as any;
  recordLlmSpend(model, data.usage);
  return { text: data.choices[0].message.content, usage: data.usage };
}

/** Saaras v4 speech-to-text. mode: transcribe|translate|verbatim|translit|codemix. */
export async function stt(audioBase64: string, mode = "codemix", languageCode?: string): Promise<string> {
  spendGuard();
  const data = (await call("/speech-to-text", {
    model: "saaras:v4",
    audio: audioBase64,
    mode,
    ...(languageCode ? { language_code: languageCode } : {}),
  })) as any;
  spendToday += 0.49 * 0.5; // ~30s clip
  return data.transcript ?? "";
}

/** Bulbul v4 Flash TTS. Returns base64 audio. */
export async function tts(text: string, speaker = "aparna_en_education", languageCode = "en-IN"): Promise<string> {
  spendGuard();
  const data = (await call("/text-to-speech", {
    text,
    model: "bulbul:v4-flash",
    speaker,
    pace: 0.9,
    language_code: languageCode,
    output_audio_codec: "mp3",
  })) as any;
  spendToday += (text.length / 1000) * 2;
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
  spendGuard();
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
