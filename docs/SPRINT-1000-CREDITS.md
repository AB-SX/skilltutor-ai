# 5-Day Sprint on a ₹1,000 Sarvam budget (Option A — recommended)

| Line item | Cost | Notes |
|---|---|---|
| 16 narrated lesson videos (8 content creation + 8 photography) | ₹136 | script via sarvam-105b (~₹0.07 each) + Bulbul narration (~₹8.40 each) |
| 1 hero video dubbed to Hindi (Sarvam Dubbing API, 5 min) | ₹200 | proves localization; skip the rest |
| Runtime reserve | ₹664 | beta usage |
| **Total** | **₹1,000** | alert at ₹800 spent |

## Free-tier rules (protect the reserve)
- Text/image tutors (content creation, photography): effectively unlimited in beta (~₹0.02 per active day).
- Cooking voice: **5 min/day cap per learner** (~₹5.5/day) → reserve covers ~120 free cooking learner-days.
- Meter every request: log model, tokens, ₹; alert at ₹800.

## Explicitly skipped to save credits
- Sarvam Vision recipe parsing (hardcode recipe JSON)
- WebSocket streaming (REST 30 s clips for Saaras)
- kimi-k3.1-pro portfolio reviews; Prism scoring (fold into 105B reply)
- Dubbing beyond the one hero video

## Day plan (unchanged from DESIGN.md §9b)
D1 skeleton + course core · D2 content-creation + photography tutors · D3 cooking voice tutor · D4 one AI video end-to-end (+ hero dub if time) · D5 integration, rate limits, demo.

Alternatives considered: Option B (12 videos + hero dub Hindi+Tamil, ₹498 reserve, ~448 cooking learner-days) and Option C (10 videos, no dub, ₹915 reserve). Option A wins because videos are cheap (₹8.47 each) while dubbing is not (₹200/language).
