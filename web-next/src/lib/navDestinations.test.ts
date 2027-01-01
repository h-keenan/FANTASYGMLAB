import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { PAGE_TITLE_BY_SEGMENT, searchNavDestinations, useNavDestinations, type NavDestination } from "./navDestinations";
import { isGmPlanTab } from "@/components/GmPlanSections";
import { parseDraftCenterTab } from "@/components/DraftCenterContent";
import { parseGamesTab, parsePlayersTab, parseWaiverTab } from "@/lib/pageTabs";
import { parseNewsTab } from "@/lib/newsLinks";
import { TERMS } from "./terms";
import { NAV_PAGES } from "./navCatalog";

const APP_DIR = path.join(process.cwd(), "src", "app");
const MOBILE_CATALOG = path.join(process.cwd(), "..", "mobile", "src", "lib", "navCatalog.ts");

function all() {
  // eslint-disable-next-line react-hooks/rules-of-hooks -- a plain function of its args, not stateful
  const nav = useNavDestinations("L 1", "My League");
  return [...nav.coreLeagueDestinations, ...nav.gmToolsDestinations, ...nav.generalDestinations, ...nav.accountDestinations];
}

const TAB_PARSERS: Record<string, (v: string) => unknown> = {
  "gm-plan": (v) => (isGmPlanTab(v) ? v : undefined),
  "draft-center": (v) => (["overview", "picks", "live"].includes(v) ? parseDraftCenterTab(v) : undefined),
  players: (v) => (v === "prospects" ? parsePlayersTab(v) : undefined),
  news: (v) => (v === "league" || v === "nfl" ? parseNewsTab(v) : undefined),
  waivers: (v) => parseWaiverTab(v),
  games: (v) => parseGamesTab(v),
};

describe("GM orb tab destinations", () => {
  const withTabs = all().filter((d) => d.tabs?.length);

  it("covers the multi-tab pages", () => {
    expect(withTabs.map((d) => d.label).sort()).toEqual(
      ["Draft", "GM Plan", "Games", "League Rankings", "News", "Players", "Today", "Trade Hub", "Waivers", "Your leagues"].sort(),
    );
  });

  it("every tab resolves to a real route, and a tab param its page accepts", () => {
    for (const page of withTabs) {
      for (const tab of page.tabs!) {
        const url = new URL(tab.path, "https://x.test");
        const segment = url.pathname.split("/")[1];
        // Account-wide pages (Trade History, News, Your leagues) have no [leagueId] segment.
        const dir = segment === "trade-history" || segment === "news" || segment === "leagues" ? path.join(APP_DIR, segment) : path.join(APP_DIR, segment, "[leagueId]");
        expect(existsSync(path.join(dir, "page.tsx")), `${page.label} > ${tab.label}: ${dir}`).toBe(true);
        const param = url.searchParams.get("tab");
        if (param) {
          const parser = TAB_PARSERS[segment];
          expect(parser, `${segment} has a tab parser`).toBeDefined();
          expect(parser(param), `${page.label} > ${tab.label} ?tab=${param}`).toBeTruthy();
          expect(url.searchParams.get("name")).toBe("My League");
        }
      }
    }
  });

  it("keeps the season simulation under GM Plan: no menu row, one searchable tab on its own route", () => {
    expect(all().some((d) => d.path.startsWith("/season-forecast"))).toBe(false);
    const plan = withTabs.find((d) => d.label === "GM Plan")!;
    const outlook = plan.tabs!.find((t) => t.label === TERMS.seasonForecast)!;
    expect(outlook.path).toBe("/season-forecast/L%201?name=My%20League");
    // A real-league page no longer answers "fantasy sim" (that name belongs to the game); it is still found by its own name.
    expect(searchNavDestinations(all(), "fantasy sim").map((h) => h.label)).not.toContain(`GM Plan > ${TERMS.seasonForecast}`);
    expect(searchNavDestinations(all(), "season forecast").map((h) => h.label)).toContain(`GM Plan > ${TERMS.seasonForecast}`);
  });

  it("opens Playoff Odds on the League Rankings playoff-odds section", () => {
    const rankings = withTabs.find((d) => d.label === "League Rankings")!;
    expect(rankings.tabs!.find((t) => t.label === "Playoff Odds")!.path).toBe("/league-rankings/L%201?name=My%20League#playoff-odds");
    const src = readFileSync(path.join(process.cwd(), "src", "components", "LeagueRankingsContent.tsx"), "utf8");
    expect(src).toContain('id="playoff-odds"');
  });

  it("shares one catalog byte-for-byte with the app", () => {
    const web = readFileSync(path.join(process.cwd(), "src", "lib", "navCatalog.ts"), "utf8");
    expect(readFileSync(MOBILE_CATALOG, "utf8")).toBe(web);
  });
});

