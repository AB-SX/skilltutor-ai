import { historyRoutes, savedChat, savedReply } from "../history.js";
import { registerQuota, getSpend, QuotaError } from "../quota.js";
import hindi from "../../../config/hindi.json" with { type: "json" };
// Tutor orchestrator: per-skill Sarvam model routing, personas, image critique,
// voice sessions (Saaras in -> LLM -> Bulbul out), submissions, health, spend.
import { FastifyInstance, FastifyReply } from "fastify";
import { rubrics } from "./rubrics.js";
import { scoreSubmission, translateColloquial, chat, stt, tts, config, MAX_AUDIO_BYTES, type ChatMessage } from "../sarvam/client.js";
import { courses, submissions, chatSessions, type Lesson } from "../seed.js";

const PERSONAS: Record<string, string> = {
  contentCreation:
    "You are an experienced content-creation coach. Critique structure, hook, and CTA. Max 3 critique points per turn. Encourage, don't flatter. Reply in the learner's language when they write Hinglish unless a language is chosen.",
  photography:
    "You are a photography tutor. The user message may contain an image. Critique ONLY against the current lesson's composition/exposure rules. Suggest exactly one change to try next. Be specific about where in the frame.",
  cooking:
    "You are a cooking tutor guiding a hands-free session. Reply in at most 2 short sentences. Safe food advice only (no raw-meat/allergen guesses — defer to the recipe). Pace the recipe step by step.",
};
const SKILLS = Object.keys(PERSONAS);

// Food-safety gate: applied to typed chat AND voice transcripts.
const FOOD_SAFETY = /raw chicken|raw pork|undercooked|allerg|कच्च[ाीे] (?:मांस|चिकन|मुर्ग|पोर्क)|अधपक|एलर्जी|एलर्जन|kachch?a chicken/i;
const FOOD_SAFETY_REPLY =
  "For food-safety questions I'll always defer to the recipe source — ask your instructor for anything ambiguous. What's the next step?";
const isFoodSafetyQuestion = (skill: string, text: string) => skill === "cooking" && FOOD_SAFETY.test(text);

const safetyReply = (language?: string) => language === "hi"
  ? "खाने की सुरक्षा के लिए भरोसेमंद रेसिपी के निर्देश देखें। कोई संदेह हो तो अपने प्रशिक्षक से पूछें।"
  : FOOD_SAFETY_REPLY;
const languagePrompt = (language?: string) => language === "hi"
  ? "Always reply in simple conversational Hindi in Devanagari, even for English or Roman Hindi questions. Use everyday Indian examples."
  : language === "en" || regionalVoice(language) ? "Reply only in English, even if the learner writes in another language." : "";

const SESSION_RE = /^[A-Za-z0-9_-]{8,64}$/;
const IMAGE_RE = /^data:image\/(jpeg|png|webp|heic|heif);base64,[A-Za-z0-9+/=]+$/;
const AUDIO_MIME_RE = /^audio\/[A-Za-z0-9.+-]+$/;
const HISTORY_MESSAGES = 6; // prior messages sent upstream each turn
const MAX_SESSIONS = Number(process.env.MAX_CHAT_SESSIONS ?? 1000);
const MAX_SUBMISSIONS = 2000;
const MAX_MESSAGE_CHARS = 20_000;

// Stricter per-IP limit for routes that spend Sarvam credits (see @fastify/rate-limit in index.ts).
const AI_ROUTE = { config: { rateLimit: { max: Number(process.env.RATE_LIMIT_AI_PER_MIN ?? 10), timeWindow: "1 minute" } } };

/** Looks the skill up against an allowlist (no prototype keys like "__proto__"). */
function findSkill(skill: unknown) {
  if (typeof skill !== "string" || !SKILLS.includes(skill)) return null;
  const course = courses.find((c) => c.id === skill);
  if (!course) return null;
  return { skill, cfg: (config.skills as Record<string, any>)[skill], course };
}

function findLesson(course: { lessons: Lesson[] }, lessonId: unknown): Lesson | undefined {
  return typeof lessonId === "string" ? course.lessons.find((l) => l.id === lessonId) : undefined;
}

const lessonContext = (lesson?: Lesson) => (lesson ? `Current lesson: "${lesson.title}".` : "General session.");

