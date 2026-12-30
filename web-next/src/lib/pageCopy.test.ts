import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { EMPTY_COPY, EXPORT_DATA_LABEL, PAGE_TITLES, TRADE_ANALYZER_EMPTY_HINT, WAIVER_PRO_GATE_NOTE, watchlistFullCopy } from "./pageCopy";

const root = path.resolve(__dirname, "../../..");
const read = (rel: string) => readFileSync(path.join(root, rel), "utf8");

describe("pageCopy", () => {
  it("is byte-identical on web and mobile", () => {
    expect(read("web-next/src/lib/pageCopy.ts")).toBe(read("mobile/src/lib/pageCopy.ts"));
  });

  it("has no em-dashes", () => {
    expect(JSON.stringify([PAGE_TITLES, EMPTY_COPY, EXPORT_DATA_LABEL, TRADE_ANALYZER_EMPTY_HINT, WAIVER_PRO_GATE_NOTE, watchlistFullCopy(3)])).not.toContain("—");
  });

  it("app Dashboard header uses the shared Today term, not a raw Dashboard string", () => {
    const src = read("mobile/src/screens/DashboardScreen.tsx");
    expect(src).toContain("useScreenHeaderTitle(navigation, TERMS.today");
    expect(src).not.toMatch(/useScreenHeaderTitle\(navigation, 'Dashboard'/);
  });

  it("both sides read titles and empties from the shared module", () => {
    for (const rel of [
      "web-next/src/components/GuessThePlayerLeaderboardContent.tsx",
      "web-next/src/components/PlayerCompareContent.tsx",
      "web-next/src/components/WaiversContent.tsx",
      "web-next/src/components/TradeFinderContent.tsx",
      "web-next/src/components/TradeHubContent.tsx",
      "mobile/src/screens/GuessThePlayerLeaderboardScreen.tsx",
      "mobile/src/screens/PlayerCompareScreen.tsx",
      "mobile/src/screens/WaiversScreen.tsx",
      "mobile/src/screens/TradeFinderScreen.tsx",
      "mobile/src/screens/TradeHubScreen.tsx",
    ]) {
      expect(read(rel), rel).toMatch(/pageCopy/);
    }
  });

  it("watchlist full copy names the cap and what to do", () => {
    expect(watchlistFullCopy(5)).toEqual({ title: "Watchlist is full", body: "You've hit the cap for this league (5). Remove a target before adding another." });
    expect(watchlistFullCopy(null).body).toContain("limit reached");
  });

  it("each platform's screens read the unified sentences from the shared module", () => {
    for (const [rel, name] of [
      ["web-next/src/components/PlayerLeagueActions.tsx", "watchlistFullCopy"],
      ["mobile/src/components/PlayerLeagueActions.tsx", "watchlistFullCopy"],
      ["web-next/src/components/WaiversContent.tsx", "WAIVER_PRO_GATE_NOTE"],
      ["mobile/src/screens/WaiversScreen.tsx", "WAIVER_PRO_GATE_NOTE"],
      ["web-next/src/components/AccountContent.tsx", "EXPORT_DATA_LABEL"],
      ["mobile/src/screens/MoreScreen.tsx", "EXPORT_DATA_LABEL"],
      ["web-next/src/components/TradeAnalyzerContent.tsx", "TRADE_ANALYZER_EMPTY_HINT"],
      ["mobile/src/screens/TradeAnalyzerScreen.tsx", "TRADE_ANALYZER_EMPTY_HINT"],
    ]) {
      expect(read(rel), rel).toContain(name);
    }
  });
});
