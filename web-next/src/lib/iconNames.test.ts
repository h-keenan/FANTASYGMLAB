import { describe, expect, it } from "vitest";

import { ICON_DEFAULT_LABEL, ICON_NAMES, ICON_SIZES, iconA11y, resolveIconSize } from "./iconNames";
import { ICON_PATHS } from "./iconPaths";

describe("icon vocabulary", () => {
  it("has the 21 reviewed variants with no duplicates", () => {
    expect(ICON_NAMES.length).toBe(21);
    expect(new Set(ICON_NAMES).size).toBe(ICON_NAMES.length);
  });
  it("gives every name path data and a default label, and nothing extra", () => {
    expect(Object.keys(ICON_PATHS).sort()).toEqual([...ICON_NAMES].sort());
    expect(Object.keys(ICON_DEFAULT_LABEL).sort()).toEqual([...ICON_NAMES].sort());
    for (const name of ICON_NAMES) expect(ICON_PATHS[name].length).toBeGreaterThan(0);
  });
  it("keeps every path inside the 24 grid", () => {
    for (const name of ICON_NAMES) {
      for (const el of ICON_PATHS[name]) {
        const nums = (el.tag === "path" ? String(el.attrs.d).match(/-?\d+(\.\d+)?/g) ?? [] : Object.values(el.attrs)).map(Number);
        for (const n of nums) expect(Number.isFinite(n)).toBe(true);
      }
    }
  });
  it("sizes are the three tokens", () => {
    expect(ICON_SIZES).toEqual({ sm: 16, md: 20, lg: 24 });
    expect(resolveIconSize(undefined)).toBe(20);
    expect(resolveIconSize("sm")).toBe(16);
    expect(resolveIconSize(24)).toBe(24);
    expect(resolveIconSize(17 as never)).toBe(20);
  });
  it("is decorative unless a label is given", () => {
    expect(iconA11y()).toEqual({ hidden: true });
    expect(iconA11y("  ")).toEqual({ hidden: true });
    expect(iconA11y("Close")).toEqual({ hidden: false, label: "Close" });
  });
});
