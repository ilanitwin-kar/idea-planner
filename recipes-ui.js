/** מתכונים — list, recipe view with scaler, add flow (5 sources → review), and "making it now" modes. */
import {
  recipeV2, sanitizeV2, autoLinkRefs, legacyFieldsFromV2, parseRecipeTextLocal, fromAiRecipe,
  PAN_SHAPES, TIMER_KINDS, UNITS, panLabel, scaleFactor, ingredientAmountText, ingredientText, gramsText,
  fmtNum, loadProgress, saveProgress, detectTimer,
} from "./recipe-model.js";
import { applyDictationCommands, joinDictation, DICTATION_COMMANDS } from "./lib/dictation.js";

let ctx = null;
let layer = null;
let sheet = null;
let screen = null; // {name, ...}
let draft = null; // review draft {id?, title, notes, v2, banner}
const timers = new Map(); // id → {id, recipeId, label, kind, endsAt, done}
let tickHandle = null;
let wakeLock = null;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ICON = {
  back: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chev: '<svg class="ico rv-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  close: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  timer: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="13" r="7.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 9v4l2.5 2M10 3h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  list: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>',
  pen: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  text: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="3.5" width="14" height="17" rx="2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8.5 8h7M8.5 12h7M8.5 16h4" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  link: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
  camera: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 8h3l1.5-2h7L17 8h3v11H4z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><circle cx="12" cy="13" r="3.5" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>',
  mic: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3.5" width="6" height="11" rx="3" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M6 11a6 6 0 0012 0M12 17v3.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>',
};
const typeTag = (t) => `<span class="rv-tag">${t === "cook" ? "בישול" : "אפייה"}</span>`;
const kindLabel = (k) => TIMER_KINDS.find((x) => x.id === k)?.label ?? "טיימר";
const fmtClock = (ms) => {
  const s = Math.max(0, Math.round(ms / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(r).padStart(2, "0")}` : `${m}:${String(r).padStart(2, "0")}`;
};
const fmtMin = (m) => (m >= 60 ? `${fmtNum(Math.floor(m / 60))} ש׳${m % 60 ? ` ${m % 60} דק׳` : ""}` : `${fmtNum(m)} דק׳`);

/* ============ setup ============ */

export function initRecipesUi(c) {
  ctx = c;
  layer = document.createElement("div");
  layer.id = "rvLayer";
  layer.className = "rv-layer";
  layer.hidden = true;
  layer.setAttribute("dir", "rtl");
  document.body.appendChild(layer);
  sheet = document.createElement("div");
  sheet.id = "rvSheet";
  sheet.className = "rv-sheet-wrap";
  sheet.hidden = true;
  document.body.appendChild(sheet);
  layer.addEventListener("click", onLayerClick);
  layer.addEventListener("input", onLayerInput);
  layer.addEventListener("change", onLayerChange);
  sheet.addEventListener("click", onSheetClick);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && screen?.name === "cook") void requestWake();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !sheet.hidden) closeSheet();
  });
  restoreTimers();
}

const recipes = () => ctx.getState().recipes ?? [];
const findRec = (id) => recipes().find((r) => r.id === id) || null;

export function renderRecipeList(root, list, { empty, noResults }) {
  if (!list.length) {
    root.innerHTML = `<div class="rv-empty"><div class="rv-empty-title">${esc(empty ? "עדיין אין מתכונים" : "אין תוצאות")}</div>
      ${empty ? '<div class="rv-empty-sub">לחצי על ＋ כדי להוסיף — מטקסט, קישור, צילום או הקלטה.</div>' : ""}</div>`;
    return;
  }
  const prog = loadProgress();
  root.innerHTML = `<div class="group-list rv-list">${list
    .map((r) => {
      const v = recipeV2(r);
      const meta = [
        v.ingredients.length ? `${v.ingredients.length} מצרכים` : "",
        v.type === "bake" && v.pan ? panLabel(v.pan) : v.servings ? `${fmtNum(v.servings)} מנות` : "",
      ].filter(Boolean).join(" · ");
      const inProgress = prog[r.id]?.phase ? '<span class="rv-dot" title="באמצע הכנה"></span>' : "";
      return `<button type="button" class="group-row rv-row" data-rv-open="${esc(r.id)}" role="listitem">
        <span class="group-row-text"><span class="group-row-title">${esc(r.title)}${inProgress}</span>
        <span class="group-row-sub">${typeTag(v.type)}${meta ? ` <span>${esc(meta)}</span>` : ""}</span></span>${ICON.chev}</button>`;
    })
    .join("")}</div>`;
  void noResults;
}

/* ============ layer helpers ============ */

function show(name, extra = {}) {
  screen = { name, ...extra };
  layer.hidden = false;
  document.body.classList.add("rv-open");
  paint();
  layer.scrollTop = 0;
}
function closeLayer() {
  if (screen?.name === "cook") releaseWake();
  screen = null;
  layer.hidden = true;
  layer.innerHTML = "";
  document.body.classList.remove("rv-open");
  ctx.render();
}
function paint() {
  if (!screen) return;
  const fn = { view: paintView, input: paintInput, review: paintReview, cook: paintCook }[screen.name];
  layer.className = `rv-layer rv-layer--${screen.name}`;
  layer.innerHTML = fn();
  if (screen.name === "cook") updateTimerDom();
}

/* ============ add sheet ============ */

export function openAddSheet() {
  sheet.hidden = false;
  sheet.innerHTML = `<div class="rv-sheet-backdrop" data-sheet="close"></div>
  <div class="rv-sheet" role="dialog" aria-label="הוספת מתכון">
    <div class="rv-sheet-grip"></div>
    <div class="rv-sheet-title">הוספת מתכון</div>
    <div class="group-list">
      ${[
        ["manual", ICON.pen, "מילוי ידני", "טופס ריק"],
        ["text", ICON.text, "הדבקת טקסט", "מהוואטסאפ, מהערות, מכל מקום"],
        ["url", ICON.link, "קישור לאתר", "מייבאת את המתכון מהדף"],
        ["photo", ICON.camera, "צילום", "דף מודפס או כתב יד — גם כמה דפים"],
        ["voice", ICON.mic, "הכתבה בקול", "מספרת את המתכון ואני כותבת"],
      ]
        .map(([k, ic, t, s]) => `<button type="button" class="group-row" data-sheet="${k}"><span class="group-row-icon">${ic}</span>
          <span class="group-row-text"><span class="group-row-title">${t}</span><span class="group-row-sub">${s}</span></span>${ICON.chev}</button>`)
        .join("")}
    </div>
    <button type="button" class="btn btn--secondary rv-sheet-cancel" data-sheet="close">ביטול</button>
  </div>`;
  requestAnimationFrame(() => sheet.classList.add("is-open"));
}
function closeSheet() {
  sheet.classList.remove("is-open");
  sheet.hidden = true;
  sheet.innerHTML = "";
}
function onSheetClick(e) {
  const b = e.target.closest("[data-sheet]");
  if (!b) return;
  const k = b.dataset.sheet;
  closeSheet();
  if (k === "close") return;
  if (k === "manual") {
    openReview({ title: "", notes: "", v2: sanitizeV2({ type: "bake", ingredients: [], steps: [], source: { kind: "manual" } }) });
    draft.v2.ingredients.push(blankIng());
    draft.v2.steps.push(blankStep());
    paint();
    return;
  }
  show("input", { kind: k, text: "", url: "", images: [], busy: false, error: "" });
}

/* ============ recipe view ============ */

export function openRecipeView(id) {
  const rec = findRec(id);
  if (!rec) return;
  show("view", { id });
}
function targetFor(id, v2) {
  const p = loadProgress()[id]?.target;
  if (p) return p;
  return v2.type === "bake" && v2.pan ? { pan: { ...v2.pan } } : v2.servings ? { servings: v2.servings } : { factor: 1 };
}
function setTarget(id, target) {
  const all = loadProgress();
  all[id] = { ...(all[id] || {}), target, updatedAt: Date.now() };
  saveProgress(all);
}
function stepRefsHtml(v2, s, factor, grams) {
  return s.refs
    .map((r) => {
      const ing = v2.ingredients.find((i) => i.id === r.ing);
      if (!ing) return "";
      const part = r.amount != null ? { ...ing, amount: r.amount } : ing;
      const amt = grams ? gramsText(part, factor) : ingredientAmountText(part, factor);
      return `<span class="rv-chip">${esc(ing.name)}${amt ? ` · <b>${esc(amt)}</b>` : ""}</span>`;
    })
    .join("");
}
function scalerHtml(id, v2) {
  const t = targetFor(id, v2);
  const f = scaleFactor(v2, t);
  const fx = Math.abs(f - 1) < 0.01 ? "כמו במקור" : `×${fmtNum(Math.round(f * 100) / 100)}`;
  if (v2.type === "bake" && v2.pan) {
    const p = t.pan || v2.pan;
    const dims =
      p.shape === "round"
        ? `<label class="rv-dim"><span>קוטר</span><input class="input" type="number" inputmode="decimal" min="8" max="60" data-sc="diameter" value="${esc(p.diameter ?? "")}"><span>ס״מ</span></label>`
        : `<label class="rv-dim"><span>${p.shape === "square" ? "צלע" : "רוחב"}</span><input class="input" type="number" inputmode="decimal" min="8" max="80" data-sc="width" value="${esc(p.width ?? "")}"></label>
           ${p.shape === "square" ? "" : `<span class="rv-x">×</span><label class="rv-dim"><span>אורך</span><input class="input" type="number" inputmode="decimal" min="8" max="80" data-sc="length" value="${esc(p.length ?? "")}"></label>`}<span class="rv-unit">ס״מ</span>`;
    return `<section class="rv-card rv-scaler">
      <div class="rv-scaler-head"><span class="section-label">התבנית שלי</span><span class="rv-factor">${fx}</span></div>
      <div class="segmented rv-seg">${PAN_SHAPES.map((s) => `<button type="button" class="${s.id === p.shape ? "is-active" : ""}" data-sc-shape="${s.id}">${s.label}</button>`).join("")}</div>
      <div class="rv-dims">${dims}</div>
      <div class="rv-scaler-foot">במקור: ${esc(panLabel(v2.pan))}${Math.abs(f - 1) >= 0.01 ? ' · <button type="button" class="link-btn" data-act="scale-reset">איפוס</button>' : ""}</div>
    </section>`;
  }
  if (v2.servings) {
    const n = t.servings || v2.servings;
    return `<section class="rv-card rv-scaler rv-scaler--row">
      <span class="section-label">מנות</span>
      <div class="rv-stepper"><button type="button" class="icon-btn" data-act="serv" data-d="-1" aria-label="פחות">−</button><span class="rv-stepper-n">${fmtNum(n)}</span><button type="button" class="icon-btn" data-act="serv" data-d="1" aria-label="יותר">+</button></div>
      <span class="rv-factor">${fx}</span></section>`;
  }
  const cur = t.factor || 1;
  return `<section class="rv-card rv-scaler rv-scaler--row">
    <span class="section-label">כמות</span>
    <div class="segmented rv-seg rv-seg--sm">${[0.5, 1, 1.5, 2].map((x) => `<button type="button" class="${Math.abs(x - cur) < 0.01 ? "is-active" : ""}" data-act="factor" data-f="${x}">×${x === 0.5 ? "½" : x === 1.5 ? "1½" : x}</button>`).join("")}</div>
  </section>`;
}
function paintView() {
  const rec = findRec(screen.id);
  if (!rec) return "";
  const v2 = recipeV2(rec);
  const f = scaleFactor(v2, targetFor(rec.id, v2));
  const prog = loadProgress()[rec.id];
  const groups = [];
  for (const ing of v2.ingredients) {
    let g = groups.find((x) => x.name === ing.group);
    if (!g) groups.push((g = { name: ing.group, items: [] }));
    g.items.push(ing);
  }
  const meta = [v2.ovenTemp ? `תנור ${fmtNum(v2.ovenTemp)}°` : "", v2.steps.length ? `${v2.steps.length} שלבים` : ""].filter(Boolean).join(" · ");
  return `<header class="rv-bar">
      <button type="button" class="rv-back" data-act="close">${ICON.back}<span>מתכונים</span></button>
      <button type="button" class="link-btn" data-act="edit">עריכה</button>
    </header>
    <div class="rv-body">
      <h1 class="rv-title">${esc(rec.title)}</h1>
      <div class="rv-meta">${typeTag(v2.type)}${meta ? `<span>${esc(meta)}</span>` : ""}</div>
      ${scalerHtml(rec.id, v2)}
      <div class="section-label">מצרכים</div>
      ${groups.length ? groups.map((g) => `${g.name ? `<div class="rv-group-name">${esc(g.name)}</div>` : ""}<div class="group-list rv-ings">${g.items
        .map((i) => `<div class="rv-ing"><span class="rv-ing-name">${esc(i.name)}</span><span class="rv-ing-amt">${esc(ingredientAmountText(i, f) || "")}</span></div>`)
        .join("")}</div>`).join("") : '<div class="rv-muted">אין מצרכים.</div>'}
      <div class="section-label">אופן הכנה</div>
      ${v2.steps.length ? `<ol class="rv-steps">${v2.steps
        .map((s) => `<li class="rv-step"><div class="rv-step-text">${esc(s.text)}</div>
          ${s.refs.length || s.timer ? `<div class="rv-chips">${stepRefsHtml(v2, s, f, false)}${s.timer ? `<span class="rv-chip rv-chip--timer">${ICON.timer}${esc(kindLabel(s.timer.kind))} ${esc(fmtMin(s.timer.minutes))}</span>` : ""}</div>` : ""}</li>`)
        .join("")}</ol>` : '<div class="rv-muted">אין שלבים.</div>'}
      ${String(rec.notes ?? "").trim() ? `<div class="section-label">הערות</div><div class="rv-card rv-notes">${esc(rec.notes)}</div>` : ""}
      <div class="rv-foot-links">
        <button type="button" class="link-btn" data-act="legacy-kitchen">תצוגת מטבח קלאסית</button>
        <button type="button" class="link-btn link-btn--danger" data-act="delete">מחיקת מתכון</button>
      </div>
    </div>
    <div class="rv-cta">
      ${prog?.phase ? `<button type="button" class="btn btn--secondary" data-act="cook-restart">מההתחלה</button>` : ""}
      <button type="button" class="btn rv-cta-main" data-act="cook">${prog?.phase ? `ממשיכה${prog.phase === "steps" ? ` משלב ${(prog.step ?? 0) + 1}` : ""}` : "מתחילה להכין"}</button>
    </div>`;
}

/* ============ input (text / url / photo / voice) ============ */

const SR = typeof window !== "undefined" ? window.SpeechRecognition || window.webkitSpeechRecognition : null;
let recognition = null;
let recorder = null;
let recChunks = [];

/** compact "what can I say" tip for the dictation screen */
function dictationTip(s) {
  const quick = ["נקודה", "פסיק", "נקודתיים", "ירידת שורה", "כותרת מצרכים"];
  const rows = DICTATION_COMMANDS.map((c) => `<div class="rv-tip-row"><span class="rv-tip-say">${c.say.map(esc).join(" · ")}</span><span class="rv-tip-gives" dir="ltr">\u200E${esc(c.gives)}\u200E</span>${c.note ? `<span class="rv-tip-note">${esc(c.note)}</span>` : ""}</div>`).join("");
  return `<div class="rv-tip">
      <button type="button" class="rv-tip-head" data-act="tip" aria-expanded="${s.tipOpen ? "true" : "false"}">
        <span class="rv-tip-title">אפשר להגיד:</span>
        <span class="rv-tip-quick">${quick.map((q) => `<span class="rv-chip">${esc(q)}</span>`).join("")}</span>
        <span class="rv-tip-more">${s.tipOpen ? "פחות" : "הכול"}</span>
      </button>
      ${s.tipOpen ? `<div class="rv-tip-list">${rows}<div class="rv-hint">אחרי כותרת של שם המתכון אמרי ״ירידת שורה״. כותרות כמו מצרכים, אופן הכנה ו״לבצק״ נסגרות לבד. גם בלי פקודות אזהה לבד שם, מצרכים והוראות.</div></div>` : ""}
    </div>`;
}

function paintInput() {
  const s = screen;
  const titles = { text: "הדבקת טקסט", url: "קישור למתכון", photo: "צילום מתכון", voice: "הכתבה בקול" };
  let body = "";
  if (s.kind === "text") {
    body = `<textarea class="textarea rv-big-text" data-in="text" rows="12" placeholder="הדביקי כאן את המתכון — שם, מצרכים והוראות">${esc(s.text)}</textarea>`;
  } else if (s.kind === "url") {
    body = `<input class="input" type="url" inputmode="url" dir="ltr" data-in="url" placeholder="https://..." value="${esc(s.url)}">
      <div class="rv-hint">אם בדף יש נתוני מתכון מובנים — אשתמש בהם. אחרת אקרא את הטקסט של הדף.</div>`;
  } else if (s.kind === "photo") {
    body = `<div class="rv-photo-btns">
        <label class="btn btn--secondary">${ICON.camera}<span>מצלמה</span><input type="file" accept="image/*" capture="environment" data-in="photo" hidden></label>
        <label class="btn btn--secondary"><span>מהגלריה</span><input type="file" accept="image/*" multiple data-in="photo" hidden></label>
      </div>
      ${s.images.length ? `<div class="rv-thumbs">${s.images.map((src, i) => `<div class="rv-thumb"><img src="${src}" alt="עמוד ${i + 1}"><button type="button" class="rv-thumb-x" data-act="photo-del" data-i="${i}" aria-label="הסרה">${ICON.close}</button><span>${i + 1}</span></div>`).join("")}</div>` : '<div class="rv-hint">אפשר לצרף כמה דפים — לפי הסדר. כתב יד בעברית עובד.</div>'}`;
  } else if (s.kind === "voice") {
    const live = !!SR && !s.forceRecord;
    const on = s.listening;
    const state = s.transcribing ? "מתמללת…" : on ? (live ? "מקשיבה… אפשר לדבר" : `מקליטה… ${fmtClock((Date.now() - (s.recStart || Date.now())))}`) : s.text.trim() ? "אפשר להמשיך להכתיב או לתקן בתיבה" : s.audio ? "ההקלטה מוכנה" : "לחצי ותתחילי לספר את המתכון";
    body = `<div class="rv-voice">
        <button type="button" class="rv-mic ${on ? "is-on" : ""}" data-act="${live ? "listen" : "record"}" ${s.transcribing ? "disabled" : ""} aria-label="${on ? "עצירה" : "התחלה"}">${ICON.mic}</button>
        <div class="rv-voice-state">${state}</div>
        ${SR ? `<button type="button" class="link-btn rv-voice-mode" data-act="voice-mode">${live ? "מעדיפה להקליט ולתמלל בשרת" : "חזרה לזיהוי דיבור חי"}</button>` : '<div class="rv-hint">הדפדפן הזה לא תומך בזיהוי דיבור חי — אקליט ואתמלל בשרת.</div>'}
      </div>
      ${dictationTip(s)}
      <div class="section-label">התמלול (אפשר לתקן)</div>
      <textarea class="textarea rv-big-text rv-transcript" data-in="text" rows="8" placeholder="${live ? "המילים יופיעו כאן תוך כדי דיבור" : "אחרי ההקלטה התמלול יופיע כאן"}">${esc(s.text)}</textarea>
      ${live ? `<div class="rv-interim" data-interim>${esc(s.interim || "")}</div>` : ""}`;
  }
  const canGo = s.kind === "text" ? s.text.trim() : s.kind === "url" ? s.url.trim() : s.kind === "photo" ? s.images.length : s.kind === "voice" ? (s.text.trim() || s.audio) && !s.transcribing && !(s.listening && (!SR || s.forceRecord)) : false;
  return `<header class="rv-bar">
      <button type="button" class="rv-back" data-act="close">${ICON.close}<span>ביטול</span></button>
      <div class="rv-bar-title">${titles[s.kind]}</div><span class="rv-bar-spacer"></span>
    </header>
    <div class="rv-body rv-input">
      ${body}
      ${s.error ? `<div class="rv-error" role="alert">${esc(s.error)}${s.offerManual ? ' <button type="button" class="link-btn" data-act="manual-fallback">מילוי ידני</button>' : ""}</div>` : ""}
    </div>
    <div class="rv-cta"><button type="button" class="btn rv-cta-main" data-act="parse" ${canGo && !s.busy ? "" : "disabled"}>${s.busy ? '<span class="rv-spin"></span> מפענחת…' : s.kind === "url" ? "ייבוא" : "פענוח"}</button></div>`;
}

async function downscale(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const max = 1600;
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.82);
  } finally {
    URL.revokeObjectURL(url);
  }
}
function blobToDataUrl(blob) {
  return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); });
}

function startListening() {
  const s = screen;
  try {
    recognition = new SR();
    recognition.lang = "he-IL";
    recognition.continuous = true;
    recognition.interimResults = true;
    // what was already in the box stays as-is; the newly heard words are re-processed as a whole each time,
    // so a command split across two recognition results ("סימן" | "שאלה") still works.
    s.live = { base: s.text, raw: "" };
    recognition.onresult = (ev) => {
      let interim = "";
      for (let i = ev.resultIndex; i < ev.results.length; i++) {
        const r = ev.results[i];
        if (r.isFinal) s.live.raw = `${s.live.raw} ${r[0].transcript.trim()}`.trim();
        else interim += r[0].transcript;
      }
      const base = joinDictation(s.live.base, applyDictationCommands(s.live.raw));
      s.text = base;
      s.interim = interim;
      const ta = layer.querySelector('[data-in="text"]');
      if (ta && document.activeElement !== ta) { ta.value = base; ta.scrollTop = ta.scrollHeight; }
      const im = layer.querySelector("[data-interim]");
      if (im) im.textContent = interim;
      layer.querySelector('[data-act="parse"]')?.toggleAttribute("disabled", !base.trim());
    };
    recognition.onerror = (ev) => {
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") {
        s.error = "אין הרשאה למיקרופון. אפשר לאשר בהגדרות הדפדפן, או להקליט בלי זיהוי חי.";
        s.forceRecord = true;
      } else if (ev.error !== "no-speech" && ev.error !== "aborted") s.error = "זיהוי הדיבור נעצר. אפשר ללחוץ שוב.";
    };
    recognition.onend = () => {
      if (s.listening && screen === s && !s.stopRequested) { try { recognition.start(); return; } catch { /* fallthrough */ } }
      s.listening = false;
      s.interim = "";
      if (screen === s) paint();
    };
    s.listening = true;
    s.stopRequested = false;
    s.error = "";
    recognition.start();
    paint();
  } catch {
    s.forceRecord = true;
    s.error = "זיהוי דיבור לא זמין כאן — אפשר להקליט ואתמלל בשרת.";
    paint();
  }
}
function stopListening() {
  if (!screen) return;
  screen.stopRequested = true;
  screen.listening = false;
  try { recognition?.stop(); } catch { /* ignore */ }
  paint();
}
async function toggleRecord() {
  const s = screen;
  if (s.listening) {
    s.listening = false;
    recorder?.stop();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    s.error = "הדפדפן לא מאפשר הקלטה. אפשר להדביק טקסט במקום.";
    paint();
    return;
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    recChunks = [];
    recorder = new MediaRecorder(stream);
    recorder.ondataavailable = (e) => e.data.size && recChunks.push(e.data);
    recorder.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      const blob = new Blob(recChunks, { type: recorder.mimeType || "audio/webm" });
      s.audio = await blobToDataUrl(blob);
      if (screen === s) paint();
      await transcribeNow(s);
    };
    recorder.start(1000);
    s.listening = true;
    s.recStart = Date.now();
    s.error = "";
    const iv = setInterval(() => { if (!s.listening || screen !== s) return clearInterval(iv); const el = layer.querySelector(".rv-voice-state"); if (el) el.textContent = `מקליטה… ${fmtClock(Date.now() - s.recStart)}`; }, 500);
    paint();
  } catch {
    s.error = "אין גישה למיקרופון. אפשר לאשר בהגדרות הדפדפן.";
    paint();
  }
}

/** record mode: send the audio for transcription only, so the text can be read and fixed before parsing */
async function transcribeNow(s) {
  if (!s.audio) return;
  s.transcribing = true;
  s.error = "";
  if (screen === s) paint();
  try {
    const r = await fetch("/api/recipe-parse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "transcribe", audio: s.audio }) });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data?.text) throw Object.assign(new Error("transcribe"), { data });
    s.text = joinDictation(s.text, data.text);
    s.audio = "";
  } catch (err) {
    s.error = (err.data?.error || (navigator.onLine ? "לא הצלחתי לתמלל." : "אין חיבור לאינטרנט.")) + " ההקלטה נשמרה — אפשר ללחוץ על פענוח לנסות שוב.";
  }
  s.transcribing = false;
  if (screen === s) paint();
}

async function runParse() {
  const s = screen;
  if (s.listening && s.kind === "voice" && SR && !s.forceRecord) stopListening();
  const payload = { mode: s.kind };
  if (s.kind === "text") payload.text = s.text;
  if (s.kind === "url") payload.url = s.url.trim();
  if (s.kind === "photo") payload.images = s.images;
  if (s.kind === "voice") { if (s.text.trim()) payload.text = s.text; else payload.audio = s.audio; }
  s.busy = true;
  s.error = "";
  paint();
  let data = null;
  try {
    const r = await fetch("/api/recipe-parse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    data = await r.json().catch(() => null);
    if (!r.ok || !data?.recipe) throw Object.assign(new Error("parse"), { data, status: r.status });
    const out = fromAiRecipe(data.recipe, s.kind, s.kind === "url" ? payload.url : "");
    openReview({ ...out, banner: "", transcript: s.kind === "voice" ? data.text || s.text : undefined });
  } catch (err) {
    const d = err.data || data;
    const fallback = d?.fallbackText || (s.kind === "text" || s.kind === "voice" ? s.text : "");
    if (screen !== s) return;
    s.busy = false;
    if (fallback && fallback.trim()) {
      const out = parseRecipeTextLocal(fallback, s.kind);
      if (s.kind === "url") out.v2.source.url = payload.url;
      openReview({ ...out, banner: `${d?.error || "הפענוח החכם לא זמין כרגע."} פענחתי בלי AI — כדאי לעבור על הפרטים.`, transcript: s.kind === "voice" ? fallback : undefined });
      return;
    }
    s.error = d?.error || (navigator.onLine ? "לא הצלחתי לפענח. נסי שוב בעוד רגע." : "אין חיבור לאינטרנט.");
    s.offerManual = true;
    paint();
  }
}

/* ============ review / edit ============ */

const blankIng = () => ({ id: `i_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, name: "", amount: null, unit: "", toTaste: false, group: "" });
const blankStep = () => ({ id: `s_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text: "", refs: [], timer: null, temp: null });

function openReview(d) {
  draft = { ...d, v2: JSON.parse(JSON.stringify(d.v2)) };
  show("review");
}
function syncReview() {
  if (!draft) return;
  const q = (sel) => layer.querySelector(sel);
  draft.title = q('[data-rf="title"]')?.value ?? draft.title;
  draft.notes = q('[data-rf="notes"]')?.value ?? draft.notes;
  draft.transcript = q('[data-rf="transcript"]')?.value ?? draft.transcript;
  const v = draft.v2;
  const n = (x) => { const t = Number(String(x ?? "").replace(",", ".")); return Number.isFinite(t) && t > 0 ? t : null; };
  if (q('[data-rf="servings"]')) v.servings = n(q('[data-rf="servings"]').value);
  if (q('[data-rf="oven"]')) v.ovenTemp = n(q('[data-rf="oven"]').value);
  if (q('[data-rf="pan-shape"]')) {
    const shape = q('[data-rf="pan-shape"]').value;
    v.pan = shape ? { shape, diameter: n(q('[data-rf="pan-d"]')?.value), width: n(q('[data-rf="pan-w"]')?.value), length: n(q('[data-rf="pan-l"]')?.value) } : null;
  }
  layer.querySelectorAll("[data-ing]").forEach((row) => {
    const ing = v.ingredients.find((i) => i.id === row.dataset.ing);
    if (!ing) return;
    ing.name = row.querySelector('[data-f="name"]').value.trim();
    ing.amount = n(row.querySelector('[data-f="amount"]').value);
    ing.unit = row.querySelector('[data-f="unit"]').value;
    ing.group = row.querySelector('[data-f="group"]').value.trim();
    ing.toTaste = row.querySelector('[data-f="taste"]').checked;
  });
  layer.querySelectorAll("[data-step]").forEach((row) => {
    const s = v.steps.find((x) => x.id === row.dataset.step);
    if (!s) return;
    s.text = row.querySelector('[data-f="text"]').value.trim();
    const mins = n(row.querySelector('[data-f="mins"]').value);
    s.timer = mins ? { minutes: mins, kind: row.querySelector('[data-f="kind"]').value || "cooking" } : null;
  });
}
function paintReview() {
  const d = draft;
  const v = d.v2;
  const srcLabel = { url: "מקישור", photo: "מצילום", voice: "מהכתבה", text: "מטקסט", manual: "ידני" }[v.source.kind];
  const unitOpts = (u) => `<option value="">—</option>${[...new Set([...UNITS, u].filter(Boolean))].map((x) => `<option ${x === u ? "selected" : ""}>${esc(x)}</option>`).join("")}`;
  const p = v.pan || { shape: "" };
  return `<header class="rv-bar">
      <button type="button" class="rv-back" data-act="review-cancel">${ICON.close}<span>ביטול</span></button>
      <div class="rv-bar-title">${d.id ? "עריכת מתכון" : "בדיקה לפני שמירה"}</div><span class="rv-bar-spacer"></span>
    </header>
    <div class="rv-body rv-review">
      ${d.banner ? `<div class="rv-banner">${esc(d.banner)}</div>` : v.source.kind !== "manual" && !d.id ? `<div class="rv-banner rv-banner--ok">פוענח ${srcLabel}. עברי על הפרטים ותקני מה שצריך.${typeof d.transcript === "string" ? " התמלול המלא בתחתית." : ""}</div>` : ""}
      <div class="group-list rv-form">
        <label class="rv-field"><span>שם</span><input class="input" data-rf="title" maxlength="120" value="${esc(d.title)}" placeholder="למשל: עוגת שמרים"></label>
        <div class="rv-field"><span>סוג</span><div class="segmented rv-seg rv-seg--sm">
          <button type="button" class="${v.type === "bake" ? "is-active" : ""}" data-act="type" data-t="bake">אפייה</button>
          <button type="button" class="${v.type === "cook" ? "is-active" : ""}" data-act="type" data-t="cook">בישול</button></div></div>
        ${v.type === "bake" ? `<div class="rv-field"><span>תבנית</span><div class="rv-inline">
            <select class="input" data-rf="pan-shape" data-act-change="pan-shape"><option value="">—</option>${PAN_SHAPES.map((s) => `<option value="${s.id}" ${s.id === p.shape ? "selected" : ""}>${s.label}</option>`).join("")}</select>
            ${p.shape === "round" ? `<input class="input rv-num" type="number" inputmode="decimal" data-rf="pan-d" placeholder="קוטר" value="${esc(p.diameter ?? "")}">` : ""}
            ${p.shape === "rect" || p.shape === "square" ? `<input class="input rv-num" type="number" inputmode="decimal" data-rf="pan-w" placeholder="${p.shape === "square" ? "צלע" : "רוחב"}" value="${esc(p.width ?? "")}">` : ""}
            ${p.shape === "rect" ? `<input class="input rv-num" type="number" inputmode="decimal" data-rf="pan-l" placeholder="אורך" value="${esc(p.length ?? "")}">` : ""}
            ${p.shape ? '<span class="rv-unit">ס״מ</span>' : ""}</div></div>
          <label class="rv-field"><span>תנור</span><div class="rv-inline"><input class="input rv-num" type="number" inputmode="numeric" data-rf="oven" value="${esc(v.ovenTemp ?? "")}" placeholder="180"><span class="rv-unit">°C</span></div></label>` : ""}
        <label class="rv-field"><span>מנות</span><div class="rv-inline"><input class="input rv-num" type="number" inputmode="numeric" data-rf="servings" value="${esc(v.servings ?? "")}" placeholder="${v.type === "cook" ? "4" : "—"}"></div></label>
      </div>

      <div class="section-label rv-sec">מצרכים <span class="rv-count">${v.ingredients.length}</span></div>
      <div class="group-list rv-edit-list">${v.ingredients
        .map((i) => `<div class="rv-edit-ing" data-ing="${esc(i.id)}">
          <div class="rv-edit-line">
            <input class="input rv-num" data-f="amount" type="text" inputmode="decimal" value="${esc(i.amount ?? "")}" placeholder="כמות" aria-label="כמות">
            <select class="input rv-unit-sel" data-f="unit" aria-label="יחידה">${unitOpts(i.unit)}</select>
            <input class="input rv-grow" data-f="name" value="${esc(i.name)}" placeholder="מצרך" aria-label="מצרך">
          </div>
          <div class="rv-edit-line rv-edit-line--sub">
            <input class="input input--sm rv-grow" data-f="group" value="${esc(i.group)}" placeholder="קבוצה (לבצק, לקרם…)" aria-label="קבוצה">
            <label class="rv-taste"><input type="checkbox" data-f="taste" ${i.toTaste ? "checked" : ""}><span>לפי הטעם</span></label>
            <button type="button" class="icon-btn rv-del" data-act="ing-del" data-id="${esc(i.id)}" aria-label="מחיקת מצרך">${ICON.close}</button>
          </div></div>`)
        .join("")}</div>
      <button type="button" class="btn btn--secondary btn--sm rv-add" data-act="ing-add">+ מצרך</button>

      <div class="section-label rv-sec">שלבים <span class="rv-count">${v.steps.length}</span></div>
      <div class="group-list rv-edit-list">${v.steps
        .map((s, n) => {
          const linked = s.refs.map((r) => v.ingredients.find((i) => i.id === r.ing)?.name).filter(Boolean);
          return `<div class="rv-edit-step" data-step="${esc(s.id)}">
          <div class="rv-edit-line"><span class="rv-step-n">${n + 1}</span><textarea class="textarea rv-grow" data-f="text" rows="2" placeholder="מה עושים בשלב הזה?">${esc(s.text)}</textarea></div>
          <div class="rv-edit-line rv-edit-line--sub">
            <span class="rv-timer-ico">${ICON.timer}</span>
            <input class="input input--sm rv-num" data-f="mins" type="number" inputmode="numeric" value="${esc(s.timer?.minutes ?? "")}" placeholder="דק׳" aria-label="דקות טיימר">
            <select class="input input--sm" data-f="kind" aria-label="סוג טיימר">${TIMER_KINDS.map((k) => `<option value="${k.id}" ${k.id === (s.timer?.kind || (v.type === "bake" ? "other" : "cooking")) ? "selected" : ""}>${k.label}</option>`).join("")}</select>
            <span class="rv-grow"></span>
            <button type="button" class="icon-btn rv-del" data-act="step-del" data-id="${esc(s.id)}" aria-label="מחיקת שלב">${ICON.close}</button>
          </div>
          ${linked.length ? `<div class="rv-linked">${linked.map((x) => `<span class="rv-chip">${esc(x)}</span>`).join("")}</div>` : ""}
          </div>`;
        })
        .join("")}</div>
      <button type="button" class="btn btn--secondary btn--sm rv-add" data-act="step-add">+ שלב</button>

      <div class="section-label rv-sec">הערות</div>
      <textarea class="textarea" data-rf="notes" rows="3" placeholder="טיפים, מקור, מה לשנות בפעם הבאה">${esc(d.notes)}</textarea>
      ${typeof d.transcript === "string" ? `<div class="section-label rv-sec">התמלול</div>
      <textarea class="textarea rv-transcript" data-rf="transcript" rows="7" placeholder="התמלול של ההכתבה">${esc(d.transcript)}</textarea>
      <div class="rv-transcript-bar"><span class="rv-hint">תקני מילים או סימנים ולחצי כדי לפענח מחדש מהתמלול. הפרטים שלמעלה יוחלפו.</span>
        <button type="button" class="btn btn--secondary btn--sm" data-act="reparse" ${d.reparsing || !d.transcript.trim() ? "disabled" : ""}>${d.reparsing ? '<span class="rv-spin rv-spin--dark"></span> מפענחת…' : "פענוח מחדש"}</button></div>` : ""}
      ${v.source.url ? `<div class="rv-hint rv-src">מקור: <a href="${esc(v.source.url)}" target="_blank" rel="noopener" dir="ltr">${esc(v.source.url.replace(/^https?:\/\//, "").slice(0, 60))}</a></div>` : ""}
    </div>
    <div class="rv-cta"><button type="button" class="btn rv-cta-main" data-act="review-save">שמירת מתכון</button></div>`;
}
function saveReview() {
  syncReview();
  const d = draft;
  if (!d.title.trim()) {
    ctx.toast("חסר שם למתכון.");
    layer.querySelector('[data-rf="title"]')?.focus();
    return;
  }
  const v = d.v2;
  v.ingredients = v.ingredients.filter((i) => i.name);
  v.steps = v.steps.filter((s) => s.text);
  // keep refs valid; link by name for steps without refs; detect timers typed into text
  const ids = new Set(v.ingredients.map((i) => i.id));
  for (const s of v.steps) {
    s.refs = s.refs.filter((r) => ids.has(r.ing));
    if (!s.timer) s.timer = detectTimer(s.text, v.type);
  }
  const clean = autoLinkRefs(sanitizeV2(v));
  const existing = d.id ? findRec(d.id) : null;
  const patch = legacyFieldsFromV2(clean, d.title.trim(), d.notes);
  if (existing && !existing.v2 && !existing.legacyBackup) {
    // first move to the structured model — keep the old free-text fields in a backup
    patch.legacyBackup = { mixGroups: existing.mixGroups, bowls: existing.bowls, ingredients: existing.ingredients, steps: existing.steps, extras: existing.extras, savedAt: new Date().toISOString() };
  }
  patch.bowls = [];
  patch.extras = "";
  if (existing) patch.id = existing.id;
  const rec = ctx.upsertRecipe(ctx.getState(), patch);
  if (!rec) {
    ctx.toast("לא הצלחתי לשמור.");
    return;
  }
  ctx.persist();
  draft = null;
  ctx.toast(existing ? "המתכון עודכן." : "המתכון נשמר.");
  show("view", { id: rec.id });
}

/* ============ making it now ============ */

function progressOf(id) {
  return loadProgress()[id] || {};
}
function patchProgress(id, patch) {
  const all = loadProgress();
  all[id] = { ...(all[id] || {}), ...patch, updatedAt: Date.now() };
  saveProgress(all);
}
function startCook(id, fresh) {
  const rec = findRec(id);
  if (!rec) return;
  const v2 = recipeV2(rec);
  const p = progressOf(id);
  if (fresh || !p.phase) {
    patchProgress(id, { phase: v2.type === "bake" ? (v2.ingredients.length ? "mise" : v2.ovenTemp ? "preheat" : "steps") : "steps", step: 0, checked: [] });
  }
  if ("Notification" in window && Notification.permission === "default") {
    try { void Notification.requestPermission(); } catch { /* ignore */ }
  }
  show("cook", { id, drawer: false, addTimer: false });
  void requestWake();
  ensureTick();
}
async function requestWake() {
  try {
    if (!("wakeLock" in navigator) || wakeLock) return;
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener?.("release", () => { wakeLock = null; });
  } catch { wakeLock = null; }
}
function releaseWake() {
  try { wakeLock?.release(); } catch { /* ignore */ }
  wakeLock = null;
}

function inlineAmounts(v2, s, f, grams) {
  // put each linked ingredient's amount right after its name inside the sentence
  let html = esc(s.text);
  const rest = [];
  for (const r of s.refs) {
    const ing = v2.ingredients.find((i) => i.id === r.ing);
    if (!ing) continue;
    const part = r.amount != null ? { ...ing, amount: r.amount } : ing;
    const amt = (grams && !ing.toTaste ? gramsText(part, f) : ingredientAmountText(part, f)) || (ing.toTaste ? "לפי הטעם" : "");
    const words = [ing.name, ...ing.name.split(/\s+/).filter((w) => w.length >= 3)].map(esc);
    const hit = words.find((w) => w && html.includes(w));
    if (hit && amt) html = html.replace(hit, `<span class="rv-in-ing">${hit} <span class="rv-in-amt">${esc(amt)}</span></span>`);
    else if (!hit) rest.push(`<span class="rv-chip">${esc(ing.name)}${amt ? ` · <b>${esc(amt)}</b>` : ""}</span>`);
  }
  return { html, rest: rest.join("") };
}
function timerStripHtml() {
  const list = [...timers.values()].filter((t) => t.recipeId === screen?.id || t.done);
  if (!list.length) return "";
  return `<div class="rv-strip" role="timer">${list
    .map((t) => `<button type="button" class="rv-pill ${t.done ? "is-done" : ""}" data-act="timer-tap" data-id="${t.id}">
      ${ICON.timer}<span class="rv-pill-label">${esc(t.label)}</span><span class="rv-pill-time" data-timer-left="${t.id}">${t.done ? "הסתיים" : fmtClock(t.endsAt - Date.now())}</span>
      <span class="rv-pill-x" aria-label="${t.done ? "סגירה" : "ביטול"}">${ICON.close}</span></button>`)
    .join("")}</div>`;
}
function paintCook() {
  const rec = findRec(screen.id);
  if (!rec) return "";
  const v2 = recipeV2(rec);
  const p = progressOf(rec.id);
  const f = scaleFactor(v2, targetFor(rec.id, v2));
  const bake = v2.type === "bake";
  const total = v2.steps.length;
  let body = "";
  let nav = "";
  if (p.phase === "mise") {
    const checked = new Set(p.checked || []);
    const done = v2.ingredients.filter((i) => checked.has(i.id)).length;
    let g = null;
    body = `<div class="rv-cook-kicker">לפני שמתחילות</div>
      <h2 class="rv-cook-h">שוקלים ומכינים הכל</h2>
      <div class="rv-cook-sub">${done}/${v2.ingredients.length} מוכנים${Math.abs(f - 1) >= 0.01 ? ` · כמויות לפי ×${fmtNum(Math.round(f * 100) / 100)}` : ""}</div>
      <div class="group-list rv-mise">${v2.ingredients
        .map((i) => {
          const head = i.group !== g ? ((g = i.group), g ? `<div class="rv-group-name rv-group-name--in">${esc(g)}</div>` : "") : "";
          return `${head}<label class="rv-mise-row ${checked.has(i.id) ? "is-done" : ""}"><input type="checkbox" class="rv-check" data-act-change="mise" data-id="${esc(i.id)}" ${checked.has(i.id) ? "checked" : ""}>
            <span class="rv-mise-name">${esc(i.name)}</span><span class="rv-mise-g">${esc(i.toTaste && i.amount == null ? "לפי הטעם" : gramsText(i, f))}</span></label>`;
        })
        .join("")}</div>`;
    nav = `<button type="button" class="btn rv-cta-main" data-act="go" data-to="${v2.ovenTemp ? "preheat" : "steps"}">${done === v2.ingredients.length ? "הכל מוכן" : "ממשיכה"}</button>`;
  } else if (p.phase === "preheat") {
    const ovenIdx = v2.steps.findIndex((s) => s.timer?.kind === "baking" || /אופים|לאפות|מכניסים לתנור/.test(s.text));
    const later = ovenIdx > 1;
    const running = [...timers.values()].some((t) => t.recipeId === rec.id && t.key === "preheat" && !t.done);
    body = `<div class="rv-cook-kicker">תנור</div>
      <div class="rv-oven"><span class="rv-oven-temp">${fmtNum(v2.ovenTemp)}°</span></div>
      <h2 class="rv-cook-h rv-center">מחממים תנור ל־${fmtNum(v2.ovenTemp)}°</h2>
      <div class="rv-cook-sub rv-center">${later ? `האפייה מתחילה בשלב ${ovenIdx + 1}. אפשר להדליק עכשיו או להפעיל תזכורת.` : "כדאי להדליק עכשיו — לוקח בערך רבע שעה."}</div>
      ${later ? `<div class="rv-center"><button type="button" class="btn btn--secondary" data-act="preheat-timer" ${running ? "disabled" : ""}>${ICON.timer}<span>${running ? "התזכורת פועלת" : "תזכירי לי בעוד 15 דק׳"}</span></button></div>` : ""}`;
    nav = `<button type="button" class="btn btn--secondary" data-act="go" data-to="mise">חזרה</button><button type="button" class="btn rv-cta-main" data-act="go" data-to="steps">${later ? "לשלבים" : "התנור דולק — לשלבים"}</button>`;
  } else {
    const i = Math.min(Math.max(0, p.step || 0), Math.max(0, total - 1));
    const s = v2.steps[i];
    if (!s) {
      body = '<div class="rv-muted">אין שלבים במתכון הזה. אפשר להוסיף בעריכה.</div>';
      nav = `<button type="button" class="btn rv-cta-main" data-act="finish">סיום</button>`;
    } else {
      const { html, rest } = inlineAmounts(v2, s, f, bake);
      const key = `step:${s.id}`;
      const t = [...timers.values()].find((x) => x.recipeId === rec.id && x.key === key);
      body = `<div class="rv-cook-kicker">שלב ${i + 1} מתוך ${total}</div>
        <div class="rv-progress"><span style="width:${((i + 1) / total) * 100}%"></span></div>
        <p class="rv-cook-step">${html}</p>
        ${rest ? `<div class="rv-chips rv-chips--cook">${rest}</div>` : ""}
        ${s.temp ? `<div class="rv-cook-sub">${fmtNum(s.temp)}°</div>` : ""}
        ${s.timer ? `<div class="rv-card rv-step-timer ${t?.done ? "is-done" : ""}">
            <span class="rv-step-timer-ico">${ICON.timer}</span>
            <span class="rv-step-timer-text"><span class="rv-step-timer-kind">${esc(kindLabel(s.timer.kind))}</span>
            <span class="rv-step-timer-time" ${t && !t.done ? `data-timer-left="${t.id}"` : ""}>${t ? (t.done ? "הסתיים" : fmtClock(t.endsAt - Date.now())) : fmtMin(s.timer.minutes)}</span></span>
            ${t ? `<button type="button" class="btn btn--secondary btn--sm" data-act="timer-cancel" data-id="${t.id}">${t.done ? "סגירה" : "עצירה"}</button>` : `<button type="button" class="btn btn--sm" data-act="timer-start" data-step="${esc(s.id)}">הפעלה</button>`}
          </div>` : ""}
        ${!bake ? (screen.addTimer ? `<div class="rv-add-timer"><input class="input input--sm rv-grow" data-tf="label" placeholder="שם (סיר אורז…)" maxlength="30"><input class="input input--sm rv-num" data-tf="mins" type="number" inputmode="numeric" placeholder="דק׳"><button type="button" class="btn btn--sm" data-act="timer-custom">הפעלה</button></div>` : `<button type="button" class="link-btn rv-add-timer-link" data-act="timer-add">+ טיימר נוסף</button>`) : ""}`;
      nav = `<button type="button" class="btn btn--secondary" data-act="step" data-d="-1" ${i === 0 && !bake ? "disabled" : ""}>הקודם</button>
        ${i < total - 1 ? `<button type="button" class="btn rv-cta-main" data-act="step" data-d="1">הבא</button>` : `<button type="button" class="btn rv-cta-main" data-act="finish">סיימתי</button>`}`;
    }
  }
  const drawer = screen.drawer && !bake
    ? `<div class="rv-drawer-backdrop" data-act="drawer"></div><aside class="rv-drawer" aria-label="כל השלבים"><div class="rv-sheet-title">כל השלבים</div>
        <div class="group-list">${v2.steps.map((s, n) => `<button type="button" class="rv-drawer-row ${n === (p.step || 0) ? "is-current" : ""}" data-act="jump" data-i="${n}"><span class="rv-step-n">${n + 1}</span><span class="rv-drawer-text">${esc(s.text)}</span>${s.timer ? ICON.timer : ""}</button>`).join("")}</div></aside>`
    : "";
  return `<header class="rv-bar rv-bar--cook">
      <button type="button" class="rv-back" data-act="cook-exit">${ICON.close}<span>יציאה</span></button>
      <div class="rv-bar-title">${esc(rec.title)}</div>
      ${!bake ? `<button type="button" class="icon-btn" data-act="drawer" aria-label="כל השלבים">${ICON.list}</button>` : '<span class="rv-bar-spacer"></span>'}
    </header>
    <div data-strip>${timerStripHtml()}</div>
    <div class="rv-body rv-cook ${bake ? "rv-cook--bake" : "rv-cook--cook"}">${body}</div>
    <div class="rv-cta rv-cta--cook">${nav}</div>
    ${drawer}`;
}

/* ---- timers ---- */

const TIMER_STORE = "idea-planner:recipe-timers:v1";
function persistTimers() {
  try { localStorage.setItem(TIMER_STORE, JSON.stringify([...timers.values()])); } catch { /* ignore */ }
}
function restoreTimers() {
  try {
    const list = JSON.parse(localStorage.getItem(TIMER_STORE) || "[]");
    for (const t of Array.isArray(list) ? list : []) if (t?.id && t.endsAt) timers.set(t.id, t);
    if (timers.size) ensureTick();
  } catch { /* ignore */ }
}
function addTimer({ recipeId, key, label, minutes, kind }) {
  const id = `t_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
  timers.set(id, { id, recipeId, key, label, kind, minutes, endsAt: Date.now() + minutes * 60000, done: false });
  persistTimers();
  ensureTick();
  unlockAudio();
  return id;
}
function ensureTick() {
  if (tickHandle) return;
  tickHandle = setInterval(tick, 1000);
}
function tick() {
  const now = Date.now();
  let changed = false;
  for (const t of timers.values()) {
    if (!t.done && t.endsAt <= now) {
      t.done = true;
      changed = true;
      alarm(t);
    }
  }
  if (changed) {
    persistTimers();
    if (screen?.name === "cook") paint();
  } else updateTimerDom();
  if (!timers.size) { clearInterval(tickHandle); tickHandle = null; }
}
function updateTimerDom() {
  for (const el of layer?.querySelectorAll("[data-timer-left]") ?? []) {
    const t = timers.get(el.dataset.timerLeft);
    if (t && !t.done) el.textContent = fmtClock(t.endsAt - Date.now());
  }
}
let audioCtx = null;
function unlockAudio() {
  try {
    audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === "suspended") void audioCtx.resume();
  } catch { /* ignore */ }
}
function beep() {
  try {
    unlockAudio();
    const c = audioCtx;
    if (!c) return;
    for (let k = 0; k < 6; k++) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = "sine";
      o.frequency.value = k % 2 ? 660 : 880;
      const t0 = c.currentTime + k * 0.35;
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.3, t0 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
      o.connect(g).connect(c.destination);
      o.start(t0);
      o.stop(t0 + 0.32);
    }
  } catch { /* ignore */ }
}
function alarm(t) {
  beep();
  try { navigator.vibrate?.([300, 150, 300, 150, 600]); } catch { /* ignore */ }
  const rec = findRec(t.recipeId);
  const body = `${t.label} — הזמן נגמר${rec ? ` (${rec.title})` : ""}`;
  ctx.toast(`⏰ ${body}`, { durationMs: 8000 });
  if ("Notification" in window && Notification.permission === "granted" && document.visibilityState !== "visible") {
    navigator.serviceWorker?.getRegistration?.().then((reg) => {
      if (reg) reg.showNotification("טיימר הסתיים", { body, tag: t.id, renotify: true, vibrate: [300, 150, 300] });
      else new Notification("טיימר הסתיים", { body });
    }).catch(() => { try { new Notification("טיימר הסתיים", { body }); } catch { /* ignore */ } });
  }
}

