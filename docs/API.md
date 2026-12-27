# API

Base: `http://localhost:3000` (or deployed URL). The Sarvam key never leaves the server.

| Endpoint | Method | Body | Purpose |
|---|---|---|---|
| `/api/health` | GET | — | `{sarvam: "reachable"|"key_missing"|...}`, today's spend. Never exposes the key |
| `/api/spend` | GET | — | `{day, spentInr, userSpentInr, userLimitInr, remainingInr, resetAt, timeZone, storage}` — credit-burn meter |
| `/api/courses` | GET | — | 3 skills with lesson counts |
| `/api/courses/:id` | GET | — | full course with lessons |
| `/api/tutor` | POST | `{skill, message, image?, lessonId?, sessionId?, host?}` | text/image tutor chat; routes to the skill's model; `image` = `data:image/...;base64` URL (photography critique). With a `sessionId` the last 6 messages are kept as context |
| `/api/tutor/speak` | POST | `{sessionId, host?}` | Bulbul reads the session's latest reply aloud (first ~900 characters); returns `{audio}` (base64 MP3). `host` = `asha` (default) or `rohan`, with the voices in `config/models.json` → `video.voices` |
| `/api/tutor/voice` | POST | `{skill, audioBase64, mimeType?, lessonId?, sessionId?, host?}` | Saaras STT (multipart upload, ≤30 s clip) → tutor LLM → Bulbul TTS; returns `{transcript, reply, audio}`. Food-safety questions get the fixed safety reply, as in typed chat |
| `/api/submissions` | POST | `{skill, lessonId, sessionId, text?, image?}` | feedback on submitted work; `lessonId` must belong to the skill's course |
| `/api/submissions?sessionId=` | GET | — | the caller's own recent submissions with feedback |

Skills: `contentCreation` (text), `photography` (image), `cooking` (voice).
Errors are sanitized (`tutor_unavailable`, 502); keys/photos are redacted from logs.
`sessionId`: 8–64 chars of `[A-Za-z0-9_-]` (the web client sends a random UUID per tab).
Other errors: 400 for invalid input (`unknown_skill`, `unknown_lesson`, `invalid_image`, ...), 401 when basic auth is set and missing,
413 `audio_too_long`, 429 for short-term rate limits or insufficient daily allowance. Daily errors are `user_limit_reached`, `network_limit_reached` and `daily_limit_reached`. These include an ISO `resetAt`, `timeZone` and a Retry-After header. A 503 `quota_unavailable` means the counter could not be checked. If only optional audio or scoring fails, the successful reply carries `quota` with the same error details. Retain the HttpOnly `st_learner` cookie across API calls.

# Video pipeline

```bash
npm run video:status                                      # per lesson: spec / script / narration / video
npm run video:scripts  [-- <lessonId> ...]                # every missing script, then stop for review
npm run video:render   [-- <lessonId> ...]                # narrate + assemble every scripted lesson without a video
npm run video:script   -- docs/specs/sample-lesson.json   # sarvam-105b -> build/<lessonId>/script.json
npm run video:narrate  -- <lessonId>                       # bulbul:v4-flash -> build/<lessonId>/narration-*.mp3
npm run video:assemble -- <lessonId>                       # ffmpeg slides + concat -> media/lessons/<lessonId>.mp4
npm run video:dub      -- <lessonId>                       # not implemented yet (upload/start missing)
```

`lessonId` in the spec must match a lesson id in `src/server/seed.ts` (e.g. `ph-2`) for the app to link the video;
`GET /api/courses/:id` returns `videoUrl` for each lesson whose MP4 exists in `media/lessons/` or is listed in
`config/videos.json` (written by `npm run video:upload [-- <lessonId> ...]`, which copies the MP4s to Vercel Blob).
