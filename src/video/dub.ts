// STEP 4 — localize the assembled video into target languages via Sarvam Dubbing API.
// usage: npm run video:dub
import { config } from "../server/sarvam/client";
import { dubVideo } from "../server/sarvam/client";

const targets = (config.video as any).dubTargetLanguages ?? ["hi-IN"];
const job = await dubVideo("media/lessons/lesson.mp4", targets);
console.log("dubbing job created:", job.job_id, "-> poll /dubbing/jobs/{id} for exports (video + srt per language)");
