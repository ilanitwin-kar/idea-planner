/**
 * Recipe photos live in IndexedDB (NOT localStorage, so the recipes blob never bloats):
 *   key = recipe id → { source: [dataURL…]  (the photographed pages, ~1600px JPEG),
 *                       cover: dataURL|""   (optional chosen recipe photo) }
 * Everything fails soft: if IndexedDB is unavailable the recipe still works, just without photos.
 */
const DB = "idea-planner-recipe-photos";
const STORE = "photos";
const cache = new Map();

function open() {
  return new Promise((res, rej) => {
    if (typeof indexedDB === "undefined") return rej(new Error("no idb"));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const db = await open();
  try {
    return await new Promise((res, rej) => {
      const t = db.transaction(STORE, mode);
      const req = fn(t.objectStore(STORE));
      t.oncomplete = () => res(req?.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error);
    });
  } finally { db.close(); }
}
const empty = () => ({ source: [], cover: "" });
const norm = (v) => ({ source: Array.isArray(v?.source) ? v.source.filter((x) => typeof x === "string") : [], cover: typeof v?.cover === "string" ? v.cover : "" });

export const photosCached = (id) => cache.get(id) || null;
export async function loadPhotos(id) {
  if (!id) return empty();
  try {
    const v = norm(await tx("readonly", (s) => s.get(id)));
    cache.set(id, v);
    return v;
  } catch { return cache.get(id) || empty(); }
}
export async function savePhotos(id, photos) {
  const v = norm(photos);
  cache.set(id, v);
  try {
    if (!v.source.length && !v.cover) await tx("readwrite", (s) => s.delete(id));
    else await tx("readwrite", (s) => s.put(v, id));
    return true;
  } catch { return false; }
}
export async function deletePhotos(id) {
  cache.delete(id);
  try { await tx("readwrite", (s) => s.delete(id)); } catch { /* ignore */ }
}
