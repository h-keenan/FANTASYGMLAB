/**
 * The app's smart footer (twin of web's AppShellBar / BottomTabBar), pure logic: which routes show it, which global tabs it
 * offers inside / outside a league, which tab is lit, where a tab goes, and the Trades host's lit pane.
 *
 * Mobile-only module on purpose: web's lib/shellNav.ts is path / href based and the app is route-name based, so the two
 * cannot be byte-mirrored. The shared vocabulary (tab labels, family tabs, badge text, hide-on-scroll machine, metrics)
 * already lives in the twin modules this builds on (bottomNav, pageFamilies, bottomBarMetrics, tabIcons).
 * No react-native imports, so it runs under node:test.
 */
import type { BottomTab, PillContext } from './bottomNav.ts';
import { espnRouteSupported, isEspnLeagueId, leagueHomeRoute } from './leaguePlatform.ts';
import { pageTabFamily, type PageTabFamilyKey } from './pageFamilies.ts';
import { familyRoute, familyTabOptions } from './pageFamilyRoutes.ts';
import { barPillBottomOffset, BAR_PILL_HEIGHT } from './bottomBarMetrics.ts';
import { TERMS } from './terms.ts';

/**
 * The footer is the same on every screen width (App Review tests on an iPad): one pill, centred, never wider than this.
 * A phone is narrower, so there it still spans the screen minus the side margins exactly as before.
 */
export const FOOTER_PILL_MAX_WIDTH = 560;

/**
 * Routes with no footer: the first-run flow, the paid / lapsed modals and legal text. The Fantasy Sim home (GmGame) has the Sim bar (Home, Leagues,
 * Friends, More); an open solo game owns its own bar and orb, which `simOwnsChrome` turns the footer off for.
 */
const NO_FOOTER_ROUTES = new Set(['Onboarding', 'Login', 'Paywall', 'TrialLapsed', 'LegalPage', 'SampleLeague']);

export function footerRouteAllowed(routeName: string | null | undefined): boolean {
  return Boolean(routeName) && !NO_FOOTER_ROUTES.has(routeName as string);
}

/**
 * Whether the footer is drawn at all right now (the orb stops floating exactly when this is true). With no league it still is, showing the
 * website's four tabs for that case (footerTabs); the first-run flow, signed-out screens and the Sim keep none. Until the last
 * league has been read (`leagueKnown` false) there is no bar, so the wrong set of tabs never flashes.
 */
export function footerEnabled(opts: { routeName: string | null | undefined; simOwnsChrome: boolean; hideChrome: boolean; leagueKnown?: boolean }): boolean {
  return !opts.hideChrome && !opts.simOwnsChrome && footerRouteAllowed(opts.routeName) && opts.leagueKnown !== false;
}

export type FooterLeague = { leagueId: string; leagueName: string };

/** The league a route is showing (both params present), else null. */
export function footerLeagueOf(params: object | null | undefined): FooterLeague | null {
  const p = (params ?? {}) as { leagueId?: unknown; leagueName?: unknown };
  return typeof p.leagueId === 'string' && p.leagueId && typeof p.leagueName === 'string' && p.leagueName ? { leagueId: p.leagueId, leagueName: p.leagueName } : null;
}

/**
 * ONE bar, the same five items on every page, exactly web's league shell (web-next lib/shellNav.ts shellTabs): Today, Team, Trades,
 * League, More. Players and Waivers are not bar items on the website either: they are tabs of the Team page's own strip (Roster /
 * Players / Waivers / Matchup), so they stay reachable there. More opens the app's one menu (the where-to-go sheet).
 * Pages without a league of their own use the last league opened. With no league at all (a new account, or the last one removed) the
 * bar is web's "All your leagues" set (lib/headerPlace.ts placeBarTabs): Leagues, Moves, News, More. The Fantasy Sim places have their own bars.
 */
export function footerTabs(inLeague: boolean = true): BottomTab[] {
  if (!inLeague) {
    return [
      { key: 'home', label: 'Leagues', glyph: 'leagues' },
      { key: 'moves', label: 'Moves', glyph: 'moves' },
      { key: 'news', label: 'News', glyph: 'news' },
      { key: 'more', label: 'More', glyph: 'more' },
    ];
  }
  return [
    { key: 'today', label: 'Today', glyph: 'home' },
    { key: 'team', label: 'Team', glyph: 'team' },
    { key: 'trades', label: 'Trades', glyph: 'trades' },
    { key: 'league', label: 'League', glyph: 'league' },
    { key: 'more', label: 'More', glyph: 'more' },
  ];
}

