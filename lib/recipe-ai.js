import { generateText, Output, transcribe } from "ai";
import { gateway } from "@ai-sdk/gateway";
import { z } from "zod";
import { TRANSCRIBE_PROMPT, PARSE_DICTATION_NOTE, applyDictationCommands } from "./dictation.js";

/** Multimodal model on Vercel AI Gateway (override with AI_GATEWAY_MODEL). */
export const PARSE_MODEL = process.env.AI_GATEWAY_MODEL || "google/gemini-3.8-flash";
export const PARSE_FALLBACK_MODELS = ["google/gemini-3.5-flash", "openai/gpt-5.6-terra"];
export const TRANSCRIBE_MODEL = process.env.AI_GATEWAY_TRANSCRIBE_MODEL || "openai/gpt-transcribe";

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
    }),
  ),
  steps: z.array(
    z.object({
      text: z.string().describe("הוראת הכנה אחת, ברורה, בעברית"),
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
- אל תמציאי מצרכים או כמויות שלא מופיעים. אם משהו לא ברור השאירי null.`;

function isRetryable(err) {
  const s = Number(err?.statusCode ?? err?.status ?? 0);
  // 402/403/404: model not available on this plan/tier → try the next model
  return s === 0 || s === 402 || s === 403 || s === 404 || s === 429 || s >= 500;
}

export async function parseRecipe({ text, images = [], dictation = false }) {
  const content = [];
  if (text) content.push({ type: "text", text: `המתכון:\n${String(text).slice(0, 60000)}` });
  if (images.length) {
    content.push({ type: "text", text: "צילומי דפי המתכון (כתב יד או מודפס, לפי הסדר):" });
    for (const img of images) content.push({ type: "file", mediaType: img.mediaType || "image/jpeg", data: img.data });
  }
  let lastErr;
  for (const model of [PARSE_MODEL, ...PARSE_FALLBACK_MODELS]) {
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
 * Returns { raw, text } — raw as heard, text with spoken commands applied.
 */
export async function transcribeAudio({ data, mediaType }) {
  const model = gateway.transcriptionModel(TRANSCRIBE_MODEL);
  let res;
  try {
    res = await transcribe({ model, audio: data, mediaType, providerOptions: { openai: { language: "he", prompt: TRANSCRIBE_PROMPT } } });
  } catch (err) {
    // provider options not accepted for this model → plain call (but never mask auth/credit/rate errors)
    const s = Number(err?.statusCode ?? err?.status ?? 0);
    if (s === 401 || s === 402 || s === 429) throw err;
    res = await transcribe({ model, audio: data, mediaType });
  }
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

/** Map AI/transport errors to a short Hebrew message. */
export function hebrewError(err) {
  const name = String(err?.name ?? err?.constructor?.name ?? "");
  const status = Number(err?.statusCode ?? err?.status ?? 0);
  const msg = String(err?.message ?? "");
  if (err?.code === "bad_url") return { status: 400, error: "הקישור לא תקין. בדקי שהוא מתחיל ב-https://" };
  if (err?.code === "fetch_failed") return { status: 502, error: "לא הצלחתי לפתוח את הדף. אפשר להעתיק את טקסט המתכון ולהדביק." };
  if (/Authentication|OIDC|api key|unauthorized/i.test(name + msg) || status === 401)
    return { status: 503, error: "חיבור ה-AI עוד לא מוגדר בשרת (AI Gateway)." };
  if (/insufficient|credit|budget|payment/i.test(msg) || status === 402)
    return { status: 503, error: "נגמרו הקרדיטים ב-AI Gateway." };
  if (status === 429 || /RateLimit/i.test(name)) return { status: 429, error: "יותר מדי בקשות כרגע. נסי שוב בעוד דקה." };
  if (/NoObjectGenerated/i.test(name)) return { status: 422, error: "לא הצלחתי להבין את המתכון. נסי טקסט ברור יותר או תמונה חדה יותר." };
  return { status: 500, error: "משהו השתבש בפענוח. אפשר לנסות שוב או למלא ידנית." };
}
