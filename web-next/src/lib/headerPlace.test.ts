// @vitest-environment node
import assert from "node:assert/strict";
import { it } from "vitest";

import { HEADER_SPORTS, type HeaderSportEntry } from "./headerContext.model.ts";
import { pageToRestore, placeBarActive, placeBarTabs, placeButton, placeHome, placeKey, placeMenuGroup, rememberPlacePage, PLACE_MEMORY_MAX, samePlace, type Place } from "./headerPlace.ts";
import { buildSwitcher, EMPTY_SWITCHER_SOURCES, simLeagueInfo, startSwitcherReads, type SavedLeagueLite, type SwitcherSources } from "./placeSwitcher.ts";
import type { SimGameLite } from "./simGame.ts";
import type { LeagueSummary } from "./simLeagues.ts";

const league: Place = { kind: "league", leagueId: "L1", leagueName: "Corner Booth" };
const simHome: Place = { kind: "simHome", page: "home" };
const simLeague: Place = { kind: "simLeague", id: "S1", section: "home" };
const labels = (tabs: { label: string }[]) => tabs.map((t) => t.label);

const game = (id: string, over: Partial<SimGameLite> = {}): SimGameLite =>
  ({ id, seed: 7, engine_version: "1", settings: { teams: 12, regular_weeks: 14, mode: "dynasty" }, status: "in_season", current_week: 9, difficulty: "normal", grade_letter: null, event_count: 1, created_at: "2027-01-01T00:00:00Z", updated_at: "2027-01-02T00:00:00Z", ...over }) as SimGameLite;
const summary = (id: string, over: Partial<LeagueSummary> = {}): LeagueSummary =>
  ({ id, name: `Sim ${id}`, ranked: false, status: "playing", teams: 8, season_days: 17, cadence_hours: 24, people: 8, ai_seats: 0, seats_open: 0, opens_at: null, starts_at: null, game_time_utc: "01:00", is_member: true, team_name: null, name_hidden: false, day: 6, next_due_at: null, kind: "friends", week_label: "Week 6", ...over }) as LeagueSummary;
const saved = (n: number): SavedLeagueLite[] => Array.from({ length: n }, (_, i) => ({ league_id: `L${i + 1}`, league_name: i === 0 ? "Corner Booth" : `Office ${i + 1}` }));
const sources = (over: Partial<SwitcherSources> = {}): SwitcherSources => ({ leagues: { status: "on", data: [summary("S1")] }, games: { status: "on", data: [game("G1", { status: "drafting" }), game("G2", { status: "complete" })] }, offers: {}, leaguesFailed: false, ...over });
const base = { place: league, leagues: saved(2), sources: sources(), query: "", sport: null as string | null };

it("the header button says where you are", () => {
  assert.deepEqual(placeButton(league, { lensLabel: "Dynasty", teams: 12 }), { title: "Corner Booth", product: "football", productLabel: "Football", detail: "Dynasty, 12 teams", line: "Football · Dynasty, 12 teams", crest: { kind: "league", seed: "L1" }, ariaLabel: "Corner Booth, Football, Dynasty, 12 teams. Switch league or game" });
  assert.equal(placeButton(league, { lensLabel: "Redraft" }).line, "Football · Redraft");
  assert.equal(placeButton(league, { lensLabel: "Dynasty", sport: "basketball" }).line, "Basketball · Dynasty");
  assert.equal(placeButton(league, { lensLabel: "Dynasty", sport: "basketball" }).product, "basketball");
  assert.deepEqual([placeButton({ kind: "all" }).title, placeButton({ kind: "all" }).line], ["Your leagues", "Football"]);
  assert.deepEqual([placeButton(simHome).title, placeButton(simHome).line], ["Fantasy Sim", "Home"]);
  assert.equal(placeButton({ kind: "simHome", page: "friends" }).line, "Social");
  assert.deepEqual([placeButton(simLeague, { simName: "Sunday Crew", simKind: "friends" }).title, placeButton(simLeague, { simName: "Sunday Crew", simKind: "friends" }).line], ["Sunday Crew", "Fantasy Sim · Friends"]);
  assert.equal(placeButton(simLeague, { simName: "Sunday Crew", simKind: "friends" }).ariaLabel, "Sunday Crew, Fantasy Sim, friends. Switch league or game");
  // Before the Sim reads answer the league still has a name and a line.
  assert.deepEqual([placeButton(simLeague).title, placeButton(simLeague).line], ["Sim league", "Fantasy Sim"]);
});

