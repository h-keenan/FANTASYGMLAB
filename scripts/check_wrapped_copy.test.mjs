import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";

import { check, codeLines } from "./check_wrapped_copy.mjs";

function tree(web, app, extra = {}) {
  const root = mkdtempSync(path.join(tmpdir(), "wrapped-copy-"));
  for (const [side, files] of [["web-next", web], ["mobile", app]]) {
    for (const [rel, body] of Object.entries(files)) {
      if (body === undefined) continue;
      const full = path.join(root, side, rel);
      mkdirSync(path.dirname(full), { recursive: true });
      writeFileSync(full, body);
    }
  }
  for (const [rel, body] of Object.entries(extra)) {
    const full = path.join(root, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, body);
  }
  return root;
}

const same = { "src/lib/wrappedDeck.ts": "export const A = 1;\n", "src/lib/wrapped.ts": "export const B = 2;\n", "src/lib/wrappedRecap.ts": "export const C = 3;\n" };

test("identical twins pass", () => {
  assert.deepEqual(check(tree(same, same)), []);
});

test("a drifted copy fails and names the file", () => {
  const errors = check(tree(same, { ...same, "src/lib/wrappedDeck.ts": "export const A = 2;\n" }));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /wrappedDeck\.ts: the web and app copies differ/);
});

test("a missing twin fails", () => {
  const errors = check(tree(same, { ...same, "src/lib/wrappedDeck.ts": undefined }));
  assert.equal(errors.length, 1);
  assert.match(errors[0], /wrappedDeck\.ts: missing/);
  const recap = check(tree(same, { ...same, "src/lib/wrappedRecap.ts": undefined }));
  assert.match(recap[0], /wrappedRecap\.ts: missing/);
});

test("an em-dash in copy fails but one in a comment does not", () => {
  const bad = tree(same, same, { "web-next/src/components/SeasonWrappedDeck.tsx": 'const x = "a — b";\n' });
  assert.match(check(bad)[0], /em-dash/);
  const ok = tree(same, same, { "web-next/src/components/SeasonWrappedDeck.tsx": "// a — b\n/* c — d */\nconst x = 1;\n" });
  assert.deepEqual(check(ok), []);
  assert.equal(codeLines("a // —\nb")[0].includes("—"), false);
});
