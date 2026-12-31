// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  assignSlot,
  canReportRow,
  commandBody,
  commandOutcome,
  countdownText,
  createCommandIds,
  finishLine,
  gameTimeLabel,
  groupLeagues,
  isLeaguesOff,
  leagueScreen,
  leaguesEntryVisible,
  lineupDirty,
  lineupPayload,
  lineupWarnings,
  newCommandId,
  nextFreeAgentPage,
  ordinal,
  refreshDelay,
  signupClosed,
  slotCandidates,
  type LeagueDayResponse,
  type LeaguePlayer,
  type LeagueSlot,
  type LeagueSummary,
} from "./simLeagues";

const p = (id: string, pos: LeaguePlayer["pos"], grade: LeaguePlayer["grade"] = "B", status: LeaguePlayer["status"] = "healthy"): LeaguePlayer => ({ id, name: id, pos, team: "AAA", status, grade });
const league = (o: Partial<LeagueSummary>): LeagueSummary => ({
  id: "l", name: "L", ranked: true, status: "open", teams: 12, season_days: 17, cadence_hours: 24, people: 3, ai_seats: 9, seats_open: 9,
  opens_at: null, starts_at: "2027-01-10T01:00:00Z", game_time_utc: "01:00", is_member: false, team_name: null, name_hidden: false, day: 0, next_due_at: null, ...o,
});

describe("countdown and time", () => {
  const at = "2027-01-10T01:00:00Z";
  const t = (offsetMs: number) => Date.parse(at) - offsetMs;
  it("says days, hours and minutes, then smaller", () => {
    expect(countdownText(at, t(4 * 86400000 + 22 * 3600000 + 12 * 60000 + 5000))).toBe("4d 22h 12m");
    expect(countdownText(at, t(3 * 3600000 + 5 * 60000))).toBe("3h 5m");
    expect(countdownText(at, t(12 * 60000))).toBe("12m");
    expect(countdownText(at, t(20000))).toBe("Under a minute");
    expect(countdownText(at, t(-1))).toBe("Starting");
    expect(countdownText(null, 0)).toBe("");
  });
  it("shows game time in the person's own zone", () => {
    const now = Date.parse("2027-01-09T20:00:00Z");
    expect(gameTimeLabel(at, now, "en-US", "America/New_York")).toBe("Game time 8:00 PM EST");
    expect(gameTimeLabel(at, Date.parse("2027-01-08T20:00:00Z"), "en-US", "Asia/Tokyo")).toMatch(/^Game time Sun, Jan 10 at 10:00 AM/);
  });
  it("reads again just after game time, then every 30 seconds for ten minutes", () => {
    const due = Date.parse(at);
    expect(refreshDelay(at, due - 60_000)).toBe(75_000);
    expect(refreshDelay(at, due + 20_000)).toBe(30_000);
    expect(refreshDelay(at, due + 11 * 60_000)).toBeNull();
    expect(refreshDelay(null, due)).toBeNull();
  });
  it("closes sign-up a minute before the start", () => {
    const s = Date.parse("2027-01-10T01:00:00Z");
    expect(signupClosed(league({}), s - 61_000)).toBe(false);
    expect(signupClosed(league({}), s - 59_000)).toBe(true);
    expect(signupClosed(league({ status: "playing" }), 0)).toBe(true);
  });
});

describe("states", () => {
  it("hides the entry for anything but a clean answer, and knows a 404", () => {
    expect(leaguesEntryVisible({ ok: true, reason: "" })).toBe(true);
    expect(leaguesEntryVisible({ ok: false, reason: "sim_storage_unavailable" })).toBe(false);
    expect(leaguesEntryVisible(null)).toBe(false);
    expect(isLeaguesOff({ status: 404 })).toBe(true);
    expect(isLeaguesOff({ status: 500 })).toBe(false);
  });
  it("maps an answer to a page", () => {
    expect(leagueScreen({ ok: false, reason: "league_not_found" })).toBe("gone");
    expect(leagueScreen({ ok: true, reason: "", league: league({}), lobby: { seats: [], people: 0, ai_seats: 12 } })).toBe("lobby");
    expect(leagueScreen({ ok: true, reason: "", league: league({ status: "cancelled" }), lobby: { seats: [], people: 0, ai_seats: 12 } })).toBe("cancelled");
  });
  it("splits my leagues into current and past and drops ones I am already in from the open list", () => {
    const mine = [league({ id: "a", status: "playing", is_member: true }), league({ id: "b", status: "complete", is_member: true })];
    const g = groupLeagues(mine, [league({ id: "a" }), league({ id: "c" })]);
    expect(g.current.map((l) => l.id)).toEqual(["a"]);
    expect(g.past.map((l) => l.id)).toEqual(["b"]);
    expect(g.open.map((l) => l.id)).toEqual(["c"]);
  });
  it("names the finish", () => {
    const row = { rank: 2, team_id: "3", name: "Mine", wins: 9, losses: 5, ties: 0, pf: 1, pa: 1, streak: null, playoff_seed: null, playoff_status: null, is_you: true, is_person: true };
    const day = { league: { champion_team_id: "7" }, you: { team_id: "3", record: row }, standings: new Array(12).fill(row) } as unknown as LeagueDayResponse;
    expect(finishLine(day)).toBe("You finished 2nd of 12 in the regular season");
    expect(finishLine({ ...day, league: { champion_team_id: "3" } } as unknown as LeagueDayResponse)).toBe("You won the title");
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal)).toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]);
  });
  it("never offers a report on an AI team or on yourself", () => {
    expect(canReportRow({ is_person: true, is_you: false })).toBe(true);
    expect(canReportRow({ is_person: false, is_you: false })).toBe(false);
    expect(canReportRow({ is_person: true, is_you: true })).toBe(false);
  });
});

