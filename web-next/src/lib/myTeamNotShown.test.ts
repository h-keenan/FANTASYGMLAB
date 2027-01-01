import { describe, expect, it } from "vitest";

import { myTeamNotShownLine } from "./myTeamNotShown";

describe("myTeamNotShownLine", () => {
  it("says nothing for none, missing or bad counts", () => {
    for (const value of [0, -1, null, undefined, Number.NaN]) expect(myTeamNotShownLine(value)).toBeNull();
  });
  it("counts in plain words, one or many, and says why", () => {
    expect(myTeamNotShownLine(1)).toBe("1 player on your Sleeper roster isn't shown: retired or no current NFL record.");
    expect(myTeamNotShownLine(3)).toBe("3 players on your Sleeper roster aren't shown: retired or no current NFL record.");
  });
});
