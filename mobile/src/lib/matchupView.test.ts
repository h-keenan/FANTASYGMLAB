import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { MATCHUP_COPY, bestSwapOf, matchupHeroView, matchupStateTag, matchupSwapReason, matchupSwapView, matchupWeekTag, type MatchupMoveLike, type MatchupPlayerLike } from './matchupView.ts';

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
    assert.equal(matchupWeekTag(14), "Week 14");
    assert.equal(matchupWeekTag(null), null);
    assert.equal(matchupStateTag(null), "Before kickoff");
    assert.equal(matchupStateTag("live"), "Live");
    assert.equal(matchupStateTag("final"), "Final");
  });

  it("builds the hero: win chance, bar, projections, one summary line", () => {
    const hero = matchupHeroView({ myProjected: 121.4, opponentProjected: 116.8, winProbability: 0.62, gameState: "pregame", bestGain: 6.3 });
    assert.equal(hero.winChance, "Win chance 62%");
    assert.equal(hero.barPercent, 62);
    assert.equal(hero.myProjected, "121.4");
    assert.equal(hero.opponentProjected, "116.8");
    assert.equal(hero.summary, "You lead by 4.6 projected points. One swap adds 6.3.");
    assert.equal(hero.stateTag, "Before kickoff");
  });

  it("says so when trailing, even, or without projections", () => {
    assert.equal(matchupHeroView({ myProjected: 100, opponentProjected: 110.3, winProbability: 0.3, gameState: null, bestGain: null }).summary, "You trail by 10.3 projected points.");
    assert.equal(matchupHeroView({ myProjected: 100, opponentProjected: 100, winProbability: 0.5, gameState: null, bestGain: 0 }).summary, "You are projected even.");
    const none = matchupHeroView({ myProjected: null, opponentProjected: null, winProbability: null, gameState: null, bestGain: null });
    assert.equal(none.winChance, null);
    assert.equal(none.barPercent, null);
    assert.equal(none.myProjected, null);
    assert.equal(none.summary, "Projections for both lineups are not ready yet.");
  });

  it("picks the unlocked move with the biggest positive gain", () => {
    const small = { ...bye(), gain: 1 };
    const locked = { ...bye(), gain: 9, locked: true };
    assert.equal(bestSwapOf([small, locked, bye()])?.gain, 6.3);
    assert.equal(bestSwapOf([locked]), null);
    assert.equal(bestSwapOf([{ ...bye(), gain: 0 }]), null);
    assert.equal(bestSwapOf(null), null);
  });

  it("writes the whole reason sentence for each over_reason", () => {
    assert.equal(matchupSwapReason(bye()), "T. Runner is on a bye, so this slot scores nothing this week.");
    assert.equal(matchupSwapReason({ ...bye(), over_reason: "ruled_out", over: player("2", "Terry Runner", { injury_label: "Out" }) }), "T. Runner is ruled out (Out), so this slot scores nothing this week.");
    assert.equal(matchupSwapReason({ ...bye(), over: null, over_reason: "empty_slot" }), "This slot is empty, so A. Receiver (projected 14.2) fills it.");
    assert.equal(matchupSwapReason({ ...bye(), over_reason: null, over: player("2", "Terry Runner", { points: 7.4 }) }), "A. Receiver (projected 14.2) is the better play this week, while T. Runner projected 7.4.");
  });

  it("builds the swap view with Start and Sit rows and a green-ready gain", () => {
    const view = matchupSwapView(bye(), "Flex");
    assert.equal(view.gainText, "+6.3");
    assert.equal(view.gainLabel, "Proj pts");
    assert.equal(view.start.title, "A. Receiver");
    assert.equal(view.start.sub, "WR · TM · Proj 14.2");
    assert.equal(view.sit?.title, "T. Runner");
    assert.equal(view.sit?.sub, "RB · BUF · Bye week");
    assert.equal(matchupSwapView({ ...bye(), over: null, over_reason: "empty_slot" }, "Flex").sit, null);
    assert.equal(matchupSwapView({ ...bye(), locked: true }, "Flex").gainLabel, "Locked");
  });

  it("never uses an em-dash in its copy or sentences", () => {
    for (const text of Object.values(MATCHUP_COPY)) assert.equal(text.includes("\u2014"), false);
    assert.equal(matchupSwapReason(bye()).includes("\u2014"), false);
  });
});
