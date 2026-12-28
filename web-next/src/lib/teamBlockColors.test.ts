import { describe, expect, it } from "vitest";

import { NFL_TEAMS } from "./onboardingFlow";
import { TEAM_BLOCK_COLORS, blockContrast, teamBlockColor, teamBlockInk } from "./teamBlockColors";

describe("team block colours", () => {
  it("covers all 32 teams", () => {
    expect(NFL_TEAMS).toHaveLength(32);
    for (const t of NFL_TEAMS) expect(teamBlockColor(t.code), t.code).toMatch(/^#[0-9a-f]{6}$/);
  });
  it("text on every team colour clears 4.5:1 (white or black, whichever reads better)", () => {
    for (const [code, color] of Object.entries(TEAM_BLOCK_COLORS)) {
      expect(blockContrast(teamBlockInk(color), color), code).toBeGreaterThanOrEqual(4.5);
    }
  });
  it("accepts other spellings and returns null for unknown teams", () => {
    expect(teamBlockColor("jac")).toBe(TEAM_BLOCK_COLORS.JAX);
    expect(teamBlockColor("FA")).toBeNull();
    expect(teamBlockColor(null)).toBeNull();
  });
});
