// ReturnZero side panel: the KLX Learning Hub assistant inside Chrome.
// Same API as the web app: /api/ai/chat, /api/ai/actions/execute, /api/ai/analyze-file.
import { api, getSettings, originPattern, saveSettings, SCREENS, DEFAULT_HUB } from "./shared.js";

const $ = (id) => document.getElementById(id);
const MAX_MESSAGES = 40;
const FILE_OK = /\.(csv|txt|xlsx|xlsm)$/i;
const KIND = { assign: "Assignment", decide: "Approval", remind: "Reminder", plan: "Remediation plan", enrol: "Enrolment" };

let state = { messages: [] }; // {role, text, res?, attachment?, actionState?}
let attachment = null;
let busy = false;

/* ------------------------------------------------------------------ startup */
init();

async function init() {
  const { hub, session } = await getSettings();
  $("hub").value = hub;
  if (session) showChat(session);
  else showLogin();
  chrome.storage.onChanged.addListener((ch, area) => {
    if (area !== "local") return;
    if ("session" in ch && !ch.session.newValue) showLogin();
    if ("pendingQuestion" in ch && ch.pendingQuestion.newValue) takePending();
  });
}

function showLogin(error) {
  $("chat").hidden = true;
  $("login").hidden = false;
  $("login-error").hidden = !error;
  $("login-error").textContent = error || "";
}

async function showChat(session) {
  $("login").hidden = true;
  $("chat").hidden = false;
  $("status").textContent = `${session.user.name} · ${session.user.role}`;
  const saved = await chrome.storage.local.get(convKey(session));
  state = saved[convKey(session)] || { messages: [] };
  renderScreens();
  render();
  takePending();
  $("input").focus();
}

const convKey = (s) => `conv.${s.user.email}.${s.user.role}`;

async function persist() {
  const { session } = await getSettings();
  if (!session) return;
  state.messages = state.messages.slice(-MAX_MESSAGES);
  await chrome.storage.local.set({ [convKey(session)]: state });
}

async function takePending() {
  const { pendingQuestion } = await chrome.storage.local.get("pendingQuestion");
  if (!pendingQuestion || $("chat").hidden) return;
  await chrome.storage.local.remove("pendingQuestion");
  $("input").value = pendingQuestion;
  autosize();
  $("input").focus();
}

/* ------------------------------------------------------------------ sign in */
$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  let hub;
  try { hub = new URL($("hub").value.trim() || DEFAULT_HUB).origin; } catch { return showLogin("Enter a valid hub address, for example http://localhost:3000"); }
  // Site access is asked for the hub only, at sign-in (a user gesture).
  const granted = await chrome.permissions.request({ origins: [originPattern(hub)] }).catch(() => false);
  if (!granted) return showLogin(`ReturnZero needs access to ${hub} to talk to the hub.`);
  await saveSettings({ hub, session: null });
  try {
    const email = $("email").value.trim();
    const password = $("password").value;
    const role = $("role").value || (password ? undefined : "Training");
    // client "api" returns a bearer token (stored only in this extension), instead of the web app's cookie.
    let res = await api("/api/auth/login", { body: { client: "api", ...(email ? { email } : {}), ...(password ? { password } : {}), ...(role ? { role } : {}) } });
    if (res.status === "choose_role") {
      const pick = res.roles.find((r) => r.role === "Training") || res.roles[0];
      res = await api("/api/auth/login", { body: { client: "api", email, password, role: pick.role } });
    }
    $("password").value = "";
    if (!res.token) throw new Error("The hub did not return a session token. Update the hub and try again.");
    const session = { token: res.token, user: res.user };
    await saveSettings({ session });
    showChat(session);
  } catch (err) {
    showLogin(err.message);
  }
});

$("logout").addEventListener("click", async () => {
  await api("/api/auth/logout", { method: "POST" }).catch(() => null); // end it on the server too
  await saveSettings({ session: null });
  showLogin();
});
$("new-chat").addEventListener("click", async () => { state = { messages: [] }; await persist(); render(); $("input").focus(); });
$("open-hub").addEventListener("click", () => openHub("/dashboard"));

async function openHub(path) {
  const { hub } = await getSettings();
  chrome.tabs.create({ url: `${hub}${path}` });
}

