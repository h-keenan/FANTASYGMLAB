import { useCallback, useEffect, useState } from 'react';

import { api } from '../../lib/api';
import { friendsUnavailable, optionsReady, type FriendOptions } from '../../lib/friendLeagues';

export type FriendOptionsState = { status: 'loading' } | { status: 'unavailable' } | { status: 'error' } | { status: 'ready'; options: FriendOptions };

/**
 * Is the friends league feature switched on for this person? Asks the server once. `friend_leagues_unavailable` (as production answers while the feature is off) is "unavailable" and callers show what they
 * showed before this feature existed. A read that failed (offline, a server error) is "error": a bad moment, not a missing feature, so callers offer Retry (`reload`). Web twin: web-next/src/components/friends/useFriendOptions.ts.
 */
export function useFriendOptions(enabled = true): FriendOptionsState & { reload: () => void } {
  const [state, setState] = useState<FriendOptionsState>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    Promise.resolve()
      .then(() => api.getFriendOptions())
      .then((res) => {
        if (cancelled) return;
        if (optionsReady(res)) setState({ status: 'ready', options: res });
        else setState({ status: friendsUnavailable(res) ? 'unavailable' : 'error' });
      })
      .catch(() => !cancelled && setState({ status: 'error' }));
    return () => {
      cancelled = true;
    };
  }, [enabled, attempt]);

  const reload = useCallback(() => {
    setState((cur) => (cur.status === 'error' ? { status: 'loading' } : cur));
    setAttempt((n) => n + 1);
  }, []);
  return { ...state, reload };
}
