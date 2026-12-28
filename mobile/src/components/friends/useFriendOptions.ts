import { useCallback, useEffect, useState } from 'react';

import { api } from '../../lib/api';
import { friendsUnavailable, type FriendOptions } from '../../lib/friendLeagues';

export type FriendOptionsState = { status: 'loading' } | { status: 'unavailable' } | { status: 'ready'; options: FriendOptions };

/**
 * Is the friends league feature switched on for this person? Asks the server once. Anything but a clean answer (signed out,
 * offline, `friend_leagues_unavailable` as production answers today) is "unavailable", and every caller then shows exactly what
 * it showed before this feature existed. Web twin: web-next/src/components/friends/useFriendOptions.ts.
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
        setState(friendsUnavailable(res) || !res.ok ? { status: 'unavailable' } : { status: 'ready', options: res });
      })
      .catch(() => !cancelled && setState({ status: 'unavailable' }));
    return () => {
      cancelled = true;
    };
  }, [enabled, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { ...state, reload };
}
