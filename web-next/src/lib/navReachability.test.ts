// @vitest-environment node
import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { placeBarTabs } from "./headerPlace";
import { navSheetGroups } from "./navSheet";
import { useNavDestinations, type NavDestination } from "./navDestinations";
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
