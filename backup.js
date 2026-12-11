/**
 * גיבוי / שחזור של כל נתוני האפליקציה (localStorage) — קובץ JSON, מיזוג בטוח וגיבוי אוטומטי לפני שחזור.
 * שום פונקציה כאן לא מוחקת מפתחות; שחזור כותב רק את המפתחות שבגיבוי.
 */

export const BACKUP_FORMAT = "idea-planner-backup";
export const BACKUP_VERSION = 1;
export const AUTO_BACKUPS_KEY = "idea-planner:auto-backups:v1";
const MAX_AUTO_BACKUPS = 5;

/** מפתחות הנתונים שנכנסים לקובץ גיבוי (בלי מצב ניווט / מצב תצוגה) */
export const BACKUP_SECTIONS = [
  { key: "idea-planner:day-journal:v1", label: "יומן משימות" },
  { key: "idea-planner:hourly-schedule:v1", label: "לו״ז" },
  { key: "idea-planner:lunch-planner:v1", label: "תכנון צהריים ומתכונים" },
  { key: "idea-planner:daily-timing-log:v1", label: "מדידות זמן" },
  { key: "idea-planner:recipe-progress:v1", label: "התקדמות במתכונים", hidden: true },
  { key: "idea-planner:settings:v1", label: "הגדרות" },
  { key: "idea-planner:v1", label: "רעיונות (ישן)", legacy: true },
  { key: "idea-planner:pantry:v1", label: "מלאי בית (ישן)", legacy: true },
];
export const LEGACY_KEYS = BACKUP_SECTIONS.filter((s) => s.legacy).map((s) => s.key);
const KNOWN = new Set(BACKUP_SECTIONS.map((s) => s.key));

/* ---------- reading localStorage ---------- */

export function readRawKeys(keys = BACKUP_SECTIONS.map((s) => s.key)) {
  const out = {};
  for (const k of keys) {
    try {
      const v = localStorage.getItem(k);
      if (v !== null) out[k] = v;
    } catch {
      /* ignore */
    }
  }
  return out;
}
function parseRaw(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}
/** { key: rawString } → { key: parsedValue } (מפתחות שאינם JSON תקין מדולגים) */
export function parsedFromRaw(rawMap) {
  const out = {};
  for (const [k, raw] of Object.entries(rawMap ?? {})) {
    if (!KNOWN.has(k) || typeof raw !== "string") continue;
    const v = parseRaw(raw);
    if (v !== undefined) out[k] = v;
  }
  return out;
}
export function localParsed() {
  return parsedFromRaw(readRawKeys());
}

/* ---------- summaries ---------- */

const n = (x) => (Array.isArray(x) ? x.length : 0);
const objVals = (o) => Object.values(o && typeof o === "object" ? o : {});

export function sectionCounts(key, v) {
  if (v === undefined || v === null) return { text: "—", empty: true, total: 0 };
  switch (key) {
    case "idea-planner:day-journal:v1": {
      const days = objVals(v.days);
      const items = days.reduce((a, d) => a + n(d?.items), 0);
      return { text: `${days.length} ימים · ${items} פריטים`, empty: !items, total: items };
    }
    case "idea-planner:hourly-schedule:v1": {
      const days = objVals(v.days);
      const blocks = days.reduce((a, d) => a + n(d?.blocks), 0);
      return { text: `${days.length} ימים · ${blocks} פריטים`, empty: !blocks, total: blocks };
    }
    case "idea-planner:lunch-planner:v1": {
      const r = n(v.recipes), d = n(v.dishes), w = Object.keys(v.weeks ?? {}).length;
      return { text: `${r} מתכונים · ${d} מנות · ${w} שבועות`, empty: !(r + d + w), total: r + d + w };
    }
    case "idea-planner:daily-timing-log:v1": {
      const e = n(v.entries);
      return { text: `${e} מדידות`, empty: !e, total: e };
    }
    case "idea-planner:v1": {
      const i = n(v.ideas);
      const t = (v.ideas ?? []).reduce((a, x) => a + n(x?.tasks), 0);
      return { text: `${i} רעיונות · ${t} משימות`, empty: !i, total: i + t };
    }
    case "idea-planner:pantry:v1": {
      const i = n(v.items);
      return { text: `${i} פריטים`, empty: !i, total: i };
    }
    case "idea-planner:recipe-progress:v1": {
      const c = Object.keys(v ?? {}).length;
      return { text: `${c} מתכונים`, empty: !c, total: c };
    }
    default:
      return { text: "נשמר", empty: false, total: 1 };
  }
}
export function summarize(parsed, { includeHidden = false } = {}) {
  return BACKUP_SECTIONS.filter((s) => (includeHidden || !s.hidden) && parsed[s.key] !== undefined).map((s) => ({
    key: s.key,
    label: s.label,
    legacy: !!s.legacy,
    ...sectionCounts(s.key, parsed[s.key]),
  }));
}

