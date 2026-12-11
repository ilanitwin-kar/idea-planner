import test from "node:test";
import assert from "node:assert/strict";
import { cleanV2, parseRecipeTextLocal, parseIngredientLine, autoLinkRefs, sanitizeV2, legacyFieldsFromV2 } from "../recipe-model.js";
import { normalizeFractions, cleanLine, headingOf, looksLikeIngredient } from "../lib/recipe-text.js";

/** the exact lines of the saved recipe "לחמניות שום חלק 2" as they were stored in the steps list */
const BAD_STEPS = [
  "* לתערובת התיבול:",
  "* 400 גרם חמאה (או 2 כוסות שמן זית)",
  "* 16 שיני שום, כתושות",
  "* 2 צרור פטרוזיליה, קצוצה דק",
  "* 1 צרור שמיר, קצוץ דק",
  "* 1 כפית מלח",
  "* לזיגוג:",
  "* 2 ביצים בגודל L",
  "* ½ 2 קורט מלח (או 2 קורט נדיבים)",
  "* 2 כפיות מים",
  "👩‍🍳 אופן הכנה:",
  "* מכינים את תערובת התיבול:",
  "ממיסים את החמאה, מוסיפים שום, פטרוזיליה ושמיר ומערבבים היטב.",
  "* מעצבים את הלחמניות:",
  "מרדדים את הבצק לעובי של \\frac{3}{4} ס\"מ, מורחים בתערובת וחותכים לריבועים.",
  "תפיחה שנייה",
  "מכסים ומניחים לתפוח כשעה במקום חמים.",
  "מברישים בביצה ואופים כ-25 דקות עד השחמה.",
  "מגישים חמות עם עוד קצת תערובת תיבול.",
];
const ING = [
  ["חמאה", 400, "גרם", "לתערובת התיבול"], ["שום", 16, "שן", "לתערובת התיבול"], ["פטרוזיליה", 2, "צרור", "לתערובת התיבול"],
  ["שמיר", 1, "צרור", "לתערובת התיבול"], ["מלח", 1, "כפית", "לתערובת התיבול"],
  ["בגודל L", 2, "ביצים", "לזיגוג"], ["מלח", 0.5, "קורט", "לזיגוג"], ["מים", 2, "כפית", "לזיגוג"],
];
const mkBad = () => sanitizeV2({
  type: "bake", ingredients: ING.map(([name, amount, unit, group], i) => ({ id: `i${i}`, name, amount, unit, group })),
  steps: BAD_STEPS.map((text, i) => ({ id: `s${i}`, text })),
});

test("bug fixture: ingredient lines, headings and labels never remain numbered steps", () => {
  const { v2, report } = cleanV2(mkBad(), { moveLoose: false });
  const real = v2.steps.filter((s) => !s.heading);
  assert.equal(real.length, 5);
  assert.ok(real[0].text.startsWith("ממיסים את החמאה"));
  for (const s of v2.steps) assert.ok(!/^[*•]/.test(s.text), s.text);
  assert.ok(!v2.steps.some((s) => /400 גרם|16 שיני|אופן הכנה|לזיגוג|לתערובת התיבול:?$/.test(s.text)));
  assert.deepEqual(v2.steps.filter((s) => s.heading).map((s) => s.text), ["מכינים את תערובת התיבול", "מעצבים את הלחמניות", "תפיחה שנייה"]);
  assert.ok(report.changed);
  assert.equal(v2.steps[0].heading, true);
});

test("LaTeX fraction in a real step becomes ¾", () => {
  const { v2 } = cleanV2(mkBad());
  assert.ok(v2.steps.some((s) => s.text.includes("¾ ס\"מ")));
  assert.ok(!v2.steps.some((s) => /frac|\\|\$/.test(s.text)));
  assert.equal(normalizeFractions("\\frac{1}{2} כוס, $\\frac{3}{4}$ כפית, 3/4 כוס, 1 1/2 כוסות"), "½ כוס, ¾ כפית, ¾ כוס, 1½ כוסות");
});

test("ingredient glitches: eggs keep their name, existing list is untouched otherwise", () => {
  const { v2 } = cleanV2(mkBad());
  const egg = v2.ingredients.find((i) => i.unit === "ביצים");
  assert.equal(egg.name, "ביצים");
  assert.match(egg.note, /בגודל L/);
  assert.equal(v2.ingredients.length, ING.length); // nothing duplicated by the clean-up
  assert.equal(v2.ingredients[0].group, "לתערובת התיבול");
});

test("moveLoose adds ingredient lines that were only in the steps, never twice", () => {
  const bad = mkBad();
  bad.ingredients = bad.ingredients.filter((i) => i.name !== "שמיר");
  const { v2, report } = cleanV2(bad, { moveLoose: true });
  assert.ok(v2.ingredients.some((i) => i.name === "שמיר" && i.amount === 1 && i.unit === "צרור"));
  assert.equal(report.moved.length, 1);
  assert.equal(cleanV2(v2, { moveLoose: true }).report.changed, false); // idempotent
});

test("parseIngredientLine: bullets, notes, eggs, ½ 2", () => {
  const e = parseIngredientLine("* 2 ביצים בגודל L");
  assert.deepEqual([e.amount, e.unit, e.name, e.note], [2, "ביצים", "ביצים", "בגודל L"]);
  const s = parseIngredientLine("* ½ 2 קורט מלח (או 2 קורט נדיבים)");
  assert.deepEqual([s.amount, s.unit, s.name], [2.5, "קורט", "מלח"]);
  const g = parseIngredientLine("* 16 שיני שום, כתושות");
  assert.deepEqual([g.amount, g.unit, g.name, g.note], [16, "שן", "שום", "כתושות"]);
  assert.equal(parseIngredientLine("2½ כוסות קמח").amount, 2.5);
  assert.equal(parseIngredientLine("2 ½ כוסות קמח").amount, 2.5);
  assert.equal(parseIngredientLine("• ¾ כוס סוכר").amount, 0.75);
});

