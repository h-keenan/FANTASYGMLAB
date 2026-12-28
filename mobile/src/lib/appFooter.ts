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

/** Whether the footer is drawn at all right now (the orb stops floating exactly when this is true). A footer needs a league to go to. */
export function footerEnabled(opts: { routeName: string | null | undefined; windowWidth: number; simOwnsChrome: boolean; hideChrome: boolean; hasLeague?: boolean }): boolean {
  return !opts.hideChrome && !opts.simOwnsChrome && opts.windowWidth < FOOTER_MAX_WIDTH && footerRouteAllowed(opts.routeName) && opts.hasLeague !== false;
}

export type FooterLeague = { leagueId: string; leagueName: string };

/** The league a route is showing (both params present), else null. */
export function footerLeagueOf(params: object | null | undefined): FooterLeague | null {
  const p = (params ?? {}) as { leagueId?: unknown; leagueName?: unknown };
  return typeof p.leagueId === 'string' && p.leagueId && typeof p.leagueName === 'string' && p.leagueName ? { leagueId: p.leagueId, leagueName: p.leagueName } : null;
}

/**
 * ONE bar, the same five items on every page: Today, Team, Players, Waivers, Trades. Everything else (switch league, all leagues,
 * Moves, Play, news, account...) is in the header's one menu button. Pages without a league of their own use the last league opened.
 */
export function footerTabs(): BottomTab[] {
  return [
    { key: 'today', label: 'Today', glyph: 'home' },
    { key: 'team', label: 'Team', glyph: 'team' },
    { key: 'players', label: 'Players', glyph: 'players' },
    { key: 'waivers', label: 'Waivers', glyph: 'addDrop' },
    { key: 'trades', label: 'Trades', glyph: 'trades' },
  ];
}

const ROUTE_TAB: Record<string, string> = {
  Dashboard: 'today',
  LeagueDetail: 'today',
  GmTargets: 'today',
  TeamStance: 'today',
  Matchup: 'today',
  MyTeam: 'team',
  TeamRoster: 'team',
  Players: 'players',
  PlayerDetail: 'players',
  PlayerCompare: 'players',
  Waivers: 'waivers',
  Trades: 'trades',
  TradeOffer: 'trades',
  TradeHistory: 'trades',
};

/** The lit tab for a route; null when the page is none of the five (the menu's pages: Account, News, Draft, League rankings...). */
export function footerActiveTab(routeName: string | null | undefined): string | null {
  if (!routeName) return null;
  return ROUTE_TAB[routeName] ?? null;
}

export type FooterTarget = { name: string; params?: Record<string, unknown> };

/** Where a footer tab goes. Imported (ESPN) leagues only open screens they support, as the family strip does. */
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
 * Team-family tabs the bottom bar already offers (Team = Roster, Players, Waivers). While the bar is on screen a page does not repeat them
 * in its own strip; what is left (Matchup) is reached from the matchup card on Today, the Team page and the menu. Without the bar (tablets) the full strip stays.
 */
const FOOTER_COVERED_FAMILY_TABS: ReadonlySet<string> = new Set(['roster', 'players', 'waivers']);

export function familyTabKeysAfterFooter<T extends { key: string }>(family: PageTabFamilyKey, options: readonly T[], footerShown: boolean): T[] {
  if (!footerShown || family !== 'team') return [...options];
  return options.filter((o) => !FOOTER_COVERED_FAMILY_TABS.has(o.key));
}