it("the bottom bar follows the place", () => {
  assert.deepEqual(labels(placeBarTabs(league)), ["Today", "Team", "Trades", "League", "More"]);
  assert.deepEqual(labels(placeBarTabs({ kind: "all" })), ["Leagues", "Moves", "News", "More"]);
  assert.deepEqual(labels(placeBarTabs(simHome)), ["Home", "Leagues", "More"]);
  assert.deepEqual(labels(placeBarTabs(simHome)), ["Home", "Leagues", "More"]);
  assert.deepEqual(labels(placeBarTabs(simLeague)), ["Home", "Team", "Players", "Trades", "More"]);
  // The solo game keeps its own bar and orb.
  assert.deepEqual(placeBarTabs({ kind: "solo", gameId: "G1" }), []);
  for (const p of [league, { kind: "all" } as Place, simHome, simLeague]) assert.equal(placeBarTabs(p).at(-1)?.key, "more");
});

it("the lit tab is one of the bar's tabs", () => {
  const cases: [Place, string][] = [
    [{ kind: "all" }, "home"],
    [{ kind: "simHome", page: "leagues" }, "leagues"],
    [{ kind: "simHome", page: "friends" }, "home"],
    [{ kind: "simHome", page: "daily" }, "home"],
    [{ kind: "simLeague", id: "S1", section: "lineup" }, "team"],
    [{ kind: "simLeague", id: "S1", section: "players" }, "players"],
    [{ kind: "simLeague", id: "S1", section: "trades" }, "trades"],
    [{ kind: "simLeague", id: "S1", section: "chat" }, "home"],
    [{ kind: "simLeague", id: "S1", section: "league" }, "home"],
  ];
  for (const [place, key] of cases) {
    assert.equal(placeBarActive(place), key);
    assert.ok(placeBarTabs(place).some((t) => t.key === key), `${placeKey(place)} lights a tab that exists`);
  }
  // Outside a league, Moves and News light their own tab on their own page; any other page lights Leagues. Inside a league they stay in More.
  assert.equal(placeBarActive({ kind: "all" }, "moves"), "moves");
  assert.equal(placeBarActive({ kind: "all" }, "news"), "news");
  assert.equal(placeBarActive({ kind: "all" }, "friends"), "home");
  assert.equal(placeBarActive(league, "trades"), "trades");
  assert.equal(placeBarActive(league), "more");
});

it("the side menu adds a group only on the Sim places", () => {
  const on = { sim: { daily: true, gauntlet: true, chat: true } };
  assert.equal(placeMenuGroup(league, on), null);
  assert.equal(placeMenuGroup({ kind: "all" }, on), null);
  assert.deepEqual(placeMenuGroup(simHome, on)?.items.map((i) => i.label), ["Fantasy Sim home", "Leagues", "Daily Season", "The Gauntlet"]);
  assert.deepEqual(placeMenuGroup({ kind: "solo", gameId: "G1" }, on)?.items.map((i) => i.label), ["Fantasy Sim home", "Leagues", "Daily Season", "The Gauntlet"]);
  assert.deepEqual(placeMenuGroup(simLeague, on)?.items.map((i) => i.label), ["Fantasy Sim home", "League home", "Team", "Players", "Trades", "League standings", "Chat"]);
});

it("a Sim page that is off, or not answered yet, is not listed; Friends leagues, Leagues and the league pages always are", () => {
  // No options at all is the state before the server has answered: nothing switchable is drawn, so nothing flashes and vanishes.
  assert.deepEqual(placeMenuGroup(simHome)?.items.map((i) => i.key), ["home", "leagues"]);
  assert.deepEqual(placeMenuGroup(simHome, { sim: { daily: true, gauntlet: false, chat: false } })?.items.map((i) => i.key), ["home", "leagues", "daily"]);
  assert.deepEqual(placeMenuGroup(simHome, { sim: { daily: false, gauntlet: true, chat: false } })?.items.map((i) => i.key), ["home", "leagues", "gauntlet"]);
  assert.deepEqual(placeMenuGroup(simLeague)?.items.map((i) => i.key), ["sim", "home", "team", "players", "trades", "league"]);
  assert.deepEqual(placeMenuGroup(simLeague, { sim: { daily: true, gauntlet: true, chat: true } })?.items.map((i) => i.key), ["sim", "home", "team", "players", "trades", "league", "chat"]);
});

