/**
 * Pure decision behind Dashboard's "refetch on regaining focus": refetch a
 * query only when its data is older than its staleTime, was explicitly
 * invalidated (e.g. by a roster/lineup edit elsewhere), or last failed.
 * A plain `invalidateQueries` on every focus ignores staleTime and refires
 * every query on each tab return.
 */
export interface FocusQueryState {
  status: 'pending' | 'error' | 'success';
  dataUpdatedAt: number;
  isInvalidated: boolean;
}

export function shouldRefetchOnFocus(
  state: FocusQueryState | undefined,
  now: number,
  staleTimeMs: number,
): boolean {
  // Never fetched (or not observed yet): the mount fetch owns the first load.
  if (!state) return false;
  if (state.status === 'pending') return false;
  if (state.status === 'error') return true;
  if (state.isInvalidated) return true;
  return now - state.dataUpdatedAt >= staleTimeMs;
}
