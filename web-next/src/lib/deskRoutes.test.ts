import { existsSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { pickLeague } from "./dashboardRedirect";
import { DESK_PATH, HOME_PATH, LEARN_PATH, MANAGE_LEAGUES_PATH, PORTFOLIO_REDIRECT_TARGET, leagueSegmentHref, retiredRouteTarget } from "./retiredRoutes";
import { sectionHref } from "./shellNav";

const APP = path.join(__dirname, "..", "app");
const has = (...p: string[]) => existsSync(path.join(APP, ...p, "page.tsx"));

describe("The Desk routes", () => {
  it("the new pages exist: Desk, Edit, Learn and the league-less Team / Trades / Players", () => {
    expect([DESK_PATH, HOME_PATH, LEARN_PATH]).toEqual(["/desk", "/desk", "/learn"]);
    for (const seg of [["desk"], ["desk", "edit"], ["learn"], ["my-team"], ["trade-hub"], ["players"]]) expect(has(...seg), seg.join("/")).toBe(true);
  });
  it("every old URL still has a page: league pages, Manage leagues, and the retired routes that redirect", () => {
    for (const seg of [["leagues"], ["portfolio"], ["dashboard"], ["dashboard", "[leagueId]"], ["my-team", "[leagueId]"], ["trade-hub", "[leagueId]"], ["players", "[leagueId]"], ["alerts", "[leagueId]"], ["live-draft", "[leagueId]"], ["league-recaps", "[leagueId]"], ["college-scouting"], ["news"], ["account"]]) {
      expect(has(...seg), seg.join("/")).toBe(true);
    }
  });
  it("retired targets are unchanged (bookmarks, push deep links and notification targets keep landing in the same place)", () => {
    expect(PORTFOLIO_REDIRECT_TARGET).toBe("/leagues#standing");
    expect(MANAGE_LEAGUES_PATH).toBe("/leagues");
    const q = new URLSearchParams({ name: "My League" });
    expect(retiredRouteTarget("alerts", "L1", q)).toBe("/dashboard/L1?name=My%20League#alerts");
    expect(retiredRouteTarget("live-draft", "L1", q)).toBe("/draft-center/L1?name=My%20League&tab=live");
    expect(leagueSegmentHref("waivers", "L1", "My League")).toBe("/waivers/L1?name=My%20League");
  });
  it("the bare Team / Trades / Players tabs resolve the current league, else the bare section", () => {
    expect(sectionHref("my-team", { id: "L 1", name: "My League" })).toBe("/my-team/L%201?name=My%20League");
    expect(sectionHref("players", null)).toBe("/players");
    const leagues = [{ league_id: "b", league_name: "B", is_default: false }, { league_id: "a", league_name: "A", is_default: true }, { league_id: "c", league_name: "C", is_default: false }];
    expect(pickLeague(leagues, "c")?.league_id).toBe("c");
    expect(pickLeague(leagues, "gone")?.league_id).toBe("a");
    expect(pickLeague(leagues.map((l) => ({ ...l, is_default: false })), null)?.league_id).toBe("a");
    expect(pickLeague([], null)).toBeNull();
  });
});
