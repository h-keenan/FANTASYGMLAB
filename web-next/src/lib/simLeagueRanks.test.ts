// @vitest-environment node
import { describe, expect, it } from "vitest";

import { leagueSummary } from "./simLeagueFixtures";
import {
  asReady,
  badgeCountText,
  boardIsEmpty,
  canReportProfile,
  entryAria,
  finishShort,
  finishWord,
  mergeBoard,
  mixHex,
  monthYear,
  moveChip,
  moveLine,
  nextBoardPage,
  nextLeagueAction,
  nextMondayText,
  pinnedYou,
  placeLine,
  pointParts,
  profileHref,
  profileStats,
  rankFromLabel,
  rankToNextLine,
  reportedProfile,
  resultRows,
  resultState,
  resultSubtitle,
  shieldLabel,
  signedPoints,
  sinceText,
  stepChevrons,
  stepFraction,
  visibleBadges,
  type BoardEntry,
  type ProfileBadge,
  type PublicProfile,
  type RankInfo,
} from "./simLeagueRanks";

const rank = (points: number, over: Partial<RankInfo> = {}): RankInfo => {
  const floor = Math.floor(points / 100) * 100;
  return { metal: "Silver", step: "II", label: "Silver II", points, step_floor: floor, step_ceiling: floor + 100, to_next: floor + 100 - points, next_label: "Silver I", top_step: false, ...over };
};
const entry = (place: number, id: string | null, over: Partial<BoardEntry> = {}): BoardEntry => ({ place, public_id: id, team_name: `Team ${place}`, name_hidden: false, rank: rank(300), points: 300, titles: 0, is_you: false, ...over });