/* ============ events ============ */

function onLayerClick(e) {
  const b = e.target.closest("[data-act]");
  if (!b || b.disabled) return;
  const act = b.dataset.act;
  const s = screen;
  if (!s) return;
  switch (act) {
    case "close": if (s.listening) stopListening(); closeLayer(); return;
    case "edit": {
      const rec = findRec(s.id);
      if (rec) openReview({ id: rec.id, title: rec.title, notes: rec.notes ?? "", v2: recipeV2(rec) });
      return;
    }
    case "delete": {
      const rec = findRec(s.id);
      if (!rec || !confirm(`למחוק את המתכון «${rec.title}»?`)) return;
      ctx.deleteRecipe(ctx.getState(), rec.id);
      const all = loadProgress(); delete all[rec.id]; saveProgress(all);
      ctx.persist();
      ctx.toast("המתכון נמחק.");
      closeLayer();
      return;
    }
    case "legacy-kitchen": { const id = s.id; closeLayer(); ctx.openLegacyKitchen(id); return; }
    case "scale-reset": { const v2 = recipeV2(findRec(s.id)); setTarget(s.id, { pan: { ...v2.pan } }); paint(); return; }
    case "serv": {
      const v2 = recipeV2(findRec(s.id));
      const t = targetFor(s.id, v2);
      const n = Math.max(1, (t.servings || v2.servings) + Number(b.dataset.d));
      setTarget(s.id, { servings: n });
      paint();
      return;
    }
    case "factor": setTarget(s.id, { factor: Number(b.dataset.f) }); paint(); return;
    case "cook": startCook(s.id, false); return;
    case "cook-restart": startCook(s.id, true); return;
    case "parse": void runParse(); return;
    case "tip": s.tipOpen = !s.tipOpen; syncInputText(); paint(); return;
    case "voice-mode":
      if (s.listening) { if (SR && !s.forceRecord) stopListening(); else recorder?.stop(); }
      s.forceRecord = !s.forceRecord; s.error = ""; syncInputText(); paint(); return;
    case "reparse": void reparseFromTranscript(); return;
    case "photo-del": s.images.splice(Number(b.dataset.i), 1); paint(); return;
    case "listen": if (s.listening) stopListening(); else startListening(); return;
    case "record": void toggleRecord(); return;
    case "manual-fallback": openReview({ title: "", notes: s.text || "", v2: sanitizeV2({ ingredients: [blankIng()], steps: [blankStep()], source: { kind: s.kind } }) }); return;
    case "type": syncReview(); draft.v2.type = b.dataset.t; paint(); return;
    case "ing-add": syncReview(); { const last = draft.v2.ingredients.at(-1); draft.v2.ingredients.push({ ...blankIng(), group: last?.group || "" }); } paint(); layer.querySelector("[data-ing]:last-of-type [data-f='amount']")?.focus(); return;
    case "ing-del": syncReview(); draft.v2.ingredients = draft.v2.ingredients.filter((i) => i.id !== b.dataset.id); paint(); return;
    case "step-add": syncReview(); draft.v2.steps.push(blankStep()); paint(); layer.querySelector("[data-step]:last-of-type textarea")?.focus(); return;
    case "step-del": syncReview(); draft.v2.steps = draft.v2.steps.filter((x) => x.id !== b.dataset.id); paint(); return;
    case "review-cancel":
      if (!confirm("לצאת בלי לשמור?")) return;
      { const id = draft?.id; draft = null; if (id) show("view", { id }); else closeLayer(); }
      return;
    case "review-save": saveReview(); return;
    case "cook-exit": releaseWake(); show("view", { id: s.id }); return;
    case "go": patchProgress(s.id, { phase: b.dataset.to, ...(b.dataset.to === "steps" ? { step: progressOf(s.id).step || 0 } : {}) }); paint(); layer.scrollTop = 0; return;
    case "step": {
      const p = progressOf(s.id);
      const v2 = recipeV2(findRec(s.id));
      const n = (p.step || 0) + Number(b.dataset.d);
      if (n < 0) { if (v2.type === "bake") patchProgress(s.id, { phase: v2.ovenTemp ? "preheat" : "mise" }); }
      else patchProgress(s.id, { step: Math.min(n, v2.steps.length - 1) });
      s.addTimer = false;
      paint();
      layer.scrollTop = 0;
      return;
    }
    case "jump": patchProgress(s.id, { phase: "steps", step: Number(b.dataset.i) }); s.drawer = false; paint(); return;
    case "drawer": s.drawer = !s.drawer; paint(); return;
    case "finish": {
      const all = loadProgress(); const target = all[s.id]?.target; all[s.id] = target ? { target } : {}; saveProgress(all);
      for (const t of [...timers.values()]) if (t.recipeId === s.id && !t.done) timers.delete(t.id);
      persistTimers();
      releaseWake();
      ctx.toast("בתיאבון! 🍰");
      show("view", { id: s.id });
      return;
    }
    case "preheat-timer": {
      const v2 = recipeV2(findRec(s.id));
      addTimer({ recipeId: s.id, key: "preheat", label: `להדליק תנור ${fmtNum(v2.ovenTemp)}°`, minutes: 15, kind: "baking" });
      paint();
      return;
    }
    case "timer-start": {
      const v2 = recipeV2(findRec(s.id));
      const st = v2.steps.find((x) => x.id === b.dataset.step);
      if (!st?.timer) return;
      const n = v2.steps.indexOf(st) + 1;
      addTimer({ recipeId: s.id, key: `step:${st.id}`, label: `${kindLabel(st.timer.kind)} · שלב ${n}`, minutes: st.timer.minutes, kind: st.timer.kind });
      paint();
      return;
    }
    case "timer-add": s.addTimer = true; paint(); layer.querySelector('[data-tf="label"]')?.focus(); return;
    case "timer-custom": {
      const mins = Number(layer.querySelector('[data-tf="mins"]')?.value);
      const label = layer.querySelector('[data-tf="label"]')?.value.trim() || `סיר ${[...timers.values()].filter((t) => t.recipeId === s.id).length + 1}`;
      if (!(mins > 0)) { ctx.toast("כמה דקות?"); return; }
      addTimer({ recipeId: s.id, key: `custom:${Date.now()}`, label, minutes: Math.min(mins, 600), kind: "cooking" });
      s.addTimer = false;
      paint();
      return;
    }
    case "timer-cancel":
    case "timer-tap": {
      const t = timers.get(b.dataset.id);
      if (!t) return;
      if (act === "timer-tap" && !t.done && !e.target.closest(".rv-pill-x")) return;
      timers.delete(t.id);
      persistTimers();
      paint();
      return;
    }
  }
}
/** keep what was typed in the transcript box across a repaint */
function syncInputText() {
  const ta = layer.querySelector('[data-in="text"]');
  if (ta && screen?.name === "input") screen.text = ta.value;
}
async function reparseFromTranscript() {
  syncReview();
  const d = draft;
  if (!d?.transcript?.trim() || d.reparsing) return;
  if (!confirm("הפענוח החדש יחליף את הפרטים בטופס. להמשיך?")) return;
  d.reparsing = true;
  paint();
  try {
    const r = await fetch("/api/recipe-parse", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ mode: "voice", text: d.transcript }) });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data?.recipe) throw Object.assign(new Error("parse"), { data });
    const out = fromAiRecipe(data.recipe, "voice", "");
    if (draft !== d) return;
    openReview({ ...out, id: d.id, banner: "", transcript: d.transcript });
  } catch (err) {
    if (draft !== d) return;
    d.reparsing = false;
    ctx.toast(err.data?.error || (navigator.onLine ? "לא הצלחתי לפענח מחדש." : "אין חיבור לאינטרנט."));
    paint();
  }
}

