/** תכנון צהריים שבועי — מנות, מלאי בית, מתכונים */

export const LUNCH_PLANNER_STORAGE_KEY = "idea-planner:lunch-planner:v1";

export const LUNCH_STOCK_CATEGORIES = ["carbs", "proteins", "vegetables", "extras"];

export const LUNCH_STOCK_LABELS = {
  carbs: "פחמימות בבית",
  proteins: "חלבונים בבית",
  vegetables: "ירקות בבית",
  extras: "נוספים בבית",
};

export const RECIPE_PAN_SHAPES = [
  { id: "round", label: "עגול" },
  { id: "square", label: "מרובע" },
  { id: "rect", label: "מלבן" },
];

export const RECIPE_BAKE_MODES = [
  { id: "turbo", label: "טורבו" },
  { id: "topbottom", label: "חום עליון תחתון" },
  { id: "grill", label: "גריל" },
];

export const RECIPE_MIX_TOOLS = [
  { id: "mixer", label: "מיקסר" },
  { id: "processor", label: "מעבד מזון" },
  { id: "whisk", label: "מטרפה ידנית" },
];

export const RECIPE_BOWL_KINDS = [
  { id: "wet", label: "רטובים" },
  { id: "dry", label: "יבשים" },
];

export const RECIPE_VESSELS = [
  { id: "pot", label: "סיר" },
  { id: "pan", label: "מחבת" },
];

export const RECIPE_HEAT_SOURCES = [
  { id: "gas", label: "גז" },
  { id: "induction", label: "אינדוקציה" },
  { id: "electric", label: "חשמל" },
];

export const RECIPE_COVERS = [
  { id: "covered", label: "מכוסה" },
  { id: "open", label: "גלוי" },
  { id: "half", label: "חצי מכוסה" },
];

export function recipeBakeTempOptions() {
  const out = [];
  for (let t = 50; t <= 300; t += 5) out.push(String(t));
  return out;
}

export function pickRecipeChoice(id, custom, list) {
  const c = String(custom ?? "").trim();
  if (c) return c;
  return list.find((x) => x.id === id)?.label ?? "";
}

export function emptyMixGroup() {
  return { items: "", tool: "", toolCustom: "" };
}

export function emptyBowl(n) {
  return { label: `קערה ${n}`, kind: n === 1 ? "wet" : n === 2 ? "dry" : "", kindCustom: "", items: "" };
}

function sanitizeMixGroup(g) {
  if (!g || typeof g !== "object") return emptyMixGroup();
  const tool = RECIPE_MIX_TOOLS.some((x) => x.id === g.tool) ? g.tool : "";
  return {
    items: String(g.items ?? "").trim(),
    tool,
    toolCustom: String(g.toolCustom ?? "").trim().slice(0, 120),
  };
}

function sanitizeBowl(g, n) {
  const base = emptyBowl(n);
  if (!g || typeof g !== "object") return base;
  const kind = RECIPE_BOWL_KINDS.some((x) => x.id === g.kind) ? g.kind : "";
  const label = String(g.label ?? "").trim().slice(0, 40);
  return {
    label: label || base.label,
    kind,
    kindCustom: String(g.kindCustom ?? "").trim().slice(0, 80),
    items: String(g.items ?? "").trim(),
  };
}

function sanitizeBakeTemp(raw, custom) {
  const c = String(custom ?? "").trim().slice(0, 12);
  const t = String(raw ?? "").trim();
  const n = Number(t);
  const ok = Number.isFinite(n) && n >= 50 && n <= 300;
  return {
    bakeTemp: ok ? String(Math.round(n)) : "",
    bakeTempCustom: c,
  };
}

export function flattenRecipeIngredients(rec) {
  const parts = [];
  for (const g of rec.mixGroups ?? []) {
    const h = mixGroupHeading(g);
    if (h) parts.push(h);
    if (g.items) parts.push(g.items);
  }
  for (const b of rec.bowls ?? []) {
    if (!String(b.items ?? "").trim()) continue;
    const kind = pickRecipeChoice(b.kind, b.kindCustom, RECIPE_BOWL_KINDS);
    const head = [b.label, kind].filter(Boolean).join(" · ");
    if (head) parts.push(head);
    parts.push(b.items);
  }
  if (rec.extras) {
    parts.push("תוספות", rec.extras);
  }
  return parts.join("\n").trim();
}

export function mixGroupHeading(g) {
  const tool = RECIPE_MIX_TOOLS.find((x) => x.id === g?.tool)?.label ?? "";
  const custom = String(g?.toolCustom ?? "").trim();
  const parts = [];
  if (tool) parts.push(tool);
  if (custom && custom !== tool) parts.push(custom);
  return parts.join(" · ") || "מצרכים";
}

export function recipeCookHeadline(rec) {
  if (!rec) return "";
  if (rec.cookKind === "cook") {
    const bits = [];
    const vessel = pickRecipeChoice(rec.vessel, rec.vesselCustom, RECIPE_VESSELS);
    if (vessel) bits.push(vessel);
    const heat = pickRecipeChoice(rec.heatSource, rec.heatSourceCustom, RECIPE_HEAT_SOURCES);
    if (heat) bits.push(heat);
    const cover = pickRecipeChoice(rec.cover, rec.coverCustom, RECIPE_COVERS);
    if (cover) bits.push(cover);
    const time = String(rec.cookTime ?? "").trim();
    if (time) bits.push(time);
    return bits.join(" · ");
  }
  const bits = [];
  const shape = pickRecipeChoice(rec.panShape, rec.panShapeCustom, RECIPE_PAN_SHAPES);
  const size = String(rec.panSize ?? "").trim();
  if (shape || size) bits.push([shape, size].filter(Boolean).join(" "));
  const temp = String(rec.bakeTempCustom || rec.bakeTemp || "").trim();
  if (temp) bits.push(`${temp}°`);
  const mode = pickRecipeChoice(rec.bakeMode, rec.bakeModeCustom, RECIPE_BAKE_MODES);
  if (mode) bits.push(mode);
  const time = String(rec.bakeTime ?? "").trim();
  if (time) bits.push(time);
  return bits.join(" · ");
}

