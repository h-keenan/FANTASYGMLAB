import { describe, expect, it } from "vitest";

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
    expect(seasonCalendar({ season: 2026, trade_deadline: 99 })?.trade_deadline).toBeNull();
    expect(seasonCalendar({ season: 2026, trade_deadline: 12 })?.trade_deadline).toBe(12);
    expect(seasonCalendar({ season: 2026, trade_deadline: 0 })?.trade_deadline).toBeNull();
    expect(seasonCalendar({ season: 2026, handled: ["2026:season_over", 4] })?.handled).toEqual(["2026:season_over"]);
    expect(seasonCalendar({ season: 2026, status: " In_Season " })?.status).toBe("in_season");
  });
  it("is null without a season", () => {
    expect(seasonCalendar(null)).toBeNull();
    expect(seasonCalendar({ week: 3 })).toBeNull();
    expect(seasonCalendar("x")).toBeNull();
  });
});

describe("dedupe keys carry the season year", () => {
  it("builds the stored id", () => {
    expect(seasonMomentKey(2026, "season_over")).toBe("2026:season_over");
    expect(seasonMomentKey(2026, "halfway")).toBe("2026:midseason");
    expect(seasonMomentKey(2027, "deadline_card")).toBe("2027:deadline_card");
  });
  it("last season's answer does not silence this season", () => {
    expect(deadlineCardDue(cal({ week: 11, handled: ["2025:deadline_card"] }))).toBe(true);
    expect(deadlineCardDue(cal({ week: 11, handled: ["2026:deadline_card"] }))).toBe(false);
  });
});

describe("deadline card", () => {
  it("is due exactly one week before the real deadline week", () => {
    expect(deadlineCardDue(cal({ week: 10 }))).toBe(false);
    expect(deadlineCardDue(cal({ week: 11 }))).toBe(true);
    expect(deadlineCardDue(cal({ week: 12 }))).toBe(false);
    expect(deadlineCardDue(cal({ week: 13 }))).toBe(false);
  });
  it("never shows without a real deadline (99 normalised to none)", () => {
    expect(deadlineCardDue(cal({ week: 98, trade_deadline: null }))).toBe(false);
    expect(deadlineCardDue(cal({ week: 11, trade_deadline: null }))).toBe(false);
    expect(deadlineCardDue(cal({ week: null }))).toBe(false);
  });
  it("is silent in the offseason", () => {
    expect(deadlineCardDue(cal({ week: 11, status: "complete" }))).toBe(false);
    expect(deadlineCardDue(cal({ week: 11, status: "pre_draft" }))).toBe(false);
  });
  it("uses week-based copy and drops the idea rows when there are no ideas", () => {
    const view = deadlineCardView(cal({ week: 11 }), [], 0);
    expect(view?.title).toBe("Trades close after Week 12");
    expect(view?.sub).toBe("This is Week 11. You have this week and next to make a deal.");
    expect(view?.eyebrow).toBe("Trade deadline · 1 week left");
    expect(view?.ideas).toEqual([]);
    expect(view?.primary).toBe("Open trade ideas");
    expect(deadlineCardView(cal({ week: 9 }), [], 0)).toBeNull();
  });
  it("caps idea rows at two and counts all ideas", () => {
    const rows = deadlineIdeaRows([
      { title: "Get a RB from Team A", send: [], receive: [{ id: "1", name: "Christian Skattebo", position: "RB", team: "NYG", tier: null, isPick: false }], gain: 450, partner: "Team A" },
      { title: "Pick swap", send: [], receive: [{ id: null, name: "2027 R1", position: null, team: null, tier: null, isPick: true }], gain: 100, partner: null },
      { title: "Get a WR from Team B", send: [], receive: [{ id: "2", name: "Jordan Coker", position: "WR", team: "CAR", tier: null, isPick: false }], gain: null, partner: "Team B" },
      { title: "Get a TE", send: [], receive: [{ id: "3", name: "Third Player", position: "TE", team: "DAL", tier: null, isPick: false }], gain: 20, partner: null },
    ]);
    expect(rows.map((r) => r.name)).toEqual(["C. Skattebo", "J. Coker", "T. Player"]);
    expect(rows[0].gain).toBe("+450");
    expect(rows[1].gain).toBeNull();
    const view = deadlineCardView(cal({ week: 11 }), rows, 3);
    expect(view?.ideas.length).toBe(2);
    expect(view?.primary).toBe("See 3 trade ideas");
    expect(deadlineCardView(cal({ week: 11 }), rows.slice(0, 1), 1)?.primary).toBe("See 1 trade idea");
  });
});

