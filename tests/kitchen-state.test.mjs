import test from "node:test";
import assert from "node:assert/strict";
import { timerLeftMs, isRinging, endedAgoText, stageLabel, activeRecipes, scaleFactor, sanitizeV2 } from "../recipe-model.js";

test("timer left comes from the absolute end time (survives reload/background)", () => {
  const t = { endsAt: 100_000 };
  assert.equal(timerLeftMs(t, 40_000), 60_000);
  assert.equal(timerLeftMs(t, 500_000), 0);
});
test("a timer that ended while away rings until acknowledged", () => {
  assert.equal(isRinging({ endsAt: 1000 }, 5000), true);
  assert.equal(isRinging({ endsAt: 1000, ack: true }, 5000), false);
  assert.equal(isRinging({ endsAt: 9000 }, 5000), false);
  assert.equal(endedAgoText({ endsAt: 0 }, 5 * 60000), "לפני 5 דק׳");
  assert.equal(endedAgoText({ endsAt: 0 }, 5000), "");
});
test("active recipes: only started & existing recipes, newest first", () => {
  const recs = [{ id: "a" }, { id: "b" }];
  const prog = { a: { phase: "steps", step: 1, updatedAt: 1 }, b: { phase: "mise", updatedAt: 5 }, c: { phase: "steps" }, d: { target: { factor: 2 } } };
  assert.deepEqual(activeRecipes(prog, recs).map((x) => x.id), ["b", "a"]);
  assert.equal(stageLabel({ phase: "steps", step: 1 }, { steps: [1, 2, 3] }), "שלב 2/3");
  assert.equal(stageLabel({ phase: "mise" }, { steps: [] }), "הכנת מצרכים");
});
test("explicit multiplier wins over pan/servings", () => {
  const v2 = sanitizeV2({ type: "bake", servings: 4, pan: { shape: "round", diameter: 20 } });
  assert.equal(scaleFactor(v2, { factor: 3 }), 3);
  assert.equal(scaleFactor(v2, { factor: 0.5 }), 0.5);
  assert.ok(Math.abs(scaleFactor(v2, { pan: { shape: "round", diameter: 28 } }) - 1.96) < 0.01);
  assert.equal(scaleFactor(v2, { servings: 8 }), 2);
});
test("v2 no longer carries photo data in localStorage", () => {
  assert.equal("photo" in sanitizeV2({ photo: "data:image/jpeg;base64,AAAA" }), false);
});
