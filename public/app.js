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
  daily_limit_reached: "{name} has reached today's AI limit. The lesson videos still work, and chat is back tomorrow.",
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
let host = load("skilltutor.host", "asha") === "rohan" ? "rohan" : "asha"; // who answers in the chat
const stored = load("skilltutor.watched", []);
const watched = new Set(Array.isArray(stored) ? stored : []);

const setStatus = (text) => { $("status").textContent = text; };

/** Calls the API and always resolves: either the reply, or { error } with a message to show. */
async function post(url, body) {
  try {
    const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (r.ok) return d;
    if (r.status === 429) return { error: "That was a lot of messages at once. Wait a minute, then try again." };
    return { code: d.error, error: ERRORS[d.error]?.replace("{name}", NAMES[host]) ?? "Something went wrong. Please try again." };
  } catch {
    return { error: "SkillTutor can't be reached. Check that the server is running, then try again." };
  }
}

async function refreshSpend() {
  try { const s = await (await fetch("/api/spend")).json(); $("spend").textContent = `AI used today: ₹${s.spentInr}`; } catch {}
}

// ---- skills ----
function drawSkills() {
  $("skills").replaceChildren(...courses.map((c) => {
    const ui = SKILLS[c.id];
    const b = el("button", { type: "button", className: "skill" }, [
      el("img", { className: "set", src: `/img/scene-${c.id}.webp`, alt: "" }),
      el("img", { className: "cast", src: ui.cast, alt: "" }),
      el("span", {}, [el("b", { textContent: c.title }), el("small", { textContent: ui.line })]),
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
    sessionId = newSessionId();
    stopSpeaking();
    stopRecording();
    $("chat").replaceChildren();
    $("msg").value = "";
    clearImage();
    setStatus("");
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
  $("mic").hidden = id !== "cooking"; // only the cooking tutor has a voice session
  $("chips").replaceChildren(...SKILLS[id].chips.map((text) => {
    const b = el("button", { type: "button", textContent: text.trim() });
    b.onclick = () => { $("msg").value = text; $("msg").focus(); }; // fills the box; nothing is sent until Send
    return b;
  }));
  // open on the first lesson not watched yet
  showLesson(c.lessons.find((l) => l.videoUrl && !watched.has(l.id)) ?? c.lessons[0]);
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
    const note = [l.videoUrl ? "" : "Video coming soon", detail].filter(Boolean).join(" · ");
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
  $("progressText").textContent = `${done} of ${course.lessons.length} watched`;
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
function showLesson(l) {
  lessonId = l.id;
  const v = $("vid");
  v.pause(); v.hidden = true;
  if (l.videoUrl) { v.preload = "metadata"; v.src = l.videoUrl; } else v.removeAttribute("src");
  $("poster").hidden = false; $("confetti").replaceChildren();
  pose("wave");
  $("boardKicker").textContent = `Lesson ${course.lessons.indexOf(l) + 1} with Asha and Rohan`;
  $("boardTitle").textContent = splitTitle(l.title)[0];
  $("boardActions").replaceChildren(l.videoUrl ? action("Play lesson", play, "btn go", true) : el("p", { textContent: "Video coming soon. You can still ask about it in the chat." }));
  drawLessons();
}

function play() {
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
  $("boardKicker").textContent = "Lesson complete";
  $("boardTitle").textContent = next ? `Up next: ${splitTitle(next.title)[0]}` : `You've finished ${course.title}!`;
  $("boardActions").replaceChildren(
    ...(next ? [action("Next lesson", () => { showLesson(next); play(); }, "btn go", true)] : []),
    action(`Ask ${NAMES[host]}`, askHost), action("Watch again", play));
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
function addMsg(role, text) {
  if (role === "tutor") text = text.replace(/\*\*|__|^#{1,6} /gm, ""); // the chat shows plain text, not markdown
  const d = el("div", { className: `msg ${role}` + (role === "tutor" ? ` by-${host}` : "") }, [
    ...(role === "tutor" ? [el("img", { src: `/img/${host}-face.webp`, alt: NAMES[host] })] : []), el("div", { textContent: text })]);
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
  msg.querySelector(".listen").textContent = "Listen again";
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
  msg.querySelector(".listen").textContent = "Stop";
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
  const b = el("button", { type: "button", className: "listen", textContent: "Listen" });
  b.saved = () => audio;
  const say = async () => {
    unlockAudio();
    if (host !== who) setHost(who);
    if (!audio) {
      stopSpeaking();
      const mine = turn;
      b.disabled = true; setStatus(`${NAMES[who]} is about to speak`);
      const d = await post("/api/tutor/speak", { sessionId, host: who });
      b.disabled = false; refreshSpend();
      if (d.audio) audio = d.audio;
      if (mine !== turn) return;
      setStatus(d.error ? (d.code === "daily_limit_reached" ? "Today's AI limit is reached, so this answer can't be spoken." : d.error) : "");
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
  $("hostTitle").textContent = `Ask ${NAMES[who]}`;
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
  const controls = [$("send"), $("submit"), $("mic"), ...document.querySelectorAll(".face, .skill")];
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
  const done = busy(`${NAMES[host]} is thinking`);
  const d = await post("/api/tutor", { skill, message, image: pendingImage, lessonId, sessionId, host });
  done();
  if (d.error) { setStatus(d.error); if (!$("msg").value) $("msg").value = message; return; } // keep their words for a retry
  clearImage();
  const say = addVoice(addMsg("tutor", d.reply));
  if ($("aloud").checked) say();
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
  addMsg("tutor", "Feedback on your work:\n" + d.feedback);
  $("subsCard").hidden = false;
  $("subs").prepend(el("article", {}, [el("b", { textContent: title }), d.feedback]));
};

// Voice: record -> /api/tutor/voice -> play Bulbul reply
let recorder = null, stopTimer = null;
function stopRecording() {
  clearTimeout(stopTimer);
  if (recorder && recorder.state !== "inactive") recorder.stop();
  recorder = null; $("mic").textContent = "Speak"; $("mic").classList.remove("rec");
}
$("mic").onclick = async () => {
  if (selectingCourse || $("mic").disabled) return;
  if (recorder) { stopRecording(); return; }
  if (skill !== "cooking") return;
  const asked = { skill, lessonId, sessionId, host };
  unlockAudio(); stopSpeaking(); // so the answer can be heard, and the mic doesn't record the last one
  $("vid").pause();
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: true }); }
  catch { setStatus("The microphone is off. Allow the microphone in your browser, then tap Speak again."); return; }
  // Microphone permission can resolve after the learner has switched courses.
  if (asked.sessionId !== sessionId || selectingCourse || $("mic").disabled || recorder) {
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
    const d = await post("/api/tutor/voice", { ...asked, audioBase64: btoa(bin), mimeType });
    done();
    if (d.error) { setStatus(d.error); return; }
    if (d.transcript) addMsg("user", d.transcript);
    const msg = addMsg("tutor", d.reply);
    if (d.audio) addVoice(msg, d.audio)();
  };
  recorder.start();
  stopTimer = setTimeout(stopRecording, MAX_RECORDING_MS); // auto-stop at the 30 s API limit
  $("mic").textContent = "Stop and send"; $("mic").classList.add("rec");
  setStatus("Recording. Speak for up to 30 seconds.");
};

async function start() {
  try { courses = (await (await fetch("/api/courses")).json()).filter((c) => SKILLS[c.id]); }
  catch { setStatus("Lessons couldn't be loaded. Refresh the page to try again."); return; }
  drawSkills();
  const last = load("skilltutor.skill", null);
  await selectCourse(courses.some((c) => c.id === last) ? last : courses[0].id);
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

start(); refreshSpend(); setInterval(refreshSpend, 15000);