/* ------------------------------------------------------------------ screens */
$("mascot-btn").addEventListener("click", () => {
  const nav = $("screens");
  nav.hidden = !nav.hidden;
  $("mascot-btn").setAttribute("aria-expanded", String(!nav.hidden));
  if (!nav.hidden) $("screen-filter").focus();
});
$("screen-filter").addEventListener("input", renderScreens);
$("screen-filter").addEventListener("keydown", (e) => {
  if (e.key === "Enter") { e.preventDefault(); $("screen-list").querySelector("button")?.click(); }
  if (e.key === "Escape") $("mascot-btn").click();
});

async function renderScreens() {
  const { session } = await getSettings();
  if (!session) return;
  const q = $("screen-filter").value.trim().toLowerCase();
  const list = SCREENS.filter((s) => s.roles.includes(session.user.role) && (!q || s.label.toLowerCase().includes(q)));
  $("screen-list").replaceChildren(...list.map((s) => {
    const li = document.createElement("li");
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = s.label;
    b.addEventListener("click", () => openHub(s.href));
    li.append(b);
    return li;
  }));
}

/** "open compliance", "go to approvals" → open that screen of the hub. */
async function matchScreen(text) {
  const m = /^(?:please\s+)?(?:open|go\s*to|show(?:\s+me)?|take\s+me\s+to|ouvre|ouvrir|aller\s+(?:a|à))\s+(?:the\s+|my\s+|la\s+|le\s+|les\s+)?(.+?)(?:\s+(?:page|screen|center))?[?.!]*$/i.exec(text.trim());
  if (!m) return null;
  const { session } = await getSettings();
  const q = m[1].toLowerCase();
  return SCREENS.find((s) => s.roles.includes(session.user.role) && (s.label.toLowerCase().includes(q) || q.includes(s.label.toLowerCase()))) || null;
}

/* ------------------------------------------------------------------ composer */
const input = $("input");
function autosize() { input.style.height = "0px"; input.style.height = `${Math.min(input.scrollHeight, 140)}px`; }
input.addEventListener("input", () => { autosize(); updateSend(); });
input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("composer").requestSubmit(); } });
$("attach").addEventListener("click", () => $("file").click());
$("file").addEventListener("change", (e) => { setAttachment(e.target.files[0]); e.target.value = ""; });

const composer = $("composer");
composer.addEventListener("dragover", (e) => { if ([...e.dataTransfer.types].includes("Files")) { e.preventDefault(); composer.classList.add("over"); } });
composer.addEventListener("dragleave", () => composer.classList.remove("over"));
composer.addEventListener("drop", (e) => { e.preventDefault(); composer.classList.remove("over"); setAttachment(e.dataTransfer.files[0]); });
document.addEventListener("dragover", (e) => e.preventDefault());
document.addEventListener("drop", (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) setAttachment(e.dataTransfer.files[0]); });

function setAttachment(f) {
  if (f && !FILE_OK.test(f.name)) { flash("Attach a .csv or .xlsx file."); return; }
  if (f && f.size > 8 * 1024 * 1024) { flash("The file is larger than 8 MB."); return; }
  attachment = f || null;
  const chip = $("attachment");
  chip.hidden = !attachment;
  chip.replaceChildren();
  if (attachment) {
    chip.append(`📄 ${attachment.name} · ${fmtSize(attachment.size)}`);
    const x = document.createElement("button");
    x.type = "button"; x.textContent = "×"; x.setAttribute("aria-label", `Remove ${attachment.name}`);
    x.addEventListener("click", () => setAttachment(null));
    chip.append(x);
    input.placeholder = "Ask about this file, or just send for a summary";
  } else input.placeholder = "Ask, assign, approve… or drop a CSV";
  updateSend();
  input.focus();
}

function updateSend() { $("send").disabled = busy || (!input.value.trim() && !attachment); }

composer.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (busy) return;
  const text = input.value.trim();
  const file = attachment;
  if (!text && !file) return;
  if (!file) {
    const screen = await matchScreen(text);
    if (screen) { input.value = ""; autosize(); openHub(screen.href); return; }
  }
  const q = text || `Analyse ${file.name}`;
  input.value = ""; autosize(); setAttachment(null);
  state.messages.push({ role: "user", text: q, ...(file ? { attachment: { name: file.name, size: file.size } } : {}) });
  setBusy(true);
  render();
  try {
    let res;
    if (file) {
      const form = new FormData();
      form.append("file", file);
      form.append("message", text);
      res = await api("/api/ai/analyze-file", { form });
    } else {
      res = await api("/api/ai/chat", { body: { message: q } });
    }
    state.messages.push({ role: "bot", text: res.answer, res });
  } catch (err) {
    if (err.status === 401) return showLogin("Your session expired. Sign in again.");
    state.messages.push({ role: "bot", error: err.message, text: "" });
  } finally {
    setBusy(false);
    await persist();
    render();
  }
});

