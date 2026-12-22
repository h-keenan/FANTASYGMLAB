import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  STANCE_CHOICES,
  deadlineCardDue,
  deadlineCardView,
  deadlineIdeaRows,
  detectSeasonSplash,
  halfwayEyebrow,
  needsStandings,
  ordinal,
  playoffsStartView,
  regularSeasonEndView,
  seasonCalendar,
  seasonMomentKey,
  seasonOverView,
  type SeasonCalendar,
  type StandingTeam,
  type StandingsFacts,
} from "./seasonMomentsView.ts";

function cal(over: Partial<SeasonCalendar> = {}): SeasonCalendar {
  return { season: 2026, status: "in_season", week: 8, playoff_week_start: 15, playoff_teams: 6, trade_deadline: 12, season_over_window_open: false, handled: [], ...over };
}

function team(id: string, rank: number | null, pf: number | null, over: Partial<StandingTeam> = {}): StandingTeam {
  return { rosterId: id, name: `Team ${id}`, avatarId: null, wins: 9, losses: 5, ties: 0, recordLabel: "9-5", pointsFor: pf, standingRank: rank, ...over };
}

function facts(myRank: number | null, over: Partial<StandingsFacts> = {}): StandingsFacts {
  const teams = [team("1", 1, 1500), team("2", 2, 1400), team("3", 3, 1300), team("4", myRank, 1450), team("5", 5, 1200), team("6", 6, 1100), team("7", 7, 1000), team("8", 8, 900)];
  return { teams, myRosterId: "4", opponentRosterId: "6", playoffTeams: 6, ...over };
}

describe("seasonCalendar", () => {
  it("reads the server block and treats 99 and out-of-range deadlines as none", () => {
    assert.equal(seasonCalendar({ season: 2026, trade_deadline: 99 })?.trade_deadline, null);
    assert.equal(seasonCalendar({ season: 2026, trade_deadline: 12 })?.trade_deadline, 12);
    assert.equal(seasonCalendar({ season: 2026, trade_deadline: 0 })?.trade_deadline, null);
    assert.deepEqual(seasonCalendar({ season: 2026, handled: ["2026:season_over", 4] })?.handled, ["2026:season_over"]);
    assert.equal(seasonCalendar({ season: 2026, status: " In_Season " })?.status, "in_season");
  });
  it("is null without a season", () => {
    assert.equal(seasonCalendar(null), null);
    assert.equal(seasonCalendar({ week: 3 }), null);
    assert.equal(seasonCalendar("x"), null);
  });
});

describe("dedupe keys carry the season year", () => {
  it("builds the stored id", () => {
    assert.equal(seasonMomentKey(2026, "season_over"), "2026:season_over");
    assert.equal(seasonMomentKey(2026, "halfway"), "2026:midseason");
    assert.equal(seasonMomentKey(2027, "deadline_card"), "2027:deadline_card");
  });
  it("last season's answer does not silence this season", () => {
    assert.equal(deadlineCardDue(cal({ week: 11, handled: ["2025:deadline_card"] })), true);
    assert.equal(deadlineCardDue(cal({ week: 11, handled: ["2026:deadline_card"] })), false);
  });
});

