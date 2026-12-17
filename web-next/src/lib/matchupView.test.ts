import { describe, expect, it } from "vitest";

import { MATCHUP_COPY, bestSwapOf, matchupHeroView, matchupStateTag, matchupSwapReason, matchupSwapView, matchupWeekTag, type MatchupMoveLike, type MatchupPlayerLike } from "./matchupView";

const player = (id: string, name: string, extra: Partial<MatchupPlayerLike> = {}): MatchupPlayerLike => ({
  player_id: id,
  name,
  position: "WR",
  team: "TM",
  tier: null,
  points: 14.2,
  injury_label: "",
  ...extra,
});
const bye = (): MatchupMoveLike => ({
  slot: "FLEX",
  start: player("1", "Aaron Receiver"),
  over: player("2", "Terry Runner", { position: "RB", team: "BUF", points: null }),
  over_reason: "bye_week",
  gain: 6.3,
  locked: false,
});

describe("matchupView", () => {
  it("tags the week and the state", () => {
    expect(matchupWeekTag(14)).toBe("Week 14");
    expect(matchupWeekTag(null)).toBeNull();
    expect(matchupStateTag(null)).toBe("Before kickoff");
    expect(matchupStateTag("live")).toBe("Live");
    expect(matchupStateTag("final")).toBe("Final");
  });

  it("builds the hero: win chance, bar, projections, one summary line", () => {
    const hero = matchupHeroView({ myProjected: 121.4, opponentProjected: 116.8, winProbability: 0.62, gameState: "pregame", bestGain: 6.3 });
    expect(hero.winChance).toBe("Win chance 62%");
    expect(hero.barPercent).toBe(62);
    expect(hero.myProjected).toBe("121.4");
    expect(hero.opponentProjected).toBe("116.8");
    expect(hero.summary).toBe("You lead by 4.6 projected points. One swap adds 6.3.");
    expect(hero.stateTag).toBe("Before kickoff");
  });

  it("says so when trailing, even, or without projections", () => {
    expect(matchupHeroView({ myProjected: 100, opponentProjected: 110.3, winProbability: 0.3, gameState: null, bestGain: null }).summary).toBe("You trail by 10.3 projected points.");
    expect(matchupHeroView({ myProjected: 100, opponentProjected: 100, winProbability: 0.5, gameState: null, bestGain: 0 }).summary).toBe("You are projected even.");
    const none = matchupHeroView({ myProjected: null, opponentProjected: null, winProbability: null, gameState: null, bestGain: null });
    expect(none.winChance).toBeNull();
    expect(none.barPercent).toBeNull();
    expect(none.myProjected).toBeNull();
    expect(none.summary).toBe("Projections for both lineups are not ready yet.");
  });

  it("picks the unlocked move with the biggest positive gain", () => {
    const small = { ...bye(), gain: 1 };
    const locked = { ...bye(), gain: 9, locked: true };
    expect(bestSwapOf([small, locked, bye()])?.gain).toBe(6.3);
    expect(bestSwapOf([locked])).toBeNull();
    expect(bestSwapOf([{ ...bye(), gain: 0 }])).toBeNull();
    expect(bestSwapOf(null)).toBeNull();
  });

  it("writes the whole reason sentence for each over_reason", () => {
    expect(matchupSwapReason(bye())).toBe("T. Runner is on a bye, so this slot scores nothing this week.");
    expect(matchupSwapReason({ ...bye(), over_reason: "ruled_out", over: player("2", "Terry Runner", { injury_label: "Out" }) })).toBe("T. Runner is ruled out (Out), so this slot scores nothing this week.");
    expect(matchupSwapReason({ ...bye(), over: null, over_reason: "empty_slot" })).toBe("This slot is empty, so A. Receiver (projected 14.2) fills it.");
    expect(matchupSwapReason({ ...bye(), over_reason: null, over: player("2", "Terry Runner", { points: 7.4 }) })).toBe("A. Receiver (projected 14.2) is the better play this week, while T. Runner projected 7.4.");
  });

  it("builds the swap view with Start and Sit rows and a green-ready gain", () => {
    const view = matchupSwapView(bye(), "Flex");
    expect(view.gainText).toBe("+6.3");
    expect(view.gainLabel).toBe("Proj pts");
    expect(view.start.title).toBe("A. Receiver");
    expect(view.start.sub).toBe("WR · TM · Proj 14.2");
    expect(view.sit?.title).toBe("T. Runner");
    expect(view.sit?.sub).toBe("RB · BUF · Bye week");
    expect(matchupSwapView({ ...bye(), over: null, over_reason: "empty_slot" }, "Flex").sit).toBeNull();
    expect(matchupSwapView({ ...bye(), locked: true }, "Flex").gainLabel).toBe("Locked");
  });

  it("never uses an em-dash in its copy or sentences", () => {
    for (const text of Object.values(MATCHUP_COPY)) expect(text.includes("\u2014")).toBe(false);
    expect(matchupSwapReason(bye()).includes("\u2014")).toBe(false);
  });
});
