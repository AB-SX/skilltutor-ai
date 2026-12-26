import "./env.js"; // must stay first: loads .env before anything reads process.env
import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import fastifyMultipart from "@fastify/multipart";
import fastifyRateLimit from "@fastify/rate-limit";
import { timingSafeEqual } from "crypto";
import path from "path";
import { tutorRoutes } from "./routes/tutor.js";
import { courseRoutes } from "./routes/courses.js";

export const app = Fastify({
  logger: {
    level: "info",
    // security: never log API keys or learner photos
    redact: ["headers.api-subscription-key", "headers.authorization", "body.image", "body.audioBase64"],
  },
  bodyLimit: 15 * 1024 * 1024, // allow image/audio uploads
  // Set TRUST_PROXY=1 behind Vercel/Render/Fly so rate limits see the client IP.
  trustProxy: process.env.TRUST_PROXY === "1" || process.env.VERCEL === "1",
});

// ---- Basic auth (whole app: page, assets, API) ----
// Until real accounts exist, this is what stops strangers spending your Sarvam credits.
const AUTH_USER = process.env.BASIC_AUTH_USER;
const AUTH_PASS = process.env.BASIC_AUTH_PASS;
if (AUTH_USER && AUTH_PASS) {
  const expected = Buffer.from(`Basic ${Buffer.from(`${AUTH_USER}:${AUTH_PASS}`).toString("base64")}`);
  app.addHook("onRequest", async (req, reply) => {
    const got = Buffer.from(req.headers.authorization ?? "");
    if (got.length !== expected.length || !timingSafeEqual(got, expected)) {
      return reply
        .code(401)
        .header("www-authenticate", 'Basic realm="SkillTutor AI", charset="UTF-8"')
        .send({ error: "auth_required" });
    }
  });
} else {
  app.log.warn(
    "BASIC_AUTH_USER/BASIC_AUTH_PASS not set: anyone who can reach this server can use it and spend your Sarvam credits. Set both before deploying."
  );
}

// ---- Rate limiting (per IP). AI routes set a stricter limit of their own in routes/tutor.ts ----
await app.register(fastifyRateLimit, {
  global: true,
  max: Number(process.env.RATE_LIMIT_PER_MIN ?? 120),
  timeWindow: "1 minute",
  allowList: (req) => /^\/(img|fonts)\/[\w.-]+$/.test(req.url), // page artwork: ~15 small files per load
});

await app.register(fastifyMultipart);
await app.register(fastifyStatic, { root: path.join(process.cwd(), "public"), prefix: "/" });
await app.register(fastifyStatic, { root: path.join(process.cwd(), "media"), prefix: "/media/", decorateReply: false });
await app.register(courseRoutes);
await app.register(tutorRoutes);

// Local / Render / Fly: listen on a port. Vercel imports `app` and never reaches this.
if (!process.env.VERCEL) {
  const port = Number(process.env.PORT ?? 3000);
  await app.listen({ port, host: "0.0.0.0" });
  console.log(`SkillTutor AI on http://localhost:${port}  (health: /api/health)`);
}
