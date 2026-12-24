# SkillTutor AI — Project Design Document

An **AI tutor** (not a practice/drill app) that teaches three skills: **content creation, photography, and cooking**. Every skill is taught through two channels: an AI **tutor conversation** and AI-generated **tutoring videos**. The entire AI layer runs on **Sarvam AI** — one API key, one `sarvamai` SDK, one ₹ credit balance across LLMs, speech, translation, and dubbing.

## 1. Vision & Scope

- **Goal**: teach a skill the way a human tutor would — explain, demonstrate, watch the learner's work, and give feedback — via chat, voice, and video lessons.
- **Tutor, not practice app**: no spaced repetition, streaks, XP, or exercise drilling. The core loop is: **lesson video → tutor conversation → learner submits work (photo/script/dish description) → tutor feedback → next lesson**.
- **Skills at launch**: content creation, photography, cooking.
- **AI provider**: Sarvam AI. Model choice per skill is a config entry, not an integration.

## 2. Model choices per skill (the core decision)

| Skill | Tutor model | Why | Feedback / grading | Lesson video narration |
|-------|-------------|-----|-------------------|------------------------|
| **Content creation** (scripts, hooks, editing, SEO) | `sarvam-105b` (128K context, 10 Indic languages + English) | Long-form script review needs big context; learners may write in Hinglish; Mayura understands colloquial drafts | `glm5.3` (strongest reasoning) for deep critique; **Sarvam Prism** for cheap 1–10 scores ("rate this hook") feeding dashboards | Bulbul v4 Flash (₹2/1k chars) |
| **Photography** (composition, exposure, editing) | `glm5.3-flash` — **accepts image input**, so the tutor critiques the learner's uploaded photo against composition rules | Image-in, text-out critique is the product; cheap enough for every submission | `kimi-k3.1-pro` (deeper image reasoning) for portfolio-level reviews; Prism for rubric labels (rule-of-thirds: yes/no, exposure: 1–5) | Bulbul v4 Flash |
| **Cooking** (recipes, techniques, plating) | `sarvam-105b-conversations` (low-latency dialogue) + **Saaras v4** for hands-free voice in the kitchen | Cooks have wet hands and no keyboard: voice-first tutoring, speech understood even over kitchen noise; Saaras handles code-mixed speech ("namak daal do") and 8 kHz/phone audio | `sarvam-105b` for technique explanations; Prism for "is this substitution safe? yes/no" | Bulbul v4 Flash, Education voices |

Shared services: **EmbeddingGemma 2** (find related lessons, cluster learner errors), **Mayura** (colloquial translation, Hinglish), **Sarvam-Translate** (formal), **Sarvam Vision** (parse uploaded recipe PDFs/notes in Indic scripts), **Sarvam Dubbing API** (localize finished lesson videos into 12 Indian languages).

Token Factory pricing (per 1M tokens in/cached/out, pay-as-you-go): Sarvam-105B ₹10/₹0.25/₹25 · GLM-5.3 ₹126/₹20/₹390 · GLM-5.3-Flash ₹13.50/₹2.50/₹45 · Kimi-k3.1-pro and Prism priced per dashboard. Speech: Saaras ₹0.49/min · Bulbul ₹2/1k chars · Dubbing ₹40/min per target language.

## 3. System Architecture

