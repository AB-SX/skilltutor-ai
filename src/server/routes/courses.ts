import hindi from "../../../config/hindi.json" with { type: "json" };
import { FastifyInstance } from "fastify";
import { existsSync } from "fs";
import path from "path";
import { courses } from "../seed.js";
import hostedVideos from "../../../config/videos.json" with { type: "json" };

// A lesson has a video once the pipeline has written media/lessons/<lessonId>.mp4. Servers without that
// folder (Vercel) use the hosted copy, whose address `npm run video:upload` saves in config/videos.json.
const videoUrl = (lessonId: string): string | undefined =>
  existsSync(path.join(process.cwd(), "media", "lessons", `${lessonId}.mp4`))
    ? `/media/lessons/${lessonId}.mp4`
    : (hostedVideos as Record<string, string>)[lessonId];

export async function courseRoutes(app: FastifyInstance) {
  app.get("/api/courses", async () =>
    courses.map((c) => ({ ...c, lessons: c.lessons.length }))
  );
  app.get<{ Params: { id: string } }>("/api/courses/:id", async (req, reply) => {
    const c = courses.find((x) => x.id === req.params.id);
    if (!c) return reply.code(404).send({ error: "not_found" });
    return { ...c, lessons: c.lessons.map((l) => ({ ...l, hindi: hindi[l.id as keyof typeof hindi], videoUrl: l.videoUrl ?? videoUrl(l.id) })) };
  });
}

