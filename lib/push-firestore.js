/**
 * אחסון תור Push ב-Firestore (מסמך אחד) — ל-Vercel בלי SQLite.
 * עם FIREBASE_SERVICE_ACCOUNT_JSON: הכללים חוסמים לקוחות והשרת עוקף אותם. בלי: דורש כלל פתוח (ישן).
 */
import { createSign } from "node:crypto";
import { FALLBACK_FIREBASE_API_KEY, FALLBACK_FIREBASE_PROJECT_ID } from "./push-defaults.js";

function env(name) {
  return String(process.env[name] ?? "").trim();
}

export function firebaseProjectId() {
  return env("FIREBASE_PROJECT_ID") || env("VITE_FIREBASE_PROJECT_ID") || FALLBACK_FIREBASE_PROJECT_ID;
}

export function firebaseApiKey() {
  return env("FIREBASE_API_KEY") || env("VITE_FIREBASE_API_KEY") || FALLBACK_FIREBASE_API_KEY;
}

/**
 * הרשאות: מומלץ להגדיר ב-Vercel את FIREBASE_SERVICE_ACCOUNT_JSON (מפתח Service Account של הפרויקט).
 * אז השרת ניגש ל-Firestore עם הרשאת שרת (עוקפת כללי אבטחה) וכללי firestore.rules יכולים לחסום הכל ללקוחות.
 * בלי המשתנה — התנהגות ישנה: גישה עם מפתח ה-API הציבורי, שדורשת כלל פתוח (לא מומלץ).
 */
let cachedSa;
export function serviceAccount() {
  if (cachedSa !== undefined) return cachedSa;
  cachedSa = null;
  const raw = env("FIREBASE_SERVICE_ACCOUNT_JSON") || (env("FIREBASE_SERVICE_ACCOUNT_B64") ? Buffer.from(env("FIREBASE_SERVICE_ACCOUNT_B64"), "base64").toString("utf8") : "");
  if (!raw) return cachedSa;
  try {
    const j = JSON.parse(raw);
    if (j.client_email && j.private_key) cachedSa = { clientEmail: j.client_email, privateKey: String(j.private_key).replace(/\\n/g, "\n"), projectId: j.project_id || "" };
  } catch {
    console.error("FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON");
  }
  return cachedSa;
}

const b64u = (x) => Buffer.from(x).toString("base64url");
export function signServiceAccountJwt(sa, nowSec = Math.floor(Date.now() / 1000)) {
  const head = b64u(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const claim = b64u(
    JSON.stringify({
      iss: sa.clientEmail,
      scope: "https://www.googleapis.com/auth/datastore",
      aud: "https://oauth2.googleapis.com/token",
      iat: nowSec,
      exp: nowSec + 3300,
    }),
  );
  const signer = createSign("RSA-SHA256");
  signer.update(`${head}.${claim}`);
  return `${head}.${claim}.${signer.sign(sa.privateKey).toString("base64url")}`;
}

let tokenCache = { token: "", exp: 0 };
async function accessToken(sa) {
  const now = Date.now();
  if (tokenCache.token && tokenCache.exp - 60_000 > now) return tokenCache.token;
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signServiceAccountJwt(sa) }),
  });
  if (!r.ok) throw new Error(`firestore_auth_${r.status}`);
  const j = await r.json();
  tokenCache = { token: j.access_token, exp: now + Number(j.expires_in || 3000) * 1000 };
  return tokenCache.token;
}

/** { url, headers } לבקשת REST למסמך התור */
async function docRequest() {
  const sa = serviceAccount();
  const projectId = (sa && sa.projectId) || firebaseProjectId();
  if (!projectId) return null;
  const base = `https://firestore.googleapis.com/v1/projects/${projectId}/databases/(default)/documents/ideaPlannerPush/state`;
  if (sa) return { url: base, headers: { Authorization: `Bearer ${await accessToken(sa)}` } };
  const key = firebaseApiKey();
  if (!key) return null;
  return { url: `${base}?key=${encodeURIComponent(key)}`, headers: {} };
}

export function emptyPushState() {
  return { subscriptions: [], reminders: [], vapid: null };
}

export async function loadPushState() {
  try {
    const req = await docRequest();
    if (!req) return emptyPushState();
    const r = await fetch(req.url, { headers: req.headers });
    if (r.status === 404) return emptyPushState();
    if (!r.ok) {
      console.error(`push state read failed: firestore ${r.status}`);
      return emptyPushState();
    }
    const j = await r.json();
    const raw = j?.fields?.payload?.stringValue;
    if (!raw) return emptyPushState();
    const parsed = JSON.parse(raw);
    return {
      subscriptions: Array.isArray(parsed.subscriptions) ? parsed.subscriptions : [],
      reminders: Array.isArray(parsed.reminders) ? parsed.reminders : [],
      vapid: parsed.vapid && parsed.vapid.publicKey && parsed.vapid.privateKey ? parsed.vapid : null,
    };
  } catch {
    return emptyPushState();
  }
}

export async function savePushState(state) {
  const req = await docRequest();
  if (!req) throw new Error("firestore_unconfigured");
  const body = {
    fields: {
      payload: { stringValue: JSON.stringify(state) },
    },
  };
  const r2 = await fetch(req.url, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", ...req.headers },
    body: JSON.stringify(body),
  });
  if (!r2.ok) throw new Error(`firestore_write_${r2.status}`);
}

export function firestoreConfigured() {
  return !!(serviceAccount() || (firebaseProjectId() && firebaseApiKey()));
}
