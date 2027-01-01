import { describe, expect, it } from "vitest";

import { TAB_FONT_MAX, TAB_FONT_MIN, tabFontSize, tabsOverflow } from "@/lib/tabFit";

describe("tabFontSize", () => {
  it("keeps 15 when the labels fit", () => {
    expect(tabFontSize(358, ["Overview", "Stats", "News"])).toBe(TAB_FONT_MAX);
  });
  it("shrinks for a crowded row but never under 13", () => {
    const labels = ["Overview", "Trades", "Waivers", "Standings"];
    const size = tabFontSize(300, labels);
    expect(size).toBeLessThan(TAB_FONT_MAX);
    expect(size).toBeGreaterThanOrEqual(TAB_FONT_MIN);
    expect(tabFontSize(200, ["A long label", "Another long one", "And a third", "Fourth tab"])).toBe(TAB_FONT_MIN);
  });
  it("answers 15 before the row is measured", () => {
    expect(tabFontSize(0, ["Stats"])).toBe(TAB_FONT_MAX);
  });
  it("scrolls only when even 13 does not fit", () => {
    expect(tabsOverflow(358, ["Overview", "Stats", "News"])).toBe(false);
    expect(tabsOverflow(300, ["Overview", "Trades", "Waivers", "Standings", "Rankings", "History"])).toBe(true);
    expect(tabsOverflow(0, ["Stats"])).toBe(false);
  });
});