export function recipeBakeHeadline(rec) {
  return recipeCookHeadline(rec);
}

export function recipeIngredientSections(rec) {
  const sections = [];
  const groups = rec.mixGroups ?? [];
  const bowls = rec.bowls ?? [];
  const hasStruct =
    groups.some((g) => g.items || g.tool || g.toolCustom) ||
    bowls.some((b) => b.items || b.kind || b.kindCustom) ||
    String(rec.extras ?? "").trim();
  if (hasStruct) {
    groups.forEach((g, i) => {
      const lines = kitchenRecipeLines(g.items);
      if (!lines.length) return;
      sections.push({
        key: `mix:${i}`,
        heading: mixGroupHeading(g),
        lines,
      });
    });
    bowls.forEach((b, i) => {
      const lines = kitchenRecipeLines(b.items);
      if (!lines.length) return;
      const kind = pickRecipeChoice(b.kind, b.kindCustom, RECIPE_BOWL_KINDS);
      sections.push({
        key: `bowl:${i}`,
        heading: [b.label || `קערה ${i + 1}`, kind].filter(Boolean).join(" · "),
        lines,
      });
    });
    const extras = kitchenRecipeLines(rec.extras);
    if (extras.length) sections.push({ key: "extras", heading: "תוספות", lines: extras });
    return sections;
  }
  const legacy = kitchenRecipeLines(rec.ingredients);
  if (legacy.length) sections.push({ key: "ing", heading: "מצרכים", lines: legacy });
  return sections;
}

function emptyStock() {
  return { carbs: [], proteins: [], vegetables: [], extras: [] };
}

function filterStockItems(arr) {
  return Array.isArray(arr) ? arr.filter((x) => x && typeof x === "object" && x.id && x.name) : [];
}

export function listStockCategories(state) {
  const builtIn = LUNCH_STOCK_CATEGORIES.map((id) => ({
    id,
    label: LUNCH_STOCK_LABELS[id],
    builtIn: true,
  }));
  const custom = (state.stockCategories ?? [])
    .filter((c) => c?.id && c?.label && !LUNCH_STOCK_CATEGORIES.includes(c.id))
    .map((c) => ({ id: c.id, label: String(c.label).trim(), builtIn: false }));
  return [...builtIn, ...custom];
}

export function stockCategoryIds(state) {
  return listStockCategories(state).map((c) => c.id);
}

export function stockCategoryLabel(state, catId) {
  if (LUNCH_STOCK_LABELS[catId]) return LUNCH_STOCK_LABELS[catId];
  const c = state.stockCategories?.find((x) => x.id === catId);
  return c?.label ?? catId;
}

function isValidStockCategory(state, category) {
  return stockCategoryIds(state).includes(category);
}

export function addStockCategory(state, labelRaw) {
  const label = String(labelRaw ?? "").trim();
  if (!label) return null;
  const norm = label.toLocaleLowerCase("he");
  for (const id of stockCategoryIds(state)) {
    if (stockCategoryLabel(state, id).toLocaleLowerCase("he") === norm) {
      return { id, created: false };
    }
  }
  const id = `cat_${Date.now().toString(16)}_${Math.random().toString(16).slice(2, 8)}`;
  if (!state.stockCategories) state.stockCategories = [];
  state.stockCategories.push({ id, label });
  if (!state.homeStock) state.homeStock = emptyStock();
  if (!state.homeStock[id]) state.homeStock[id] = [];
  return { id, created: true };
}

function normalizeHomeStockFromParsed(parsedHome, stockCategories) {
  const homeStock = emptyStock();
  for (const cat of LUNCH_STOCK_CATEGORIES) {
    homeStock[cat] = filterStockItems(parsedHome?.[cat]);
  }
  for (const c of stockCategories) {
    if (!LUNCH_STOCK_CATEGORIES.includes(c.id)) {
      homeStock[c.id] = filterStockItems(parsedHome?.[c.id]);
    }
  }
  if (parsedHome && typeof parsedHome === "object") {
    for (const key of Object.keys(parsedHome)) {
      if (LUNCH_STOCK_CATEGORIES.includes(key) || homeStock[key]) continue;
      if (!stockCategories.some((c) => c.id === key)) {
        stockCategories.push({ id: key, label: key });
      }
      homeStock[key] = filterStockItems(parsedHome[key]);
    }
  }
  return homeStock;
}

export function loadLunchPlanner() {
  try {
    const raw = localStorage.getItem(LUNCH_PLANNER_STORAGE_KEY);
    if (!raw) {
      return { homeStock: emptyStock(), stockCategories: [], dishes: [], recipes: [], weeks: {} };
    }
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") {
      return { homeStock: emptyStock(), stockCategories: [], dishes: [], recipes: [], weeks: {} };
    }
    const stockCategories = Array.isArray(parsed.stockCategories)
      ? parsed.stockCategories.filter((c) => c?.id && c?.label && !LUNCH_STOCK_CATEGORIES.includes(c.id))
      : [];
    const homeStock = normalizeHomeStockFromParsed(parsed.homeStock, stockCategories);
    return {
      homeStock,
      stockCategories,
      dishes: Array.isArray(parsed.dishes) ? parsed.dishes.filter((d) => d?.id && d?.name) : [],
      recipes: Array.isArray(parsed.recipes)
        ? parsed.recipes.map(sanitizeRecipe).filter(Boolean)
        : [],
      weeks: parsed.weeks && typeof parsed.weeks === "object" ? { ...parsed.weeks } : {},
    };
  } catch {
    return { homeStock: emptyStock(), stockCategories: [], dishes: [], recipes: [], weeks: {} };
  }
}

export function saveLunchPlanner(state) {
  localStorage.setItem(LUNCH_PLANNER_STORAGE_KEY, JSON.stringify(state));
}

