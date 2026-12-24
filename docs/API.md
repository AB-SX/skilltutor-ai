# API

Base: `http://localhost:3000` (or deployed URL). The Sarvam key never leaves the server.

| Endpoint | Method | Body | Purpose |
|---|---|---|---|
| `/api/health` | GET | — | `{sarvam: "reachable"|"key_missing"|...}`, today's spend. Never exposes the key |
| `/api/spend` | GET | — | `{day, spentInr}` — credit-burn meter |
| `/api/courses` | GET | — | 3 skills with lesson counts |
| `/api/courses/:id` | GET | — | full course with lessons |
| `/api/tutor` | POST | `{skill, message, image?, lessonId?, sessionId?}` | text/image tutor chat; routes to the skill's model; `image` = data URL (photography critique) |
| `/api/tutor/voice` | POST | `{skill, audioBase64, sessionId?}` | Saaras STT → tutor LLM → Bulbul TTS; returns `{transcript, reply, audio}` |
| `/api/submissions` | POST | `{skill, lessonId, text?, image?}` | feedback on submitted work |
| `/api/submissions` | GET | — | recent submissions with feedback |

Skills: `contentCreation` (text), `photography` (image), `cooking` (voice).
Errors are sanitized (`tutor_unavailable`, 502); keys/photos are redacted from logs.

# Video pipeline

```bash
npm run video:script -- docs/specs/sample-lesson.json   # sarvam-105b -> build/script.json
npm run video:narrate                                    # bulbul:v4-flash -> build/narration-*.mp3
npm run video:assemble                                    # ffmpeg slides+concat -> media/lessons/lesson.mp4
npm run video:dub                                         # Sarvam Dubbing API -> hi-IN (+SRT)
```