it("no menu row says Ranked", () => {
  for (const place of [simHome, simLeague, { kind: "solo", gameId: "G1" } as Place]) {
    for (const item of placeMenuGroup(place, { sim: { daily: true, gauntlet: true, chat: true } })?.items ?? []) assert.ok(!/ranked/i.test(item.label), item.label);
  }
});

it("a place has one key whatever page you are on in it", () => {
  assert.equal(placeKey({ kind: "simHome", page: "friends" }), placeKey(simHome));
  assert.equal(placeKey({ kind: "simLeague", id: "S1", section: "trades" }), placeKey(simLeague));
  assert.ok(samePlace(league, { kind: "league", leagueId: "L1", leagueName: "other name" }));
  assert.ok(!samePlace(league, { kind: "league", leagueId: "L2", leagueName: "Corner Booth" }));
  assert.deepEqual(placeHome({ kind: "simLeague", id: "S1", section: "chat" }), simLeague);
  assert.deepEqual(placeHome({ kind: "simHome", page: "friends" }), simHome);
});

it("last page memory: remembered per place, newest kept, and only restored while it still applies", () => {
  let mem = rememberPlacePage({}, league, "/my-team/L1?name=Corner%20Booth");
  mem = rememberPlacePage(mem, simHome, "/sim-leagues");
  assert.equal(pageToRestore(mem, league, () => true), "/my-team/L1?name=Corner%20Booth");
  assert.equal(pageToRestore(mem, simHome, () => true), "/sim-leagues");
  // The page no longer applies: nothing to restore, so the caller opens the place's home.
  assert.equal(pageToRestore(mem, league, () => false), null);
  assert.equal(pageToRestore(mem, { kind: "all" }, () => true), null);
  // Nothing is stored for a solo game (it has its own chrome) or for an empty page; the same page again changes nothing.
  assert.equal(rememberPlacePage(mem, { kind: "solo", gameId: "G1" }, "/gm-game?game=G1"), mem);
  assert.equal(rememberPlacePage(mem, league, ""), mem);
  assert.equal(rememberPlacePage(mem, simHome, "/sim-leagues"), mem);
  // Bounded.
  let big = {};
  for (let i = 0; i < PLACE_MEMORY_MAX + 10; i++) big = rememberPlacePage(big, { kind: "league", leagueId: `L${i}`, leagueName: "x" }, `/dashboard/L${i}`);
  assert.equal(Object.keys(big).length, PLACE_MEMORY_MAX);
  assert.equal(pageToRestore(big, { kind: "league", leagueId: "L0", leagueName: "x" }, () => true), null);
});

it("the switcher: Real leagues (All your leagues first, then each league) and Fantasy Sim (home, then Sim leagues and unfinished solo games)", () => {
  const m = buildSwitcher(base);
  assert.deepEqual(m.real.map((r) => r.title), ["All your leagues", "Corner Booth", "Office 2"]);
  assert.deepEqual(m.sim.map((r) => r.title), ["Fantasy Sim home", "Sim S1", "Dynasty · 12 teams"]);
  // The finished solo game is not listed.
  assert.equal(m.sim.filter((r) => r.place.kind === "solo").length, 1);
  assert.equal(m.sports, null);
  assert.equal(m.showSearch, false);
});

