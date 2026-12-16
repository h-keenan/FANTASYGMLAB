// Unit tests for the api.ts drift extractor/comparison. Run: node --test scripts/check_api_type_drift.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { extractTypes, compareTypes, checkApiTypes } from "./check_api_type_drift.mjs";
import path from "node:path";
import { fileURLToPath } from "node:url";

test("extracts interfaces and ignores comments, quote style, separators, field order", () => {
  const a = extractTypes(`export interface A {\n  /** doc */ x: 'a' | 'b';\n  y?: number | null;\n}\n`);
  const b = extractTypes(`export interface A { y?: number | null, x: "a" | "b" }\n`);
  assert.equal(a.get("A").text, b.get("A").text);
});

test("merges duplicate interface declarations", () => {
  const t = extractTypes(`export interface A {\n  x: number;\n}\nexport interface A {\n  y: string;\n}\n`);
  assert.deepEqual([...t.get("A").fields.keys()].sort(), ["x", "y"]);
});

test("detects drift, one-sided types, and optionality", () => {
  const web = extractTypes(`export interface A {\n  x: number;\n}\nexport type U = "a" | "b";\nexport interface W {\n  q: 1;\n}\n`);
  const app = extractTypes(`export interface A {\n  x?: number;\n}\nexport type U = "a" | "c";\nexport interface M {\n  q: 1;\n}\n`);
  const r = compareTypes(web, app, {});
  assert.deepEqual(r.drifted.map((d) => d.name).sort(), ["A", "U"]);
  assert.deepEqual(r.webOnly, ["W"]);
  assert.deepEqual(r.appOnly, ["M"]);
  assert.equal(r.errors.length, 2);
});

test("allowlist silences drift but stale entries fail", () => {
  const web = extractTypes(`export interface A {\n  x: number;\n}\nexport interface B {\n  y: 1;\n}\n`);
  const app = extractTypes(`export interface A {\n  x: string;\n}\nexport interface B {\n  y: 1;\n}\n`);
  assert.equal(compareTypes(web, app, { A: "known" }).errors.length, 0);
  const stale = compareTypes(web, app, { A: "known", B: "converged" });
  assert.equal(stale.errors.length, 1);
  assert.match(stale.errors[0], /^B:/);
});

test("repo api.ts files pass with the committed allowlist", () => {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  assert.deepEqual(checkApiTypes(root).errors, []);
});
