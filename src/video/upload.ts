// Uploads the finished lesson videos to Vercel Blob, for servers that don't have media/lessons/ on disk.
//   npm run video:upload [-- ids...]     needs BLOB_READ_WRITE_TOKEN of a PUBLIC Blob store in .env
// The addresses go into config/videos.json: commit it, and every deployment can play the videos.
// File names contain a hash of the video, so unchanged videos are skipped and a re-rendered one gets a new
// address (no stale copies in browsers). The old file stays in the store until you delete it there.
import "../server/env.js"; // must stay first: loads .env
import { createHash } from "crypto";
import { existsSync, readFileSync, writeFileSync } from "fs";
import path from "path";
import { put } from "@vercel/blob";
import { courses } from "../server/seed.js";
import { fail, outputPath } from "./common";

const MANIFEST = path.join("config", "videos.json");
const token = process.env.BLOB_READ_WRITE_TOKEN;
if (!token) fail("BLOB_READ_WRITE_TOKEN is not set in .env. docs/DEPLOY.md (Vercel) explains where to get it.");

const ids = process.argv.slice(2);
const all = courses.flatMap((c) => c.lessons.map((l) => l.id));
const unknown = ids.filter((id) => !all.includes(id));
if (unknown.length) fail(`Not in src/server/seed.ts: ${unknown.join(", ")}`);

const urls: Record<string, string> = existsSync(MANIFEST) ? JSON.parse(readFileSync(MANIFEST, "utf8")) : {};
let uploaded = 0, unchanged = 0;
const missing: string[] = [];

for (const id of ids.length ? ids : all) {
  const file = outputPath(id);
  if (!existsSync(file)) { missing.push(id); continue; }
  const video = readFileSync(file);
  const name = `lessons/${id}-${createHash("sha256").update(video).digest("hex").slice(0, 12)}.mp4`;
  if (urls[id]?.endsWith(`/${name}`)) { unchanged++; continue; }
  try {
    const { url } = await put(name, video, {
      access: "public",
      token,
      contentType: "video/mp4",
      allowOverwrite: true, // same name = same content, e.g. after an interrupted run
    });
    const check = await fetch(url, { method: "HEAD" });
    if (!check.ok) throw new Error(`uploaded, but ${url} answers ${check.status}`);
    urls[id] = url;
  } catch (e: any) {
    fail(`${id}: ${e.message}\n${uploaded} uploaded before this. Run the command again to continue.`);
  }
  // saved after every video, in lesson order, so an interrupted run continues where it stopped
  writeFileSync(MANIFEST, JSON.stringify(Object.fromEntries(all.filter((l) => urls[l]).map((l) => [l, urls[l]])), null, 2) + "\n");
  uploaded++;
  console.log(`${id}  ${(video.length / 1e6).toFixed(1)} MB  ${urls[id]}`);
}

console.log(`\n${uploaded} uploaded, ${unchanged} already up to date${missing.length ? `, no local video for: ${missing.join(", ")}` : ""}.`);
if (uploaded) console.log(`Now commit ${MANIFEST} and push.`);
