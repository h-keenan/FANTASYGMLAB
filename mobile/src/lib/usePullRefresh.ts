import { useCallback, useRef, useState } from 'react';

/**
 * The spinner of a RefreshControl belongs to a pull, not to every background refetch (focus refetch, invalidation, polling).
 * Tying `refreshing` to a query's isRefetching/isFetching makes the page jump by itself. This hook holds the pull flag locally:
 * it is true only from the pull until the given reads settle. Web twin: pull-to-refresh does not exist there.
 */
export function usePullRefresh(refetch: () => Promise<unknown> | unknown): { refreshing: boolean; onRefresh: () => void } {
  const [refreshing, setRefreshing] = useState(false);
  const refetchRef = useRef(refetch);
  refetchRef.current = refetch;
  const onRefresh = useCallback(() => {
    setRefreshing(true);
    Promise.resolve()
      .then(() => refetchRef.current())
      .catch(() => undefined)
      .finally(() => setRefreshing(false));
  }, []);
  return { refreshing, onRefresh };
}