/** Route to lit tab, the same sections as web's LEAGUE_SEGMENT_TAB. */
const ROUTE_TAB: Record<string, string> = {
  Dashboard: 'today',
  LeagueDetail: 'today',
  MyTeam: 'team',
  TeamRoster: 'team',
  Matchup: 'team',
  Players: 'team',
  PlayerDetail: 'team',
  PlayerCompare: 'team',
  Waivers: 'team',
  GmPlan: 'team',
  GmTargets: 'team',
  TeamStance: 'team',
  DraftCenter: 'team',
  FantasySim: 'team',
  PickDetail: 'team',
  CollegeProspects: 'team',
  Trades: 'trades',
  TradeOffer: 'trades',
  TradeHistory: 'trades',
  Teams: 'league',
  Games: 'league',
  Commissioner: 'league',
};

/**
 * Pages of the More section (what the bar's More opens, and the flows around it). They light More, as on the website, even when they
 * were reached from a tab. Every other page the table does not list was opened from a tab's page (a game from Today's scores, Moves
 * from "See all"), so it keeps the tab it was opened from lit (`openedFrom`, read from the navigation state by the bar), and a page
 * added later is right without a table entry.
 */
const MORE_SECTION = new Set(['More', 'News', 'Home', 'Community', 'Friends', 'Features', 'HowWeEvaluate', 'FirstLeagueGuide', 'Design', 'Basketball', 'BasketballRecap', 'Lesson', 'FounderAnalytics', 'Portfolio', 'Desk']);

/**
 * The lit tab for a route. A section's own pages are in the table; a More-section page lights More; any other page lights the tab it
 * was opened from (`openedFrom`, the focused tab of the open Tabs host), and More when it was not opened from one. No route, nothing lit.
 */
export function footerActiveTab(routeName: string | null | undefined, inLeague: boolean = true, openedFrom: string | null = null): string | null {
  if (!routeName) return null;
  if (!inLeague) return OUTSIDE_ROUTE_TAB[routeName] ?? 'more';
  const own = ROUTE_TAB[routeName];
  if (own) return own;
  if (MORE_SECTION.has(routeName)) return 'more';
  return openedFrom ?? 'more';
}

/** Route to lit tab outside a league, web's OUTSIDE_SEGMENT_TAB: Home is Your leagues, News has its own. */
const OUTSIDE_ROUTE_TAB: Record<string, string> = { Home: 'home', Moves: 'moves', News: 'news' };

/** Where an outside-a-league tab goes (the app's matching routes); More opens the menu instead. */
export function footerOutsideTarget(key: string): FooterTarget | null {
  switch (key) {
    case 'home':
      return { name: 'Home' };
    case 'moves':
      return { name: 'Moves' };
    case 'news':
      return { name: 'News' };
    default:
      return null;
  }
}

export type FooterTarget = { name: string; params?: Record<string, unknown> };

/** Where a footer tab goes. 'players', 'waivers' and 'matchup' are kept-alive tabs that are not bar items (they are lit under Team and reached from the Team strip). Imported (ESPN) leagues only open screens they support, as the family strip does. */
export function footerTabTarget(key: string, league: FooterLeague | null): FooterTarget | null {
  if (!league) return null;
  const params = { leagueId: league.leagueId, leagueName: league.leagueName };
  const home: FooterTarget = { name: leagueHomeRoute(league.leagueId), params };
  const pick = (name: string): FooterTarget => (isEspnLeagueId(league.leagueId) && !espnRouteSupported(name) ? home : { name, params });
  switch (key) {
    case 'today':
      return home;
    case 'team':
      return pick('MyTeam');
    case 'players':
      return pick('Players');
    case 'waivers':
      return pick('Waivers');
    case 'matchup':
      return pick('Matchup');
    case 'league':
      return pick('Teams');
    case 'trades': {
      const t = pick('Trades');
      return isEspnLeagueId(league.leagueId) && t.name === 'Trades' ? { name: 'Trades', params: { ...params, initialTab: 'make' } } : t;
    }
    default:
      return null;
  }
}

