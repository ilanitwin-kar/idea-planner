import test from "node:test";
import assert from "node:assert/strict";
import { normalizePhotos, movePhoto } from "../recipe-photos.js";
const img = (n) => `data:image/jpeg;base64,AAAA${n}`;
test("old single cover becomes photo #1, source pages kept", () => {
  const v = normalizePhotos({ source: [img(9)], cover: img(1) });
  assert.deepEqual(v.gallery, [img(1)]);
  assert.equal(v.cover, img(1));
  assert.deepEqual(v.source, [img(9)]);
});
test("gallery wins and cover follows the main photo", () => {
  const v = normalizePhotos({ gallery: [img(2), img(3)], cover: img(1) });
  assert.deepEqual(v.gallery, [img(2), img(3)]);
  assert.equal(v.cover, img(2));
});
test("empty / bad records", () => {
  assert.deepEqual(normalizePhotos(undefined).gallery, []);
  assert.deepEqual(normalizePhotos({ gallery: ["nope", img(1)] }).gallery, [img(1)]);
});
test("reorder / set as main", () => {
  assert.deepEqual(movePhoto(["a", "b", "c"], 2, 0), ["c", "a", "b"]);
  assert.deepEqual(movePhoto(["a", "b", "c"], 0, 1), ["b", "a", "c"]);
  assert.deepEqual(movePhoto(["a", "b"], 5, 0), ["a", "b"]);
});
