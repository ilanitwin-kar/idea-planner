import test from "node:test";
import assert from "node:assert/strict";
import { gramsText, toGrams } from "../recipe-model.js";
const ing = (name, amount, unit) => ({ name, amount, unit, toTaste: false });
test("original unit first, grams approximate in parentheses", () => {
  assert.equal(gramsText(ing("קמח", 1, "כוס")), "1 כוס (≈140 גרם)");
  assert.equal(gramsText(ing("סוכר", 0.5, "כוס")), "½ כוס (≈100 גרם)");
});
test("no guessing for unknown ingredients", () => {
  assert.equal(toGrams(ing("פירורי לחם", 1, "כוס")), null);
  assert.equal(gramsText(ing("פירורי לחם", 1, "כוס")), "1 כוס");
  assert.equal(gramsText(ing("אנשובי", 2, "כף")), "2 כפות");
  assert.equal(gramsText(ing("חלב", 1, "כוס")), "1 כוס (≈240 גרם)");
});
test("grams stay exact and unconverted; amounts untouched", () => {
  const i = ing("קמח", 300, "גרם");
  assert.equal(gramsText(i), "300 גרם");
  assert.equal(i.amount, 300);
  assert.equal(gramsText(ing("אבקת קקאו", 1, "כף")), "1 כף (≈7 גרם)");
});
test("ml only for liquids", () => {
  assert.equal(gramsText(ing("שמן", 100, "מ״ל")), "100 מ״ל (≈92 גרם)");
  assert.equal(gramsText(ing("ממרח", 100, "מ״ל")), "100 מ״ל");
});
