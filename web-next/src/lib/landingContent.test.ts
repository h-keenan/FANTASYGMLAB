import { describe, expect, it } from "vitest";

import { LANDING_EXAMPLE, LANDING_PLATFORM_NOTE, LANDING_PLATFORMS } from "@/lib/landingContent";

describe("landing content", () => {
  it("names all five platforms and says plainly that only Sleeper gets every page", () => {
    expect([...LANDING_PLATFORMS].sort()).toEqual(["ESPN", "Fleaflicker", "MFL", "Sleeper", "Yahoo"]);
    expect(LANDING_PLATFORM_NOTE).toMatch(/^Sleeper gets every page\./);
    expect(LANDING_PLATFORM_NOTE).toMatch(/for now/);
  });

  it("uses believable percentages and no em-dashes in the example", () => {
    for (const n of [LANDING_EXAMPLE.winChance, LANDING_EXAMPLE.playoffChance]) {
      expect(n).toBeGreaterThan(0);
      expect(n).toBeLessThan(100);
    }
    expect(JSON.stringify(LANDING_EXAMPLE)).not.toMatch(/\u2014/);
  });
});
