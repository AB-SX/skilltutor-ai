import { FastifyInstance } from "fastify";
import { existsSync } from "fs";
import path from "path";
import { courses } from "../seed";

// A lesson has a video once the pipeline has written media/lessons/<lessonId>.mp4.
const videoUrl = (lessonId: string) =>
  existsSync(path.join(process.cwd(), "media", "lessons", `${lessonId}.mp4`)) ? `/media/lessons/${lessonId}.mp4` : undefined;

export async function courseRoutes(app: FastifyInstance) {
  app.get("/api/courses", async () =>
    courses.map((c) => ({ ...c, lessons: c.lessons.length }))
  );
  app.get<{ Params: { id: string } }>("/api/courses/:id", async (req, reply) => {
    const c = courses.find((x) => x.id === req.params.id);
    if (!c) return reply.code(404).send({ error: "not_found" });
    return { ...c, lessons: c.lessons.map((l) => ({ ...l, videoUrl: l.videoUrl ?? videoUrl(l.id) })) };
  });
}
