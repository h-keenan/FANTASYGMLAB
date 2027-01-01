import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  assignSlot,
  awayTakenText,
  awayWarning,
  canReportRow,
  commandBody,
  commandIntent,
  commandOutcome,
  countdownText,
  createCommandIds,
  finishLine,
  gameTimeLabel,
  groupLeagues,
  isLeaguesOff,
  LEAGUE_AI_RUNNING,
  LEAGUE_HELD,
  leagueScreen,
  leaguesEntryVisible,
  lineupDirty,
  lineupPayload,
  lineupWarnings,
  newCommandId,
  playsLabel,
  nextFreeAgentPage,
  ordinal,
  refreshDelay,
  sendOnce,
  signupClosed,
  slotCandidates,
  type LeagueDayResponse,
  type LeaguePlayer,
  type LeagueSlot,
  type LeagueSummary,
} from "./simLeagues.ts";

const p = (id: string, pos: LeaguePlayer["pos"], grade: LeaguePlayer["grade"] = "B", status: LeaguePlayer["status"] = "healthy"): LeaguePlayer => ({ id, name: id, pos, team: "AAA", status, grade });
const league = (o: Partial<LeagueSummary>): LeagueSummary => ({
  id: "l", name: "L", ranked: true, status: "open", teams: 12, season_days: 17, cadence_hours: 24, people: 3, ai_seats: 9, seats_open: 9,
  opens_at: null, starts_at: "2027-01-10T01:00:00Z", game_time_utc: "01:00", is_member: false, team_name: null, name_hidden: false, day: 0, next_due_at: null, ...o,
});

describe("countdown and time", () => {
  const at = "2027-01-10T01:00:00Z";
  const t = (offsetMs: number) => Date.parse(at) - offsetMs;
  it("says days, hours and minutes, then smaller", () => {
    assert.equal(countdownText(at, t(4 * 86400000 + 22 * 3600000 + 12 * 60000 + 5000)), "4d 22h 12m");
    assert.equal(countdownText(at, t(3 * 3600000 + 5 * 60000)), "3h 5m");
    assert.equal(countdownText(at, t(12 * 60000)), "12m");
    assert.equal(countdownText(at, t(20000)), "Under a minute");
    assert.equal(countdownText(at, t(-1)), "Starting");
    assert.equal(countdownText(null, 0), "");
  });
  it("shows game time in the person's own zone", () => {
    const now = Date.parse("2027-01-09T20:00:00Z");
    assert.equal(gameTimeLabel(at, now, "en-US", "America/New_York"), "Game time 8:00 PM EST");
    assert.match(gameTimeLabel(at, Date.parse("2027-01-08T20:00:00Z"), "en-US", "Asia/Tokyo"), /^Game time Sun, Jan 10 at 10:00 AM/);
  });
  it("says when the game plays, in the person's own zone, with the day only when it is not today", () => {
    const now = Date.parse("2027-01-09T20:00:00Z");
    assert.equal(playsLabel(at, now, "en-US", "America/New_York"), "Plays 8:00 PM");
    assert.equal(playsLabel(at, Date.parse("2027-01-06T20:00:00Z"), "en-US", "America/New_York"), "Plays Sat 8:00 PM");
    assert.equal(playsLabel(null, now), "");
  });
  it("reads again just after game time, then every 30 seconds for ten minutes", () => {
    const due = Date.parse(at);
    assert.equal(refreshDelay(at, due - 60_000), 75_000);
    assert.equal(refreshDelay(at, due + 20_000), 30_000);
    assert.equal(refreshDelay(at, due + 11 * 60_000), null);
    assert.equal(refreshDelay(null, due), null);
  });
  it("closes sign-up a minute before the start", () => {
    const s = Date.parse("2027-01-10T01:00:00Z");
    assert.equal(signupClosed(league({}), s - 61_000), false);
    assert.equal(signupClosed(league({}), s - 59_000), true);
    assert.equal(signupClosed(league({ status: "playing" }), 0), true);
  });
});