describe("one entry point per destination", () => {
  it("has no duplicate paths or labels across the menu", () => {
    const rows = all();
    const labels = rows.map((d) => d.label);
    expect(new Set(labels).size).toBe(labels.length);
    const paths = rows.map((d) => d.path);
    expect(new Set(paths).size).toBe(paths.length);
  });

  it("lists tab-only pages as tabs, not menu rows", () => {
    const labels = all().map((d) => d.label);
    for (const tabOnly of ["Trade History", "College Scouting", "Live Draft", "Alerts", "League Recaps", "Portfolio", "Playoff Odds", "Trade Finder", "Trade Analyzer"]) {
      expect(labels, tabOnly).not.toContain(tabOnly);
    }
    expect(searchNavDestinations(all(), "trade history").map((d) => d.label)).toContain("Trade Hub > History");
    expect(searchNavDestinations(all(), "college scouting").map((d) => d.label)).toContain("Players > Prospects");
    expect(searchNavDestinations(all(), "live draft").map((d) => d.label)).toContain("Draft > Live room");
    expect(searchNavDestinations(all(), "alerts").map((d) => d.label)).toContain("Today > Alerts");
    expect(searchNavDestinations(all(), "recaps").map((d) => d.label)).toContain("News > My League");
  });

  it("hides the College Scouting tab when the college preference is off", () => {
    const nav = useNavDestinations("L 1", "My League", "off");
    const players = nav.coreLeagueDestinations.find((d) => d.label === "Players")!;
    expect(players.tabs ?? []).toEqual([]);
  });

  it("Your leagues (was Home) is the league switcher and Account owns settings", () => {
    const rows = all();
    const home = rows.find((d) => d.label === "Your leagues")!;
    const account = rows.find((d) => d.label === "Account")!;
    expect(home.subtitle).not.toMatch(/account/i);
    expect(account.subtitle).toMatch(/settings/i);
  });

  it("titles every menu page and keeps retired routes titled", () => {
    for (const row of all()) {
      const segment = new URL(row.path, "https://x.test").pathname.split("/")[1];
      if (!segment || segment === "premium") continue;
      expect(PAGE_TITLE_BY_SEGMENT[segment], row.label).toBeTruthy();
    }
    expect(PAGE_TITLE_BY_SEGMENT["gm-targets"]).toBe("GM Plan");
  });
});

