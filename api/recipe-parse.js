import { parseRecipe, transcribeAudio, fetchPage, recipeTextFromJsonLd, pageText, hebrewError, PARSE_MODEL } from "../lib/recipe-ai.js";

function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try { return JSON.parse(req.body); } catch { return {}; }
  }
  return {};
}
function dataUrlPart(s) {
  const m = /^data:([^;,]+)?(?:;base64)?,(.*)$/s.exec(String(s ?? ""));
  return m ? { mediaType: m[1] || "application/octet-stream", data: m[2] } : null;
}

/**
 * POST /api/recipe-parse
 * { mode: "text", text } | { mode: "url", url } | { mode: "photo", images: [dataUrl] }
 * | { mode: "voice", text? (already-punctuated transcript), audio?: dataUrl }
 * | { mode: "transcribe", audio: dataUrl }  → { transcript (raw), text (spoken punctuation applied) } only, no parsing
 * → { recipe, text?, transcript?, model } or { error (Hebrew), fallbackText? }
 */
export default async function handler(req, res) {
  if (req.method === "GET") {
    res.status(200).json({ ok: true, model: PARSE_MODEL });
    return;
  }
  if (req.method !== "POST") {
    res.status(405).json({ error: "method_not_allowed" });
    return;
  }
  const body = readBody(req);
  const mode = String(body.mode ?? "text");
  let fallbackText = "";
  let transcript;
  try {
    let text = String(body.text ?? "").trim();
    let images = [];
    if (mode === "url") {
      const html = await fetchPage(body.url);
      const ld = recipeTextFromJsonLd(html);
      text = ld || pageText(html);
      fallbackText = text;
      if (!ld && text.length < 80) {
        res.status(422).json({ error: "לא מצאתי מתכון בדף הזה. אפשר להעתיק את הטקסט ולהדביק.", fallbackText });
        return;
      }
      text = `${ld ? "(נתוני Recipe מובנים מהדף)" : "(טקסט הדף — התעלמי מתפריטים ופרסומות)"}\nכתובת: ${body.url}\n\n${text}`;
    } else if (mode === "photo") {
      images = (Array.isArray(body.images) ? body.images : []).slice(0, 8).map(dataUrlPart).filter(Boolean);
      if (!images.length) {
        res.status(400).json({ error: "לא התקבלה תמונה." });
        return;
      }
    } else if ((mode === "voice" && !text && body.audio) || mode === "transcribe") {
      const audio = dataUrlPart(body.audio);
      if (!audio) {
        res.status(400).json({ error: "ההקלטה לא התקבלה." });
        return;
      }
      const heard = await transcribeAudio(audio);
      transcript = heard.raw;
      text = heard.text.trim();
      fallbackText = text;
      if (!text) {
        res.status(422).json({ error: "לא שמעתי מילים בהקלטה. נסי שוב קרוב יותר לטלפון." });
        return;
      }
      if (mode === "transcribe") {
        res.status(200).json({ transcript, text });
        return;
      }
    }
    if (mode !== "url" && mode !== "photo") fallbackText = text;
    if (!text && !images.length) {
      res.status(400).json({ error: "אין טקסט לפענח." });
      return;
    }
    const { recipe, model } = await parseRecipe({ text, images, dictation: mode === "voice" });
    res.status(200).json({ recipe, model, transcript, text: mode === "voice" ? text : fallbackText });
  } catch (err) {
    const e = hebrewError(err);
    console.error("recipe-parse failed", `mode=${mode}`, err?.name, err?.statusCode, err?.message, `→ ${e.code}`);
    res.status(e.status).json({ error: e.error, code: e.code, fallbackText, transcript });
  }
}
