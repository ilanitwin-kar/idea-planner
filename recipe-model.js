import { cleanLine, sectionOf, headingOf, looksLikeIngredient, normKey, findWord } from "./lib/recipe-text.js";
/**
 * Structured recipe model (v2), stored on each recipe as `rec.v2`.
 * Old recipes are converted on read (recipeV2) — nothing is deleted; legacy text
 * fields are kept and re-written from v2 on save so older screens keep working.
 */

export const RECIPE_PROGRESS_KEY = "idea-planner:recipe-progress:v1";

export const TIMER_KINDS = [
  { id: "proofing", label: "התפחה" },
  { id: "chilling", label: "קירור" },
  { id: "baking", label: "אפייה" },
  { id: "cooking", label: "בישול" },
  { id: "other", label: "טיימר" },
];
export const PAN_SHAPES = [
  { id: "round", label: "עגולה" },
  { id: "rect", label: "מלבנית" },
  { id: "square", label: "מרובעת" },
];
export const SOURCE_KINDS = ["url", "photo", "voice", "text", "manual"];
export const UNITS = ["גרם", "ק״ג", "מ״ל", "ליטר", "כוס", "כף", "כפית", "יח׳", "ביצים", "קורט", "שקית", "חבילה", "שן", "צרור"];

const uid = (p) => `${p}_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
const num = (v) => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const str = (v, max = 400) => String(v ?? "").trim().slice(0, max);

/* ---------------- amount parsing ---------------- */

const FRACTIONS = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3, "⅛": 0.125 };
const WORD_NUMS = { "חצי": 0.5, "רבע": 0.25, "שליש": 1 / 3, "אחת": 1, "אחד": 1, "שתי": 2, "שני": 2, "שתיים": 2, "שניים": 2, "שלוש": 3, "שלושה": 3, "ארבע": 4, "ארבעה": 4, "חמש": 5, "חמישה": 5, "שש": 6, "שישה": 6 };
const UNIT_ALIASES = [
  [/^(גרם|גר׳|גר'|גר|ג׳|ג'|g|gr)$/i, "גרם"],
  [/^(ק״ג|ק"ג|קג|קילו|kg)$/i, "ק״ג"],
  [/^(מ״ל|מ"ל|מל|ml)$/i, "מ״ל"],
  [/^(ליטר|ל׳|l)$/i, "ליטר"],
  [/^(כוס|כוסות)$/, "כוס"],
  [/^(כף|כפות)$/, "כף"],
  [/^(כפית|כפיות)$/, "כפית"],
  [/^(יחידה|יחידות|יח׳|יח')$/, "יח׳"],
  [/^(ביצה|ביצים)$/, "ביצים"],
  [/^(קורט)$/, "קורט"],
  [/^(שקית|שקיות)$/, "שקית"],
  [/^(חבילה|חבילות)$/, "חבילה"],
  [/^(שן|שיני)$/, "שן"],
  [/^(צרור)$/, "צרור"],
];
export function normUnit(u) {
  const t = str(u, 30);
  if (!t) return "";
  for (const [re, v] of UNIT_ALIASES) if (re.test(t)) return v;
  return t;
}

/** "200 גרם קמח" / "1½ כוסות סוכר" / "מלח לפי הטעם" → ingredient */
export function parseIngredientLine(line, group = "") {
  let t = cleanLine(str(line, 300));
  const ing = { id: uid("i"), name: t, amount: null, unit: "", toTaste: false, group, note: "" };
  if (!t) return null;
  if (/לפי\s*(ה)?טעם/.test(t)) {
    ing.toTaste = true;
    t = t.replace(/\(?\s*לפי\s*(ה)?טעם\s*\)?/, "").trim();
  }
  let amount = null;
  let m;
  if ((m = t.match(/^([½¼¾⅓⅔⅛])\s+(\d+)(?![\d.,/]|\s*[x×])/))) {
    // "½ 2 קורט" — a fraction written before the whole part: read as the mixed number 2½
    amount = Number(m[2]) + FRACTIONS[m[1]];
    t = t.slice(m[0].length).trim();
  } else if ((m = t.match(/^(\d+(?:[.,]\d+)?)?\s*([½¼¾⅓⅔⅛])?(?:\s*-\s*\d+(?:[.,]\d+)?)?\s*/)) && (m[1] || m[2])) {
    amount = (m[1] ? Number(m[1].replace(",", ".")) : 0) + (m[2] ? FRACTIONS[m[2]] : 0);
    t = t.slice(m[0].length);
  } else if ((m = t.match(/^(\d+)\s*\/\s*(\d+)\s*/))) {
    amount = Number(m[1]) / Number(m[2]);
    t = t.slice(m[0].length);
  } else {
    const w = t.split(/\s+/)[0];
    if (WORD_NUMS[w] != null) { amount = WORD_NUMS[w]; t = t.slice(w.length).trim(); }
  }
  if (amount != null) {
    const parts = t.split(/\s+/);
    const u = normUnit(parts[0]);
    if (UNITS.includes(u)) { ing.unit = u; parts.shift(); }
    t = parts.join(" ").replace(/^(של)\s+/, "").trim();
  }
  // "(או 2 כוסות שמן זית)" / ", כתושות" / "בגודל L" are preparation notes, not part of the name
  let note = "";
  const paren = t.match(/\s*\(([^)]*)\)\s*$/);
  if (paren && t.replace(paren[0], "").trim()) { note = paren[1].trim(); t = t.replace(paren[0], "").trim(); }
  const comma = t.match(/^([^,،]+?)\s*[,،]\s*(.+)$/);
  if (comma) { t = comma[1].trim(); note = [comma[2].trim(), note].filter(Boolean).join("; "); }
  if (ing.unit === "ביצים") {
    if (t && !/ביצ/.test(t)) { note = [t, note].filter(Boolean).join("; "); }
    t = "ביצים";
  }
  ing.amount = amount;
  ing.name = t || ing.name;
  ing.note = note.slice(0, 120);
  return ing;
}

/* ---------------- timers / temps in text ---------------- */

export function guessTimerKind(text, type) {
  const t = String(text ?? "");
  if (/תפיח|תופח|להתפיח|התפחה|לתפוח/.test(t)) return "proofing";
  if (/מקרר|לקרר|קירור|צינון|להצטנן|מקפיא/.test(t)) return "chilling";
  if (/תנור|אופים|לאפות|אפייה|להזהיב בתנור/.test(t)) return "baking";
  if (/מבשלים|לבשל|מטגנים|לטגן|רותח|מאדים|צולים במחבת/.test(t)) return "cooking";
  return type === "cook" ? "cooking" : "other";
}
export function detectTimer(text, type) {
  const t = String(text ?? "");
  let m = t.match(/(\d+(?:[.,]\d+)?)\s*(?:-\s*(\d+)\s*)?(דקות|דק׳|דק'|דקה)/);
  let minutes = null;
  if (m) minutes = Number(m[2] || m[1].replace(",", "."));
  else if ((m = t.match(/(\d+(?:[.,]\d+)?|חצי|שעה וחצי)\s*(שעות|שעה)/))) {
    minutes = m[1] === "חצי" ? 30 : Number(String(m[1]).replace(",", ".")) * 60;
  } else if (/שעה וחצי/.test(t)) minutes = 90;
  else if (/חצי שעה/.test(t)) minutes = 30;
  else if (/\bשעה\b|כשעה/.test(t)) minutes = 60;
  if (!minutes) return null;
  return { minutes, kind: guessTimerKind(t, type) };
}
export function detectTemp(text) {
  const m = String(text ?? "").match(/(\d{3})\s*(?:°|מעלות)/);
  return m ? Number(m[1]) : null;
}

/* ---------------- sanitize ---------------- */

export function sanitizeIngredient(x) {
  if (!x || typeof x !== "object") return null;
  const name = str(x.name, 160);
  if (!name) return null;
  return {
    id: str(x.id, 40) || uid("i"),
    name,
    amount: num(x.amount),
    unit: normUnit(x.unit),
    toTaste: !!x.toTaste,
    group: str(x.group, 60),
    note: str(x.note, 120),
  };
}
export function sanitizeStep(x, ingIds) {
  if (!x || typeof x !== "object") return null;
  const text = str(x.text, 2000);
  if (!text) return null;
  if (x.heading) return { id: str(x.id, 40) || uid("s"), text: text.slice(0, 120), refs: [], timer: null, temp: null, heading: true };
  const refs = (Array.isArray(x.refs) ? x.refs : [])
    .map((r) => ({ ing: str(r?.ing, 40), amount: num(r?.amount) }))
    .filter((r) => r.ing && (!ingIds || ingIds.has(r.ing)));
  let timer = null;
  const mins = num(x.timer?.minutes);
  if (mins) timer = { minutes: Math.min(mins, 72 * 60), kind: TIMER_KINDS.some((k) => k.id === x.timer?.kind) ? x.timer.kind : "other" };
  return { id: str(x.id, 40) || uid("s"), text, refs, timer, temp: num(x.temp), heading: false };
}
export function sanitizeV2(v) {
  const o = v && typeof v === "object" ? v : {};
  const ingredients = (Array.isArray(o.ingredients) ? o.ingredients : []).map(sanitizeIngredient).filter(Boolean);
  const ids = new Set(ingredients.map((i) => i.id));
  const steps = (Array.isArray(o.steps) ? o.steps : []).map((s) => sanitizeStep(s, ids)).filter(Boolean);
  const shape = PAN_SHAPES.some((p) => p.id === o.pan?.shape) ? o.pan.shape : "";
  return {
    version: 2,
    type: o.type === "cook" ? "cook" : "bake",
    servings: num(o.servings),
    pan: shape ? { shape, diameter: num(o.pan.diameter), width: num(o.pan.width), length: num(o.pan.length) } : null,
    ingredients,
    steps,
    ovenTemp: num(o.ovenTemp),
    source: { kind: SOURCE_KINDS.includes(o.source?.kind) ? o.source.kind : "manual", url: str(o.source?.url, 600) },
    createdAt: str(o.createdAt, 40) || new Date().toISOString(),
  };
}

/** Link ingredient refs by name when a step has none. */
export function autoLinkRefs(v2) {
  for (const s of v2.steps) {
    if (s.heading || s.refs.length) continue;
    for (const ing of v2.ingredients) {
      const key = ing.name.split(/\s+/).find((w) => w.length >= 3) || ing.name;
      if (key && findWord(s.text, key) && !s.refs.some((r) => r.ing === ing.id)) s.refs.push({ ing: ing.id, amount: null });
    }
  }
  return v2;
}

/* ---------------- legacy → v2 on read ---------------- */

function legacyPan(rec) {
  const size = String(rec.panSize ?? "");
  const rect = size.match(/(\d+(?:\.\d+)?)\s*[x×X*]\s*(\d+(?:\.\d+)?)/);
  if (rect) return { shape: rec.panShape === "square" ? "square" : "rect", diameter: null, width: Number(rect[1]), length: Number(rect[2]) };
  const d = size.match(/(\d+(?:\.\d+)?)/);
  if (d) {
    const n = Number(d[1]);
    if (rec.panShape === "square") return { shape: "square", diameter: null, width: n, length: n };
    return { shape: "round", diameter: n, width: null, length: null };
  }
  return null;
}

export function recipeV2(rec) {
  if (!rec) return null;
  if (rec.v2 && typeof rec.v2 === "object") return sanitizeV2(rec.v2);
  const type = rec.cookKind === "cook" ? "cook" : "bake";
  const ingredients = [];
  const addLines = (text, group) => {
    let g = group;
    for (const line of String(text ?? "").split(/\r?\n/)) {
      const l = line.trim();
      if (!l) continue;
      if (/[:：]$/.test(l) && l.length < 40) { g = l.replace(/[:：]$/, "").trim(); if (/^מצרכים$/.test(g)) g = group; continue; }
      const ing = parseIngredientLine(l, g);
      if (ing) ingredients.push(ing);
    }
  };
  const mixes = (rec.mixGroups ?? []).filter((m) => String(m.items ?? "").trim());
  if (mixes.length) mixes.forEach((m) => addLines(m.items, ""));
  for (const b of rec.bowls ?? []) if (String(b.items ?? "").trim()) addLines(b.items, b.label || "");
  if (!ingredients.length) addLines(rec.ingredients, "");
  if (String(rec.extras ?? "").trim()) addLines(rec.extras, "תוספות");
  const steps = String(rec.steps ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter((s) => s && !/^(אופן\s*(ה)?הכנה|הכנה)[:：]?$/.test(s))
    .map((s) => s.replace(/^\d+\s*[.)\-]\s*/, ""))
    .filter(Boolean)
    .map((text) => ({ id: uid("s"), text, refs: [], timer: detectTimer(text, type), temp: detectTemp(text) }));
  const temp = num(rec.bakeTemp) || num(String(rec.bakeTempCustom ?? "").match(/\d{3}/)?.[0]);
  const v2 = sanitizeV2({
    type,
    servings: num(rec.servings),
    pan: type === "bake" ? legacyPan(rec) : null,
    ingredients,
    steps,
    ovenTemp: temp,
    source: { kind: "manual" },
    createdAt: rec.createdAt || "",
  });
  // deterministic ids for derived (not yet saved) recipes, so progress/timers can refer to them
  v2.ingredients.forEach((i, n) => { i.id = `li${n}`; });
  v2.steps.forEach((st, n) => { st.id = `ls${n}`; });
  return autoLinkRefs(v2);
}

/** Write legacy text fields from v2 so older screens (kitchen view, copy, search) stay correct. */
export function legacyFieldsFromV2(v2, title, notes) {
  const lines = [];
  let g = null;
  for (const ing of v2.ingredients) {
    if (ing.group !== g) { g = ing.group; if (g) lines.push(`${g}:`); }
    lines.push(ingredientText(ing, 1));
  }
  const p = v2.pan;
  return {
    title,
    notes,
    cookKind: v2.type,
    bakeTemp: v2.ovenTemp ? String(Math.round(v2.ovenTemp)) : "",
    panShape: p ? (p.shape === "round" ? "round" : p.shape) : "",
    panSize: p ? (p.shape === "round" ? (p.diameter ? String(p.diameter) : "") : p.width && p.length ? `${p.width}×${p.length}` : "") : "",
    mixGroups: [{ items: lines.join("\n"), tool: "", toolCustom: "" }],
    steps: v2.steps.map((s) => (s.heading ? `${s.text}:` : s.text)).join("\n"),
    servings: v2.servings || undefined,
    createdAt: v2.createdAt,
    source: v2.source,
    v2,
  };
}

/* ---------------- scaling ---------------- */

export function panArea(p) {
  if (!p) return null;
  if (p.shape === "round") return p.diameter ? Math.PI * (p.diameter / 2) ** 2 : null;
  const w = p.width, l = p.shape === "square" ? p.length || p.width : p.length;
  return w && l ? w * l : null;
}
export function panLabel(p) {
  if (!p) return "";
  if (p.shape === "round") return p.diameter ? `עגולה ${fmtNum(p.diameter)} ס״מ` : "תבנית עגולה";
  const l = p.shape === "square" ? p.length || p.width : p.length;
  return p.width && l ? `${p.shape === "square" ? "מרובעת" : "מלבנית"} ${fmtNum(p.width)}×${fmtNum(l)}` : "תבנית";
}
export function scaleFactor(v2, target) {
  if (!target) return 1;
  if (target.factor) return target.factor; // explicit multiplier (½, ×2, ×3, custom) wins
  if (v2.type === "bake" && target.pan) {
    const a = panArea(v2.pan), b = panArea(target.pan);
    return a && b ? b / a : 1;
  }
  if (target.servings && v2.servings) return target.servings / v2.servings;
  return target.factor || 1;
}

/* ---------------- formatting ---------------- */

const NICE = [[0.25, "¼"], [1 / 3, "⅓"], [0.5, "½"], [2 / 3, "⅔"], [0.75, "¾"]];
export function fmtNum(n) {
  if (n == null) return "";
  return String(Math.round(n * 100) / 100);
}
export function fmtAmount(n, unit) {
  if (n == null) return "";
  if (["גרם", "מ״ל"].includes(unit)) {
    const r = n >= 100 ? Math.round(n / 5) * 5 : n >= 10 ? Math.round(n) : Math.round(n * 10) / 10;
    return String(r);
  }
  const whole = Math.floor(n + 0.02);
  const frac = n - whole;
  if (frac < 0.06) return String(whole || fmtNum(n));
  const near = NICE.find(([v]) => Math.abs(frac - v) < 0.06);
  if (near) return whole ? `${whole}${near[1]}` : near[1];
  return fmtNum(Math.round(n * 10) / 10);
}
export function ingredientAmountText(ing, factor = 1) {
  if (ing.amount == null) return ing.toTaste ? "לפי הטעם" : "";
  const n = ing.amount * factor;
  const a = fmtAmount(n, ing.unit);
  const PL = { "כוס": "כוסות", "כף": "כפות", "כפית": "כפיות", "שקית": "שקיות", "חבילה": "חבילות" };
  let unit = ing.unit === "ביצים" ? (/ביצ/.test(ing.name) ? "" : "ביצים") : ing.unit;
  if (n > 1.05 && PL[unit]) unit = PL[unit];
  return [a, unit].filter(Boolean).join(" ");
}
export function ingredientText(ing, factor = 1) {
  const amt = ingredientAmountText(ing, factor);
  if (ing.amount == null) return ing.toTaste ? `${ing.name} (לפי הטעם)` : ing.name;
  return `${amt} ${ing.name}${ing.note ? `, ${ing.note}` : ""}${ing.toTaste ? " (לפי הטעם)" : ""}`.trim();
}

/* ---------------- grams (mise en place) ---------------- */

const DENSITY = [
  [/קמח|עמילן|קורנפלור/, { cup: 140, tbsp: 9, tsp: 3 }],
  [/אבקת סוכר/, { cup: 120, tbsp: 8, tsp: 3 }],
  [/סוכר חום/, { cup: 220, tbsp: 14, tsp: 5 }],
  [/סוכר/, { cup: 200, tbsp: 12.5, tsp: 4 }],
  [/קקאו/, { cup: 100, tbsp: 7, tsp: 2.5 }],
  [/שמן/, { cup: 220, tbsp: 14, tsp: 4.5 }],
  [/חמאה|מרגרינה/, { cup: 225, tbsp: 14, tsp: 5 }],
  [/דבש|סילאן|מייפל/, { cup: 340, tbsp: 21, tsp: 7 }],
  [/שיבולת|קוואקר/, { cup: 90, tbsp: 6, tsp: 2 }],
  [/אגוז|שקד/, { cup: 120, tbsp: 8, tsp: 3 }],
  [/מלח/, { cup: 290, tbsp: 18, tsp: 6 }],
  [/אבקת אפייה|סודה/, { cup: 230, tbsp: 14, tsp: 4.5 }],
  [/שמרים/, { cup: 150, tbsp: 9, tsp: 3 }],
  [/שוקולד צ׳יפס|שוקולד/, { cup: 170, tbsp: 11, tsp: 4 }],
  [/מים|חלב|מיץ|שמנת|יוגורט|רוטב/, { cup: 240, tbsp: 15, tsp: 5 }],
];
const LIQUID_RE = /מים|חלב|מיץ|שמנת|יוגורט|רוטב|שמן|קפה|יין|ציר|מרק/;
const densityFor = (name) => (DENSITY.find(([re]) => re.test(name)) ?? [null, null])[1];
/**
 * Grams for an ingredient, or null when we can't tell. Never guesses: cups/spoons are only converted for
 * ingredients that are in the DENSITY table (no generic fallback), ml only for known liquids.
 * Stored amounts are never touched — this is display only.
 */
export function toGrams(ing, factor = 1) {
  if (ing.amount == null) return null;
  const a = ing.amount * factor;
  switch (ing.unit) {
    case "גרם": return a;
    case "ק״ג": return a * 1000;
    case "מ״ל": return LIQUID_RE.test(ing.name) ? (/שמן/.test(ing.name) ? a * 0.92 : a) : null;
    case "ליטר": return LIQUID_RE.test(ing.name) ? a * 1000 : null;
    case "ביצים": return a * 50;
  }
  if (!ing.unit && /ביצ/.test(ing.name)) return a * 50;
  const d = densityFor(ing.name);
  if (!d) return null;
  if (ing.unit === "כוס") return a * d.cup;
  if (ing.unit === "כף") return a * d.tbsp;
  if (ing.unit === "כפית") return a * d.tsp;
  return null;
}
/** the unit as written, e.g. "1 כוס (≈140 גרם)"; grams are a secondary, approximate hint — omitted when unknown */
export function gramsText(ing, factor = 1) {
  const orig = ingredientAmountText(ing, factor);
  const g = toGrams(ing, factor);
  if (g == null || ing.unit === "גרם" || ing.unit === "ק״ג") return orig;
  const r = g >= 100 ? Math.round(g / 5) * 5 : g >= 10 ? Math.round(g) : Math.round(g * 2) / 2;
  const gt = r >= 1000 ? `${Math.round(r / 10) / 100} ק״ג` : `${r} גרם`;
  return `${orig} (≈${gt})`;
}
export const ingredientAmountWithGrams = gramsText;

/* ---------------- progress ---------------- */

export function loadProgress() {
  try {
    const p = JSON.parse(localStorage.getItem(RECIPE_PROGRESS_KEY) || "{}");
    return p && typeof p === "object" ? p : {};
  } catch {
    return {};
  }
}
export function saveProgress(all) {
  try { localStorage.setItem(RECIPE_PROGRESS_KEY, JSON.stringify(all)); } catch { /* full */ }
}

/* ---------------- local (offline) text parser — fallback when AI is unavailable ---------------- */

export function parseRecipeTextLocal(raw, sourceKind = "text") {
  // WhatsApp / printed paste: "*" bullets, emoji section markers, headings ending with ":", LaTeX fractions
  const lines = String(raw ?? "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let title = "";
  const ingLines = [];
  const stepItems = [];
  const notes = [];
  let section = "";
  let group = "";
  for (let idx = 0; idx < lines.length; idx++) {
    const original = lines[idx];
    const l = cleanLine(original);
    if (!l) continue;
    const bare = l.replace(/[:：]$/, "").trim();
    const sec = sectionOf(original);
    if (sec) { section = sec; group = ""; continue; }
    if (/^הערות[:：]/.test(l)) { notes.push(l.replace(/^הערות[:：]\s*/, "")); continue; }
    if (!title && !section) { title = l.replace(/^כמות[:：].*$/, ""); if (title) continue; }
    if (/^כמות[:：]/.test(l)) continue;
    if (section === "notes") { notes.push(l); continue; }
    if (section === "steps") {
      const h = headingOf(original, lines[idx + 1]);
      if (h) stepItems.push({ heading: true, text: h });
      else stepItems.push({ text: l.replace(/^\d+\s*[.)\-]\s*/, "") });
      continue;
    }
    // ingredient list (explicit section or the part before the steps)
    const h = headingOf(original, "");
    if (h && /[:：]\s*$/.test(l)) { group = h; continue; }
    if (section === "ing") { ingLines.push([l, group]); continue; }
    // no headings at all: guess by shape
    if (/^[\d½¼¾⅓⅔⅛]/.test(l) || /לפי (ה)?טעם/.test(l) || (l.length < 40 && !/[.!]$/.test(l))) ingLines.push([l, group]);
    else { section = "steps"; stepItems.push({ text: l.replace(/^\d+\s*[.)\-]\s*/, "") }); }
    void bare;
  }
  const blob = lines.map((l) => cleanLine(l)).join(" ");
  const bakeHint = /תנור|אופים|לאפות|תבנית|בצק|עוגה|עוגיות|מאפה|לחם|לחמניות/.test(blob);
  const type = bakeHint ? "bake" : "cook";
  const ingredients = ingLines.map(([l, g]) => parseIngredientLine(l, g)).filter(Boolean);
  const steps = stepItems.map((it) => (it.heading
    ? { id: uid("s"), text: it.text, refs: [], timer: null, temp: null, heading: true }
    : { id: uid("s"), text: it.text, refs: [], timer: detectTimer(it.text, type), temp: detectTemp(it.text) }));
  let pan = null;
  const rect = blob.match(/(\d{2})\s*[x×X*]\s*(\d{2})/);
  const dia = blob.match(/(?:קוטר|תבנית עגולה|עגולה)\s*(?:של)?\s*(\d{2})/);
  if (rect) pan = { shape: "rect", width: Number(rect[1]), length: Number(rect[2]) };
  else if (dia) pan = { shape: "round", diameter: Number(dia[1]) };
  const servings = num(blob.match(/(\d+)\s*(?:מנות|סועדים)/)?.[1]);
  const v2 = sanitizeV2({ type, servings, pan: type === "bake" ? pan : null, ingredients, steps, ovenTemp: detectTemp(blob), source: { kind: sourceKind } });
  return { title: cleanLine(title).slice(0, 120), notes: notes.join("\n"), v2: autoLinkRefs(cleanV2(v2, { moveLoose: true }).v2) };
}

/* ---------------- deterministic clean-up of steps / ingredients ---------------- */

/** an ingredient line sitting among the steps — stricter than looksLikeIngredient so "180 מעלות לחמם" stays a step */
function strictIngredient(t) {
  if (!looksLikeIngredient(t)) return false;
  if (/דקות|דקה|שעות|שעה|מעלות|°|שניות/.test(t)) return /^\d+\s*(?:גרם|מ"ל|מל|כוס|כפית|כף)/.test(t);
  const p = parseIngredientLine(t);
  return !!(p && p.amount != null && (p.unit || p.name.split(/\s+/).length <= 3));
}
const isLabelHeading = (t) => /^(אופן\s*(ה)?הכנה|הכנה|הוראות( הכנה)?|מצרכים|רכיבים)$/.test(normKey(t));

/**
 * Steps must only hold instructions. Ingredient-list lines, section labels and group headings that leaked into
 * the steps are removed (or, with moveLoose, ingredient lines that are not in the list yet are moved to it);
 * remaining headings become `heading` entries; bullets / LaTeX are stripped. Never touches amounts of existing
 * ingredients. Returns { v2, report } — report is for the before/after preview.
 */
export function cleanV2(input, { moveLoose = false } = {}) {
  const v2 = sanitizeV2(JSON.parse(JSON.stringify(input)));
  const report = { removed: [], moved: [], headings: [], fixed: [], byId: {}, changed: false };
  // existing ingredient glitches: "2 ביצים" whose name became "בגודל L"
  for (const ing of v2.ingredients) {
    if (ing.unit === "ביצים" && !/ביצ/.test(ing.name)) {
      report.fixed.push(`${ing.name} ← ביצים (הערה: ${ing.name})`);
      ing.note = [ing.name, ing.note].filter(Boolean).join("; ").slice(0, 120);
      ing.name = "ביצים";
    }
    const cleaned = cleanLine(ing.name);
    if (cleaned !== ing.name && cleaned) ing.name = cleaned;
  }
  const groupKeys = new Set(v2.ingredients.map((i) => normKey(i.group)).filter(Boolean));
  const ingKey = (i) => normKey(i.name);
  const hasIng = (parsed) => v2.ingredients.some((i) => ingKey(i) && (ingKey(i) === normKey(parsed.name) || normKey(parsed.name).includes(ingKey(i)) || ingKey(i).includes(normKey(parsed.name))));
  const labelIdx = v2.steps.findIndex((s) => !s.heading && sectionOf(s.text) === "steps");
  const out = [];
  const auto = new Set(); // headings detected from plain text (explicit ones she created are always kept)
  const raw = v2.steps;
  for (let i = 0; i < raw.length; i++) {
    const st = raw[i];
    const before = st.text;
    const mark = (k) => { report.byId[st.id] = k; };
    const t = cleanLine(st.text);
    const inIngPart = labelIdx >= 0 && i < labelIdx; // everything above "אופן הכנה" is the ingredient section
    if (!t) { mark("removed"); report.removed.push(before); continue; }
    if (sectionOf(t) || isLabelHeading(t.replace(/[:：]$/, ""))) { mark("label"); report.removed.push(before); continue; }
    if (inIngPart || (!st.heading && strictIngredient(t))) {
      const h = headingOf(st.text, "");
      if (h && !looksLikeIngredient(t)) { mark("group"); report.removed.push(before); continue; } // group heading of the ingredient part
      const parsed = parseIngredientLine(t);
      if (parsed && looksLikeIngredient(t) && !hasIng(parsed)) {
        if (moveLoose) { v2.ingredients.push({ ...parsed, group: [...out].reverse().find((x) => x.heading)?.text || "" }); mark("moved"); report.moved.push(before); }
        else { mark("ingredient"); report.removed.push(before); }
      } else { mark("ingredient"); report.removed.push(before); }
      continue;
    }
    const heading = st.heading ? t.replace(/[:：]\s*$/, "") : headingOf(st.text, raw[i + 1] && !raw[i + 1].heading ? raw[i + 1].text : "");
    if (heading) {
      if (groupKeys.has(normKey(heading)) && labelIdx < 0 && out.every((x) => x.heading)) { mark("group"); report.removed.push(before); continue; }
      out.push({ ...st, text: heading.slice(0, 120), heading: true, refs: [], timer: null, temp: null });
      if (!st.heading) { auto.add(st.id); mark("heading"); report.headings.push(heading); }
      continue;
    }
    out.push({ ...st, text: t, heading: false });
    if (t !== before.trim()) { mark("fixed"); report.fixed.push(before); }
  }
  // headings with nothing after them are pointless
  while (out.length && out.at(-1).heading && auto.has(out.at(-1).id)) { const h = out.pop(); report.byId[h.id] = "removed"; report.removed.push(h.text); }
  v2.steps = out;
  report.changed = report.removed.length + report.moved.length + report.headings.length + report.fixed.length > 0;
  return { v2, report };
}

/** AI response (schema in lib/recipe-ai.js) → {title, notes, v2} */
export function fromAiRecipe(r, sourceKind, url = "") {
  const ingredients = (r?.ingredients ?? []).map((i) => ({ ...i }));
  const v2 = sanitizeV2({
    type: r?.type,
    servings: r?.servings,
    pan: r?.type === "bake" ? r?.pan : null,
    ovenTemp: r?.ovenTemp,
    ingredients,
    steps: (r?.steps ?? []).map((s) => ({ ...s, id: "" })),
    source: { kind: sourceKind, url },
  });
  // make ingredient ids globally unique, keep refs pointing to them
  const map = {};
  for (const ing of v2.ingredients) { const nid = uid("i"); map[ing.id] = nid; ing.id = nid; }
  for (const s of v2.steps) s.refs = s.refs.map((x) => ({ ...x, ing: map[x.ing] || x.ing })).filter((x) => v2.ingredients.some((i) => i.id === x.ing));
  return { title: cleanLine(String(r?.title ?? "")).slice(0, 120), notes: String(r?.notes ?? ""), v2: autoLinkRefs(cleanV2(v2, { moveLoose: true }).v2) };
}


/* ---------------- kitchen timers & active recipe (pure helpers) ---------------- */

/** ms left on a stored timer, computed from its absolute end time (survives reloads / backgrounding) */
export function timerLeftMs(t, now = Date.now()) {
  return Math.max(0, Number(t?.endsAt || 0) - now);
}
/** a timer that reached its end time and has not been dismissed yet */
export function isRinging(t, now = Date.now()) {
  return !!t && !t.ack && (t.done || Number(t.endsAt || 0) <= now);
}
/** human "ended N min ago" for timers that finished while the app was closed/in background */
export function endedAgoText(t, now = Date.now()) {
  const ms = now - Number(t?.endsAt || 0);
  if (ms < 20000) return "";
  const m = Math.round(ms / 60000);
  if (m < 1) return "לפני רגע";
  if (m < 60) return `לפני ${m} דק׳`;
  const h = Math.floor(m / 60);
  return `לפני ${h} ש׳${m % 60 ? ` ${m % 60} דק׳` : ""}`;
}
/** stage label of an in-progress recipe for the banner */
export function stageLabel(prog, v2) {
  if (!prog?.phase) return "";
  if (prog.phase === "mise") return "הכנת מצרכים";
  if (prog.phase === "preheat") return "חימום תנור";
  const total = v2?.steps?.length || 0;
  return `שלב ${Math.min((prog.step || 0) + 1, Math.max(total, 1))}/${total}`;
}
/** in-progress recipes (started, not finished), newest first */
export function activeRecipes(progressAll, recipes) {
  return Object.entries(progressAll || {})
    .filter(([id, p]) => p && p.phase && recipes.some((r) => r.id === id))
    .sort((a, b) => (b[1].updatedAt || 0) - (a[1].updatedAt || 0))
    .map(([id, p]) => ({ id, prog: p, rec: recipes.find((r) => r.id === id) }));
}

/* ---------------- cook history, favorites, recents (separate localStorage keys; recipes blob untouched) ---------------- */

export const HISTORY_KEY = "idea-planner:recipe-history:v1";
export const FAVS_KEY = "idea-planner:recipe-favs:v1";
export const RECENT_KEY = "idea-planner:recipe-recent:v1";
export const RESULTS = [
  { id: "great", label: "יצא מעולה" },
  { id: "ok", label: "סביר" },
  { id: "bad", label: "לא יצא" },
];

function readJson(key, fallback) {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(key) || "null");
    return v && typeof v === "object" ? v : fallback;
  } catch { return fallback; }
}
function writeJson(key, v) {
  try { globalThis.localStorage?.setItem(key, JSON.stringify(v)); return true; } catch { return false; }
}

/** history: { [recipeId]: [{ id, at: "YYYY-MM-DD", result, note }] } newest first */
export function loadHistory() { return readJson(HISTORY_KEY, {}); }
export function historyOf(id, all = loadHistory()) {
  return (Array.isArray(all[id]) ? all[id] : []).filter((e) => e && e.id && e.at);
}
export function addHistory(id, entry, all = loadHistory()) {
  const e = {
    id: entry.id || uid("h"),
    at: /^\d{4}-\d{2}-\d{2}$/.test(entry.at || "") ? entry.at : todayIso(),
    result: RESULTS.some((r) => r.id === entry.result) ? entry.result : "",
    note: str(entry.note, 1000),
  };
  const list = [e, ...historyOf(id, all)].sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
  all[id] = list;
  writeJson(HISTORY_KEY, all);
  return e;
}
export function deleteHistory(id, entryId, all = loadHistory()) {
  all[id] = historyOf(id, all).filter((e) => e.id !== entryId);
  if (!all[id].length) delete all[id];
  writeJson(HISTORY_KEY, all);
}
export function dropHistory(id) {
  const all = loadHistory();
  if (all[id]) { delete all[id]; writeJson(HISTORY_KEY, all); }
}
export function todayIso(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function fmtDateHe(iso) {
  const [y, m, d] = String(iso).split("-").map(Number);
  return y ? `${d}.${m}.${String(y).slice(2)}` : "";
}
/** newest entry that has a note for improvement */
export function latestNote(entries) {
  return entries.find((e) => e.note && e.note.trim()) || null;
}
export function historySummary(entries) {
  return { count: entries.length, last: entries[0]?.at || "", good: entries.filter((e) => e.result === "great").length };
}

export function loadFavs() { return readJson(FAVS_KEY, {}); }
export function isFav(id, all = loadFavs()) { return !!all[id]; }
export function toggleFav(id) {
  const all = loadFavs();
  if (all[id]) delete all[id]; else all[id] = Date.now();
  writeJson(FAVS_KEY, all);
  return !!all[id];
}
export function touchRecent(id) {
  const all = readJson(RECENT_KEY, {});
  all[id] = Date.now();
  const keep = Object.entries(all).sort((a, b) => b[1] - a[1]).slice(0, 30);
  writeJson(RECENT_KEY, Object.fromEntries(keep));
}
export function loadRecents() { return readJson(RECENT_KEY, {}); }

/** list view model: filter by type, then (when not searching/filtering) "recent" and "favorites" quick sections */
export function organizeRecipes(recipes, { query = "", type = "all", favs = {}, recents = {}, history = {} } = {}) {
  const withType = recipes.map((r) => ({ r, type: recipeV2(r)?.type || "bake" }));
  const list = withType.filter((x) => type === "all" || x.type === type).map((x) => x.r);
  const plain = !String(query).trim() && type === "all";
  const lastCooked = (id) => (history[id]?.[0]?.at ? Date.parse(history[id][0].at) : 0);
  const stamp = (id) => Math.max(recents[id] || 0, lastCooked(id));
  const recent = plain ? list.filter((r) => stamp(r.id) > 0).sort((a, b) => stamp(b.id) - stamp(a.id)).slice(0, 3) : [];
  const favorites = plain ? list.filter((r) => favs[r.id]) : [];
  return { all: list, recent, favorites, sections: plain && (recent.length > 0 || favorites.length > 0) };
}

/** a step's timer: the saved one, or one detected from a duration written in the text ("20 דקות") */
export function stepTimerOf(step, type) {
  return step?.timer || detectTimer(step?.text || "", type) || null;
}