describe("states", () => {
  it("hides the entry for anything but a clean answer, and knows a 404", () => {
    assert.equal(leaguesEntryVisible({ ok: true, reason: "" }), true);
    assert.equal(leaguesEntryVisible({ ok: false, reason: "sim_storage_unavailable" }), false);
    assert.equal(leaguesEntryVisible(null), false);
    assert.equal(isLeaguesOff({ status: 404 }), true);
    assert.equal(isLeaguesOff({ status: 500 }), false);
  });
  it("maps an answer to a page", () => {
    assert.equal(leagueScreen({ ok: false, reason: "league_not_found" }), "gone");
    assert.equal(leagueScreen({ ok: true, reason: "", league: league({}), lobby: { seats: [], people: 0, ai_seats: 12 } }), "lobby");
    assert.equal(leagueScreen({ ok: true, reason: "", league: league({ status: "cancelled" }), lobby: { seats: [], people: 0, ai_seats: 12 } }), "cancelled");
  });
  it("splits my leagues into current and past and drops ones I am already in from the open list", () => {
    const mine = [league({ id: "a", status: "playing", is_member: true }), league({ id: "b", status: "complete", is_member: true })];
    const g = groupLeagues(mine, [league({ id: "a" }), league({ id: "c" })]);
    assert.deepEqual(g.current.map((l) => l.id), ["a"]);
    assert.deepEqual(g.past.map((l) => l.id), ["b"]);
    assert.deepEqual(g.open.map((l) => l.id), ["c"]);
  });
  it("names the finish", () => {
    const row = { rank: 2, team_id: "3", name: "Mine", wins: 9, losses: 5, ties: 0, pf: 1, pa: 1, streak: null, playoff_seed: null, playoff_status: null, is_you: true, is_person: true };
    const day = { league: { champion_team_id: "7" }, you: { team_id: "3", record: row }, standings: new Array(12).fill(row) } as unknown as LeagueDayResponse;
    assert.equal(finishLine(day), "You finished 2nd of 12 in the regular season");
    assert.equal(finishLine({ ...day, league: { champion_team_id: "3" } } as unknown as LeagueDayResponse), "You won the title");
    assert.deepEqual([1, 2, 3, 4, 11, 12, 13, 21, 22].map(ordinal), ["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd"]);
  });
  it("never offers a report on an AI team or on yourself", () => {
    assert.equal(canReportRow({ is_person: true, is_you: false }), true);
    assert.equal(canReportRow({ is_person: false, is_you: false }), false);
    assert.equal(canReportRow({ is_person: true, is_you: true }), false);
  });
});

