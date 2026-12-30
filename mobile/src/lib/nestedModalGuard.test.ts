import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

// React Native cannot present a Modal inside a Modal reliably: the overlay stack hides the parent Modal when a newer
// pop-up opens, a hidden Modal unmounts its children (including the nested pop-up, whose entry then leaves the stack,
// un-hiding the parent, which remounts it...). On iOS that loop leaves a dead touch layer (the Snap Share freeze).
const read = (path: string) => readFileSync(`src/components/${path}`, "utf8");

test("the percentile explorer is the shared Sheet, so inside the quick view it nests as a layer, never a second Modal", () => {
  const pqv = read("PlayerQuickViewSheet.tsx");
  const tag = pqv.match(/<PercentileExplorerSheet[\s\S]*?\/>/)?.[0] ?? "";
  assert.doesNotMatch(tag, /\binline\b/);
  const src = read("PercentileExplorerSheet.tsx");
  assert.match(src, /<Sheet\b/);
  assert.equal((src.match(/<SheetModal|<Modal\b/g) ?? []).length, 0);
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

// The GM orb menu and the league switcher close their pop-up and then change the page: that waits for the pop-up's real
// native dismissal (closeOverlaysThen), never the same tick or a fixed delay. SheetModal reports its dismissal to the tracker,
// with the short timer standing in on Android (no onDismiss there).
test("the GM orb menu and league switcher navigate only after their dismissal", () => {
  const orb = read("GmOrb.tsx");
  assert.match(orb, /closeOverlaysThen\(\(\) => navigateTo\(destination, tabParams\)\)/);
  assert.match(orb, /closeOverlaysThen\(row\.onPress\)/);
  assert.doesNotMatch(orb, /setTimeout\(row\.onPress/);
  const sw = read("LeagueSwitcherHeaderButton.tsx");
  assert.match(sw, /const leaveThen = \(task: \(\) => void\) => \{\s*setOpen\(false\);\s*closeOverlaysThen\(task\);/);
  // every dispatch in the switcher sits inside leaveThen(...)
  const dispatches = sw.match(/navigationRef\.dispatch/g) ?? [];
  const wrapped = sw.match(/leaveThen\([\s\S]*?navigationRef\.dispatch/g) ?? [];
  assert.ok(wrapped.length === dispatches.length, "a navigation in the league switcher is not behind leaveThen");
  const sheet = read("SwipeDismissSheet.tsx");
  assert.match(sheet, /Platform\.OS !== 'ios'\) \{\s*const guard = setTimeout\(\(\) => nativeDismissals\.done\(dismissId\), DISMISS_FALLBACK_MS\)/);
});

// The confirm dialog (components/DialogHost.tsx) is a layer of the topmost open pop-up; it owns a Modal only when none is open.
test("the confirm dialog joins the open pop-up as a layer and keeps exactly one Modal of its own for the no-pop-up case", () => {
  const src = read("DialogHost.tsx");
  assert.match(src, /popupHosts\.get\(topPopup\)/);
  assert.match(src, /host\.set\(/);
  assert.match(src, /if \(!options \|\| hosted\) return null;/);
  assert.equal((src.match(/<Modal\b/g) ?? []).length, 1);
  assert.match(read("SwipeDismissSheet.tsx"), /popupHosts\.set\(layerId, myHost\)/);
});
