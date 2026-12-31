import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { api } from './api';
import { EMPTY_SWITCHER_SOURCES, startSwitcherReads, type SwitcherSources } from './placeSwitcher.ts';
import { homeOffers } from './simSignals.ts';

/**
 * The switcher's Fantasy Sim reads (your Sim leagues, your solo games): two list reads, shared by the header button (to name a Sim league)
 * and the open switcher, never one per league. Module level; a read newer than 30 seconds is reused, and `reload` always asks again.
 * Web twin: web-next/src/lib/useSwitcherSources.ts.
 */
const FRESH_MS = 30_000;
let sources: SwitcherSources = EMPTY_SWITCHER_SOURCES;
let at = 0;
let stop: (() => void) | null = null;
const listeners = new Set<() => void>();

function begin() {
  stop?.();
  at = Date.now();
  stop = startSwitcherReads(
    { myLeagues: () => Promise.resolve(api.listMyLeagues()), games: () => Promise.resolve(api.listSimGames()) },
    (next) => {
      sources = next;
      listeners.forEach((l) => l());
    },
    homeOffers,
  );
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function useSwitcherSources(enabled: boolean): { sources: SwitcherSources; reload: () => void } {
  const current = useSyncExternalStore(subscribe, () => sources, () => sources);
  useEffect(() => {
    if (enabled && Date.now() - at > FRESH_MS) begin();
  }, [enabled]);
  const reload = useCallback(() => begin(), []);
  return { sources: current, reload };
}
