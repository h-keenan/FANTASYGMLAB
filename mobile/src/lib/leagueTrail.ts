/**
 * "Other leagues" on Today swaps the screen for the other league (one stack per tab, never a new screen per league), so the
 * leagues you left are carried in the screen's params as a short trail. Back pops the newest one; the trail is capped so
 * hopping around never builds an endless history, and a league already in it is not added twice.
 */
export interface TrailLeague {
  leagueId: string;
  leagueName: string;
}

export const TRAIL_MAX = 3;

/** The trail for the league being opened: the old trail plus the league being left, deduplicated, newest last, capped. */
export function pushTrail(trail: readonly TrailLeague[] | undefined, leaving: TrailLeague, opening: string): TrailLeague[] {
  const kept = (trail ?? []).filter((t) => t.leagueId !== leaving.leagueId && t.leagueId !== opening);
  return [...kept, leaving].slice(-TRAIL_MAX);
}

/** Back: the league to return to and the trail it keeps, or null when there is nothing to return to. */
export function popTrail(trail: readonly TrailLeague[] | undefined): { to: TrailLeague; rest: TrailLeague[] } | null {
  if (!trail || trail.length === 0) return null;
  return { to: trail[trail.length - 1], rest: trail.slice(0, -1) };
}
