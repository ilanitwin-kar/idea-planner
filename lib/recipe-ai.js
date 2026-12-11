import { generateText, Output, transcribe } from "ai";
import { gateway } from "@ai-sdk/gateway";
import { z } from "zod";
import { normalizeSourceText } from "./recipe-text.js";
import { TRANSCRIBE_PROMPT, PARSE_DICTATION_NOTE, applyDictationCommands } from "./dictation.js";

/**
 * Models on Vercel AI Gateway. The team is on the AI Gateway FREE tier, which only allows
 * "free tier" models (https://vercel.com/ai-gateway/models?freeTier=true). Defaults below are free-tier
 * models that accept images and support structured output.
 * Env overrides (comma-separated lists allowed):
 *   AI_GATEWAY_MODEL             parse model(s), first = primary
 *   AI_GATEWAY_FALLBACK_MODELS   extra parse models tried after the primary
 *   AI_GATEWAY_TRANSCRIBE_MODEL  transcription model(s) for voice
 */
const list = (v) => String(v ?? "").split(",").map((x) => x.trim()).filter(Boolean);
const uniq = (a) => [...new Set(a)];

export const DEFAULT_PARSE_MODELS = ["google/gemini-2.5-flash", "google/gemini-2.5-flash-lite", "openai/gpt-4.1-mini"];
export const DEFAULT_TRANSCRIBE_MODELS = ["openai/gpt-4o-transcribe", "openai/gpt-4o-mini-transcribe", "openai/whisper-1"];

const envParse = list(process.env.AI_GATEWAY_MODEL);
export const PARSE_MODELS = uniq(envParse.length ? [...envParse, ...list(process.env.AI_GATEWAY_FALLBACK_MODELS)] : [...DEFAULT_PARSE_MODELS, ...list(process.env.AI_GATEWAY_FALLBACK_MODELS)]);
export const PARSE_MODEL = PARSE_MODELS[0];
export const PARSE_FALLBACK_MODELS = PARSE_MODELS.slice(1);
const envTr = list(process.env.AI_GATEWAY_TRANSCRIBE_MODEL);
export const TRANSCRIBE_MODELS = envTr.length ? uniq(envTr) : DEFAULT_TRANSCRIBE_MODELS;
export const TRANSCRIBE_MODEL = TRANSCRIBE_MODELS[0];

const nullableNum = z.number().nullable();

export const recipeSchema = z.object({
  title: z.string().describe("שם המתכון בעברית"),
  type: z.enum(["bake", "cook"]).describe("bake = אפייה (עוגות, לחמים, עוגיות, מאפים), cook = בישול"),
  servings: nullableNum.describe("מספר מנות, אם ידוע"),
  pan: z
    .object({
      shape: z.enum(["round", "rect", "square"]),
      diameter: nullableNum.describe("קוטר בס״מ לתבנית עגולה"),
      width: nullableNum.describe("רוחב בס״מ"),
      length: nullableNum.describe("אורך בס״מ"),
    })
    .nullable()
    .describe("תבנית אפייה, רק אם צוינה"),
  ovenTemp: nullableNum.describe("טמפרטורת תנור במעלות צלזיוס"),
  ingredients: z.array(
    z.object({
      id: z.string().describe("מזהה קצר ייחודי: i1, i2, ..."),
      name: z.string().describe("שם המצרך בלבד, בלי הכמות"),
      amount: nullableNum.describe("כמות מספרית (חצי = 0.5). null אם אין"),
      unit: z.string().describe("יחידה: גרם, ק״ג, מ״ל, ליטר, כוס, כף, כפית, יח׳, ביצים, קורט, שקית, חבילה — או ריק"),
      toTaste: z.boolean().describe("true אם כתוב לפי הטעם"),
      group: z.string().describe("קבוצה כמו 'לבצק', 'לקרם', 'למילוי' — או ריק"),
      note: z.string().describe("הערת הכנה/גודל למצרך, כמו 'כתושות', 'קצוץ דק', 'בגודל L', 'או 2 כוסות שמן' — או ריק. לא חלק מהשם"),
    }),
  ),
  steps: z.array(
    z.object({
      text: z.string().describe("הוראת הכנה אחת, ברורה, בעברית. לא שורת מצרך ולא כותרת מצרכים"),
      heading: z.boolean().describe("true רק אם זו כותרת של קבוצת שלבים ('מעצבים את הלחמניות', 'תפיחה שנייה') ולא הוראה"),
      refs: z
        .array(z.object({ ing: z.string().describe("id של מצרך"), amount: nullableNum.describe("כמות שמשתמשים בה בשלב הזה אם רק חלק מהמצרך") }))
        .describe("המצרכים שמשתמשים בהם בשלב הזה"),
      timer: z
        .object({ minutes: z.number(), kind: z.enum(["proofing", "chilling", "baking", "cooking", "other"]) })
        .nullable()
        .describe("טיימר אם בשלב יש זמן המתנה/אפייה/בישול/התפחה/קירור"),
      temp: nullableNum.describe("טמפרטורה בשלב הזה אם יש"),
    }),
  ),
  notes: z.string().describe("טיפים והערות, או ריק"),
});

