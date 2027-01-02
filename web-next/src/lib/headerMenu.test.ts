// @vitest-environment node
import assert from "node:assert/strict";
import { it } from "vitest";

import { MENU_LEAGUES_SHOWN, MENU_SIDES, productCards, simCardLine, acrossCells, buildDeskMenu, buildSimMenu, footProLabel, leagueCells, menuInHeading, menuShowAll, menuSideOf, simGridLeague, startCells, windowLeagues } from "./headerMenu.ts";
import { EMPTY_SWITCHER_SOURCES, type SavedLeagueLite } from "./placeSwitcher.ts";
import type { Place } from "./headerPlace.ts";

const league = (id: string): Place => ({ kind: "league", leagueId: id, leagueName: `Office ${id}` });
const saved = (n: number): SavedLeagueLite[] => Array.from({ length: n }, (_, i) => ({ league_id: `L${i + 1}`, league_name: `Office L${i + 1}` }));
const base = { place: league("L1"), leagues: saved(3), sources: EMPTY_SWITCHER_SOURCES, query: "", sport: null as string | null };

it("the switch names the two sides and opens on the side you are in", () => {
  assert.deepEqual(MENU_SIDES.map((s) => s.label), ["FantasyDesk", "Fantasy Sim"]);
  // The two product cards: football only has data today, so exactly two; Daily is named only when it is on.
  assert.deepEqual(productCards({ daily: true }).map((c) => [c.key, c.name, c.line]), [["football", "Football", "Your real leagues"], ["sim", "Fantasy Sim", "Friends, solo, daily"]]);
  assert.equal(simCardLine({ daily: false }), "Friends and solo");
  assert.equal(menuSideOf(league("L1")), "desk");
  assert.equal(menuSideOf({ kind: "all" }), "desk");
  for (const p of [{ kind: "simHome", page: "home" }, { kind: "simLeague", id: "S", section: "home" }, { kind: "solo", gameId: "G" }] as Place[]) assert.equal(menuSideOf(p), "sim");
});

it("the grids keep the drawing's order and short names, with the full name for a screen reader", () => {
  assert.deepEqual(leagueCells().map((c) => c.label), ["Today", "Team", "Matchup", "Waivers", "Trades", "Players", "Rankings", "Draft", "GM Plan", "Games", "Commish"]);
  const byKey = Object.fromEntries(leagueCells().map((c) => [c.key, c]));
  assert.equal(byKey["my-team"]!.name, "My Team");
  assert.equal(byKey["trade-hub"]!.name, "Trade Hub");
  assert.equal(byKey["commissioner"]!.pro, true);
  assert.equal(byKey["dashboard"]!.pro, false);
  assert.deepEqual(acrossCells("web").map((c) => c.label), ["Moves", "News", "NFL games", "Standing", "Social"]);
  assert.deepEqual(acrossCells("app").map((c) => c.label), ["Moves", "News", "NFL games", "Standing", "Social", "Your players"]);
  assert.deepEqual(startCells().map((c) => c.label), ["Features", "League guide", "Sample league"]);
});

it("up to five leagues show whole; more show the current one and the next four, then Show all", () => {
  const rows = Array.from({ length: 8 }, (_, i) => ({ id: i + 1, current: i === 5 }));
  assert.equal(MENU_LEAGUES_SHOWN, 5);
  assert.equal(windowLeagues(rows.slice(0, 5), { expanded: false, searching: false }).hidden, 0);
  const w = windowLeagues(rows, { expanded: false, searching: false });
  assert.deepEqual(w.shown.map((r) => r.id), [6, 1, 2, 3, 4]);
  assert.equal(w.hidden, 3);
  assert.equal(windowLeagues(rows, { expanded: true, searching: false }).shown.length, 8);
  assert.equal(windowLeagues(rows, { expanded: false, searching: true }).shown.length, 8);
  assert.equal(menuShowAll(8), "Show all 8 leagues");
  assert.equal(menuInHeading("Office"), "In Office");
});

it("the desk side lists real leagues apart from All your leagues; searching shows every match", () => {
  const m = buildDeskMenu({ ...base, leagues: saved(8) });
  assert.equal(m.leagues.length, 8);
  assert.equal(m.shown.length, 5);
  assert.equal(m.shown[0]!.current, true);
  assert.equal(m.hidden, 3);
  assert.equal(m.all.place.kind, "all");
  assert.equal(m.showSearch, true);
  const searched = buildDeskMenu({ ...base, leagues: saved(8), query: "office" });
  assert.equal(searched.shown.length, 8);
  assert.equal(buildDeskMenu({ ...base, leagues: saved(8), expanded: true }).shown.length, 8);
  assert.equal(buildDeskMenu({ ...base, leagues: saved(8), query: "zzzz" }).noMatch, true);
});

it("the Sim side keeps Sim leagues and solo games apart from the Sim home row", () => {
  const sources = {
    ...EMPTY_SWITCHER_SOURCES,
    leagues: { status: "on" as const, data: [{ id: "S1", name: "Sim S1", kind: "friends", status: "playing", is_member: true, teams: 4, week_label: "Week 1" }] } as never,
    games: { status: "on" as const, data: [{ id: "G1", status: "drafting", settings: { teams: 12 } }] } as never,
  };
  const m = buildSimMenu({ ...base, place: { kind: "simHome", page: "home" }, sources });
  assert.equal(m.home?.current, true);
  assert.deepEqual(m.rows.map((r) => r.place.kind).sort(), ["simLeague", "solo"]);
  assert.equal(m.failed, false);
  assert.equal(buildSimMenu({ ...base, sources: { ...sources, leaguesFailed: true } }).failed, true);
});

it("the Sim league page grid is only for a shared Sim league; the foot follows the plan", () => {
  assert.equal(simGridLeague({ kind: "simLeague", id: "S1", section: "home" }), "S1");
  assert.equal(simGridLeague({ kind: "solo", gameId: "G" }), null);
  assert.equal(simGridLeague({ kind: "simHome", page: "home" }), null);
  assert.equal(simGridLeague(league("L1")), null);
  assert.deepEqual([footProLabel(false), footProLabel(true), footProLabel(null)], ["See Pro", "Pro", null]);
});
