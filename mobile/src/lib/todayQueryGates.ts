/**
 * Which of Today's reads may run, as one pure rule (the screen passes each flag to its query's `enabled`).
 * The above-the-fold hero reads (team rankings, matchup) leave at mount, in parallel with the dashboard's first pass, as web's
 * page effect does. Everything below the fold waits for the after-full-dashboard gate (lib/afterFullDashboard.ts). Nothing runs
 * while the persisted cache is still restoring.
 */
export function todayQueryGates(isRestoring: boolean, belowFoldOpen: boolean): { hero: boolean; belowFold: boolean } {
  return { hero: !isRestoring, belowFold: !isRestoring && belowFoldOpen };
}
