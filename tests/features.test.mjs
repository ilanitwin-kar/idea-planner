import test from "node:test";
import assert from "node:assert/strict";
const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
const m = await import("../recipe-model.js");

test("history: add, order newest first, latest note, delete, other keys untouched", () => {
  store.set("idea-planner:recipe-progress:v1", '{"keep":1}');
  m.addHistory("r1", { at: "2026-12-01", result: "ok", note: "פחות סוכר" });
  m.addHistory("r1", { at: "2026-12-10", result: "great", note: "" });
  const list = m.historyOf("r1");
  assert.deepEqual(list.map((e) => e.at), ["2026-12-10", "2026-12-01"]);
  assert.equal(m.latestNote(list).note, "פחות סוכר");
  assert.deepEqual(m.historySummary(list), { count: 2, last: "2026-12-10", good: 1 });
  m.deleteHistory("r1", list[0].id);
  assert.equal(m.historyOf("r1").length, 1);
  assert.equal(store.get("idea-planner:recipe-progress:v1"), '{"keep":1}');
  m.dropHistory("r1");
  assert.equal(m.historyOf("r1").length, 0);
});
test("history sanitizes input", () => {
  const e = m.addHistory("r2", { at: "garbage", result: "weird", note: "x".repeat(5000) });
  assert.match(e.at, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal(e.result, "");
  assert.equal(e.note.length, 1000);
});
test("favorites toggle", () => {
  assert.equal(m.toggleFav("a"), true);
  assert.equal(m.isFav("a"), true);
  assert.equal(m.toggleFav("a"), false);
});
const R = (id, type) => ({ id, title: id, cookKind: type, v2: m.sanitizeV2({ type, ingredients: [], steps: [] }) });
test("list organization: sections only when not searching/filtering", () => {
  const recipes = [R("a", "bake"), R("b", "cook"), R("c", "bake"), R("d", "cook")];
  const recents = { b: 300, a: 200, d: 100 };
  const o = m.organizeRecipes(recipes, { recents, favs: { c: 1 } });
  assert.deepEqual(o.recent.map((r) => r.id), ["b", "a", "d"]);
  assert.deepEqual(o.favorites.map((r) => r.id), ["c"]);
  assert.equal(o.sections, true);
  assert.equal(o.all.length, 4);
  const f = m.organizeRecipes(recipes, { type: "bake", recents });
  assert.deepEqual(f.all.map((r) => r.id), ["a", "c"]);
  assert.equal(f.sections, false);
  assert.equal(m.organizeRecipes(recipes, { query: "x", recents }).sections, false);
});
test("auto timer from step text when none saved", () => {
  assert.equal(m.stepTimerOf({ text: "אופים 35 דקות", timer: null }, "bake").minutes, 35);
  assert.equal(m.stepTimerOf({ text: "מערבבים", timer: null }, "bake"), null);
  assert.equal(m.stepTimerOf({ text: "x", timer: { minutes: 5, kind: "other" } }, "bake").minutes, 5);
});
