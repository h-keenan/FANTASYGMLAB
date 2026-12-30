import type { RankedPlayer } from './api.ts';

/**
 * One player for the whole player page: the object the page was opened with (often a stub with only id, name, position and
 * team) merged with the league-adjusted player the page fetches. A fetched value wins when it has one; a missing fetched field
 * never erases what the route already knew. The injury is the exception: a fetched "none" is an answer (the player recovered), so an
 * old injury from the route never outlives it. Every part of the page (hero, Snapshot, sections, share card) reads this one object.
 */
export function resolvePlayer(routePlayer: RankedPlayer, fetched: RankedPlayer | null): RankedPlayer {
  if (!fetched) return routePlayer;
  const merged: Record<string, unknown> = { ...routePlayer };
  for (const [key, value] of Object.entries(fetched)) {
    if (value !== null && value !== undefined) merged[key] = value;
  }
  if (fetched.injury_status !== undefined) merged.injury_status = fetched.injury_status;
  merged.player_id = routePlayer.player_id;
  return merged as unknown as RankedPlayer;
}

/** True while the fields a stub leaves empty (tier, value) may still arrive: the page shows a loading mark, not a blank. */
export function isResolvingPlayer(routePlayer: RankedPlayer, fetchSettled: boolean): boolean {
  return !fetchSettled && routePlayer.tier == null && routePlayer.score == null;
}