/* ---------- file export ---------- */

function stamp(d = new Date()) {
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
export function buildBackupFile(keys = BACKUP_SECTIONS.map((s) => s.key), kind = "full") {
  const data = parsedFromRaw(readRawKeys(keys));
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    kind,
    app: "idea-planner",
    createdAt: new Date().toISOString(),
    data,
  };
}
export function downloadJson(obj, filename) {
  const blob = new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
export function exportFullBackup() {
  const file = buildBackupFile();
  downloadJson(file, `idea-planner-backup-${stamp()}.json`);
  return file;
}
/** ייצוא נתונים של רעיונות ומלאי בית (תכונות שהוסרו מהתצוגה) — המפתחות עצמם נשארים במכשיר */
export function exportLegacyData() {
  const file = buildBackupFile(LEGACY_KEYS, "legacy");
  downloadJson(file, `idea-planner-ideas-and-pantry-${stamp()}.json`);
  return file;
}

/* ---------- reading a backup (file or cloud) ---------- */

/** מקבל JSON של קובץ גיבוי או snapshot של הענן ({keys:{key:string}}) ומחזיר {data, createdAt, kind} או שגיאה בעברית */
export function normalizeBackup(input) {
  if (!input || typeof input !== "object") throw new Error("הקובץ לא נראה כמו גיבוי של האפליקציה.");
  if (input.format === BACKUP_FORMAT && input.data && typeof input.data === "object") {
    if (Number(input.version) > BACKUP_VERSION) throw new Error("הגיבוי נוצר בגרסה חדשה יותר של האפליקציה. עדכני את האפליקציה ונסי שוב.");
    const data = {};
    for (const [k, v] of Object.entries(input.data)) if (KNOWN.has(k) && v && typeof v === "object") data[k] = v;
    if (!Object.keys(data).length) throw new Error("בגיבוי הזה אין נתונים שאפשר לשחזר.");
    return { data, createdAt: String(input.createdAt ?? ""), kind: input.kind === "legacy" ? "legacy" : "full" };
  }
  if (input.keys && typeof input.keys === "object") {
    const data = parsedFromRaw(input.keys);
    if (!Object.keys(data).length) throw new Error("בגיבוי הזה אין נתונים שאפשר לשחזר.");
    return { data, createdAt: String(input.savedAtClient ?? ""), kind: "full" };
  }
  throw new Error("הקובץ לא נראה כמו גיבוי של האפליקציה.");
}
export async function readBackupFile(file) {
  if (file.size > 25 * 1024 * 1024) throw new Error("הקובץ גדול מדי.");
  let json;
  try {
    json = JSON.parse(await file.text());
  } catch {
    throw new Error("לא הצלחתי לקרוא את הקובץ — זה לא JSON תקין.");
  }
  return normalizeBackup(json);
}

/* ---------- merge ---------- */

const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

/**
 * מיזוג: מה שכבר במכשיר נשאר; מוסיפים רק מה שחסר (לפי id / מפתח).
 * stats.added = פריטים חדשים שנוספו, stats.kept = פריטים שקיימים בשני הצדדים ושונים (נשארת הגרסה שבמכשיר).
 */
export function mergeValue(local, incoming, stats, depth = 0) {
  if (local === undefined || local === null) {
    if (incoming !== undefined && incoming !== null) stats.added += 0; // scalar fill-in is not counted
    return incoming;
  }
  if (Array.isArray(local) && Array.isArray(incoming)) {
    const withId = (a) => a.length && a.every((x) => isObj(x) && x.id != null);
    if (withId(local) || (!local.length && withId(incoming))) {
      const out = [...local];
      const byId = new Map(local.map((x) => [String(x.id), x]));
      for (const x of incoming) {
        if (!isObj(x) || x.id == null) continue;
        const mine = byId.get(String(x.id));
        if (!mine) {
          out.push(x);
          stats.added += 1;
        } else if (!same(mine, x)) stats.kept += 1;
      }
      return out;
    }
    if (local.every((x) => typeof x !== "object") && incoming.every((x) => typeof x !== "object")) {
      const out = [...local];
      for (const x of incoming) if (!out.includes(x)) {
        out.push(x);
        stats.added += 1;
      }
      return out;
    }
    return local.length ? local : incoming;
  }
  if (isObj(local) && isObj(incoming)) {
    const out = { ...local };
    for (const [k, v] of Object.entries(incoming)) {
      if (!(k in local)) {
        out[k] = v;
        if (v && typeof v === "object") stats.added += depth <= 1 ? 1 : 0;
      } else out[k] = mergeValue(local[k], v, stats, depth + 1);
    }
    return out;
  }
  if (!same(local, incoming)) stats.kept += depth === 0 ? 1 : 0;
  return local;
}

/** מחשב מה יקרה בשחזור (בלי לכתוב כלום). */
export function planRestore(incoming, mode = "merge", local = localParsed()) {
  const plan = [];
  for (const sec of BACKUP_SECTIONS) {
    const inc = incoming[sec.key];
    if (inc === undefined) continue;
    const mine = local[sec.key];
    const stats = { added: 0, kept: 0 };
    const result = mode === "replace" || mine === undefined ? inc : mergeValue(mine, inc, stats);
    const before = sectionCounts(sec.key, mine);
    const after = sectionCounts(sec.key, result);
    const fileC = sectionCounts(sec.key, inc);
    plan.push({
      key: sec.key,
      label: sec.label,
      legacy: !!sec.legacy,
      hidden: !!sec.hidden,
      result,
      file: fileC.text,
      device: before.text,
      after: after.text,
      added: mode === "replace" ? null : mine === undefined ? fileC.total : stats.added,
      kept: stats.kept,
      willLose: mode === "replace" && mine !== undefined && !before.empty && before.total > fileC.total,
      changed: !same(mine, result),
    });
  }
  return plan;
}

/* ---------- automatic local snapshots ---------- */

export function listAutoBackups() {
  try {
    const arr = JSON.parse(localStorage.getItem(AUTO_BACKUPS_KEY) || "[]");
    return Array.isArray(arr) ? arr.filter((x) => x && x.id && x.keys) : [];
  } catch {
    return [];
  }
}
/** שומר צילום של כל הנתונים במכשיר. מחזיר true אם נשמר (או אם אין מה לשמור). */
export function saveAutoBackup(reason) {
  const keys = readRawKeys();
  if (!Object.keys(keys).length) return { ok: true, empty: true };
  const entry = { id: `ab_${Date.now().toString(36)}`, at: new Date().toISOString(), reason, keys };
  let list = [entry, ...listAutoBackups()].slice(0, MAX_AUTO_BACKUPS);
  for (;;) {
    try {
      localStorage.setItem(AUTO_BACKUPS_KEY, JSON.stringify(list));
      return { ok: true, id: entry.id };
    } catch {
      if (list.length <= 1) return { ok: false };
      list = list.slice(0, list.length - 1); // drop the oldest and retry
    }
  }
}
export function autoBackupToFile(entry) {
  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    kind: "full",
    app: "idea-planner",
    createdAt: entry.at,
    data: parsedFromRaw(entry.keys),
  };
}

/** כותב את תוצאות השחזור ל-localStorage. אין מחיקת מפתחות. */
export function applyPlan(plan) {
  for (const p of plan) localStorage.setItem(p.key, JSON.stringify(p.result));
}
