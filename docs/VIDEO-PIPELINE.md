# AI Video Pipeline — tutoring videos for all three skills

Sarvam AI has no text-to-video model (its video product is dubbing/localization),
so SkillTutor AI **assembles** lesson videos instead of hallucinating them. This
keeps lessons accurate, refreshable, and cheap, and it is a feature: narration
and visuals always match, because both derive from one script JSON.

## Pipeline

```mermaid
flowchart LR
  SPEC["Curriculum spec (lesson outline)"] --> SCRIPT["sarvam-105b: script + shot list JSON"]
  SCRIPT --> QA["Human editor review (mandatory gate)"]
  QA --> VOICE["Bulbul v4 Flash narration (Education voice, pace 0.9)"]
  VOICE --> VIS["Visuals: rendered diagrams, slides, stock technique clips"]
  VIS --> ASM["Remotion + ffmpeg assembly to MP4"]
  ASM --> DUB["Sarvam Dubbing API: 12 Indian languages + SRT"]
  DUB --> CDN["Publish to CDN, link into course graph"]
```

## Step details

Current implementation status: steps 1, 3 and 4 run end to end and produce `media/lessons/<lessonId>.mp4`
(caption slides via ffmpeg; Remotion, stock clips and diagrams are not built yet). Review (step 2) is manual:
edit `build/<lessonId>/script.json` before narrating. Dubbing (step 5) is not implemented yet.

1. **Script generation** (`video/generate-script.ts`)
   - Input: curriculum spec (lesson goals, key points, common mistakes).
   - `sarvam-105b` returns a 3–7 minute script as JSON: segments with
     `narration`, `onScreenText`, `visualCue`, `durationSec`.
   - Skill-specific visual vocabularies: screen demo (content creation),
     annotated example photo (photography), technique clip + step diagram (cooking).
2. **Human review (mandatory)** — editors fix factual and pedagogical issues
   before a single audio second is generated. Provenance metadata
   (`generated_by`, `approved_by`, `version`) is stored with every lesson.
3. **Narration** (`video/narrate.ts`)
   - Bulbul v4 Flash, an Education voice; `pace: 0.9`, `pitch` tuned per skill.
   - `dict_id` pronunciation dictionary for jargon ("mise en place", "bokeh",
     "rule of thirds"). Narration is generated per segment so a one-line fix
     costs one segment, not the whole video.
4. **Visual assembly** (`video/assemble.ts`)
   - Today: ffmpeg renders one captioned slide per segment (lesson title, key point,
     segment counter, progress bar), timed to that segment's narration, then concatenates them.
     ffmpeg runs without a shell and slide text goes through files, so LLM text can't break it.
   - Planned: Remotion renders text overlays, diagrams, and split-screen demos driven by
     the script JSON; ffmpeg stitches narration + visuals + stock clips.
5. **Localization**
   - Sarvam Dubbing API: one job per source video exports video + audio + SRT
     for every target language, voice cloning keeps the same educator voice.

## Cost per 5-minute lesson (₹, pay-as-you-go)

| Line | Cost |
|---|---|
| Script generation (105B, one-time) | ≈ ₹0.50 |
| Narration ~4,500 chars × ₹2/1k | ≈ ₹9 |
| Render compute (our infra) | ≈ negligible |
| Dub to one extra language (₹40/min) | ≈ ₹200 |

Narration is the recurring line; dubs are one-time per language per lesson.
