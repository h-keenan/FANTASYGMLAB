import { trackUse } from "./analytics";

/**
 * Fantasy Sim ("GM Game") funnel: `feature_use` feature=sim_game. Props are fixed ids / a small int only (no names,
 * emails or team codes). Mirrored by mobile/src/lib/simAnalytics.ts (same event names and props).
 *   started          source_surface = quickstart_link | onboarding_tab | onboarding_practice | hub
 *   week_advanced    week = the last week played (for a multi-week sim-to, the final week simmed)
 *   season_finished  week = the week the season ended on
 */
export type SimStartSource = "quickstart_link" | "onboarding_tab" | "onboarding_practice" | "hub";

let pendingSource: SimStartSource | null = null;

/** Called by the onboarding entry points just before they open the quick game, so `started` can name where it came from. */
export function noteSimStartSource(source: SimStartSource): void {
  pendingSource = source;
}

/** Quick-start games default to the deep link; hand-made games to the hub. The noted source wins and is consumed. */
export function takeSimStartSource(quickStart: boolean): SimStartSource {
  const noted = pendingSource;
  pendingSource = null;
  return noted ?? (quickStart ? "quickstart_link" : "hub");
}

export function trackSimStarted(source: SimStartSource): void {
  trackUse("sim_game", "started", { props: { source_surface: source } });
}

export function trackSimWeekAdvanced(week: number): void {
  if (!Number.isFinite(week)) return;
  trackUse("sim_game", "week_advanced", { props: { week: Math.trunc(week) } });
}

/** Fire `season_finished` once per finished game per page session (advance, sim-to and re-opening all converge here). */
const finishedGames = new Set<string>();
export function trackSimSeasonFinishedOnce(gameId: string, week: number): void {
  if (finishedGames.has(gameId)) return;
  finishedGames.add(gameId);
  trackUse("sim_game", "season_finished", { props: { week: Number.isFinite(week) ? Math.trunc(week) : 0 } });
}

export function resetSimAnalytics(): void {
  pendingSource = null;
  finishedGames.clear();
}