const SYSTEM = `את עוזרת מטבח שממירה מתכונים למבנה נתונים. כל הטקסט בעברית (תרגמי אם המקור בשפה אחרת).
- זהי אם זו אפייה (bake) או בישול (cook).
- פצלי כל מצרך לשם, כמות מספרית ויחידה. שברים: חצי=0.5, רבע=0.25, 1½=1.5.
- אם יש כותרות כמו "לבצק:" או "לקרם:" שימי אותן ב-group של המצרכים שתחתן.
- פצלי את ההוראות לשלבים קצרים, ולכל שלב קשרי את המצרכים שבשימוש (refs לפי id).
- זהי זמנים ("אופים 35 דקות", "להתפיח שעה") כטיימר בדקות עם סוג: proofing התפחה, chilling קירור/מקרר, baking אפייה בתנור, cooking בישול/טיגון על האש, other כל זמן אחר (לישה, מנוחה). וזהי טמפרטורות.
- שלבי ההכנה (steps) מכילים הוראות הכנה בלבד: לעולם לא שורות מצרכים (למשל "400 גרם חמאה"), לא כותרות של רשימת המצרכים ("לזיגוג:", "לתערובת התיבול:") ולא את התווית "אופן הכנה". כל שורת מצרך שייכת רק לרשימת המצרכים.
- כותרת של קבוצת שלבים בתוך ההכנה (למשל "מעצבים את הלחמניות:", "תפיחה שנייה") היא רשומה עם heading=true והטקסט שלה בלבד, בלי נקודתיים ובלי refs ובלי טיימר.
- הסירי תבליטים וסימנים (* • - ו-אימוג'י) מתחילת שורות, וגם סימוני עיצוב של וואטסאפ (*מודגש*).
- שברים כתבי כתווים רגילים: ½ ¼ ¾ ⅓ — לעולם לא LaTeX (\\frac{3}{4}) ולא $...$. בשדה amount כתבי מספר (¾=0.75). כמו "2½" הוא 2.5.
- "2 ביצים בגודל L": name="ביצים", unit="ביצים", amount=2, note="בגודל L". "16 שיני שום, כתושות": name="שום", unit="שן", note="כתושות". הערות בסוגריים או אחרי פסיק הולכות ל-note ולא לשם.
- אל תמציאי מצרכים או כמויות שלא מופיעים. אם משהו לא ברור השאירי null.`;

function isRetryable(err0) {
  const err = unwrap(err0);
  const s = Number(err?.statusCode ?? err?.status ?? 0);
  const code = hebrewError(err).code;
  if (["needs_card", "no_credits", "budget", "auth"].includes(code)) return false; // account-level: other models fail the same way
  // 402/403/404: model not available on this plan/tier → try the next model
  return s === 0 || s === 402 || s === 403 || s === 404 || s === 429 || s >= 500;
}

export async function parseRecipe({ text, images = [], dictation = false }) {
  const content = [];
  if (text) content.push({ type: "text", text: `המתכון:\n${normalizeSourceText(String(text)).slice(0, 60000)}` });
  if (images.length) {
    content.push({ type: "text", text: "צילומי דפי המתכון (כתב יד או מודפס, לפי הסדר):" });
    for (const img of images) content.push({ type: "file", mediaType: img.mediaType || "image/jpeg", data: img.data });
  }
  let lastErr;
  for (const model of PARSE_MODELS) {
    try {
      const { output } = await generateText({
        model,
        system: dictation ? `${SYSTEM}\n\n${PARSE_DICTATION_NOTE}` : SYSTEM,
        messages: [{ role: "user", content }],
        output: Output.object({ schema: recipeSchema }),
      });
      return { recipe: output, model };
    } catch (err) {
      lastErr = err;
      if (!isRetryable(err)) break;
    }
  }
  throw lastErr;
}

