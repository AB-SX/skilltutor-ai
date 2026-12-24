# SkillTutor AI v1.0

An AI **tutor** app for **content creation, photography, and cooking** — chat, voice, image critique,
submissions with feedback, and AI-assembled tutoring videos. One **Sarvam AI** key covers every model.

## Run

```bash
cp .env.example .env     # paste SARVAM_API_KEY (one key = all models)
npm install
npm run dev                # http://localhost:3000
curl localhost:3000/api/health   # {"sarvam":"reachable", ...}
```

Open the web app: pick a skill → pick a lesson → chat / attach a photo / 🎙 voice (cooking) → submit for feedback.
`/api/spend` shows today's ₹ burn; `DAILY_SPEND_LIMIT_INR` in `.env` hard-stops AI calls past the limit.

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

## Video pipeline

`npm run video:script` → `video:narrate` → `video:assemble` → `video:dub` (see `docs/API.md`).

MIT
