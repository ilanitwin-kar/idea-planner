/** מתכונים — list, recipe view with scaler, add flow (5 sources → review), and "making it now" modes. */
import {
  recipeV2, sanitizeV2, autoLinkRefs, legacyFieldsFromV2, parseRecipeTextLocal, fromAiRecipe,
  PAN_SHAPES, TIMER_KINDS, UNITS, panLabel, scaleFactor, ingredientAmountText, ingredientText, gramsText,
  fmtNum, loadProgress, saveProgress, detectTimer,
  activeRecipes, stageLabel, timerLeftMs, endedAgoText,
  RESULTS, loadHistory, historyOf, addHistory, deleteHistory, dropHistory, latestNote, historySummary, todayIso, fmtDateHe,
  loadFavs, toggleFav, touchRecent, loadRecents, organizeRecipes, stepTimerOf, cleanV2, parseIngredientLine,
} from "./recipe-model.js";
import { cleanLine, findWord } from "./lib/recipe-text.js";
import { loadPhotos, savePhotos, deletePhotos, photosCached, loadAllPhotos, movePhoto, MAX_GALLERY } from "./recipe-photos.js";
import { installAudioUnlock, unlockAudio, startRinging, stopRinging } from "./timer-alarm.js";
import { applyDictationCommands, joinDictation, liveDisplay, DICTATION_COMMANDS } from "./lib/dictation.js";

let ctx = null;
let layer = null;
let sheet = null;
let screen = null; // {name, ...}
let draft = null; // review draft {id?, title, notes, v2, banner}
const timers = new Map(); // id → {id, recipeId, label, kind, endsAt, done}
let tickHandle = null;
let wakeLock = null;
let alarmEl = null;
let activeEl = null;

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ICON = {
  back: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chev: '<svg class="ico rv-chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  trash: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12M10 11v5M14 11v5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  star: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.8z" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  starOn: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.8z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>',
  chevR: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  chevL: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  up: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 14l6-6 6 6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  down: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 10l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  pencil: '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20l1-4L16.5 4.5a2 2 0 013 3L8 19l-4 1z" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round"/></svg>',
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
  layer.addEventListener("keydown", (e) => {
    if (!screen?.edit || !e.target.closest?.("[data-ed]")) return;
    if (e.key === "Escape") { screen.edit = null; paint(); }
    else if (e.key === "Enter" && e.target.matches("input[data-ef]")) { e.preventDefault(); saveEdit(); }
  });
  sheet.addEventListener("click", onSheetClick);
  installAudioUnlock();
  alarmEl = document.createElement("div");
  alarmEl.id = "rvAlarm";
  alarmEl.className = "rv-alarm";
  alarmEl.hidden = true;
  alarmEl.setAttribute("dir", "rtl");
  alarmEl.setAttribute("role", "alertdialog");
  alarmEl.setAttribute("aria-live", "assertive");
  alarmEl.addEventListener("click", onAlarmClick);
  document.body.appendChild(alarmEl);
  activeEl = document.createElement("div");
  activeEl.id = "rvActive";
  activeEl.className = "rv-active";
  activeEl.hidden = true;
  activeEl.setAttribute("dir", "rtl");
  activeEl.addEventListener("click", onActiveClick);
  document.body.appendChild(activeEl);
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible") { tick(); syncWake(); }
  });
  window.addEventListener("pageshow", () => { tick(); syncWake(); });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !sheet.hidden) closeSheet();
  });
  restoreTimers();
  tick();
  renderActive();
}

/** Display model: the saved recipe with leaked ingredient lines / headings tidied for display only (nothing is saved). */
function viewModel(rec) {
  const raw = recipeV2(rec);
  const { v2, report } = cleanV2(raw);
  const stepIdx = new Map(raw.steps.map((x, i) => [x.id, i]));
  return { raw, v2: autoLinkRefs(v2), report, stepIdx };
}
const viewV2 = (rec) => viewModel(rec).v2;
/** cook model: headings are not steps (they become a small title on the step below them) */
function cookV2(rec) {
  const v = viewV2(rec);
  let sec = "";
  const steps = [];
  for (const st of v.steps) {
    if (st.heading) { sec = st.text; continue; }
    steps.push({ ...st, _sec: sec });
    sec = "";
  }
  return { ...v, steps };
}

const recipes = () => ctx.getState().recipes ?? [];
const findRec = (id) => recipes().find((r) => r.id === id) || null;

let listType = "all";
let listPhotosLoaded = false;
const RESULT_LABEL = Object.fromEntries(RESULTS.map((r) => [r.id, r.label]));
function recipeRowHtml(r, prog, favs, hist) {
  const v = recipeV2(r);
  const h = hist[r.id]?.length ? historySummary(hist[r.id]) : null;
  const meta = [
    v.ingredients.length ? `${v.ingredients.length} מצרכים` : "",
    v.type === "bake" && v.pan ? panLabel(v.pan) : v.servings ? `${fmtNum(v.servings)} מנות` : "",
    h ? `בוצע ${h.count === 1 ? "פעם אחת" : `${h.count} פעמים`}` : "",
  ].filter(Boolean).join(" · ");
  const inProgress = prog[r.id]?.phase ? '<span class="rv-dot" title="באמצע הכנה"></span>' : "";
  const thumb = photosCached(r.id)?.gallery?.[0];
  return `<button type="button" class="group-row rv-row" data-rv-open="${esc(r.id)}" role="listitem">
    ${thumb ? `<img class="rv-row-thumb" src="${thumb}" alt="">` : ""}<span class="group-row-text"><span class="group-row-title">${esc(r.title)}${inProgress}</span>
    <span class="group-row-sub">${typeTag(v.type)}${meta ? ` <span>${esc(meta)}</span>` : ""}</span></span>${favs[r.id] ? `<span class="rv-row-star">${ICON.starOn}</span>` : ""}${ICON.chev}</button>`;
}
export function renderRecipeList(root, list, { empty, query = "" }) {
  if (!root.dataset.rvBound) {
    root.dataset.rvBound = "1";
    root.addEventListener("click", (e) => {
      const b = e.target.closest("[data-rv-filter]");
      if (!b) return;
      listType = b.dataset.rvFilter;
      ctx.render();
    });
  }
  if (empty) {
    root.innerHTML = `<div class="rv-empty"><div class="rv-empty-title">עדיין אין מתכונים</div>
      <div class="rv-empty-sub">לחצי על ＋ כדי להוסיף — מטקסט, קישור, צילום או הקלטה.</div></div>`;
    return;
  }
  const prog = loadProgress();
  const favs = loadFavs();
  const hist = loadHistory();
  if (!listPhotosLoaded) { listPhotosLoaded = true; void loadAllPhotos().then(() => ctx.render()); }
  const org = organizeRecipes(list, { query, type: listType, favs, recents: loadRecents(), history: hist });
  const filters = `<div class="segmented rv-filter" role="group" aria-label="סינון">${[["all", "הכל"], ["bake", "אפייה"], ["cook", "בישול"]]
    .map(([k, l]) => `<button type="button" class="${listType === k ? "is-active" : ""}" data-rv-filter="${k}">${l}</button>`).join("")}</div>`;
  const section = (title, rows) => `<div class="rv-sec-title">${title}</div><div class="group-list rv-list">${rows.map((r) => recipeRowHtml(r, prog, favs, hist)).join("")}</div>`;
  let body = "";
  if (!org.all.length) body = `<div class="rv-empty"><div class="rv-empty-title">אין תוצאות</div><div class="rv-empty-sub">${listType !== "all" ? "נסי להחליף סינון או חיפוש." : "נסי חיפוש אחר."}</div></div>`;
  else {
    if (org.sections) {
      if (org.recent.length) body += section("אחרונים", org.recent);
      if (org.favorites.length) body += section(`${ICON.starOn.replace('class="ico"', 'class="ico rv-sec-star"')} מועדפים`, org.favorites);
      body += section(`כל המתכונים <span class="rv-count">${org.all.length}</span>`, org.all);
    } else body += section(`${org.all.length} מתכונים`, org.all);
  }
  root.innerHTML = `${filters}${body}`;
}

/* ============ layer helpers ============ */

