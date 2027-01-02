import { describe, expect, it } from "vitest";

import { leadHeadline, scoreCardSizes, scoreCardView, scoreLeader, scoreText, winBarPercent } from "./scoreCard";
import { marksOnScreen, versusLead } from "./versusRow";

const base = { week: "Week 6", status: "Plays 8:00 PM", mineScore: 94.8, theirsScore: 97.2, winPercent: 46, basis: "projected" as const, mineName: "You", theirsName: "Checkdown Champs" };

describe("score card facts", () => {
  it("the leader is decided at one decimal; equal scores are even; a missing score has no leader", () => {
    expect(scoreLeader(94.8, 97.2)).toBe("theirs");
    expect(scoreLeader(97.24, 97.2)).toBe("even");
    expect(scoreLeader(98, 97.2)).toBe("mine");
    expect(scoreLeader(null, 97.2)).toBeNull();
  });

  it("a missing score stays missing and a win chance is 1 to 99 until the game is decided", () => {
    expect(scoreText(null)).toBeNull();
    expect(scoreText(94.84)).toBe("94.8");
    expect(winBarPercent(100)).toBe(99);
    expect(winBarPercent(0)).toBe(1);
    expect(winBarPercent(100, true)).toBe(100);
    expect(winBarPercent(null)).toBeNull();
  });

  it("builds the card: week, status, both scores, the win line and what the scores are", () => {
    const view = scoreCardView(base);
    expect(view).toMatchObject({ week: "Week 6", status: "Plays 8:00 PM", mine: "94.8", theirs: "97.2", leader: "theirs", pct: 46, winText: "46% to win", basisLabel: "Projected" });
    expect(scoreCardView({ ...base, basis: "live" }).basisLabel).toBe("Live");
    expect(scoreCardView({ ...base, basis: "final", decided: true, winPercent: 100 }).pct).toBe(100);
  });

  it("no win chance draws no number, no scores draws no label", () => {
    const none = scoreCardView({ ...base, winPercent: null, mineScore: null, theirsScore: null });
    expect(none.winText).toBeNull();
    expect(none.pct).toBeNull();
    expect(none.basisLabel).toBeNull();
    expect(none.label).not.toMatch(/%/);
  });

  it("sizes: 34px scores and 48px crests, 28 and 44 under 390, 24 and 40 under 340", () => {
    expect(scoreCardSizes(390)).toEqual({ crest: 48, score: 34 });
    expect(scoreCardSizes(360)).toEqual({ crest: 44, score: 28 });
    expect(scoreCardSizes(320)).toEqual({ crest: 40, score: 24 });
  });

  it("the headline says who leads by how much", () => {
    expect(leadHeadline(124.8, 116.2)).toBe("You lead by 8.6");
    expect(leadHeadline(90, 100)).toBe("You trail by 10.0");
    expect(leadHeadline(90, 90)).toBe("Even");
    expect(leadHeadline(null, 90)).toBeNull();
  });
});

describe("versus row facts", () => {
  it("the higher side wins, the lower loses, a level or unknown row is even", () => {
    expect(versusLead("mine", "mine")).toBe("win");
    expect(versusLead("mine", "opponent")).toBe("lose");
    expect(versusLead("tie", "mine")).toBe("even");
    expect(versusLead(null, "opponent")).toBe("even");
  });

  it("the legend lists only the marks that are on screen, in its own order", () => {
    expect(marksOnScreen(["final", null, "live", "final"])).toEqual(["live", "final"]);
    expect(marksOnScreen([null, undefined])).toEqual([]);
  });
});