/**
 * Transcribe a dictation. Hebrew + a prompt that keeps spoken punctuation as words; some transcribers
 * convert them to marks on their own, so the result goes through the same post-processor either way.
 * Tries the transcription models in order (all free-tier by default).
 * Returns { raw, text } — raw as heard, text with spoken commands applied.
 */
export async function transcribeAudio({ data, mediaType }) {
  let res;
  let lastErr;
  for (const id of TRANSCRIBE_MODELS) {
    const model = gateway.transcriptionModel(id);
    try {
      try {
        res = await transcribe({ model, audio: data, mediaType, providerOptions: { openai: { language: "he", prompt: TRANSCRIBE_PROMPT } } });
      } catch (err) {
        // provider options not accepted for this model → plain call (but never mask auth/credit/rate/tier errors)
        const s = Number(unwrap(err)?.statusCode ?? unwrap(err)?.status ?? 0);
        if (s === 401 || s === 402 || s === 403 || s === 429) throw err;
        res = await transcribe({ model, audio: data, mediaType });
      }
      lastErr = null;
      break;
    } catch (err) {
      lastErr = err;
      if (!isRetryable(err)) throw err;
    }
  }
  if (lastErr) throw lastErr;
  const raw = String(res.text ?? "").trim();
  return { raw, text: applyDictationCommands(raw) };
}

/* ---------- link import ---------- */

function isPrivateHost(host) {
  return /^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[?::1\]?$)/i.test(host) || /^172\.(1[6-9]|2\d|3[01])\./.test(host) || host.endsWith(".internal") || host.endsWith(".local");
}

export async function fetchPage(rawUrl) {
  let url;
  try {
    url = new URL(String(rawUrl).trim());
  } catch {
    throw Object.assign(new Error("bad_url"), { code: "bad_url" });
  }
  if (!/^https?:$/.test(url.protocol) || isPrivateHost(url.hostname)) throw Object.assign(new Error("bad_url"), { code: "bad_url" });
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 12000);
  try {
    const r = await fetch(url, {
      signal: ctrl.signal,
      redirect: "follow",
      headers: { "user-agent": "Mozilla/5.0 (compatible; IdeaPlannerRecipeImport/1.0)", "accept-language": "he,en;q=0.8" },
    });
    if (!r.ok) throw Object.assign(new Error(`http_${r.status}`), { code: "fetch_failed", status: r.status });
    const html = (await r.text()).slice(0, 2_000_000);
    return html;
  } catch (err) {
    if (err.code) throw err;
    throw Object.assign(new Error("fetch_failed"), { code: "fetch_failed" });
  } finally {
    clearTimeout(t);
  }
}

function flattenInstructions(x, out = []) {
  if (!x) return out;
  if (typeof x === "string") {
    x.split(/\n+/).map((s) => s.trim()).filter(Boolean).forEach((s) => out.push(s));
  } else if (Array.isArray(x)) x.forEach((y) => flattenInstructions(y, out));
  else if (typeof x === "object") {
    if (x["@type"] === "HowToSection") {
      if (x.name) out.push(`${x.name}:`);
      flattenInstructions(x.itemListElement, out);
    } else flattenInstructions(x.text || x.name, out);
  }
  return out;
}
const decode = (s) => String(s ?? "").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;|&#039;/g, "'").replace(/\s+/g, " ").trim();