it("a check marks where you are, in whichever group", () => {
  const current = (p: Place) => buildSwitcher({ ...base, place: p });
  const at = (m: ReturnType<typeof buildSwitcher>) => [...m.real, ...m.sim].filter((r) => r.current).map((r) => r.title);
  assert.deepEqual(at(current(league)), ["Corner Booth"]);
  assert.deepEqual(at(current({ kind: "all" })), ["All your leagues"]);
  assert.deepEqual(at(current(simHome)), ["Fantasy Sim home"]);
  assert.deepEqual(at(current({ kind: "simHome", page: "friends" })), ["Fantasy Sim home"]);
  assert.deepEqual(at(current({ kind: "simLeague", id: "S1", section: "trades" })), ["Sim S1"]);
  // A league you are in is listed even before the saved list has answered.
  assert.deepEqual(at(buildSwitcher({ ...base, leagues: [] })), ["Corner Booth"]);
});

it("a dot marks a Sim league or solo game that needs you, from signals the Sim home already has", () => {
  const dots = (s: SwitcherSources) => buildSwitcher({ ...base, sources: s }).sim.filter((r) => r.dot).map((r) => r.title);
  // The drafting solo game waits on your pick.
  assert.deepEqual(dots(sources()), ["Dynasty · 12 teams"]);
  // Trade offers the home already read for a friends league.
  assert.deepEqual(dots(sources({ offers: { S1: 2 } })), ["Sim S1", "Dynasty · 12 teams"]);
  // No dot anywhere in the real leagues group.
  assert.deepEqual(buildSwitcher({ ...base, sources: sources({ offers: { S1: 2 } }) }).real.filter((r) => r.dot), []);
});

it("if the Fantasy Sim reads failed or are off, real leagues still work and only Fantasy Sim home shows", () => {
  const off: SwitcherSources = { leagues: { status: "off" }, games: { status: "off" }, leaguesFailed: false, offers: {} };
  const m = buildSwitcher({ ...base, sources: off });
  assert.deepEqual(m.real.map((r) => r.title), ["All your leagues", "Corner Booth", "Office 2"]);
  assert.deepEqual(m.sim.map((r) => r.title), ["Fantasy Sim home"]);
  const waiting = buildSwitcher({ ...base, sources: EMPTY_SWITCHER_SOURCES });
  assert.deepEqual(waiting.sim.map((r) => r.title), ["Fantasy Sim home"]);
  // One read failing leaves the other one's rows.
  const half = buildSwitcher({ ...base, sources: sources({ leagues: { status: "off" } }) });
  assert.deepEqual(half.sim.map((r) => r.title), ["Fantasy Sim home", "Dynasty · 12 teams"]);
});

it("a finished or closed Sim league, a league you are not in and a Gauntlet pool are not listed", () => {
  const s = sources({ leagues: { status: "on", data: [summary("S1"), summary("S2", { status: "complete" }), summary("S3", { status: "cancelled" }), summary("S4", { is_member: false }), summary("S5", { kind: "gauntlet" })] } });
  assert.deepEqual(buildSwitcher({ ...base, sources: s }).sim.filter((r) => r.place.kind === "simLeague").map((r) => r.title), ["Sim S1"]);
});

it("search shows from 6 leagues and filters leagues and games, keeping the fixed rows", () => {
  assert.equal(buildSwitcher({ ...base, leagues: saved(5) }).showSearch, false);
  const six = buildSwitcher({ ...base, leagues: saved(6) });
  assert.equal(six.showSearch, true);
  assert.equal(six.leagueCount, 6);
  const q = buildSwitcher({ ...base, leagues: saved(6), query: "office 3" });
  assert.deepEqual(q.real.map((r) => r.title), ["All your leagues", "Office 3"]);
  assert.deepEqual(q.sim.map((r) => r.title), ["Fantasy Sim home"]);
  assert.equal(q.noMatch, false);
  const none = buildSwitcher({ ...base, leagues: saved(6), query: "zzzz" });
  assert.equal(none.noMatch, true);
  assert.deepEqual(buildSwitcher({ ...base, leagues: saved(6), query: "sim s1" }).sim.map((r) => r.title), ["Fantasy Sim home", "Sim S1"]);
});