/** יום ראשון של השבוע (יום א׳) לפי מפתח yyyy-mm-dd */
export function weekStartKeyFromDateKey(dateKey) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  const day = dt.getDay();
  dt.setDate(dt.getDate() - day);
  const yy = dt.getFullYear();
  const mm = String(dt.getMonth() + 1).padStart(2, "0");
  const dd = String(dt.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

export function addDaysToDateKey(dateKey, deltaDays) {
  const [y, m, d] = dateKey.split("-").map(Number);
  const x = new Date(y, m - 1, d);
  x.setDate(x.getDate() + deltaDays);
  const yy = x.getFullYear();
  const mm = String(x.getMonth() + 1).padStart(2, "0");
  const dd = String(x.getDate()).padStart(2, "0");
  return `${yy}-${mm}-${dd}`;
}

/** שבעת מפתחות התאריך של השבוע (ראשון → שבת) */
export function weekDayKeys(weekStartKey) {
  const keys = [];
  for (let i = 0; i < 7; i++) keys.push(addDaysToDateKey(weekStartKey, i));
  return keys;
}

function ensureWeek(state, weekStartKey) {
  if (!state.weeks[weekStartKey]) state.weeks[weekStartKey] = { days: {} };
  const w = state.weeks[weekStartKey];
  if (!w.days || typeof w.days !== "object") w.days = {};
  return w;
}

export function planEntriesForDay(state, weekStartKey, dateKey) {
  const w = state.weeks[weekStartKey];
  const arr = w?.days?.[dateKey];
  return Array.isArray(arr) ? arr : [];
}

function sanitizeRecipe(r) {
  if (!r || typeof r !== "object" || !r.id) return null;
  const title = String(r.title ?? "").trim();
  if (!title) return null;
  let steps = String(r.steps ?? "").trim();
  const body = String(r.body ?? "").trim();
  if (!steps && body) steps = body;
  const importantSteps = Array.isArray(r.importantSteps)
    ? [...new Set(r.importantSteps.map(Number).filter((n) => Number.isInteger(n) && n >= 0))]
    : [];
  const bakeResult = r.bakeResult === "ok" || r.bakeResult === "no" ? r.bakeResult : "";
  const panShape = RECIPE_PAN_SHAPES.some((x) => x.id === r.panShape) ? r.panShape : "";
  const bakeMode = RECIPE_BAKE_MODES.some((x) => x.id === r.bakeMode) ? r.bakeMode : "";
  const temps = sanitizeBakeTemp(r.bakeTemp, r.bakeTempCustom);
  let mixGroups = Array.isArray(r.mixGroups) ? r.mixGroups.map(sanitizeMixGroup) : [];
  let bowls = Array.isArray(r.bowls) ? r.bowls.map((b, i) => sanitizeBowl(b, i + 1)) : [];
  if (!mixGroups.length && String(r.ingredients ?? "").trim()) {
    mixGroups = [sanitizeMixGroup({ items: r.ingredients })];
  }
  if (!bowls.length) bowls = [emptyBowl(1), emptyBowl(2)];
  const extras = String(r.extras ?? "").trim();
  const rec = {
    // Keep any fields we don't know about (e.g. the structured v2 model, createdAt, source)
    // so saving never drops data written by a newer version of the app.
    ...r,
    id: String(r.id),
    title,
    subtitle: String(r.subtitle ?? "").trim().slice(0, 120),
    dishId: r.dishId ? String(r.dishId) : "",
    panShape,
    panShapeCustom: String(r.panShapeCustom ?? "").trim().slice(0, 80),
    panSize: String(r.panSize ?? "").trim().slice(0, 40),
    bakeTemp: temps.bakeTemp,
    bakeTempCustom: temps.bakeTempCustom,
    bakeMode,
    bakeModeCustom: String(r.bakeModeCustom ?? "").trim().slice(0, 80),
    bakeTime: String(r.bakeTime ?? "").trim().slice(0, 40),
    cookKind: r.cookKind === "cook" ? "cook" : "bake",
    vessel: RECIPE_VESSELS.some((x) => x.id === r.vessel) ? r.vessel : "",
    vesselCustom: String(r.vesselCustom ?? "").trim().slice(0, 80),
    heatSource: RECIPE_HEAT_SOURCES.some((x) => x.id === r.heatSource) ? r.heatSource : "",
    heatSourceCustom: String(r.heatSourceCustom ?? "").trim().slice(0, 80),
    cover: RECIPE_COVERS.some((x) => x.id === r.cover) ? r.cover : "",
    coverCustom: String(r.coverCustom ?? "").trim().slice(0, 80),
    cookTime: String(r.cookTime ?? "").trim().slice(0, 40),
    mixGroups,
    bowls,
    extras,
    ingredients: "",
    steps,
    notes: String(r.notes ?? ""),
    importantSteps,
    bakeResult,
    bakeNote: String(r.bakeNote ?? "").slice(0, 2000),
  };
  if (r.v2 && typeof r.v2 === "object") rec.v2 = JSON.parse(JSON.stringify(r.v2));
  else delete rec.v2;
  if (!rec.createdAt) delete rec.createdAt;
  rec.ingredients = flattenRecipeIngredients(rec) || String(r.ingredients ?? "").trim();
  return rec;
}

export function parseRecipeLines(text) {
  return String(text ?? "")
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function joinRecipeLines(lines) {
  return (Array.isArray(lines) ? lines : [])
    .map((s) => String(s ?? "").trim())
    .filter(Boolean)
    .join("\n");
}

export function isRecipeSectionHeading(line) {
  const t = String(line ?? "")
    .replace(/[:：.\s]/g, "")
    .replace(/['׳"]/g, "");
  return t === "מצרכים" || t === "אופןהכנה" || t === "אופןההכנה" || t === "הכנה";
}

export function isRecipeMethodHeading(line) {
  const t = String(line ?? "")
    .replace(/[:：.\s]/g, "")
    .replace(/['׳"]/g, "");
  return t === "אופןהכנה" || t === "אופןההכנה" || t === "הכנה";
}

export function stripStepNumber(line) {
  return String(line ?? "")
    .replace(/^\s*\d+[\.\)\-\:]\s*/, "")
    .trim();
}

function mixGroupHasContent(g) {
  return Boolean(g && (String(g.items ?? "").trim() || g.tool || String(g.toolCustom ?? "").trim()));
}

export function splitLegacyRecipeParts(ingredients, steps) {
  let ings = parseRecipeLines(ingredients);
  let method = parseRecipeLines(steps);
  const cutIng = ings.findIndex((l) => isRecipeMethodHeading(l));
  if (cutIng >= 0 && !method.length) {
    method = ings.slice(cutIng + 1);
    ings = ings.slice(0, cutIng);
  }
  const cutStep = method.findIndex((l) => isRecipeMethodHeading(l));
  if (cutStep > 0 && !ings.length) {
    ings = method.slice(0, cutStep);
    method = method.slice(cutStep + 1);
  } else if (cutStep === 0) {
    method = method.slice(1);
  }
  ings = ings.filter((l) => !isRecipeSectionHeading(l));
  method = method.filter((l) => !isRecipeSectionHeading(l)).map(stripStepNumber).filter(Boolean);
  return { ingredients: joinRecipeLines(ings), steps: joinRecipeLines(method) };
}

function compactHeading(line) {
  return String(line ?? "")
    .replace(/[:：]/g, "")
    .replace(/^\*+\s*/, "")
    .replace(/\s+/g, "")
    .replace(/['׳"]/g, "");
}

function pasteMajorSection(line) {
  const t = compactHeading(line);
  if (t === "מצרכים") return "ings";
  if (t === "אופןהכנה" || t === "אופןההכנה" || t === "הכנה") return "method";
  if (t.startsWith("טיפים") || t.startsWith("הערות")) return "tips";
  return "";
}

function guessMixTool(heading) {
  const h = String(heading ?? "");
  if (/מיקסר/.test(h)) return "mixer";
  if (/מטרפה/.test(h)) return "whisk";
  if (/מעבד/.test(h)) return "processor";
  return "";
}

function isExtrasHeading(heading) {
  const h = String(heading ?? "");
  return /עזרים|גימור|קישוט|הגשה|לפזר/.test(h);
}

function isBowlHeading(heading) {
  const h = String(heading ?? "");
  if (/רטובים/.test(h)) return { kind: "wet", label: heading };
  if (/יבשים/.test(h)) return { kind: "dry", label: heading };
  const m = h.match(/קערה\s*(\d+)?/);
  if (m) return { kind: "", label: m[0] };
  return null;
}

export function parsePastedRecipe(raw) {
  const src = String(raw ?? "").replace(/\r/g, "").trim();
  if (!src) return null;
  const rows = src.split("\n").map((line) => {
    const indent = (line.match(/^\s*/) || [""])[0].length;
    const trimmed = line.trim();
    const bullet = /^(\*+|•|·|-)\s+/.test(trimmed);
    const text = trimmed.replace(/^(\*+|•|·|-)\s+/, "").trim();
    return { indent, bullet, text };
  }).filter((r) => r.text);

  const out = {
    cookKind: "bake",
    title: "",
    subtitle: "",
    panShape: "",
    panShapeCustom: "",
    panSize: "",
    bakeTemp: "",
    bakeTempCustom: "",
    bakeMode: "",
    bakeModeCustom: "",
    bakeTime: "",
    vessel: "",
    vesselCustom: "",
    heatSource: "",
    heatSourceCustom: "",
    cover: "",
    coverCustom: "",
    cookTime: "",
    mixGroups: [],
    bowls: [],
    extras: "",
    steps: [],
    notes: "",
  };

  let i = 0;
  if (rows[0] && !pasteMajorSection(rows[0].text)) {
    out.title = rows[0].text.replace(/\s+/g, " ").slice(0, 120);
    i = 1;
    const paren = out.title.match(/^(.*?)\s*[\(（](.+?)[\)）]\s*$/);
    if (paren) {
      out.title = paren[1].trim().slice(0, 120);
      out.subtitle = paren[2].trim().slice(0, 120);
    } else if (rows[1] && /^\(.*\)$/.test(rows[1].text) && !pasteMajorSection(rows[1].text)) {
      out.subtitle = rows[1].text.replace(/^\(|\)$/g, "").trim().slice(0, 120);
      i = 2;
    }
  }

  const blob = src;
  const bakeHits = (blob.match(/תנור|אופים|אפייה|טורבו|°\s*C|מעלות/g) || []).length;
  const cookHits = (blob.match(/מבשלים|בישול בסיר|\bסיר\b|מחבת|על האש|אינדוקציה/g) || []).length;
  if (cookHits > bakeHits) out.cookKind = "cook";

  const size = blob.match(/(\d{2,3})\s*[x×X]\s*(\d{2,3})/);
  if (size) {
    out.panSize = `${size[1]}×${size[2]}`;
    out.panShape = "rect";
  } else {
    const dia = blob.match(/קוטר\s*(\d{2,3})|תבנית\s*(\d{2,3})\s*ס/);
    if (dia) {
      out.panSize = dia[1] || dia[2];
      out.panShape = "round";
    }
  }

  const temps = [...blob.matchAll(/(\d{2,3})\s*°\s*C/gi)].map((m) => m[1]);
  if (temps[0]) out.bakeTemp = temps[0];
  if (temps[1] && temps[1] !== temps[0]) out.bakeTempCustom = temps[1];

  if (/טורבו/.test(blob)) out.bakeMode = "turbo";
  else if (/עליון.{0,6}תחתון|חום סטטי/.test(blob)) out.bakeMode = "topbottom";
  else if (/גריל/.test(blob)) out.bakeMode = "grill";
  if (/עליון.{0,6}תחתון|חום סטטי/.test(blob) && out.bakeMode === "turbo") {
    out.bakeModeCustom = "חום עליון תחתון";
  }

  const bakeTime = blob.match(/אופים?\s+(\d+\s*[–\-]\s*\d+|\d+)\s*דק/);
  if (bakeTime) out.bakeTime = `${bakeTime[1].replace(/\s+/g, "")} דקות`;
  const cookTime = blob.match(/מבשלים?\s+(\d+\s*[–\-]\s*\d+|\d+)\s*דק/);
  if (cookTime) out.cookTime = `${cookTime[1].replace(/\s+/g, "")} דקות`;

  if (/\bסיר\b/.test(blob)) out.vessel = "pot";
  else if (/מחבת/.test(blob)) out.vessel = "pan";
  if (/אינדוקציה/.test(blob)) out.heatSource = "induction";
  else if (/\bגז\b|על האש/.test(blob)) out.heatSource = "gas";
  if (/מכוסה/.test(blob)) out.cover = "covered";
  else if (/גלוי/.test(blob)) out.cover = "open";

  let section = "ings";
  let sub = { type: "mix", heading: "", items: [] };
  const flushSub = () => {
    const items = joinRecipeLines(sub.items);
    if (!items && !sub.heading) {
      sub = { type: "mix", heading: "", items: [] };
      return;
    }
    if (sub.type === "extras" || isExtrasHeading(sub.heading)) {
      out.extras = [out.extras, items].filter(Boolean).join("\n");
    } else if (sub.type === "bowl") {
      const b = isBowlHeading(sub.heading) || { kind: "", label: sub.heading || `קערה ${out.bowls.length + 1}` };
      out.bowls.push(sanitizeBowl({ label: b.label, kind: b.kind, items }, out.bowls.length + 1));
    } else if (items) {
      out.mixGroups.push(
        sanitizeMixGroup({
          items,
          tool: guessMixTool(sub.heading),
          toolCustom: sub.heading.slice(0, 120),
        }),
      );
    }
    sub = { type: "mix", heading: "", items: [] };
  };

  const methodRows = [];
  const tipRows = [];

  for (; i < rows.length; i += 1) {
    const row = rows[i];
    const major = pasteMajorSection(row.text);
    if (major) {
      if (section === "ings") flushSub();
      section = major;
      continue;
    }
    if (section === "tips") {
      tipRows.push(row.text.replace(/^\s*\d+[\.\)\-:]\s*/, ""));
      continue;
    }
    if (section === "method") {
      methodRows.push(row);
      continue;
    }
    const looksHead =
      (!row.bullet && /:$/.test(row.text) && row.text.length < 80) ||
      /^(ל[א-ת].{0,40}:|רטובים|יבשים|קערה)/.test(row.text);
    if (looksHead) {
      flushSub();
      const heading = row.text.replace(/:$/, "").trim();
      const bowl = isBowlHeading(heading);
      sub = {
        type: isExtrasHeading(heading) ? "extras" : bowl ? "bowl" : "mix",
        heading,
        items: [],
      };
      continue;
    }
    sub.items.push(row.text);
  }
  if (section === "ings") flushSub();

  let parent = "";
  const minIndent = methodRows.reduce((m, r) => Math.min(m, r.indent), methodRows[0]?.indent ?? 0);
  for (const row of methodRows) {
    const nested = row.indent > minIndent + 1;
    const titleOnly = /:$/.test(row.text) && row.text.length < 80;
    if (!nested && titleOnly) {
      parent = row.text.replace(/:$/, "").trim();
      continue;
    }
    const body = row.text.replace(/:$/, "").trim();
    if (nested && parent) out.steps.push(`${parent} — ${body}`);
    else {
      parent = "";
      out.steps.push(body);
    }
  }

  out.notes = tipRows.join("\n").trim();
  if (!out.mixGroups.length && !out.extras && !out.bowls.some((b) => b.items)) {
    const leftover = rows.slice(out.title ? 1 : 0).filter((r) => !pasteMajorSection(r.text));
    if (leftover.length) {
      out.mixGroups = [sanitizeMixGroup({ items: leftover.map((r) => r.text).join("\n") })];
    }
  }
  if (!out.bowls.length) out.bowls = [emptyBowl(1), emptyBowl(2)];
  if (!out.title) out.title = "מתכון";
  return out;
}

export function editorListsFromRecipe(rec) {
  if (!rec) {
    return { mixGroups: [emptyMixGroup()], bowls: [emptyBowl(1), emptyBowl(2)], steps: [""] };
  }
  const mix = (rec.mixGroups ?? []).filter(mixGroupHasContent);
  const split = splitLegacyRecipeParts(rec.ingredients, rec.steps);
  const mixGroups = mix.length
    ? mix
    : [sanitizeMixGroup({ items: split.ingredients })];
  const bowls = rec.bowls?.length ? rec.bowls : [emptyBowl(1), emptyBowl(2)];
  const steps = kitchenRecipeLines(split.steps || rec.steps).map((row) => stripStepNumber(row.text)).filter(Boolean);
  return {
    mixGroups: mixGroups.length ? mixGroups : [emptyMixGroup()],
    bowls,
    steps: steps.length ? steps : [""],
  };
}

export function migrateRecipeStructure(rec) {
  if (!rec) return false;
  const split = splitLegacyRecipeParts(rec.ingredients, rec.steps);
  let changed = false;
  const mixEmpty = !(rec.mixGroups ?? []).some(mixGroupHasContent);
  if (mixEmpty && split.ingredients) {
    rec.mixGroups = [sanitizeMixGroup({ items: split.ingredients })];
    changed = true;
  }
  if (!(rec.bowls ?? []).length) {
    rec.bowls = [emptyBowl(1), emptyBowl(2)];
    changed = true;
  }
  if (split.steps && split.steps !== rec.steps) {
    rec.steps = split.steps;
    changed = true;
  }
  const flat = flattenRecipeIngredients(rec);
  if (flat && flat !== rec.ingredients) {
    rec.ingredients = flat;
    changed = true;
  }
  return changed;
}

export function migrateAllRecipes(state) {
  let n = 0;
  for (const rec of state.recipes ?? []) {
    if (migrateRecipeStructure(rec)) n += 1;
  }
  return n;
}

export function kitchenRecipeLines(text) {
  return parseRecipeLines(text)
    .map((value, i) => ({ text: value, i }))
    .filter((row) => !isRecipeSectionHeading(row.text));
}

function remapIndexList(list, removedIndex) {
  return (Array.isArray(list) ? list : [])
    .filter((n) => n !== removedIndex)
    .map((n) => (n > removedIndex ? n - 1 : n));
}

function sectionAccessor(rec, field) {
  if (field === "step" || field === "steps") {
    return { get: () => rec.steps, set: (v) => { rec.steps = v; }, step: true };
  }
  if (field === "ing" || field === "ingredients") {
    return { get: () => rec.ingredients, set: (v) => { rec.ingredients = v; } };
  }
  if (field === "extras") {
    return { get: () => rec.extras, set: (v) => { rec.extras = v; } };
  }
  const mix = /^mix:(\d+)$/.exec(String(field ?? ""));
  if (mix) {
    const i = Number(mix[1]);
    if (!rec.mixGroups?.[i]) return null;
    return { get: () => rec.mixGroups[i].items, set: (v) => { rec.mixGroups[i].items = v; } };
  }
  const bowl = /^bowl:(\d+)$/.exec(String(field ?? ""));
  if (bowl) {
    const i = Number(bowl[1]);
    if (!rec.bowls?.[i]) return null;
    return { get: () => rec.bowls[i].items, set: (v) => { rec.bowls[i].items = v; } };
  }
  return null;
}

export function replaceRecipeLine(state, recipeId, field, index, text) {
  const rec = findRecipe(state, recipeId);
  if (!rec) return false;
  const acc = sectionAccessor(rec, field);
  if (!acc) return false;
  const lines = parseRecipeLines(acc.get());
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= lines.length) return false;
  const next = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!next || isRecipeSectionHeading(next)) {
    return removeRecipeLine(state, recipeId, field, i);
  }
  lines[i] = next;
  acc.set(joinRecipeLines(lines));
  rec.ingredients = flattenRecipeIngredients(rec);
  return true;
}

export function removeRecipeLine(state, recipeId, field, index) {
  const rec = findRecipe(state, recipeId);
  if (!rec) return false;
  const acc = sectionAccessor(rec, field);
  if (!acc) return false;
  const lines = parseRecipeLines(acc.get());
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= lines.length) return false;
  lines.splice(i, 1);
  acc.set(joinRecipeLines(lines));
  if (acc.step) rec.importantSteps = remapIndexList(rec.importantSteps, i);
  rec.ingredients = flattenRecipeIngredients(rec);
  return true;
}

export function findDish(state, dishId) {
  return state.dishes.find((d) => d.id === dishId) ?? null;
}

export function normalizePartList(partsRaw) {
  const raw = Array.isArray(partsRaw) ? partsRaw : [partsRaw];
  const out = [];
  const seen = new Set();
  for (const x of raw) {
    const p = String(x ?? "").trim();
    if (!p) continue;
    const k = p.toLocaleLowerCase("he");
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
  }
  return out;
}

/** רכיבי מנה להצגה */
export function dishParts(dish) {
  if (!dish) return [];
  if (Array.isArray(dish.parts) && dish.parts.length) {
    return normalizePartList(dish.parts);
  }
  const n = String(dish.name ?? "").trim();
  return n ? [n] : [];
}

export function mealTitleForParts(parts) {
  const p = normalizePartList(parts);
  if (p.length === 0) return "";
  if (p.length === 1) return p[0];
  return "ארוחה";
}

export function partsSignature(parts) {
  return normalizePartList(parts)
    .map((x) => x.toLocaleLowerCase("he"))
    .join("|");
}

export function findOrCreateMealFromParts(state, partsRaw) {
  const parts = normalizePartList(partsRaw);
  if (parts.length <= 1) return null;
  const sig = partsSignature(parts);
  const existing = state.dishes.find((d) => partsSignature(dishParts(d)) === sig);
  if (existing) return { dish: existing, created: false };
  const dish = {
    id: `dish_${Date.now().toString(16)}_${Math.random().toString(16).slice(2, 8)}`,
    name: mealTitleForParts(parts),
  };
  if (parts.length > 1) dish.parts = [...parts];
  state.dishes.push(dish);
  state.dishes.sort((a, b) => a.name.localeCompare(b.name, "he"));
  return { dish, created: true };
}

export function applyPartsToDish(dish, partsRaw) {
  const parts = normalizePartList(partsRaw);
  if (!parts.length || !dish) return;
  if (parts.length === 1) {
    dish.name = parts[0];
    delete dish.parts;
  } else {
    dish.name = "ארוחה";
    dish.parts = [...parts];
  }
}

export function findOrCreateDish(state, nameRaw) {
  const name = String(nameRaw ?? "").trim();
  if (!name) return null;
  const norm = name.toLocaleLowerCase("he");
  const existing = state.dishes.find((d) => String(d.name).trim().toLocaleLowerCase("he") === norm);
  if (existing) return { dish: existing, created: false };
  const dish = { id: `dish_${Date.now().toString(16)}_${Math.random().toString(16).slice(2, 8)}`, name };
  state.dishes.push(dish);
  state.dishes.sort((a, b) => a.name.localeCompare(b.name, "he"));
  return { dish, created: true };
}

export function mealSnapshotFromDish(dish) {
  const parts = dishParts(dish);
  return { name: mealTitleForParts(parts), parts: [...parts] };
}

export function planEntryMealParts(state, entry) {
  if (!entry) return [];
  const dish = entry.dishId ? findDish(state, entry.dishId) : null;
  if (dish) return dishParts(dish);
  const snap = entry.mealSnapshot;
  if (snap && Array.isArray(snap.parts) && snap.parts.length) return normalizePartList(snap.parts);
  if (snap?.name) return normalizePartList([snap.name]);
  return ["—"];
}

function attachMealSnapshotToEntry(state, entry) {
  if (!entry?.dishId) return;
  const dish = findDish(state, entry.dishId);
  if (dish) entry.mealSnapshot = mealSnapshotFromDish(dish);
}

/** אותה ארוחה (לפי רכיבים) ביום אחר בשבוע */
export function findMealPlannedElsewhereInWeek(state, weekStartKey, partsRaw, exceptDateKey) {
  const sig = partsSignature(partsRaw);
  if (!sig) return null;
  const w = state.weeks[weekStartKey];
  if (!w?.days) return null;
  for (const [dk, entries] of Object.entries(w.days)) {
    if (dk === exceptDateKey || !Array.isArray(entries)) continue;
    for (const ent of entries) {
      if (partsSignature(planEntryMealParts(state, ent)) === sig) return dk;
    }
  }
  return null;
}

/** יום אחר בשבוע שכבר מתוכנן אותה מנה (לא כולל exceptDateKey) */
export function findDishPlannedElsewhereInWeek(state, weekStartKey, dishId, exceptDateKey) {
  const w = state.weeks[weekStartKey];
  if (!w?.days) return null;
  for (const [dk, entries] of Object.entries(w.days)) {
    if (dk === exceptDateKey || !Array.isArray(entries)) continue;
    if (entries.some((e) => e?.dishId === dishId)) return dk;
  }
  return null;
}

/**
 * @returns {{ entry, duplicateOnDateKey: string | null }}
 */
export function addPlanEntry(state, weekStartKey, dateKey, dishId) {
  const week = ensureWeek(state, weekStartKey);
  if (!week.days[dateKey]) week.days[dateKey] = [];
  const duplicateOnDateKey = findDishPlannedElsewhereInWeek(state, weekStartKey, dishId, dateKey);
  const entry = {
    id: `plan_${Date.now().toString(16)}_${Math.random().toString(16).slice(2, 8)}`,
    dishId,
  };
  attachMealSnapshotToEntry(state, entry);
  week.days[dateKey].push(entry);
  return { entry, duplicateOnDateKey };
}

/** תכנון יום לפי רכיבים — «מנות שלי» מתעדכנת רק בארוחה (2+ רכיבים) */
export function addPlanEntryFromParts(state, weekStartKey, dateKey, partsRaw) {
  const parts = normalizePartList(partsRaw);
  if (!parts.length) return null;
  const week = ensureWeek(state, weekStartKey);
  if (!week.days[dateKey]) week.days[dateKey] = [];
  const entry = {
    id: `plan_${Date.now().toString(16)}_${Math.random().toString(16).slice(2, 8)}`,
    mealSnapshot: { name: mealTitleForParts(parts), parts: [...parts] },
  };
  if (parts.length > 1) {
    const created = findOrCreateMealFromParts(state, parts);
    if (!created?.dish) return null;
    entry.dishId = created.dish.id;
  }
  week.days[dateKey].push(entry);
  return { entry };
}

export function updatePlanEntryFromParts(state, weekStartKey, dateKey, entryId, partsRaw) {
  const parts = normalizePartList(partsRaw);
  if (!parts.length) return null;
  const week = state.weeks[weekStartKey];
  const entry = week?.days?.[dateKey]?.find((e) => e.id === entryId);
  if (!entry) return null;
  entry.mealSnapshot = { name: mealTitleForParts(parts), parts: [...parts] };
  if (parts.length > 1) {
    const created = findOrCreateMealFromParts(state, parts);
    if (!created?.dish) return null;
    entry.dishId = created.dish.id;
  } else {
    delete entry.dishId;
  }
  return { entry };
}

export function removePlanEntry(state, weekStartKey, dateKey, entryId) {
  const week = state.weeks[weekStartKey];
  if (!week?.days?.[dateKey]) return;
  week.days[dateKey] = week.days[dateKey].filter((e) => e.id !== entryId);
  if (week.days[dateKey].length === 0) delete week.days[dateKey];
  if (Object.keys(week.days).length === 0) delete state.weeks[weekStartKey];
}

export function addHomeStockItem(state, category, id, name) {
  if (!isValidStockCategory(state, category)) return false;
  const n = String(name ?? "").trim();
  if (!n) return false;
  if (!state.homeStock[category]) state.homeStock[category] = [];
  const list = state.homeStock[category];
  const norm = n.toLocaleLowerCase("he");
  if (list.some((x) => String(x.name).trim().toLocaleLowerCase("he") === norm)) return false;
  list.push({ id, name: n });
  list.sort((a, b) => a.name.localeCompare(b.name, "he"));
  return true;
}

export function removeHomeStockItem(state, category, itemId) {
  if (!isValidStockCategory(state, category)) return;
  state.homeStock[category] = (state.homeStock[category] ?? []).filter((x) => x.id !== itemId);
}

export function updateHomeStockItem(state, category, itemId, nameRaw) {
  if (!isValidStockCategory(state, category)) return false;
  const n = String(nameRaw ?? "").trim();
  if (!n) return false;
  const list = state.homeStock[category];
  const it = list.find((x) => x.id === itemId);
  if (!it) return false;
  const norm = n.toLocaleLowerCase("he");
  if (list.some((x) => x.id !== itemId && String(x.name).trim().toLocaleLowerCase("he") === norm)) {
    return false;
  }
  it.name = n;
  list.sort((a, b) => a.name.localeCompare(b.name, "he"));
  return true;
}

export function updateDishName(state, dishId, nameRaw) {
  const n = String(nameRaw ?? "").trim();
  if (!n) return false;
  const dish = state.dishes.find((d) => d.id === dishId);
  if (!dish) return false;
  const oldName = dish.name;
  const norm = n.toLocaleLowerCase("he");
  if (state.dishes.some((d) => d.id !== dishId && String(d.name).trim().toLocaleLowerCase("he") === norm)) {
    return false;
  }
  dish.name = n;
  const rec = state.recipes.find((r) => r.dishId === dishId);
  if (rec && String(rec.title).trim() === String(oldName).trim()) rec.title = n;
  state.dishes.sort((a, b) => a.name.localeCompare(b.name, "he"));
  return true;
}

export function updatePlanEntryDish(state, weekStartKey, dateKey, entryId, dishId) {
  const week = state.weeks[weekStartKey];
  const entry = week?.days?.[dateKey]?.find((e) => e.id === entryId);
  if (!entry) return null;
  entry.dishId = dishId;
  attachMealSnapshotToEntry(state, entry);
  const duplicateOnDateKey = findDishPlannedElsewhereInWeek(state, weekStartKey, dishId, dateKey);
  return { entry, duplicateOnDateKey };
}

/** הסרה מ«מנות שלי» בלבד — תכנון השבוע נשמר (עותק ב-mealSnapshot) */
export function deleteDish(state, dishId) {
  const dish = findDish(state, dishId);
  if (dish) {
    const snap = mealSnapshotFromDish(dish);
    for (const wk of Object.keys(state.weeks)) {
      const w = state.weeks[wk];
      if (!w?.days) continue;
      for (const dk of Object.keys(w.days)) {
        for (const ent of w.days[dk]) {
          if (ent?.dishId === dishId) {
            ent.mealSnapshot = snap;
            delete ent.dishId;
          }
        }
      }
    }
  }
  state.dishes = state.dishes.filter((d) => d.id !== dishId);
  for (const rec of state.recipes) {
    if (rec.dishId === dishId) rec.dishId = "";
  }
}

export function getRecipeForDish(state, dishId) {
  if (!dishId) return null;
  return state.recipes.find((r) => r.dishId === dishId) ?? null;
}

export function findRecipe(state, recipeId) {
  return (state.recipes ?? []).find((r) => r.id === recipeId) ?? null;
}

export function recipeMatchesQuery(recipe, query, dishName = "") {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return true;
  const tokens = q.split(/\s+/).filter(Boolean);
  const hay = [
    recipe.title,
    recipe.subtitle,
    recipeBakeHeadline(recipe),
    recipe.ingredients,
    recipe.extras,
    recipe.steps,
    recipe.notes,
    dishName,
  ]
    .join("\n")
    .toLowerCase();
  return tokens.every((t) => hay.includes(t));
}

export function recipePlainText(recipe, dishName = "") {
  const lines = [recipe.title || "מתכון"];
  if (recipe.subtitle) lines.push(recipe.subtitle);
  if (dishName) lines.push(`מנה: ${dishName}`);
  const bake = recipeBakeHeadline(recipe);
  if (bake) lines.push(bake);
  lines.push("");
  for (const sec of recipeIngredientSections(recipe)) {
    lines.push(sec.heading + ":");
    for (const row of sec.lines) lines.push(`- ${row.text}`);
    lines.push("");
  }
  if (recipe.steps) {
    lines.push("אופן הכנה:");
    kitchenRecipeLines(recipe.steps).forEach((row, n) => {
      lines.push(`${n + 1}. ${row.text}`);
    });
    lines.push("");
  }
  if (String(recipe.notes ?? "").trim()) {
    lines.push("טיפים:", String(recipe.notes).trim());
  }
  return lines.join("\n").trim();
}

export function upsertRecipe(state, patchIn) {
  const t = String(patchIn.title ?? "").trim();
  if (!t) return null;
  if (!Array.isArray(state.recipes)) state.recipes = [];
  const patch = { ...patchIn, title: t };
  let rec = patchIn.id ? state.recipes.find((r) => r.id === patchIn.id) : null;
  if (!rec && patch.dishId) rec = state.recipes.find((r) => r.dishId === patch.dishId);
  if (rec) {
    Object.assign(rec, sanitizeRecipe({ ...rec, ...patch, id: rec.id }));
  } else {
    rec = sanitizeRecipe({
      ...patch,
      id: patchIn.id || `lrec_${Date.now().toString(16)}_${Math.random().toString(16).slice(2, 8)}`,
    });
    if (!rec) return null;
    state.recipes.push(rec);
  }
  state.recipes.sort((a, b) => a.title.localeCompare(b.title, "he"));
  return rec;
}

export function upsertRecipeForDish(state, recipeId, dishId, title, body) {
  return upsertRecipe(state, {
    id: recipeId,
    dishId,
    title,
    steps: body,
  });
}

export function updateRecipeNotes(state, recipeId, notes) {
  const rec = findRecipe(state, recipeId);
  if (!rec) return false;
  rec.notes = String(notes ?? "");
  return true;
}

export function updateRecipeKitchen(state, recipeId, patch) {
  const rec = findRecipe(state, recipeId);
  if (!rec) return false;
  if ("bakeResult" in patch) {
    const v = patch.bakeResult;
    rec.bakeResult = v === "ok" || v === "no" ? v : "";
  }
  if ("bakeNote" in patch) rec.bakeNote = String(patch.bakeNote ?? "").slice(0, 2000);
  if ("importantSteps" in patch) {
    rec.importantSteps = [
      ...new Set((patch.importantSteps ?? []).map(Number).filter((n) => Number.isInteger(n) && n >= 0)),
    ].sort((a, b) => a - b);
  }
  if ("subtitle" in patch) rec.subtitle = String(patch.subtitle ?? "").trim().slice(0, 120);
  if ("title" in patch) {
    const t = String(patch.title ?? "").trim();
    if (t) rec.title = t;
  }
  return true;
}

export function toggleRecipeStepImportant(state, recipeId, index) {
  const rec = findRecipe(state, recipeId);
  if (!rec) return false;
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0) return false;
  const set = new Set(rec.importantSteps ?? []);
  if (set.has(i)) set.delete(i);
  else set.add(i);
  rec.importantSteps = [...set].sort((a, b) => a - b);
  return true;
}

export function deleteRecipe(state, recipeId) {
  state.recipes = state.recipes.filter((r) => r.id !== recipeId);
}