function setBusy(b) {
  busy = b;
  $("mascot-btn").classList.toggle("thinking", b);
  updateSend();
}

/* ------------------------------------------------------------------ rendering */
function render() {
  const thread = $("thread");
  thread.replaceChildren();
  if (!state.messages.length) thread.append(emptyState());
  state.messages.forEach((m, i) => thread.append(m.role === "user" ? userMsg(m) : botMsg(m, i)));
  if (busy) {
    const t = el("div", "msg bot");
    t.innerHTML = `<div class="bubble typing" aria-label="Thinking"><span></span><span></span><span></span></div>`;
    thread.append(t);
  }
  thread.scrollTop = thread.scrollHeight;
}

function emptyState() {
  const d = el("div", "empty");
  d.innerHTML = `<img class="mascot" src="mascot.svg" alt=""><strong>What can I do for you?</strong>
    <p class="muted">Ask a question, ask me to assign or approve, or drop a CSV / Excel file.</p>`;
  const s = el("div", "suggest");
  ["Who is at risk next month?", "Approve pending requests", "Remind my team about overdue training", "Open the compliance center"].forEach((q) => {
    const b = el("button");
    b.type = "button"; b.textContent = q;
    b.addEventListener("click", () => { input.value = q; autosize(); updateSend(); composer.requestSubmit(); });
    s.append(b);
  });
  d.append(s);
  return d;
}

function userMsg(m) {
  const d = el("div", "msg user");
  if (m.attachment) d.append(el("span", "chip", `📄 ${m.attachment.name} · ${fmtSize(m.attachment.size)}`));
  d.append(el("div", "bubble", m.text));
  return d;
}

function botMsg(m, index) {
  const d = el("div", `msg bot${m.error ? " err" : ""}`);
  const b = el("div", "bubble");
  if (m.error) { b.textContent = `Sorry, that didn't work: ${m.error}`; d.append(b); return d; }
  b.append(markdown(m.text));
  const res = m.res || {};
  const actions = res.actions || [];
  const cards = actions.map((a, i) => actionCard(m, index, a, i));
  cards.forEach((c) => b.append(c.node));
  const open = cards.filter((c) => c.run);
  if (open.length > 1) {
    const all = el("div", "all");
    const btn = el("button", "primary", `Confirm all ${open.length}`);
    btn.type = "button";
    btn.addEventListener("click", async () => { btn.disabled = true; for (const c of open) await c.run(); });
    all.append(btn);
    b.append(all);
  }
  if (res.preview?.rows?.length) b.append(previewTable(res.preview));
  const meta = el("div", "meta", `${(res.agents || []).slice(-1)[0] || "Assistant"} · data as of ${res.reference_date || "n/a"}`);
  b.append(meta);
  d.append(b);
  return d;
}