describe("deadline card", () => {
  it("is due exactly one week before the real deadline week", () => {
    assert.equal(deadlineCardDue(cal({ week: 10 })), false);
    assert.equal(deadlineCardDue(cal({ week: 11 })), true);
    assert.equal(deadlineCardDue(cal({ week: 12 })), false);
    assert.equal(deadlineCardDue(cal({ week: 13 })), false);
  });
  it("never shows without a real deadline (99 normalised to none)", () => {
    assert.equal(deadlineCardDue(cal({ week: 98, trade_deadline: null })), false);
    assert.equal(deadlineCardDue(cal({ week: 11, trade_deadline: null })), false);
    assert.equal(deadlineCardDue(cal({ week: null })), false);
  });
  it("is silent in the offseason", () => {
    assert.equal(deadlineCardDue(cal({ week: 11, status: "complete" })), false);
    assert.equal(deadlineCardDue(cal({ week: 11, status: "pre_draft" })), false);
  });
  it("uses week-based copy and drops the idea rows when there are no ideas", () => {
    const view = deadlineCardView(cal({ week: 11 }), [], 0);
    assert.equal(view?.title, "Trades close after Week 12");
    assert.equal(view?.sub, "This is Week 11. You have this week and next to make a deal.");
    assert.equal(view?.eyebrow, "Trade deadline · 1 week left");
    assert.deepEqual(view?.ideas, []);
    assert.equal(view?.primary, "Open trade ideas");
    assert.equal(deadlineCardView(cal({ week: 9 }), [], 0), null);
  });
  it("caps idea rows at two and counts all ideas", () => {
    const rows = deadlineIdeaRows([
      { title: "Get a RB from Team A", send: [], receive: [{ id: "1", name: "Christian Skattebo", position: "RB", team: "NYG", tier: null, isPick: false }], gain: 450, partner: "Team A" },
      { title: "Pick swap", send: [], receive: [{ id: null, name: "2027 R1", position: null, team: null, tier: null, isPick: true }], gain: 100, partner: null },
      { title: "Get a WR from Team B", send: [], receive: [{ id: "2", name: "Jordan Coker", position: "WR", team: "CAR", tier: null, isPick: false }], gain: null, partner: "Team B" },
      { title: "Get a TE", send: [], receive: [{ id: "3", name: "Third Player", position: "TE", team: "DAL", tier: null, isPick: false }], gain: 20, partner: null },
    ]);
    assert.deepEqual(rows.map((r) => r.name), ["C. Skattebo", "J. Coker", "T. Player"]);
    assert.equal(rows[0].gain, "+450");
    assert.equal(rows[1].gain, null);
    const view = deadlineCardView(cal({ week: 11 }), rows, 3);
    assert.equal(view?.ideas.length, 2);
    assert.equal(view?.primary, "See 3 trade ideas");
    assert.equal(deadlineCardView(cal({ week: 11 }), rows.slice(0, 1), 1)?.primary, "See 1 trade idea");
  });
});