function onLayerInput(e) {
  const el = e.target;
  if (!screen) return;
  if (screen.name === "input" && el.dataset.in) {
    if (el.dataset.in === "text") {
      screen.text = el.value;
      if (screen.live) screen.live = { base: el.value, raw: "" }; // she edited while listening: continue after her version
    }
    if (el.dataset.in === "url") screen.url = el.value;
    const btn = layer.querySelector('[data-act="parse"]');
    const ok = screen.kind === "url" ? screen.url.trim() : screen.text.trim() || screen.audio;
    if (btn && !screen.busy) btn.disabled = !ok;
  }
  if (screen.name === "view" && el.dataset.sc) {
    const v2 = recipeV2(findRec(screen.id));
    const t = targetFor(screen.id, v2);
    const pan = { ...(t.pan || v2.pan) };
    pan[el.dataset.sc] = Number(el.value) || null;
    if (pan.shape === "square") pan.length = pan.width;
    setTarget(screen.id, { pan });
    clearTimeout(onLayerInput.t);
    onLayerInput.t = setTimeout(() => {
      const keep = el.dataset.sc;
      const pos = el.selectionStart;
      paint();
      const again = layer.querySelector(`[data-sc="${keep}"]`);
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch { /* number inputs */ } }
    }, 350);
  }
}
async function onLayerChange(e) {
  const el = e.target;
  if (!screen) return;
  if (el.dataset.in === "photo") {
    const files = [...(el.files || [])].slice(0, 8 - screen.images.length);
    for (const f of files) {
      try { screen.images.push(await downscale(f)); } catch { ctx.toast("לא הצלחתי לקרוא תמונה אחת."); }
    }
    el.value = "";
    paint();
    return;
  }
  if (el.dataset.actChange === "pan-shape") { syncReview(); paint(); return; }
  if (el.dataset.actChange === "mise") {
    const p = progressOf(screen.id);
    const set = new Set(p.checked || []);
    if (el.checked) set.add(el.dataset.id); else set.delete(el.dataset.id);
    patchProgress(screen.id, { checked: [...set] });
    const y = layer.scrollTop;
    paint();
    layer.scrollTop = y;
    return;
  }
  const shapeBtn = el.closest?.("[data-sc-shape]");
  void shapeBtn;
}
// shape segmented buttons in the scaler
document.addEventListener("click", (e) => {
  const b = e.target.closest?.("#rvLayer [data-sc-shape]");
  if (!b || !screen || screen.name !== "view") return;
  const v2 = recipeV2(findRec(screen.id));
  const t = targetFor(screen.id, v2);
  const cur = t.pan || v2.pan;
  const shape = b.dataset.scShape;
  if (shape === cur.shape) return;
  // keep the same area as a starting point when switching shapes
  const area = cur.shape === "round" ? Math.PI * ((cur.diameter || 0) / 2) ** 2 : (cur.width || 0) * ((cur.shape === "square" ? cur.width : cur.length) || 0);
  let pan;
  if (shape === "round") pan = { shape, diameter: Math.round(2 * Math.sqrt(area / Math.PI)) || 24 };
  else if (shape === "square") { const w = Math.round(Math.sqrt(area)) || 22; pan = { shape, width: w, length: w }; }
  else pan = { shape, width: 20, length: Math.round(area / 20) || 30 };
  setTarget(screen.id, { pan });
  paint();
});
