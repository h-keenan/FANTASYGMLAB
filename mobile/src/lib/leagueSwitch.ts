/**
 * Where a league switch lands (tap-depth audit 2026-10, proposal #5).
 *
 * Mirrors web-next's swapLeagueIdInPath: switching leagues from a
 * league-scoped screen stays on that screen with the new league's params;
 * anywhere else (or a screen whose other params belong to the old league)
 * goes to the new league's home (Dashboard, or My Team for ESPN). Pure, so
 * the node test runner covers it.
 */
import { espnRouteSupported, isEspnLeagueId, leagueHomeRoute } from './leaguePlatform.ts';

export interface LeagueTarget {
  leagueId: string;
  leagueName: string;
}

/**
 * The one rule for what a league switch carries along. Every league-scoped screen that a switch may keep is listed with
 * each param it can be opened with, sorted into `keep` (still means the same in another league: a tab, a metric, a player,
 * which are league-independent) or `drop` (names something of the old league: a package, a swap, a highlighted player,
 * a trail of leagues). A param that is in neither list is a test failure (leagueSwitch.test.ts reads the screen's param type
 * in navigation/RootNavigator.tsx), so a new param cannot leak into another league unclassified. `leagueId` and `leagueName`
 * are always replaced by the target.
 * A screen that is not listed here goes to the new league's home.
 */
export const LEAGUE_PARAM_RULES: Readonly<Record<string, { keep: readonly string[]; drop: readonly string[] }>> = {
  LeagueDetail: { keep: [], drop: [] },
  Dashboard: { keep: ['focus'], drop: ['fromLaunch', 'cameFrom'] },
  Players: { keep: ['tab'], drop: [] },
  PlayerDetail: { keep: ['player', 'initialTab'], drop: [] },
  PlayerCompare: { keep: ['player'], drop: [] },
  GmTargets: { keep: [], drop: [] },
  TeamStance: { keep: [], drop: [] },
  GmPlan: { keep: ['initialTab'], drop: [] },
  Waivers: { keep: ['tab'], drop: ['playerId'] },
  Trades: { keep: ['initialTab'], drop: ['tradePlayer', 'highlightPlayerId', 'offerPrefill', 'multiPrefill'] },
  Teams: { keep: ['metric', 'initialTab'], drop: [] },
  Games: { keep: ['tab'], drop: [] },
  Commissioner: { keep: [], drop: [] },
  TradeHistory: { keep: [], drop: [] },
  DraftCenter: { keep: ['tab'], drop: [] },
  MyTeam: { keep: [], drop: ['tab'] },
  Matchup: { keep: [], drop: ['plan', 'out', 'in'] },
};

export interface LeagueSwitchDestination {
  name: string;
  params: Record<string, unknown>;
}

export function leagueSwitchDestination(
  current: { name: string; params?: object | undefined } | null | undefined,
  currentLeagueId: string | null | undefined,
  target: LeagueTarget,
): LeagueSwitchDestination {
  const home: LeagueSwitchDestination = { name: leagueHomeRoute(target.leagueId), params: { ...target } };
  const rule = current ? LEAGUE_PARAM_RULES[current.name] : undefined;
  if (!current || !rule) return home;
  const params = (current.params ?? {}) as Record<string, unknown>;
  // Only a screen that's actually showing the league being switched away
  // from (never Home/Portfolio/More or a stale param).
  if (!currentLeagueId || params.leagueId !== currentLeagueId) return home;
  if (isEspnLeagueId(target.leagueId) && !espnRouteSupported(current.name)) return home;
  const next: Record<string, unknown> = { ...target };
  for (const key of rule.keep) if (params[key] !== undefined) next[key] = params[key];
  // ESPN leagues open Trades on Analyzer only.
  if (current.name === 'Trades' && isEspnLeagueId(target.leagueId)) next.initialTab = 'make';
  return { name: current.name, params: next };
}
