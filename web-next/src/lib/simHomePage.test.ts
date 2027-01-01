// @vitest-environment node
import assert from "node:assert/strict";
import { it } from "vitest";

import { dailyFinished, dailyNotStarted, dailyPlaying } from "./simDailyFixtures.ts";
import { LOBBY_AS_HOST, LOBBY_OWN_COPY } from "./simFriendFixtures.ts";
import { asGauntlet } from "./simGauntlet.ts";
import { gauntletFinished, gauntletNone, gauntletSignup } from "./simGauntletFixtures.ts";
import type { SimGameLite } from "./simGame.ts";
import { EMPTY_SOURCES, HOME_LIST_SHOWN, simHomeModel, startHomeReads, type HomeCalls, type HomeSources } from "./simHomePage.ts";
import type { LeagueSummary } from "./simLeagues.ts";

const game = (id: string, over: Partial<SimGameLite> = {}): SimGameLite => ({
  id,
  seed: 7,
  engine_version: "1",
  settings: { teams: 12, regular_weeks: 14, playoff_weeks: 3, mode: "redraft" },
  status: "in_season",
  current_week: 4,
  difficulty: "normal",
  grade_letter: null,
  event_count: 10,
  created_at: "2027-01-01T00:00:00Z",
  updated_at: "2027-01-02T00:00:00Z",
  ...over,
} as SimGameLite);

const leagueSummary = (over: Partial<LeagueSummary> = {}): LeagueSummary => ({
  id: "11111111-1111-4111-8111-111111111111", name: "Ranked Jan 4", ranked: true, status: "open", teams: 12, season_days: 17, cadence_hours: 24,
  people: 7, ai_seats: 5, seats_open: 5, opens_at: "2027-01-04T00:00:00Z", starts_at: "2027-01-10T01:00:00Z", game_time_utc: "01:00",
  is_member: false, team_name: null, name_hidden: false, day: 0, next_due_at: "2027-01-10T01:00:00Z", ...over,
});

const off: HomeSources = {
  daily: { status: "off" },
  gauntlet: { status: "off" },
  ranked: { status: "off" },
  lobbies: { status: "off" },
  leagues: { status: "off" },
  myLobbies: { status: "off" },
  offers: {},
  gaps: {},
  away: {},
};
const on = <T,>(data: T) => ({ status: "on" as const, data });

it("every switch combination draws exactly the tiles that are on, and Solo always", () => {
  for (let mask = 0; mask < 16; mask++) {
    const daily = mask & 1, ranked = mask & 2, friends = mask & 4, gaunt = mask & 8;
    const s: HomeSources = {
      ...off,
      daily: daily ? on(dailyNotStarted as never) : off.daily,
      ranked: ranked ? on(true as const) : off.ranked,
      lobbies: friends ? on(true as const) : off.lobbies,
      gauntlet: gaunt ? on(asGauntlet(gauntletSignup)!) : off.gauntlet,
    };
    const keys = simHomeModel([], s, false).tiles.map((t) => t.key);
    const want = [daily ? "daily" : "", ranked ? "ranked" : "", friends ? "friends" : "", "solo", gaunt ? "gauntlet" : ""].filter(Boolean);
    assert.deepEqual(keys, want, `mask ${mask}`);
  }
});

it("with every switch off the page is Solo and the saved games, nothing else", () => {
  const m = simHomeModel([game("a"), game("b", { status: "complete", grade_letter: "B+" })], off, false);
  assert.deepEqual(m.tiles.map((t) => t.key), ["solo"]);
  assert.equal(m.turn.length, 0);
  assert.deepEqual(m.rows.map((r) => r.tag), ["SOLO", "SOLO"]);
  assert.ok(m.rows.every((r) => r.game));
});

it("while the reads are still out the page shows Solo only, no placeholders", () => {
  const m = simHomeModel([game("a")], EMPTY_SOURCES, false);
  assert.deepEqual(m.tiles.map((t) => t.key), ["solo"]);
  assert.equal(m.rows.length, 1);
});

it("the Gauntlet tile is only there while its season is open", () => {
  assert.equal(simHomeModel([], { ...off, gauntlet: on(asGauntlet(gauntletFinished)!) }, false).tiles.some((t) => t.key === "gauntlet"), false);
  assert.equal(asGauntlet(gauntletNone)?.stage, "none");
  assert.equal(simHomeModel([], { ...off, gauntlet: on(asGauntlet(gauntletNone)!) }, false).tiles.some((t) => t.key === "gauntlet"), false);
});

