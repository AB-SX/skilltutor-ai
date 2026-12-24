// Tutor orchestrator: per-skill Sarvam model routing, personas, image critique,
// voice sessions (Saaras in -> LLM -> Bulbul out), submissions, health, spend.
import { FastifyInstance } from "fastify";
import { chat, stt, tts, config, getSpend } from "../sarvam/client";
import { courses, submissions, chatSessions } from "../seed";

const PERSONAS: Record<string, string> = {
  contentCreation:
    "You are an experienced content-creation coach. Critique structure, hook, and CTA. Max 3 critique points per turn. Encourage, don't flatter. Reply in the learner's language when they write Hinglish.",
  photography:
    "You are a photography tutor. The user message may contain an image. Critique ONLY against the current lesson's composition/exposure rules. Suggest exactly one change to try next. Be specific about where in the frame.",
  cooking:
    "You are a cooking tutor guiding a hands-free session. Reply in at most 2 short sentences. Safe food advice only (no raw-meat/allergen guesses — defer to the recipe). Pace the recipe step by step.",
};

const FOOD_SAFETY = /raw chicken|raw pork|undercooked|allerg/i;

export async function tutorRoutes(app: FastifyInstance) {
  // Safe key/reachability check — never exposes the key
  app.get("/api/health", async () => {
    const key = process.env.SARVAM_API_KEY;
    if (!key) return { sarvam: "key_missing", spend: getSpend() };
    try {
      const base = process.env.SARVAM_LLM_BASE_URL ?? "https://api.sarvam.ai/v2";
      const res = await fetch(`${base}/models`, { headers: { "api-subscription-key": key } });
      return { sarvam: res.ok ? "reachable" : `error_${res.status}`, spend: getSpend() };
    } catch {
      return { sarvam: "unreachable", spend: getSpend() };
    }
  });

  app.get("/api/spend", async () => getSpend());

  // Text / image tutor chat
  app.post<{ Body: { skill: string; message: string; image?: string; lessonId?: string; sessionId?: string } }>(
    "/api/tutor",
    async (req, reply) => {
      const { skill, message, image, lessonId, sessionId = "default" } = req.body ?? {};
      const cfg = (config.skills as any)[skill];
      const course = courses.find((c) => c.id === skill);
      if (!cfg || !course) return reply.code(400).send({ error: "unknown_skill" });

      const lesson = course.lessons.find((l) => l.id === lessonId);
      const lessonContext = lesson ? `Current lesson: "${lesson.title}".` : "General session.";
      if (skill === "cooking" && FOOD_SAFETY.test(message)) {
        return { reply: "For food-safety questions I'll always defer to the recipe source — ask your instructor for anything ambiguous. What's the next step?" };
      }

      try {
        const history = (chatSessions[sessionId] ??= []).slice(-6);
        const content: any = image
          ? [{ type: "text", text: message }, { type: "image_url", image_url: { url: image } }]
          : message;
        const { text, usage } = await chat(cfg.tutor, [
          { role: "system", content: `${PERSONAS[skill]}\n${lessonContext}` },
          ...history,
          { role: "user", content },
        ]);
        history.push({ role: "user", content }, { role: "assistant", content: text });
        return { skill, model: cfg.tutor, reply: text, usage };
      } catch (e) {
        req.log.error(e);
        return reply.code(502).send({ error: "tutor_unavailable" });
      }
    }
  );

  // Voice session (cooking): audio in -> Saaras STT -> tutor LLM -> Bulbul TTS out
  app.post<{ Body: { skill: string; audioBase64: string; message?: string; sessionId?: string } }>(
    "/api/tutor/voice",
    async (req, reply) => {
      const { skill, audioBase64, sessionId = "default" } = req.body ?? {};
      const cfg = (config.skills as any)[skill];
      if (!cfg?.stt) return reply.code(400).send({ error: "skill_has_no_voice" });
      try {
        const transcript = await stt(audioBase64, "codemix");
        const { text } = await chat(cfg.tutor, [
          { role: "system", content: PERSONAS[skill] },
          { role: "user", content: transcript },
        ]);
        const audio = await tts(text, cfg.ttsSpeaker ?? "meera_hi_education", skill === "cooking" ? "hi-IN" : "en-IN");
        return { transcript, reply: text, audio };
      } catch (e) {
        req.log.error(e);
        return reply.code(502).send({ error: "voice_unavailable" });
      }
    }
  );

  // Submit work -> feedback (LLM critique + optional Prism score)
  app.post<{ Body: { skill: string; lessonId: string; text?: string; image?: string } }>(
    "/api/submissions",
    async (req, reply) => {
      const { skill, lessonId, text = "", image } = req.body ?? {};
      const cfg = (config.skills as any)[skill];
      if (!cfg) return reply.code(400).send({ error: "unknown_skill" });
      try {
        const prompt = image
          ? `Critique this learner submission for the lesson. Return: 3 bullet critique points + a score 1-10. Submission has an attached image.`
          : `Critique this learner submission. Return: 3 bullet critique points + a score 1-10.\n\nSubmission:\n${text.slice(0, 4000)}`;
        const content: any = image
          ? [{ type: "text", text: prompt }, { type: "image_url", image_url: { url: image } }]
          : prompt;
        const { text: feedback } = await chat(cfg.tutor, [
          { role: "system", content: PERSONAS[skill] },
          { role: "user", content },
        ]);
        const sub = { id: `sub-${Date.now()}`, skill, lessonId, feedback, createdAt: new Date().toISOString() };
        submissions.unshift(sub);
        return sub;
      } catch (e) {
        req.log.error(e);
        return reply.code(502).send({ error: "feedback_unavailable" });
      }
    }
  );

  app.get("/api/submissions", async () => submissions.slice(0, 50));
}
