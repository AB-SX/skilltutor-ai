# SkillTutor AI

Learn cooking, photography or content creation with Asha and Rohan, then show them your work or ask a question aloud.

**Learn a New Skill, Resolution 04** · [Open SkillTutor](https://skilltutor-ai.vercel.app) · [Watch the story video](https://skilltutor-ai.vercel.app/story-promo.mp4) · [Watch the project demo](docs/SkillTutor-AI-demo.mp4)

| Choose a skill | Watch a lesson | Ask Asha in Hindi |
| --- | --- | --- |
| ![The three skills on the home screen](docs/screenshots/home.jpg) | ![Asha and Rohan teaching knife skills](docs/screenshots/lesson.jpg) | ![Asha explains in Hindi why evenly cut vegetables cook together](docs/screenshots/hindi.jpg) |

**Tutor languages** · Choose English, हिन्दी, বাংলা, தமிழ், తెలుగు, मराठी or ಕನ್ನಡ for text and spoken replies. The five regional translations use conversational phrasing and may include English words. Lesson playback is available in English and Hindi.

## Try it in 60 seconds

1. [Open the app](https://skilltutor-ai.vercel.app), watch or skip the intro, and choose **Cooking**.
2. Select **1 · Knife skills and mise en place** and press **Play lesson**.
3. Pause the video. Tap **Speak**, allow the microphone, ask “Why should I cut vegetables the same size?” and tap **Stop and send**.
4. Switch to **हिन्दी**. Tap **पाठ शुरू करें** for narration or ask Asha “सब्ज़ियाँ एक ही आकार में क्यों काटें?”

## What's new here

- **Two teachers share the board.** Sarvam writes a scene around a familiar mistake. Asha and Rohan take turns explaining it, each with a distinct voice.
- **Hindi lessons have their own narration.** Learners can pause, replay a line or move ahead as the characters speak.
- **Hands-free tutoring.** Ask aloud in any of the three skills and hear the answer while you practise. Tap once to record and again to send, or let the 30-second recording finish.

Choose **Get feedback on my work** to see written suggestions and a score out of 10 for each lesson key point. For photos, Prism scores the tutor’s written observations. If scoring fails, the written feedback still appears.

## How Sarvam powers it

| Product | What it does | Where it runs |
| --- | --- | --- |
| Sarvam 105B | Writes lesson scripts and coaches content creation. Cooking uses the conversations variant. | [Script generator](src/video/generate-script.ts), [tutor routes](src/server/routes/tutor.ts) |
| Token Factory | Serves chat completions, including GLM 5.3 Flash for photography. | [chat](src/server/sarvam/client.ts), [model selection](config/models.json) |
| Saaras v4 | Transcribes a recorded question. | [stt](src/server/sarvam/client.ts) |
| Bulbul v4 Flash | Voices the characters, Hindi lesson lines and spoken answers. | [Narration](src/video/narrate.ts), [speak](src/server/routes/tutor.ts), [tts](src/server/sarvam/client.ts) |
| Mayura | Translates English drafts into the selected regional language. | [localize](src/server/routes/tutor.ts), [translateColloquial](src/server/sarvam/client.ts) |
| Prism | Scores all four key points in one Decisions API call. Each expected level from 0–5 is scaled to 0–10. | [scoreSubmission](src/server/sarvam/client.ts), [lesson criteria](src/server/routes/rubrics.ts) |

## Developer setup

Requires Node 20.12 or newer (`.env` is loaded with Node's built-in `process.loadEnvFile`).

```bash
cp .env.example .env     # paste SARVAM_API_KEY (one key = all models)
npm install
npm run dev                # http://localhost:3000
curl localhost:3000/api/health   # {"sarvam":"reachable", ...}
```

Before deploying anywhere public, set `BASIC_AUTH_USER` and `BASIC_AUTH_PASS` (and `TRUST_PROXY=1` behind a
hosting proxy). Without them the server is open, and anyone who finds it can spend your Sarvam credits.
Per-IP rate limits and a daily ₹ spend limit apply either way (see `.env.example`).

Run `node --import tsx --test tests/*.test.mjs` to exercise the tutor routes and quota logic with simulated providers.

### Daily AI allowance

The header shows how much estimated AI use is left for this browser today. The allowance resets at midnight India time by default. All skills share the same allowance. A signed cookie identifies each browser for 30 days. Devices and browsers are separate because the app has no learner accounts. A second limit applies to browsers sharing a public IP address.

Production requires Upstash Redis. Connect it before deploying and review the [limits and failure behaviour](docs/DEPLOY.md#daily-quotas).

See the [curriculum](docs/CURRICULUM.md), [API](docs/API.md), [video pipeline](docs/VIDEO-PIPELINE.md) and [deployment guide](docs/DEPLOY.md).

## Web app

`public/` is plain HTML, CSS and JavaScript (no build step). Its artwork in `public/img/` is drawn from the same
characters and scenes as the videos; run `npm run ui:art` after changing `src/video/cartoon/character.ts` or `scene.ts`.
The site can be installed as an app (`public/manifest.webmanifest`, icons `public/img/app-*.png`): use the **Install app**
button, or Share → Add to Home Screen on iPhone. It still needs an internet connection.
Watched lessons are remembered in the browser only. Heading font: Baloo 2 (SIL Open Font License), self-hosted.

## Video pipeline

Needs ffmpeg (with ffprobe) on PATH. Each lesson is built in `build/<lessonId>/` and published as
`media/lessons/<lessonId>.mp4`, which the app links to that lesson automatically.

```bash
npm run video:script   -- docs/specs/sample-lesson.json   # sarvam-105b -> build/ph-2/script.json  (review it!)
npm run video:narrate  -- ph-2                             # Bulbul narration per segment
npm run video:assemble -- ph-2                             # captioned slides + narration -> media/lessons/ph-2.mp4
```

To build every lesson that has no video yet (specs for all 24 lessons are in `docs/specs/`):

```bash
npm run video:status     # what each lesson still needs (free)
npm run video:scripts    # write the missing scripts, then REVIEW build/<lessonId>/script.json
npm run video:render     # narrate + assemble; add "-- ph-1 ck-2" to limit it to some lessons
```

Finished lessons are skipped, so re-run after an interruption or when `DAILY_SPEND_LIMIT_INR` stops it.
`media/` is not in git. For a deployed server, either run `npm run video:upload` (Vercel Blob; see `docs/DEPLOY.md`)
and commit `config/videos.json`, or copy the MP4s to the server's `media/lessons/` folder, which is used first.

By default (`config/models.json` → `video.style: "cartoon"`) each lesson becomes an animated **scenario**:
a common mistake sets up a question, then Asha and Rohan take turns teaching the answer at a board with
animated diagrams (each explains about half of the key points), and they recap together. `video:script`
checks the split and asks the model once more if one character does most of the teaching.
Videos are in English (`video.language`; `"hinglish"` also works), voiced by two Sarvam Bulbul v4 Flash voices
set per language in `video.voices`; mouths move with the narration and subtitles run along the bottom.
A 1-minute video renders in about 15 seconds.
Characters' names are in `video.characters`; set `video.style` to `"slides"` for the plain
caption-slide videos instead.