```mermaid
flowchart TD
  subgraph Client["Client (React Native / Web)"]
    CHAT["Tutor Chat (text, voice, image upload)"]
    PLAYER["Lesson Video Player"]
    PROG["Course Progress View"]
  end

  subgraph Backend["Backend (Node.js + PostgreSQL)"]
    API["API / BFF"]
    AUTH["Auth"]
    COURSE["Course & Lesson Service"]
    TUTOR["Tutor Orchestrator (per-skill prompt + model routing)"]
    SUBMIT["Learner Submission Service (script file / photo / dish log)"]
    FEEDBK["Feedback & Rubric Service"]
  end

  subgraph VideoPipeline["AI Video Pipeline (offline, per lesson)"]
    SCRIPT["Sarvam-105B: lesson script + storyboard JSON"]
    VOICE["Bulbul v4 Flash: narration audio"]
    VIS["Visual Assembly: slides/stock clips/diagrams (Remotion + ffmpeg)"]
    ASM["Assemble MP4"]
    DUB["Sarvam Dubbing API: localize to 12 languages (optional)"]
  end

  subgraph AIServices["Sarvam AI (one key, one ₹ balance)"]
    LLM["sarvam-105b / 105b-conversations: tutor chat"]
    VLM["glm5.3-flash / kimi-k3.1-pro: image critique"]
    PRISM["Sarvam Prism: scores & rubric labels"]
    STT["Saaras v4: voice input (cooking)"]
    TTS["Bulbul v4 Flash: narration & spoken replies"]
    EMB["EmbeddingGemma 2: lesson similarity"]
  end

  CHAT --> API
  PLAYER --> COURSE
  PROG --> COURSE
  API --> TUTOR
  TUTOR --> LLM
  TUTOR --> VLM
  TUTOR --> STT
  TUTOR --> TTS
  SUBMIT --> FEEDBK
  FEEDBK --> VLM
  FEEDBK --> PRISM
  SCRIPT --> VOICE --> VIS --> ASM --> DUB
  ASM --> COURSE
  TUTOR --> EMB
  API --> AUTH
```

## 3b. Project / repository structure

```mermaid
flowchart TD
  subgraph REPO["skilltutor-ai/"]
    subgraph DOCS["docs/"]
      DESIGN["DESIGN.md (this document)"]
      ROUTINGMD["MODEL-ROUTING.md (Sarvam model per feature)"]
      VIDEOMD["VIDEO-PIPELINE.md"]
      CURR["CURRICULUM.md (3 skills x 8 lessons)"]
      SPECS["specs/sample-lesson.json"]
    end
    subgraph CONFIG["config/"]
      MODELSJSON["models.json (all model IDs live here, not in code)"]
    end
    subgraph SERVER["src/server/ (Fastify backend)"]
      INDEX["index.ts (entry)"]
      subgraph SARVAM["sarvam/"]
        CLIENT["client.ts (Token Factory chat + Bulbul TTS wrapper)"]
      end
      subgraph ROUTES["routes/"]
        TUTORRT["tutor.ts (per-skill persona + model routing)"]
      end
    end
    subgraph VIDEO["src/video/ (AI lesson video pipeline)"]
      GEN["generate-script.ts (sarvam-105b)"]
      NARR["narrate.ts (Bulbul)"]
      ASM["assemble.ts (Remotion + ffmpeg)"]
    end
    README["README.md"]
    ENV[".env.example (SARVAM_API_KEY)"]
    PKG["package.json"]
  end

  TUTORRT --> CLIENT
  CLIENT --> MODELSJSON
  INDEX --> TUTORRT
  GEN --> MODELSJSON
  NARR --> CLIENT
  ASM --> NARR
  SPECS --> GEN
```

How a learner request flows through the code: **client → `src/server/index.ts` → `routes/tutor.ts`** (looks up the skill in `config/models.json`, applies the tutor persona) **→ `sarvam/client.ts`** (calls the right Token Factory / speech model) **→ response**. Video lessons flow the other way, offline: `docs/specs/*.json` → `generate-script.ts` → `narrate.ts` → `assemble.ts` → CDN asset linked from the course graph.

## 4. AI Video Pipeline (tutoring content for all three skills)

Sarvam has no text-to-video model, so videos are **assembled**, not hallucinated — this is a feature: lessons stay accurate and cheap.

```mermaid
flowchart LR
  SPEC["Curriculum Spec (lesson outline + key points)"] --> SCRIPT["Sarvam-105B: write script + shot list as JSON"]
  SCRIPT --> QA["Human editor review (mandatory)"]
  QA --> VOICE["Bulbul v4 Flash: narration, Education voice, pace 0.9"]
  VOICE --> VIS["Visuals: rendered diagrams, slides, stock technique clips, split-screen demos"]
  VIS --> ASM["Remotion/ffmpeg assembly → MP4"]
  ASM --> DUB["Sarvam Dubbing API → Hindi, Tamil, Telugu, +9 more (₹40/min per language)"]
  DUB --> CDN["Publish to CDN, lesson linked in course graph"]
```

