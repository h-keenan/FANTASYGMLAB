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

export interface LandingBeat {
  key: "today" | "trade" | "waivers" | "matchup" | "odds";
  title: string;
  body: string;
  tag?: string;
}

export const LANDING_BEATS: readonly LandingBeat[] = [
  { key: "today", title: "See your week before it starts", body: "One top priority and the next moves for your roster, in plain words." },
  { key: "trade", title: "See if a trade is fair before you send it", body: "Every trade shows what you give, what you get and who comes out ahead. Grade your own idea or browse ideas made for your roster." },
  {
    key: "waivers",
    title: "Find the free agent worth a pickup",
    body: "The waiver board ranks available players by fit for your team and suggests how much to bid.",
    tag: "Full waiver board and trade ideas work for Sleeper leagues today",
  },
  { key: "matchup", title: "Set your lineup with the matchup in view", body: "Compare both lineups, see your win chance and swap in the player with the better week." },
  { key: "odds", title: "Know your playoff chances", body: "Simulated seasons show where your team is likely to finish and what moves the odds." },
];

export const LANDING_STEPS: readonly { title: string; body: string }[] = [
  { title: "Pick a team you like", body: "We use them to show how fantasy works." },
  { title: "Play a practice season", body: "Draft a team and play a season for free. We suggest picks and explain them." },
  { title: "Join a real league", body: "Start a league with friends on Sleeper, ESPN, Yahoo, Fleaflicker or MyFantasyLeague. Then connect it here." },
];

export const LANDING_SIM_SLIDES: readonly { key: string; title: string; body: string }[] = [
  { key: "simdraft", title: "Draft with help", body: "A clock, the best player left, and why." },
  { key: "simhome", title: "Your week at a glance", body: "Win chance, injuries and what needs attention." },
  { key: "simtrades", title: "Trade offers", body: "Accept, decline or make your own." },
  { key: "simscores", title: "Weekly results", body: "Every game in your league, final scores." },
  { key: "simcomplete", title: "Season in review", body: "A final grade and a card to share." },
];

export const LANDING_TERMS: readonly { title: string; body: string }[] = [
  { title: "Your league stays yours", body: "Sleeper needs only your username. Yahoo uses Yahoo sign-in. We never see your password or change your lineup." },
  { title: "Free never needs a card", body: "The free plan has real recommendations. Pro removes the limits, with a free trial that asks for a card." },
  { title: "Cancel anytime", body: "Switch plans or stop whenever you like. The methodology page shows how every number is made." },
];

export const LANDING_COMPARE: readonly { feature: string; free: string; pro: string }[] = [
  { feature: "Today briefing", free: "Top 4 moves", pro: "Your full briefing" },
  { feature: "Trade ideas", free: "First 2", pro: "Every idea" },
  { feature: "Waiver board", free: "Priority adds", pro: "Full board, stashes, FAAB" },
  { feature: "Watchlist", free: "3 players", pro: "50 players" },
  { feature: "Saved leagues", free: "1 league", pro: "More leagues" },
];