function show(name, extra = {}) {
  screen = { name, ...extra };
  if ((name === "view" || name === "cook") && extra.id) touchRecent(extra.id);
  layer.hidden = false;
  document.body.classList.add("rv-open");
  paint();
  layer.scrollTop = 0;
  syncWake();
  renderActive();
}
function closeLayer() {
  closeSourceViewer();
  screen = null;
  layer.hidden = true;
  layer.innerHTML = "";
  document.body.classList.remove("rv-open");
  syncWake();
  renderActive();
  ctx.render();
}
function paint() {
  if (!screen) return;
  captureEdit();
  const fn = { view: paintView, input: paintInput, review: paintReview, cook: paintCook }[screen.name];
  layer.className = `rv-layer rv-layer--${screen.name}`;
  layer.innerHTML = fn();
  if (screen.name === "cook") updateTimerDom();
  if (screen.name === "view") restoreGallery();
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
      return `<span class="rv-chip">${amt ? `<b>${esc(amt)}</b> ` : ""}${esc(ing.name)}</span>`;
    })
    .join("");
}
const SCALE_PRESETS = [[0.5, "½"], [1, "×1"], [2, "×2"], [3, "×3"]];
/** One always-visible "הכפלת כמות" card: ½ / ×1 / ×2 / ×3 / custom, plus pan size (baking) or servings. */
function scalerHtml(id, v2) {
  const t = targetFor(id, v2);
  const f = scaleFactor(v2, t);
  const isOne = Math.abs(f - 1) < 0.01;
  const fx = isOne ? "כמו במתכון המקורי" : `×${fmtNum(Math.round(f * 100) / 100)}`;
  const isPreset = SCALE_PRESETS.some(([x]) => Math.abs(x - f) < 0.001);
  const custom = screen?.customScale || (!isPreset && !!t.factor);
  const chips = SCALE_PRESETS.map(([x, l]) => `<button type="button" class="rv-chipbtn ${!custom && Math.abs(x - f) < 0.001 ? "is-active" : ""}" data-act="factor" data-f="${x}">${l}</button>`).join("")
    + `<button type="button" class="rv-chipbtn ${custom ? "is-active" : ""}" data-act="factor-custom">אחר</button>`;
  const customRow = custom
    ? `<label class="rv-dim rv-scale-custom"><span>כפל ב־</span><input class="input" type="number" inputmode="decimal" min="0.1" max="20" step="0.1" data-sc-factor value="${esc(fmtNum(f))}"><span>(למשל 1.5)</span></label>`
    : "";
  let extra = "";
  if (v2.type === "bake" && v2.pan) {
    const p = t.pan || v2.pan;
    const dims =
      p.shape === "round"
        ? `<label class="rv-dim"><span>קוטר</span><input class="input" type="number" inputmode="decimal" min="8" max="60" data-sc="diameter" value="${esc(p.diameter ?? "")}"><span>ס״מ</span></label>`
        : `<label class="rv-dim"><span>${p.shape === "square" ? "צלע" : "רוחב"}</span><input class="input" type="number" inputmode="decimal" min="8" max="80" data-sc="width" value="${esc(p.width ?? "")}"></label>
           ${p.shape === "square" ? "" : `<span class="rv-x">×</span><label class="rv-dim"><span>אורך</span><input class="input" type="number" inputmode="decimal" min="8" max="80" data-sc="length" value="${esc(p.length ?? "")}"></label>`}<span class="rv-unit">ס״מ</span>`;
    extra = `<div class="rv-scaler-sub">
        <div class="rv-scaler-subhead">או לפי התבנית שלי <span class="rv-muted">(במקור: ${esc(panLabel(v2.pan))})</span></div>
        <div class="segmented rv-seg">${PAN_SHAPES.map((x) => `<button type="button" class="${!t.factor && x.id === p.shape ? "is-active" : ""}" data-sc-shape="${x.id}">${x.label}</button>`).join("")}</div>
        <div class="rv-dims">${dims}</div>
      </div>`;
  } else if (v2.servings) {
    const n = Math.round(v2.servings * f * 100) / 100;
    extra = `<div class="rv-scaler-sub rv-scaler-servs">
        <span class="rv-scaler-subhead">מספר מנות <span class="rv-muted">(במקור ${fmtNum(v2.servings)})</span></span>
        <div class="rv-stepper"><button type="button" class="icon-btn" data-act="serv" data-d="-1" aria-label="פחות">−</button><span class="rv-stepper-n">${fmtNum(n)}</span><button type="button" class="icon-btn" data-act="serv" data-d="1" aria-label="יותר">+</button></div>
      </div>`;
  }
  return `<section class="rv-card rv-scaler" id="rvScaler">
    <div class="rv-scaler-head"><span class="section-label">הכפלת כמות</span><span class="rv-factor">${fx}</span></div>
    <div class="rv-chiprow" role="group" aria-label="הכפלת כמות">${chips}</div>
    ${customRow}
    ${extra}
    ${!isOne ? '<div class="rv-scaler-foot"><button type="button" class="link-btn" data-act="scale-reset">חזרה לכמות המקורית</button></div>' : ""}
  </section>`;
}
/* ---- photo gallery at the top of the recipe page ---- */
const galIdx = new Map(); // recipe id → currently shown slide
function heroHtml(id, ph, type) {
  const g = ph.gallery || [];
  if (!g.length) {
    return `<button type="button" class="rv-hero-wrap rv-hero-empty rv-hero-empty--${type}" data-act="gal-add-page" aria-label="הוספת תמונות">${ICON.camera}<span>הוספת תמונות למתכון</span></button>`;
  }
  const cur = Math.min(galIdx.get(id) || 0, g.length - 1);
  return `<div class="rv-gallery" data-gal="${esc(id)}">
    <div class="rv-gal-track" data-gal-track>
      ${g.map((src, i) => `<button type="button" class="rv-gal-slide" data-act="gallery-open" data-i="${i}" aria-label="תמונה ${i + 1} מתוך ${g.length}"><img src="${src}" alt="" draggable="false"></button>`).join("")}
    </div>
    ${g.length > 1 ? `<div class="rv-gal-dots" aria-hidden="true">${g.map((_, i) => `<span class="${i === cur ? "is-on" : ""}" data-dot="${i}"></span>`).join("")}</div>
      <span class="rv-gal-count" data-gal-count>${cur + 1}/${g.length}</span>` : ""}
    <div class="rv-gal-bar">
      ${cur > 0 ? `<button type="button" class="rv-gal-pill" data-act="gal-main" data-i="${cur}">קבע כראשית</button>` : ""}
      ${g.length < MAX_GALLERY ? `<label class="rv-gal-pill rv-gal-addbtn">${ICON.camera}<span>הוספה</span><input type="file" accept="image/*" multiple data-gal-add hidden></label>` : ""}
      <button type="button" class="rv-gal-pill rv-gal-delbtn" data-act="gal-del" data-i="${cur}" aria-label="מחיקת התמונה">${ICON.trash}</button>
    </div>
  </div>`;
}
function galleryIndexOf(track) {
  const w = track.clientWidth || 1;
  return Math.max(0, Math.min(track.children.length - 1, Math.round(Math.abs(track.scrollLeft) / w)));
}
document.addEventListener("scroll", (e) => {
  const track = e.target;
  if (!track?.dataset || !("galTrack" in track.dataset)) return;
  const wrap = track.closest("[data-gal]");
  const i = galleryIndexOf(track);
  galIdx.set(wrap.dataset.gal, i);
  wrap.querySelectorAll("[data-dot]").forEach((d) => d.classList.toggle("is-on", Number(d.dataset.dot) === i));
  const c = wrap.querySelector("[data-gal-count]");
  if (c) c.textContent = `${i + 1}/${track.children.length}`;
  clearTimeout(track._t);
  track._t = setTimeout(() => {
    // refresh the action buttons (set as main / delete act on the shown photo) without repainting the page
    if (screen?.name === "view" && screen.id === wrap.dataset.gal) {
      const fresh = document.createElement("div");
      fresh.innerHTML = heroHtml(screen.id, photosCached(screen.id) || { gallery: [] }, "cook");
      const bar = wrap.querySelector(".rv-gal-bar"), nb = fresh.querySelector(".rv-gal-bar");
      if (bar && nb) bar.replaceWith(nb);
    }
  }, 220);
}, true);
/** restore the slide after a repaint */
function restoreGallery() {
  const wrap = layer?.querySelector("[data-gal]");
  if (!wrap) return;
  const track = wrap.querySelector("[data-gal-track]");
  const i = galIdx.get(wrap.dataset.gal) || 0;
  if (i && track) track.scrollLeft = (getComputedStyle(track).direction === "rtl" ? -1 : 1) * i * track.clientWidth;
}
async function addGalleryPhotos(id, files, inDraft) {
  const target = inDraft ? draft?.photos : await loadPhotos(id);
  if (!target) return;
  const g = [...(target.gallery || [])];
  let bad = 0;
  for (const f of [...files].slice(0, Math.max(0, MAX_GALLERY - g.length))) {
    try { g.push(await downscale(f, 1400, 0.8)); } catch { bad++; }
  }
  if (inDraft) { draft.photos = { ...draft.photos, gallery: g, dirty: true }; }
  else { const ok = await savePhotos(id, { ...target, gallery: g }); if (!ok) ctx.toast("לא הצלחתי לשמור את התמונות."); }
  if (bad) ctx.toast("לא הצלחתי לקרוא תמונה אחת.");
}
async function saveGallery(id, g, inDraft) {
  if (inDraft) { syncReview(); draft.photos = { ...draft.photos, gallery: g, dirty: true }; return; }
  const cur = await loadPhotos(id);
  const ok = await savePhotos(id, { ...cur, gallery: g });
  if (!ok) ctx.toast("לא הצלחתי לשמור את התמונות.");
}
const inReview = () => screen?.name === "review";
function galleryOf() { return (inReview() ? draft?.photos?.gallery : photosCached(screen?.id)?.gallery) || []; }

/* ---- fullscreen photo viewer (swipe between photos) ---- */
let pvEl = null;
function openPhotoViewer(id, list, i, editable) {
  closePhotoViewer();
  if (!list.length) return;
  const st = { i: Math.min(Math.max(i, 0), list.length - 1), list };
  pvEl = document.createElement("div");
  pvEl.className = "rv-viewer rv-pviewer";
  pvEl.setAttribute("dir", "rtl");
  pvEl.setAttribute("role", "dialog");
  const draw = () => {
    pvEl.innerHTML = `<div class="rv-viewer-bar">
        <button type="button" class="rv-viewer-btn" data-pv="close">${ICON.close}<span>סגירה</span></button>
        <span class="rv-viewer-count">${st.list.length > 1 ? `${st.i + 1} / ${st.list.length}` : ""}</span>
        <span class="rv-viewer-spacer"></span>
      </div>
      <div class="rv-pv-track" data-pv-track>${st.list.map((src) => `<div class="rv-pv-slide"><img src="${src}" alt="" draggable="false"></div>`).join("")}</div>
      ${editable ? `<div class="rv-viewer-foot rv-pv-foot">
        ${st.i > 0 ? `<button type="button" class="rv-viewer-btn" data-pv="main">קבע כראשית</button>` : '<span class="rv-pv-main-lbl">התמונה הראשית</span>'}
        <button type="button" class="rv-viewer-btn" data-pv="del">${ICON.trash}<span>מחיקה</span></button></div>` : ""}`;
    const tr = pvEl.querySelector("[data-pv-track]");
    requestAnimationFrame(() => { tr.scrollLeft = (getComputedStyle(tr).direction === "rtl" ? -1 : 1) * st.i * tr.clientWidth; });
    tr.addEventListener("scroll", () => {
      const n = galleryIndexOf(tr);
      if (n === st.i) return;
      st.i = n;
      const c = pvEl.querySelector(".rv-viewer-count");
      if (c && st.list.length > 1) c.textContent = `${n + 1} / ${st.list.length}`;
      clearTimeout(tr._t);
      tr._t = setTimeout(() => { const y = tr.scrollLeft; const keep = st.i; draw(); void y; void keep; }, 260);
    }, { passive: true });
  };
  pvEl.addEventListener("click", (e) => {
    const a = e.target.closest("[data-pv]")?.dataset.pv;
    if (a === "close") closePhotoViewer();
    else if (a === "main" || a === "del") {
      const idx = st.i;
      closePhotoViewer();
      void galleryAction(a === "main" ? "gal-main" : "gal-del", idx, editable === "edit");
    }
  });
  draw();
  document.body.appendChild(pvEl);
  void id;
}
function closePhotoViewer() { pvEl?.remove(); pvEl = null; }

async function galleryAction(act, i, fromEdit) {
  const id = fromEdit ? null : screen?.id;
  const g = [...((fromEdit ? draft?.photos?.gallery : photosCached(screen?.id)?.gallery) || [])];
  if (i < 0 || i >= g.length) return;
  if (act === "gal-del") {
    const yes = await askConfirm({ title: "למחוק את התמונה?", text: "התמונה תוסר מהמתכון. אי אפשר לבטל.", ok: "מחיקה", danger: true });
    if (!yes) return;
    g.splice(i, 1);
  } else if (act === "gal-main") {
    g.splice(0, 0, ...g.splice(i, 1));
  } else if (act === "gal-move") {
    return;
  }
  if (!fromEdit) galIdx.set(id, act === "gal-main" ? 0 : Math.min(i, Math.max(0, g.length - 1)));
  await saveGallery(id, g, fromEdit);
  paint();
  restoreGallery();
  listPhotosLoaded = false;
}

