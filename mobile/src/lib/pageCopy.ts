/**
 * Page titles and empty-state wording that must read the same on web and the
 * app. Byte-identical to mobile/src/lib/pageCopy.ts (scripts/check_lib_twins.mjs
 * checks it). Add a string here rather than typing it on both sides.
 */
export const PAGE_TITLES = {
  leagueLeaderboard: "League Leaderboard",
  playerCompare: "Player Compare",
} as const;

export const EMPTY_COPY = {
  waiversNone: "No waiver option clearly helps right now.",
  tradeFinderNoRoster: "Nothing to shop yet in this league.",
  tradeIdeasNone: "No trade ideas right now",
} as const;

/** The Watchlist is at its cap for this league: the title and the one sentence that says what to do. */
export function watchlistFullCopy(cap: number | string | null | undefined): { title: string; body: string } {
  return { title: "Watchlist is full", body: `You've hit the cap for this league (${cap ?? "limit reached"}). Remove a target before adding another.` };
}

/** The free-plan note on Waivers: what stays free and what Pro adds. */
export const WAIVER_PRO_GATE_NOTE =
  "Priority Adds stay free. Pro adds stash candidates, watchlist depth and a FAAB shortlist so you don't miss the next claim.";

export const EXPORT_DATA_LABEL = "Export my data";

export const TRADE_ANALYZER_EMPTY_HINT = "Add players or picks on both sides to analyze.";
