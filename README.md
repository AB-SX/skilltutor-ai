# SkillTutor AI v1.0

An AI **tutor** app for **content creation, photography, and cooking** — chat, voice, image critique,
submissions with feedback, and AI-assembled tutoring videos. One **Sarvam AI** key covers every model.

## Run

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

Open the web app: pick a skill → pick a lesson → chat / attach a photo / 🎙 voice (cooking) → submit for feedback.

## Models used (all from `config/models.json`)

| Feature | Model |
|---|---|
| Content-creation tutor, scripts, explanations, video scripts | `sarvam-105b` (deep pass: `glm5.3`) |
| Photography image critique | `glm5.3-flash` (portfolio: `kimi-k3.1-pro`) |
| Cooking voice tutor | `sarvam-105b-conversations` + Saaras v4 (STT, codemix) + Bulbul v4 Flash (TTS) |
| Scores/labels | Sarvam Prism |
| Translation (Hinglish) | Mayura · formal: Sarvam-Translate |
| Video localization | Sarvam Dubbing API |
| Embeddings (optional, later) | EmbeddingGemma 2 |

## Docs

`docs/DESIGN.md` (full design + 5-day sprint + ₹1,000 budget) · `docs/API.md` · `docs/VIDEO-PIPELINE.md` ·
`docs/SPRINT-1000-CREDITS.md` · `docs/DEPLOY.md` (free hosting: Fly.io Chennai / Render / Railway / Oracle Always-Free, Supabase, Cloudflare R2) · `docs/CURRICULUM.md`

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
caption-slide videos instead. `video:dub` is not finished yet (see `src/video/dub.ts`).

## AI-assisted development

AI tools helped write parts of this project, including code and documentation. The lesson scripts were drafted with
Sarvam AI models, and the voices in the videos and the app are computer-generated (Sarvam Bulbul).
The tutor's answers are also written by AI and can be wrong, so check anything important, especially food safety.
