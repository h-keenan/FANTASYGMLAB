import type { LandingVisualKey } from "@/lib/onboardingFlow";
import { FALLBACK_PREMIUM_COMPARISON } from "@/lib/premiumComparison";

/**
 * Copy and facts for the logged-out landing page. Pure data, no invented numbers or people.
 *
 * Platform status is read from the connectors (modules/sleeper_leagues.py, espn_leagues.py, yahoo_leagues.py,
 * fleaflicker_leagues.py, mfl_leagues.py) and the server's own "Not available for ESPN leagues" notice: Sleeper is
 * the only platform with every page. The others import the roster, matchup and trade grader.
 */
export interface LandingPlatform {
  name: string;
  full: boolean;
  note: string;
}

export const LANDING_PLATFORMS: readonly LandingPlatform[] = [
  { name: "Sleeper", full: true, note: "Today, waivers, trade ideas and alerts. Username only." },
  { name: "ESPN", full: false, note: "Roster, matchup and trade grader. Private leagues need your ESPN login cookies." },
  { name: "Yahoo", full: false, note: "Roster, matchup and trade grader. Sign in with Yahoo. Beta." },
  { name: "Fleaflicker", full: false, note: "Roster, matchup and trade grader. Public leagues, no login." },
  { name: "MyFantasyLeague", full: false, note: "Roster, matchup and trade grader. Public leagues, no login." },
];

export const LANDING_PLATFORM_LEGEND = {
  full: "Full support",
  partial: "Core pages today. Waivers and trade ideas are not available for this platform yet.",
} as const;

/** One carousel slide. `crop` is the pixel row (of the 1600px tall illustration) where the content ends, so the empty tail is trimmed. */
export interface LandingSlide {
  key: LandingVisualKey;
  title: string;
  body: string;
  crop: number;
}

/** The four strongest screens, in swipe order. Each screen key appears once on the whole page. */
export const LANDING_SCREEN_SLIDES: readonly LandingSlide[] = [
  { key: "today", title: "See your week before it starts", body: "One top priority and the next moves for your roster, in plain words.", crop: 1450 },
  { key: "matchup", title: "Set your lineup with the matchup in view", body: "Compare both lineups, see your win chance and swap in the player with the better week.", crop: 1440 },
  {
    key: "waivers",
    title: "Find the free agent worth a pickup",
    body: "The waiver board ranks available players by fit for your team. The full board works for Sleeper leagues today.",
    crop: 1360,
  },
  { key: "trade", title: "See if a trade is fair before you send it", body: "Every trade shows what you give, what you get and who comes out ahead.", crop: 1400 },
];

export const LANDING_STEPS: readonly { title: string; body: string }[] = [
  { title: "Pick a team you like", body: "We use them to show how fantasy works." },
  { title: "Play a practice season", body: "Draft a team and play a season for free. We suggest picks and explain them." },
  { title: "Join a real league", body: "Start a league with friends on Sleeper, ESPN, Yahoo, Fleaflicker or MyFantasyLeague. Then connect it here." },
];

export const LANDING_SIM_SLIDES: readonly LandingSlide[] = [
  { key: "simdraft", title: "Draft with help", body: "A clock, the best player left, and why.", crop: 1200 },
  { key: "simhome", title: "Your week at a glance", body: "Win chance, injuries and what needs attention.", crop: 1020 },
  { key: "simtrades", title: "Trade offers", body: "Accept, decline or make your own.", crop: 960 },
  { key: "simscores", title: "Weekly results", body: "Every game in your league, final scores.", crop: 1040 },
  { key: "simcomplete", title: "Season in review", body: "A final grade and a card to share.", crop: 860 },
];

export const LANDING_TERMS: readonly { title: string; body: string }[] = [
  { title: "Your league stays yours", body: "Sleeper needs only your username. Yahoo uses Yahoo sign-in. We never see your password or change your lineup." },
  { title: "Free never needs a card", body: "The free plan has real recommendations. Pro removes the limits." },
  { title: "Cancel anytime", body: "Switch plans or stop whenever you like. The methodology page shows how every number is made." },
];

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