describe("splash detection", () => {
  it("halfway comes only from the server's due flag, with or without a stance", () => {
    expect(detectSeasonSplash({ calendar: cal({ week: 7 }), halfwayDue: true, inPlayoffField: null })).toBe("halfway");
    expect(detectSeasonSplash({ calendar: cal({ week: 7 }), halfwayDue: false, inPlayoffField: null })).toBeNull();
  });
  it("playoff weeks: a team in the field gets playoffs start, a team out gets regular season end", () => {
    expect(detectSeasonSplash({ calendar: cal({ week: 15 }), halfwayDue: false, inPlayoffField: true })).toBe("playoffs_start");
    expect(detectSeasonSplash({ calendar: cal({ week: 15 }), halfwayDue: false, inPlayoffField: false })).toBe("regular_season_end");
  });
  it("the real bracket outranks a seed guessed from the standings", () => {
    const at = (bracket: SeasonCalendar["bracket"], inField: boolean | null) =>
      detectSeasonSplash({ calendar: cal({ week: 15, bracket }), halfwayDue: false, inPlayoffField: inField });
    // Standings say in the field, bracket says out (or the reverse): the bracket wins.
    expect(at("eliminated", true)).toBe("regular_season_end");
    expect(at("consolation", true)).toBe("regular_season_end");
    expect(at("alive", false)).toBe("playoffs_start");
    expect(at("bye", false)).toBe("playoffs_start");
    // Unknown or champion: the standings answer stands, and without standings nothing is guessed.
    expect(at("unknown", true)).toBe("playoffs_start");
    expect(at("champion", false)).toBe("regular_season_end");
    expect(at(undefined, false)).toBe("regular_season_end");
    expect(at("alive", null)).toBeNull();
  });
  it("reads the bracket from the server calendar, unknown when absent", () => {
    expect(seasonCalendar({ season: 2026, playoff_bracket: { status: "eliminated", round: 1, rounds: 3 } })?.bracket).toBe("eliminated");
    expect(seasonCalendar({ season: 2026 })?.bracket).toBe("unknown");
    expect(seasonCalendar({ season: 2026, playoff_bracket: null })?.bracket).toBe("unknown");
  });
  it("only the exact playoff-start week, not the week before or later rounds", () => {
    expect(detectSeasonSplash({ calendar: cal({ week: 14 }), halfwayDue: false, inPlayoffField: true })).toBeNull();
    expect(detectSeasonSplash({ calendar: cal({ week: 16 }), halfwayDue: false, inPlayoffField: true })).toBeNull();
    expect(detectSeasonSplash({ calendar: cal({ week: 15, playoff_week_start: null }), halfwayDue: false, inPlayoffField: true })).toBeNull();
  });
  it("unknown standings never guess a playoff splash", () => {
    expect(detectSeasonSplash({ calendar: cal({ week: 15 }), halfwayDue: false, inPlayoffField: null })).toBeNull();
    expect(needsStandings(cal({ week: 15 }))).toBe(true);
    expect(needsStandings(cal({ week: 9 }))).toBe(false);
    expect(needsStandings(cal({ week: 15, handled: ["2026:playoffs_start", "2026:regular_season_end"] }))).toBe(false);
  });
  it("a handled moment does not return, and last season's key does not count", () => {
    expect(detectSeasonSplash({ calendar: cal({ week: 15, handled: ["2026:playoffs_start"] }), halfwayDue: false, inPlayoffField: true })).toBeNull();
    expect(detectSeasonSplash({ calendar: cal({ week: 15, handled: ["2025:playoffs_start"] }), halfwayDue: false, inPlayoffField: true })).toBe("playoffs_start");
  });
  it("season over needs complete status AND the recency window", () => {
    const base = { week: 17, status: "complete" };
    expect(detectSeasonSplash({ calendar: cal({ ...base, season_over_window_open: true }), halfwayDue: false, inPlayoffField: null })).toBe("season_over");
    expect(detectSeasonSplash({ calendar: cal({ ...base, season_over_window_open: false }), halfwayDue: false, inPlayoffField: null })).toBeNull();
    expect(detectSeasonSplash({ calendar: cal({ ...base, season_over_window_open: true, handled: ["2026:season_over"] }), halfwayDue: false, inPlayoffField: null })).toBeNull();
    expect(detectSeasonSplash({ calendar: cal({ status: "in_season", season_over_window_open: true }), halfwayDue: false, inPlayoffField: null })).toBeNull();
  });
  it("only one splash: the most recent moment wins", () => {
    expect(detectSeasonSplash({ calendar: cal({ week: 15, status: "complete", season_over_window_open: true }), halfwayDue: true, inPlayoffField: true })).toBe("season_over");
    expect(detectSeasonSplash({ calendar: cal({ week: 15 }), halfwayDue: true, inPlayoffField: true })).toBe("playoffs_start");
  });
  it("offseason statuses show nothing", () => {
    expect(detectSeasonSplash({ calendar: cal({ week: 15, status: "pre_draft" }), halfwayDue: false, inPlayoffField: true })).toBeNull();
  });
});