- **Script**: Sarvam-105B generates a 3–7 minute lesson script with a structured shot list (narration text, on-screen text, visual cue, duration). Human editor approves.
- **Narration**: Bulbul v4 Flash with an Education voice; `pace` slowed to ~0.9 for teaching; `dict_id` pronunciation dictionary for skill jargon (e.g., "mise en place", "bokeh").
- **Visuals**: for content creation, screen-recorded demos; for photography, annotated example photos with callouts rendered programmatically; for cooking, technique stock clips plus step diagrams. Text overlays come from the script JSON, so visuals always match narration.
- **Localization**: one finished video is dubbed into 12 Indian languages with the Dubbing API (voice cloning keeps the same educator voice), each export includes SRT subtitles.
- **Refresh**: fixing one lesson = edit script JSON, regenerate narration, re-render — no studio time.

## 5. Tutor interaction design per skill

- **Content creation**: learner pastes a script/caption; tutor (`sarvam-105b`) critiques structure, hook, and CTA, then `glm5.3` does a deeper pass on request; Prism scores each version so the learner sees improvement numerically.
- **Photography**: learner uploads a photo; `glm5.3-flash` critiques against the current lesson's rules with on-image language ("top-left intersection"), suggests one change to try; weekly portfolio review uses `kimi-k3.1-pro`.
- **Cooking**: voice-first session mode — Saaras transcribes (codemix mode), `sarvam-105b-conversations` responds with short spoken replies through Bulbul, pacing the recipe step by step, answering substitutions in the moment.
- **Guardrail for all tutors**: skill-specific system prompts with level constraints, max 3 critique points per turn, no medical/dietary advice beyond common-sense food safety from cooking; human escalation path ("ask a real instructor") in roadmap.

## 6. Data model (core entities)

```mermaid
erDiagram
  USER ||--o{ ENROLLMENT : has
  ENROLLMENT }o--|| SKILL_COURSE : targets
  SKILL_COURSE ||--o{ MODULE : contains
  MODULE ||--o{ LESSON : contains
  LESSON ||--o{ VIDEO_ASSET : has
  LESSON ||--o{ SUBMISSION : receives
  USER ||--o{ SUBMISSION : makes
  SUBMISSION ||--o{ FEEDBACK : graded_by
  USER ||--o{ CHAT_SESSION : has
  CHAT_SESSION }o--|| TUTOR_PROMPT : uses
```

- `LESSON` holds the script JSON + video asset URIs per language; `SUBMISSION` is polymorphic (text draft / image / cooking log with optional voice memo).
- `FEEDBACK` stores both the LLM critique and the Prism rubric scores, so progress views show trends without another model call.

## 7. Screens

1. **Onboarding**: pick skill, level, and (for cooking) voice-first mode preference.
2. **Course path**: modules with lesson videos (watched state), no gamification chrome.
3. **Lesson video player**: Bulbul-narrated video, speed control, subtitle language switch (dubbed versions).
4. **Tutor chat**: per-skill tutor persona; image/file upload for photography and content creation; mic button for cooking.
5. **Submission & feedback**: submit work, receive critique + rubric scores, trend line over past submissions.
6. **Progress**: simple module completion + skill level estimate; no streaks, XP, or leagues.

## 8. Tech Stack

| Layer | Choice |
|-------|--------|
| Client | React Native + TypeScript (mobile for kitchen voice mode), web via React |
| Backend | Node.js (Fastify) + PostgreSQL |
| AI | Sarvam AI: Token Factory `/v2` (OpenAI-compatible) for all LLMs; Saaras/Bulbul REST + WebSocket for voice |
| Video | Remotion + ffmpeg for assembly; Sarvam Dubbing API for localization |
| Storage | S3-compatible object store for videos, photos, submissions |
| Auth | Firebase Auth |
| Billing | RevenueCat, UPI-friendly; free tier limits tutor turns, paid unlocks video library + unlimited feedback |

