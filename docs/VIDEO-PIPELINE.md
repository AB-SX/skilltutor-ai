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

Current implementation status: steps 1, 3 and 4 run end to end and produce `media/lessons/<lessonId>.mp4`.
Review (step 2) is manual: edit `build/<lessonId>/script.json` before narrating. Dubbing (step 5) is not implemented yet.

### Cartoon scenario style (default: `video.style = "cartoon"`)

- **Script**: the LLM writes 10–16 lines for two characters who both teach (`tutor` = Asha, `learner` = Rohan
  in the JSON), in four phases: situation (a common mistake) → question → answer (they take turns: each explains
  about half of the key points, the other adds a short follow-up) → recap (each sums up their own points).
  `video:script` measures how much of the answer and recap each character speaks; outside 30–70% it asks the
  model once more, and warns if the split is still uneven.
  Each line has `speaker`, `phase`, `narration` (the spoken line, also shown as the subtitle), `onScreenText`
  (board heading), `pose` and `visual`. Values outside the allowed lists are repaired, not fatal.
- **Language**: `video.language` is `"english"` (default): English-only script, `en-IN` voices.
  `"hinglish"` writes Hindi words in Devanagari for the voice (as Bulbul recommends) plus a Roman-script `subtitle`.
- **Voices**: each character has its own Sarvam Bulbul v4 Flash voice per language (`video.voices.<language>`
  in `config/models.json`: `tutor`, `learner`, `ttsLanguageCode`). Preview voices in Sarvam's playground before changing them.
- **Rendering** (`src/video/cartoon/`): original flat 2D characters drawn from vector shapes (`character.ts`),
  a scene per skill: creator studio, outdoor shoot, kitchen (`scene.ts`), and a teaching board with animated
  diagrams: question card, checklist, wrong-vs-right compare, rule-of-thirds grid, leading lines, framing,
  hook timeline, heat dial. Mouths open with the loudness of the narration, characters blink, breathe and change
  pose per line. Frames are drawn with `@napi-rs/canvas` and piped straight into ffmpeg (`render.ts`).
- **Reviewing a script**: when you edit a line, edit both `narration` and `subtitle`; to change the drawing, pick another
  `pose` (idle, explain, point, think, thumbsup, wave, confused, ask, happy, shrug) or `visual`.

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
