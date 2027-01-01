/**
 * One landing screen (Dashboard) and one GM Plan screen.
 *
 * League Overview (`LeagueDetail`), Watchlist (`GmTargets`) and Team
 * Situation (`TeamStance`) used to be separate screens. Their content now lives
 * on Dashboard and GM Plan (matching web), but the route names stay registered
 * so deep links, push taps, stale navigation state and older callers keep
 * working: each one replaces itself with its new home. Pure, so the node test
 * runner covers it.
 */

export type GmPlanTab = 'overview' | 'trades' | 'core' | 'watching';

export interface LegacyRedirect {
  name: 'Dashboard' | 'GmPlan' | 'Teams' | 'DraftCenter' | 'Home' | 'News' | 'Players' | 'GmGame';
  params: Record<string, unknown>;
}

type RedirectParams = { leagueId: string; leagueName: string } & Record<string, unknown>;

const TARGETS: Record<string, (params: RedirectParams) => LegacyRedirect> = {
  LeagueDetail: (p) => ({ name: 'Dashboard', params: { ...p } }),
  GmTargets: (p) => ({ name: 'GmPlan', params: { ...p, initialTab: 'watching' } }),
  TeamStance: (p) => ({ name: 'GmPlan', params: { ...p, initialTab: 'overview' } }),
  // Playoff Odds merged into League Rankings as a tab.
  PlayoffOdds: (p) => ({ name: 'Teams', params: { ...p, initialTab: 'playoff' } }),
  // 2026-11-16 nav consolidation (18 pages -> 14): each retired page is now a tab or section of another.
  // Alerts is a section of Today (expanded and scrolled to).
  Alerts: (p) => ({ name: 'Dashboard', params: { ...p, focus: 'alerts' } }),
  // The live draft room is the "Live room" tab of Draft Center (falls back to Overview when no draft is live).
  LiveDraft: (p) => ({ name: 'DraftCenter', params: { ...p, tab: 'live' } }),
  // Play folded into the Fantasy Sim home (Solo game, Friends leagues with Join and Start, Daily Season) and League > Games.
  Play: () => ({ name: 'GmGame', params: {} }),
  // Portfolio is the "Your standing" section of Home (no league needed).
  Portfolio: () => ({ name: 'Home', params: { focus: 'standing' } }),
  // League Recaps is News > My League; its own sub-tab (Recaps/Roundup/History/Storylines) rides along as recapsTab.
  Recap: ({ initialTab, ...rest }) => ({
    name: 'News',
    params: { ...rest, initialTab: 'league', ...(initialTab ? { recapsTab: initialTab } : {}) },
  }),
};

/** Routes that only redirect (rendered for one frame, never a real view). CollegeProspects is not here: with no
 * last league it still renders the standalone board (see CollegeProspectsScreen). */
export const LEGACY_REDIRECT_ROUTES: readonly string[] = Object.keys(TARGETS);

export function isLegacyRedirectRoute(routeName: string | null | undefined): boolean {
  return typeof routeName === 'string' && Object.prototype.hasOwnProperty.call(TARGETS, routeName);
}

/** Where a legacy route lands, carrying the league params over. */
export function resolveLegacyRedirect(routeName: string, params: RedirectParams): LegacyRedirect | null {
  if (!isLegacyRedirectRoute(routeName)) return null;
  return TARGETS[routeName](params);
}

const GM_PLAN_TABS: readonly GmPlanTab[] = ['overview', 'trades', 'core', 'watching'];

/** Validates a GM Plan `initialTab` param, defaulting to Overview. */
export function normalizeGmPlanTab(value: unknown): GmPlanTab {
  return GM_PLAN_TABS.includes(value as GmPlanTab) ? (value as GmPlanTab) : 'overview';
}
