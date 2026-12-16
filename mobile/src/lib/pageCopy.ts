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
