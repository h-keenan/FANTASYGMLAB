import { describe, expect, it } from "vitest";

import { LANDING_SCREEN_SLIDES, LANDING_SIM_SLIDES } from "@/lib/landingContent";

describe("landing carousel content", () => {
  it("has at most 4 feature slides", () => {
    expect(LANDING_SCREEN_SLIDES.length).toBeGreaterThan(0);
    expect(LANDING_SCREEN_SLIDES.length).toBeLessThanOrEqual(4);
  });

  it("uses no screen key twice across the whole landing page", () => {
    const keys = [...LANDING_SCREEN_SLIDES, ...LANDING_SIM_SLIDES].map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("has a valid crop row and no em-dashes in copy", () => {
    for (const s of [...LANDING_SCREEN_SLIDES, ...LANDING_SIM_SLIDES]) {
      expect(s.crop).toBeGreaterThan(600);
      expect(s.crop).toBeLessThanOrEqual(1450);
      expect(`${s.title}${s.body}`).not.toMatch(/—/);
    }
  });
});