describe("commands", () => {
  it("makes ids the server accepts", () => {
    for (let i = 0; i < 20; i++) assert.match(newCommandId(), /^[A-Za-z0-9_-]{8,64}$/);
  });
  it("keeps one id for the same tap until it ends", () => {
    let n = 0;
    const ids = createCommandIds(() => `id-number-${++n}`);
    const first = ids.idFor("cut:x");
    assert.equal(ids.idFor("cut:x"), first);
    assert.notEqual((ids.idFor("cut:y")), (first));
    ids.settle("cut:x");
    assert.notEqual((ids.idFor("cut:x")), (first));
  });
  it("sends a retried write under the id of the first try until the server answers", async () => {
    let n = 0;
    const ids = createCommandIds(() => `id-number-${++n}`);
    const seen: string[] = [];
    const lost = () => Object.assign(new Error("Failed to fetch"), { status: 0 });
    await assert.rejects(sendOnce("accept:t1", async (id) => { seen.push(id); throw lost(); }, ids));
    await assert.rejects(sendOnce("accept:t1", async (id) => { seen.push(id); throw Object.assign(new Error("Server error"), { status: 503 }); }, ids));
    assert.deepEqual(await sendOnce("accept:t1", async (id) => { seen.push(id); return { ok: true }; }, ids), { ok: true });
    assert.equal(new Set(seen).size, 1); // three tries, one id
    await sendOnce("accept:t1", async (id) => { seen.push(id); return { ok: true }; }, ids);
    assert.notEqual(seen[3], seen[0]); // an answer ended it: the next tap is a new action
    await assert.rejects(sendOnce("cut:p", async (id) => { seen.push(id); throw Object.assign(new Error("no"), { status: 422 }); }, ids));
    await sendOnce("cut:p", async (id) => { seen.push(id); return { ok: true }; }, ids);
    assert.notEqual(seen[4], seen[5]); // a 4xx is an answer too
    await sendOnce("claim:x", async (id) => { seen.push(id); return { ok: false, reason: "busy" }; }, ids);
    await sendOnce("claim:x", async (id) => { seen.push(id); return { ok: true }; }, ids);
    assert.equal(seen[6], seen[7]); // "busy" asks to be tried again with the same id
  });
  it("warns after a missed week, calmly and truthfully, and says what the AI GM does once it runs the team", () => {
    const away = { missed: 1, after: 2, takeover: true, ai_runs: false, taken_over: false };
    const warn = awayWarning(away)!;
    assert.equal(warn.title, "You missed a week");
    assert.ok(warn.line.includes("One more missed week and an AI GM runs your team"));
    for (const word of ["lineup", "claims and drops", "injured list", "trade"]) assert.ok(warn.line.includes(word));
    assert.equal(warn.button, "I'm here");
    assert.equal(awayWarning({ ...away, missed: 0 }), null);
    assert.equal(awayWarning({ ...away, takeover: false }), null); // the commissioner switched it off: nothing is lost by being away
    assert.equal(awayWarning({ ...away, taken_over: true, ai_runs: true }), null);
    assert.equal(awayWarning(undefined), null); // an older server says nothing
    assert.ok(awayTakenText({ ai_runs: true }).includes("injured list"));
    assert.ok(awayTakenText({ ai_runs: false }).includes("Nobody is running your team"));
    assert.equal(awayTakenText(undefined), LEAGUE_AI_RUNNING);
    for (const t of [warn.line, LEAGUE_AI_RUNNING, LEAGUE_HELD]) assert.doesNotMatch(t, /[\u2014\u2013]/);
  });
  it("sends the week and the id", () => {
    assert.deepEqual(commandBody({ kind: "cut", player: "p1" }, 4, "abcdefgh"), { kind: "cut", player: "p1", command_id: "abcdefgh", expected_week: 4 });
  });
  it("sorts answers into what the page does next", () => {
    assert.deepEqual(commandOutcome({ ok: true, duplicate: true }), { kind: "done", duplicate: true });
    assert.equal(commandOutcome({ ok: false, reason: "week_locked" }).kind, "closed");
    assert.equal(commandOutcome({ ok: false, reason: "week_mismatch" }).kind, "week_moved");
    assert.equal(commandOutcome({ ok: false, reason: "busy" }).kind, "retry");
    assert.equal(commandOutcome({ ok: false, reason: "roster_full" }).kind, "refused");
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
    assert.deepEqual(slotCandidates({ slots, bench }, 2).map((c) => c.player.id), ["r1", "t1", "r2"]);
    assert.deepEqual(slotCandidates({ slots, bench }, 0).map((c) => c.player.id), ["q2"]);
  });
  it("swaps a bench player in and the starter out", () => {
    const next = assignSlot({ slots, bench }, 1, bench[0]);
    assert.equal(next.slots[1].player?.id, "r2");
    assert.ok(next.bench.map((x) => x.id).includes("r1"));
    assert.equal(lineupDirty(slots, next.slots), true);
    assert.deepEqual(lineupPayload(next.slots)[1], ["RB", "r2"]);
  });
  it("moves a starter to a flex slot and sends the one displaced to the bench when the old slot cannot take him", () => {
    const next = assignSlot({ slots, bench }, 2, slots[1].player);
    assert.equal(next.slots[2].player?.id, "r1");
    assert.equal(next.slots[1].player, null);
    assert.ok(next.bench.map((x) => x.id).includes("w1"));
  });
  it("swaps two starters when both can take the other", () => {
    const two: LeagueSlot[] = [{ slot: "FLEX", player: p("w1", "WR") }, { slot: "FLEX", player: p("t1", "TE") }];
    const next = assignSlot({ slots: two, bench: [] }, 0, two[1].player);
    assert.deepEqual(next.slots.map((s) => s.player?.id), ["t1", "w1"]);
  });
  it("refuses a player the slot does not take", () => {
    const edit = { slots, bench };
    assert.equal(assignSlot(edit, 0, bench[1]), edit);
  });
  it("warns about a starter who will not score", () => {
    assert.deepEqual(lineupWarnings([{ slot: "QB", player: p("q1", "QB", "B", "out") }, { slot: "RB", player: null }]), ["q1 is out and will score 0.", "RB is empty."]);
  });
});

describe("free agent paging", () => {
  it("derives the next page from what has loaded, so a failed page is asked for again", () => {
    assert.equal(nextFreeAgentPage(0, 80, 25), 1);
    assert.equal(nextFreeAgentPage(25, 80, 25), 2);
    assert.equal(nextFreeAgentPage(50, 80, 25), 3);
    assert.equal(nextFreeAgentPage(80, 80, 25), null);
  });
});

describe('the autosub league commands', () => {
  it('a backup command has its own intent per starter and backup, and null means automatic', () => {
    assert.equal(commandIntent({ kind: 'backup', starter: 'p1', backup: 'p2' }), 'backup:p1:p2');
    assert.equal(commandIntent({ kind: 'backup', starter: 'p1', backup: null }), 'backup:p1:');
    assert.deepEqual(commandBody({ kind: 'backup', starter: 'p1', backup: null }, 3, 'abcdefgh'), { kind: 'backup', starter: 'p1', backup: null, command_id: 'abcdefgh', expected_week: 3 });
  });
  it('my_settings keeps its old intent and adds autosub only when it is sent', () => {
    assert.equal(commandIntent({ kind: 'my_settings', ai_trades: false }), 'my_settings::false:');
    assert.equal(commandIntent({ kind: 'my_settings', autosub: false }), 'my_settings::::false');
  });
});
