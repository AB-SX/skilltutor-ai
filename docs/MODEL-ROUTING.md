# Model Routing — SkillTutor AI on Sarvam AI

All models are reached with one Sarvam API key. LLMs run on the Token Factory
`https://api.sarvam.ai/v2` (OpenAI-compatible; the OpenAI SDK works by changing
the base URL). Speech/translation/dubbing run on the `sarvamai` SDK REST and
WebSocket APIs.

## Per-skill choices

| Feature | Skill | Model (`model` ID) | Rationale |
|---|---|---|---|
| Tutor chat | Content creation | `sarvam-105b` | 128K context reviews long scripts; trained on Indian languages, so Hinglish drafts work; cheap at ₹10/₹25 per 1M tokens |
| Deep critique (on demand) | Content creation | `glm5.3` | strongest reasoning on the platform for structural critique |
| Draft scoring ("rate this hook 1–10") | Content creation | Sarvam Prism | fast System-1 label/score model; cheap enough to run on every draft |
| Tutor chat + photo critique | Photography | `glm5.3-flash` | accepts image input; ₹13.50/1M in — cheap enough for every submission |
| Portfolio review (weekly, deep) | Photography | `kimi-k3.1-pro` | deeper image reasoning for multi-photo reviews |
| Rubric labels (exposure: 1–5, rule-of-thirds: yes/no) | Photography | Sarvam Prism | consistent numeric rubric without a big model call |
| Voice tutor chat | Cooking | `sarvam-105b-conversations` | tuned for real-time dialogue; short replies |
| Speech in (hands-free) | Cooking | Saaras v4 (`saaras:v4`) | 23 languages, code-mixed mode ("namak daal do"), robust on noisy/8 kHz audio; ₹0.49/min |
| Spoken replies + lesson narration | All | Bulbul v4 Flash (`bulbul:v4-flash`) | 200+ voices incl. Education personas, pace/pitch control, ₹2/1k chars |
| Technique explanation | Cooking | `sarvam-105b` | reasoning over recipe/technique context |
| Colloquial translation (Hinglish in/out) | All | Mayura (`mayura:v1`) | conversational, code-mixed, romanized output |
| Formal/reference translation | All | Sarvam Translate | 23 languages, official register |
| Recipe PDF/handwritten note parsing | Cooking | Sarvam Vision | Indic-script OCR to structured JSON |
| Lesson similarity / related-lesson retrieval | All | EmbeddingGemma 2 | embeddings for search and error clustering |
| Video localization | All | Sarvam Dubbing API | one job dubs a lesson into every target Indian language, ₹40/min per language |

## Switching models

Model IDs live in `config/models.json`, never in code:

```json
{
  "skills": {
    "contentCreation": { "tutor": "sarvam-105b", "deepCritique": "glm5.3", "scorer": "sarvam-prism" },
    "photography":     { "tutor": "glm5.3-flash", "portfolioReview": "kimi-k3.1-pro", "scorer": "sarvam-prism" },
    "cooking":         { "tutor": "sarvam-105b-conversations", "explainer": "sarvam-105b", "stt": "saaras:v4", "tts": "bulbul:v4-flash" }
  }
}
```

Token Factory is OpenAI-compatible, so a provider change is a base-URL + model-ID
config change; the app never talks to Sarvam directly — the backend BFF does.

## Pricing reference (pay-as-you-go, checked Dec 2026, excl. GST)

- Sarvam-105B: ₹10 / ₹0.25 (cached) / ₹25 per 1M tokens (introductory)
- GLM-5.3: ₹126 / ₹20 / ₹390 · GLM-5.3-Flash: ₹13.50 / ₹2.50 / ₹45
- Saaras v4: ₹0.49/min (billed per second) · Bulbul v4 Flash: ₹2 / 1k chars
- Dubbing: ₹40/min of source media, per target language (editor flow ₹80)
- Free credits: ₹100 on signup. Source: https://www.sarvam.ai/api-pricing
