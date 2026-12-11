/**
 * Pure text helpers for recipe import / cleanup (shared by the browser, the server prompt path and the tests).
 * Everything here is deterministic — no AI.
 */

const EMOJI_LEAD = /^[\p{Extended_Pictographic}\u200d\ufe0f\u20e3\s]+/u;
const BULLET_LEAD = /^(?:[*•·\u2022\u25cf\u25aa\u25e6\u2043\-–—►▶➤✔✓☑]+\s*)+/u;

const FRAC_CHAR = { "1/2": "½", "1/4": "¼", "3/4": "¾", "1/3": "⅓", "2/3": "⅔", "1/8": "⅛", "3/8": "⅜", "5/8": "⅝", "7/8": "⅞" };
const FRAC_RE = "[½¼¾⅓⅔⅛⅜⅝⅞]";

/** \frac{3}{4}, $...$, 3/4, "1 1/2" → unicode fractions ("¾", "1½") */
export function normalizeFractions(text) {
  let t = String(text ?? "");
  // LaTeX-ish leftovers
  t = t.replace(/\\[dt]?frac\s*\{\s*(\d+)\s*\}\s*\{\s*(\d+)\s*\}/g, (_, a, b) => FRAC_CHAR[`${a}/${b}`] || `${a}/${b}`);
  t = t.replace(/\$\$?\s*([^$]*?)\s*\$\$?/g, "$1");
  t = t.replace(/\\\(|\\\)|\\\[|\\\]/g, "");
  t = t.replace(/\\(?:left|right|,|;|!)/g, "");
  t = t.replace(/\\cdot|\\times/g, "×");
  // "1 1/2" → 1½ ; "3/4" → ¾ (only standalone, not dates / ratios like 1/2/3)
  t = t.replace(/(?<![\d/.])(\d+)[ \u00a0]+(\d)\/(\d)(?![\d/])/g, (m, w, a, b) => (FRAC_CHAR[`${a}/${b}`] ? `${w}${FRAC_CHAR[`${a}/${b}`]}` : m));
  t = t.replace(/(?<![\d/.])(\d)\/(\d)(?![\d/])/g, (m, a, b) => FRAC_CHAR[`${a}/${b}`] || m);
  return t;
}

/** leading bullets / emoji / list markers off one line, fractions normalised, spaces squeezed */
export function cleanLine(line) {
  let t = String(line ?? "").replace(/[\u200e\u200f\u202a-\u202e]/g, "").trim();
  t = t.replace(BULLET_LEAD, "");
  // WhatsApp bold / italic markers: *text*, _text_, ~text~
  t = t.replace(/\*([^*\n]+)\*/g, "$1").replace(/(^|\s)_([^_\n]+)_(?=\s|$)/g, "$1$2").replace(/~([^~\n]+)~/g, "$1").replace(/\s*\*+\s*$/, "").trim();
  t = normalizeFractions(t);
  return t.replace(/[ \t\u00a0]{2,}/g, " ").trim();
}
/** a leading emoji marker (📋 🛒 👩‍🍳 …) */
export const hasEmojiLead = (line) => EMOJI_LEAD.test(String(line ?? "").replace(BULLET_LEAD, "").trim()) && /^\p{Extended_Pictographic}/u.test(String(line ?? "").replace(BULLET_LEAD, "").trim());
export const stripEmojiLead = (line) => String(line ?? "").replace(BULLET_LEAD, "").replace(EMOJI_LEAD, "").trim();

/** lines of a pasted text, cleaned, blank lines dropped */
export function normalizeSourceText(raw) {
  return String(raw ?? "")
    .split(/\r?\n/)
    .map((l) => cleanLine(l))
    .filter(Boolean)
    .join("\n");
}

const norm = (s) => String(s ?? "").replace(/[:：]\s*$/, "").replace(/[^\p{L}\p{N}½¼¾⅓⅔⅛]+/gu, " ").replace(/\s+/g, " ").trim();
export const normKey = norm;

/** "אופן הכנה", "מצרכים", "🛒 רכיבים:" … */
export function sectionOf(line) {
  const t = norm(stripEmojiLead(cleanLine(line)));
  if (/^(אופן (ה)?הכנה|הכנה|הוראות( הכנה)?|שלבי הכנה|דרך הכנה|אופן ההכנה)$/.test(t)) return "steps";
  if (/^(מצרכים|רכיבים|חומרים|מרכיבים|המצרכים|הרכיבים)$/.test(t)) return "ing";
  if (/^(הערות|טיפים|טיפ|הערה)$/.test(t)) return "notes";
  return "";
}

const QTY_START = new RegExp(`^(?:\\d|${FRAC_RE}|חצי\\b|רבע\\b|שליש\\b|קורט\\b|מעט\\b|כמה\\b)`);
/** "400 גרם חמאה (או 2 כוסות שמן זית)", "½ 2 קורט מלח" — a quantity-first, short, sentence-less line */
export function looksLikeIngredient(line) {
  const t = cleanLine(line);
  if (!t || sectionOf(t)) return false;
  if (/[.!?]\s*$/.test(t)) return false;
  if (t.split(/\s+/).length > 12) return false;
  return QTY_START.test(t);
}

/** a heading: "לזיגוג:", "👩‍🍳 אופן הכנה:", "מעצבים את הלחמניות:", short noun-phrase like "תפיחה שנייה" */
export function headingOf(line, next = "") {
  const raw = String(line ?? "");
  const t = cleanLine(stripEmojiLead(cleanLine(raw)));
  if (!t) return null;
  const colon = /[:：]\s*$/.test(t);
  const body = t.replace(/[:：]\s*$/, "").trim();
  if (!body) return null;
  if (colon && body.length <= 70 && !/[.!?]$/.test(body)) return body;
  if (hasEmojiLead(cleanLine(raw)) && body.length <= 50 && !/[.!?]$/.test(body)) return body;
  // short noun-phrase heading without a colon — only if it is followed by a longer sentence
  const words = body.split(/\s+/);
  const n = cleanLine(next);
  if (
    words.length <= 3 && !/[\d.!?,;]/.test(body) && !QTY_START.test(body) && !/ים$/.test(words[0]) && !/ות$/.test(words[0]) &&
    n && n.split(/\s+/).length >= 4
  ) return body;
  return null;
}

const escRe = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * Whole-word match of an ingredient name inside Hebrew text: allows glued prefixes (ה ו ב ל כ מ ש, up to two) and a plural
 * suffix, but never a match inside another word ("מים" is not in "חמים").
 * Returns { start, at, end } (start = word start incl. prefix, at = where the name itself starts) or null.
 */
export function findWord(text, w) {
  if (!w) return null;
  const m = new RegExp(`(^|[^\\u05d0-\\u05ea])([והבלכמש]{0,2})(${escRe(w)})((?:ים|ות)?)(?![\\u05d0-\\u05ea])`).exec(String(text));
  if (!m) return null;
  const start = m.index + m[1].length;
  return { start, at: start + m[2].length, end: start + m[2].length + m[3].length + m[4].length };
}
