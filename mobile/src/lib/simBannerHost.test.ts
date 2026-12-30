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

test("the banner layer is mounted in exactly two places: the app root and the shared modal", async () => {
  const { readFileSync, readdirSync } = await import("node:fs");
  const hits: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(p);
      else if (/\.tsx$/.test(e.name) && /<SimBannerLayer\b/.test(readFileSync(p, "utf8"))) hits.push(p);
    }
  };
  walk("src");
  hits.push(...(/<SimBannerLayer\b/.test(readFileSync("App.tsx", "utf8")) ? ["App.tsx"] : []));
  assert.deepEqual(hits.sort(), ["App.tsx", "src/components/SwipeDismissSheet.tsx"]);
});
