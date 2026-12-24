# API

Base: `http://localhost:3000` (or deployed URL). The Sarvam key never leaves the server.

| Endpoint | Method | Body | Purpose |
|---|---|---|---|
| `/api/health` | GET | — | `{sarvam: "reachable"|"key_missing"|...}`, today's spend. Never exposes the key |
| `/api/spend` | GET | — | `{day, spentInr}` — credit-burn meter |
| `/api/courses` | GET | — | 3 skills with lesson counts |
| `/api/courses/:id` | GET | — | full course with lessons |
| `/api/tutor` | POST | `{skill, message, image?, lessonId?, sessionId?}` | text/image tutor chat; routes to the skill's model; `image` = `data:image/...;base64` URL (photography critique). With a `sessionId` the last 6 messages are kept as context |
| `/api/tutor/voice` | POST | `{skill, audioBase64, mimeType?, lessonId?, sessionId?}` | Saaras STT (multipart upload, ≤30 s clip) → tutor LLM → Bulbul TTS; returns `{transcript, reply, audio}`. Food-safety questions get the fixed safety reply, as in typed chat |
| `/api/submissions` | POST | `{skill, lessonId, sessionId, text?, image?}` | feedback on submitted work; `lessonId` must belong to the skill's course |
| `/api/submissions?sessionId=` | GET | — | the caller's own recent submissions with feedback |

Skills: `contentCreation` (text), `photography` (image), `cooking` (voice).
Errors are sanitized (`tutor_unavailable`, 502); keys/photos are redacted from logs.
`sessionId`: 8–64 chars of `[A-Za-z0-9_-]` (the web client sends a random UUID per tab).
Other errors: 400 for invalid input (`unknown_skill`, `unknown_lesson`, `invalid_image`, ...), 401 when basic auth is set and missing,
413 `audio_too_long`, 429 when a per-IP rate limit is hit, 503 `daily_limit_reached` when the daily ₹ limit is spent.

# Video pipeline

```bash
npm run video:script -- docs/specs/sample-lesson.json   # sarvam-105b -> build/script.json
npm run video:narrate                                    # bulbul:v4-flash -> build/narration-*.mp3
npm run video:assemble                                    # ffmpeg slides+concat -> media/lessons/lesson.mp4
npm run video:dub                                         # Sarvam Dubbing API -> hi-IN (+SRT)
```
