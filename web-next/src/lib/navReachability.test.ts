// @vitest-environment node
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { MENU_COPY, acrossCells, buildDeskMenu, buildSimMenu, footProLabel, leagueCells, playItems, simLeagueCells, startCells } from "./headerMenu";
import { placeBarTabs, placeMenuGroup, type SimSwitches } from "./headerPlace";
import { navSheetGroups } from "./navSheet";
import { useNavDestinations, type NavDestination } from "./navDestinations";
import { EMPTY_SWITCHER_SOURCES } from "./placeSwitcher";
import { prospectsHref } from "./retiredRoutes";

/**
 * The navigation reorganisation moved things; it must never make a place unreachable. This lists every menu row of the phone sheet
 * (a league open, and no league) and every bar tab, and checks each old place still has a way in: a row, a bar tab, or a redirect.
 */
const APP_DIR = path.join(process.cwd(), "src", "app");

function sheet(leagueId: string | null) {
  // eslint-disable-next-line react-hooks/rules-of-hooks -- a plain function of its args, not stateful
  const nav = useNavDestinations(leagueId, leagueId ? "My League" : "");
  return navSheetGroups<NavDestination>({
    leagueName: leagueId ? "My League" : null,
    core: nav.coreLeagueDestinations,
    tools: nav.gmToolsDestinations,
    general: nav.generalDestinations,
    start: nav.startDestinations,
    account: nav.accountDestinations,
  });
}
const rows = (leagueId: string | null) => Object.fromEntries(sheet(leagueId).flatMap((g) => g.rows.map((r) => [r.label, { group: g.title, path: r.path }])));

describe("nothing reachable became unreachable", () => {
  it("every row of the More sheet inside a league is still there", () => {
    const r = rows("L1");
    for (const label of ["Today", "My Team", "Matchup", "Waivers", "League Rankings", "Players", "Trade Hub", "GM Plan", "Draft", "Games", "Commissioner", "Your leagues", "Moves", "NFL games", "Fantasy Sim", "News", "Social", "Features", "First league guide", "Pro", "Account"]) {
      expect(r[label], label).toBeTruthy();
    }
    expect(r["Features"]!.group).toBe("Getting started");
    expect(r["First league guide"]!.group).toBe("Getting started");
  });

  it("outside a league the sheet still lists the across-leagues pages", () => {
    const r = rows(null);
    for (const label of ["Your leagues", "Moves", "NFL games", "Fantasy Sim", "News", "Social", "Features", "First league guide", "Pro", "Account"]) expect(r[label], label).toBeTruthy();
  });

  it("All your leagues: Leagues, Moves, News and More in the bar; inside a league Moves and News stay in More", () => {
    expect(placeBarTabs({ kind: "all" }).map((t) => t.label)).toEqual(["Leagues", "Moves", "News", "More"]);
    expect(placeBarTabs({ kind: "league", leagueId: "L1", leagueName: "L" }).map((t) => t.label)).toEqual(["Today", "Team", "Trades", "League", "More"]);
    expect(rows("L1")["Moves"]!.path).toBe("/moves");
    expect(rows("L1")["News"]!.path).toContain("/news");
  });

  it("every row that is a plain page exists as a route", () => {
    for (const d of sheet("L1").flatMap((g) => g.rows)) {
      const segment = d.path.split("?")[0]!.split("#")[0]!.split("/")[1]!;
      expect(existsSync(path.join(APP_DIR, segment)), `${d.label}: /${segment}`).toBe(true);
    }
  });

  it("the old Draft Prospects tab, the old Scouting tab and the old Needs tab each still land somewhere", () => {
    expect(prospectsHref("L1", "My League")).toBe("/players/L1?name=My%20League&tab=prospects");
    expect(existsSync(path.join(APP_DIR, "draft-center", "[leagueId]", "page.tsx"))).toBe(true);
    expect(existsSync(path.join(APP_DIR, "my-team", "[leagueId]", "page.tsx"))).toBe(true);
  });

  it("the Season Forecast page lives at its new address and keeps its GM Plan tab", () => {
    expect(existsSync(path.join(APP_DIR, "season-forecast", "[leagueId]", "page.tsx"))).toBe(true);
    const plan = sheet("L1").flatMap((g) => g.rows).find((d) => d.label === "GM Plan")!;
    expect(plan.tabs!.find((t) => t.label === "Season Forecast")!.path).toBe("/season-forecast/L1?name=My%20League");
  });
});

/**
 * The header menu replaced the switcher and now holds every place and page the switcher and the More sheet list. Nothing in either may be
 * missing from it: every switcher place, every switched-on destination of the More sheet (a league open, and none), the Fantasy Sim pages.
 */
