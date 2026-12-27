// A per-tab ID owns submissions; a fresh chat ID isolates each course conversation.
function newSessionId() {
  if (crypto.randomUUID) return crypto.randomUUID(); // secure contexts (https, localhost)
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}
const submissionSessionId = newSessionId();
let skill = null, lessonId = null, pendingImage = null, sessionId = newSessionId();
let selectingCourse = false;
const $ = (id) => document.getElementById(id);
const MAX_RECORDING_MS = 30000; // Saaras REST accepts at most 30 s per clip

// Build elements with textContent only: server and LLM text is never parsed as HTML.
function el(tag, props = {}, children = []) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  for (const c of children) e.append(c);
  return e;
}

const SKILLS = {
  contentCreation: {
    line: "Make videos people actually watch", cast: "/img/rohan-explain.webp",
    host: "Paste a script, a hook or a video idea. I'll tell you what works and what to change.",
    placeholder: "Paste your script or ask about your video idea",
    chips: ["Give me 3 hooks for a video about ", "Is this title clear? ", "What should I post in my first week?"],
  },
  photography: {
    line: "Take photos you're proud of", cast: "/img/asha-wave.webp",
    host: "Add one of your photos and I'll suggest one thing to try on the next shot.",
    placeholder: "Add a photo, or ask about light, lenses or framing",
    chips: ["Why are my indoor photos blurry?", "How can I improve this photo?", "Which settings suit a portrait at sunset?"],
  },
  cooking: {
    line: "Cook with confidence", cast: "/img/rohan-happy.webp",
    host: "Hands busy? Tap Speak and talk to me while you cook.",
    placeholder: "Tell me what you're cooking, or tap Speak",
    chips: ["My gravy has lumps. How do I fix it?", "What can I cook in one pot tonight?", "How do I stop onions from burning?"],
  },
};
const ERRORS = {
  tutor_unavailable: "{name} couldn't be reached. Check the internet connection and try again.",
  feedback_unavailable: "Feedback couldn't be created. Check the internet connection and try again.",
  voice_unavailable: "Voice isn't working right now. You can type your question instead.",
  speech_unavailable: "{name} can't speak right now, but the answer is on the screen.",
  audio_too_long: "That recording was too long. Keep it under 30 seconds.",
  empty_submission: "Write something or add a photo first, then ask for feedback.",
  invalid_image: "That photo type isn't supported. Use a JPG, PNG, WebP or HEIC photo.",
};
const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // the server accepts 15 MB requests; base64 adds a third
const MAX_IMAGE_NOTE = "That photo is over 10 MB. Choose a smaller one.";

const NAMES = { asha: "Asha", rohan: "Rohan" };
let courses = [], course = null;

// Remembered on this device only: which lessons were watched, and the last skill opened.
function load(key, fallback) { try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; } }
function save(key, value) { try { localStorage.setItem(key, JSON.stringify(value)); } catch {} }
const savedLanguage = load("skilltutor.language", "en");
const language = Array.from($("language").options).some(o => o.value === savedLanguage) ? savedLanguage : "en";
const hi = language === "hi";
const quotaLabels = {
  daily_limit_reached: hi ? "आज का साझा एआई बजट इस अनुरोध के लिए कम है।" : "SkillTutor’s shared AI budget is too low for this request.",
  user_limit_reached: hi ? "इस ब्राउज़र का आज का एआई बजट इस अनुरोध के लिए कम है।" : "This request exceeds your remaining daily AI allowance.",
  network_limit_reached: hi ? "इस नेटवर्क की आज की एआई सीमा पूरी हो गई है।" : "This request exceeds the daily AI allowance for this network.",
};
function resetLabel(data) {
  const when = new Date(data.resetAt);
  if (!Number.isFinite(when.getTime())) return "";
  return when.toLocaleString(hi ? "hi-IN" : "en-IN", { day: "numeric", month: "short",
    hour: "numeric", minute: "2-digit", hour12: true, timeZone: data.timeZone, timeZoneName: "short" });
}
function quotaMessage(data) {
  if (data?.error === "quota_unavailable") return hi
    ? "एआई बजट की जाँच नहीं हो सकी। थोड़ी देर में फिर कोशिश करें।"
    : "We couldn't check your AI allowance. Please try again shortly. Lesson videos still work.";
  if (!data || !Object.hasOwn(quotaLabels, data.error)) return "";
  const reset = resetLabel(data);
  return quotaLabels[data.error] + (hi
    ? " सीमा " + reset + " पर फिर शुरू होगी। आप वीडियो देख सकते हैं।"
    : " Resets " + reset + ". You can still watch lesson videos.");
}
ERRORS.score_unavailable = hi ? "अभी अंक उपलब्ध नहीं हैं।" : "Scores are unavailable right now. Your feedback is above.";
$("language").value = language;
$("language").onchange = () => {
  const choice = $("language").value;
  save("skilltutor.language", choice);
  if (load("skilltutor.language") !== choice) {
    $("language").value = language;
    setStatus("Enable browser storage to save your language. भाषा सहेजने के लिए ब्राउज़र स्टोरेज चालू करें।");
    return;
  }
  try {
    sessionStorage.setItem("skilltutor.resume", JSON.stringify({ skill, lessonId, draft: $("msg").value }));
  } catch {}
  location.reload();
};
if (hi) {
  document.documentElement.lang = "hi";
  Object.assign(NAMES, { asha: "आशा", rohan: "रोहन" });
  Object.assign(SKILLS.contentCreation, {
    title: "कंटेंट बनाना", line: "दिलचस्प वीडियो बनाना सीखें",
    host: "अपना विचार या स्क्रिप्ट भेजें। हम मिलकर इसे बेहतर बनाएँगे।",
    placeholder: "वीडियो के बारे में पूछें", chips: ["वीडियो कैसे शुरू करूँ?", "क्या यह शीर्षक सही है? ", "पहले हफ़्ते क्या पोस्ट करूँ?"]
  });
  Object.assign(SKILLS.photography, {
    title: "फ़ोटोग्राफ़ी", line: "बेहतर तस्वीरें खींचें",
    host: "अपनी फ़ोटो भेजें। अगले शॉट के लिए एक सुझाव मिलेगा।",
    placeholder: "फ़ोटो जोड़ें या कैमरे के बारे में पूछें", chips: ["फ़ोटो धुँधली क्यों है?", "इस फ़ोटो को कैसे सुधारूँ?", "शाम को कौन सी सेटिंग रखूँ?"]
  });
  Object.assign(SKILLS.cooking, {
    title: "खाना बनाना", line: "आत्मविश्वास से खाना बनाएँ",
    host: "आज क्या बना रहे हैं? हाथ व्यस्त हैं तो बोलें बटन दबाएँ।",
    placeholder: "खाना बनाने का सवाल लिखें या बोलें", chips: ["ग्रेवी की गुठलियाँ कैसे हटाऊँ?", "एक बर्तन में क्या बनाऊँ?", "प्याज़ को जलने से कैसे बचाऊँ?"]
  });
  for (const node of document.querySelectorAll("[data-hi]")) node.textContent = node.dataset.hi;
  $("msg").setAttribute("aria-label", "अपना सवाल लिखें");
}

