import assert from "node:assert/strict";
import test from "node:test";

import { bannerDrawnBy, bannerTopOffset, createBannerHostRegistry } from "./simBannerHost.ts";

test("with no pop-up shown the root draws the banner, and only the root", () => {
  const r = createBannerHostRegistry();
  assert.equal(bannerDrawnBy(r.top(), "root"), true);
  assert.equal(bannerDrawnBy(r.top(), "a"), false);
});

test("the topmost pop-up draws it and the root steps aside: one place only", () => {
  const r = createBannerHostRegistry();
  r.register("a");
  r.register("b");
  assert.equal(r.top(), "b");
  assert.deepEqual(["root", "a", "b"].filter((w) => bannerDrawnBy(r.top(), w)), ["b"]);
  r.unregister("b");
  assert.deepEqual(["root", "a", "b"].filter((w) => bannerDrawnBy(r.top(), w)), ["a"]);
  r.unregister("a");
  assert.deepEqual(["root", "a", "b"].filter((w) => bannerDrawnBy(r.top(), w)), ["root"]);
});

test("registering the same pop-up again moves it to the top and never duplicates", () => {
  const r = createBannerHostRegistry();
  r.register("a");
  r.register("b");
  r.register("a");
  assert.equal(r.top(), "a");
  r.unregister("a");
  assert.equal(r.top(), "b");
});

test("the offset comes from the safe area, the surface's own start and the measured pick banner", () => {
  assert.equal(bannerTopOffset({ insetTop: 47, surfaceTop: 0, gap: 8, pickHeight: null }), 55);
  assert.equal(bannerTopOffset({ insetTop: 47, surfaceTop: 47, gap: 8, pickHeight: null }), 8);
  assert.equal(bannerTopOffset({ insetTop: 47, surfaceTop: 0, gap: 8, pickHeight: 84 }), 55 + 92);
});

test("the banner layer is mounted in exactly two places: the app root, and the shared modal through the slot App.tsx fills", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const files: string[] = ["App.tsx"];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.tsx$/.test(e.name)) files.push(p);
    }
  };
  walk("src");
  const using = (re: RegExp) => files.filter((f) => re.test(readFileSync(f, "utf8")));
  assert.deepEqual(using(/<SimBannerLayer\b/), ["App.tsx"]);
  assert.deepEqual(using(/<BannerSlot\b/), ["src/components/SwipeDismissSheet.tsx"]);
  assert.deepEqual(using(/BannerSlotContext\.Provider value=\{SimBannerLayer\}/), ["App.tsx"]);
  // The shared sheet never imports the Sim's banner code: SimMoments opens sheets itself, so that would be an import cycle.
  assert.doesNotMatch(readFileSync("src/components/SwipeDismissSheet.tsx", "utf8"), /from '\.\/SimMoments'/);
});
