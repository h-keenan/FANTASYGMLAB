/**
 * The app's smart footer (twin of web's AppShellBar / BottomTabBar), pure logic: which routes show it, which global tabs it
 * offers inside / outside a league, which tab is lit, where a tab goes, and the Trades host's lit pane.
 *
 * Mobile-only module on purpose: web's lib/shellNav.ts is path / href based and the app is route-name based, so the two
 * cannot be byte-mirrored. The shared vocabulary (tab labels, family tabs, badge text, hide-on-scroll machine, metrics)
 * already lives in the twin modules this builds on (bottomNav, pageFamilies, bottomBarMetrics, tabIcons).
 * No react-native imports, so it runs under node:test.
 */
import type { BottomTab } from './bottomNav.ts';
import { espnRouteSupported, isEspnLeagueId, leagueHomeRoute } from './leaguePlatform.ts';
import { pageTabFamily, type PageTabFamilyKey } from './pageFamilies.ts';
import { familyRoute } from './pageFamilyRoutes.ts';
import { barPillBottomOffset, BAR_PILL_HEIGHT } from './bottomBarMetrics.ts';

/** The footer is a phone control: from this window width up (tablets) the orb keeps floating. Web's shell breaks at 1024. */
export const FOOTER_MAX_WIDTH = 768;

/** Routes with no footer: the first-run flow, the Sim (it owns its own bar and orb), the paid / lapsed modals and legal text. */
const NO_FOOTER_ROUTES = new Set(['Onboarding', 'Login', 'GmGame', 'Paywall', 'TrialLapsed', 'LegalPage', 'SampleLeague']);

export function footerRouteAllowed(routeName: string | null | undefined): boolean {
  return Boolean(routeName) && !NO_FOOTER_ROUTES.has(routeName as string);
}

/** Whether the footer is drawn at all right now (the orb stops floating exactly when this is true). */
export function footerEnabled(opts: { routeName: string | null | undefined; windowWidth: number; simOwnsChrome: boolean; hideChrome: boolean }): boolean {
  return !opts.hideChrome && !opts.simOwnsChrome && opts.windowWidth < FOOTER_MAX_WIDTH && footerRouteAllowed(opts.routeName);
}

export type FooterLeague = { leagueId: string; leagueName: string };

/** The league a route is showing (both params present), else null. */
export function footerLeagueOf(params: object | null | undefined): FooterLeague | null {
  const p = (params ?? {}) as { leagueId?: unknown; leagueName?: unknown };
  return typeof p.leagueId === 'string' && p.leagueId && typeof p.leagueName === 'string' && p.leagueName ? { leagueId: p.leagueId, leagueName: p.leagueName } : null;
}

/**
 * THE bottom bar, the same on every screen (founder, 2026-12-27; twin of web's shellTabs): Desk, Team, Trades, Players, More.
 * The Beginner Desk has Desk, My team, Learn, More. Team, Trades and Players act on the current league (the one on screen,
 * else the one opened last); with none they open the connect state. The GM orb is not in the bar: its menu and search are rows
 * on The Desk and in More.
 */
export function footerTabs(beginner = false): BottomTab[] {
  if (beginner) {
    return [
      { key: 'desk', label: 'Desk', glyph: 'home' },
      { key: 'team', label: 'My team', glyph: 'team' },
      { key: 'learn', label: 'Learn', glyph: 'news' },
      { key: 'more', label: 'More', glyph: 'more' },
    ];
  }
  return [
    { key: 'desk', label: 'Desk', glyph: 'home' },
    { key: 'team', label: 'Team', glyph: 'team' },
    { key: 'trades', label: 'Trades', glyph: 'trades' },
    { key: 'players', label: 'Players', glyph: 'players' },
    { key: 'more', label: 'More', glyph: 'more' },
  ];
}

const ROUTE_TAB: Record<string, string> = {
  Desk: 'desk',
  DeskEdit: 'desk',
  DeskSettings: 'desk',
  Home: 'desk', // Manage leagues belongs to the Desk
  Dashboard: 'desk', // a league's own Today opens from the Desk
  LeagueDetail: 'desk',
  Portfolio: 'desk',
  Alerts: 'desk',
  MyTeam: 'team',
  Matchup: 'team',
  Waivers: 'team',
  GmPlan: 'team',
  GmTargets: 'team',
  TeamStance: 'team',
  FantasySim: 'team',
  DraftCenter: 'team',
  LiveDraft: 'team',
  TeamRoster: 'team',
  Players: 'players',
  PlayerDetail: 'players',
  PlayerCompare: 'players',
  CollegeProspects: 'players',
  Trades: 'trades',
  TradeOffer: 'trades',
  TradeHistory: 'trades',
  Learn: 'learn',
};

/** The lit tab for a route. Anything that is not a tab's own section lights More (the Beginner Desk has no Trades or Players tab either). */
export function footerActiveTab(routeName: string | null | undefined, beginner = false): string | null {
  if (!routeName) return null;
  const tab = ROUTE_TAB[routeName] ?? 'more';
  if (beginner && (tab === 'trades' || tab === 'players')) return 'more';
  return tab;
}

export type FooterTarget = { name: string; params?: Record<string, unknown> };

/** Where a footer tab goes. With no league, Team, Trades and Players open the connect state (Home's add-league sheet). Imported (ESPN) leagues only open screens they support. */
export function footerTabTarget(key: string, league: FooterLeague | null): FooterTarget | null {
  switch (key) {
    case 'desk':
      return { name: 'Desk' };
    case 'learn':
      return { name: 'Learn' };
    case 'more':
      return league ? { name: 'More', params: { leagueId: league.leagueId, leagueName: league.leagueName } } : { name: 'More' };
  }
  if (key !== 'team' && key !== 'trades' && key !== 'players') return null;
  if (!league) return { name: 'Home', params: { openAddLeague: true } };
  const params = { leagueId: league.leagueId, leagueName: league.leagueName };
  const home: FooterTarget = { name: leagueHomeRoute(league.leagueId), params };
  const pick = (name: string): FooterTarget => (isEspnLeagueId(league.leagueId) && !espnRouteSupported(name) ? home : { name, params });
  switch (key) {
    case 'team':
      return pick('MyTeam');
    case 'trades': {
      const t = pick('Trades');
      return isEspnLeagueId(league.leagueId) && t.name === 'Trades' ? { name: 'Trades', params: { ...params, initialTab: 'make' } } : t;
    }
    default:
      return pick('Players');
  }
}

/** The Trades host's `initialTab` param ('block' | 'search' | 'make') as the family tab key that is lit. */
const TRADES_PANE_TAB: Record<string, string> = { block: 'trade_hub', search: 'trade_finder', make: 'trade_analyzer' };
export function tradesPaneTabKey(initialTab: unknown): string {
  return typeof initialTab === 'string' ? (TRADES_PANE_TAB[initialTab] ?? 'trade_hub') : 'trade_hub';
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