describe("searchNavDestinations", () => {
  const dests = all();
  const labels = (q: string, list: NavDestination[] = dests) => searchNavDestinations(list, q).map((d) => d.label);

  it("returns nothing for an empty query", () => {
    expect(labels("  ")).toEqual([]);
  });

  it("finds tabs by label and keyword and shows them as Page > Tab", () => {
    expect(labels("scouting")).toContain("Players > Prospects");
    expect(labels("playoff odds")).toContain("League Rankings > Playoff Odds");
    expect(labels("finder")).toContain("Trade Hub > Finder");
    expect(labels("pickem")).toContain("Games > Pick'em");
    expect(labels("bench regret")).toContain("News > My League");
    expect(labels("watchlist")).toEqual(expect.arrayContaining(["Waivers > Watchlist"]));
    expect(labels("players prospects")).toContain("Players > Prospects");
  });

  it("opens the exact tab and keeps page matching", () => {
    const hit = searchNavDestinations(dests, "scouting").find((d) => d.label === "Players > Prospects")!;
    expect(hit.path).toBe("/players/L%201?name=My%20League&tab=prospects");
    expect(labels("draft")).toEqual(expect.arrayContaining(["Draft", "Draft > Picks", "Draft > Live room"]));
    const mine = searchNavDestinations(dests, "my league").find((d) => d.label === "News > My League")!;
    expect(mine.path).toBe("/news?tab=league&league=L+1&name=My+League");
    expect(searchNavDestinations(dests, "alerts").find((d) => d.label === "Today > Alerts")!.path).toBe("/dashboard/L%201?name=My%20League#alerts");
  });

  it("finds Trade History only as the Trade Hub tab", () => {
    const history = labels("history");
    expect(history).toContain("Trade Hub > History");
    expect(history).not.toContain("Trade History");
  });

  it("inherits Pro from the page unless the tab overrides it", () => {
    const find = (q: string, label: string) => searchNavDestinations(dests, q).find((d) => d.label === label)!;
    expect(find("scouting", "Players > Prospects").pro).toBeFalsy();
    expect(find("picks", "Draft > Picks").pro).toBe(true);
    expect(find("alerts", "Today > Alerts").pro).toBeFalsy();
    expect(find("finder", "Trade Hub > Finder").pro).toBe(true);
    expect(find("analyzer", "Trade Hub > Grade a trade").pro).toBeFalsy();
    expect(find("explore", "Waivers > Explore").pro).toBeFalsy();
  });

  it("has no tab rows without a league", () => {
    const nav = useNavDestinations(null, "");
    const noLeague = [...nav.generalDestinations, ...nav.accountDestinations];
    expect(labels("scouting", noLeague)).not.toContain("Players > Prospects");
  });

  it("Fantasy Sim (the GM game) is a standalone General row, and Season Forecast is separate", () => {
    const nav = useNavDestinations(null, "");
    const general = nav.generalDestinations.map((d) => d.label);
    expect(general).not.toContain("Portfolio");
    const row = nav.generalDestinations.find((d) => d.label === "Fantasy Sim");
    expect(row?.path).toBe("/gm-game");
    expect(row?.pro).toBeFalsy();
    expect(PAGE_TITLE_BY_SEGMENT["gm-game"]).toBe("Fantasy Sim");
    expect(PAGE_TITLE_BY_SEGMENT["season-forecast"]).toBe(TERMS.seasonForecast);
    const league = useNavDestinations("L 1", "My League");
    expect(league.gmToolsDestinations.some((d) => d.label === "Fantasy Sim" || d.label === TERMS.seasonForecast)).toBe(false);
  });

  it("names each outlook feature once, from the shared terms", () => {
    const tabs = (key: string) => NAV_PAGES.find((page) => page.key === key)!.tabs!.map((tab) => tab.label);
    expect(tabs("gm-plan")).toContain(TERMS.seasonForecast);
    expect(tabs("games")).toContain(TERMS.whatIfSimulator);
    expect(tabs("games")).not.toContain(TERMS.seasonForecast);
    expect(TERMS.seasonForecast).not.toBe(TERMS.whatIfSimulator);
  });

  it("lists Moves and NFL games in the menu, with or without a league, as plain rows with no tabs", () => {
    for (const nav of [useNavDestinations(null, ""), useNavDestinations("L 1", "My League")]) {
      const moves = nav.generalDestinations.find((d) => d.label === "Moves");
      const games = nav.generalDestinations.find((d) => d.label === "NFL games");
      expect(moves?.path).toBe("/moves");
      expect(games?.path).toBe("/nfl-games");
      expect(moves?.tabs).toBeUndefined();
      expect(games?.tabs).toBeUndefined();
    }
    expect(PAGE_TITLE_BY_SEGMENT.moves).toBe("Moves");
    expect(PAGE_TITLE_BY_SEGMENT["nfl-games"]).toBe("NFL games");
  });
});