/** photos live in IndexedDB; loaded after the first paint, then the page repaints */
function photosFor(id) {
  const ph = photosCached(id);
  if (!ph) void loadPhotos(id).then(() => { if (screen?.name === "view" && screen.id === id && !screen.edit) { const y = layer.scrollTop; paint(); layer.scrollTop = y; } });
  return ph || { source: [], cover: "", gallery: [] };
}
function sourceButtonHtml(pages) {
  return `<button type="button" class="rv-source" data-act="source-view" data-i="0">
      <img src="${pages[0]}" alt=""><span class="rv-source-text"><b>המקור</b><span>${pages.length > 1 ? `${pages.length} דפים — ` : ""}לבדיקה מול המצרכים</span></span>${ICON.chev ?? ""}</button>`;
}
/** a step's sentence with the (scaled) amounts written right after each ingredient name */
function stepBlockHtml(rec, v2, s, n, f, ri = -1) {
  const { html, rest } = inlineAmounts(v2, s, f, v2.type === "bake");
  const tm = stepTimerOf(s, v2.type);
  const t = tm ? [...timers.values()].find((x) => x.recipeId === rec.id && x.key === `step:${s.id}`) : null;
  const timerRow = tm
    ? `<div class="rv-step-autotimer ${t?.done ? "is-done" : ""}">
        <span class="rv-chip rv-chip--timer">${ICON.timer}${esc(kindLabel(tm.kind))} ${esc(fmtMin(tm.minutes))}</span>
        ${t ? `<span class="rv-pill-time" data-timer-left="${t.id}">${t.done ? "הסתיים" : fmtClock(timerLeftMs(t))}</span><button type="button" class="btn btn--secondary btn--sm" data-act="timer-cancel" data-id="${t.id}">${t.done ? "סגירה" : "עצירה"}</button>`
          : `<button type="button" class="btn btn--sm rv-autotimer-btn" data-act="timer-start" data-step="${esc(s.id)}">${ICON.timer}<span>הפעלת טיימר</span></button>`}
      </div>` : "";
  return `<li class="rv-step"><div class="rv-step-main"><div class="rv-step-text rv-tap" data-act="step-edit" data-i="${ri}" role="button" aria-label="עריכת השלב">${html}</div>
      ${rest ? `<div class="rv-chips">${rest}</div>` : ""}${timerRow}</div></li>`;
}
function prevNoteHtml(id) {
  const e = latestNote(historyOf(id));
  if (!e) return "";
  return `<div class="rv-prevnote"><b>מהפעם הקודמת (${esc(fmtDateHe(e.at))}):</b> ${esc(e.note)}</div>`;
}
function logTabHtml(rec) {
  const list = historyOf(rec.id);
  const sum = historySummary(list);
  const head = list.length
    ? `<div class="rv-card rv-log-sum"><div><b>${sum.count === 1 ? "בוצע פעם אחת" : `בוצע ${sum.count} פעמים`}</b><span>אחרונה: ${esc(fmtDateHe(sum.last))}${sum.good ? ` · ${sum.good} יצאו מעולה` : ""}</span></div></div>`
    : `<div class="rv-card rv-log-sum"><div><b>עדיין אין תיעוד</b><span>בסוף הכנה אשאל איך יצא — ואפשר גם להוסיף ידנית.</span></div></div>`;
  return `${head}
    <button type="button" class="btn btn--secondary rv-log-add" data-act="log-add">+ תיעוד הכנה</button>
    <div class="group-list rv-log">${list.map((e) => `<div class="rv-log-row">
        <div class="rv-log-top"><b>${esc(fmtDateHe(e.at))}</b>${e.result ? `<span class="rv-result rv-result--${e.result}">${esc(RESULT_LABEL[e.result])}</span>` : ""}
          <button type="button" class="icon-btn rv-del" data-act="log-del" data-id="${esc(e.id)}" aria-label="מחיקת רישום">${ICON.close}</button></div>
        ${e.note ? `<div class="rv-log-note"><span>לשיפור / הערות</span>${esc(e.note)}</div>` : ""}</div>`).join("")}</div>`;
}
function paintView() {
  const rec = findRec(screen.id);
  if (!rec) return "";
  const vm = viewModel(rec);
  const v2 = vm.v2;
  const f = scaleFactor(v2, targetFor(rec.id, v2));
  const prog = loadProgress()[rec.id];
  const ph = photosFor(rec.id);
  const tab = screen.tab || "ing";
  const hist = historyOf(rec.id);
  const sum = historySummary(hist);
  const fav = !!loadFavs()[rec.id];
  const groups = [];
  v2.ingredients.forEach((ing, ri) => {
    let g = groups.find((x) => x.name === ing.group);
    if (!g) groups.push((g = { name: ing.group, items: [] }));
    g.items.push({ ing, ri });
  });
  const edit = screen.edit || null;
  const realSteps = v2.steps.filter((x) => !x.heading).length;
  const meta = [v2.ovenTemp ? `תנור ${fmtNum(v2.ovenTemp)}°` : "", realSteps ? `${realSteps} שלבים` : "", sum.count ? `בוצע ${sum.count === 1 ? "פעם אחת" : `${sum.count} פעמים`}` : ""].filter(Boolean).join(" · ");
  const hero = heroHtml(rec.id, ph, v2.type);
  const tabs = [["ing", "חומרים"], ["steps", "שלבים"], ["log", sum.count ? `יומן · ${sum.count}` : "יומן"]];
  let content = "";
  if (tab === "ing") {
    const newGroup = edit?.kind === "ing" && edit.i < 0 ? edit.group ?? "" : null;
    if (newGroup !== null && !groups.some((g) => g.name === newGroup)) groups.push({ name: newGroup, items: [] });
    content = groups.length ? groups.map((g) => `${g.name ? `<div class="rv-group-name">${esc(g.name)}</div>` : ""}<div class="group-list rv-ings">${g.items
      .map(({ ing: i, ri }) => (edit?.kind === "ing" && edit.i === ri
        ? ingEditorHtml(edit, ri, v2)
        : `<div class="rv-ing rv-tap" data-act="ing-edit" data-i="${ri}" role="button" aria-label="עריכת מצרך"><span class="rv-ing-amt">${esc(gramsText(i, f) || (i.toTaste ? "לפי הטעם" : ""))}</span><span class="rv-ing-name">${esc(i.name)}${i.note ? `<small class="rv-ing-note">${esc(i.note)}</small>` : ""}</span></div>`))
      .join("")}${newGroup === g.name ? ingEditorHtml(edit, -1, v2) : ""}</div>
      ${newGroup === g.name ? "" : `<button type="button" class="link-btn rv-add-inline" data-act="ing-new" data-g="${esc(g.name)}">+ הוספת מצרך${g.name ? ` ל${esc(g.name)}` : ""}</button>`}`).join("") : `<div class="rv-muted">אין מצרכים.</div><button type="button" class="link-btn rv-add-inline" data-act="ing-new" data-g="">+ הוספת מצרך</button>`;
    if (String(rec.notes ?? "").trim()) content += `<div class="section-label">הערות</div><div class="rv-card rv-notes">${esc(rec.notes)}</div>`;
  } else if (tab === "steps") {
    const newStep = edit?.kind === "step" && edit.i < 0;
    const vis = v2.steps.map((st) => vm.stepIdx.get(st.id));
    const rows = v2.steps.map((st, n) => {
      const ri = vis[n];
      if (edit?.kind === "step" && edit.i === ri) return `<li class="rv-step-ed">${stepEditorHtml(edit, ri, vis[n - 1], vis[n + 1])}</li>`;
      if (st.heading) return `<li class="rv-step-heading rv-tap" data-act="step-edit" data-i="${ri}" role="button" aria-label="עריכת כותרת">${esc(st.text)}</li>`;
      return stepBlockHtml(rec, v2, st, n + 1, f, ri);
    }).join("");
    const tidyBanner = vm.report.changed
      ? `<div class="rv-banner rv-tidy-banner"><span>במתכון הזה יש שורות מצרכים או כותרות בתוך השלבים. כאן הם מוצגים מסודרים — אפשר לשמור את הסידור.</span>
          <button type="button" class="btn btn--secondary btn--sm" data-act="tidy">סידור מחדש</button></div>` : "";
    content = `${tidyBanner}${prevNoteHtml(rec.id)}${rows || newStep ? `<ol class="rv-steps">${rows}${newStep ? `<li class="rv-step-ed">${stepEditorHtml(edit, -1)}</li>` : ""}</ol>` : '<div class="rv-muted">אין שלבים.</div>'}
      ${newStep ? "" : `<div class="rv-add-row"><button type="button" class="link-btn rv-add-inline" data-act="step-new" data-h="0">+ הוספת שלב</button><button type="button" class="link-btn rv-add-inline" data-act="step-new" data-h="1">+ הוספת כותרת</button></div>`}`;
  } else content = logTabHtml(rec);
  return `<header class="rv-bar rv-bar--over">
      <button type="button" class="rv-back" data-act="close">${ICON.back}<span>מתכונים</span></button>
      <span class="rv-bar-actions">
        <button type="button" class="icon-btn rv-fav ${fav ? "is-on" : ""}" data-act="fav" aria-pressed="${fav}" aria-label="${fav ? "הסרה ממועדפים" : "הוספה למועדפים"}">${fav ? ICON.starOn : ICON.star}</button>
        <button type="button" class="link-btn rv-edit-btn" data-act="edit">${ICON.pencil}<span>עריכה מלאה</span></button>
      </span>
    </header>
    ${hero}
    <div class="rv-body rv-body--page">
      ${edit?.kind === "title"
        ? `<div class="rv-ed rv-ed--title" data-ed="title:"><input class="input rv-title-input" data-ef="title" maxlength="120" value="${esc(edit.vals.title)}" aria-label="שם המתכון">
            <div class="rv-ed-line rv-ed-actions"><button type="button" class="btn btn--secondary btn--sm" data-act="ed-cancel">ביטול</button><button type="button" class="btn btn--sm" data-act="ed-save">שמירה</button></div></div>`
        : `<h1 class="rv-title rv-tap" data-act="title-edit" role="button" aria-label="עריכת שם המתכון">${esc(rec.title)}<span class="rv-title-pen">${ICON.pencil}</span></h1>`}
      <div class="rv-meta">${typeTag(v2.type)}${meta ? `<span>${esc(meta)}</span>` : ""}</div>
      ${scalerHtml(rec.id, v2)}
      ${ph.source.length ? sourceButtonHtml(ph.source) : ""}
      <div class="segmented rv-tabs" role="tablist">${tabs.map(([k, l]) => `<button type="button" role="tab" aria-selected="${tab === k}" class="${tab === k ? "is-active" : ""}" data-act="tab" data-t="${k}">${l}</button>`).join("")}</div>
      <div class="rv-tabbody">${content}</div>
      <div class="rv-foot-links">
        <button type="button" class="link-btn" data-act="tidy">סידור מחדש של השלבים</button>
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

async function downscale(file, max = 1600, q = 0.82) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => { const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", q);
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
      // show confirmed AND in-flight words in the box right away (on phones most words stay "interim" until a pause)
      const shown = liveDisplay(s.live.base, s.live.raw, interim);
      s.text = shown;
      s.interim = interim;
      const ta = layer.querySelector('[data-in="text"]');
      if (ta) { ta.value = shown; ta.scrollTop = ta.scrollHeight; }
      layer.querySelector('[data-act="parse"]')?.toggleAttribute("disabled", !shown.trim());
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
    openReview({
      ...out, banner: "", transcript: s.kind === "voice" ? data.text || s.text : undefined,
      // keep the photographed pages with the recipe (stored in IndexedDB on save)
      photos: s.kind === "photo" ? { source: [...s.images], cover: "", gallery: [], loaded: true, dirty: true } : undefined,
    });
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
  const mine = { ...d, v2: JSON.parse(JSON.stringify(d.v2)) };
  if (!mine.photos) mine.photos = { source: [], cover: "", gallery: [], loaded: !mine.id, dirty: false };
  draft = mine;
  show("review");
  if (mine.id && !mine.photos.loaded) {
    void loadPhotos(mine.id).then((p) => {
      if (draft !== mine || mine.photos.loaded) return;
      mine.photos = { ...p, loaded: true, dirty: false };
      if (screen?.name === "review") { syncReview(); const y = layer.scrollTop; paint(); layer.scrollTop = y; }
    });
  }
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
    ing.note = row.querySelector('[data-f="note"]')?.value.trim() ?? ing.note ?? "";
    ing.toTaste = row.querySelector('[data-f="taste"]').checked;
  });
  layer.querySelectorAll("[data-step]").forEach((row) => {
    const s = v.steps.find((x) => x.id === row.dataset.step);
    if (!s) return;
    s.text = row.querySelector('[data-f="text"]').value.trim();
    s.heading = !!row.querySelector('[data-f="heading"]')?.checked;
    const mins = n(row.querySelector('[data-f="mins"]').value);
    s.timer = mins ? { minutes: mins, kind: row.querySelector('[data-f="kind"]').value || "cooking" } : null;
  });
}
function photoBlockHtml(d) {
  const ph = d.photos;
  const g = ph.gallery || [];
  return `<div class="section-label rv-sec">תמונות המתכון <span class="rv-count">${g.length ? g.length : ""}</span></div>
    <div class="rv-gal-edit">
      ${g.map((src, i) => `<div class="rv-gal-item ${i === 0 ? "is-main" : ""}">
          <img src="${src}" alt="תמונה ${i + 1}" data-act="gallery-open" data-i="${i}" data-edit="1">
          ${i === 0 ? '<span class="rv-gal-main-tag">ראשית</span>' : ""}
          <div class="rv-gal-tools">
            ${i > 0 ? `<button type="button" class="icon-btn" data-act="gal-move" data-d="-1" data-i="${i}" aria-label="הזזה">${ICON.chevR}</button><button type="button" class="link-btn" data-act="gal-main" data-i="${i}">קבע כראשית</button>` : ""}
            ${i < g.length - 1 ? `<button type="button" class="icon-btn" data-act="gal-move" data-d="1" data-i="${i}" aria-label="הזזה">${ICON.chevL}</button>` : ""}
            <button type="button" class="icon-btn rv-del" data-act="gal-del" data-i="${i}" aria-label="מחיקת תמונה">${ICON.close}</button>
          </div></div>`).join("")}
      ${g.length < MAX_GALLERY ? `<div class="rv-gal-add">
          <label class="btn btn--secondary btn--sm">${ICON.camera}<span>צילום</span><input type="file" accept="image/*" capture="environment" data-rf-photo hidden></label>
          <label class="btn btn--secondary btn--sm"><span>מהגלריה</span><input type="file" accept="image/*" multiple data-rf-photo hidden></label>
        </div>` : ""}
    </div>
    ${!g.length ? `<div class="rv-hint">${ph.loaded ? "אפשר להוסיף כמה תמונות — הראשונה מוצגת כתמונה הראשית." : "טוענת…"}</div>` : ""}
    ${ph.source.length ? `<div class="rv-source-edit">${sourceButtonHtml(ph.source)}<button type="button" class="link-btn link-btn--danger" data-act="source-remove">הסרת תמונות המקור</button></div>` : ""}`;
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
      ${photoBlockHtml(d)}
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
            <input class="input input--sm rv-grow" data-f="note" value="${esc(i.note || "")}" placeholder="הערה (קצוץ, כתוש…)" aria-label="הערה">
            <input class="input input--sm rv-grow" data-f="group" value="${esc(i.group)}" placeholder="קבוצה (לבצק, לקרם…)" aria-label="קבוצה">
          </div>
          <div class="rv-edit-line rv-edit-line--tools">
            <label class="rv-taste"><input type="checkbox" data-f="taste" ${i.toTaste ? "checked" : ""}><span>לפי הטעם</span></label>
            <button type="button" class="icon-btn rv-mv" data-act="ing-mv" data-d="-1" data-id="${esc(i.id)}" aria-label="הזזה למעלה">${ICON.up}</button>
            <button type="button" class="icon-btn rv-mv" data-act="ing-mv" data-d="1" data-id="${esc(i.id)}" aria-label="הזזה למטה">${ICON.down}</button>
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
          </div>
          <div class="rv-edit-line rv-edit-line--tools">
            <label class="rv-taste"><input type="checkbox" data-f="heading" ${s.heading ? "checked" : ""}><span>כותרת (לא שלב)</span></label>
            <span class="rv-grow"></span>
            <button type="button" class="icon-btn rv-mv" data-act="step-mv" data-d="-1" data-id="${esc(s.id)}" aria-label="הזזה למעלה">${ICON.up}</button>
            <button type="button" class="icon-btn rv-mv" data-act="step-mv" data-d="1" data-id="${esc(s.id)}" aria-label="הזזה למטה">${ICON.down}</button>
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
      ${d.id ? `<button type="button" class="btn btn--secondary rv-delete-recipe" data-act="delete-recipe">${ICON.trash}<span>מחיקת המתכון כולו</span></button>` : ""}
      ${v.source.url ? `<div class="rv-hint rv-src">מקור: <a href="${esc(v.source.url)}" target="_blank" rel="noopener" dir="ltr">${esc(v.source.url.replace(/^https?:\/\//, "").slice(0, 60))}</a></div>` : ""}
    </div>
    <div class="rv-cta"><button type="button" class="btn rv-cta-main" data-act="review-save">שמירת מתכון</button></div>`;
}
async function saveReview() {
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
    if (s.heading) { s.timer = null; s.refs = []; }
    else if (!s.timer) s.timer = detectTimer(s.text, v.type);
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
  if (d.photos?.loaded && d.photos.dirty) {
    const okPhotos = await savePhotos(rec.id, d.photos);
    if (!okPhotos) ctx.toast("המתכון נשמר, אבל לא הצלחתי לשמור את התמונות.");
  }
  draft = null;
  ctx.toast(existing ? "המתכון עודכן." : "המתכון נשמר.");
  show("view", { id: rec.id });
}

/* ============ inline editing on the recipe page ============
 * Tap the title / an ingredient / a step to edit just that row, with save + cancel. Every save writes the whole
 * recipe through persistV2 (same path as the full editor), so photos, history, favourites, scale and notes are
 * never touched. Indexes refer to the SAVED (raw) lists, not the tidied display lists. */

const editKey = (e) => `${e.kind}:${e.i ?? ""}`;
function captureEdit() {
  const e = screen?.edit;
  if (!e || !layer) return;
  const root = layer.querySelector("[data-ed]");
  if (!root || root.dataset.ed !== editKey(e)) return;
  root.querySelectorAll("[data-ef]").forEach((el) => { e.vals[el.dataset.ef] = el.type === "checkbox" ? el.checked : el.value; });
}
const editDirty = (e) => JSON.stringify(e.vals) !== e.orig;
/** closes an open inline editor if nothing was typed; otherwise asks her to save or cancel first */
function leaveEdit() {
  const e = screen?.edit;
  if (!e) return true;
  captureEdit();
  if (editDirty(e)) { ctx.toast("יש עריכה פתוחה — שמרי או בטלי אותה קודם."); return false; }
  screen.edit = null;
  return true;
}
function amountText(a) { return a == null ? "" : String(Math.round(a * 1000) / 1000); }
function startEdit(act, b) {
  const rec = findRec(screen.id);
  if (!rec) return;
  const next = { "title-edit": "title", "ing-edit": "ing", "ing-new": "ing", "step-edit": "step", "step-new": "step" }[act];
  const i = act.endsWith("-new") ? -1 : Number(b.dataset.i);
  if (screen.edit && editKey(screen.edit) === `${next}:${act === "title-edit" ? "" : i}`) return;
  if (!leaveEdit()) return;
  const vm = viewModel(rec);
  let vals;
  let group = "";
  if (act === "title-edit") vals = { title: rec.title };
  else if (act === "ing-edit") {
    const g = vm.v2.ingredients[i];
    if (!g) return;
    vals = { amount: amountText(g.amount), unit: g.unit, name: g.name, note: g.note || "", group: g.group || "", taste: !!g.toTaste };
  } else if (act === "ing-new") { group = b.dataset.g || ""; vals = { amount: "", unit: "", name: "", note: "", group, taste: false }; }
  else if (act === "step-edit") {
    const st = vm.v2.steps.find((x) => vm.stepIdx.get(x.id) === i);
    if (!st) return;
    vals = { text: st.text, heading: !!st.heading };
  } else vals = { text: "", heading: b.dataset.h === "1" };
  screen.edit = { kind: next, i: act === "title-edit" ? undefined : i, group, vals, orig: JSON.stringify(vals) };
  if (act === "ing-new" || act === "step-new") screen.tab = act === "ing-new" ? "ing" : "steps";
  const y = layer.scrollTop;
  paint();
  layer.scrollTop = y;
  const first = layer.querySelector("[data-ed] [data-ef]");
  first?.focus({ preventScroll: true });
  layer.querySelector("[data-ed]")?.scrollIntoView({ block: "center", behavior: "smooth" });
}
/** writes the recipe: mutate(v2) runs on a fresh copy of the SAVED model */
function persistV2(id, mutate, { title, extra } = {}) {
  const rec = findRec(id);
  if (!rec) return null;
  const v = JSON.parse(JSON.stringify(recipeV2(rec)));
  mutate(v);
  const clean = autoLinkRefs(sanitizeV2(v));
  const patch = legacyFieldsFromV2(clean, (title ?? rec.title).trim(), rec.notes ?? "");
  if (!rec.v2 && !rec.legacyBackup) {
    patch.legacyBackup = { mixGroups: rec.mixGroups, bowls: rec.bowls, ingredients: rec.ingredients, steps: rec.steps, extras: rec.extras, savedAt: new Date().toISOString() };
  }
  patch.bowls = [];
  patch.extras = "";
  patch.id = rec.id;
  Object.assign(patch, extra || {});
  const out = ctx.upsertRecipe(ctx.getState(), patch);
  if (out) ctx.persist();
  return out;
}
function parseAmountInput(t) {
  const x = cleanLine(String(t ?? ""));
  if (!x) return { ok: true, v: null };
  const p = parseIngredientLine(`${x} x`);
  return p && p.amount != null && p.amount >= 0 ? { ok: true, v: p.amount } : { ok: false, v: null };
}
function saveEdit() {
  const s = screen;
  captureEdit();
  const e = s?.edit;
  if (!e) return;
  const id = s.id;
  const v = e.vals;
  let ok = false;
  if (e.kind === "title") {
    const t = cleanLine(v.title);
    if (!t) { ctx.toast("חסר שם למתכון."); return; }
    ok = !!persistV2(id, () => {}, { title: t });
  } else if (e.kind === "ing") {
    const name = cleanLine(v.name);
    const am = parseAmountInput(v.amount);
    if (!name) { ctx.toast("חסר שם מצרך."); return; }
    if (!am.ok) { ctx.toast("הכמות לא ברורה — מספר, שבר (½) או ריק."); return; }
    const obj = { name, amount: am.v, unit: v.unit || "", note: cleanLine(v.note), group: cleanLine(v.group), toTaste: !!v.taste };
    ok = !!persistV2(id, (m) => {
      if (e.i < 0 || !m.ingredients[e.i]) {
        let at = m.ingredients.length;
        for (let k = m.ingredients.length - 1; k >= 0; k--) if (m.ingredients[k].group === obj.group) { at = k + 1; break; }
        m.ingredients.splice(at, 0, { id: "", ...obj });
      } else Object.assign(m.ingredients[e.i], obj);
    });
  } else {
    let text = String(v.text ?? "").split(/\n+/).map((l) => cleanLine(l)).filter(Boolean).join(" ");
    if (v.heading) text = text.replace(/[:：]\s*$/, "");
    if (!text) { ctx.toast(v.heading ? "חסרה כותרת." : "חסר טקסט לשלב."); return; }
    ok = !!persistV2(id, (m) => {
      const st = m.steps[e.i];
      if (e.i < 0 || !st) { m.steps.push({ id: "", text, heading: !!v.heading, refs: [], timer: v.heading ? null : detectTimer(text, m.type), temp: null }); return; }
      if (st.text !== text || !!st.heading !== !!v.heading) {
        st.text = text;
        st.heading = !!v.heading;
        st.refs = [];
        st.timer = v.heading ? null : detectTimer(text, m.type);
        if (v.heading) st.temp = null;
      }
    });
  }
  if (!ok) { ctx.toast("לא הצלחתי לשמור."); return; }
  s.edit = null;
  const y = layer.scrollTop;
  paint();
  layer.scrollTop = y;
  ctx.toast("נשמר.");
}
function deleteEdit() {
  const s = screen;
  captureEdit();
  const e = s?.edit;
  if (!e || e.i < 0) { if (e) { s.edit = null; paint(); } return; }
  const what = e.kind === "ing" ? "המצרך" : e.vals.heading ? "הכותרת" : "השלב";
  void askConfirm({ title: `למחוק את ${what}?`, text: `${what} יימחק מהמתכון. שאר המתכון לא ישתנה.`, ok: "מחיקה", danger: true }).then((yes) => {
    if (!yes || screen !== s || s.edit !== e) return;
    persistV2(s.id, (m) => { (e.kind === "ing" ? m.ingredients : m.steps).splice(e.i, 1); });
    s.edit = null;
    const y = layer.scrollTop;
    paint();
    layer.scrollTop = y;
  });
}
function moveEdit(to) {
  const s = screen;
  captureEdit();
  const e = s?.edit;
  if (!e || e.i < 0 || !Number.isInteger(to) || to < 0) return;
  persistV2(s.id, (m) => {
    const arr = e.kind === "ing" ? m.ingredients : m.steps;
    if (to >= arr.length) return;
    [arr[e.i], arr[to]] = [arr[to], arr[e.i]];
  });
  e.i = to;
  const y = layer.scrollTop;
  paint();
  layer.scrollTop = y;
}
function ingEditorHtml(e, ri, v2) {
  const v = e.vals;
  const unitOpts = `<option value="">—</option>${[...new Set([...UNITS, v.unit].filter(Boolean))].map((x) => `<option ${x === v.unit ? "selected" : ""}>${esc(x)}</option>`).join("")}`;
  const mv = ri >= 0
    ? `${ri > 0 ? `<button type="button" class="icon-btn rv-mv" data-act="ed-mv" data-to="${ri - 1}" aria-label="הזזה למעלה">${ICON.up}</button>` : ""}${ri < v2.ingredients.length - 1 ? `<button type="button" class="icon-btn rv-mv" data-act="ed-mv" data-to="${ri + 1}" aria-label="הזזה למטה">${ICON.down}</button>` : ""}<button type="button" class="icon-btn rv-del" data-act="ed-del" aria-label="מחיקת מצרך">${ICON.trash}</button>`
    : "";
  return `<div class="rv-ed rv-ed--ing" data-ed="${editKey(e)}">
    <div class="rv-ed-line">
      <input class="input rv-num" data-ef="amount" type="text" inputmode="decimal" value="${esc(v.amount)}" placeholder="כמות" aria-label="כמות">
      <select class="input rv-unit-sel" data-ef="unit" aria-label="יחידה">${unitOpts}</select>
      <input class="input rv-grow" data-ef="name" value="${esc(v.name)}" placeholder="מצרך" aria-label="שם המצרך">
    </div>
    <div class="rv-ed-line">
      <input class="input input--sm rv-grow" data-ef="note" value="${esc(v.note)}" placeholder="הערה (קצוץ, כתוש…)" aria-label="הערה">
      <input class="input input--sm rv-grow" data-ef="group" value="${esc(v.group)}" placeholder="קבוצה" aria-label="קבוצה">
    </div>
    <div class="rv-ed-line rv-ed-tools"><label class="rv-taste"><input type="checkbox" data-ef="taste" ${v.taste ? "checked" : ""}><span>לפי הטעם</span></label>${mv}</div>
    <div class="rv-ed-line rv-ed-actions"><button type="button" class="btn btn--secondary btn--sm" data-act="ed-cancel">ביטול</button><button type="button" class="btn btn--sm" data-act="ed-save">שמירה</button></div>
  </div>`;
}
function stepEditorHtml(e, ri, prevRi, nextRi) {
  const v = e.vals;
  const mv = ri >= 0
    ? `${prevRi != null ? `<button type="button" class="icon-btn rv-mv" data-act="ed-mv" data-to="${prevRi}" aria-label="הזזה למעלה">${ICON.up}</button>` : ""}${nextRi != null ? `<button type="button" class="icon-btn rv-mv" data-act="ed-mv" data-to="${nextRi}" aria-label="הזזה למטה">${ICON.down}</button>` : ""}<button type="button" class="icon-btn rv-del" data-act="ed-del" aria-label="מחיקה">${ICON.trash}</button>`
    : "";
  return `<div class="rv-ed rv-ed--step" data-ed="${editKey(e)}">
    <div class="rv-ed-kind">${v.heading ? "כותרת" : "שלב"}</div>
    <textarea class="textarea" data-ef="text" rows="${v.heading ? 1 : 4}" placeholder="${v.heading ? "למשל: תפיחה שנייה" : "מה עושים בשלב הזה?"}">${esc(v.text)}</textarea>
    <div class="rv-ed-line rv-ed-tools"><button type="button" class="link-btn" data-act="ed-heading">${v.heading ? "הפכי לשלב רגיל" : "הפכי לכותרת"}</button><span class="rv-grow"></span>${mv}</div>
    <div class="rv-ed-line rv-ed-actions"><button type="button" class="btn btn--secondary btn--sm" data-act="ed-cancel">ביטול</button><button type="button" class="btn btn--sm" data-act="ed-save">שמירה</button></div>
  </div>`;
}

/* ============ "סידור מחדש": deterministic clean-up of a saved recipe, with a before/after preview ============ */

const clip = (t, n = 70) => (String(t).length > n ? `${String(t).slice(0, n)}…` : String(t));
function askTidy(raw, after, report) {
  const TAG = { removed: "יוסר", label: "יוסר — תווית", group: "יוסר — כותרת מצרכים", ingredient: "יוסר — שורת מצרך", moved: "יעבור למצרכים", heading: "יהפוך לכותרת", fixed: "ינוקה" };
  const before = raw.steps.map((st) => {
    const k = report.byId[st.id];
    return `<li class="${k ? `is-${k}` : ""}"><span class="rv-tidy-t">${esc(clip(st.text))}</span>${k ? `<span class="rv-tidy-tag">${TAG[k] || ""}</span>` : ""}</li>`;
  }).join("");
  let n = 0;
  const afterSteps = after.steps.map((st) => (st.heading
    ? `<li class="is-h">${esc(clip(st.text))}</li>`
    : `<li><span class="rv-tidy-n">${++n}</span><span class="rv-tidy-t">${esc(clip(st.text))}</span></li>`)).join("");
  const fixedIng = report.fixed.filter((x) => /←/.test(x));
  const moved = after.ingredients.length - raw.ingredients.length;
  const removed = report.removed.length;
  const summary = [removed ? `${removed} שורות יוסרו מהשלבים` : "", report.headings.length ? `${report.headings.length} יהפכו לכותרות` : "", moved > 0 ? `${moved} מצרכים יתווספו לרשימה` : "", fixedIng.length ? "תוקן שם מצרך" : ""].filter(Boolean).join(" · ");
  return new Promise((resolve) => {
    const el = document.createElement("div");
    el.className = "rv-confirm rv-tidy";
    el.setAttribute("dir", "rtl");
    el.setAttribute("role", "dialog");
    el.innerHTML = `<div class="rv-confirm-card rv-tidy-card"><h3>סידור מחדש של המתכון</h3>
      <p>${esc(summary || "ניקוי קל")}. התמונות, היומן, המועדפים וההערות לא משתנים, והגרסה הקודמת נשמרת במכשיר.</p>
      <div class="rv-tidy-scroll">
        <div class="rv-tidy-col"><div class="rv-tidy-h">לפני · ${raw.steps.length} רשומות</div><ul class="rv-tidy-list">${before}</ul></div>
        <div class="rv-tidy-col rv-tidy-col--after"><div class="rv-tidy-h">אחרי · ${n} שלבים</div><ol class="rv-tidy-list rv-tidy-list--after">${afterSteps}</ol>
          ${moved > 0 ? `<div class="rv-tidy-h rv-tidy-h2">יתווספו למצרכים</div><ul class="rv-tidy-list">${report.moved.map((m) => `<li>${esc(clip(m))}</li>`).join("")}</ul>` : ""}
          ${fixedIng.length ? `<div class="rv-tidy-h rv-tidy-h2">תיקון מצרכים</div><ul class="rv-tidy-list">${fixedIng.map((m) => `<li>${esc(clip(m))}</li>`).join("")}</ul>` : ""}</div>
      </div>
      <div class="rv-confirm-btns"><button type="button" class="btn btn--secondary" data-c="no">ביטול</button><button type="button" class="btn" data-c="yes">החלפה בגרסה המסודרת</button></div></div>`;
    const done = (v) => { el.remove(); resolve(v); };
    el.addEventListener("click", (e) => { const c = e.target.closest("[data-c]")?.dataset.c; if (c) done(c === "yes"); else if (e.target === el) done(false); });
    document.body.appendChild(el);
    el.querySelector('[data-c="no"]').focus();
  });
}
async function tidyRecipe(id) {
  const rec = findRec(id);
  if (!rec) return;
  if (screen?.edit && !leaveEdit()) return;
  const raw = recipeV2(rec);
  const { v2: after, report } = cleanV2(raw, { moveLoose: true });
  if (!report.changed) { ctx.toast("אין מה לסדר — השלבים כבר נקיים."); return; }
  if (!(await askTidy(raw, after, report))) return;
  const out = persistV2(id, (v) => {
    const c = cleanV2(v, { moveLoose: true }).v2;
    v.ingredients = c.ingredients;
    v.steps = c.steps;
  }, { extra: { tidyBackup: { ingredients: raw.ingredients, steps: raw.steps, savedAt: new Date().toISOString() } } });
  if (!out) { ctx.toast("לא הצלחתי לשמור את הסידור."); return; }
  const p = progressOf(id);
  if (p.phase === "steps") patchProgress(id, { step: Math.min(p.step || 0, Math.max(0, cookV2(out).steps.length - 1)) });
  ctx.toast("סודר. הגרסה הקודמת נשמרה במכשיר.");
  if (screen?.name === "view" && screen.id === id) { screen.tab = "steps"; paint(); }
}

/* ============ making it now ============ */

function progressOf(id) {
  return loadProgress()[id] || {};
}
function patchProgress(id, patch) {
  const all = loadProgress();
  all[id] = { ...(all[id] || {}), ...patch, updatedAt: Date.now() };
  saveProgress(all);
  renderActive();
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
  ensureTick();
}
/** keep the screen on while cooking (cook screen open) or while any timer is running */
function wantWake() {
  return document.visibilityState === "visible" && (screen?.name === "cook" || [...timers.values()].some((t) => !t.done && !t.ack));
}
async function syncWake() {
  try {
    if (!wantWake()) { wakeLock?.release?.(); wakeLock = null; return; }
    if (!("wakeLock" in navigator) || wakeLock) return;
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener?.("release", () => { wakeLock = null; });
  } catch { wakeLock = null; }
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
    const words = [ing.name, ...ing.name.split(/\s+/).filter((w) => w.length >= 3)];
    let found = null;
    for (const w of words) { found = findWord(html, esc(w)); if (found) break; }
    const hit = found ? html.slice(found.at, found.end) : "";
    const at = found ? found.at : -1;
    // "2 כוסות קמח" already states a quantity in the text → don't repeat it inline; show the scaled amount as a chip instead
    const quantified = at >= 0 && /[\d½¼¾⅓⅔]/.test(html.slice(Math.max(0, at - 14), at));
    if (hit && amt && !quantified) {
      // amount goes BEFORE the name; a Hebrew prefix glued to the name (את החמאה → את 400 גרם החמאה) stays with the name, "ו" (and) stays in front
      let pre = html.slice(found.start, found.at);
      let lead = "";
      if (pre.startsWith("ו")) { lead = "ו-"; pre = pre.slice(1); }
      html = `${html.slice(0, found.start)}${lead}<span class="rv-in-ing"><span class="rv-in-amt">${esc(amt)}</span> ${pre}${hit}</span>${html.slice(found.end)}`;
    }
    else if (!hit || quantified) rest.push(`<span class="rv-chip">${amt ? `<b>${esc(amt)}</b> ` : ""}${esc(ing.name)}</span>`);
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
  const v2 = cookV2(rec);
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
    body = `${prevNoteHtml(rec.id)}<div class="rv-cook-kicker">לפני שמתחילות</div>
      <h2 class="rv-cook-h">שוקלים ומכינים הכל</h2>
      <div class="rv-cook-sub">${done}/${v2.ingredients.length} מוכנים${Math.abs(f - 1) >= 0.01 ? ` · כמויות לפי ×${fmtNum(Math.round(f * 100) / 100)}` : ""}</div>
      <div class="group-list rv-mise">${v2.ingredients
        .map((i) => {
          const head = i.group !== g ? ((g = i.group), g ? `<div class="rv-group-name rv-group-name--in">${esc(g)}</div>` : "") : "";
          return `${head}<label class="rv-mise-row ${checked.has(i.id) ? "is-done" : ""}"><input type="checkbox" class="rv-check" data-act-change="mise" data-id="${esc(i.id)}" ${checked.has(i.id) ? "checked" : ""}>
            <span class="rv-mise-g">${esc(i.toTaste && i.amount == null ? "לפי הטעם" : gramsText(i, f))}</span><span class="rv-mise-name">${esc(i.name)}${i.note ? `<small class="rv-ing-note">${esc(i.note)}</small>` : ""}</span></label>`;
        })
        .join("")}</div>`;
    nav = `<button type="button" class="btn rv-cta-main" data-act="go" data-to="${v2.ovenTemp ? "preheat" : "steps"}">${done === v2.ingredients.length ? "הכל מוכן" : "ממשיכה"}</button>`;
  } else if (p.phase === "preheat") {
    const ovenIdx = v2.steps.findIndex((s) => s.timer?.kind === "baking" || /אופים|לאפות|מכניסים לתנור/.test(s.text));
    const later = ovenIdx > 1;
    const running = [...timers.values()].some((t) => t.recipeId === rec.id && t.key === "preheat" && !t.done);
    body = `${prevNoteHtml(rec.id)}<div class="rv-cook-kicker">תנור</div>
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
      body = `${i === 0 ? prevNoteHtml(rec.id) : ""}<div class="rv-cook-kicker">שלב ${i + 1} מתוך ${total}</div>
        ${s._sec ? `<div class="rv-cook-sec">${esc(s._sec)}</div>` : ""}
        <div class="rv-progress"><span style="width:${((i + 1) / total) * 100}%"></span></div>
        <p class="rv-cook-step">${html}</p>
        ${rest ? `<div class="rv-chips rv-chips--cook">${rest}</div>` : ""}
        ${s.temp ? `<div class="rv-cook-sub">${fmtNum(s.temp)}°</div>` : ""}
        ${stepTimerOf(s, v2.type) ? `<div class="rv-card rv-step-timer ${t?.done ? "is-done" : ""}">
            <span class="rv-step-timer-ico">${ICON.timer}</span>
            <span class="rv-step-timer-text"><span class="rv-step-timer-kind">${esc(kindLabel(stepTimerOf(s, v2.type).kind))}</span>
            <span class="rv-step-timer-time" ${t && !t.done ? `data-timer-left="${t.id}"` : ""}>${t ? (t.done ? "הסתיים" : fmtClock(t.endsAt - Date.now())) : fmtMin(stepTimerOf(s, v2.type).minutes)}</span></span>
            ${t ? `<button type="button" class="btn btn--secondary btn--sm" data-act="timer-cancel" data-id="${t.id}">${t.done ? "סגירה" : "עצירה"}</button>` : `<button type="button" class="btn btn--sm" data-act="timer-start" data-step="${esc(s.id)}">הפעלה</button>`}
          </div>` : ""}
        ${(screen.addTimer ? `<div class="rv-add-timer"><input class="input input--sm rv-grow" data-tf="label" placeholder="שם (סיר אורז…)" maxlength="30"><input class="input input--sm rv-num" data-tf="mins" type="number" inputmode="numeric" placeholder="דק׳"><button type="button" class="btn btn--sm" data-act="timer-custom">הפעלה</button></div>` : `<button type="button" class="link-btn rv-add-timer-link" data-act="timer-add">+ טיימר נוסף (עם שם)</button>`)}`;
      nav = `<button type="button" class="btn btn--secondary" data-act="step" data-d="-1" ${i === 0 && !bake ? "disabled" : ""}>הקודם</button>
        ${i < total - 1 ? `<button type="button" class="btn rv-cta-main" data-act="step" data-d="1">הבא</button>` : `<button type="button" class="btn rv-cta-main" data-act="finish">סיימתי</button>`}`;
    }
  }
  const drawer = screen.drawer && !bake
    ? `<div class="rv-drawer-backdrop" data-act="drawer"></div><aside class="rv-drawer" aria-label="כל השלבים"><div class="rv-sheet-title">כל השלבים</div>
        <div class="group-list">${v2.steps.map((s, n) => `<button type="button" class="rv-drawer-row ${n === (p.step || 0) ? "is-current" : ""}" data-act="jump" data-i="${n}"><span class="rv-step-n">${n + 1}</span><span class="rv-drawer-text">${esc(s.text)}</span>${stepTimerOf(s, v2.type) ? ICON.timer : ""}</button>`).join("")}</div></aside>`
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

/* ---- timers ----
 * Every timer stores an ABSOLUTE end time (endsAt, ms since epoch) in localStorage. Remaining time is always
 * computed as endsAt − Date.now(), so leaving the recipe, switching apps, locking the phone or reloading never
 * stops or shifts a timer. A timer that ended while the app was away rings as soon as the app is seen again. */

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
  timers.set(id, { id, recipeId, key, label, kind, minutes, endsAt: Date.now() + minutes * 60000, done: false, ack: false });
  persistTimers();
  ensureTick();
  unlockAudio();
  syncWake();
  renderActive();
  return id;
}
function removeTimer(id) {
  timers.delete(id);
  persistTimers();
  syncAlarm();
  syncWake();
  renderActive();
}
function ensureTick() {
  if (tickHandle) return;
  tickHandle = setInterval(tick, 1000);
}
const ringingTimers = () => [...timers.values()].filter((t) => t.done && !t.ack);

function tick() {
  const now = Date.now();
  let changed = false;
  for (const t of timers.values()) {
    if (!t.done && t.endsAt <= now) {
      t.done = true;
      t.ack = false;
      changed = true;
      notifyBackground(t);
    }
  }
  if (changed) {
    persistTimers();
    if (screen?.name === "cook" || (screen?.name === "view" && !screen.edit)) paint();
    syncWake();
  } else updateTimerDom();
  syncAlarm();
  renderActive();
  if (!timers.size) { clearInterval(tickHandle); tickHandle = null; }
}
function updateTimerDom() {
  for (const el of layer?.querySelectorAll("[data-timer-left]") ?? []) {
    const t = timers.get(el.dataset.timerLeft);
    if (t && !t.done) el.textContent = fmtClock(timerLeftMs(t));
  }
}

/* ---- alarm: full-screen, loud, repeating until dismissed ---- */

function syncAlarm() {
  const list = ringingTimers();
  if (!list.length) {
    if (alarmEl && !alarmEl.hidden) { alarmEl.hidden = true; alarmEl.innerHTML = ""; document.body.classList.remove("rv-alarming"); }
    stopRinging();
    return;
  }
  startRinging();
  document.body.classList.add("rv-alarming");
  const now = Date.now();
  const html = `<div class="rv-alarm-card">
      <div class="rv-alarm-bell" aria-hidden="true">${ICON.timer}</div>
      <h2 class="rv-alarm-title">${list.length > 1 ? "הטיימרים הסתיימו" : "הטיימר הסתיים"}</h2>
      <div class="rv-alarm-list">${list
        .map((t) => {
          const rec = findRec(t.recipeId);
          const ago = endedAgoText(t, now);
          return `<div class="rv-alarm-row"><b>${esc(t.label)}</b><span>${esc(rec?.title || "")}${ago ? `${rec ? " · " : ""}הסתיים ${esc(ago)}` : ""}</span></div>`;
        })
        .join("")}</div>
      <button type="button" class="btn rv-alarm-stop" data-alarm="stop">עצירה</button>
      <div class="rv-alarm-more">
        <button type="button" class="btn btn--secondary" data-alarm="snooze">עוד 5 דק׳</button>
        ${findRec(list[0].recipeId) ? '<button type="button" class="btn btn--secondary" data-alarm="open">למתכון</button>' : ""}
      </div>
    </div>`;
  // avoid re-rendering every second (keeps taps reliable): only when the set/lateness text changed
  const sig = list.map((t) => `${t.id}:${endedAgoText(t, now)}`).join("|");
  if (alarmEl.hidden || alarmEl.dataset.sig !== sig) {
    alarmEl.innerHTML = html;
    alarmEl.dataset.sig = sig;
    alarmEl.hidden = false;
  }
}
function onAlarmClick(e) {
  const b = e.target.closest("[data-alarm]");
  if (!b) return;
  const list = ringingTimers();
  const first = list[0];
  const act = b.dataset.alarm;
  if (act === "stop" || act === "snooze" || act === "open") {
    for (const t of list) {
      if (act === "snooze") {
        timers.set(t.id, { ...t, done: false, ack: false, endsAt: Date.now() + 5 * 60000, minutes: 5 });
      } else t.ack = true;
    }
    // dismissed timers are removed (their pill just says "finished"); snoozed ones keep running
    if (act !== "snooze") for (const t of list) timers.delete(t.id);
    persistTimers();
    syncAlarm();
    syncWake();
    renderActive();
    if (screen?.name === "cook") paint();
    if (act === "open" && first) startCook(first.recipeId, false);
  }
}
/** a notification when the page is hidden (works while the app is still alive in the background) */
function notifyBackground(t) {
  if (document.visibilityState === "visible") return;
  if (!("Notification" in window) || Notification.permission !== "granted") return;
  const rec = findRec(t.recipeId);
  const body = `${t.label} — הזמן נגמר${rec ? ` (${rec.title})` : ""}`;
  const opts = { body, tag: `timer-${t.id}`, renotify: true, requireInteraction: true, vibrate: [400, 150, 400, 150, 700], icon: "/icons/icon-192.png", data: { url: "/" } };
  navigator.serviceWorker?.getRegistration?.().then((reg) => {
    if (reg) reg.showNotification("⏰ הטיימר הסתיים", opts);
    else new Notification("⏰ הטיימר הסתיים", opts);
  }).catch(() => { try { new Notification("⏰ הטיימר הסתיים", opts); } catch { /* ignore */ } });
}

/* ---- full-screen viewer for the photographed source pages ---- */
let viewerEl = null;
function openSourceViewer(pages, i = 0) {
  closeSourceViewer();
  const st = { i: Math.min(Math.max(i, 0), pages.length - 1), zoom: false, dock: false };
  viewerEl = document.createElement("div");
  viewerEl.className = "rv-viewer";
  viewerEl.setAttribute("dir", "rtl");
  viewerEl.setAttribute("role", "dialog");
  const draw = () => {
    viewerEl.classList.toggle("is-dock", st.dock);
    viewerEl.classList.toggle("is-zoom", st.zoom);
    document.body.classList.toggle("rv-src-dock", st.dock);
    viewerEl.innerHTML = `<div class="rv-viewer-bar">
        <button type="button" class="rv-viewer-btn" data-v="close">${ICON.close}<span>סגירה</span></button>
        <span class="rv-viewer-count">${pages.length > 1 ? `דף ${st.i + 1} מתוך ${pages.length}` : "המקור"}</span>
        <button type="button" class="rv-viewer-btn" data-v="dock">${st.dock ? "מסך מלא" : "לצד המצרכים"}</button>
      </div>
      <div class="rv-viewer-stage"><img src="${pages[st.i]}" alt="המקור" data-v="zoom"></div>
      <div class="rv-viewer-foot">
        ${pages.length > 1 ? `<button type="button" class="rv-viewer-btn" data-v="next" ${st.i >= pages.length - 1 ? "disabled" : ""}>הדף הבא</button><button type="button" class="rv-viewer-btn" data-v="prev" ${st.i <= 0 ? "disabled" : ""}>הדף הקודם</button>` : ""}
        <span class="rv-viewer-hint">${st.zoom ? "הקישי על התמונה להקטנה" : "הקישי על התמונה להגדלה"}</span>
      </div>`;
  };
  viewerEl.addEventListener("click", (e) => {
    const v = e.target.closest("[data-v]")?.dataset.v;
    if (v === "close") closeSourceViewer();
    else if (v === "zoom") { st.zoom = !st.zoom; draw(); }
    else if (v === "dock") { st.dock = !st.dock; st.zoom = false; draw(); }
    else if (v === "next" && st.i < pages.length - 1) { st.i++; st.zoom = false; draw(); }
    else if (v === "prev" && st.i > 0) { st.i--; st.zoom = false; draw(); }
  });
  draw();
  document.body.appendChild(viewerEl);
}
function closeSourceViewer() {
  viewerEl?.remove();
  viewerEl = null;
  document.body.classList.remove("rv-src-dock");
}

/* ---- in-app confirm dialog (themed, works in screenshots, unlike window.confirm) ---- */
function askConfirm({ title, text, ok = "אישור", cancel = "ביטול", danger = false }) {
  return new Promise((resolve) => {
    const el = document.createElement("div");
    el.className = "rv-confirm";
    el.setAttribute("dir", "rtl");
    el.setAttribute("role", "alertdialog");
    el.innerHTML = `<div class="rv-confirm-card"><h3>${esc(title)}</h3><p>${esc(text)}</p>
      <div class="rv-confirm-btns"><button type="button" class="btn btn--secondary" data-c="no">${esc(cancel)}</button>
      <button type="button" class="btn ${danger ? "rv-btn-danger" : ""}" data-c="yes">${esc(ok)}</button></div></div>`;
    const done = (v) => { el.remove(); resolve(v); };
    el.addEventListener("click", (e) => { const c = e.target.closest("[data-c]")?.dataset.c; if (c) done(c === "yes"); else if (e.target === el) done(false); });
    document.body.appendChild(el);
    el.querySelector('[data-c="no"]').focus();
  });
}
/** "how did it turn out" dialog: date, result, note for next time */
function askHistory({ title, text, ok = "שמירה", cancel = "ביטול" }) {
  return new Promise((resolve) => {
    const el = document.createElement("div");
    el.className = "rv-confirm";
    el.setAttribute("dir", "rtl");
    el.setAttribute("role", "dialog");
    let result = "";
    el.innerHTML = `<div class="rv-confirm-card rv-hist"><h3>${esc(title)}</h3><p>${esc(text)}</p>
      <label class="rv-field rv-field--col"><span>תאריך</span><input class="input" type="date" data-h="date" value="${todayIso()}" max="${todayIso()}"></label>
      <div class="rv-field rv-field--col"><span>איך יצא?</span><div class="rv-chiprow rv-chiprow--3">${RESULTS.map((r) => `<button type="button" class="rv-chipbtn" data-r="${r.id}">${r.label}</button>`).join("")}</div></div>
      <label class="rv-field rv-field--col"><span>לשיפור בפעם הבאה</span><textarea class="textarea" rows="3" data-h="note" placeholder="למשל: פחות סוכר, עוד 5 דקות באפייה"></textarea></label>
      <div class="rv-confirm-btns"><button type="button" class="btn btn--secondary" data-c="no">${esc(cancel)}</button><button type="button" class="btn" data-c="yes">${esc(ok)}</button></div></div>`;
    const done = (v) => { el.remove(); resolve(v); };
    el.addEventListener("click", (e) => {
      const r = e.target.closest("[data-r]");
      if (r) { result = result === r.dataset.r ? "" : r.dataset.r; el.querySelectorAll("[data-r]").forEach((x) => x.classList.toggle("is-active", x.dataset.r === result)); return; }
      const c = e.target.closest("[data-c]")?.dataset.c;
      if (c === "no") done(null);
      else if (c === "yes") done({ at: el.querySelector('[data-h="date"]').value || todayIso(), result, note: el.querySelector('[data-h="note"]').value.trim() });
    });
    document.body.appendChild(el);
  });
}
async function confirmDelete(id) {
  const rec = findRec(id);
  if (!rec) return;
  const yes = await askConfirm({ title: "למחוק את המתכון?", text: `״${rec.title}״ יימחק לגמרי, כולל ההתקדמות והטיימרים שלו. אי אפשר לבטל.`, ok: "מחיקה", danger: true });
  if (!yes) return;
  endCook(id);
  ctx.deleteRecipe(ctx.getState(), rec.id);
  const all = loadProgress(); delete all[rec.id]; saveProgress(all);
  ctx.persist();
  draft = null;
  void deletePhotos(rec.id);
  dropHistory(rec.id);
  ctx.toast("המתכון נמחק.");
  closeLayer();
}

/* ---- active recipe banner (all screens) ---- */

function renderActive() {
  if (!activeEl) return;
  const list = activeRecipes(loadProgress(), recipes()).filter((a) => !(screen?.name === "cook" && screen.id === a.id));
  if (!list.length) {
    activeEl.hidden = true;
    activeEl.innerHTML = "";
    document.body.classList.remove("rv-banner-on");
    return;
  }
  const html = list.slice(0, 3).map(({ id, prog, rec }) => {
    const v2 = cookV2(rec);
    const mine = [...timers.values()].filter((t) => t.recipeId === id && !t.done).sort((a, b) => a.endsAt - b.endsAt);
    const single = mine.length === 1 ? mine[0] : null;
    return `<div class="rv-active-row">
      <button type="button" class="rv-active-main" data-active="open" data-id="${esc(id)}">
        <span class="rv-active-dot" aria-hidden="true"></span>
        <span class="rv-active-text"><b>${esc(rec.title)}</b><span>${esc(stageLabel(prog, v2))}${mine.length > 1 ? ` · ${mine.length} טיימרים` : ""}</span></span>
        ${single ? `<span class="rv-active-timer" dir="ltr">${ICON.timer}<span data-active-left="${esc(single.id)}">${fmtClock(timerLeftMs(single))}</span></span>` : ""}
      </button>
      <button type="button" class="rv-active-x" data-active="end" data-id="${esc(id)}" aria-label="סיום ההכנה">${ICON.close}</button>
    </div>
    ${mine.length > 1 ? `<div class="rv-active-timers">${mine.map((t) => `<button type="button" class="rv-active-chip" data-active="open" data-id="${esc(id)}">${esc(t.label)}<b dir="ltr" data-active-left="${esc(t.id)}">${fmtClock(timerLeftMs(t))}</b></button>`).join("")}</div>` : ""}`;
  }).join("");
  const sig = html.replace(/>\s*\d+:\d\d(?::\d\d)?</g, "><");
  if (activeEl.dataset.sig !== sig || activeEl.hidden) {
    activeEl.innerHTML = html;
    activeEl.dataset.sig = sig;
    activeEl.hidden = false;
    document.body.classList.add("rv-banner-on");
    document.documentElement.style.setProperty("--rv-banner-h", `${activeEl.offsetHeight}px`);
  }
  for (const el of activeEl.querySelectorAll("[data-active-left]")) {
    const t = timers.get(el.dataset.activeLeft);
    if (t) el.textContent = fmtClock(timerLeftMs(t));
  }
}
function onActiveClick(e) {
  const b = e.target.closest("[data-active]");
  if (!b) return;
  const id = b.dataset.id;
  if (b.dataset.active === "open") {
    if (!findRec(id)) return;
    if (screen && screen.name !== "cook") screen = null;
    startCook(id, false);
    return;
  }
  if (b.dataset.active === "end") {
    const rec = findRec(id);
    if (!confirm(`לסיים את ההכנה של ״${rec?.title ?? ""}״? ההתקדמות והטיימרים שלו יימחקו (המתכון עצמו נשאר).`)) return;
    endCook(id);
  }
}
/** leave "in progress": clears step progress and this recipe's timers, keeps the chosen scale */
function endCook(id) {
  const all = loadProgress();
  const target = all[id]?.target;
  all[id] = target ? { target } : {};
  saveProgress(all);
  for (const t of [...timers.values()]) if (t.recipeId === id) timers.delete(t.id);
  persistTimers();
  syncAlarm();
  syncWake();
  renderActive();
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
    case "delete": void confirmDelete(s.id); return;
    case "tab": if (s.edit && !leaveEdit()) return; s.tab = b.dataset.t; paint(); return;
    case "title-edit": case "ing-edit": case "ing-new": case "step-edit": case "step-new": startEdit(act, b); return;
    case "ed-cancel": s.edit = null; paint(); return;
    case "ed-save": saveEdit(); return;
    case "ed-del": deleteEdit(); return;
    case "ed-mv": moveEdit(Number(b.dataset.to)); return;
    case "ed-heading": captureEdit(); s.edit.vals.heading = !s.edit.vals.heading; paint(); layer.querySelector('[data-ef="text"]')?.focus(); return;
    case "tidy": void tidyRecipe(s.id); return;
    case "gal-add-page": {
      const inp = document.createElement("input");
      inp.type = "file"; inp.accept = "image/*"; inp.multiple = true;
      inp.onchange = async () => { if (inp.files?.length) { await addGalleryPhotos(s.id, inp.files, false); paint(); } };
      inp.click();
      return;
    }
    case "gallery-open": {
      const edit = !!b.dataset.edit;
      const list = edit ? (draft?.photos?.gallery || []) : (photosCached(s.id)?.gallery || []);
      openPhotoViewer(s.id, list, Number(b.dataset.i) || 0, edit ? "edit" : screen?.name === "view" ? "view" : false);
      return;
    }
    case "gal-main": case "gal-del": void galleryAction(act, Number(b.dataset.i), screen?.name === "review"); return;
    case "gal-move": {
      const g = [...(draft?.photos?.gallery || [])];
      const i = Number(b.dataset.i), j = i + Number(b.dataset.d);
      syncReview();
      draft.photos = { ...draft.photos, gallery: movePhoto(g, i, j), dirty: true };
      paint();
      return;
    }
    case "fav": { const on = toggleFav(s.id); ctx.toast(on ? "נוסף למועדפים." : "הוסר מהמועדפים."); paint(); return; }
    case "log-add":
      void askHistory({ title: "תיעוד הכנה", text: "מתי הכנת ואיך יצא? אפשר לרשום מה לשפר בפעם הבאה.", ok: "שמירה", cancel: "ביטול" }).then((e) => {
        if (!e) return;
        addHistory(s.id, e);
        paint();
      });
      return;
    case "log-del":
      void askConfirm({ title: "למחוק את הרישום?", text: "הרישום הזה יימחק מהיומן.", ok: "מחיקה", danger: true }).then((yes) => { if (yes) { deleteHistory(s.id, b.dataset.id); paint(); } });
      return;
    case "legacy-kitchen": { const id = s.id; closeLayer(); ctx.openLegacyKitchen(id); return; }
    case "scale-reset": { s.customScale = false; setTarget(s.id, { factor: 1 }); paint(); return; }
    case "factor-custom": s.customScale = true; paint(); layer.querySelector("[data-sc-factor]")?.focus(); return;
    case "serv": {
      const v2 = recipeV2(findRec(s.id));
      const t = targetFor(s.id, v2);
      const n = Math.max(1, Math.round(v2.servings * scaleFactor(v2, t)) + Number(b.dataset.d));
      setTarget(s.id, { servings: n });
      paint();
      return;
    }
    case "factor": s.customScale = false; setTarget(s.id, { factor: Number(b.dataset.f) }); paint(); return;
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
    case "ing-mv": case "step-mv": {
      syncReview();
      const arr = act === "ing-mv" ? draft.v2.ingredients : draft.v2.steps;
      const i = arr.findIndex((x) => x.id === b.dataset.id);
      const j = i + Number(b.dataset.d);
      if (i < 0 || j < 0 || j >= arr.length) return;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      const y = layer.scrollTop;
      paint();
      layer.scrollTop = y;
      layer.querySelector(`[data-act="${act}"][data-id="${b.dataset.id}"][data-d="${b.dataset.d}"]`)?.focus({ preventScroll: true });
      return;
    }
    case "photo-remove": syncReview(); draft.photos = { ...draft.photos, cover: "", gallery: [], dirty: true }; paint(); return;
    case "source-remove":
      void askConfirm({ title: "להסיר את תמונות המקור?", text: "המתכון עצמו לא ישתנה. אי אפשר לשחזר את התמונות אחרי השמירה.", ok: "הסרה", danger: true }).then((yes) => {
        if (!yes || !draft) return;
        syncReview(); draft.photos = { ...draft.photos, source: [], dirty: true }; paint();
      });
      return;
    case "source-view": {
      const pages = screen?.name === "review" ? draft.photos.source : photosCached(s.id)?.source;
      if (pages?.length) openSourceViewer(pages, Number(b.dataset.i) || 0);
      return;
    }
    case "delete-recipe": { const id = draft?.id; if (id) void confirmDelete(id); return; }
    case "ing-del": syncReview(); draft.v2.ingredients = draft.v2.ingredients.filter((i) => i.id !== b.dataset.id); paint(); return;
    case "step-add": syncReview(); draft.v2.steps.push(blankStep()); paint(); layer.querySelector("[data-step]:last-of-type textarea")?.focus(); return;
    case "step-del": syncReview(); draft.v2.steps = draft.v2.steps.filter((x) => x.id !== b.dataset.id); paint(); return;
    case "review-cancel":
      if (!confirm("לצאת בלי לשמור?")) return;
      { const id = draft?.id; draft = null; if (id) show("view", { id }); else closeLayer(); }
      return;
    case "review-save": saveReview(); return;
    case "cook-exit": show("view", { id: s.id }); return;
    case "go": patchProgress(s.id, { phase: b.dataset.to, ...(b.dataset.to === "steps" ? { step: progressOf(s.id).step || 0 } : {}) }); paint(); layer.scrollTop = 0; return;
    case "step": {
      const p = progressOf(s.id);
      const v2 = cookV2(findRec(s.id));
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
      const id = s.id;
      void askHistory({ title: "בתיאבון! איך יצא?", text: "אשמור ביומן של המתכון — תאריך, איך יצא, ומה לשפר בפעם הבאה (אפשר לדלג).", ok: "שמירה ביומן", cancel: "דלגי" }).then((e) => {
        if (e) addHistory(id, e);
        endCook(id);
        show("view", { id, tab: e ? "log" : "ing" });
      });
      return;
    }
    case "preheat-timer": {
      const v2 = cookV2(findRec(s.id));
      addTimer({ recipeId: s.id, key: "preheat", label: `להדליק תנור ${fmtNum(v2.ovenTemp)}°`, minutes: 15, kind: "baking" });
      paint();
      return;
    }
    case "timer-start": {
      const v2 = cookV2(findRec(s.id));
      const st = v2.steps.find((x) => x.id === b.dataset.step);
      const tm = st && stepTimerOf(st, v2.type);
      if (!tm) return;
      const n = v2.steps.indexOf(st) + 1;
      addTimer({ recipeId: s.id, key: `step:${st.id}`, label: `${kindLabel(tm.kind)} · שלב ${n}`, minutes: tm.minutes, kind: tm.kind });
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
      removeTimer(t.id);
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
  if (screen.name === "view" && "scFactor" in el.dataset) {
    const x = Number(el.value);
    if (x > 0 && x <= 20) {
      setTarget(screen.id, { factor: x });
      // update amounts without repainting (keeps the keyboard open)
      clearTimeout(onLayerInput.t);
      onLayerInput.t = setTimeout(() => { const pos = el.selectionStart; const y = layer.scrollTop; paint(); layer.scrollTop = y; const again = layer.querySelector("[data-sc-factor]"); if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch { /* number */ } } }, 500);
    }
    return;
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
  if ("galAdd" in el.dataset) {
    const files = [...(el.files || [])];
    el.value = "";
    if (files.length && screen?.name === "view") { await addGalleryPhotos(screen.id, files, false); paint(); }
    return;
  }
  if ("rfPhoto" in el.dataset) {
    const files = [...(el.files || [])];
    el.value = "";
    if (!files.length || !draft) return;
    syncReview();
    const g = [...(draft.photos.gallery || [])];
    let bad = 0;
    for (const f of files.slice(0, Math.max(0, MAX_GALLERY - g.length))) {
      try { g.push(await downscale(f, 1400, 0.8)); } catch { bad++; }
    }
    draft.photos = { ...draft.photos, gallery: g, dirty: true };
    if (bad) ctx.toast("לא הצלחתי לקרוא תמונה אחת.");
    if (screen?.name === "review") paint();
    return;
  }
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
