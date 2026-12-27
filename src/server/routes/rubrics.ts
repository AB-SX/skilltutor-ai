import ck1 from "../../../docs/specs/ck-1.json" with { type: "json" };
import ck2 from "../../../docs/specs/ck-2.json" with { type: "json" };
import ck3 from "../../../docs/specs/ck-3.json" with { type: "json" };
import ck4 from "../../../docs/specs/ck-4.json" with { type: "json" };
import ck5 from "../../../docs/specs/ck-5.json" with { type: "json" };
import ck6 from "../../../docs/specs/ck-6.json" with { type: "json" };
import ck7 from "../../../docs/specs/ck-7.json" with { type: "json" };
import ck8 from "../../../docs/specs/ck-8.json" with { type: "json" };
import cc1 from "../../../docs/specs/cc-1.json" with { type: "json" };
import cc2 from "../../../docs/specs/cc-2.json" with { type: "json" };
import cc3 from "../../../docs/specs/cc-3.json" with { type: "json" };
import cc4 from "../../../docs/specs/cc-4.json" with { type: "json" };
import cc5 from "../../../docs/specs/cc-5.json" with { type: "json" };
import cc6 from "../../../docs/specs/cc-6.json" with { type: "json" };
import cc7 from "../../../docs/specs/cc-7.json" with { type: "json" };
import cc8 from "../../../docs/specs/cc-8.json" with { type: "json" };
import ph1 from "../../../docs/specs/ph-1.json" with { type: "json" };
import ph2 from "../../../docs/specs/sample-lesson.json" with { type: "json" };
import ph3 from "../../../docs/specs/ph-3.json" with { type: "json" };
import ph4 from "../../../docs/specs/ph-4.json" with { type: "json" };
import ph5 from "../../../docs/specs/ph-5.json" with { type: "json" };
import ph6 from "../../../docs/specs/ph-6.json" with { type: "json" };
import ph7 from "../../../docs/specs/ph-7.json" with { type: "json" };
import ph8 from "../../../docs/specs/ph-8.json" with { type: "json" };

// Use the same criteria as the lesson scripts. Static imports bundle them on Vercel.
export const rubrics = new Map([
  ck1, ck2, ck3, ck4, ck5, ck6, ck7, ck8, cc1, cc2, cc3, cc4, cc5, cc6, cc7, cc8, ph1, ph2, ph3, ph4, ph5, ph6, ph7, ph8
].map(spec => [spec.lessonId, spec.keyPoints]));