let host = load("skilltutor.host", "asha") === "rohan" ? "rohan" : "asha"; // who answers in the chat
const stored = load("skilltutor.watched", []);
const watched = new Set(Array.isArray(stored) ? stored : []);

const setStatus = (text) => { $("status").textContent = text; };

/** Calls the API and always resolves: either the reply, or { error } with a message to show. */
async function post(url, body) {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...body, language, aloud: $("aloud").checked }) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) return d;
    const notice = quotaMessage(d);
    if (notice) return { code: d.error, error: notice, quota: true };
    if (r.status === 429) return { error: "That was a lot of messages at once. Wait a minute, then try again." };
    return { code: d.error, error: ERRORS[d.error]?.replace("{name}", NAMES[host]) ?? "Something went wrong. Please try again." };
  } catch {
    return { error: "SkillTutor can't be reached. Check that the server is running, then try again." };
  }
}

async function refreshSpend() {
  const meter = $("spend");
  try {
    const s = await (await fetch("/api/spend", { cache: "no-store" })).json();
    if (!Number.isFinite(s.remainingInr)) throw new Error();
    meter.textContent = (hi ? "शेष ₹" : "₹") + s.remainingInr.toFixed(2) + (hi ? "" : " left today");
    meter.title = (hi ? "सीमा फिर शुरू होगी " : "Resets ") + resetLabel(s);
  } catch {
    meter.textContent = hi ? "बजट उपलब्ध नहीं" : "Allowance unavailable";
    meter.title = "";
  }
}

// ---- skills ----
function drawSkills() {
  $("skills").replaceChildren(...courses.map((c) => {
    const ui = SKILLS[c.id];
    const b = el("button", { type: "button", className: "skill" }, [
      el("img", { className: "set", src: `/img/scene-${c.id}.webp`, alt: "" }),
      el("img", { className: "cast", src: ui.cast, alt: "" }),
      el("span", {}, [el("b", { textContent: ui.title || c.title }), el("small", { textContent: ui.line })]),
    ]);
    b.dataset.skill = c.id;
    b.onclick = () => selectCourse(c.id, true);
    return b;
  }));
}

