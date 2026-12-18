import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

import { BAR_CONTENT_CLEARANCE, BAR_METRICS, BAR_PILL_HEIGHT, BAR_REGION_HEIGHT, barContentClearance, barPillBottomOffset } from "./bottomBarMetrics";

const css = readFileSync(join(__dirname, "../components/ui/ui.css"), "utf8");
const globals = readFileSync(join(__dirname, "../app/globals.css"), "utf8");
const cssPx = (name: string) => {
  const m = css.match(new RegExp(`--${name}:\\s*([0-9.]+)px`));
  if (!m) throw new Error(`--${name} missing from ui.css`);
  return Number(m[1]);
};

describe("bottom bar metrics (shared with mobile)", () => {
  it("the CSS custom properties equal the shared constants", () => {
    expect(cssPx("bar-side-inset")).toBe(BAR_METRICS.sideInset);
    expect(cssPx("bar-pill-bottom-gap")).toBe(BAR_METRICS.pillBottomGap);
    expect(cssPx("bar-pill-safe-overlap")).toBe(BAR_METRICS.pillSafeOverlap);
    expect(cssPx("bar-pill-padding")).toBe(BAR_METRICS.pillPadding);
    expect(cssPx("bar-button-min-height")).toBe(BAR_METRICS.buttonMinHeight);
    expect(cssPx("bar-orb-size")).toBe(BAR_METRICS.orbSize);
    expect(cssPx("bar-orb-gap")).toBe(BAR_METRICS.orbGap);
    expect(cssPx("bar-tab-height")).toBe(BAR_METRICS.tabBarHeight);
    expect(cssPx("bar-header-height")).toBe(BAR_METRICS.headerHeight);
  });

  it("the pill, the orb dock and the headers use the variables, not their own numbers", () => {
    expect(css).toContain("margin: 0 var(--bar-side-inset) var(--bar-pill-offset)");
    expect(css).toContain("width: var(--bar-orb-size)");
    expect(globals.match(/min-height: var\(--bar-header-height\)/g)?.length).toBeGreaterThanOrEqual(1);
  });

  it("the pill reads its inset, gap and tap height from the shared variables", () => {
    // Updated from "gap + full safe-area inset" (pill sat ~42pt up on notched phones): now max(gap, inset - overlap).
    expect(css).toContain("--bar-pill-offset: max(var(--bar-pill-bottom-gap), calc(env(safe-area-inset-bottom, 0px) - var(--bar-pill-safe-overlap)))");
    expect(css).toContain("margin: 0 var(--bar-side-inset) var(--bar-pill-offset);");
    expect(css).toContain("width: var(--bar-button-min-height)");
  });

  it("derived heights add up and every button is a real tap target", () => {
    expect(BAR_PILL_HEIGHT).toBe(54);
    expect(BAR_REGION_HEIGHT).toBe(62);
    expect(BAR_CONTENT_CLEARANCE).toBe(62 + 56 + 4);
    expect(BAR_METRICS.buttonMinHeight).toBeGreaterThanOrEqual(44);
    expect(BAR_METRICS.orbSize).toBeGreaterThanOrEqual(44);
  });

  it("the pill rests low inside the safe area but clear of the home indicator and the no-indicator minimum", () => {
    expect(barPillBottomOffset(34)).toBe(18); // notched iPhone: was 42 on web, 34 in the app
    expect(barPillBottomOffset(0)).toBe(BAR_METRICS.pillBottomGap); // no home indicator: never touches the edge
    expect(barPillBottomOffset(10)).toBe(BAR_METRICS.pillBottomGap);
    expect(barPillBottomOffset(48)).toBe(32); // Android gesture bar
    expect(barPillBottomOffset(-5)).toBe(BAR_METRICS.pillBottomGap);
    // The home indicator occupies roughly the lowest 13pt: the pill must clear it on a 34pt inset.
    expect(barPillBottomOffset(34)).toBeGreaterThan(13);
  });

  it("content clearance is never less than pill + orb overhang + gap, on any inset", () => {
    for (const inset of [0, 10, 20, 34, 48]) {
      expect(barContentClearance(inset)).toBeGreaterThanOrEqual(BAR_PILL_HEIGHT + BAR_METRICS.orbSize + BAR_METRICS.orbGap + BAR_METRICS.pillBottomGap);
      expect(barContentClearance(inset)).toBeGreaterThanOrEqual(BAR_CONTENT_CLEARANCE);
    }
    expect(barContentClearance(34)).toBe(18 + 54 + 56 + 4);
  });
});
