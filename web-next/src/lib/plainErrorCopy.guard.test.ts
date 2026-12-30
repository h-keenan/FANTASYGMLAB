import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * Guard: a caught error is never printed raw ("Failed to fetch", "Request failed", a stack-ish message). Screens turn it into
 * plain words with lib/errorMessages.toUserErrorMessage (or lib/simErrorText.simErrorText in the Sim). These are the screens
 * that were moved onto the helper; a new raw `err instanceof Error ? err.message` here fails this test.
 */
const SRC = join(__dirname, "..");
const FILES = [
  "components/MatchupPlanner.tsx",
  "components/GamesContent.tsx",
  "components/WaiversContent.tsx",
  "components/LeagueRankingsContent.tsx",
  "components/FantasySimContent.tsx",
  "components/LiveDraftRoom.tsx",
  "components/LiveDraftTradeEvaluator.tsx",
  "components/LeagueRoundupTab.tsx",
  "components/LeagueStorylinesTab.tsx",
  "components/NewsLeagueTab.tsx",
  "components/ProspectsTab.tsx",
  "components/LeagueHistoryTab.tsx",
  "components/CommissionerContent.tsx",
  "components/VetoCalculator.tsx",
  "components/GuessThePlayerLeaderboardContent.tsx",
  "components/SimGameReserves.tsx",
  "components/SimLobbyContent.tsx",
  "components/friends/FriendParts.tsx",
  "app/dashboard/[leagueId]/page.tsx",
  "app/waivers/[leagueId]/page.tsx",
  "app/matchup/[leagueId]/page.tsx",
  "app/my-team/[leagueId]/page.tsx",
  "app/league-rankings/[leagueId]/page.tsx",
  "app/draft-center/[leagueId]/page.tsx",
  "app/college-scouting/page.tsx",
  "app/founder-analytics/page.tsx",
  "lib/useLiveMatchup.ts",
];

const RAW = /instanceof Error[^:;]*\?[^:;]*\.message|\b(err|e|error|caught)\.message\s*[:)?]/;

describe("plain-words error copy", () => {
  it.each(FILES)("%s never prints a raw error message", (file) => {
    const source = readFileSync(join(SRC, file), "utf8");
    expect(RAW.test(source)).toBe(false);
  });
});
