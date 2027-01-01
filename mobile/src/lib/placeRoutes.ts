import { footerLeagueOf } from './appFooter.ts';
import { SIM_SWITCHES_NONE, placeBarActive, placeBarTabs, placeHome, placeMenuGroup, placeOfSocial, samePlace, type BarOptions, type SimSwitches, type Place, type SimLeagueSection, type SimPage } from './headerPlace.ts';
import { espnRouteSupported, isEspnLeagueId, leagueHomeRoute } from './leaguePlatform.ts';

/**
 * The app: the route <-> Place translation (the shared model is lib/headerPlace.ts, twin of web's lib/placeRoutes.ts). A place is read
 * from a route's name and params; a place is turned back into a page: its remembered one, or its home. Pure (no react-native imports).
 */

export type RouteTarget = { name: string; params?: Record<string, unknown> };

const SIM_LEAGUE_ROUTES: Record<string, SimLeagueSection> = {
  SimLeagueDetail: 'home',
  SimLeagueLineup: 'lineup',
  SimLeaguePlayers: 'players',
  SimLeagueFeed: 'league',
  SimLeagueTrades: 'trades',
  SimLeagueChat: 'chat',
  SimLeagueCommissioner: 'commissioner',
  // Opened from the league's home, which stays lit.
  SimLeagueDraft: 'home',
  SimLeagueSeason: 'home',
};
const SIM_HOME_ROUTES: Record<string, SimPage> = {
  GmGame: 'home',
  SimLeagues: 'leagues',
  SimLeaderboard: 'leagues',
  SimProfile: 'leagues',
  SimLobby: 'leagues',
  SimLobbyCreate: 'leagues',
  SimLobbyDetail: 'leagues',
  SimLobbyCommissioner: 'leagues',
  SimDailyBoard: 'daily',
  SimGauntlet: 'gauntlet',
  SimGauntletNight: 'gauntlet',
};

const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** The place a route is in, or null when the route belongs to no place (More, Account, a paywall): those keep the place you were in. */
export function placeForRoute(routeName: string | null | undefined, params: object | null | undefined): Place | null {
  if (!routeName) return null;
  const p = (params ?? {}) as Record<string, unknown>;
  // Social keeps the place it was opened from; with none carried it is like Account: the bar keeps the last league.
  if (routeName === 'Friends') return placeOfSocial({ leagueId: text(p.leagueId), leagueName: text(p.leagueName), sim: text(p.sim) });
  const simSection = SIM_LEAGUE_ROUTES[routeName];
  if (simSection) {
    const id = text(p.id);
    return id ? { kind: 'simLeague', id, section: simSection } : null;
  }
  const page = SIM_HOME_ROUTES[routeName];
  if (page) {
    const gameId = routeName === 'GmGame' ? text(p.gameId) : null;
    return gameId ? { kind: 'solo', gameId } : { kind: 'simHome', page };
  }
  const league = footerLeagueOf(params);
  if (league) return { kind: 'league', leagueId: league.leagueId, leagueName: league.leagueName };
  if (routeName === 'Home' || routeName === 'Moves' || routeName === 'NflGames' || routeName === 'News' || routeName === 'Portfolio') return { kind: 'all' };
  return null;
}

/** Pages that are a place's own root (their header carries the whole button); every other page of a place keeps its title and gets the crest. */
const OPENED_ABOVE = new Set(['SimLeagueDraft', 'SimLeagueSeason']);
const ROOT_ROUTES = new Set(['Home', 'Moves', 'News', 'GmGame', ...Object.keys(SIM_LEAGUE_ROUTES).filter((r) => !OPENED_ABOVE.has(r))]);
export function isPlaceRootRoute(routeName: string | null | undefined): boolean {
  return Boolean(routeName && ROOT_ROUTES.has(routeName));
}

