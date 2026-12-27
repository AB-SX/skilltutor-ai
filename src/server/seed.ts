import type { ChatMessage } from "./sarvam/client.js";

export interface Lesson { id: string; title: string; videoUrl?: string }
export interface Course { id: string; title: string; icon: string; submissionType: "text" | "image" | "voice"; lessons: Lesson[] }

const mk = (prefix: string, titles: string[]): Lesson[] => titles.map((t, i) => ({ id: `${prefix}-${i + 1}`, title: t }));

export const courses: Course[] = [
  { id: "contentCreation", title: "Content Creation", icon: "✍️", submissionType: "text", lessons: mk("cc", [
    "Finding your niche and voice", "Hooks: the first 3 seconds", "Scripting: setup → tension → payoff",
    "Shooting basics for talking-head content", "Editing rhythm: cuts, pacing, captions", "Publishing, thumbnails, SEO",
    "Analytics: reading retention graphs", "Series design and audience building"]) },
  { id: "photography", title: "Photography", icon: "📷", submissionType: "image", lessons: mk("ph", [
    "Exposure triangle (aperture, shutter, ISO)", "Composition rules (rule of thirds, leading lines, framing)",
    "Light: golden hour, direction, diffusion", "Lenses and focal lengths", "Depth of field and bokeh",
    "Editing fundamentals (crop, tone, color)", "Portraits: posing and interaction", "Building a portfolio"]) },
  { id: "cooking", title: "Cooking", icon: "🍳", submissionType: "voice", lessons: mk("ck", [
    "Knife skills and mise en place", "Heat control: sauté, sear, simmer", "Spices and layering flavor",
    "One-pot meals", "Baking basics: ratios matter", "Sauces and gravies", "Plating and presentation",
    "Cooking for guests: timing a full meal"]) },
];

export interface Submission {
  id: string;
  sessionId: string;
  skill: string;
  lessonId: string;
  feedback: string;
  score: Record<string, number> | null;
  createdAt: string;
}

// in-memory stores (swap for Postgres post-sprint); both are size-capped in routes/tutor.ts
export const submissions: Submission[] = [];
export const chatSessions = new Map<string, ChatMessage[]>();
