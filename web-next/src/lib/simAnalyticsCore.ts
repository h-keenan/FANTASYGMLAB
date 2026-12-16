/**
 * Fantasy Sim ("GM Game") funnel: `feature_use` feature=sim_game. Props are fixed ids / a small int only (no names,
 * emails or team codes). Twin of web-next/src/lib/simAnalytics.ts (same event names and props).
 *   started          source_surface = quickstart_link | onboarding_tab | onboarding_practice | hub
 *   week_advanced    week = the last week played (for a multi-week sim-to, the final week simmed)
 *   season_finished  week = the week the season ended on (once per game per app session)
 * Pure factory (no React Native imports) so `node --test` can cover it; simAnalytics.ts binds it to trackUse.
 */
export type SimStartSource = 'quickstart_link' | 'onboarding_tab' | 'onboarding_practice' | 'hub';
export type SimTrack = (feature: string, action: string, options: { props: Record<string, unknown> }) => void;

export function createSimAnalytics(track: SimTrack) {
  let pendingSource: SimStartSource | null = null;
  const finishedGames = new Set<string>();
  return {
    /** Onboarding entry points call this just before opening the quick game, so `started` can name where it came from. */
    noteSimStartSource(source: SimStartSource): void {
      pendingSource = source;
    },
    /** Quick-start games default to the deep link; hand-made games to the hub. The noted source wins and is consumed. */
    takeSimStartSource(quickStart: boolean): SimStartSource {
      const noted = pendingSource;
      pendingSource = null;
      return noted ?? (quickStart ? 'quickstart_link' : 'hub');
    },
    trackSimStarted(source: SimStartSource): void {
      track('sim_game', 'started', { props: { source_surface: source } });
    },
    trackSimWeekAdvanced(week: number): void {
      if (!Number.isFinite(week)) return;
      track('sim_game', 'week_advanced', { props: { week: Math.trunc(week) } });
    },
    trackSimSeasonFinishedOnce(gameId: string, week: number): void {
      if (finishedGames.has(gameId)) return;
      finishedGames.add(gameId);
      track('sim_game', 'season_finished', { props: { week: Number.isFinite(week) ? Math.trunc(week) : 0 } });
    },
    reset(): void {
      pendingSource = null;
      finishedGames.clear();
    },
  };
}