async function selectCourse(id, scroll = false) {
  // Don't let a late course fetch or tutor reply overwrite a newer selection.
  if (selectingCourse || $("send").disabled) return;
  selectingCourse = true;
  let c;
  try {
    const r = await fetch(`/api/courses/${encodeURIComponent(id)}`);
    if (!r.ok) throw new Error();
    c = await r.json();
  } catch { setStatus("Lessons couldn't be loaded. Refresh the page to try again."); return; }
  finally { selectingCourse = false; }
  if (skill !== id) {
    // Start a clean conversation for the new skill, including a new server-side chat ID.
    // Keep the submission ID separate so course switching doesn't change work ownership.
    revision = undefined;
    sessionId = newSessionId();
    stopSpeaking();
    stopRecording();
    $("chat").replaceChildren();
    $("msg").value = "";
    clearImage();
    setStatus("");
  }
  if (hi) {
    c.title = SKILLS[id].title;
    for (const lesson of c.lessons) if (lesson.hindi) lesson.title = lesson.hindi.title;
  }
  skill = id; course = c;
  save("skilltutor.skill", id);
  document.body.dataset.skill = id;
  document.querySelectorAll(".skill").forEach((b) => b.setAttribute("aria-pressed", b.dataset.skill === id));
  $("courseCard").hidden = false;
  $("courseTitle").textContent = c.title;
  $("set").src = `/img/scene-${id}.webp`;
  greet();
  $("msg").placeholder = SKILLS[id].placeholder;
  $("chips").replaceChildren(...SKILLS[id].chips.map((text) => {
    const b = el("button", { type: "button", textContent: text.trim() });
    b.onclick = () => { $("msg").value = text; $("msg").focus(); }; // fills the box; nothing is sent until Send
    return b;
  }));
  // open on the first lesson not watched yet
  showLesson(c.lessons.find((l) => (l.videoUrl || (hi && l.hindi)) && !watched.has(l.id)) ?? c.lessons[0]);
  if (scroll) $("courseCard").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" });
}

// ---- lessons and player ----
/** "Light: golden hour" / "Composition rules (rule of thirds, ...)" -> [title, detail] */
function splitTitle(t) {
  const m = t.match(/^(.*?)\s*\((.*)\)$/) ?? t.match(/^(.*?):\s*(.*)$/);
  return m ? [m[1], m[2]] : [t, ""];
}
const current = () => course.lessons.find((l) => l.id === lessonId);
const nextLesson = () => course.lessons[course.lessons.findIndex((l) => l.id === lessonId) + 1];

function drawLessons() {
  $("lessons").replaceChildren(...course.lessons.map((l, i) => {
    const [title, detail] = splitTitle(l.title), seen = watched.has(l.id);
    const note = [(l.videoUrl || (hi && l.hindi)) ? "" : "Video coming soon", detail].filter(Boolean).join(" · ");
    const b = el("button", { type: "button", className: "lesson" + (seen ? " seen" : "") }, [
      el("i", { textContent: seen ? "✓" : i + 1 }),
      el("span", {}, [title, ...(note ? [el("small", { textContent: note })] : [])]),
    ]);
    if (seen) b.setAttribute("aria-label", `${l.title}, watched`);
    if (l.id === lessonId) b.setAttribute("aria-current", "true");
    b.onclick = () => { showLesson(l); play(); };
    return el("li", {}, [b]);
  }));
  const done = course.lessons.filter((l) => watched.has(l.id)).length;
  $("progressText").textContent = hi ? `${course.lessons.length} में से ${done} पूरे` : `${done} of ${course.lessons.length} watched`;
  $("progressBar").style.width = `${(done / course.lessons.length) * 100}%`;
}

function action(text, onclick, className = "btn quiet", icon = false) {
  const b = el("button", { type: "button", className, textContent: text, onclick });
  if (icon) {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), p = document.createElementNS("http://www.w3.org/2000/svg", "path");
    svg.setAttribute("viewBox", "0 0 18 18"); svg.setAttribute("aria-hidden", "true"); p.setAttribute("d", "M3 1.5v15l13-7.5z");
    svg.append(p); b.prepend(svg);
  }
  return b;
}
function pose(name) { for (const who of ["asha", "rohan"]) $(who).src = `/img/${who}-${name}.webp`; }

/** Selects a lesson (context for chat and submissions) and shows its title on the board, ready to play. */
// Hindi lessons use the existing set and character frames. A generation token discards
// late network/decode results after a pause, a new lesson or a conversation.
let generation = 0, lessonSource = null, mouthTimer, activeLine = -1;
const clips = new Map();
function stopLesson() {
  ++generation;
  clearInterval(mouthTimer);
  if (lessonSource) { lessonSource.onended = null; lessonSource.stop(); lessonSource = null; }
  activeLine = -1;
  $("poster").classList.remove("dialogue");
}
function pauseLesson() {
  if (activeLine < 0) return;
  const index = activeLine;
  stopLesson();
  pose("wave");
  $("poster").classList.add("dialogue");
  $("boardActions").replaceChildren(action("फिर सुनें", () => narrate(index)), action("आगे", () => narrate(index + 1)));
}
async function narrate(index) {
  if (recorder) return;
  stopSpeaking();
  stopLesson();
  const lines = current().hindi.lines;
  if (index >= lines.length) { $("vid").onended(); return; }
  const token = generation, who = index % 2 ? "rohan" : "asha";
  const key = lessonId + "/" + index;
  activeLine = index;
  pose("wave");
  $("poster").classList.add("dialogue");
  $("confetti").replaceChildren();
  $("boardKicker").textContent = NAMES[who] + " · " + (index + 1) + "/" + lines.length;
  $("boardTitle").textContent = lines[index];
  $("boardActions").replaceChildren(action("रोकें", pauseLesson), action("आगे", () => narrate(index + 1)));
  try {
    unlockAudio();
    if (!clips.has(key)) {
      const result = await post("/api/lesson-audio", { lessonId, line: index });
      if (token !== generation) return;
      if (result.quota) setStatus(result.error);
      if (!result.audio) throw new Error("unavailable");
      clips.set(key, result.audio);
      refreshSpend();
    }
    const bytes = Uint8Array.from(atob(clips.get(key)), c => c.charCodeAt(0));
    const buffer = await audioCtx.decodeAudioData(bytes.buffer);
    if (token !== generation) return;
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(audioCtx.destination);
    source.onended = () => {
      if (token !== generation) return;
      lessonSource = null;
      narrate(index + 1);
    };
    source.start();
    lessonSource = source;
    let frame = 0;
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) {
      mouthTimer = setInterval(() => { $(who).src = mouths[who][[0,1,2,1][frame++ % 4]].src; }, 145);
    }
  } catch {
    if (token !== generation) return;
    pauseLesson();
    $("boardKicker").textContent = NAMES[who] + " · आवाज़ उपलब्ध नहीं";
  }
}

