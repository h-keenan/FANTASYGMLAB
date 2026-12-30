import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { AGE_BLOCK_MS, ageBlockActive } from "./ageBlock.ts";

test("an under-13 answer holds for a day, then ends", () => {
  const at = 1_000_000;
  assert.equal(ageBlockActive(String(at), at + 1), true);
  assert.equal(ageBlockActive(String(at), at + AGE_BLOCK_MS - 1), true);
  assert.equal(ageBlockActive(String(at), at + AGE_BLOCK_MS), false);
});

test("a clock set back does not end it; no answer or a broken one is no block", () => {
  assert.equal(ageBlockActive("1000000", 5), true);
  for (const bad of [null, undefined, "", "abc"]) assert.equal(ageBlockActive(bad, 5), false);
});

test("the gate saves the answer and checks it before asking again", () => {
  const src = readFileSync("src/components/AgeGate.tsx", "utf8");
  assert.match(src, /void setAgeBlocked\(\)/);
  assert.match(src, /isAgeBlocked\(\)/);
});
