import assert from "node:assert/strict";
import test from "node:test";
import { scanApp, scanWeb } from "./check_tap_targets.mjs";

test("app: a 36pt pressable without hitSlop is flagged, with enough hitSlop or tap-ok it is not", () => {
  assert.equal(scanApp(`<Pressable style={{ height: 36 }} onPress={f}>`, "a.tsx").length, 1);
  assert.equal(scanApp(`<Pressable style={{ height: 36 }} hitSlop={{ top: 4, bottom: 4 }} onPress={f}>`, "a.tsx").length, 0);
  assert.equal(scanApp(`<Pressable style={{ minHeight: 44 }} onPress={f}>`, "a.tsx").length, 0);
  assert.equal(scanApp(`// tap-ok: parent row is the target\n<Pressable style={{ height: 20 }} onPress={f}>`, "a.tsx").length, 0);
});

test("app: styles.x entries resolve, inline wins, shadowOffset width 0 is ignored", () => {
  const src = `const s = { chip: { minHeight: 32, shadowOffset: { width: 0, height: 1 } } };\n<PressableScale style={styles.chip} onPress={f}>`;
  assert.equal(scanApp(src, "a.tsx").length, 1);
  assert.equal(scanApp(src.replace("style={styles.chip}", "style={[styles.chip, { minHeight: 44 }]}"), "a.tsx").length, 0);
});

test("web: small fixed sizes are flagged unless an ::after expands them", () => {
  assert.equal(scanWeb(`<button type="button" style={{ width: 28, height: 28 }}>`, "a.tsx").length, 1);
  assert.equal(scanWeb(`<button className="h-8 w-8">`, "a.tsx").length, 1);
  assert.equal(scanWeb(`<button className="relative after:absolute after:-inset-2" style={{ width: 28 }}>`, "a.tsx").length, 0);
  assert.equal(scanWeb(`<button className="absolute w-1/4">`, "a.tsx").length, 0);
});
