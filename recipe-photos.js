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
const empty = () => ({ source: [], cover: "", gallery: [] });
const isImg = (x) => typeof x === "string" && x.startsWith("data:image/");
/**
 * Normalise a stored record. `gallery` = the recipe's own photos (first = main). Records written before the
 * gallery existed only have `cover`; it becomes photo #1 (read-time migration, nothing is deleted or rewritten
 * until the photos are saved again). `cover` is kept in sync with the main photo for older readers.
 */
const norm = (v) => {
  const source = Array.isArray(v?.source) ? v.source.filter(isImg) : [];
  const cover = isImg(v?.cover) ? v.cover : "";
  let gallery = Array.isArray(v?.gallery) ? v.gallery.filter(isImg) : [];
  if (!gallery.length && cover) gallery = [cover];
  return { source, cover: gallery[0] || "", gallery };
};
export { norm as normalizePhotos };

/** move photo `from` to position `to` (used for "set as main": to = 0) */
export function movePhoto(list, from, to) {
  const a = [...list];
  if (from < 0 || from >= a.length || to < 0 || to >= a.length || from === to) return a;
  const [x] = a.splice(from, 1);
  a.splice(to, 0, x);
  return a;
}
export const MAX_GALLERY = 20;
export async function loadAllPhotos() {
  try {
    const db = await open();
    const out = {};
    await new Promise((res, rej) => {
      const t = db.transaction(STORE, "readonly");
      const os = t.objectStore(STORE);
      const keys = os.getAllKeys(), vals = os.getAll();
      t.oncomplete = () => { keys.result.forEach((k, i) => { out[k] = norm(vals.result[i]); cache.set(k, out[k]); }); res(); };
      t.onerror = () => rej(t.error);
    });
    db.close();
    return out;
  } catch { return {}; }
}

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
    if (!v.source.length && !v.gallery.length) await tx("readwrite", (s) => s.delete(id));
    else await tx("readwrite", (s) => s.put(v, id));
    return true;
  } catch { return false; }
}
export async function deletePhotos(id) {
  cache.delete(id);
  try { await tx("readwrite", (s) => s.delete(id)); } catch { /* ignore */ }
}
