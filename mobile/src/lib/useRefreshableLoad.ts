import { useCallback, useEffect, useRef, useState } from 'react';

import { LOAD_LOADING, loadFailed, loadRetrying, loadSucceeded, type LoadState } from './loadState';

/**
 * One read that refreshes (lib/loadState.ts is the rule): `subject` names what is being read (a player id, a filter, a game),
 * `tick` is any "read again" signal (a game tick, a pull to refresh). A new subject starts over from loading, so another
 * subject's rows are never shown as this one's; a new tick keeps the data on screen and, if it fails, only flags
 * `refreshFailed`. `fetcher` throws to say "failed" (a response that carries a reason is a failure). `retry` re-reads.
 */
export function useRefreshableLoad<T>(
  fetcher: (signal: AbortSignal) => Promise<T>,
  subject: string,
  tick: unknown = 0,
  failMessage: string | ((error: unknown) => string) = 'Check your connection and try again.',
): { state: LoadState<T>; retry: () => void } {
  const [held, setHeld] = useState<{ subject: string; state: LoadState<T> }>({ subject, state: LOAD_LOADING });
  const [attempt, setAttempt] = useState(0);
  // The latest fetcher and message are read when the read runs / fails, so a new function identity never triggers a re-read.
  const latest = useRef({ fetcher, failMessage });
  useEffect(() => {
    latest.current = { fetcher, failMessage };
  });

  useEffect(() => {
    const controller = new AbortController();
    latest.current.fetcher(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) setHeld({ subject, state: loadSucceeded(data) });
      },
      (error: unknown) => {
        if (controller.signal.aborted) return;
        const { failMessage: describe } = latest.current;
        const message = typeof describe === 'function' ? describe(error) : describe;
        setHeld((cur) => ({ subject, state: loadFailed(cur.subject === subject ? cur.state : LOAD_LOADING, message) }));
      },
    );
    return () => controller.abort();
  }, [subject, tick, attempt]);

  const retry = useCallback(() => {
    setHeld((cur) => ({ subject: cur.subject, state: loadRetrying(cur.state) }));
    setAttempt((n) => n + 1);
  }, []);

  // Another subject's data is never this subject's: until its own read lands it is loading.
  return { state: held.subject === subject ? held.state : LOAD_LOADING, retry };
}