function showLesson(l) {
  stopLesson();
  lessonId = l.id;
  const v = $("vid");
  v.pause(); v.hidden = true;
  if (l.videoUrl && !(hi && l.hindi)) { v.preload = "metadata"; v.src = l.videoUrl; } else v.removeAttribute("src");
  $("poster").hidden = false; $("confetti").replaceChildren();
  pose("wave");
  $("boardKicker").textContent = hi ? `पाठ ${course.lessons.indexOf(l) + 1} · आशा और रोहन` : `Lesson ${course.lessons.indexOf(l) + 1} with Asha and Rohan`;
  $("boardTitle").textContent = splitTitle(l.title)[0];
  $("boardActions").replaceChildren(hi && l.hindi ? action("पाठ शुरू करें", play, "btn go", true) : l.videoUrl ? action("Play lesson", play, "btn go", true) : el("p", { textContent: "Video coming soon. You can still ask about it in the chat." }));
  drawLessons();
}

function play() {
  if (hi && current()?.hindi) return narrate(0);
  if (!current()?.videoUrl) return;
  stopSpeaking();
  $("poster").hidden = true; $("vid").hidden = false;
  $("vid").play().catch(() => {});
}

function askHost() { $("msg").scrollIntoView({ block: "center" }); $("msg").focus(); }

$("vid").onended = () => {
  watched.add(lessonId); save("skilltutor.watched", [...watched]);
  if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  $("vid").hidden = true; $("poster").hidden = false;
  pose("happy");
  const next = nextLesson();
  $("boardKicker").textContent = hi ? "पाठ पूरा हुआ" : "Lesson complete";
  $("boardTitle").textContent = hi ? (next ? "अगला पाठ · " + next.title : "सभी पाठ पूरे हुए!") : next ? `Up next: ${splitTitle(next.title)[0]}` : `You've finished ${course.title}!`;
  $("boardActions").replaceChildren(
    ...(next ? [action(hi ? "अगला पाठ" : "Next lesson", () => { showLesson(next); play(); }, "btn go", true)] : []),
    action(hi ? NAMES[host] + " से पूछें" : `Ask ${NAMES[host]}`, askHost), action(hi ? "फिर देखें" : "Watch again", play));
  const colours = ["#ffd24a", "#f28c38", "#2a9d8f", "#5b6cf0", "#e0846f"];
  $("confetti").replaceChildren(...Array.from({ length: 36 }, (_, i) => {
    const p = el("i");
    p.style.cssText = `left:${Math.random() * 100}%;background:${colours[i % 5]};animation-delay:${Math.random() * 0.8}s`;
    return p;
  }));
  drawLessons();
};
$("vid").onerror = () => {
  if (!$("vid").getAttribute("src") || $("vid").hidden) return;
  $("vid").hidden = true; $("poster").hidden = false;
  $("boardKicker").textContent = "This video didn't load";
  $("boardActions").replaceChildren(action("Try again", () => { $("vid").load(); play(); }, "btn go"));
};

