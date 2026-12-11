import test from "node:test";
import assert from "node:assert/strict";
import { applyDictationCommands as d, joinDictation } from "../lib/dictation.js";

test("basic marks attach to the previous word", () => {
  assert.equal(d("שלוש ביצים פסיק חצי כוס סוכר נקודה"), "שלוש ביצים, חצי כוס סוכר.");
  assert.equal(d("מה קורה סימן שאלה"), "מה קורה?");
  assert.equal(d("מצוין סימן קריאה"), "מצוין!");
  assert.equal(d("קמח נקודה ופסיק סוכר"), "קמח; סוכר");
  assert.equal(d("אופים שלוש נקודות"), "אופים…");
});

test("colon variants", () => {
  for (const c of ["נקודתיים", "נקודותיים", "שתי נקודות", "נקודתים"]) assert.equal(d(`לבצק ${c} קמח`), "לבצק: קמח", c);
});

test("ו prefix on commands", () => {
  assert.equal(d("ביצים ופסיק חלב ונקודה"), "ביצים, חלב.");
  assert.equal(d("מצרכים ונקודתיים קמח"), "מצרכים: קמח");
});

test("no false positives inside real words or phrases", () => {
  assert.equal(d("מביאים לנקודת רתיחה"), "מביאים לנקודת רתיחה");
  assert.equal(d("הנקודות האלה חשובות"), "הנקודות האלה חשובות");
  assert.equal(d("עד נקודה שבה הבצק מתפח"), "עד נקודה שבה הבצק מתפח");
  assert.equal(d("הפסיק לרתוח"), "הפסיק לרתוח");
  assert.equal(d("סימנתי שאלה"), "סימנתי שאלה");
});

test("line breaks and paragraphs", () => {
  assert.equal(d("שלב אחד נקודה ירידת שורה שלב שתיים"), "שלב אחד.\nשלב שתיים");
  assert.equal(d("שלב אחד שורה חדשה שלב שתיים"), "שלב אחד\nשלב שתיים");
  assert.equal(d("מצרכים נקודתיים קמח פסקה חדשה הכנה נקודתיים מערבבים"), "מצרכים: קמח\n\nהכנה: מערבבים");
});

test("never produces more than one blank line, and trims", () => {
  assert.equal(d("א פסקה חדשה ירידת שורה פסקה חדשה ב"), "א\n\nב");
  assert.equal(d("  ירידת שורה  א  "), "א");
});

test("existing punctuation from the transcriber is not doubled", () => {
  assert.equal(d("שלוש ביצים, פסיק, חלב. נקודה"), "שלוש ביצים, חלב.");
  assert.equal(d("קמח נקודה."), "קמח.");
  assert.equal(d("קמח, נקודה, סוכר"), "קמח. סוכר");
});

test("parentheses and dash", () => {
  assert.equal(d("קמח פותחים סוגריים מנופה סוגרים סוגריים וסוכר"), "קמח (מנופה) וסוכר");
  assert.equal(d("קמח סוגריים פותחים מנופה סוגריים סוגרים"), "קמח (מנופה)");
  assert.equal(d("בצק מקף רך"), "בצק - רך");
});

test("headings: known section names close themselves and get a colon", () => {
  assert.equal(d("כותרת מצרכים שלוש ביצים"), "מצרכים:\nשלוש ביצים");
  assert.equal(d("כותרת לבצק קמח סוכר"), "לבצק:\nקמח סוכר");
  assert.equal(d("כותרת אופן הכנה מערבבים"), "אופן הכנה:\nמערבבים");
  assert.equal(d("כותרת אופן ההכנה נקודתיים מערבבים"), "אופן ההכנה:\nמערבבים");
});

test("headings: a title ends at an explicit line break and gets no colon", () => {
  assert.equal(d("כותרת עוגת שוקולד של סבתא ירידת שורה כותרת מצרכים קמח"), "עוגת שוקולד של סבתא\n\nמצרכים:\nקמח");
  assert.equal(d("כותרת עוגת שוקולד נקודה מצרכים נקודתיים קמח"), "עוגת שוקולד\nמצרכים: קמח");
});

test("heading goes after a blank line when text precedes it", () => {
  assert.equal(d("עוגה טעימה נקודה כותרת מצרכים קמח"), "עוגה טעימה.\n\nמצרכים:\nקמח");
});

test("bullets", () => {
  assert.equal(d("מצרכים נקודתיים סעיף קמח סעיף סוכר"), "מצרכים:\n- קמח\n- סוכר");
  assert.equal(d("סעיף חדש מלח"), "- מלח");
});

test("explicit line breaks in the source are kept", () => {
  assert.equal(d("שורה ראשונה\nשורה שנייה נקודה"), "שורה ראשונה\nשורה שנייה.");
  assert.equal(d("א\n\nב"), "א\n\nב");
});

test("idempotent on already-written text", () => {
  const t = "מצרכים:\nשלוש ביצים, חלב.\n\nהכנה:\nמערבבים.";
  assert.equal(d(t), t);
  assert.equal(d(d("ביצים פסיק חלב נקודה ירידת שורה כותרת הכנה מערבבים")), d("ביצים פסיק חלב נקודה ירידת שורה כותרת הכנה מערבבים"));
});

test("empty / junk input", () => {
  assert.equal(d(""), "");
  assert.equal(d(null), "");
  assert.equal(d("נקודה"), "");
});

test("joinDictation keeps structure", () => {
  assert.equal(joinDictation("שלום.", "עולם"), "שלום. עולם");
  assert.equal(joinDictation("מצרכים:\n", "קמח"), "מצרכים:\nקמח");
  assert.equal(joinDictation("", " קמח "), "קמח");
});

import { liveDisplay } from "../lib/dictation.js";
test("live display shows interim words immediately and applies commands to everything heard", () => {
  assert.equal(liveDisplay("", "", "שלוש ביצים"), "שלוש ביצים");
  assert.equal(liveDisplay("", "שלוש ביצים פסיק", "חצי כוס"), "שלוש ביצים, חצי כוס");
  assert.equal(liveDisplay("מצרכים:", "קמח", ""), "מצרכים: קמח");
  assert.equal(liveDisplay("הקדמה", "", ""), "הקדמה");
});
