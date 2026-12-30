/**
 * Which React Query results are written to the AsyncStorage blob that every
 * Dashboard query waits on to restore (App.tsx, queryClient.ts). Pure and
 * RN-free so it is unit-testable.
 *
 * Only what the first Today render reads is persisted: per-league dashboard,
 * team rankings, matchup and season-sim, plus the small /me plan read. Large
 * or rarely-needed results (rosters, rankings, player history, portfolio,
 * founder analytics, ...) refetch normally. Queries that are not in a
 * settled success state (loading/error) are never persisted, and neither is
 * the pre-auth 'anonymous' scope. Auth tokens are not React Query data and
 * are never in these keys' results.
 *
 * Per-user safety is unchanged: every key is rooted at ['user', <id>] (see
 * queryKeys.ts), so the persisted blob still holds user-scoped entries only,
 * and sign-out / account switch still clears it (clearAuthenticatedQueryCache).
 */

import { isLensGuessed } from './lensGuess.ts';

/** Bump when persisted shape or this filter changes (4: league keys gained a lens segment); old blobs are discarded. */
export const PERSISTED_QUERY_CACHE_VERSION = '4';

const PERSISTED_LEAGUE_SEGMENTS = new Set(['dashboard', 'team-rankings', 'matchup', 'season-sim']);

export interface DehydratableQuery {
  queryKey: readonly unknown[];
  state: { status: string };
}

export function shouldPersistQuery(query: DehydratableQuery): boolean {
  if (query.state.status !== 'success') return false;
  const key = query.queryKey;
  if (key[0] !== 'user' || typeof key[1] !== 'string' || key[1] === 'anonymous') return false;
  if (key.length === 3) return key[2] === 'me-plan';
  // ['user', id, 'league', leagueId, <segment>, <lens>]: the lens is part of the entry's identity.
  if (!(key.length === 6 && key[2] === 'league' && PERSISTED_LEAGUE_SEGMENTS.has(String(key[4])))) return false;
  // Read under a guessed lens (league detection failed): never persisted.
  return !isLensGuessed(String(key[3]), String(key[5]));
}
