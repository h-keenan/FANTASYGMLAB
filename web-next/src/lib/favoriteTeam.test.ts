import { beforeEach, describe, expect, it } from "vitest";

import { FAVORITE_TEAM_KEY, readFavoriteTeam, writeFavoriteTeam } from "./favoriteTeam";

describe("favoriteTeam (local only)", () => {
  beforeEach(() => window.localStorage.clear());

  it("round-trips a valid team code through localStorage", () => {
    expect(readFavoriteTeam()).toBeNull();
    writeFavoriteTeam("gb");
    expect(window.localStorage.getItem(FAVORITE_TEAM_KEY)).toBe("GB");
    expect(readFavoriteTeam()).toBe("GB");
  });

  it("ignores unknown codes and clears on null", () => {
    writeFavoriteTeam("KC");
    writeFavoriteTeam("NOPE");
    expect(readFavoriteTeam()).toBeNull();
    window.localStorage.setItem(FAVORITE_TEAM_KEY, "garbage");
    expect(readFavoriteTeam()).toBeNull();
  });
});
