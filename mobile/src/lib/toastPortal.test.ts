import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { createToastPortal, toastDrawnInPlace } from "./toastPortal.ts";

test("a toast slot draws in place only when no pop-up is shown", () => {
  assert.equal(toastDrawnInPlace(null), true);
  assert.equal(toastDrawnInPlace("sheet-a"), false);
});

test("entries keep their place, refresh in place and notify once per real change", () => {
  const p = createToastPortal();
  let calls = 0;
  p.subscribe(() => (calls += 1));
  const a = { id: "a", node: 1 };
  p.set(a);
  p.set({ id: "b", node: 2 });
  p.set({ id: "a", node: 1 });
  assert.equal(calls, 2);
  p.set({ id: "a", node: 3 });
  assert.deepEqual(p.entries().map((e) => [e.id, e.node]), [["a", 3], ["b", 2]]);
  p.remove("a");
  p.remove("a");
  assert.equal(calls, 4);
  assert.deepEqual(p.entries().map((e) => e.id), ["b"]);
});

// A native Modal covers the app root, so a toast drawn only there is never seen under a pop-up (audit 5, finding 2).
test("every toast goes through ToastSlot, and every top-level pop-up draws the outlet", () => {
  const sheet = readFileSync("src/components/SwipeDismissSheet.tsx", "utf8");
  assert.match(sheet, /<ToastOutlet who=\{layerId\} \/>/);
  const undo = readFileSync("src/components/UndoToast.tsx", "utf8");
  assert.match(undo, /toastPortal\.set\(/);
  assert.match(undo, /return inPlace \? slot : null;/);
  // The notice provider draws through ToastSlot, never its own absolute view.
  assert.match(readFileSync("src/components/NoticeToast.tsx", "utf8"), /<ToastSlot\b/);
});
