/**
 * גיבוי אופציונלי ל-Firestore. המקור נשאר ב-localStorage; אין טעינה אוטומטית מהענן.
 */
import { initializeApp } from "firebase/app";
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut,
  onAuthStateChanged,
} from "firebase/auth";
import { getFirestore, doc, setDoc, getDoc, serverTimestamp } from "firebase/firestore";

/** מפתחות שמגובים יחד (תואם לאיפוס מלא מקומי) */
export const CLOUD_SNAPSHOT_STORAGE_KEYS = [
  "idea-planner:v1",
  "idea-planner:settings:v1",
  "idea-planner:app-mode:v1",
  "idea-planner:last-known-calendar-day:v1",
  "idea-planner:day-journal:v1",
  "idea-planner:pantry:v1",
  "idea-planner:daily-timing-log:v1",
  "idea-planner:hourly-schedule:v1",
  "idea-planner:lunch-planner:v1",
  "idea-planner:recipe-progress:v1",
];

const SNAPSHOT_VERSION = 1;

/** תצורה שהורדה משרת הפרודקשן (בלי Vite בזמן build) */
let runtimeInjectedConfig = null;

function buildConfigFromViteEnv() {
  try {
    const raw = /** @type {unknown} */ (__FIREBASE_PUBLIC_CONFIG__);
    if (typeof raw === "string" && raw.length > 2) {
      const injected = JSON.parse(raw);
      if (
        injected &&
        injected.apiKey &&
        injected.authDomain &&
        injected.projectId &&
        injected.appId
      ) {
        return {
          apiKey: String(injected.apiKey),
          authDomain: String(injected.authDomain),
          projectId: String(injected.projectId),
          appId: String(injected.appId),
          storageBucket: injected.storageBucket ? String(injected.storageBucket) : undefined,
          messagingSenderId: injected.messagingSenderId ? String(injected.messagingSenderId) : undefined,
        };
      }
    }
  } catch {
    /* מקור ישן / בלי define */
  }

  const apiKey = import.meta.env.VITE_FIREBASE_API_KEY;
  const authDomain = import.meta.env.VITE_FIREBASE_AUTH_DOMAIN;
  const projectId = import.meta.env.VITE_FIREBASE_PROJECT_ID;
  const appId = import.meta.env.VITE_FIREBASE_APP_ID;
  if (!apiKey || !authDomain || !projectId || !appId) return null;
  return {
    apiKey: String(apiKey),
    authDomain: String(authDomain),
    projectId: String(projectId),
    appId: String(appId),
    storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || undefined,
    messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || undefined,
  };
}

function readFirebaseConfigFromEnv() {
  if (runtimeInjectedConfig) return runtimeInjectedConfig;
  return buildConfigFromViteEnv();
}

/**
 * בפרודקשן לעיתים אין VITE_* בזמן build — אז טוענים מ־GET /api/firebase-config (אותו דומיין).
 */
export async function loadFirebaseConfigIfNeeded() {
  if (buildConfigFromViteEnv()) return true;
  if (runtimeInjectedConfig) return true;
  try {
    const r = await fetch("/api/firebase-config", {
      credentials: "same-origin",
      cache: "no-store",
    });
    if (!r.ok) return false;
    const j = await r.json();
    if (j?.apiKey && j?.authDomain && j?.projectId && j?.appId) {
      runtimeInjectedConfig = {
        apiKey: String(j.apiKey),
        authDomain: String(j.authDomain),
        projectId: String(j.projectId),
        appId: String(j.appId),
        storageBucket: j.storageBucket ? String(j.storageBucket) : undefined,
        messagingSenderId: j.messagingSenderId ? String(j.messagingSenderId) : undefined,
      };
      return true;
    }
  } catch {
    /* ignore */
  }
  return false;
}

/** אתחול מאזין + השלמת התחברות redirect אחרי חזרה מגוגל */
export async function setupCloudBackupListeners(onUserChange) {
  await loadFirebaseConfigIfNeeded();
  if (!isCloudBackupConfigured()) {
    onUserChange?.();
    return;
  }
  const r = initCloudBackup();
  if (!r.ok) {
    onUserChange?.();
    return;
  }
  try {
    await getRedirectResult(authRef);
  } catch (e) {
    console.error(e);
  }
  onCloudAuthChanged(onUserChange);
  onUserChange?.();
}

let appRef = null;
let authRef = null;
let dbRef = null;