function actionCard(msg, msgIndex, a, i) {
  const outcome = msg.actionState?.[i];
  if (outcome) {
    const n = el("div", `done${outcome.status === "dismissed" ? " dismissed" : ""}`, `${outcome.status === "done" ? "✓" : "↺"} ${a.title} · ${outcome.message}`);
    if (outcome.href) {
      const link = el("a", "", " Open");
      link.href = "#";
      link.addEventListener("click", (e) => { e.preventDefault(); openHub(outcome.href); });
      n.append(link);
    }
    return { node: n };
  }
  const params = { ...a.params };
  const card = el("div", `action${a.tone === "danger" ? " danger" : ""}`);
  card.append(el("div", "k", KIND[a.kind] || "Action"), el("div", "t", a.title), el("div", "d", a.detail));

  if (a.editable?.length) {
    const f = el("div", "fields");
    if (a.editable.includes("type")) {
      const seg = el("div", "seg");
      seg.setAttribute("role", "radiogroup");
      seg.setAttribute("aria-label", "Assignment type");
      const date = el("input");
      date.type = "date"; date.value = params.target_date || ""; date.setAttribute("aria-label", "Due date");
      date.addEventListener("input", () => { params.target_date = date.value; });
      ["Mandatory", "Recommendation"].forEach((t) => {
        const o = el("button", "", t === "Mandatory" ? "Mandatory" : "Recommended");
        o.type = "button"; o.setAttribute("role", "radio");
        const sync = () => { seg.querySelectorAll("button").forEach((x) => x.setAttribute("aria-checked", String(x.dataset.v === params.type))); date.hidden = params.type !== "Mandatory"; };
        o.dataset.v = t;
        o.addEventListener("click", () => { params.type = t; sync(); });
        seg.append(o);
        queueMicrotask(sync);
      });
      f.append(seg, date);
    }
    const noteKey = a.editable.includes("comment") ? "comment" : a.editable.includes("note") ? "note" : null;
    if (noteKey) {
      const note = el("input");
      note.placeholder = "Add a comment (optional)"; note.maxLength = 500; note.setAttribute("aria-label", "Comment");
      note.addEventListener("input", () => { params[noteKey] = note.value; });
      f.append(note);
    }
    card.append(f);
  }

  const err = el("div", "err"); err.hidden = true;
  const btns = el("div", "btns");
  const ok = el("button", "primary", "Confirm"); ok.type = "button";
  const no = el("button", "ghost", "Dismiss"); no.type = "button";
  btns.append(ok, no, el("span", "muted", "Runs only when you confirm"));
  card.append(err, btns);

  const record = async (o) => {
    msg.actionState = { ...(msg.actionState || {}), [i]: o };
    await persist();
    render();
  };
  const run = async () => {
    if (a.kind === "assign" && params.type === "Mandatory" && !params.target_date) { err.hidden = false; err.textContent = "Pick a due date."; return; }
    ok.disabled = true; ok.textContent = "Working…"; err.hidden = true;
    try {
      const r = await api("/api/ai/actions/execute", { body: { kind: a.kind, params } });
      await record({ status: "done", message: r.message, href: r.href });
    } catch (e) {
      err.hidden = false; err.textContent = e.message;
      ok.disabled = false; ok.textContent = "Confirm";
    }
  };
  ok.addEventListener("click", run);
  no.addEventListener("click", () => record({ status: "dismissed", message: "Dismissed, nothing was changed." }));
  return { node: card, run };
}

function previewTable(p) {
  const wrap = el("div", "preview");
  const t = el("table");
  const head = el("tr");
  p.headers.forEach((h) => head.append(el("th", "", h)));
  t.append(head);
  p.rows.forEach((r) => { const tr = el("tr"); r.forEach((c) => tr.append(el("td", "", c))); t.append(tr); });
  wrap.append(t);
  return wrap;
}

/** Small, safe Markdown: paragraphs, bullets, **bold**, *italic*, [links](/path). Text is never parsed as HTML. */
function markdown(src) {
  const frag = document.createDocumentFragment();
  let list = null;
  for (const raw of (src || "").split("\n")) {
    const line = raw.trimEnd();
    if (!line.trim() || line.trim() === "---") { list = null; continue; }
    const bullet = /^\s*[-*]\s+(.*)$/.exec(line);
    const quote = /^>\s?(.*)$/.exec(line);
    if (bullet) {
      if (!list) { list = el("ul"); frag.append(list); }
      const li = el("li"); inline(li, bullet[1]); list.append(li);
    } else {
      list = null;
      const p = el("p"); inline(p, quote ? quote[1] : line);
      if (quote) p.className = "muted";
      frag.append(p);
    }
  }
  return frag;
}

function inline(parent, text) {
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|\[[^\]]+\]\([^)]+\))/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    parent.append(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith("**")) parent.append(el("strong", "", tok.slice(2, -2)));
    else if (tok.startsWith("[")) {
      const [, label, href] = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(tok);
      const a = el("a", "", label);
      a.href = "#";
      a.addEventListener("click", (e) => { e.preventDefault(); if (href.startsWith("/")) openHub(href); else if (/^https?:/.test(href)) chrome.tabs.create({ url: href }); });
      parent.append(a);
    } else parent.append(el("em", "", tok.slice(1, -1)));
    last = m.index + tok.length;
  }
  parent.append(text.slice(last));
}

/* ------------------------------------------------------------------ utils */
function el(tag, cls = "", text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
function fmtSize(n) { return n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`; }
function flash(text) { $("status").textContent = text; setTimeout(async () => { const { session } = await getSettings(); if (session) $("status").textContent = `${session.user.name} · ${session.user.role}`; }, 3000); }
