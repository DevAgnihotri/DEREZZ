import assert from "node:assert/strict";
import { test } from "node:test";

import { capitalizeField, capitalized } from "./text.ts";

test("founder text starts with a capital letter, and so does each line of a list", () => {
  assert.equal(capitalized("gym"), "Gym");
  assert.equal(capitalized("  call walkers who left"), "  Call walkers who left");
  assert.equal(capitalized("investor call on tuesday\npart-time job\n  demo on friday"), "Investor call on tuesday\nPart-time job\n  Demo on friday");
  assert.equal(capitalized("élan"), "Élan");
});

test("only a lowercase first letter changes, and never the length", () => {
  for (const same of ["", "Gym", "3 calls", "\"quoted\"", "  ", "IOS"]) assert.equal(capitalized(same), same);
  assert.equal(capitalized("ßtraße"), "ßtraße");
  assert.equal(capitalized("julie's task. her launch"), "Julie's task. her launch");
});

test("a field is changed in place and the caret stays where it was", () => {
  const field = { value: "gym session", selectionStart: 3, selectionEnd: 3, range: [0, 0], setSelectionRange(a: number, b: number) { this.range = [a, b]; } };
  assert.equal(capitalizeField(field), "Gym session");
  assert.equal(field.value, "Gym session");
  assert.deepEqual(field.range, [3, 3]);
});
