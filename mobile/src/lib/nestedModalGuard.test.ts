import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// React Native cannot present a Modal inside a Modal reliably: the overlay stack hides the parent Modal when a newer
// pop-up opens, a hidden Modal unmounts its children (including the nested pop-up, whose entry then leaves the stack,
// un-hiding the parent, which remounts it...). On iOS that loop leaves a dead touch layer (the Snap Share freeze).
const read = (path: string) => readFileSync(`src/components/${path}`, "utf8");

test("the quick view opens the percentile explorer inline, not as a second Modal", () => {
  const pqv = read("PlayerQuickViewSheet.tsx");
  const tag = pqv.match(/<PercentileExplorerSheet[\s\S]*?\/>/)?.[0] ?? "";
  assert.match(tag, /\binline\b/);
});

test("the explorer only creates its own Modal when it is not inline", () => {
  const src = read("PercentileExplorerSheet.tsx");
  assert.match(src, /if \(inline\) return panel;/);
  assert.equal((src.match(/<SheetModal/g) ?? []).length, 1);
});

test("Android back from the inline explorer closes the explorer, not the whole quick view", () => {
  assert.match(read("PlayerQuickViewSheet.tsx"), /onRequestClose=\{explorer \? \(\) => setExplorer\(null\) : onClose\}/);
});

test("the symbol key is one host at the app root, never a sheet inside the quick view's Modal", () => {
  const pqv = read("PlayerQuickViewSheet.tsx");
  assert.doesNotMatch(pqv, /<BadgeLegendSheet/);
  assert.match(readFileSync("src/context/PlayerQuickViewContext.tsx", "utf8"), /<SymbolKeyHost \/>/);
  const badge = read("PlayerBadge.tsx");
  assert.equal((badge.match(/<BadgeLegendSheet open/g) ?? []).length, 2);
});

// The class fix lives once, in the shared SheetModal (lib/nestedLayers.ts): a pop-up inside a SheetModal is a layer of
// the host's Modal, never a second native Modal, and registers as a dialog so the stack never hides its host.
test("SheetModal renders a nested pop-up as a host layer, not a second Modal", () => {
  const src = read("SwipeDismissSheet.tsx");
  assert.match(src, /if \(nested\) return null;/);
  assert.match(src, /kind: nested \? 'dialog' : 'sheet'/);
  assert.equal((src.match(/<Modal \{\.\.\.modalProps\}/g) ?? []).length, 1);
  assert.match(src, /myHost\.back\(/);
});

test("the shared Sheet registers as a dialog when nested so it cannot hide its host", () => {
  assert.match(read("Sheet.tsx"), /kind: nested \? 'dialog' : 'sheet'/);
});

// A season-moment splash closes its sheet and then navigates (or opens the wrapped deck): that must wait for the native
// dismissal like every other pop-up that leads to a page, and the splash must stay mounted until then.
test("the season moment splash leaves through closeOverlaysThen, once", () => {
  const src = read("SeasonMomentSplash.tsx");
  assert.match(src, /closeOverlaysThen\(then\)/);
  assert.match(src, /if \(finishing\.current\) return;/);
  assert.doesNotMatch(src, /then\?\.\(\);\s*onFinished\(\);\s*\}\s*\n\n\s*const dismiss/);
});
