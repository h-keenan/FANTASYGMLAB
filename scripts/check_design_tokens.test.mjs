import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = path.join(path.dirname(fileURLToPath(import.meta.url)), "check_design_tokens.mjs");

test("tokens agree across web CSS, app theme and the shared file; off-scale literals only warn", () => {
  const out = JSON.parse(execFileSync("node", [script, "--json"], { encoding: "utf8" }));
  assert.deepEqual(out.drift, []);
  for (const kind of ["spacing", "radius", "motion"]) assert.equal(typeof out.counts.web[kind], "number");
});

test("spacing and radius ratchets (warn mode) are not exceeded by the current tree, and the rhythm tokens agree", () => {
  const out = JSON.parse(execFileSync("node", [script, "--json"], { encoding: "utf8" }));
  assert.deepEqual(out.layoutWarnings, []);
  assert.equal(typeof out.byFile, "object");
});

test("motion baseline guard is warn-only and the baseline is not exceeded by the current tree", () => {
  const out = JSON.parse(execFileSync("node", [script, "--json"], { encoding: "utf8" }));
  assert.deepEqual(out.motionWarnings, []);
});