// ---- chat ----
/** The opening line for the skill; it goes away once a real conversation has started. */
function greet() {
  if (document.querySelector("#chat .msg:not(.hello)")) return;
  $("chat").replaceChildren();
  addMsg("tutor", SKILLS[skill].host);
  $("chat").firstChild.classList.add("hello");
}
function addMsg(role, text, speaker = host) {
  if (role === "tutor") text = text.replace(/\*\*|__|^#{1,6} /gm, ""); // the chat shows plain text, not markdown
  const d = el("div", { className: `msg ${role}` + (role === "tutor" ? ` by-${speaker}` : "") }, [
    ...(role === "tutor" ? [el("img", { src: `/img/${speaker}-face.webp`, alt: NAMES[speaker] })] : []), el("div", { textContent: text })]);
  $("chat").appendChild(d);
  $("chat").scrollTop = $("chat").scrollHeight;
  return d;
}

// ---- spoken answers ----
// One AudioContext, opened by the click on Send: browsers block sound that no tap or click asked for.
let audioCtx = null, speech = null, turn = 0;
function unlockAudio() {
  audioCtx ??= new (window.AudioContext ?? window.webkitAudioContext)();
  if (audioCtx.state !== "running") audioCtx.resume().catch(() => {});
}
const mouths = { asha: [], rohan: [] }; // keeps the mouth pictures loaded, so swapping them doesn't flicker
for (const who in mouths) for (let i = 0; i < 3; i++) mouths[who].push(el("img", { src: `/img/${who}-talk${i}.webp` }));
function setMouth(i) {
  const src = `/img/${host}-talk${i}.webp`;
  if ($("hostImg").getAttribute("src") !== src) $("hostImg").src = src;
}

function stopSpeaking() {
  turn++; // also cancels a voice that is still being fetched
  if (!speech) return;
  const { source, frame, msg } = speech;
  speech = null;
  source.onended = null;
  source.stop();
  cancelAnimationFrame(frame);
  setMouth(0);
  msg.classList.remove("speaking");
  msg.querySelector(".listen").textContent = hi ? "फिर सुनें" : "Listen again";
}

/** Plays base64 MP3 as this message's voice and moves the character's lips with its loudness. */
async function playSpeech(msg, base64) {
  stopSpeaking();
  const mine = turn;
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const buffer = await audioCtx.decodeAudioData(bytes.buffer);
  if (mine !== turn) return;
  $("vid").pause();
  const source = audioCtx.createBufferSource(), meter = audioCtx.createAnalyser(), wave = new Float32Array(1024);
  meter.fftSize = 1024;
  source.buffer = buffer;
  source.connect(meter); meter.connect(audioCtx.destination);
  source.onended = stopSpeaking;
  source.start();
  speech = { source, msg, frame: 0 };
  msg.classList.add("speaking");
  msg.querySelector(".listen").textContent = hi ? "रोकें" : "Stop";
  const still = matchMedia("(prefers-reduced-motion:reduce)").matches;
  let last = 0;
  const move = (now) => {
    if (!speech) return;
    if (!still && now - last > 80) {
      last = now;
      meter.getFloatTimeDomainData(wave);
      const loud = Math.sqrt(wave.reduce((sum, v) => sum + v * v, 0) / wave.length);
      setMouth(loud > 0.15 ? 2 : loud > 0.04 ? 1 : 0);
    }
    speech.frame = requestAnimationFrame(move);
  };
  speech.frame = requestAnimationFrame(move);
}

/** Adds a Listen button to the newest answer. The voice is fetched (and paid for) once, then kept for replays. */
function addVoice(msg, audio = null) {
  document.querySelectorAll(".listen").forEach((b) => { if (!b.saved()) b.remove(); }); // the server only voices the latest answer
  const who = host;
  const b = el("button", { type: "button", className: "listen", textContent: hi ? "सुनें" : "Listen" });
  b.saved = () => audio;
  const say = async () => {
    pauseLesson();
    unlockAudio();
    if (host !== who) setHost(who);
    if (!audio) {
      stopSpeaking();
      const mine = turn;
      b.disabled = true; setStatus(hi ? "आवाज़ तैयार हो रही है…" : `${NAMES[who]} is about to speak`);
      const d = await post("/api/tutor/speak", { sessionId, revision, host: who });
      b.disabled = false; refreshSpend();
      if (d.audio) audio = d.audio;
      if (mine !== turn) return;
      setStatus(d.error || "");
      if (!audio) return;
    }
    await playSpeech(msg, audio).catch(() => setStatus(ERRORS.speech_unavailable.replace("{name}", NAMES[who])));
  };
  b.onclick = () => (speech?.msg === msg ? stopSpeaking() : say());
  msg.append(b);
  return say;
}

function setHost(who) {
  if (who !== host) stopSpeaking();
  host = who; save("skilltutor.host", who);
  document.querySelectorAll(".face").forEach((b) => b.setAttribute("aria-pressed", b.dataset.host === who));
  $("hostTitle").textContent = hi ? NAMES[who] + " से पूछें" : `Ask ${NAMES[who]}`;
  setMouth(0);
  if (skill) greet();
}
document.querySelectorAll(".face").forEach((b) => { b.onclick = () => setHost(b.dataset.host); });
$("aloud").checked = load("skilltutor.aloud", true) !== false;
$("aloud").onchange = () => { save("skilltutor.aloud", $("aloud").checked); if (!$("aloud").checked) stopSpeaking(); };
$("vid").onplay = () => stopSpeaking();
setHost(host);

/** Shows the character typing and locks the buttons while a request runs. Returns a function that ends it. */
function busy(text) {
  const controls = [$("openHistory"), $("historyHint"), $("language"), $("send"), $("submit"), $("mic"), ...document.querySelectorAll(".face, .skill")];
  stopSpeaking();
  const t = el("div", { className: `msg typing by-${host}` }, [el("img", { src: `/img/${host}-face.webp`, alt: "" }), el("div", {}, [el("i"), el("i"), el("i")])]);
  $("chat").appendChild(t); $("chat").scrollTop = $("chat").scrollHeight;
  for (const b of controls) b.disabled = true;
  setStatus(text);
  return () => { t.remove(); for (const b of controls) b.disabled = false; setStatus(""); refreshSpend(); };
}

function clearImage() { pendingImage = null; $("file").value = ""; $("attach").hidden = true; $("thumb").removeAttribute("src"); }
$("unattach").onclick = clearImage;
$("file").onchange = (e) => {
  const f = e.target.files[0]; if (!f) return;
  if (f.size > MAX_IMAGE_BYTES) { clearImage(); setStatus(MAX_IMAGE_NOTE); return; }
  const reader = new FileReader();
  const selectedSession = sessionId;
  const stillSelected = () => selectedSession === sessionId && $("file").files[0] === f;
  reader.onload = () => { if (!stillSelected()) return; pendingImage = reader.result; $("thumb").src = pendingImage; $("attach").hidden = false; setStatus(""); };
  reader.onerror = () => { if (!stillSelected()) return; clearImage(); setStatus("That photo couldn't be read. Try another one."); };
  reader.readAsDataURL(f);
};

$("send").onclick = async () => {
  const message = $("msg").value.trim();
  if (selectingCourse || $("send").disabled) return;
  if (!skill) { setStatus("Pick a skill first."); return; }
  if (!message) { setStatus(pendingImage ? "Add a question about your photo, then send." : "Type a question first."); $("msg").focus(); return; }
  if ($("aloud").checked) unlockAudio(); // must happen during the click itself
  addMsg("user", message);
  $("msg").value = "";
  const done = busy(hi ? "जवाब तैयार हो रहा है…" : `${NAMES[host]} is thinking`);
  const d = await post("/api/tutor", { skill, message, image: pendingImage, lessonId, sessionId, host, saveHistory:saving.checked, revision });
  done();
  if (d.error) { setStatus(d.error); if (!$("msg").value) $("msg").value = message; return; } // keep their words for a retry
  clearImage();
  const say = addVoice(addMsg("tutor", d.reply), d.audio);
  if ($("aloud").checked && d.audio !== null) say();
  else if (d.quota) setStatus(quotaMessage(d.quota));
  else if (d.audio === null) setStatus(hi ? "आवाज़ उपलब्ध नहीं है। जवाब ऊपर पढ़ें।" : "Audio unavailable. You can read the answer above.");
  recordResult(d);
};
$("msg").onkeydown = (e) => {
  if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); $("send").click(); }
};

