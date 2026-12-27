import type { LandingVisualKey } from "@/lib/onboardingFlow";

/**
 * Copy and facts for the logged-out landing page. Pure data, no invented numbers or people.
 *
 * Platform status is read from the connectors (modules/sleeper_leagues.py, espn_leagues.py, yahoo_leagues.py,
 * fleaflicker_leagues.py, mfl_leagues.py) and the server's own "Not available for ESPN leagues yet" notice: Sleeper is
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

/**
 * The three screens, in swipe order. Each is a real capture of the labelled sample league (made-up teams and players; see
 * lib/sampleLeague.ts), not a drawing: public/landing/<key>.webp is regenerated from /sample-league. Each screen key appears once.
 * `crop` is the pixel height of the 780px wide capture.
 */
export const LANDING_SCREEN_SLIDES: readonly LandingSlide[] = [
  { key: "today", title: "See your week before it starts", body: "Your matchup, the one move to make first and your lineup, in plain words.", crop: 1600 },
  { key: "matchup", title: "Your lineup, player by player", body: "Every starter with points so far or a projection, and the games on today.", crop: 1600 },
  { key: "waivers", title: "The moves worth making", body: "A waiver add, a trade idea and the news on your players, each with a plain reason.", crop: 1600 },
];

export const LANDING_STEPS: readonly { title: string; body: string }[] = [
  { title: "Pick a team you like", body: "We use them to show how fantasy works." },
  { title: "Play a practice season", body: "Draft a team and play a season for free. We suggest picks and explain them." },
  { title: "Join a real league", body: "Start a league with friends on Sleeper, ESPN, Yahoo, Fleaflicker or MyFantasyLeague. Then connect it here." },
];

/** What a practice season covers, as plain lines (no screens: Fantasy Sim has no sample league to capture). */
export const LANDING_SIM_POINTS: readonly { title: string; body: string }[] = [
  { title: "Draft with help", body: "A clock, the best player left, and why." },
  { title: "Your week at a glance", body: "Win chance, injuries and what needs attention." },
  { title: "Trade offers", body: "Accept, decline or make your own." },
  { title: "Weekly results", body: "Every game in your league, final scores." },
  { title: "Season in review", body: "A final grade and a card to share." },
];

export const LANDING_TERMS: readonly { title: string; body: string }[] = [
  { title: "Your league stays yours", body: "Sleeper needs only your username. Yahoo uses Yahoo sign-in. We never see your password or change your lineup." },
  { title: "Free never needs a card", body: "The free plan has real recommendations. Pro removes the limits." },
  { title: "Cancel anytime", body: "Switch plans or stop whenever you like. The methodology page shows how every number is made." },
];

export const LANDING_COMPARE: readonly { feature: string; free: string; pro: string }[] = [
  { feature: "Today briefing", free: "Top 4 moves", pro: "Your full briefing" },
  { feature: "Trade ideas", free: "First 2", pro: "Every idea" },
  { feature: "Waiver board", free: "Priority adds", pro: "Full board, stashes, FAAB" },
  { feature: "Watchlist", free: "3 players", pro: "50 players" },
  { feature: "Saved leagues", free: "1 league", pro: "More leagues" },
];