describe("the header menu still reaches everything the switcher and the More sheet list", () => {
  const ALL_ON: SimSwitches = { daily: true, gauntlet: true, chat: true };
  const menuKeys = () => new Set([...leagueCells(), ...acrossCells("web"), ...startCells(), ...simLeagueCells(ALL_ON), ...playItems(ALL_ON)].map((c) => c.key));
  const leagues = [{ league_id: "L1", league_name: "One" }, { league_id: "L2", league_name: "Two" }];
  const sources = { ...EMPTY_SWITCHER_SOURCES, leagues: { status: "on" as const, data: [{ id: "S1", name: "Sim One", kind: "friends", status: "playing", is_member: true, teams: 4, week_label: "Week 1" }] } as never, games: { status: "on" as const, data: [{ id: "G1", status: "drafting", settings: { teams: 12 } }] } as never };

  it("every league page of the More sheet is a cell of the league grid", () => {
    const nav = useNavDestinations("L1", "My League"); // eslint-disable-line react-hooks/rules-of-hooks -- a plain function of its args
    const keys = new Set(leagueCells().map((c) => c.key));
    for (const d of [...nav.coreLeagueDestinations, ...nav.gmToolsDestinations]) expect(keys.has(d.key as string), d.label).toBe(true);
    expect(leagueCells().map((c) => c.label)).toEqual(["Today", "Team", "Matchup", "Waivers", "Trades", "Players", "Rankings", "Draft", "GM Plan", "Games", "Commissioner"]);
  });

  it("every general, getting-started and account row of the More sheet has a place in the menu", () => {
    const nav = useNavDestinations(null, ""); // eslint-disable-line react-hooks/rules-of-hooks
    const across = acrossCells("web");
    const byLabel: Record<string, boolean> = {
      "Your leagues": true, // the "Your leagues" list and its "All your leagues" row
      Moves: across.some((c) => c.key === "moves"),
      "NFL games": across.some((c) => c.key === "nfl-games"),
      "Fantasy Sim": true, // the switch's second side
      News: across.some((c) => c.key === "news"),
      Social: across.some((c) => c.key === "community"),
    };
    for (const d of nav.generalDestinations) expect(byLabel[d.label], d.label).toBe(true);
    expect(across.some((c) => c.key === "standing")).toBe(true); // the Standing tab of Your leagues
    for (const d of nav.startDestinations) expect(startCells().some((c) => c.name === d.label), d.label).toBe(true);
    expect(startCells().map((c) => c.key)).toContain("sample");
    // Account and Pro are the foot; the plan decides the right-hand word.
    expect(nav.accountDestinations.map((d) => d.label)).toEqual(["Pro", "Account"]);
    expect([footProLabel(false), footProLabel(true), footProLabel(null)]).toEqual([MENU_COPY.seePro, MENU_COPY.pro, null]);
  });

  it("every place the switcher listed is in the menu: All your leagues, each league, the Sim home, Sim leagues and solo games", () => {
    const input = { place: { kind: "all" as const }, leagues, sources, query: "", sport: null };
    const desk = buildDeskMenu(input);
    expect(desk.all.place.kind).toBe("all");
    expect(desk.leagues.map((r) => r.title)).toEqual(["One", "Two"]);
    const sim = buildSimMenu(input);
    expect(sim.home?.place.kind).toBe("simHome");
    expect(sim.rows.map((r) => r.place.kind).sort()).toEqual(["simLeague", "solo"]);
  });

  it("Fantasy Sim pages: every item of the Sim side menu group has a menu item (Leagues is Create or join)", () => {
    const home = placeMenuGroup({ kind: "simHome", page: "home" }, { sim: ALL_ON })!.items.map((i) => i.key);
    const play = new Set(playItems(ALL_ON).map((i) => i.key as string));
    for (const key of home) expect(key === "leagues" || play.has(key), key).toBe(true);
    const inLeague = placeMenuGroup({ kind: "simLeague", id: "S1", section: "home" }, { sim: ALL_ON })!.items.map((i) => i.key);
    const cells = new Set(simLeagueCells(ALL_ON).map((c) => c.key));
    for (const key of inLeague) expect(key === "sim" || cells.has(key), key).toBe(true);
    expect(menuKeys().has("chat")).toBe(true);
  });

  it("Daily Season, The Gauntlet and Chat are drawn only when switched on", () => {
    const off: SimSwitches = { daily: false, gauntlet: false, chat: false };
    expect(playItems(off).map((i) => i.key)).toEqual(["home"]);
    expect(simLeagueCells(off).map((c) => c.key)).not.toContain("chat");
    expect(playItems({ daily: true, gauntlet: false, chat: false }).map((i) => i.key)).toEqual(["home", "daily"]);
  });
});