export function isCloudBackupConfigured() {
  return readFirebaseConfigFromEnv() !== null;
}

export function initCloudBackup() {
  const cfg = readFirebaseConfigFromEnv();
  if (!cfg) return { ok: false, reason: "no-config" };
  if (appRef) return { ok: true };
  try {
    appRef = initializeApp(cfg);
    authRef = getAuth(appRef);
    dbRef = getFirestore(appRef);
    return { ok: true };
  } catch (e) {
    console.error(e);
    return { ok: false, reason: "init-failed" };
  }
}

function snapshotDocRef(uid) {
  if (!dbRef) throw new Error("Firestore not initialized");
  return doc(dbRef, "users", uid, "snapshots", "app");
}

export function collectLocalSnapshotPayload() {
  /** @type {Record<string, string>} */
  const keys = {};
  for (const k of CLOUD_SNAPSHOT_STORAGE_KEYS) {
    try {
      const v = localStorage.getItem(k);
      if (v !== null) keys[k] = v;
    } catch {
      /* ignore */
    }
  }
  return keys;
}

function prevSnapshotDocRef(uid) {
  if (!dbRef) throw new Error("Firestore not initialized");
  return doc(dbRef, "users", uid, "snapshots", "prev");
}

/** כמה זמן גיבוי "קודם" נשאר לפני שמחליפים אותו (כך תמיד יש נקודת חזרה אחת ישנה יותר) */
const PREV_SNAPSHOT_MIN_AGE_MS = 6 * 60 * 60 * 1000;

/**
 * העלאה לענן. לפני שמחליפים את הגיבוי הקיים — מעתיקים אותו למסמך "prev"
 * (לכל היותר פעם ב־6 שעות, כדי שגיבוי אוטומטי תכוף לא ידרוס את נקודת החזרה).
 */
export async function uploadCloudSnapshot(uid, { forcePrev = false } = {}) {
  initCloudBackup();
  if (!dbRef || !authRef) throw new Error("Firebase not ready");
  const keys = collectLocalSnapshotPayload();
  try {
    const cur = await getDoc(snapshotDocRef(uid));
    if (cur.exists()) {
      const curData = cur.data();
      const prevSnap = await getDoc(prevSnapshotDocRef(uid));
      const prevAt = prevSnap.exists() ? Date.parse(prevSnap.data()?.savedAtClient ?? "") : 0;
      const old = !prevAt || Date.now() - prevAt > PREV_SNAPSHOT_MIN_AGE_MS;
      if (forcePrev || old) {
        await setDoc(prevSnapshotDocRef(uid), {
          schemaVersion: SNAPSHOT_VERSION,
          updatedAt: serverTimestamp(),
          savedAtClient: curData?.savedAtClient ?? new Date().toISOString(),
          keys: curData?.keys ?? {},
        });
      }
    }
  } catch (e) {
    console.error("prev snapshot copy failed", e);
  }
  await setDoc(snapshotDocRef(uid), {
    schemaVersion: SNAPSHOT_VERSION,
    updatedAt: serverTimestamp(),
    savedAtClient: new Date().toISOString(),
    keys,
  });
}

export async function fetchCloudSnapshot(uid, which = "app") {
  initCloudBackup();
  if (!dbRef) throw new Error("Firestore not ready");
  const snap = await getDoc(which === "prev" ? prevSnapshotDocRef(uid) : snapshotDocRef(uid));
  if (!snap.exists()) return null;
  return snap.data();
}

export async function signInCloudWithGoogle() {
  const r = initCloudBackup();
  if (!r.ok) throw new Error("Firebase לא מוגדר");
  const provider = new GoogleAuthProvider();
  try {
    await signInWithPopup(authRef, provider);
  } catch (e) {
    const code = e?.code ?? "";
    if (code === "auth/popup-closed-by-user" || code === "auth/cancelled-popup-request") throw e;
    if (code === "auth/popup-blocked" || code === "auth/operation-not-supported-in-this-environment") {
      await signInWithRedirect(authRef, provider);
      return;
    }
    throw e;
  }
}

export async function signOutCloud() {
  if (!authRef) return;
  await signOut(authRef);
}

export function getCloudUser() {
  return authRef?.currentUser ?? null;
}

/** @param {(user: import("firebase/auth").User | null) => void} callback */
export function onCloudAuthChanged(callback) {
  initCloudBackup();
  if (!authRef) return () => {};
  return onAuthStateChanged(authRef, callback);
}
