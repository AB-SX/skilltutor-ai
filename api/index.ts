// Vercel serverless entry. Vercel serves files in public/ itself;
// everything else is rewritten here and handled by the Fastify app.
import type { IncomingMessage, ServerResponse } from "http";
import { app } from "../src/server/index.js";

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  await app.ready();
  app.server.emit("request", req, res);
}