it("the Daily tile says what to do", () => {
  const line = (d: unknown) => simHomeModel([], { ...off, daily: on(d as never) }, false).tiles[0]!.line;
  assert.equal(line(dailyNotStarted), "New one today");
  assert.equal(line(dailyPlaying), "Keep playing");
  assert.equal(line(dailyFinished), "See the board");
});

it("Your turn is empty when nothing waits and names a draft or a trade offer when it does", () => {
  assert.equal(simHomeModel([game("a")], off, false).turn.length, 0);
  const drafting = simHomeModel([game("d", { status: "drafting" })], off, false).turn;
  assert.equal(drafting.length, 1);
  assert.equal(drafting[0]!.button, "Draft");
  const lg = leagueSummary({ id: "L1", name: "Sunday Crew", kind: "friends", status: "playing", is_member: true });
  const offers = simHomeModel([], { ...off, leagues: on([lg]), offers: { L1: 2 } }, false).turn;
  assert.equal(offers[0]!.line, "2 trade offers for you");
  assert.deepEqual(offers[0]!.target, { type: "trades", id: "L1" });
  const gaps = simHomeModel([], { ...off, leagues: on([lg]), gaps: { L1: 1 } }, false).turn;
  assert.equal(gaps[0]!.line, "1 starting spot needs a player");
  assert.equal(gaps[0]!.button, "Set lineup");
  assert.deepEqual(gaps[0]!.target, { type: "lineup", id: "L1" });
  assert.equal(simHomeModel([], { ...off, leagues: on([lg]), gaps: { L1: 3 } }, false).turn[0]!.line, "3 starting spots need a player");
  assert.equal(simHomeModel([], { ...off, leagues: on([{ ...lg, is_member: false }]), gaps: { L1: 3 } }, false).turn.length, 0);
});

it("the list tags friends, ranked and solo, skips Gauntlet pools and lobbies that became leagues", () => {
  const friendsLeague = leagueSummary({ id: "F1", name: "Sunday Crew", ranked: false, kind: "friends", status: "playing", is_member: true, day: 6 });
  const ranked = leagueSummary({ id: "R1", name: "Gold II league", status: "playing", is_member: true, day: 3 });
  const pool = leagueSummary({ id: "P1", name: "Pool 37", ranked: false, kind: "gauntlet", status: "playing", is_member: true });
  const notMine = leagueSummary({ id: "N1", is_member: false });
  const waiting = { ...LOBBY_AS_HOST, code: "WAIT01", name: "Thursday Lights", started: false, league_id: null };
  const became = { ...LOBBY_AS_HOST, code: "BECAME", name: "Sunday Crew", started: true, league_id: "F1" };
  const s: HomeSources = { ...off, leagues: on([friendsLeague, ranked, pool, notMine]), myLobbies: on([waiting, became, LOBBY_OWN_COPY]) };
  const rows = simHomeModel([game("g1")], s, false).rows;
  assert.deepEqual(rows.map((r) => `${r.tag}:${r.title}`), ["FRIENDS:Thursday Lights", "FRIENDS:Sunday Crew", "RANKED:Gold II league", "SOLO:Redraft · 12 teams"]);
});

it("a finished league's row says how you finished, with the trophy only for a win, and says Finished when the server sent nothing", () => {
  const line = (over: Partial<LeagueSummary>) => {
    const row = simHomeModel([], { ...off, leagues: on([leagueSummary({ id: "F1", kind: "friends", status: "complete", is_member: true, ...over })]) }, false).rows[0]!;
    return [row.line, row.won === true];
  };
  assert.deepEqual(line({ finish: { place: 1, of: 12, champion: "Mud Dogs", won: true } }), ["You won it all", true]);
  assert.deepEqual(line({ finish: { place: 4, of: 12, champion: "Mud Dogs", won: false } }), ["You finished 4th of 12. Champion: Mud Dogs", false]);
  assert.deepEqual(line({}), ["Finished", false]);
  assert.deepEqual(line({ status: "playing", finish: { place: 4, of: 12, champion: "Mud Dogs", won: false } }), line({ status: "playing" }));  // a league still playing never shows a finish
});

it("See all: a handful first, then every row", () => {
  const games = Array.from({ length: 8 }, (_, i) => game(`g${i}`, { updated_at: `2027-01-0${i + 1}T00:00:00Z` }));
  const closed = simHomeModel(games, off, false);
  assert.equal(closed.shown.length, HOME_LIST_SHOWN);
  assert.equal(closed.hasMore, true);
  assert.equal(simHomeModel(games, off, true).shown.length, 8);
  assert.equal(simHomeModel(games.slice(0, 3), off, false).hasMore, false);
});

