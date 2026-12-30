import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import { useIsFocused } from '@react-navigation/native';

import { deskStore } from './deskData';
import { pollIntervalMs } from './deskView';
import type { DeskState } from './deskStore';

/** How often a missing or failed part is tried again on its own. */
export const SLOW_RETRY_MS = 5 * 60_000;

/** The Desk's saved-then-fresh data. Hydrates from the device on first use, so the Desk draws from saved data at once. */
export function useDeskState(): DeskState {
  useEffect(() => {
    void deskStore.hydrate();
  }, []);
  return useSyncExternalStore(deskStore.subscribe, deskStore.getState, deskStore.getState);
}

/**
 * Refreshes the Desk when it is on screen, and polls only while it is (focused, app in the foreground). The interval is the
 * server's own hint from /v1/desk/live; without a hint (nothing live, or an older server) there is no polling at all. The
 * heavier glance and moves reads are refreshed at most every 60 s while live, on top of the live read.
 */
export function useDeskRefresh(parts: ('glance' | 'moves' | 'live')[], opts: { poll: boolean }): () => Promise<void> {
  const focused = useIsFocused();
  const state = useDeskState();
  const hint = state.snapshot.live?.poll_hint_seconds ?? null;
  const partsKey = parts.join(',');
  const refresh = useCallback(() => deskStore.refresh(partsKey.split(',') as ('glance' | 'moves' | 'live')[]), [partsKey]);
  const lastHeavy = useRef(0);

  useEffect(() => {
    if (!focused) return;
    void refresh();
    lastHeavy.current = Date.now();
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') void refresh();
    });
    return () => sub.remove();
  }, [focused, refresh]);

  const every = opts.poll ? pollIntervalMs(hint) : null;
  useEffect(() => {
    if (!focused || !every) return;
    const id = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      const heavyDue = Date.now() - lastHeavy.current >= 60_000;
      if (heavyDue) lastHeavy.current = Date.now();
      void deskStore.refresh(heavyDue ? (partsKey.split(',') as ('glance' | 'moves' | 'live')[]) : ['live']);
    }, every);
    return () => clearInterval(id);
  }, [focused, every, partsKey]);

  // A part the server does not have yet (404) or that failed is retried slowly (and on pull-to-refresh and app resume above), never fast.
  useEffect(() => {
    if (!focused) return;
    const id = setInterval(() => {
      if (AppState.currentState !== 'active') return;
      const s = deskStore.getState();
      const due = (['glance', 'moves', 'live'] as const).filter((p) => partsKey.split(',').includes(p) && (s.missing[p] || s.failed[p]));
      if (due.length) void deskStore.refresh([...due]);
    }, SLOW_RETRY_MS);
    return () => clearInterval(id);
  }, [focused, partsKey]);

  return refresh;
}