it("the sport row shows only with more than one sport, and filters real leagues by sport", () => {
  assert.equal(buildSwitcher(base).sports, null);
  const fixture: HeaderSportEntry = { id: "fixture", label: "Fixture", hasData: true, hasLens: false, identitySubline: () => null, staticChips: () => [] };
  HEADER_SPORTS.push(fixture);
  try {
    const rows: SavedLeagueLite[] = [{ league_id: "L1", league_name: "Corner Booth" }, { league_id: "L9", league_name: "Other Game", sport: "fixture" }];
    const foot = buildSwitcher({ ...base, leagues: rows, sport: "football" });
    assert.deepEqual(foot.sports?.map((s) => [s.label, s.active]), [["Football", true], ["Fixture", false]]);
    assert.deepEqual(foot.real.map((r) => r.title), ["All your leagues", "Corner Booth"]);
    assert.equal(foot.sim.length > 0, true);
    const other = buildSwitcher({ ...base, place: { kind: "all" }, leagues: rows, sport: "fixture" });
    assert.deepEqual(other.real.map((r) => r.title), ["All your leagues", "Other Game"]);
    // Fantasy Sim is a football game: another sport has no Sim group.
    assert.deepEqual(other.sim, []);
  } finally {
    HEADER_SPORTS.pop();
  }
});

it("the Sim league's name and kind come from the list read, and the reads are two list calls", async () => {
  // Changed with the one-colour crest: the answer also carries your team in that league (its name and seat) for the crest; this fixture has no team name or id yet.
  assert.deepEqual(simLeagueInfo(sources(), "S1"), { name: "Sim S1", kind: "friends", crest: { name: "Sim S1", seat: null } });
  assert.equal(simLeagueInfo(sources(), "nope"), null);
  assert.equal(simLeagueInfo(EMPTY_SWITCHER_SOURCES, "S1"), null);
  const calls: string[] = [];
  let latest = EMPTY_SWITCHER_SOURCES;
  const stop = startSwitcherReads(
    { myLeagues: async () => (calls.push("leagues"), { ok: true, leagues: [summary("S1")] }), games: async () => (calls.push("games"), { ok: true, games: [game("G1")] }) },
    (s) => (latest = s),
    () => ({ S1: 1 }),
  );
  await new Promise((r) => setTimeout(r, 5));
  stop();
  assert.deepEqual(calls.sort(), ["games", "leagues"]);
  assert.equal(latest.leagues.status, "on");
  assert.equal(latest.games.status, "on");
  assert.deepEqual(latest.offers, { S1: 1 });
  // A read that throws, or answers "unavailable", is simply off.
  let broken = EMPTY_SWITCHER_SOURCES;
  const stop2 = startSwitcherReads(
    { myLeagues: async () => { throw new Error("down"); }, games: async () => ({ ok: false, reason: "sim_storage_unavailable" }) },
    (s) => (broken = s),
  );
  await new Promise((r) => setTimeout(r, 5));
  stop2();
  assert.equal(broken.leagues.status, "off");
  assert.equal(broken.games.status, "off");
});

it("a failed Fantasy Sim leagues read says so; a switched off or missing one stays quiet", async () => {
  const run = async (myLeagues: () => Promise<{ ok?: boolean; reason?: string; leagues?: ReturnType<typeof summary>[] }>) => {
    let latest = EMPTY_SWITCHER_SOURCES;
    const stop = startSwitcherReads({ myLeagues, games: async () => ({ ok: true, games: [] }) }, (s) => (latest = s));
    await new Promise((r) => setTimeout(r, 5));
    stop();
    return latest;
  };
  const down = await run(async () => { throw new Error("down"); });
  assert.equal(down.leagues.status, "off");
  assert.equal(down.leaguesFailed, true);
  assert.equal(buildSwitcher({ ...base, sources: down }).simFailed, true);
  assert.equal((await run(async () => ({ ok: false, reason: "server_error" }))).leaguesFailed, true);
  assert.equal((await run(async () => { throw Object.assign(new Error("gone"), { status: 404 }); })).leaguesFailed, false);
  assert.equal((await run(async () => ({ ok: false, reason: "sim_storage_unavailable" }))).leaguesFailed, false);
  const fine = await run(async () => ({ ok: true, leagues: [summary("S1")] }));
  assert.equal(fine.leaguesFailed, false);
  assert.equal(buildSwitcher({ ...base, sources: fine }).simFailed, false);
});
