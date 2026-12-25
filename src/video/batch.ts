// Builds the lesson videos for the whole course catalogue, skipping whatever is already done.
//   npm run video:status                 which lessons have a spec / script / narration / video (free)
//   npm run video:scripts [-- ids...]    write the missing scripts (sarvam-105b), then stop for review
//   npm run video:render  [-- ids...]    narrate (Bulbul) + assemble every scripted lesson without an up-to-date video
// Scripts and rendering are separate commands on purpose: reviewing build/<id>/script.json is the human gate.
// Safe to re-run after an interruption or the daily spend limit: finished steps are not paid for again.
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { spawnSync } from "child_process";
import path from "path";
import { fileURLToPath } from "url";
import { courses } from "../server/seed";
import { fail, lessonDir, outputPath, readScript } from "./common";

const SPECS = path.join("docs", "specs");
const HERE = path.dirname(fileURLToPath(import.meta.url));

const [mode = "status", ...ids] = process.argv.slice(2);
if (!["status", "scripts", "render"].includes(mode)) fail(`Unknown mode "${mode}". Use status, scripts or render.`);
const lessons = courses.flatMap((c) => c.lessons);
const unknown = ids.filter((id) => !lessons.some((l) => l.id === id));
if (unknown.length) fail(`Not in src/server/seed.ts: ${unknown.join(", ")}`);
const selected = ids.length ? lessons.filter((l) => ids.includes(l.id)) : lessons;

// lessonId -> spec file (the id inside the file counts, not the file name)
const specs = new Map<string, string>();
for (const f of existsSync(SPECS) ? readdirSync(SPECS).filter((f) => f.endsWith(".json")) : []) {
  const file = path.join(SPECS, f);
  try {
    specs.set(JSON.parse(readFileSync(file, "utf8")).lessonId, file);
  } catch (e: any) {
    fail(`${file} is not valid JSON: ${e.message}`);
  }
}

const mtime = (file: string) => (existsSync(file) ? statSync(file).mtimeMs : 0);
const scriptFile = (id: string) => path.join(lessonDir(id), "script.json");
const hasScript = (id: string) => existsSync(scriptFile(id));
/** Every segment is narrated, and the script has not been edited since. */
function hasNarration(id: string): boolean {
  if (!hasScript(id)) return false;
  return readScript(id).segments.every(
    (_, i) => mtime(path.join(lessonDir(id), `narration-${String(i).padStart(2, "0")}.mp3`)) >= mtime(scriptFile(id))
  );
}
const hasVideo = (id: string) => existsSync(outputPath(id));
const videoIsCurrent = (id: string) => hasVideo(id) && mtime(outputPath(id)) >= mtime(scriptFile(id));

/** Runs one pipeline step in its own process, with the same tsx loader as this one. */
const step = (file: string, arg: string) =>
  spawnSync(process.execPath, [...process.execArgv, path.join(HERE, file), arg], { stdio: "inherit" }).status === 0;

/** Runs `work` per lesson. One bad lesson is skipped; two in a row means a shared cause (key, network, spend limit). */
function each(todo: typeof lessons, work: (id: string) => boolean) {
  const failed: string[] = [];
  let inARow = 0, done = 0;
  for (const [i, l] of todo.entries()) {
    console.log(`\n[${i + 1}/${todo.length}] ${l.id} ${l.title}`);
    if (work(l.id)) { done++; inARow = 0; continue; }
    failed.push(l.id);
    if (++inARow === 2) { console.error("\nTwo lessons failed in a row; stopping. See the error above."); break; }
  }
  console.log(`\n${done} done, ${failed.length} failed${failed.length ? ` (${failed.join(", ")})` : ""}, ${todo.length - done - failed.length} not started.`);
  if (failed.length) { console.log("Fix the cause and run the same command again; finished lessons are skipped."); process.exitCode = 1; }
}

if (mode === "status") {
  const mark = (ok: boolean) => (ok ? "yes" : "-").padEnd(10);
  console.log(`${"lesson".padEnd(8)}${"spec".padEnd(10)}${"script".padEnd(10)}${"narration".padEnd(10)}${"video".padEnd(10)}title`);
  for (const l of selected) {
    const video = hasVideo(l.id) && !videoIsCurrent(l.id) ? "outdated".padEnd(10) : mark(hasVideo(l.id));
    console.log(`${l.id.padEnd(8)}${mark(specs.has(l.id))}${mark(hasScript(l.id))}${mark(hasNarration(l.id))}${video}${l.title}`);
  }
  console.log(`\n${selected.filter((l) => hasVideo(l.id)).length} of ${selected.length} lessons have a video in the app.`);
} else if (mode === "scripts") {
  const missing = selected.filter((l) => !hasScript(l.id));
  const noSpec = missing.filter((l) => !specs.has(l.id));
  if (noSpec.length) console.warn(`⚠ no spec in ${SPECS} for: ${noSpec.map((l) => l.id).join(", ")}`);
  each(missing.filter((l) => specs.has(l.id)), (id) => step("generate-script.ts", specs.get(id)!));
  console.log("Next: review build/<lessonId>/script.json for each lesson, then run  npm run video:render");
} else {
  const noScript = selected.filter((l) => !hasScript(l.id) && !hasVideo(l.id));
  if (noScript.length) console.warn(`⚠ no script yet (run video:scripts first): ${noScript.map((l) => l.id).join(", ")}`);
  each(selected.filter((l) => hasScript(l.id) && !videoIsCurrent(l.id)), (id) =>
    (hasNarration(id) || step("narrate.ts", id)) && step("assemble.ts", id));
}
