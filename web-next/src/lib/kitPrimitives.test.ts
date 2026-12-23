import { describe, expect, it } from "vitest";

import { FONT_WEIGHT, TYPE_FLOOR, TYPE_SIZE } from "./designTokens";
import { KIT_MIN_TARGET, listRowDivider, listRowSpoken, normalizeSurfacePadding, normalizeSurfaceVariant, SURFACE_PADDING } from "./uiPrimitives";

describe("kit logic (twin of mobile/src/lib/kitPrimitives.test.ts)", () => {
  it("has two font weights and a 12 floor", () => {
    expect(FONT_WEIGHT).toEqual({ semibold: 600, bold: 700 });
    expect(TYPE_FLOOR).toBe(12);
    expect(Math.min(...Object.values(TYPE_SIZE))).toBe(TYPE_FLOOR);
    expect(KIT_MIN_TARGET).toBe(44);
  });

  it("normalizes surface variant and padding", () => {
    expect(normalizeSurfaceVariant("primary")).toBe("primary");
    expect(normalizeSurfaceVariant("bogus")).toBe("default");
    expect(normalizeSurfacePadding("none")).toBe("none");
    expect(normalizeSurfacePadding("xl")).toBe("md");
    expect(SURFACE_PADDING).toEqual({ none: 0, sm: 8, md: 12, lg: 16 });
  });

  it("drops the divider on the last row only and joins spoken parts", () => {
    expect([0, 1, 2].map((i) => listRowDivider(i, 3))).toEqual([true, true, false]);
    expect(listRowDivider(0, 1)).toBe(false);
    expect(listRowSpoken(["J. Chase", "WR, CIN", "", null, "91"])).toBe("J. Chase, WR, CIN, 91");
  });
});