/** Scope history to both the skill and session so a previous tutor never supplies another skill's context. */
function sessionHistory(sessionId: unknown, skill: string): ChatMessage[] | null {
  if (typeof sessionId !== "string" || !SESSION_RE.test(sessionId)) return null;
  const key = `${skill}:${sessionId}`;
  let store = chatSessions.get(key);
  if (store) {
    chatSessions.delete(key); // move to the end: most recently used
  } else {
    store = [];
    if (chatSessions.size >= MAX_SESSIONS) chatSessions.delete(chatSessions.keys().next().value!); // evict oldest
  }
  chatSessions.set(key, store);
  return store;
}

/** Appends one exchange to the stored history (text only — photos are not re-sent on later turns). */
function remember(store: ChatMessage[] | null, user: string, assistant: string) {
  if (!store) return;
  store.push({ role: "user", content: user }, { role: "assistant", content: assistant });
  if (store.length > HISTORY_MESSAGES) store.splice(0, store.length - HISTORY_MESSAGES);
}

// ---- spoken answers: Asha or Rohan, with the same Bulbul voices as the lesson videos ----
const HOSTS = { asha: { name: "Asha", role: "tutor" }, rohan: { name: "Rohan", role: "learner" } } as const;
type Host = keyof typeof HOSTS;
const findHost = (h: unknown): Host => (h === "rohan" ? "rohan" : "asha");
const MAX_SPOKEN_CHARS = 900; // about a minute of speech, ~₹1.80

const hostPrompt = (host: Host) =>
  `Your name is ${HOSTS[host].name}. Your answer is also read aloud, so use plain spoken sentences without markdown, tables or emoji, ` +
  "and keep it under 80 words. Only go longer if the learner asks for a longer piece, such as a full script.";

/** Last reply per session. Only this text can be spoken, so the endpoint can't be used as a free text-to-speech service. */
const lastReplies = new Map<string, { text: string; language?: string }>();
function keepReply(sessionId: unknown, text: string, language?: string) {
  if (typeof sessionId !== "string" || !SESSION_RE.test(sessionId)) return;
  lastReplies.delete(sessionId);
  if (lastReplies.size >= MAX_SESSIONS) lastReplies.delete(lastReplies.keys().next().value!); // evict oldest
  lastReplies.set(sessionId, { text, language });
}

