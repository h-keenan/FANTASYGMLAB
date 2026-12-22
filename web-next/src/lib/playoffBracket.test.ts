import { describe, expect, it } from "vitest";
import { isOutOfPlayoffs, matchupByeMessage, readPlayoffBracket } from "./playoffBracket";

describe("playoffBracket", () => {
  it("reads a payload defensively and never guesses", () => {
    expect(readPlayoffBracket({ status: "alive", round: 2, rounds: 3 })).toEqual({ status: "alive", round: 2, rounds: 3 });
    for (const bad of [null, undefined, "x", 4, {}, { status: "winning" }]) {
      expect(readPlayoffBracket(bad)).toEqual({ status: "unknown", round: null, rounds: null });
    }
    expect(readPlayoffBracket({ status: "bye", round: 0, rounds: 1.5 })).toEqual({ status: "bye", round: null, rounds: null });
  });

  it("flags only eliminated and consolation as out", () => {
    expect(isOutOfPlayoffs({ status: "eliminated" })).toBe(true);
    expect(isOutOfPlayoffs({ status: "consolation" })).toBe(true);
    for (const s of ["alive", "bye", "champion", "unknown"] as const) expect(isOutOfPlayoffs({ status: s })).toBe(false);
    expect(isOutOfPlayoffs(null)).toBe(false);
    expect(isOutOfPlayoffs(undefined)).toBe(false);
  });

  it("says bye only when the bracket says bye", () => {
    expect(matchupByeMessage({ status: "bye", round: 2, rounds: 3 })).toBe("Your seed earned a bye this round. Your first game is round 2.");
    expect(matchupByeMessage({ status: "bye", round: null, rounds: null })).toBe("Your seed earned a bye this round.");
    expect(matchupByeMessage({ status: "eliminated", round: 1, rounds: 3 })).toContain("out of the playoff bracket");
    expect(matchupByeMessage({ status: "consolation", round: null, rounds: 3 })).toContain("out of the playoff bracket");
    expect(matchupByeMessage({ status: "champion", round: 3, rounds: 3 })).toContain("won the championship");
    for (const raw of [{ status: "alive", round: 2, rounds: 3 }, { status: "unknown" }, null, undefined]) {
      const msg = matchupByeMessage(raw);
      expect(msg).toBe("You're not paired against anyone this week.");
      expect(msg).not.toMatch(/bye/i);
    }
  });
});