describe("rank wording", () => {
  it("says how far through the step a rank is", () => {
    expect(rankToNextLine(rank(362))).toBe("62 of 100 to Silver I");
    expect(stepFraction(rank(362))).toBeCloseTo(0.62);
    const top = rank(1450, { step: "I", label: "Diamond I", step_floor: 1400, step_ceiling: null, to_next: null, next_label: null, top_step: true });
    expect(rankToNextLine(top)).toBe("1450 points. Top step.");
    expect(stepFraction(top)).toBe(1);
  });

  it("reads before and after inside a step, or across steps", () => {
    expect(moveLine({ before: rank(338), after: rank(362) })).toBe("Silver II 38 to 62");
    expect(moveLine({ before: rank(290, { label: "Bronze I" }), after: rank(310) })).toBe("Bronze I to Silver II");
  });

  it("makes a gain positive and every other change neutral, never red", () => {
    expect(moveChip(24)).toEqual({ text: "+24", tone: "positive", spoken: "Up 24 points" });
    expect(moveChip(-12)).toEqual({ text: "-12", tone: "neutral", spoken: "Down 12 points" });
    expect(moveChip(0).tone).toBe("neutral");
    expect(signedPoints(0)).toBe("0");
  });

  it("draws one, two or three chevrons for the step", () => {
    expect(stepChevrons("III")).toHaveLength(1);
    expect(stepChevrons("II")).toHaveLength(2);
    expect(stepChevrons("I")).toHaveLength(3);
    expect(shieldLabel({ label: "Gold I" })).toBe("Gold I rank");
  });

  it("reads a metal and step from a label", () => {
    expect(rankFromLabel("Silver II")).toEqual({ metal: "Silver", step: "II", label: "Silver II" });
    expect(rankFromLabel("Top rank")).toBeNull();
    expect(rankFromLabel(undefined)).toBeNull();
  });

  it("mixes two colours", () => {
    expect(mixHex("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(mixHex("#102030", "#102030", 0.7)).toBe("#102030");
  });

  it("names the place", () => {
    expect(placeLine({ season: 214, all_time: null })).toBe("Place 214 this season");
    expect(placeLine({ season: null, all_time: null })).toBe("");
  });
});

describe("the season result", () => {
  const grade = { letter: "A-", rows: [{ key: "record", label: "Record", letter: "A", text: "Finished 11-3." }, { key: "trades", label: "Trades", letter: null, text: "Made 2 trades with AI GMs." }] };
  it("tells none, pending and ready apart", () => {
    expect(resultState(null)).toBe("none");
    expect(resultState(undefined)).toBe("none");
    expect(resultState({ ready: false })).toBe("pending");
    const ready = { ready: true as const, grade, points: { record: 12, playoffs: 8, draft: 4, total: 24, autopilot: false, reason: "" }, rank: { before: rank(338), after: rank(362), points_change: 24, moved: "same" as const }, finish: "runner_up", record: { wins: 11, losses: 3, ties: 0 } };
    expect(resultState(ready)).toBe("ready");
    expect(asReady(ready)).toBe(ready);
    expect(asReady({ ready: false })).toBeNull();
    expect(resultSubtitle(ready)).toBe("11-3, runner-up");
    expect(pointParts(ready.points).map((p) => p.text)).toEqual(["+12", "+8", "+4"]);
  });
  it("keeps the Trades row only when the server sent it", () => {
    expect(resultRows(grade).map((r) => r.key)).toEqual(["record", "trades"]);
    expect(resultRows({ letter: "B", rows: [grade.rows[0]] }).map((r) => r.key)).toEqual(["record"]);
  });
  it("words every finish", () => {
    expect(finishWord("champion")).toBe("champion");
    expect(finishWord("semifinal")).toBe("semifinalist");
    expect(finishWord("lost_round_1")).toBe("made the playoffs");
    expect(finishWord("missed")).toBe("missed the playoffs");
  });
});

describe("the next league", () => {
  const now = Date.parse("2027-01-05T15:00:00Z");
  it("offers to join while sign-up is open", () => {
    expect(nextLeagueAction([leagueSummary()], now)).toEqual({ kind: "join", id: leagueSummary().id, name: "Ranked Jan 4" });
  });
  it("gives the start date once sign-up is closed, or the next Monday when none is listed", () => {
    const closed = leagueSummary({ starts_at: "2027-01-05T15:00:30Z" });
    expect(nextLeagueAction([closed], now, "en-US", "UTC")).toEqual({ kind: "date", text: expect.stringContaining("The next league starts Tue, Jan 5") });
    expect(nextLeagueAction([], now, "en-US", "UTC")).toEqual({ kind: "date", text: "The next league opens for sign-up Mon, Jan 11." });
    expect(nextLeagueAction([leagueSummary({ seats_open: 0 })], now, "en-US", "UTC").kind).toBe("date");
  });
  it("finds the next Monday, never today", () => {
    expect(nextMondayText(Date.parse("2027-01-04T12:00:00Z"), "en-US", "UTC")).toBe("Mon, Jan 11");
    expect(nextMondayText(Date.parse("2027-01-10T12:00:00Z"), "en-US", "UTC")).toBe("Mon, Jan 11");
  });
});

describe("the leaderboard", () => {
  it("asks for the next page from what the answer says", () => {
    expect(nextBoardPage({ page: 1, pages: 3 })).toBe(2);
    expect(nextBoardPage({ page: 3, pages: 3 })).toBeNull();
    expect(nextBoardPage({})).toBeNull();
  });
  it("does not double a person when a page is asked for twice", () => {
    const merged = mergeBoard([entry(1, "a"), entry(2, "b")], [entry(2, "b"), entry(3, "c")]);
    expect(merged.map((e) => e.public_id)).toEqual(["a", "b", "c"]);
  });
  it("pins the own row only when it is not already in the list", () => {
    const you = entry(214, "me", { is_you: true });
    expect(pinnedYou([entry(1, "a")], you)).toBe(you);
    expect(pinnedYou([entry(1, "a"), entry(2, "me", { is_you: true })], you)).toBeNull();
    expect(pinnedYou([entry(1, "a")], null)).toBeNull();
  });
  it("knows an empty board and reads a row aloud", () => {
    expect(boardIsEmpty({ entries: [], you: null })).toBe(true);
    expect(boardIsEmpty({ entries: [], you: entry(1, "me") })).toBe(false);
    expect(entryAria(entry(3, "a", { is_you: true }))).toBe("3. Team 3 (you), Silver II, 300 points");
  });
  it("builds the profile address from the opaque id only", () => {
    expect(profileHref("ab 12")).toBe("/sim-leagues/profile/ab%2012");
  });
});

describe("the profile", () => {
  const badge = (n: number): ProfileBadge => ({ kind: "champion", label: `Badge ${n}`, date: "2026-12-07", league: "L" });
  const profile = (over: Partial<PublicProfile> = {}): PublicProfile => ({
    public_id: "abc", team_name: "Team", name_hidden: false, is_you: false, member_since: "2026-11", leagues_finished: 9, titles: 1,
    best_finish: { result: "champion", label: "Champion" }, best_grade: "A", rank: rank(300), peak_rank: rank(300), badges: [], report: { already_reported: false }, ...over,
  });
  it("writes months from the text", () => {
    expect(monthYear("2026-11")).toBe("Nov 2026");
    expect(monthYear("2026-12-07")).toBe("Dec 2026");
    expect(monthYear("nope")).toBe("");
    expect(sinceText("2026-11")).toBe("since Nov 2026");
    expect(sinceText("")).toBe("");
  });
  it("shows the four numbers", () => {
    expect(profileStats(profile()).map((s) => `${s.label}:${s.value}`)).toEqual(["Leagues:9", "Titles:1", "Best finish:Champion", "Best grade:A"]);
    expect(profileStats(profile({ best_grade: null, best_finish: { result: "missed", label: "x" } })).slice(2).map((s) => s.value)).toEqual(["None yet", "None yet"]);
    expect(finishShort("lost_round_2")).toBe("Playoffs");
  });
  it("previews four badges until expanded", () => {
    const all = [1, 2, 3, 4, 5, 6].map(badge);
    expect(visibleBadges(all, false)).toHaveLength(4);
    expect(visibleBadges(all, true)).toHaveLength(6);
    expect(badgeCountText(4)).toBe("4 earned");
  });
  it("offers a report only on another person's visible name not yet reported", () => {
    expect(canReportProfile(profile())).toBe(true);
    expect(canReportProfile(profile({ is_you: true, report: null }))).toBe(false);
    expect(canReportProfile(profile({ name_hidden: true }))).toBe(false);
    expect(canReportProfile(profile({ report: { already_reported: true } }))).toBe(false);
    expect(reportedProfile(profile({ report: { already_reported: true } }))).toBe(true);
    expect(reportedProfile(profile())).toBe(false);
  });
});
