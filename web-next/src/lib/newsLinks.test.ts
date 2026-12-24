import { describe, expect, it } from "vitest";
import { newsHref, resolveNewsTab, leagueRecapsHref } from "./newsLinks";
import { useNavDestinations } from "./navDestinations";
import { newsPageHref } from "./playerAvailabilityPresentation";

describe("News keeps the league (coridian_, 2026-12-24)", () => {
  const leagueId = "L 1";
  const leagueName = "My League";
  const carries = (href: string) => {
    const q = new URL(href, "https://x.test").searchParams;
    return q.get("league") === leagueId && q.get("name") === leagueName;
  };

  it("defaults to My League inside a league and NFL outside one", () => {
    expect(resolveNewsTab(null, "L1")).toBe("league");
    expect(resolveNewsTab(null, null)).toBe("nfl");
    expect(resolveNewsTab("nfl", "L1")).toBe("nfl");
    expect(newsHref({ leagueId, leagueName })).toContain("tab=league");
    expect(newsHref()).toBe("/news");
  });

  it("carries the league on both tabs, recaps and player links", () => {
    expect(carries(newsHref({ leagueId, leagueName, tab: "nfl" }))).toBe(true);
    expect(newsHref({ leagueId, leagueName, tab: "nfl" })).toContain("tab=nfl");
    expect(carries(leagueRecapsHref(leagueId, leagueName, { recaps: "roundup", week: 3 }))).toBe(true);
    const player = newsPageHref("12", "A B", { leagueId, leagueName });
    expect(carries(player)).toBe(true);
    expect(player).toContain("playerName=A+B");
    expect(newsPageHref("12", "A B")).toBe("/news?player=12&name=A+B");
  });

  it("every nav entry into News built with a league carries it, and the page row opens My League", () => {
    const { generalDestinations } = useNavDestinations(leagueId, leagueName);
    const news = generalDestinations.find((d) => d.key === "news")!;
    expect(carries(news.path)).toBe(true);
    expect(news.path).toContain("tab=league");
    expect(news.tabs!.length).toBeGreaterThan(0);
    for (const tab of news.tabs!) expect(carries(tab.path)).toBe(true);
    expect(news.tabs!.find((t) => t.label === "NFL")!.path).toContain("tab=nfl");
    const bare = useNavDestinations(null, "").generalDestinations.find((d) => d.key === "news")!;
    expect(bare.path).toBe("/news");
  });
});
