// Random per-tab id: owns this tab's chat history and submissions on the server.
function newSessionId() {
  if (crypto.randomUUID) return crypto.randomUUID(); // secure contexts (https, localhost)
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
}
let skill = null, lessonId = null, pendingImage = null, sessionId = newSessionId();
const $ = (id) => document.getElementById(id);
const MAX_RECORDING_MS = 30000; // Saaras REST accepts at most 30 s per clip

// Build elements with textContent only: server and LLM text is never parsed as HTML.
function el(tag, props = {}, children = []) {
  const e = document.createElement(tag);
  Object.assign(e, props);
  for (const c of children) e.append(c);
  return e;
}

async function refreshSpend() {
  try { const s = await (await fetch("/api/spend")).json(); $("spend").textContent = `today's AI spend: ₹${s.spentInr}`; } catch {}
}

async function loadCourses() {
  const courses = await (await fetch("/api/courses")).json();
  $("skills").innerHTML = "";
  for (const c of courses) {
    const d = el("div", { className: "card skill" + (skill === c.id ? " active" : "") }, [
      el("span", { className: "icon", textContent: c.icon }),
      el("b", { textContent: c.title }),
      el("br"),
      el("span", { className: "label", textContent: `${c.lessons} lessons · submit: ${c.submissionType}` }),
    ]);
    d.onclick = () => selectCourse(c.id);
    $("skills").appendChild(d);
  }
}

async function selectCourse(id) {
  if (id !== skill) lessonId = null; // a lesson from another course is not valid here
  skill = id;
  loadCourses();
  const c = await (await fetch(`/api/courses/${encodeURIComponent(id)}`)).json();
  $("courseCard").hidden = false;
  $("lessons").replaceChildren(...c.lessons.map((l, i) => {
    const btn = el("button", { className: "ghost", textContent: l.videoUrl ? "▶ Watch" : "Select · no video yet" });
    btn.onclick = () => selectLesson(l);
    const row = el("div", { className: "lesson" + (l.id === lessonId ? " active" : "") }, [el("span", { textContent: `${i + 1}. ${l.title}` }), el("span", {}, [btn])]);
    row.dataset.id = l.id;
    return row;
  }));
}

// Selecting a lesson sets the context for chat and submissions, and plays its video if one exists
// (media/lessons/<lessonId>.mp4, written by `npm run video:assemble -- <lessonId>`).
function selectLesson(l) {
  lessonId = l.id;
  document.querySelectorAll(".lesson").forEach((r) => r.classList.toggle("active", r.dataset.id === l.id));
  if (l.videoUrl) {
    $("player").hidden = false;
    $("vid").src = l.videoUrl;
    $("vid").play().catch(() => {});
  } else {
    $("vid").pause(); $("vid").removeAttribute("src");
    $("player").hidden = true;
    $("status").textContent = `lesson selected: ${l.title} (no video yet)`;
  }
}

function addMsg(role, text) {
  const d = document.createElement("div");
  d.className = `msg ${role}`;
  d.textContent = text;
  $("chat").appendChild(d);
  $("chat").scrollTop = $("chat").scrollHeight;
}

$("file").onchange = async (e) => {
  const f = e.target.files[0]; if (!f) return;
  const buf = await f.arrayBuffer();
  const bytes = new Uint8Array(buf);
  let bin = ""; for (let i = 0; i < bytes.length; i += 8192) bin += String.fromCharCode(...bytes.subarray(i, i + 8192));
  pendingImage = "data:" + f.type + ";base64," + btoa(bin);
  $("attach").textContent = "image attached ✔";
};

$("send").onclick = async () => {
  const message = $("msg").value.trim();
  if (!message || !skill) return;
  addMsg("user", message);
  $("msg").value = ""; $("status").textContent = "thinking...";
  const r = await fetch("/api/tutor", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ skill, message, image: pendingImage, lessonId, sessionId }) });
  const d = await r.json();
  pendingImage = null; $("attach").textContent = "";
  $("status").textContent = d.model ?? "";
  addMsg("tutor", d.reply ?? JSON.stringify(d));
  refreshSpend();
};

$("submit").onclick = async () => {
  if (!skill) { $("status").textContent = "pick a skill first"; return; }
  if (!lessonId) { $("status").textContent = "pick a lesson (▶) first"; return; }
  const message = $("msg").value.trim();
  $("status").textContent = "getting feedback...";
  const r = await fetch("/api/submissions", { method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ skill, lessonId, text: message, image: pendingImage, sessionId }) });
  const d = await r.json();
  addMsg("tutor", "Feedback on your submission:\n" + (d.feedback ?? JSON.stringify(d)));
  $("subsCard").hidden = false;
  const subs = await (await fetch(`/api/submissions?sessionId=${encodeURIComponent(sessionId)}`)).json();
  $("subs").replaceChildren(...subs.slice(0, 5).map((s) =>
    el("div", { className: "msg tutor" }, [el("b", { textContent: `${s.skill}/${s.lessonId}` }), el("br"), s.feedback.slice(0, 300)])));
  $("status").textContent = ""; refreshSpend();
};

// Voice: record -> /api/tutor/voice -> play Bulbul reply
let recorder = null, chunks = [], stopTimer = null;
function stopRecording() {
  clearTimeout(stopTimer);
  if (recorder && recorder.state !== "inactive") recorder.stop();
  recorder = null; $("mic").textContent = "🎙 Voice";
}
$("mic").onclick = async () => {
  if (recorder) { stopRecording(); return; }
  if (!skill) return;
  chunks = [];
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  recorder = new MediaRecorder(stream);
  const mimeType = recorder.mimeType || "audio/webm";
  recorder.ondataavailable = (e) => chunks.push(e.data);
  recorder.onstop = async () => {
    stream.getTracks().forEach((t) => t.stop()); // release the mic
    const blob = new Blob(chunks, { type: mimeType });
    const buf = new Uint8Array(await blob.arrayBuffer());
    let bin = ""; for (let i = 0; i < buf.length; i += 8192) bin += String.fromCharCode(...buf.subarray(i, i + 8192));
    $("status").textContent = "listening...";
    const r = await fetch("/api/tutor/voice", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ skill, audioBase64: btoa(bin), mimeType, lessonId, sessionId }) });
    const d = await r.json();
    if (d.transcript) addMsg("user", "🎙 " + d.transcript);
    addMsg("tutor", d.reply ?? JSON.stringify(d));
    if (d.audio) new Audio("data:audio/mp3;base64," + d.audio).play();
    $("status").textContent = ""; refreshSpend();
  };
  recorder.start();
  stopTimer = setTimeout(stopRecording, MAX_RECORDING_MS); // auto-stop at the 30 s API limit
  $("mic").textContent = "⏹ Stop";
};

loadCourses(); refreshSpend(); setInterval(refreshSpend, 15000);