/** The Trades host's `initialTab` param ('block' | 'search' | 'make') as the family tab key that is lit. */
const TRADES_PANE_TAB: Record<string, string> = { block: 'trade_hub', search: 'trade_finder', make: 'trade_analyzer' };
export function tradesPaneTabKey(initialTab: unknown): string {
  return typeof initialTab === 'string' ? (TRADES_PANE_TAB[initialTab] ?? 'trade_hub') : 'trade_hub';
}

/** The page family and lit tab a route shows, web's lib/pageFamilyPill.ts routeFamilyPillContext by route name. */
const ROUTE_FAMILY: Record<string, { family: PageTabFamilyKey; tab: string }> = {
  MyTeam: { family: 'team', tab: 'roster' },
  Players: { family: 'team', tab: 'players' },
  Waivers: { family: 'team', tab: 'waivers' },
  Matchup: { family: 'team', tab: 'matchup' },
  Trades: { family: 'trades', tab: 'trade_hub' },
  TradeHistory: { family: 'trades', tab: 'trade_history' },
  Teams: { family: 'league', tab: 'rankings' },
  Games: { family: 'league', tab: 'games' },
};

/**
 * The smart bar's page segment: on a family page (Team, Trades, League) the bar shows that family's own tabs and the round button
 * brings the five sections back. Null on every other page, and when the family has a single tab for this league (nothing to switch).
 * `tradesPane` is the Trades pane showing now (lib/tradeShortcuts.ts), which can differ from the one the route opened on.
 */
export function footerPageContext(routeName: string | null | undefined, params: object | null | undefined, league: FooterLeague | null, tradesPane: string | null, onSelect: (family: PageTabFamilyKey, key: string) => void): PillContext | null {
  const hit = routeName ? ROUTE_FAMILY[routeName] : undefined;
  if (!hit || !league) return null;
  const tabs = familyTabOptions(hit.family, league.leagueId);
  if (tabs.length < 2) return null;
  const activeKey = routeName === 'Trades' ? tradesPaneTabKey(tradesPane ?? (params as { initialTab?: unknown } | null | undefined)?.initialTab) : hit.tab;
  return {
    id: `family:${hit.family}`,
    label: pageTabFamily(hit.family).label,
    tabs: tabs.map((t) => ({ key: t.key, label: t.label, short: t.short, glyph: t.glyph, pro: t.pro })),
    activeKey,
    onSelect: (key) => onSelect(hit.family, key),
  };
}

/** Family tab opened by a footer family tab key (the same screens PageFamilyTabs opens). */
export function footerFamilyTarget(family: PageTabFamilyKey, tabKey: string, league: FooterLeague): FooterTarget | null {
  const tab = pageTabFamily(family).tabs.find((t) => t.key === tabKey);
  if (!tab) return null;
  const r = familyRoute(tab, league.leagueId, league.leagueName);
  return { name: r.name, params: r.params };
}

/**
 * Bottom padding scrolling content needs on a screen that shows the footer: the pill's real offset from the screen bottom
 * (safe-area aware) + the pill + breathing room. The orb lives INSIDE the pill, so unlike BAR_CONTENT_CLEARANCE (which also
 * reserves the floating orb above the pill, kept for the Sim) nothing extra is reserved above it.
 */
export function footerClearance(safeBottom: number, breathing: number): number {
  return barPillBottomOffset(safeBottom) + BAR_PILL_HEIGHT + breathing;
}

/**
 * The Team family's strip (Roster / Players / Waivers / Matchup) always shows its own tabs: the bar no longer offers Players or
 * Waivers, so this strip is where they live, as on the website. (Kept as a function so callers and the footer state stay one place.)
 */
export function familyTabKeysAfterFooter<T extends { key: string }>(_family: PageTabFamilyKey, options: readonly T[], _footerShown: boolean): T[] {
  return [...options];
}

/**
 * The Team strip's tabs, every one of them a kept-alive TAB (Roster = the Team tab, Players, Waivers, Matchup): picking one switches tabs
 * like the bar does (no page slide, each place and scroll kept).
 */
const TEAM_STRIP_TAB: Record<string, string> = { roster: 'team', players: 'players', waivers: 'waivers', matchup: 'matchup' };
export function teamStripTabKey(stripKey: string): string | null {
  return TEAM_STRIP_TAB[stripKey] ?? null;
}