test("heading / ingredient detectors", () => {
  assert.equal(headingOf("* מעצבים את הלחמניות:"), "מעצבים את הלחמניות");
  assert.equal(headingOf("👩‍🍳 אופן הכנה:"), "אופן הכנה");
  assert.equal(headingOf("תפיחה שנייה", "מכסים ומניחים לתפוח כשעה במקום חמים."), "תפיחה שנייה");
  assert.equal(headingOf("מערבבים היטב ומוסיפים שמן עד לקבלת בצק אחיד."), null);
  assert.equal(looksLikeIngredient("2 דקות מערבבים את הכל."), false);
  assert.equal(cleanLine("  •  2 כפיות מים"), "2 כפיות מים");
});

test("a real step that starts with a number is kept", () => {
  const v2 = sanitizeV2({ ingredients: [{ id: "i1", name: "קמח", amount: 2, unit: "כוס" }], steps: [{ text: "180 מעלות לחמם את התנור" }, { text: "מערבבים את הקמח." }] });
  assert.equal(cleanV2(v2).v2.steps.length, 2);
});

const WHATSAPP = `לחמניות שום חלק 2

📋 מצרכים:
*לתערובת התיבול:*
* 400 גרם חמאה (או 2 כוסות שמן זית)
* 16 שיני שום, כתושות
* 2 צרור פטרוזיליה, קצוצה דק
* 1 כפית מלח
*לזיגוג:*
* 2 ביצים בגודל L
* ½ 2 קורט מלח (או 2 קורט נדיבים)
* 2 כפיות מים

👩‍🍳 אופן הכנה:
* מכינים את תערובת התיבול:
ממיסים את החמאה, מוסיפים שום ומערבבים היטב.
* מעצבים את הלחמניות:
מרדדים את הבצק לעובי של \\frac{3}{4} ס"מ וחותכים לריבועים.
תפיחה שנייה
מכסים ומניחים לתפוח כשעה במקום חמים.
מברישים בביצה ואופים 25 דקות.`;

test("WhatsApp paste: bullets, emoji labels, headings", () => {
  const r = parseRecipeTextLocal(WHATSAPP, "text");
  assert.equal(r.title, "לחמניות שום חלק 2");
  assert.equal(r.v2.ingredients.length, 7);
  assert.deepEqual([...new Set(r.v2.ingredients.map((i) => i.group))], ["לתערובת התיבול", "לזיגוג"]);
  const egg = r.v2.ingredients.find((i) => i.unit === "ביצים");
  assert.equal(egg.name, "ביצים");
  const steps = r.v2.steps.filter((s) => !s.heading);
  assert.equal(steps.length, 4);
  assert.deepEqual(r.v2.steps.filter((s) => s.heading).map((s) => s.text), ["מכינים את תערובת התיבול", "מעצבים את הלחמניות", "תפיחה שנייה"]);
  assert.ok(steps[1].text.includes("¾"));
  assert.ok(r.v2.steps.every((s) => !/^[*•]/.test(s.text)));
  assert.ok(!r.v2.steps.some((s) => s.heading && s.timer));
  assert.equal(r.v2.steps.find((s) => /25 דקות/.test(s.text)).timer?.minutes, 25);
});

test("headings survive sanitize + legacy export, never carry refs/timers", () => {
  const v2 = autoLinkRefs(sanitizeV2({ ingredients: [{ id: "i1", name: "קמח", amount: 1, unit: "כוס" }], steps: [{ text: "תפיחה", heading: true, timer: { minutes: 5 } }, { text: "מערבבים קמח." }] }));
  assert.equal(v2.steps[0].heading, true);
  assert.equal(v2.steps[0].timer, null);
  assert.deepEqual(v2.steps[0].refs, []);
  assert.equal(v2.steps[1].refs.length, 1);
  assert.match(legacyFieldsFromV2(v2, "x").steps, /^תפיחה:\nמערבבים/);
});

test("an explicit heading she added at the end is kept; clean-up never removes it", () => {
  const v2 = sanitizeV2({ ingredients: [], steps: [{ text: "מערבבים." }, { text: "הגשה", heading: true }] });
  const r = cleanV2(v2);
  assert.equal(r.v2.steps.at(-1).heading, true);
  assert.equal(r.report.changed, false);
});

test("ingredient names match whole words only (מים is not inside חמים), prefixes allowed", async () => {
  const { findWord } = await import("../lib/recipe-text.js");
  assert.equal(findWord("מניחים לתפוח במקום חמים.", "מים"), null);
  assert.ok(findWord("מוסיפים מים ומערבבים", "מים"));
  const w = findWord("ממיסים את החמאה ומוסיפים ושמיר", "חמאה");
  assert.deepEqual([w.start, w.at], ["ממיסים את ".length, "ממיסים את ה".length]);
  assert.ok(findWord("מוסיפים ושמיר", "שמיר"));
  const v2 = autoLinkRefs(sanitizeV2({ ingredients: [{ id: "i1", name: "מים", amount: 2, unit: "כפית" }], steps: [{ text: "מכסים ומניחים במקום חמים." }, { text: "מוסיפים את המים." }] }));
  assert.equal(v2.steps[0].refs.length, 0);
  assert.equal(v2.steps[1].refs.length, 1);
});
