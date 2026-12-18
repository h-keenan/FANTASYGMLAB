import test from "node:test";
import assert from "node:assert/strict";
import { classifyAddedLine, addedLines, userSource } from "./check_copy_slop.mjs";

const EM = String.fromCharCode(0x2014);

test("python user copy with an em-dash fails", () => {
  const r = classifyAddedLine("modules/faab.py", `    rationale = "No claim ${EM} player is unavailable."`);
  assert.equal(r.fail.length, 1);
});
test("python comments and unquoted lines are ignored", () => {
  assert.equal(classifyAddedLine("modules/faab.py", `    # note ${EM} internal`).fail.length, 0);
  assert.equal(classifyAddedLine("modules/faab.py", `    some text ${EM} no quotes`).fail.length, 0);
});
test("lone dash placeholder is not copy", () => {
  assert.equal(classifyAddedLine("modules/x.py", `    return "${EM}"`).fail.length, 0);
});
test("emoji as icon fails in TS, plain glyphs do not", () => {
  assert.equal(classifyAddedLine("web-next/src/a.tsx", `<span>"\u{1F525} hot"</span>`).fail.length, 1);
  assert.equal(classifyAddedLine("web-next/src/a.tsx", `<span>"Upgrade →"</span>`).fail.length, 0);
});
test("hype words and exclamation marks warn but never fail", () => {
  const r = classifyAddedLine("web-next/src/a.tsx", `const t = "Seamless sync!";`);
  assert.equal(r.fail.length, 0);
  assert.equal(r.warn.length, 2);
});
test("test files and scripts are not user source", () => {
  assert.equal(userSource("tests/test_x.py"), false);
  assert.equal(userSource("web-next/src/a.test.tsx"), false);
  assert.equal(userSource("scripts/x.py"), false);
  assert.equal(userSource("modules/faab.py"), true);
  assert.equal(userSource("mobile/src/a.tsx"), true);
});
test("addedLines maps hunks to file line numbers", () => {
  const diff = ["--- a/modules/a.py", "+++ b/modules/a.py", "@@ -1,0 +5,2 @@", "+x = 1", "+y = 2"].join("\n");
  assert.deepEqual(addedLines(diff).map((a) => [a.file, a.line, a.text]), [["modules/a.py", 5, "x = 1"], ["modules/a.py", 6, "y = 2"]]);
});