$("submit").onclick = async () => {
  if (selectingCourse || $("submit").disabled) return;
  if (!skill || !lessonId) { setStatus("Pick a skill and a lesson first."); return; }
  const text = $("msg").value.trim();
  if (!text && !pendingImage) { setStatus(ERRORS.empty_submission); $("msg").focus(); return; }
  const title = current().title;
  const done = busy(`${NAMES[host]} is looking at your work`);
  const d = await post("/api/submissions", { skill, lessonId, text, image: pendingImage, sessionId: submissionSessionId });
  done();
  if (d.error) { setStatus(d.error); return; }
  $("msg").value = ""; clearImage();
  const scores = d.score
    ? Object.entries(d.score).map(([criterion, value]) => value + "/10 · " + criterion).join("\n")
    : quotaMessage(d.quota) || ERRORS[d.scoreError] || ERRORS.score_unavailable;
  const review = d.feedback + "\n\n" + (hi ? "प्रिज़्म के अंक\n" : "Prism scores\n") + scores;
  addMsg("tutor", (hi ? "आपके लिए सुझाव\n" : "Feedback on your work:\n") + review);
  $("subsCard").hidden = false;
  $("subs").prepend(el("article", {}, [el("b", { textContent: title }), review]));
};

// Voice: record -> /api/tutor/voice -> play Bulbul reply
let recorder = null, stopTimer = null;
function stopRecording() {
  clearTimeout(stopTimer);
  if (recorder && recorder.state !== "inactive") recorder.stop();
  if (recorder) $("language").disabled = false;
  recorder = null; $("mic").textContent = hi ? "बोलें" : "Speak"; $("mic").classList.remove("rec");
}
$("mic").onclick = async () => {
  if (selectingCourse || $("mic").disabled) return;
  if (recorder) { stopRecording(); return; }
  pauseLesson();
  const asked = { skill, lessonId, sessionId, host };
  unlockAudio(); stopSpeaking(); // so the answer can be heard, and the mic doesn't record the last one
  $("vid").pause();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { setStatus("The microphone is off. Allow the microphone in your browser, then tap Speak again."); return; }
  // Microphone permission can resolve after the learner has switched courses.
  if (asked.sessionId !== sessionId || selectingCourse || panel.open || $("mic").disabled || recorder) {
    stream.getTracks().forEach((t) => t.stop());
    return;
  }
  const chunks = [];
  recorder = new MediaRecorder(stream);
  const mimeType = recorder.mimeType || "audio/webm";
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop()); // release the mic
    if (asked.sessionId !== sessionId || selectingCourse) return; // discard recordings from an old course
    const blob = new Blob(chunks, { type: mimeType });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = ""; for (let i = 0; i < buf.length; i += 8192) bin += String.fromCharCode(...buf.subarray(i, i + 8192));
    if (asked.sessionId !== sessionId || selectingCourse || $("mic").disabled) return;
    const done = busy(`${NAMES[asked.host]} is listening`);
    const d = await post("/api/tutor/voice", { ...asked, saveHistory:saving.checked, revision, audioBase64: btoa(bin), mimeType });
    done();
    if (d.error) { setStatus(d.error); return; }
    if (d.transcript) addMsg("user", d.transcript);
    const msg = addMsg("tutor", d.reply);
    if (d.audio && $("aloud").checked) addVoice(msg, d.audio)();
    else if (d.transcript) addVoice(msg, d.audio);
    if (d.quota) setStatus(quotaMessage(d.quota));
    recordResult(d);
  };
  recorder.start();
  $("language").disabled = true;
  stopTimer = setTimeout(stopRecording, MAX_RECORDING_MS); // auto-stop at the 30 s API limit
  $("mic").textContent = hi ? "रोकें और भेजें" : "Stop and send"; $("mic").classList.add("rec");
  setStatus(hi ? "रिकॉर्डिंग जारी है। ३० सेकंड तक बोलें।" : "Recording. Speak for up to 30 seconds.");
};