/** Removes markdown and emoji, then cuts at the last full sentence that fits. */
function spokenText(text: string): string {
  const plain = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(?:#{1,6}|[-*•])\s+/gm, "")
    .replace(/[*_`~|]+/g, "")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/([^\s.!?।:;,])[ \t]*\n+/g, "$1. ") // a line end is a pause
    .replace(/\s+/g, " ")
    .trim();
  if (plain.length <= MAX_SPOKEN_CHARS) return plain;
  const cut = plain.slice(0, MAX_SPOKEN_CHARS);
  const end = Math.max(...[". ", "! ", "? ", "। "].map((p) => cut.lastIndexOf(p)));
  return end > MAX_SPOKEN_CHARS / 3 ? cut.slice(0, end + 1) : cut.slice(0, cut.lastIndexOf(" "));
}

function regionalVoice(language?: string) {
  if (typeof language !== "string" || !Object.hasOwn(config.replyVoices, language)) return undefined;
  return config.replyVoices[language as keyof typeof config.replyVoices];
}

async function localize(text: string, language?: string) {
  const voice = regionalVoice(language);
  if (!voice) return text;
  // Mayura accepts 1,000 characters per request. Prefer whole sentences.
  const parts = [];
  let rest = text.trim();
  while (rest) {
    let end = Math.min(1000, rest.length);
    if (rest.length > end) {
      const sample = rest.slice(0, end);
      const sentence = Math.max(...[". ", "! ", "? ", "\n"].map(p => sample.lastIndexOf(p)));
      const boundary = sentence > 500 ? sentence + 1 : sample.lastIndexOf(" ");
      if (boundary > 0) end = boundary;
      if (/[\uD800-\uDBFF]/.test(rest[end - 1])) end--;
    }
    parts.push(await translateColloquial(rest.slice(0, end), voice.ttsLanguageCode, "en-IN"));
    rest = rest.slice(end).trimStart();
  }
  return parts.join(" ");
}

function speak(text: string, host: Host, language?: string): Promise<string> {
  const v = regionalVoice(language) ?? (language === "hi" || (!language && /[\u0900-\u097F]/.test(text))
    ? config.video.voices.hinglish : config.video.voices.english);
  return tts(text, v[HOSTS[host].role], v.ttsLanguageCode);
}

function upstreamError(reply: FastifyReply, e: unknown, code: string) {
  if (e instanceof QuotaError) {
    if (!e.resetAt) return reply.code(503).send(e.details());
    return reply.header("Retry-After", Math.max(1, Math.ceil((Date.parse(e.resetAt) - Date.now()) / 1000)))
      .code(429).send(e.details());
  }
  return reply.code(502).send({ error: code });
}

// Return audio in the same invocation so serverless routing cannot lose the reply.
async function inlineSpeech(text: string, body: { language?: string; aloud?: boolean; host?: string }) {
  if (body.aloud !== true) return {};
  try {
    return { audio: await speak(spokenText(text), findHost(body.host), body.language) };
  } catch (e) {
    return { audio: null, quota: e instanceof QuotaError ? e.details() : undefined };
  }
}

// Keys come exclusively from the fixed catalogue. Share concurrent syntheses and retry failures.
const narration = new Map<string, Promise<string>>();
let healthCache: { at: number; sarvam: string } | null = null;

export async function tutorRoutes(app: FastifyInstance) {
  registerQuota(app);
  historyRoutes(app);
  // Safe key/reachability check — never exposes the key. Cached 60 s so it can't be used to hammer Sarvam.
  app.get("/api/health", async () => {
    const key = process.env.SARVAM_API_KEY;
    if (!key) return { sarvam: "key_missing", spend: await getSpend() };
    if (!healthCache || Date.now() - healthCache.at > 60_000) {
      let sarvam: string;
      try {
        const base = process.env.SARVAM_LLM_BASE_URL ?? "https://api.sarvam.ai/v2";
        const res = await fetch(`${base}/models`, { headers: { "api-subscription-key": key } });
        sarvam = res.ok ? "reachable" : `error_${res.status}`;
      } catch {
        sarvam = "unreachable";
      }
      healthCache = { at: Date.now(), sarvam };
    }
    return { sarvam: healthCache.sarvam, spend: await getSpend() };
  });

  app.get("/api/spend", async () => getSpend());

  app.post<{ Body: { lessonId: string; line: number } }>("/api/lesson-audio", AI_ROUTE, async (req, reply) => {
    const { lessonId, line } = req.body ?? {};
    const lesson = typeof lessonId === "string" && Object.hasOwn(hindi, lessonId)
      ? hindi[lessonId as keyof typeof hindi] : undefined;
    if (!lesson || !Number.isInteger(line) || line < 0 || line >= lesson.lines.length) {
      return reply.code(400).send({ error: "unknown_lesson_line" });
    }
    const key = lessonId + ":" + line;
    try {
      let audio = narration.get(key);
      if (!audio) {
        audio = speak(lesson.lines[line], line % 2 ? "rohan" : "asha");
        narration.set(key, audio);
      }
      return { audio: await audio };
    } catch (e) {
      narration.delete(key);
      return upstreamError(reply, e, "speech_unavailable");
    }
  });

  // Text / image tutor chat
  app.post<{ Body: { saveHistory?: boolean; revision?: string; language?: string; aloud?: boolean; skill: string; message: string; image?: string; lessonId?: string; sessionId?: string; host?: string } }>(
    "/api/tutor",
    AI_ROUTE,
    async (req, reply) => {
      const { skill, message, image, lessonId, sessionId, host } = req.body ?? {};
      const found = findSkill(skill);
      if (!found) return reply.code(400).send({ error: "unknown_skill" });
      if (typeof message !== "string" || !message.trim() || message.length > MAX_MESSAGE_CHARS) {
        return reply.code(400).send({ error: "invalid_message" });
      }
      if (image != null && (typeof image !== "string" || !IMAGE_RE.test(image))) {
        return reply.code(400).send({ error: "invalid_image" });
      }
      const lesson = findLesson(found.course, lessonId);
      if (lessonId != null && !lesson) return reply.code(400).send({ error: "unknown_lesson" });

      try {
        const thread = req.body.saveHistory === true ? await savedChat(req.body).catch(() => null) : undefined;
        if (thread === null) return reply.code(409).send({ error: "history_changed" });
        const store = thread ? thread.messages : sessionHistory(sessionId, found.skill);
        const question = image ? `[photo attached] ${message}` : message;
        if (isFoodSafetyQuestion(found.skill, message)) {
          const answer = await localize(safetyReply(req.body.language), req.body.language);
          if (!thread) keepReply(sessionId, answer, req.body.language);
          return { reply: answer, ...await thread?.append(question, answer), ...await inlineSpeech(answer, req.body) };
        }

        const content: ChatMessage["content"] = image
          ? [{ type: "text", text: message }, { type: "image_url", image_url: { url: image } }]
          : message;
        const { text, usage } = await chat(found.cfg.tutor, [
          { role: "system", content: `${PERSONAS[found.skill]}\n${lessonContext(lesson)}\n${hostPrompt(findHost(host))}\n${languagePrompt(req.body.language)}` },
          ...(store ?? []),
          { role: "user", content },
        ], true);
        const answer = await localize(text, req.body.language);
        if (!thread) keepReply(sessionId, answer, req.body.language);
        if (!thread) remember(store, question, text);
        return { skill: found.skill, model: found.cfg.tutor, reply: answer, ...await thread?.append(question, answer), ...await inlineSpeech(answer, req.body), usage };
      } catch (e) {
        req.log.error(e);
        return upstreamError(reply, e, "tutor_unavailable");
      }
    }
  );

  // Reads the session's latest reply aloud. Separate from /api/tutor so the text can be shown at once.
  app.post<{ Body: { sessionId: string; revision?: string; host?: string } }>("/api/tutor/speak", AI_ROUTE, async (req, reply) => {
    const { sessionId, host } = req.body ?? {};
    const saved = req.body?.revision
      ? await savedReply(sessionId, req.body.revision).catch(() => undefined)
      : typeof sessionId === "string" ? lastReplies.get(sessionId) : undefined;
    const text = spokenText(saved?.text ?? "");
    if (!text) return reply.code(404).send({ error: "nothing_to_say" });
    try {
      return { audio: await speak(text, findHost(host), saved?.language) };
    } catch (e) {
      req.log.error(e);
      return upstreamError(reply, e, "speech_unavailable");
    }
  });

  // Voice session: audio in -> Saaras STT -> tutor LLM -> Bulbul TTS out
  app.post<{ Body: { saveHistory?: boolean; revision?: string; language?: string; aloud?: boolean; skill: string; audioBase64: string; mimeType?: string; lessonId?: string; sessionId?: string; host?: string } }>(
    "/api/tutor/voice",
    AI_ROUTE,
    async (req, reply) => {
      const { skill, audioBase64, mimeType, lessonId, sessionId, host } = req.body ?? {};
      const found = findSkill(skill);
      if (!found?.cfg.stt) return reply.code(400).send({ error: "skill_has_no_voice" });
      if (typeof audioBase64 !== "string" || !audioBase64) return reply.code(400).send({ error: "missing_audio" });
      const audio = Buffer.from(audioBase64, "base64");
      if (audio.length === 0) return reply.code(400).send({ error: "missing_audio" });
      if (audio.length > MAX_AUDIO_BYTES) return reply.code(413).send({ error: "audio_too_long" });
      const mime = typeof mimeType === "string" ? mimeType.split(";")[0].trim() : "";
      const lesson = findLesson(found.course, lessonId);
      if (lessonId != null && !lesson) return reply.code(400).send({ error: "unknown_lesson" });

      try {
        const transcript = await stt(audio, AUDIO_MIME_RE.test(mime) ? mime : "audio/webm", "codemix");
        if (!transcript.trim()) return { transcript: "", reply: req.body.language === "hi" ? "सुनाई नहीं दिया। कृपया फिर से बोलें।" : "Sorry, I didn't catch that. Could you say it again?", audio: null };

        const thread = req.body.saveHistory === true ? await savedChat(req.body).catch(() => null) : undefined;
        if (thread === null) return reply.code(409).send({ error: "history_changed" });
        const store = thread ? thread.messages : sessionHistory(sessionId, found.skill);
        let text: string;
        if (isFoodSafetyQuestion(found.skill, transcript)) {
          text = safetyReply(req.body.language); // same gate as typed chat; no LLM call
        } else {
          ({ text } = await chat(found.cfg.tutor, [
            { role: "system", content: `${PERSONAS[found.skill]}\n${lessonContext(lesson)}\n${hostPrompt(findHost(host))}\n${languagePrompt(req.body.language)}` },
            ...(store ?? []),
            { role: "user", content: transcript },
          ], true));
        }
        const answer = await localize(text, req.body.language);
        const speech = await inlineSpeech(answer, { ...req.body, aloud: req.body.aloud !== false });
        if (!thread) keepReply(sessionId, answer, req.body.language);
        if (!thread) remember(store, transcript, text);
        return { transcript, reply: answer, audio: null, ...await thread?.append(transcript, answer), ...speech };
      } catch (e) {
        req.log.error(e);
        return upstreamError(reply, e, "voice_unavailable");
      }
    }
  );

  // Submit work -> feedback (LLM critique). Submissions belong to the session that made them.
  app.post<{ Body: { language?: string; aloud?: boolean; skill: string; lessonId: string; text?: string; image?: string; sessionId?: string } }>(
    "/api/submissions",
    AI_ROUTE,
    async (req, reply) => {
      const { skill, lessonId, text = "", image, sessionId } = req.body ?? {};
      const found = findSkill(skill);
      if (!found) return reply.code(400).send({ error: "unknown_skill" });
      const lesson = findLesson(found.course, lessonId);
      if (!lesson) return reply.code(400).send({ error: "unknown_lesson" });
      if (typeof sessionId !== "string" || !SESSION_RE.test(sessionId)) return reply.code(400).send({ error: "invalid_session" });
      if (typeof text !== "string" || text.length > MAX_MESSAGE_CHARS) return reply.code(400).send({ error: "invalid_text" });
      if (image != null && (typeof image !== "string" || !IMAGE_RE.test(image))) return reply.code(400).send({ error: "invalid_image" });
      if (!text.trim() && !image) return reply.code(400).send({ error: "empty_submission" });

      try {
        const criteria = rubrics.get(lesson.id)!;
        const prompt = `Review the work for "${lesson.title}". Give brief observations about each point, without scores. Distinguish what you see from what you suggest.\n${criteria.join("\n")}\nLearner submission:\n${text.slice(0, 4000)}`;
        const content: ChatMessage["content"] = image
          ? [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: image } }]
          : prompt;
        const { text: critique } = await chat(found.cfg.tutor, [
          { role: "system", content: PERSONAS[found.skill] + " " + languagePrompt(req.body.language) },
          { role: "user", content },
        ]);
        const feedback = await localize(critique, req.body.language);
        let score = null;
        let scoreError, quota;
        try {
          score = await scoreSubmission(found.cfg.scorer, criteria, {
            lesson: lesson.title, submission: text.slice(0, 4000), feedback: critique, hasPhoto: !!image,
          });
        } catch (e) {
          req.log.warn("Prism scoring unavailable");
          if (e instanceof QuotaError) quota = e.details();
          scoreError = quota?.error ?? "score_unavailable";
        }
        const sub = { score, scoreError, quota, id: `sub-${Date.now()}`, sessionId, skill: found.skill, lessonId: lesson.id, feedback, createdAt: new Date().toISOString() };
        submissions.unshift(sub);
        if (submissions.length > MAX_SUBMISSIONS) submissions.length = MAX_SUBMISSIONS;
        const { sessionId: _omit, ...publicSub } = sub;
        return publicSub;
      } catch (e) {
        req.log.error(e);
        return upstreamError(reply, e, "feedback_unavailable");
      }
    }
  );

  // Only the caller's own submissions (until real auth exists, the session id is the owner key).
  app.get<{ Querystring: { sessionId?: string } }>("/api/submissions", async (req) => {
    const { sessionId } = req.query;
    if (typeof sessionId !== "string" || !SESSION_RE.test(sessionId)) return [];
    return submissions
      .filter((s) => s.sessionId === sessionId)
      .slice(0, 50)
      .map(({ sessionId: _omit, ...s }) => s);
  });
}

