import Fastify from "fastify";
import fastifyStatic from "@fastify/static";
import fastifyMultipart from "@fastify/multipart";
import path from "path";
import { tutorRoutes } from "./routes/tutor";
import { courseRoutes } from "./routes/courses";

const app = Fastify({
  logger: {
    level: "info",
    // security: never log API keys or learner photos
    redact: ["headers.api-subscription-key", "headers.authorization", "body.image", "body.audioBase64"],
  },
  bodyLimit: 15 * 1024 * 1024, // allow image/audio uploads
});

await app.register(fastifyMultipart);
await app.register(fastifyStatic, { root: path.join(process.cwd(), "public"), prefix: "/" });
await app.register(fastifyStatic, { root: path.join(process.cwd(), "media"), prefix: "/media/", decorateReply: false });
await app.register(courseRoutes);
await app.register(tutorRoutes);

const port = Number(process.env.PORT ?? 3000);
await app.listen({ port, host: "0.0.0.0" });
console.log(`SkillTutor AI on http://localhost:${port}  (health: /api/health)`);