describe("splash detection", () => {
  it("halfway comes only from the server's due flag, with or without a stance", () => {
    assert.equal(detectSeasonSplash({ calendar: cal({ week: 7 }), halfwayDue: true, inPlayoffField: null }), "halfway");
    assert.equal(detectSeasonSplash({ calendar: cal({ week: 7 }), halfwayDue: false, inPlayoffField: null }), null);
  });
  it("playoff weeks: a team in the field gets playoffs start, a team out gets regular season end", () => {
    assert.equal(detectSeasonSplash({ calendar: cal({ week: 15 }), halfwayDue: false, inPlayoffField: true }), "playoffs_start");
    assert.equal(detectSeasonSplash({ calendar: cal({ week: 15 }), halfwayDue: false, inPlayoffField: false }), "regular_season_end");
  });
  it("the real bracket outranks a seed guessed from the standings", () => {
    const at = (bracket: SeasonCalendar["bracket"], inField: boolean | null) =>
      detectSeasonSplash({ calendar: cal({ week: 15, bracket }), halfwayDue: false, inPlayoffField: inField });
    assert.equal(at("eliminated", true), "regular_season_end");
    assert.equal(at("consolation", true), "regular_season_end");
    assert.equal(at("alive", false), "playoffs_start");
    assert.equal(at("bye", false), "playoffs_start");
    assert.equal(at("unknown", true), "playoffs_start");
    assert.equal(at("champion", false), "regular_season_end");
    assert.equal(at(undefined, false), "regular_season_end");
    assert.equal(at("alive", null), null);
  });
  it("reads the bracket from the server calendar, unknown when absent", () => {
    assert.equal(seasonCalendar({ season: 2026, playoff_bracket: { status: "eliminated", round: 1, rounds: 3 } })?.bracket, "eliminated");
    assert.equal(seasonCalendar({ season: 2026 })?.bracket, "unknown");
    assert.equal(seasonCalendar({ season: 2026, playoff_bracket: null })?.bracket, "unknown");
  });
  it("only the exact playoff-start week, not the week before or later rounds", () => {
    assert.equal(detectSeasonSplash({ calendar: cal({ week: 14 }), halfwayDue: false, inPlayoffField: true }), null);
    assert.equal(detectSeasonSplash({ calendar: cal({ week: 16 }), halfwayDue: false, inPlayoffField: true }), null);
    assert.equal(detectSeasonSplash({ calendar: cal({ week: 15, playoff_week_start: null }), halfwayDue: false, inPlayoffField: true }), null);
  });
  it("unknown standings never guess a playoff splash", () => {
    assert.equal(detectSeasonSplash({ calendar: cal({ week: 15 }), halfwayDue: false, inPlayoffField: null }), null);
    assert.equal(needsStandings(cal({ week: 15 })), true);
    assert.equal(needsStandings(cal({ week: 9 })), false);
    assert.equal(needsStandings(cal({ week: 15, handled: ["2026:playoffs_start", "2026:regular_season_end"] })), false);
  });
  it("a handled moment does not return, and last season's key does not count", () => {
    assert.equal(detectSeasonSplash({ calendar: cal({ week: 15, handled: ["2026:playoffs_start"] }), halfwayDue: false, inPlayoffField: true }), null);
    assert.equal(detectSeasonSplash({ calendar: cal({ week: 15, handled: ["2025:playoffs_start"] }), halfwayDue: false, inPlayoffField: true }), "playoffs_start");
  });
  it("season over needs complete status AND the recency window", () => {
    const base = { week: 17, status: "complete" };
    assert.equal(detectSeasonSplash({ calendar: cal({ ...base, season_over_window_open: true }), halfwayDue: false, inPlayoffField: null }), "season_over");
    assert.equal(detectSeasonSplash({ calendar: cal({ ...base, season_over_window_open: false }), halfwayDue: false, inPlayoffField: null }), null);
    assert.equal(detectSeasonSplash({ calendar: cal({ ...base, season_over_window_open: true, handled: ["2026:season_over"] }), halfwayDue: false, inPlayoffField: null }), null);
    assert.equal(detectSeasonSplash({ calendar: cal({ status: "in_season", season_over_window_open: true }), halfwayDue: false, inPlayoffField: null }), null);
  });
  it("only one splash: the most recent moment wins", () => {
    assert.equal(detectSeasonSplash({ calendar: cal({ week: 15, status: "complete", season_over_window_open: true }), halfwayDue: true, inPlayoffField: true }), "season_over");
    assert.equal(detectSeasonSplash({ calendar: cal({ week: 15 }), halfwayDue: true, inPlayoffField: true }), "playoffs_start");
  });
  it("offseason statuses show nothing", () => {
    assert.equal(detectSeasonSplash({ calendar: cal({ week: 15, status: "pre_draft" }), halfwayDue: false, inPlayoffField: true }), null);
  });
});

describe("halfway", () => {
  it("uses the GM Plan stance labels and taglines in the GM Plan order", () => {
    assert.deepEqual(STANCE_CHOICES.map((c) => c.label), ["Competing", "Balanced", "Rebuilding"]);
    assert.deepEqual(STANCE_CHOICES.map((c) => c.tagline), ["Win now", "Both ways", "Youth + picks"]);
  });
  it("says the GM Plan's own headline for each stance", () => {
    assert.equal(STANCE_CHOICES[0].changes, "Win now. Buy upgrades for the stretch run.");
    assert.equal(STANCE_CHOICES[1].changes, "Stay flexible. Make value-positive trades.");
    assert.equal(STANCE_CHOICES[2].changes, "Build for next year. Sell aging vets for picks.");
  });
  it("names the week and the last regular-season week", () => {
    assert.equal(halfwayEyebrow(7, 15), "Halfway · Week 7 of 14");
    assert.equal(halfwayEyebrow(7, null), "Halfway · Week 7");
    assert.equal(halfwayEyebrow(null, 15), "Halfway");
  });
});

