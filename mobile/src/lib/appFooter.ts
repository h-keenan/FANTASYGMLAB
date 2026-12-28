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
 * Inside a league: Today / Team / Trades / League (unchanged). Outside: The Desk's four tabs, Desk / Moves / Play / Leagues.
 * (The orb is the More slot, not a tab. News and Account are one tap from the orb menu and the Desk's account picture.)
 */
export function footerTabs(inLeague: boolean): BottomTab[] {
  if (inLeague) {
    return [
      { key: 'today', label: 'Today', glyph: 'home' },
      { key: 'team', label: 'Team', glyph: 'team' },
      { key: 'trades', label: 'Trades', glyph: 'trades' },
      { key: 'league', label: 'League', glyph: 'league' },
    ];
  }
  return [
    { key: 'desk', label: 'Desk', glyph: 'home' },
    { key: 'moves', label: 'Moves', glyph: 'trades' },
    { key: 'play', label: 'Play', glyph: 'fantasySim' },
    { key: 'leagues', label: 'Leagues', glyph: 'league' },
  ];
}

const LEAGUE_ROUTE_TAB: Record<string, string> = {
  Dashboard: 'today',
  LeagueDetail: 'today',
  GmTargets: 'today',
  TeamStance: 'today',
  MyTeam: 'team',
  Matchup: 'team',
  Players: 'team',
  PlayerDetail: 'team',
  PlayerCompare: 'team',
  Waivers: 'team',
  GmPlan: 'team',
  FantasySim: 'team',
  DraftCenter: 'team',
  TeamRoster: 'team',
  Trades: 'trades',
  TradeOffer: 'trades',
  TradeHistory: 'trades',
  Teams: 'league',
  Games: 'league',
  Commissioner: 'league',
};
/** Outside a league the Desk's pages light their own tab: the Desk's opened pages (game, your players) stay on Desk. */
const OUTSIDE_ROUTE_TAB: Record<string, string> = {
  Desk: 'desk',
  DeskGame: 'desk',
  DeskPlayers: 'desk',
  Moves: 'moves',
  Play: 'play',
  GmGame: 'play',
  SimLobby: 'play',
  SimLobbyCreate: 'play',
  SimLobbyDetail: 'play',
  Home: 'leagues',
};

/** The lit tab for a route; null when the page is none of the tabs (the orb's More pages: Account, Community, ...). */
export function footerActiveTab(routeName: string | null | undefined, inLeague: boolean): string | null {
  if (!routeName) return null;
  return (inLeague ? LEAGUE_ROUTE_TAB : OUTSIDE_ROUTE_TAB)[routeName] ?? null;
}

export type FooterTarget = { name: string; params?: Record<string, unknown> };

/** Where a footer tab goes. Imported (ESPN) leagues only open screens they support, as the family strip does. */
export function footerTabTarget(key: string, league: FooterLeague | null): FooterTarget | null {
  switch (key) {
    case 'desk':
      return { name: 'Desk' };
    case 'moves':
      return { name: 'Moves' };
    case 'play':
      return { name: 'Play' };
    case 'leagues':
      return { name: 'Home' };
  }
  if (!league) return null;
  const params = { leagueId: league.leagueId, leagueName: league.leagueName };
  const home: FooterTarget = { name: leagueHomeRoute(league.leagueId), params };
  const pick = (name: string): FooterTarget => (isEspnLeagueId(league.leagueId) && !espnRouteSupported(name) ? home : { name, params });
  switch (key) {
    case 'today':
      return home;
    case 'team':
      return pick('MyTeam');
    case 'trades': {
      const t = pick('Trades');
      return isEspnLeagueId(league.leagueId) && t.name === 'Trades' ? { name: 'Trades', params: { ...params, initialTab: 'make' } } : t;
    }
    case 'league':
      return pick('Teams');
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
