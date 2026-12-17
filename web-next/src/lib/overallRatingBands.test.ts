import { describe, expect, it } from "vitest";

import { overallRatingBlend } from "./overallRatingBands";
import { overallRatingTint } from "./playerPresentation";

describe("overall rating bands", () => {
  it("floors at amber and never uses danger", () => {
    for (let r = -10; r <= 110; r += 1) {
      const b = overallRatingBlend(r);
      expect([b.from, b.to]).not.toContain("danger");
      expect(overallRatingTint(r)).not.toContain("danger");
    }
  });

  it("anchors warning at 0, premium at 50, success at 100", () => {
    expect(overallRatingBlend(0)).toEqual({ rating: 0, from: "warning", to: "premium", toPct: 0 });
    expect(overallRatingBlend(50)).toEqual({ rating: 50, from: "warning", to: "premium", toPct: 100 });
    expect(overallRatingBlend(100)).toEqual({ rating: 100, from: "premium", to: "success", toPct: 100 });
  });

  it("switches segment at the 49/50/51 boundary", () => {
    expect(overallRatingBlend(49)).toMatchObject({ from: "warning", to: "premium", toPct: 98 });
    expect(overallRatingBlend(51)).toMatchObject({ from: "premium", to: "success", toPct: 2 });
  });

  it("clamps out-of-range ratings", () => {
    expect(overallRatingBlend(-5).rating).toBe(0);
    expect(overallRatingBlend(150).rating).toBe(100);
  });

  it("builds the css tint from the shared blend", () => {
    expect(overallRatingTint(0)).toBe("color-mix(in srgb, var(--color-premium) 0%, var(--color-warning) 100%)");
    expect(overallRatingTint(49)).toBe("color-mix(in srgb, var(--color-premium) 98%, var(--color-warning) 2%)");
    expect(overallRatingTint(100)).toBe("color-mix(in srgb, var(--color-success) 100%, var(--color-premium) 0%)");
  });
});
