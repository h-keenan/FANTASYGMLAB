/**
 * The app's route table, pure data (no React Native imports) so the node test runner can check it.
 *
 * Layout of the navigation tree:
 *
 *   Root stack (native stack)
 *     Tabs                   <- the kept-alive tabs (bottom-tabs navigator); the bar shows Today, Team, Trades, League (+ More, a menu),
 *                               Players, Waivers and Matchup are tabs too, lit under Team, reached from the Team strip
 *       TodayTab   (stack)   Dashboard      + league pages
 *       TeamTab    (stack)   MyTeam         + league pages
 *       PlayersTab (stack)   Players        + league pages
 *       WaiversTab (stack)   Waivers        + league pages
 *       MatchupTab (stack)   Matchup        + league pages
 *       TradesTab  (stack)   Trades         + league pages
 *       LeagueTab  (stack)   Teams          + league pages
 *     every other page (Home, menu pages, modals, redirects ...), plus the league pages again
 *
 * "League pages" are the detail pages reached from a tab (a player, a matchup, a trade offer ...). They are registered
 * in every tab's stack so a detail page belongs to the tab it was opened from (own history, Back returns to that tab's
 * root) AND in the root stack so a deep link or a push tap can open them from anywhere.
 */

/** The footer's tab key, the tab navigator route and the page that is the tab's root. */
export const TAB_ROOTS = [
  { key: 'today', tab: 'TodayTab', route: 'Dashboard' },
  { key: 'team', tab: 'TeamTab', route: 'MyTeam' },
  { key: 'players', tab: 'PlayersTab', route: 'Players' },
  { key: 'waivers', tab: 'WaiversTab', route: 'Waivers' },
  { key: 'matchup', tab: 'MatchupTab', route: 'Matchup' },
  { key: 'trades', tab: 'TradesTab', route: 'Trades' },
  { key: 'league', tab: 'LeagueTab', route: 'Teams' },
] as const;

export type TabRootRoute = (typeof TAB_ROOTS)[number]['route'];

export const TABS_ROUTE = 'Tabs';

const BY_ROUTE = new Map<string, (typeof TAB_ROOTS)[number]>(TAB_ROOTS.map((t) => [t.route, t]));
const BY_KEY = new Map<string, (typeof TAB_ROOTS)[number]>(TAB_ROOTS.map((t) => [t.key, t]));
const BY_TAB = new Map<string, (typeof TAB_ROOTS)[number]>(TAB_ROOTS.map((t) => [t.tab, t]));

/** The tab whose root page has this route name (Dashboard -> TodayTab), else null. */
export function tabForRoute(routeName: string | null | undefined): (typeof TAB_ROOTS)[number] | null {
  return (routeName && BY_ROUTE.get(routeName)) || null;
}
export function tabForKey(key: string | null | undefined): (typeof TAB_ROOTS)[number] | null {
  return (key && BY_KEY.get(key)) || null;
}
export function tabForTabName(tab: string | null | undefined): (typeof TAB_ROOTS)[number] | null {
  return (tab && BY_TAB.get(tab)) || null;
}

/** Detail pages that live inside each tab's own stack (and also in the root stack for links and pushes). */
export const TAB_STACK_PAGES = [
  'TeamRoster',
  'PlayerDetail',
  'PlayerCompare',
  'GmPlan',
  'TradeHistory',
  'TradeOffer',
  'Games',
  'Commissioner',
  'DraftCenter',
  'FantasySim',
  'PickDetail',
  'CollegeProspects',
  'GuessThePlayerLeaderboard',
] as const;

/** Every other page. They open above the tabs in the root stack (the footer stays; Back returns to the tab you left). */
export const ROOT_ONLY_PAGES = [
  'Onboarding',
  'Home',
  'Desk',
  'Moves',
  'Play',
  'YourPlayers',
  'GameDetail',
  'LeagueDetail',
  'Paywall',
  'TrialLapsed',
  'News',
  'More',
  'Design',
  'SampleLeague',
  'LegalPage',
  'HowWeEvaluate',
  'FirstLeagueGuide',
  'Basketball',
  'BasketballRecap',
  'GmTargets',
  'TeamStance',
  'Community',
  'Features',
  'Recap',
  'PlayoffOdds',
  'Alerts',
  'Portfolio',
  'GmGame',
  'SimLeagues',
  'SimLeagueDetail',
  'SimLeaderboard',
  'SimDailyBoard',
  'SimGauntlet',
  'SimGauntletNight',
  'SimProfile',
  'SimLeagueLineup',
  'SimLeagueCommissioner',
  'SimLeagueTrades',
  'SimLeagueChat',
  'SimLeagueDraft',
  'SimLeaguePlayers',
  'SimLeagueFeed',
  'SimLeagueSeason',
  'SimLobby',
  'SimLobbyCreate',
  'SimLobbyDetail',
  'FriendLeagueCreate',
  'FriendLeagueInvite',
  'FriendLeagueHome',
  'FriendInvite',
  'Friends',
  'FriendAdd',
  'Lesson',
  'FounderAnalytics',
  'LiveDraft',
] as const;

export type RootRouteName = (typeof TAB_ROOTS)[number]['route'] | (typeof TAB_STACK_PAGES)[number] | (typeof ROOT_ONLY_PAGES)[number];

/** Every route name of the app (the Tabs host excluded), the list the route-reachability test walks. */
export const ALL_ROUTES: readonly string[] = [...TAB_ROOTS.map((t) => t.route), ...TAB_STACK_PAGES, ...ROOT_ONLY_PAGES];

/** Names registered in the root stack: everything except the tab roots (those open through the Tabs host). */
export const ROOT_STACK_ROUTES: readonly string[] = [TABS_ROUTE, ...TAB_STACK_PAGES, ...ROOT_ONLY_PAGES];

/** Names registered in one tab's stack: its own root plus the league pages. */
export function tabStackRoutes(tabRoute: string): string[] {
  return [tabRoute, ...TAB_STACK_PAGES];
}