it("reads: a 404, a missing table or a failure is just a source that is off, never an error", async () => {
  const boom = () => Promise.reject(Object.assign(new Error("x"), { status: 404 }));
  const calls: HomeCalls = {
    daily: boom,
    gauntlet: () => Promise.resolve({ ok: false, reason: "gauntlet_unavailable" }) as never,
    rankedOptions: () => Promise.reject(new Error("offline")),
    lobbyOptions: () => Promise.resolve({ ok: true, reason: "" }),
    myLeagues: boom,
    myLobbies: () => Promise.resolve({ ok: false, reason: "sim_storage_unavailable" }),
    leagueHome: boom,
  };
  const seen: HomeSources[] = [];
  const stop = startHomeReads(calls, (s) => seen.push(s));
  await new Promise((r) => setTimeout(r, 20));
  stop();
  const last = seen[seen.length - 1]!;
  assert.equal(last.daily.status, "off");
  assert.equal(last.gauntlet.status, "off");
  assert.equal(last.ranked.status, "off");
  assert.equal(last.lobbies.status, "on");
  assert.equal(last.leagues.status, "off");
  assert.equal(last.myLobbies.status, "off");
});

it("reads: league offers are counted for the few friend leagues in play", async () => {
  const lg = leagueSummary({ id: "F1", name: "Sunday Crew", ranked: false, kind: "friends", status: "playing", is_member: true });
  const calls: HomeCalls = {
    daily: () => Promise.reject(Object.assign(new Error("x"), { status: 404 })),
    gauntlet: () => Promise.reject(Object.assign(new Error("x"), { status: 404 })),
    rankedOptions: () => Promise.reject(Object.assign(new Error("x"), { status: 404 })),
    lobbyOptions: () => Promise.reject(Object.assign(new Error("x"), { status: 404 })),
    myLobbies: () => Promise.reject(Object.assign(new Error("x"), { status: 404 })),
    myLeagues: () => Promise.resolve({ ok: true, reason: "", leagues: [lg] }),
    leagueHome: () => Promise.resolve({ ok: true, reason: "", trades: { incoming: 3, outgoing: 0, waiting: 0 }, you: { team_id: "1", team_name: "Mine", name_hidden: false, mode: "human", roster_size: 16, record: null, lineup_gaps: 2 } }),
  };
  let last: HomeSources = EMPTY_SOURCES;
  const stop = startHomeReads(calls, (s) => (last = s));
  await new Promise((r) => setTimeout(r, 20));
  stop();
  assert.deepEqual(last.offers, { F1: 3 });
  assert.deepEqual(last.gaps, { F1: 2 });
});

it("an answer that lands after the page closes is ignored", async () => {
  let n = 0;
  const calls = { daily: () => Promise.resolve({ ok: true, reason: "" }), gauntlet: () => Promise.resolve({ ok: true, reason: "" }), rankedOptions: () => Promise.resolve({ ok: true }), lobbyOptions: () => Promise.resolve({ ok: true }), myLeagues: () => Promise.resolve({ ok: true, reason: "", leagues: [] }), myLobbies: () => Promise.resolve({ ok: true, reason: "", lobbies: [] }), leagueHome: () => Promise.resolve({ ok: true, reason: "" }) } as unknown as HomeCalls;
  const stop = startHomeReads(calls, () => (n += 1));
  stop();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(n, 0);
});

it("a missed week is the first thing on Your turn, with one tap that checks in", () => {
  const lg = leagueSummary({ id: "F9", name: "Sunday", ranked: false, status: "playing", kind: "friends", is_member: true } as Partial<LeagueSummary>);
  const away = { missed: 1, after: 2, takeover: true, ai_runs: false, taken_over: false };
  const turn = simHomeModel([], { ...off, leagues: on([lg]), gaps: { F9: 2 }, away: { F9: { away, week: 5 } } }, false).turn;
  assert.equal(turn[0]!.key, "away:F9");
  assert.equal(turn[0]!.button, "I'm here");
  assert.equal(turn[0]!.line, "You missed a week. One more missed week and an AI GM runs your team.");
  assert.deepEqual(turn[0]!.target, { type: "here", id: "F9", week: 5 });
  assert.equal(turn.length, 2); // the lineup item is still there
  assert.equal(simHomeModel([], { ...off, leagues: on([lg]), away: { F9: { away: { ...away, takeover: false }, week: 5 } } }, false).turn.length, 0);
  assert.equal(simHomeModel([], { ...off, leagues: on([{ ...lg, is_member: false }]), away: { F9: { away, week: 5 } } }, false).turn.length, 0);
});
