import { describe, expect, it } from "vitest";

import { PRIVATE_LEAGUE_BODY, PRIVATE_LEAGUE_STEPS_LABEL, PRIVATE_LEAGUE_TITLE, PRIVATE_LEAGUE_TRY_AGAIN, PRIVATE_LEAGUE_USE_SLEEPER, isPrivateLeagueFailure } from "./privateLeagueHelp";

describe("privateLeagueHelp", () => {
  it("applies to ESPN, Fleaflicker and MFL private leagues only", () => {
    expect(isPrivateLeagueFailure("espn", "private_league")).toBe(true);
    expect(isPrivateLeagueFailure("fleaflicker", "private_league")).toBe(true);
    expect(isPrivateLeagueFailure("mfl", "private_league")).toBe(true);
    expect(isPrivateLeagueFailure("yahoo", "private_league")).toBe(false);
    expect(isPrivateLeagueFailure("espn", "league_not_found")).toBe(false);
    expect(isPrivateLeagueFailure("espn", null)).toBe(false);
  });

  it("keeps the words short, plain and free of em-dashes", () => {
    const words = [PRIVATE_LEAGUE_TITLE, PRIVATE_LEAGUE_BODY, PRIVATE_LEAGUE_USE_SLEEPER, PRIVATE_LEAGUE_STEPS_LABEL, PRIVATE_LEAGUE_TRY_AGAIN];
    for (const line of words) expect(line).not.toMatch(/[—–]/);
    expect(PRIVATE_LEAGUE_TRY_AGAIN).toBe("Try again");
    expect(PRIVATE_LEAGUE_BODY.length).toBeLessThan(90);
  });
});
