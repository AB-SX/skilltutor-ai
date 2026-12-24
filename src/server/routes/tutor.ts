// Tutor orchestrator: per-skill Sarvam model routing, personas, image critique,
// voice sessions (Saaras in -> LLM -> Bulbul out), submissions, health, spend.
import { FastifyInstance, FastifyReply } from "fastify";
import { chat, stt, tts, config, getSpend, MAX_AUDIO_BYTES, type ChatMessage } from "../sarvam/client";
import { courses, submissions, chatSessions, type Lesson } from "../seed";

const PERSONAS: Record<string, string> = {
  contentCreation:
    "You are an experienced content-creation coach. Critique structure, hook, and CTA. Max 3 critique points per turn. Encourage, don't flatter. Reply in the learner's language when they write Hinglish.",
  photography:
    "You are a photography tutor. The user message may contain an image. Critique ONLY against the current lesson's composition/exposure rules. Suggest exactly one change to try next. Be specific about where in the frame.",
  cooking:
    "You are a cooking tutor guiding a hands-free session. Reply in at most 2 short sentences. Safe food advice only (no raw-meat/allergen guesses — defer to the recipe). Pace the recipe step by step.",
};
const SKILLS = Object.keys(PERSONAS);

// Food-safety gate: applied to typed chat AND voice transcripts.
const FOOD_SAFETY = /raw chicken|raw pork|undercooked|allerg/i;
const FOOD_SAFETY_REPLY =
  "For food-safety questions I'll always defer to the recipe source — ask your instructor for anything ambiguous. What's the next step?";
const isFoodSafetyQuestion = (skill: string, text: string) => skill === "cooking" && FOOD_SAFETY.test(text);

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

/** Returns the stored history for a session (null if no valid id: the turn is then stateless). */
function sessionHistory(sessionId: unknown): ChatMessage[] | null {
  if (typeof sessionId !== "string" || !SESSION_RE.test(sessionId)) return null;
  let store = chatSessions.get(sessionId);
  if (store) {
    chatSessions.delete(sessionId); // move to the end: most recently used
  } else {
    store = [];
    if (chatSessions.size >= MAX_SESSIONS) chatSessions.delete(chatSessions.keys().next().value!); // evict oldest
  }
  chatSessions.set(sessionId, store);
  return store;
}

/** Appends one exchange to the stored history (text only — photos are not re-sent on later turns). */
function remember(store: ChatMessage[] | null, user: string, assistant: string) {
  if (!store) return;
  store.push({ role: "user", content: user }, { role: "assistant", content: assistant });
  if (store.length > HISTORY_MESSAGES) store.splice(0, store.length - HISTORY_MESSAGES);
}

function upstreamError(reply: FastifyReply, e: unknown, code: string) {
  if (e instanceof Error && e.message === "daily_spend_limit_reached") {
    return reply.code(503).send({ error: "daily_limit_reached" });
  }
  return reply.code(502).send({ error: code });
}

let healthCache: { at: number; sarvam: string } | null = null;

export async function tutorRoutes(app: FastifyInstance) {
  // Safe key/reachability check — never exposes the key. Cached 60 s so it can't be used to hammer Sarvam.
  app.get("/api/health", async () => {
    const key = process.env.SARVAM_API_KEY;
    if (!key) return { sarvam: "key_missing", spend: getSpend() };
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
    return { sarvam: healthCache.sarvam, spend: getSpend() };
  });

  app.get("/api/spend", async () => getSpend());

  // Text / image tutor chat
  app.post<{ Body: { skill: string; message: string; image?: string; lessonId?: string; sessionId?: string } }>(
    "/api/tutor",
    AI_ROUTE,
    async (req, reply) => {
      const { skill, message, image, lessonId, sessionId } = req.body ?? {};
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

      if (isFoodSafetyQuestion(found.skill, message)) return { reply: FOOD_SAFETY_REPLY };

      try {
        const store = sessionHistory(sessionId);
        const content: ChatMessage["content"] = image
          ? [{ type: "text", text: message }, { type: "image_url", image_url: { url: image } }]
          : message;
        const { text, usage } = await chat(found.cfg.tutor, [
          { role: "system", content: `${PERSONAS[found.skill]}\n${lessonContext(lesson)}` },
          ...(store ?? []),
          { role: "user", content },
        ]);
        remember(store, image ? `[photo attached] ${message}` : message, text);
        return { skill: found.skill, model: found.cfg.tutor, reply: text, usage };
      } catch (e) {
        req.log.error(e);
        return upstreamError(reply, e, "tutor_unavailable");
      }
    }
  );

  // Voice session (cooking): audio in -> Saaras STT -> tutor LLM -> Bulbul TTS out
  app.post<{ Body: { skill: string; audioBase64: string; mimeType?: string; lessonId?: string; sessionId?: string } }>(
    "/api/tutor/voice",
    AI_ROUTE,
    async (req, reply) => {
      const { skill, audioBase64, mimeType, lessonId, sessionId } = req.body ?? {};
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
        if (!transcript.trim()) return { transcript: "", reply: "Sorry, I didn't catch that. Could you say it again?", audio: null };

        const store = sessionHistory(sessionId);
        let text: string;
        if (isFoodSafetyQuestion(found.skill, transcript)) {
          text = FOOD_SAFETY_REPLY; // same gate as typed chat; no LLM call
        } else {
          ({ text } = await chat(found.cfg.tutor, [
            { role: "system", content: `${PERSONAS[found.skill]}\n${lessonContext(lesson)}` },
            ...(store ?? []),
            { role: "user", content: transcript },
          ]));
        }
        const speech = await tts(text, found.cfg.ttsSpeaker ?? "meera_hi_education", found.skill === "cooking" ? "hi-IN" : "en-IN");
        remember(store, transcript, text);
        return { transcript, reply: text, audio: speech };
      } catch (e) {
        req.log.error(e);
        return upstreamError(reply, e, "voice_unavailable");
      }
    }
  );

  // Submit work -> feedback (LLM critique). Submissions belong to the session that made them.
  app.post<{ Body: { skill: string; lessonId: string; text?: string; image?: string; sessionId?: string } }>(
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
        const prompt = image
          ? `Critique this learner submission for the lesson "${lesson.title}". Return: 3 bullet critique points + a score 1-10. Submission has an attached image.${text.trim() ? `\n\nLearner's note:\n${text.slice(0, 4000)}` : ""}`
          : `Critique this learner submission for the lesson "${lesson.title}". Return: 3 bullet critique points + a score 1-10.\n\nSubmission:\n${text.slice(0, 4000)}`;
        const content: ChatMessage["content"] = image
          ? [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: image } }]
          : prompt;
        const { text: feedback } = await chat(found.cfg.tutor, [
          { role: "system", content: PERSONAS[found.skill] },
          { role: "user", content },
        ]);
        const sub = { id: `sub-${Date.now()}`, sessionId, skill: found.skill, lessonId: lesson.id, feedback, createdAt: new Date().toISOString() };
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