describe("standings splashes", () => {
  it("regular season end: record, standing and points-for place from real data", () => {
    const view = regularSeasonEndView(cal({ week: 15 }), facts(8));
    assert.equal(view?.title, "Week 14 is in the books");
    assert.deepEqual(view?.tiles.map((t) => t.label), ["Final record", "Standing, of 8 teams", "Points for"]);
    assert.equal(view?.tiles[1].value, "8th");
    assert.equal(view?.tiles[2].value, "2nd");
    assert.equal(view?.note, "The playoffs start in Week 15. Follow the bracket and plan for next season.");
  });
  it("leaves a tile out when it has no data", () => {
    const f = facts(8);
    f.teams = f.teams.map((t) => (t.rosterId === "4" ? { ...t, pointsFor: null, recordLabel: null, wins: null } : t));
    assert.deepEqual(regularSeasonEndView(cal({ week: 15 }), f)?.tiles.map((t) => t.label), ["Standing, of 8 teams"]);
  });
  it("is null when my team or playoff_teams is unknown", () => {
    assert.equal(regularSeasonEndView(cal({ week: 15 }), facts(8, { myRosterId: "zz" })), null);
    assert.equal(regularSeasonEndView(cal({ week: 15 }), facts(8, { playoffTeams: null })), null);
  });
  it("playoffs start: seed and opponent seed; a bye drops the opponent row", () => {
    const view = playoffsStartView(cal({ week: 15 }), facts(3));
    assert.equal(view?.title, "Round one starts now");
    assert.equal(view?.sub, "You are the 3 seed. Win and you move on.");
    assert.deepEqual(view?.teams.map((t) => t.tag), ["3 seed", "6 seed"]);
    assert.equal(view?.eyebrow, "Playoffs · Week 15");
    const bye = playoffsStartView(cal({ week: 15 }), facts(1, { opponentRosterId: null }));
    assert.equal(bye?.title, "The playoffs start now");
    assert.equal(bye?.teams.length, 1);
  });
  it("playoffs start is null for a team outside the field", () => {
    assert.equal(playoffsStartView(cal({ week: 15 }), facts(8)), null);
  });
  it("ordinals", () => {
    assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]);
  });
});

describe("season over", () => {
  const deck = (over: Record<string, unknown> = {}) => ({
    kind: "real",
    partial: false,
    season_label: "2026 season",
    team_name: "Revivalry",
    cards: [
      { id: "intro", eyebrow: "", title: "", sub: null, data: { record: "10-5" } },
      { id: "mvp", eyebrow: "", title: "", sub: null, data: { player: { id: "100", headshot_id: "100", name: "Christian Skattebo", pos: "RB", team: "NYG" } } },
    ],
    ...over,
  });
  it("shows the real record and MVP with a short name, and omits how far you went", () => {
    const view = seasonOverView(cal({ status: "complete" }), deck());
    assert.equal(view?.eyebrow, "Season over · 2026");
    assert.deepEqual(view?.tiles, [{ value: "10-5", label: "Final record" }]);
    assert.equal(view?.player?.name, "C. Skattebo");
    assert.equal(view?.player?.playerId, "100");
    assert.equal(view?.foot, "Opens your Season Wrapped for 2026.");
  });
  it("omits the MVP row when the deck has none, and is null with nothing real to show", () => {
    const noMvp = deck({ cards: [{ id: "intro", eyebrow: "", title: "", sub: null, data: { record: "10-5" } }] });
    assert.equal(seasonOverView(cal({ status: "complete" }), noMvp)?.player, null);
    assert.equal(seasonOverView(cal({ status: "complete" }), deck({ cards: [{ id: "luck", eyebrow: "", title: "", sub: null, data: {} }] })), null);
    assert.equal(seasonOverView(cal({ status: "complete" }), null), null);
    assert.equal(seasonOverView(cal({ status: "complete" }), deck({ partial: true })), null);
  });
});
