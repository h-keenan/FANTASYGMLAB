import { FALLBACK_PREMIUM_COMPARISON } from "@/lib/premiumComparison";

export { LANDING_TRADE } from "@/lib/landingTrade";

/**
 * Copy and facts for the logged-out landing page. Pure data. The example team is made up and says so on the page.
 *
 * Platform status is read from the connectors (modules/sleeper_leagues.py, espn_leagues.py, yahoo_leagues.py,
 * fleaflicker_leagues.py, mfl_leagues.py): Sleeper is the only platform with every page.
 */
export const LANDING_PLATFORMS = ["Sleeper", "ESPN", "Yahoo", "MFL", "Fleaflicker"] as const;

export const LANDING_PLATFORM_NOTE = "Sleeper gets every page. The others get your roster, matchup and trade grader for now.";

/**
 * One made-up team, shown as an example of the advice. The players are invented and the page says so. `teams` only picks the
 * helmet colours (components/ui/TeamHelmet: our own plain helmets, never a league logo).
 */
export const LANDING_EXAMPLE = {
  team: "Granite Lake Otters",
  start: { player: "M. Carter", team: "DET", instead: "WR, over D. Hale at flex", gain: "+4.2 pts", why: "Hale faces the best pass defense this week. Carter gets the 28th." },
  winChance: 61,
  score: { you: "112.4", them: "104.9" },
  trade: { give: "T. Brooks", get: "J. Reyes + 2nd", target: "J. Reyes" },
  pickup: { player: "A. Dunn", team: "SEA", why: "Your starter is out 3 weeks" },
  playoffChance: 74,
} as const;

/** The free limit and the Pro side of one shared comparison row (lib/premiumComparison.ts: the same numbers the paywall shows). */
function sharedRow(key: string): { free: string; pro: string } {
  const row = FALLBACK_PREMIUM_COMPARISON.find((r) => r.key === key);
  if (!row) throw new Error(`premium comparison row missing: ${key}`);
  return { free: row.free, pro: row.pro };
}

/**
 * Free against Pro on the landing. The limits come from the shared comparison rows (never retyped here), so the landing cannot
 * drift from /premium; only the wording around them is the landing's own.
 */
export const LANDING_COMPARE: readonly { feature: string; free: string; pro: string }[] = [
  { feature: "Today briefing", free: `${sharedRow("next_moves").free} moves`, pro: sharedRow("next_moves").pro },
  { feature: "Trade ideas", free: sharedRow("trade_hub").free, pro: sharedRow("trade_hub").pro },
  { feature: "Waiver board", free: "Priority adds", pro: "Full board, stashes, FAAB" },
  { feature: "Watchlist", free: sharedRow("gm_targets").free, pro: sharedRow("gm_targets").pro },
  { feature: "Saved leagues", free: sharedRow("leagues").free, pro: "More leagues" },
];

/** The front page's connect card (the hero): where to type, what it costs, where else to start. Help text is CONNECT_USERNAME_HELP (lib/connectFlow.ts). */
export const LANDING_CONNECT_TITLE = "See it with your own league";
export const LANDING_CONNECT_BUTTON = "Show me my team";
/** Free, and no account or password: on the web a guest session starts by itself when the name is sent (components/SleeperImportForm.tsx). */
export const LANDING_CONNECT_FREE_LINE = "Free. No account or password needed.";
export const LANDING_OTHER_PLATFORMS = ["ESPN", "Yahoo", "MFL", "Fleaflicker"] as const;