## 9. Build phases

```mermaid
gantt
  title SkillTutor AI — 5-Day Sprint
  dateFormat YYYY-MM-DD
  section Core
    Skeleton + course core :done, d1, 2026-12-24, 1d
  section Tutors
    Content + photography tutors :d2, after d1, 1d
    Cooking voice tutor :d3, after d2, 1d
  section Video + Demo
    AI video pipeline (1 lesson) :d4, after d3, 1d
    Integration + demo :d5, after d4, 1d
```

- **Phase 1** (weeks 1–3): course graph, video player, submissions.
- **Phase 2** (weeks 4–7): the three tutors, cheapest-first (text → image → voice).
- **Phase 3** (weeks 8–11): AI video pipeline, first 10 lessons per skill, dub pilot in Hindi + Tamil.

## 9b. 5-day build sprint (compressed plan)

Assumes 1 builder with AI-assisted coding, Sarvam pay-as-you-go credits, and a deliberately narrowed scope: **1 lesson + 1 working tutor per skill, no dubbing, no billing, no mobile** (web first; cooking runs voice in-browser). Everything else moves to post-sprint.

**Day 1 — Skeleton + course core.** Repo + deploy skeleton (Fastify, Postgres or SQLite for speed, one-page React client), schema (`courses`, `lessons`, `submissions`, `feedback`), `config/models.json` routing, Sarvam key live. Seed 3 skills × 1 lesson from `CURRICULUM.md` (composition lesson, hooks lesson, knife-skills lesson). *Exit:* course path page renders 3 skills; `POST /api/tutor` gets a real `sarvam-105b` reply.

**Day 2 — Content-creation + photography tutors.** Tutor personas + lesson-context injection in `tutor.ts`; text submission flow (paste script → critique, max 3 points); Prism 1–10 score stored with each version. Then image upload (compress, EXIF strip) → `glm5.3-flash` critique against the composition lesson's rules with one suggested change. *Exit:* two tutors demo-able: paste a script for a critique; upload a photo for a rule-anchored critique.

**Day 3 — Cooking voice tutor.** In-browser mic (MediaRecorder) → Saaras v4 REST (30 s clips are fine for MVP, skip WebSocket) → `sarvam-105b-conversations` (≤2 short sentences, step-paced, food-safety gate) → Bulbul v4 Flash reply; recipe loaded from a hardcoded JSON (skip Sarvam Vision parsing). *Exit:* talk through the knife-skills recipe hands-free on a phone browser.

**Day 4 — AI video pipeline, one lesson end-to-end.** `generate-script.ts` from `docs/specs/sample-lesson.json` → your manual review → `narrate.ts` per-segment Bulbul audio → simple assembly: slides/captions over narration with ffmpeg (skip Remotion polish), one 3-minute lesson video published to storage and playable in-app. *Exit:* watchable AI-assembled tutoring video for photography lesson 2.

**Day 5 — Integration, hardening, demo.** End-to-end pass: enroll → watch video → chat with tutor → submit work → feedback stored; error handling and API-key safety (BFF only, never client); cost log per request (₹ metering to console); fix list; record demo video. *Exit:* a 5-minute demo: three skills, three tutors, one AI-generated lesson video.

**Explicitly cut from the 5-day scope** (do not attempt): dubbing/localization, portfolio reviews (`kimi-k3.1-pro`), deep-critique pass (`glm5.3`), versioned drafts with trends, mobile apps, auth beyond a dev login, billing, editor review UI (you review scripts manually), 30-lesson content set (3 videos max: reuse the pipeline for one per skill only if Day 4 finishes early).

**Sprint risks**: Day 3 (voice) is the most likely slip — fallback is a typed cooking chat; Day 4 ffmpeg assembly is the second — fallback is captions-only video. If a day slips more than half a day, cut the third skill's video, not the tutor.