/** Find a schema.org Recipe in JSON-LD and turn it into plain recipe text. */
export function recipeTextFromJsonLd(html) {
  const blocks = [...String(html).matchAll(/<script[^>]+application\/ld\+json[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]);
  const found = [];
  const walk = (n) => {
    if (!n || typeof n !== "object") return;
    if (Array.isArray(n)) return n.forEach(walk);
    const t = n["@type"];
    if (t === "Recipe" || (Array.isArray(t) && t.includes("Recipe"))) found.push(n);
    if (n["@graph"]) walk(n["@graph"]);
  };
  for (const b of blocks) {
    try { walk(JSON.parse(b.trim())); } catch { /* ignore broken block */ }
  }
  const r = found[0];
  if (!r) return null;
  const lines = [decode(r.name)];
  const y = Array.isArray(r.recipeYield) ? r.recipeYield[0] : r.recipeYield;
  if (y) lines.push(`כמות: ${decode(y)}`);
  lines.push("", "מצרכים:");
  (r.recipeIngredient || r.ingredients || []).forEach((i) => lines.push(decode(i)));
  lines.push("", "אופן הכנה:");
  flattenInstructions(r.recipeInstructions).forEach((s) => lines.push(decode(s)));
  if (r.description) lines.push("", `הערות: ${decode(r.description)}`);
  return lines.join("\n");
}

export function pageText(html) {
  const s = String(html)
    .replace(/<(script|style|noscript|svg|nav|footer|header)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|li|h\d|div|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  return decode(s.replace(/\n/g, " ⏎ ")).replace(/ ⏎ /g, "\n").replace(/\n{2,}/g, "\n").slice(0, 40000);
}

/** Unwrap SDK retry wrappers / causes so the real upstream error (status, message) is inspected. */
function unwrap(err) {
  const seen = new Set();
  let e = err;
  while (e && !seen.has(e)) {
    seen.add(e);
    if (e.lastError) e = e.lastError;
    else if (e.cause && (e.statusCode == null && e.status == null)) e = e.cause;
    else break;
  }
  return e ?? err;
}

/**
 * Map AI/transport errors to a short Hebrew message + a machine code (for the client / logs).
 * Codes: bad_url, fetch_failed, needs_card, no_credits, budget, auth, rate_limit, model_unavailable, bad_output, too_large, unknown
 */
export function hebrewError(err0) {
  const err = unwrap(err0);
  const name = String(err?.name ?? err?.constructor?.name ?? "");
  const status = Number(err?.statusCode ?? err?.status ?? 0);
  const msg = `${err?.message ?? ""} ${typeof err?.responseBody === "string" ? err.responseBody : ""} ${err?.data ? safeJson(err.data) : ""}`;
  const out = (status, code, error) => ({ status, code, error });
  if (err?.code === "bad_url" || err0?.code === "bad_url") return out(400, "bad_url", "הקישור לא תקין. בדקי שהוא מתחיל ב-https://");
  if (err?.code === "fetch_failed" || err0?.code === "fetch_failed") return out(502, "fetch_failed", "לא הצלחתי לפתוח את הדף. אפשר להעתיק את טקסט המתכון ולהדביק.");
  if (status === 413 || /payload too large|request entity too large|FUNCTION_PAYLOAD_TOO_LARGE/i.test(msg))
    return out(413, "too_large", "הקובץ גדול מדי. נסי תמונה אחת בכל פעם.");
  // Free AI Gateway credit needs a payment method on the team — this is NOT "credits ran out".
  if (/add a credit card|payment method|customer_verification_required|verify/i.test(msg))
    return out(503, "needs_card", "הקרדיט החינמי של AI Gateway עוד לא הופעל: צריך להוסיף כרטיס אשראי בחשבון Vercel (לא מחויב כלום על הקרדיט החינמי). בינתיים אפשר למלא ידנית.");
  if (/budget/i.test(msg) || /quota_for_entity_exceeded/i.test(msg))
    return out(503, "budget", "הגעת למגבלת התקציב שהוגדרה ל-AI Gateway.");
  if (status === 402 || /insufficient (funds|credit|balance)|no credits|out of credits|positive credit balance/i.test(msg))
    return out(503, "no_credits", "אין יתרת קרדיטים ב-AI Gateway. צריך לטעון קרדיטים בחשבון Vercel.");
  if (/Authentication|OIDC|api key|unauthorized/i.test(name + msg) || status === 401)
    return out(503, "auth", "חיבור ה-AI עוד לא מוגדר בשרת (AI Gateway).");
  if (/free tier users do not have access|not available on the free tier|freeTier=true/i.test(msg))
    return out(503, "model_not_free", "מודל ה-AI שהוגדר לא זמין במסלול החינמי של AI Gateway. צריך להגדיר מודל שזמין במסלול החינמי.");
  if (status === 403) return out(503, "forbidden", "הגישה ל-AI Gateway נדחתה. צריך לבדוק את ההגדרות בחשבון Vercel.");
  if (status === 429 || /RateLimit/i.test(name)) return out(429, "rate_limit", "יותר מדי בקשות כרגע. נסי שוב בעוד דקה.");
  if (status === 404 || /ModelNotFound|model .* not found/i.test(name + msg)) return out(503, "model_unavailable", "מודל ה-AI לא זמין כרגע. אפשר לנסות שוב מאוחר יותר או למלא ידנית.");
  if (/NoObjectGenerated/i.test(name)) return out(422, "bad_output", "לא הצלחתי להבין את המתכון. נסי טקסט ברור יותר או תמונה חדה יותר.");
  return out(500, "unknown", "משהו השתבש בפענוח. אפשר לנסות שוב או למלא ידנית.");
}

function safeJson(x) {
  try { return JSON.stringify(x); } catch { return ""; }
}