/** The page a place opens on its own. */
export function homeRouteFor(place: Place): RouteTarget {
  switch (place.kind) {
    case 'all':
      return { name: 'Home' };
    case 'league':
      return { name: leagueHomeRoute(place.leagueId), params: { leagueId: place.leagueId, leagueName: place.leagueName || 'League' } };
    case 'simHome':
      return { name: 'GmGame' };
    case 'simLeague':
      return { name: 'SimLeagueDetail', params: { id: place.id } };
    case 'solo':
      return { name: 'GmGame', params: { gameId: place.gameId } };
  }
}

/** Whether a remembered page still belongs to the place it was remembered for (and, for an imported league, still exists for it). */
export function rememberedRouteApplies(place: Place, route: RouteTarget): boolean {
  const there = placeForRoute(route.name, route.params);
  if (!there || !samePlace(there, place)) return false;
  if (place.kind === 'league' && isEspnLeagueId(place.leagueId) && !espnRouteSupported(route.name)) return false;
  return true;
}

/** Where switching to a place lands: the remembered page when it still applies, else the place's home. */
export function landingRoute(place: Place, remembered: RouteTarget | null): RouteTarget {
  return remembered && rememberedRouteApplies(place, remembered) ? remembered : homeRouteFor(placeHome(place));
}

// ----------------------------------------------------------------------------------------------------------------------- the bottom bar

/** Where a bar tab of a Sim place or "All your leagues" goes; More opens the menu instead. (A real league's tabs are lib/appFooter.ts footerTabTarget.) */
export function placeTabTarget(place: Place, key: string): RouteTarget | null {
  switch (place.kind) {
    case 'all':
      return key === 'home' ? { name: 'Home' } : key === 'moves' ? { name: 'Moves' } : key === 'news' ? { name: 'News' } : null;
    case 'simHome':
      return key === 'home' ? { name: 'GmGame' } : key === 'leagues' ? { name: 'SimLeagues' } : null;
    case 'simLeague': {
      const params = { id: place.id };
      return key === 'home' ? { name: 'SimLeagueDetail', params } : key === 'team' ? { name: 'SimLeagueLineup', params } : key === 'players' ? { name: 'SimLeaguePlayers', params } : key === 'trades' ? { name: 'SimLeagueTrades', params } : null;
    }
    default:
      return null;
  }
}

// ----------------------------------------------------------------------------------------------------------------------- the menu

const SIM_HOME_MENU_ROUTES: Record<string, string> = { home: 'GmGame', leagues: 'SimLeagues', daily: 'SimDailyBoard', gauntlet: 'SimGauntlet' };
const SIM_LEAGUE_MENU_ROUTES: Record<string, string> = {
  sim: 'GmGame',
  home: 'SimLeagueDetail',
  team: 'SimLeagueLineup',
  players: 'SimLeaguePlayers',
  trades: 'SimLeagueTrades',
  league: 'SimLeagueFeed',
  chat: 'SimLeagueChat',
};

/** Where one item of a Sim place's menu group goes (lib/headerPlace.ts placeMenuGroup, the same rows web's side menu and phone sheet list). */
export function placeMenuTarget(place: Place, key: string): RouteTarget | null {
  if (place.kind === 'simLeague') {
    const name = SIM_LEAGUE_MENU_ROUTES[key];
    return name ? (key === 'sim' ? { name } : { name, params: { id: place.id } }) : null;
  }
  const name = SIM_HOME_MENU_ROUTES[key];
  return name && (place.kind === 'simHome' || place.kind === 'solo') ? { name } : null;
}

/** The menu group's rows for a Sim place with the page they open: one list for the app's sheet, listing only pages that are switched on. */
export function placeMenuRows(place: Place, sim: SimSwitches = SIM_SWITCHES_NONE): { label: string; rows: { key: string; label: string; target: RouteTarget }[] } | null {
  const group = placeMenuGroup(place, { sim });
  if (!group) return null;
  const rows = group.items.flatMap((item) => {
    const target = placeMenuTarget(place, item.key);
    return target ? [{ key: item.key, label: item.label, target }] : [];
  });
  return { label: group.label, rows };
}

export { placeBarActive, placeBarTabs };
export type { BarOptions };