describe("halfway", () => {
  it("uses the GM Plan stance labels and taglines in the GM Plan order", () => {
    expect(STANCE_CHOICES.map((c) => c.label)).toEqual(["Competing", "Balanced", "Rebuilding"]);
    expect(STANCE_CHOICES.map((c) => c.tagline)).toEqual(["Win now", "Both ways", "Youth + picks"]);
  });
  it("says the GM Plan's own headline for each stance", () => {
    expect(STANCE_CHOICES[0].changes).toBe("Win now. Buy upgrades for the stretch run.");
    expect(STANCE_CHOICES[1].changes).toBe("Stay flexible. Make value-positive trades.");
    expect(STANCE_CHOICES[2].changes).toBe("Build for next year. Sell aging vets for picks.");
  });
  it("names the week and the last regular-season week", () => {
    expect(halfwayEyebrow(7, 15)).toBe("Halfway · Week 7 of 14");
    expect(halfwayEyebrow(7, null)).toBe("Halfway · Week 7");
    expect(halfwayEyebrow(null, 15)).toBe("Halfway");
  });
});

describe("standings splashes", () => {
  it("regular season end: record, standing and points-for place from real data", () => {
    const view = regularSeasonEndView(cal({ week: 15 }), facts(8));
    expect(view?.title).toBe("Week 14 is in the books");
    expect(view?.tiles.map((t) => t.label)).toEqual(["Final record", "Standing, of 8 teams", "Points for"]);
    expect(view?.tiles[1].value).toBe("8th");
    expect(view?.tiles[2].value).toBe("2nd");
    expect(view?.note).toBe("The playoffs start in Week 15. Follow the bracket and plan for next season.");
  });
  it("leaves a tile out when it has no data", () => {
    const f = facts(8);
    f.teams = f.teams.map((t) => (t.rosterId === "4" ? { ...t, pointsFor: null, recordLabel: null, wins: null } : t));
    expect(regularSeasonEndView(cal({ week: 15 }), f)?.tiles.map((t) => t.label)).toEqual(["Standing, of 8 teams"]);
  });
  it("is null when my team or playoff_teams is unknown", () => {
    expect(regularSeasonEndView(cal({ week: 15 }), facts(8, { myRosterId: "zz" }))).toBeNull();
    expect(regularSeasonEndView(cal({ week: 15 }), facts(8, { playoffTeams: null }))).toBeNull();
  });
  it("playoffs start: seed and opponent seed; a bye drops the opponent row", () => {
    const view = playoffsStartView(cal({ week: 15 }), facts(3));
    expect(view?.title).toBe("Round one starts now");
    expect(view?.sub).toBe("You are the 3 seed. Win and you move on.");
    expect(view?.teams.map((t) => t.tag)).toEqual(["3 seed", "6 seed"]);
    expect(view?.eyebrow).toBe("Playoffs · Week 15");
    const bye = playoffsStartView(cal({ week: 15 }), facts(1, { opponentRosterId: null }));
    expect(bye?.title).toBe("The playoffs start now");
    expect(bye?.teams.length).toBe(1);
  });
  it("playoffs start is null for a team outside the field", () => {
    expect(playoffsStartView(cal({ week: 15 }), facts(8))).toBeNull();
  });
  it("ordinals", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]);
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
    expect(view?.eyebrow).toBe("Season over · 2026");
    expect(view?.tiles).toEqual([{ value: "10-5", label: "Final record" }]);
    expect(view?.player?.name).toBe("C. Skattebo");
    expect(view?.player?.playerId).toBe("100");
    expect(view?.foot).toBe("Opens your Season Wrapped for 2026.");
  });
  it("omits the MVP row when the deck has none, and is null with nothing real to show", () => {
    const noMvp = deck({ cards: [{ id: "intro", eyebrow: "", title: "", sub: null, data: { record: "10-5" } }] });
    expect(seasonOverView(cal({ status: "complete" }), noMvp)?.player).toBeNull();
    expect(seasonOverView(cal({ status: "complete" }), deck({ cards: [{ id: "luck", eyebrow: "", title: "", sub: null, data: {} }] }))).toBeNull();
    expect(seasonOverView(cal({ status: "complete" }), null)).toBeNull();
    expect(seasonOverView(cal({ status: "complete" }), deck({ partial: true }))).toBeNull();
  });
});
