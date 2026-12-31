"use client";

import { useCallback, useEffect, useSyncExternalStore } from "react";

import { api } from "@/lib/api";
import { EMPTY_SWITCHER_SOURCES, startSwitcherReads, type SwitcherSources } from "@/lib/placeSwitcher";
import { homeOffers } from "@/lib/simSignals";

/**
 * The switcher's Fantasy Sim reads (your Sim leagues, your solo games): two list reads, shared by the header button (to name a Sim league)
 * and the open switcher, never one per league. Module level; a read newer than 30 seconds is reused, and `reload` always asks again.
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

export function useSwitcherSources(enabled: boolean): { sources: SwitcherSources; reload: () => void } {
  const current = useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => sources,
    () => EMPTY_SWITCHER_SOURCES,
  );
  useEffect(() => {
    if (enabled && Date.now() - at > FRESH_MS) begin();
  }, [enabled]);
  const reload = useCallback(() => begin(), []);
  return { sources: current, reload };
}

/** Test helper. */
export function resetSwitcherSources() {
  stop?.();
  stop = null;
  sources = EMPTY_SWITCHER_SOURCES;
  at = 0;
  listeners.forEach((l) => l());
}
