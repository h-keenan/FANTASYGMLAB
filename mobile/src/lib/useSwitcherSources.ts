import { useCallback, useEffect, useSyncExternalStore } from 'react';

import { accountEpoch, registerAccountCacheReset, subscribeAccountEpoch } from './accountCaches';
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
  // A different account starts from nothing and reads again (the registered reset below emptied the old one's lists).
  const epoch = useSyncExternalStore(subscribeAccountEpoch, accountEpoch, accountEpoch);
  useEffect(() => {
    if (enabled && Date.now() - at > FRESH_MS) begin();
  }, [enabled, epoch]);
  const reload = useCallback(() => begin(), []);
  return { sources: current, reload };
}

/** Emptied when the signed-in account changes: the lists and dots belong to one account, and a read still on its way for the old one is stopped. */
export function resetSwitcherSources() {
  stop?.();
  stop = null;
  sources = EMPTY_SWITCHER_SOURCES;
  at = 0;
  listeners.forEach((l) => l());
}

registerAccountCacheReset(resetSwitcherSources);
