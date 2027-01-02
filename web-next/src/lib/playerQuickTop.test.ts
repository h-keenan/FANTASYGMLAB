import { describe, expect, it } from "vitest";

import { adviceDisplay, nextGameNumber, overviewLine, projectedNumber, quickAdvice, quickLabelParts, simAdviceSentence, valueLabelWithRank, type QuickWeek } from "./playerQuickTop";

const week = (over: Partial<QuickWeek> = {}): QuickWeek => ({ week: 10, opponent: "SEA", is_home: true, played: false, bye: false, opponent_defense_tier: "weak", projection: { status: "ok", point_estimate: 17.44 }, ...over });

describe("next game and projected", () => {
  it("reads the first unplayed week with the defense tier in words", () => {
    const weeks = [week({ week: 8, played: true }), week({ week: 11, opponent: "DEN", is_home: false, opponent_defense_tier: "tough" }), week()];
    expect(nextGameNumber(weeks)).toMatchObject({ value: "vs SEA", sub: "Wk 10 · soft" });
    expect(nextGameNumber(weeks.filter((w) => w.week !== 10))).toMatchObject({ value: "@ DEN", sub: "Wk 11 · tough" });
  });
  it("says BYE on a bye week and keeps a bye week when the schedule is missing", () => {
    expect(nextGameNumber([week({ bye: true, opponent: null })])).toMatchObject({ value: "BYE", sub: "Wk 10" });
    expect(nextGameNumber(null, 9)).toMatchObject({ value: "—", sub: "Bye wk 9" });
    expect(nextGameNumber([], null)).toMatchObject({ value: "—", sub: null });
  });
  it("leaves the tier off when the answer has none", () => {
    expect(nextGameNumber([week({ opponent_defense_tier: null })]).sub).toBe("Wk 10");
  });
  it("projects the same next game, to one decimal, and never invents one", () => {
    expect(projectedNumber([week()])).toMatchObject({ value: "17.4" });
    expect(projectedNumber([week({ projection: { status: "bye_week", point_estimate: null } })]).value).toBe("—");
    expect(projectedNumber([week({ projection: null })]).value).toBe("—");
    expect(projectedNumber(null).value).toBe("—");
  });
  it("adds the overall rank to the value label", () => {
    expect(valueLabelWithRank("Value", 6)).toBe("Value · #6");
    expect(valueLabelWithRank("Value", null)).toBe("Value");
    expect(valueLabelWithRank("Value", 0)).toBe("Value");
  });
});

describe("the advice sentence", () => {
  it("is the trimmed server sentence, or nothing", () => {
    expect(quickAdvice("  A locked-in WR1  \n on a passing offense. ")).toBe("A locked-in WR1 on a passing offense.");
    expect(quickAdvice("   ")).toBeNull();
    expect(quickAdvice(null)).toBeNull();
    expect(quickAdvice(undefined)).toBeNull();
  });
  it("is one line with a fade at half height and whole when pulled up (the tab bar must stay on a 667 high phone)", () => {
    const s = "A useful starter at RB2 while his hamstring is checked; check his status before kickoff.";
    expect(adviceDisplay("peek", s)).toEqual({ lines: 1, fade: true });
    expect(adviceDisplay("full", s)).toEqual({ lines: "all", fade: false });
  });
  it("shows no sentence when there is none", () => {
    expect(adviceDisplay("peek", null)).toBeNull();
    expect(adviceDisplay("full", "  ")).toBeNull();
    expect(adviceDisplay("full", undefined)).toBeNull();
  });
  it("builds the Fantasy Sim sentence only from what the answer holds", () => {
    expect(simAdviceSentence({ status: "healthy", projection: 20.84 })).toBe("Healthy and projected for 20.8 this week.");
    expect(simAdviceSentence({ status: "out", out_weeks: 3, projection: 0 })).toBe("Out for 3 weeks, so he scores nothing until he is back.");
    expect(simAdviceSentence({ status: "out", out_weeks: 1 })).toBe("Out for 1 week, so he scores nothing until he is back.");
    expect(simAdviceSentence({ status: "out", out_weeks: 0 })).toBe("Out this week, so he scores nothing.");
    expect(simAdviceSentence({ status: "bye", next_projection: 12.25 })).toBe("On a bye this week. Next game he is projected for 12.3.");
    expect(simAdviceSentence({ projection_note: "bye" })).toBe("On a bye this week, so he scores nothing.");
    expect(simAdviceSentence({ status: "healthy", projection: 0 })).toBeNull();
    expect(simAdviceSentence({})).toBeNull();
  });
  it("never writes an em-dash", () => {
    const all = [simAdviceSentence({ status: "out", out_weeks: 2 }), simAdviceSentence({ status: "bye", next_projection: 5 }), simAdviceSentence({ status: "healthy", projection: 9 })];
    for (const s of all) expect(s).not.toContain("—");
  });
});

describe("the quiet line", () => {
  it("shows three facts and counts the rest", () => {
    expect(overviewLine(["Elite tier", "Workhorse", "On Lakeside Dynasty", "Rising", "Rookie"])).toEqual({ parts: ["Elite tier", "Workhorse", "On Lakeside Dynasty"], more: 2 });
  });
  it("drops blanks and repeats", () => {
    expect(overviewLine([null, "Elite tier", " ", "elite tier", false, undefined])).toEqual({ parts: ["Elite tier"], more: 0 });
    expect(overviewLine([])).toEqual({ parts: [], more: 0 });
  });
});

describe("quickLabelParts", () => {
  it("splits a caption at its dot and trims", () => {
    expect(quickLabelParts("Wk 10 · soft")).toEqual(["Wk 10", "soft"]);
    expect(quickLabelParts("Value · #6")).toEqual(["Value", "#6"]);
  });
  it("keeps a caption without a dot whole and drops empty parts", () => {
    expect(quickLabelParts("Rest of season")).toEqual(["Rest of season"]);
    expect(quickLabelParts("Projected · ")).toEqual(["Projected"]);
  });
});