// Only a preference lives in localStorage. The signed browser cookie owns the chats.
let revision;
const panel = $("historyPanel");
const notice = $("historyNotice");
const saving = $("saveHistory");
saving.checked = load("skilltutor.history", false) === true;
const words = (english, hindi) => hi ? hindi : english;
function showPreference() {
  $("historyHint").textContent = saving.checked
    ? words("History on · Manage", "बातचीत सहेजी जा रही है · प्रबंधन")
    : words("History off · Enable saving", "बातचीत सहेजना चालू करें");
}
showPreference();
saving.onchange = () => {
  save("skilltutor.history", saving.checked);
  if (!saving.checked) { revision = undefined; sessionId = newSessionId(); }
  showPreference();
};
ERRORS.history_changed = words("Couldn’t resume this chat. Reopen History or start a new chat.", "इतिहास से बातचीत फिर खोलें या नई बातचीत शुरू करें।");
ERRORS.history_missing = words("This chat has expired or was deleted.", "यह बातचीत अब उपलब्ध नहीं है।");
ERRORS.history_unavailable = words("History is unavailable. Try again later.", "बातचीत अभी उपलब्ध नहीं है। बाद में कोशिश करें।");

function recordResult(result) {
  if (result.revision) revision = result.revision;
  if (result.historyError) setStatus(words("This reply wasn't saved. Reopen History to check your chat.", "यह जवाब सहेजा नहीं गया। अपनी बातचीत फिर खोलें।"));
}
function freshChat() {
  sessionId = newSessionId();
  revision = undefined;
  stopSpeaking();
  stopRecording();
  clearImage();
  $("msg").value = "";
  $("chat").replaceChildren();
  setStatus("");
  if (skill) greet();
}
function focusChat() {
  panel.close();
  $("chat").scrollIntoView({block:"center"});
  $("msg").focus({preventScroll:true});
}
async function resumeChat(id) {
  const row = await post("/api/history", {action:"open", id});
  if (row.error) throw new Error(row.error);
  if (row.language !== language) {
    sessionStorage.setItem("skilltutor.resume", JSON.stringify({chat:id}));
    save("skilltutor.language", row.language);
    if (load("skilltutor.language") !== row.language) {
      sessionStorage.removeItem("skilltutor.resume");
      throw new Error("Enable browser storage to restore the language.");
    }
    location.reload();
    return;
  }
  if (skill !== row.skill) await selectCourse(row.skill);
  if (skill !== row.skill) throw new Error("Could not load the course.");
  freshChat();
  const lesson = course.lessons.find(l => l.id === row.lessonId);
  if (lesson) showLesson(lesson);
  setHost(row.host);
  if (saving.checked) { sessionId = row.id; revision = row.revision; }
  $("chat").replaceChildren();
  for (const turn of row.turns) {
    addMsg("user", turn.user);
    addMsg("tutor", turn.reply || ERRORS.tutor_unavailable.replace("{name}", NAMES[host]), turn.host);
  }
  if (revision) addVoice($("chat").lastElementChild);
  focusChat();
  $("chat").scrollTop = $("chat").scrollHeight;
  if (!saving.checked) setStatus(words("History is off. New replies won’t continue this saved thread.", "बातचीत सहेजना बंद है। नए जवाब अलग रहेंगे।"));
}
async function historyTask(task) {
  if (panel.hasAttribute("aria-busy")) return;
  $("newChat").disabled = saving.disabled = $("closeHistory").disabled = true;
  panel.setAttribute("aria-busy","true");
  notice.textContent = words("Loading…","लोड हो रहा है…");
  try {
    await task();
    notice.textContent = $("historyList").childElementCount ? "" : words("No saved chats yet.", "अभी कोई बातचीत नहीं है।");
  } catch (err) { notice.textContent = err.message || ERRORS.history_unavailable; }
  finally { $("newChat").disabled = saving.disabled = $("closeHistory").disabled = false; panel.removeAttribute("aria-busy"); }
}
function editTitle(item, row) {
  const input = el("input",{value:row.title, maxLength:80, required:true});
  input.setAttribute("aria-label",words("Chat title","बातचीत का नाम"));
  const cancel = el("button",{type:"button",textContent:words("Cancel","रद्द करें")});
  const saveButton = el("button",{type:"submit",textContent:words("Save","सहेजें")});
  const form = el("form",{},[input,saveButton,cancel]);
  const original = Array.from(item.children);
  cancel.onclick = () => { item.replaceChildren(...original); original[0].focus(); };
  form.onsubmit = e => {
    e.preventDefault();
    const title = input.value.trim();
    if (!title) { input.focus(); return; }
    if (title === row.title) return cancel.click();
    historyTask(()=>changeHistory("rename",row,title));
  };
  item.replaceChildren(form);
  input.focus();
  input.select();
}
async function changeHistory(action, row, title) {
  if (action === "rename") {
    if (!title || title === row.title) return;
    if (title.length > 80) throw new Error(words("Use 80 characters or fewer.","८० अक्षर तक लिखें।"));
  } else if (!confirm(action === "clear" ? words("Delete all saved chats?","सभी बातचीत मिटाएँ?") : words("Delete this chat?","यह बातचीत मिटाएँ?"))) return;
  const result = await post("/api/history",{action,id:row?.id,title});
  if (result.error) throw new Error(result.error);
  if (action === "clear" || row?.id === sessionId) {
    if (action === "rename") revision = result.revision;
    else if (revision) freshChat();
  }
  await loadHistory();
}
async function loadHistory() {
  const list = $("historyList");
  list.replaceChildren();
  $("clearHistory").hidden = true;
  const response = await fetch("/api/history",{cache:"no-store",signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw new Error(ERRORS.history_unavailable);
  const rows = await response.json();
  const today = new Date();
  today.setHours(0,0,0,0);
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate()-1);
  let group;
  for (const row of rows) {
    const label = row.updated >= today ? words("Today","आज") : row.updated >= yesterday ? words("Yesterday","कल") : words("Earlier","पहले");
    if (group !== label) list.append(el("h3",{textContent:label}));
    group = label;
    const meta = [SKILLS[row.skill].title || courses.find(c => c.id === row.skill)?.title || row.skill, row.language.toUpperCase(), new Date(row.updated).toLocaleString(hi?"hi-IN":"en-IN",{day:"numeric",month:"short",hour:"numeric",minute:"2-digit"})].join(" · ");
    const open = el("button",{className:"openChat",textContent:row.title,onclick:()=>historyTask(()=>resumeChat(row.id))});
    open.append(el("small",{textContent:meta}));
    if (row.id === sessionId) open.setAttribute("aria-current","true");
    const action = (name,text) => el("button",{textContent:text,className:name==="delete"?"danger":"",onclick:()=>historyTask(()=>changeHistory(name,row))});
    const item = el("div",{className:"historyItem"});
    const rename = el("button",{textContent:words("Rename","नाम बदलें"),onclick:()=>editTitle(item,row)});
    item.append(open,rename,action("delete",words("Delete","मिटाएँ")));
    list.append(item);
  }
  $("clearHistory").hidden = !rows.length;
}
$("openHistory").onclick = $("historyHint").onclick = () => {
  if (selectingCourse || recorder || !skill) { setStatus(words("Finish recording or loading first.","पहले रिकॉर्डिंग या लोडिंग पूरी करें।")); return; }
  panel.showModal();
  historyTask(loadHistory);
};
panel.oncancel = e => { if (panel.hasAttribute("aria-busy")) e.preventDefault(); };
$("closeHistory").onclick = () => panel.close();
$("newChat").onclick = () => { freshChat(); focusChat(); };
$("clearHistory").onclick = () => historyTask(()=>changeHistory("clear"));

async function start() {
  try { courses = (await (await fetch("/api/courses")).json()).filter((c) => SKILLS[c.id]); }
  catch { setStatus("Lessons couldn't be loaded. Refresh the page to try again."); return; }
  drawSkills();
  const last = load("skilltutor.skill", null);
  await selectCourse(courses.some((c) => c.id === last) ? last : courses[0].id);
  try {
    const resume = JSON.parse(sessionStorage.getItem("skilltutor.resume"));
    sessionStorage.removeItem("skilltutor.resume");
    if (resume?.chat) return resumeChat(resume.chat).catch(err => setStatus(err.message));
    if (resume && resume.skill === skill && course) {
      const lesson = course.lessons.find(l => l.id === resume.lessonId);
      if (lesson) showLesson(lesson);
      $("msg").value = resume.draft || "";
    }
  } catch {}
}
// ---- install as an app (manifest.webmanifest) ----
let installPrompt = null;
const isIos = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isInstalled = matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); installPrompt = e; $("install").hidden = false; });
addEventListener("appinstalled", () => { installPrompt = null; $("install").hidden = true; });
if (isIos && !isInstalled) $("install").hidden = false; // no install prompt there: show the steps instead
$("install").onclick = async () => {
  if (!installPrompt) return $("iosInstall").showModal();
  const prompt = installPrompt;
  installPrompt = null; // a prompt works once; the browser sends a new one if it is dismissed
  $("install").hidden = true;
  try { await prompt.prompt(); } catch { $("install").hidden = false; }
};

start(); refreshSpend();
setInterval(() => { if (!document.hidden) refreshSpend(); }, 300000);