**Post-sprint (realistic next 3 weeks)**: auth + mobile shell, editor review workflow, rubric tuning on real submissions, 10 lessons per skill, dubbing pilot, metering + free-tier limits, beta.

## 9c. Optimized plan for a ₹1,000 Sarvam credit budget (recommended: Option A)

| Item | Option A (recommended) | Option B | Option C |
|------|----------------------|----------|----------|
| Narrated lesson videos | **16 (full 8+8 tracks)** | 12 (6+6) | 10 |
| Content cost | ₹136 | ₹102 | ₹85 |
| Dubbing | 1 hero video → Hindi (₹200) | 1 hero video → Hindi + Tamil (₹400) | none |
| Runtime reserve | **₹664** | ₹498 | ₹915 |
| Reserve covers | ~598 cooking-voice learner-days (~₹1.11/day); text/image tutoring effectively unlimited (~₹0.02/day) | ~448 cooking learner-days | ~824 cooking learner-days |

**Why Option A**: the full 16-video library is only ₹136, so cutting videos buys almost nothing; dubbing everything is what blows the budget (16 videos × Hindi = ₹3,200). Dub one hero lesson to prove the localization pipeline, keep the rest English for beta.

**Sprint rules under this budget:**
- Free tier: text/image tutors effectively unlimited; **cooking voice capped at 5 min/day per learner** (≈₹5.5/day → ~120 free learner-days from reserve), anything beyond goes to paid tier.
- Meter every request (model + tokens + ₹) to the cost log from Day 1; alert at ₹800 spent.
- Skip: Sarvam Vision parsing (use hardcoded recipe JSON), WebSocket streaming (REST clips), portfolio reviews (`kimi-k3.1-pro`), Prism scoring optional (fold into 105B reply).

## 10. Key handling & security

**1. Client-side: no keys ever reach the browser/app.** All Sarvam calls go through the Fastify backend (BFF rule); the client holds only a session token for our own API. Inspecting the app reveals no Sarvam key.

**2. Backend: keys out of code and repo.** Environment variables only; `.env` gitignored, `.env.example` committed with placeholders; production keys in platform secret storage (injected at deploy, never in images or CI logs); CI uses GitHub Actions secrets (auto-masked in logs).

**3. Transit & logging (the masking proper).** Key travels only in the `api-subscription-key` header over HTTPS, never in URLs. Fastify logger configured with a `redact` list covering `headers["api-subscription-key"]`, `headers.authorization`, and `body.image` (learner photos are PII too). Error responses to clients are sanitized (`tutor_unavailable`, never raw upstream errors). Cost logs store model, token counts and ₹ — never keys or full prompts.

**4. Operational hygiene.** Separate key per environment (dev/staging/prod) so a leaked dev key is revocable without touching production; scheduled rotation; rate limits on our own `/api/*` so a scraped session token can't burn Sarvam credits; ₹100 spend alert on the Sarvam dashboard as a leak detector.

**Sprint-specific risk**: with a dev login in the 5-day sprint, the realistic leak is not the key but an unprotected endpoint spending credits for free — Day 5's rate limits + error sanitization are what actually protect the ₹100.

## 11. Risks & Mitigations

| Risk | Mitigation |
|------|------------|
| LLM tutors give wrong technique advice (esp. food safety) | Curated curriculum context passed to every tutor turn; food-safety answers template-gated; tutor disclaims and defers to recipe source |
| Image critique quality varies by phone photo | Critique rubric anchored to the lesson's specific rules, not open-ended taste |
| Sarvam introductory prices change | Model IDs in config; budget at non-intro rates; OpenAI-compatible API keeps providers swappable behind the BFF |
| AI video feels robotic | Script human review + Education voice tuning + real demo footage for technique segments; narration regenerated per-line, not whole video |
| Voice tutoring latency in kitchen | `sarvam-105b-conversations` tuned for dialogue; WebSocket streaming Saaras + Bulbul; steps pre-fetched per recipe |
| Learners expect ChatGPT-level English chat | Positioning is India-first: Hinglish support via Mayura/Saaras codemix is the differentiator, not a fallback |