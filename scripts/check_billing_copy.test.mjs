import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, TWIN } from "./check_billing_copy.mjs";

function tree(web, app) {
  const root = mkdtempSync(path.join(os.tmpdir(), "billing-copy-"));
  for (const [dir, src] of [["web-next", web], ["mobile", app]]) {
    mkdirSync(path.dirname(path.join(root, dir, TWIN)), { recursive: true });
    writeFileSync(path.join(root, dir, TWIN), src);
  }
  return root;
}

test("repo copies are identical and clean", () => assert.deepEqual(check(), []));
test("identical copies pass", () => assert.deepEqual(check(tree('export const A = "x";\n', 'export const A = "x";\n')), []));
test("differing copies fail", () => assert.equal(check(tree('export const A = "x";\n', 'export const A = "y";\n')).length, 1));
test("em-dash in copy fails, in a comment passes", () => {
  assert.equal(check(tree('export const A = "a — b";\n', 'export const A = "a — b";\n')).length, 1);
  assert.deepEqual(check(tree('// a — b\nexport const A = "x";\n', '// a — b\nexport const A = "x";\n')), []);
});