describe("commands", () => {
  it("makes ids the server accepts", () => {
    for (let i = 0; i < 20; i++) expect(newCommandId()).toMatch(/^[A-Za-z0-9_-]{8,64}$/);
  });
  it("keeps one id for the same tap until it ends", () => {
    let n = 0;
    const ids = createCommandIds(() => `id-number-${++n}`);
    const first = ids.idFor("cut:x");
    expect(ids.idFor("cut:x")).toBe(first);
    expect(ids.idFor("cut:y")).not.toBe(first);
    ids.settle("cut:x");
    expect(ids.idFor("cut:x")).not.toBe(first);
  });
  it("sends the week and the id", () => {
    expect(commandBody({ kind: "cut", player: "p1" }, 4, "abcdefgh")).toEqual({ kind: "cut", player: "p1", command_id: "abcdefgh", expected_week: 4 });
  });
  it("sorts answers into what the page does next", () => {
    expect(commandOutcome({ ok: true, duplicate: true })).toEqual({ kind: "done", duplicate: true });
    expect(commandOutcome({ ok: false, reason: "week_locked" }).kind).toBe("closed");
    expect(commandOutcome({ ok: false, reason: "week_mismatch" }).kind).toBe("week_moved");
    expect(commandOutcome({ ok: false, reason: "busy" }).kind).toBe("retry");
    expect(commandOutcome({ ok: false, reason: "roster_full" }).kind).toBe("refused");
  });
});

describe("lineup", () => {
  const slots: LeagueSlot[] = [
    { slot: "QB", player: p("q1", "QB") },
    { slot: "RB", player: p("r1", "RB", "A") },
    { slot: "FLEX", player: p("w1", "WR") },
  ];
  const bench = [p("r2", "RB", "C"), p("t1", "TE", "B+"), p("q2", "QB")];
  it("lists who can fill a slot, best grade first", () => {
    expect(slotCandidates({ slots, bench }, 2).map((c) => c.player.id)).toEqual(["r1", "t1", "r2"]);
    expect(slotCandidates({ slots, bench }, 0).map((c) => c.player.id)).toEqual(["q2"]);
  });
  it("swaps a bench player in and the starter out", () => {
    const next = assignSlot({ slots, bench }, 1, bench[0]);
    expect(next.slots[1].player?.id).toBe("r2");
    expect(next.bench.map((x) => x.id)).toContain("r1");
    expect(lineupDirty(slots, next.slots)).toBe(true);
    expect(lineupPayload(next.slots)[1]).toEqual(["RB", "r2"]);
  });
  it("moves a starter to a flex slot and sends the one displaced to the bench when the old slot cannot take him", () => {
    const next = assignSlot({ slots, bench }, 2, slots[1].player);
    expect(next.slots[2].player?.id).toBe("r1");
    expect(next.slots[1].player).toBeNull();
    expect(next.bench.map((x) => x.id)).toContain("w1");
  });
  it("swaps two starters when both can take the other", () => {
    const two: LeagueSlot[] = [{ slot: "FLEX", player: p("w1", "WR") }, { slot: "FLEX", player: p("t1", "TE") }];
    const next = assignSlot({ slots: two, bench: [] }, 0, two[1].player);
    expect(next.slots.map((s) => s.player?.id)).toEqual(["t1", "w1"]);
  });
  it("refuses a player the slot does not take", () => {
    const edit = { slots, bench };
    expect(assignSlot(edit, 0, bench[1])).toBe(edit);
  });
  it("warns about a starter who will not score", () => {
    expect(lineupWarnings([{ slot: "QB", player: p("q1", "QB", "B", "out") }, { slot: "RB", player: null }])).toEqual(["q1 is out and will score 0.", "RB is empty."]);
  });
});

describe("free agent paging", () => {
  it("derives the next page from what has loaded, so a failed page is asked for again", () => {
    expect(nextFreeAgentPage(0, 80, 25)).toBe(1);
    expect(nextFreeAgentPage(25, 80, 25)).toBe(2);
    expect(nextFreeAgentPage(50, 80, 25)).toBe(3);
    expect(nextFreeAgentPage(80, 80, 25)).toBeNull();
  });
});
