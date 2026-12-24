import { FastifyInstance } from "fastify";
import { courses } from "../seed";

export async function courseRoutes(app: FastifyInstance) {
  app.get("/api/courses", async () =>
    courses.map((c) => ({ ...c, lessons: c.lessons.length }))
  );
  app.get<{ Params: { id: string } }>("/api/courses/:id", async (req, reply) => {
    const c = courses.find((x) => x.id === req.params.id);
    return c ?? reply.code(404).send({ error: "not_found" });
  });
}
