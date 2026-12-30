// @vitest-environment node
import { describe, expect, it } from "vitest";

import { nextTwistLine, thisTwistLine } from "./simLeagueRanks";
import { twistLine, twistOf } from "./simLeagues";

const superflex = { id: "superflex", name: "Superflex", text: "One extra starting spot that a quarterback can fill." };

describe("season twist words", () => {
  it("makes one line of a name and its sentence, and nothing without both", () => {
    expect(twistLine(superflex)).toBe("Superflex: One extra starting spot that a quarterback can fill.");
    expect(twistLine(null)).toBe("");
    expect(twistLine(undefined)).toBe("");
    expect(twistOf({ id: "old", name: "", text: "x" })).toBeNull();
    expect(twistOf({ id: "old", name: "Old rule", text: "What it did." })?.name).toBe("Old rule");
  });

  it("says this season's twist only when there is one (a Classic season sends none)", () => {
    expect(thisTwistLine({ this: superflex, next: null })).toBe("This season: Superflex. One extra starting spot that a quarterback can fill.");
    expect(thisTwistLine({ this: null, next: null })).toBe("");
    expect(thisTwistLine(undefined)).toBe("");
  });

  it("announces next season with the sign-up moment in the reader's own zone", () => {
    const twists = { this: null, next: { ...superflex, starts_on: "2027-01-25" } };
    expect(nextTwistLine(twists, "en-US", "America/New_York")).toBe(
      "Next season: Superflex. One extra starting spot that a quarterback can fill. Sign-up opens Sun, Jan 24 at 7:00 PM EST.",
    );
    expect(nextTwistLine(twists, "en-US", "UTC")).toContain("Mon, Jan 25 at 12:00 AM UTC");
    expect(nextTwistLine({ this: null, next: null })).toBe("");
    expect(nextTwistLine({ this: null, next: { ...superflex, starts_on: "junk" } })).toBe("Next season: Superflex. One extra starting spot that a quarterback can fill.");
  });
});
