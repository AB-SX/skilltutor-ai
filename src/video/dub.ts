// STEP 4 — localize an assembled lesson video via the Sarvam Dubbing API.
// usage: npm run video:dub -- <lessonId>        (dubs media/lessons/<lessonId>.mp4)
//
// NOT FINISHED: dubVideo() in src/server/sarvam/client.ts creates a dubbing job but does not yet
// upload the file or start the job, so no dubbed video would ever come back. Rather than create
// jobs that never run, this script stops here until that upload/start/poll flow is implemented.
import { existsSync } from "fs";
import { fail, lessonIdFromArgs, outputPath } from "./common";

const lessonId = lessonIdFromArgs();
const file = outputPath(lessonId);
if (!existsSync(file)) fail(`${file} not found. Run: npm run video:assemble -- ${lessonId}`);

fail(
  "Dubbing is not implemented yet: dubVideo() never uploads the video or starts the job " +
    "(see the NOTE in src/server/sarvam/client.ts). The English video is ready at " + file + "."
);
