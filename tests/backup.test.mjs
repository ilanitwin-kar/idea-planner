import test from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => void store.set(k, String(v)),
  removeItem: (k) => void store.delete(k),
  key: (i) => [...store.keys()][i] ?? null,
  get length() { return store.size; },
};
const B = await import("../backup.js");

test("merge keeps device data, adds missing items by id, never deletes", () => {
  const stats = { added: 0, kept: 0 };
  const out = B.mergeValue([{ id: "a", t: "local" }, { id: "b", t: "x" }], [{ id: "a", t: "cloud" }, { id: "c", t: "new" }], stats);
  assert.deepEqual(out.map((x) => x.id), ["a", "b", "c"]);
  assert.equal(out[0].t, "local");
  assert.equal(stats.added, 1);
  assert.equal(stats.kept, 1);
});

test("restore plan: preview does not write; apply writes; auto-snapshot is taken; untouched keys stay", () => {
  const ideasKey = "idea-planner:v1";
  store.set(ideasKey, JSON.stringify({ ideas: [{ id: "i1" }] }));
  const lunchKey = B.BACKUP_SECTIONS.find((s) => !s.legacy && s.key.includes("lunch"))?.key;
  assert.ok(lunchKey);
  store.set(lunchKey, JSON.stringify({ dishes: [{ id: "d1" }] }));
  const before = new Map(store);
  const plan = B.planRestore({ [lunchKey]: { dishes: [{ id: "d1" }, { id: "d2" }] } }, "merge");
  assert.deepEqual([...store], [...before], "planning must not write");
  assert.equal(plan.length, 1);
  const snap = B.saveAutoBackup("test");
  assert.ok(snap.ok);
  B.applyPlan(plan);
  assert.equal(JSON.parse(store.get(lunchKey)).dishes.length, 2);
  assert.equal(store.get(ideasKey), before.get(ideasKey), "legacy ideas key untouched");
  assert.equal(B.listAutoBackups().length, 1);
});

test("legacy export contains ideas + pantry only and keeps keys", () => {
  store.set("idea-planner:pantry:v1", JSON.stringify({ items: [{ id: "p1" }] }));
  const f = B.buildBackupFile(B.LEGACY_KEYS, "legacy");
  assert.equal(f.format, "idea-planner-backup");
  assert.deepEqual(Object.keys(f.data).sort(), ["idea-planner:pantry:v1", "idea-planner:v1"]);
  assert.ok(store.has("idea-planner:pantry:v1"));
});

test("normalizeBackup rejects foreign files", () => {
  assert.throws(() => B.normalizeBackup({ hello: 1 }));
});
