import { useEffect, useSyncExternalStore } from 'react';

import { normalizeHeaderChips, type HeaderChip } from './appHeader.ts';

/**
 * The page -> header channel (twin of web's lib/headerContext.ts): a page registers the quick facts the header's ribbon shows.
 * Keyed by the route's key, because the app keeps several pages mounted at once (web has one page at a time): each header shows only
 * its own page's facts.
 */
const EMPTY: HeaderChip[] = [];
const byRoute = new Map<string, HeaderChip[]>();
const listeners = new Set<() => void>();

const signature = (chips: ReadonlyArray<HeaderChip>) => chips.map((c) => `${c.key}|${c.text}|${c.tone ?? ''}`).join('~');

export function setHeaderChips(routeKey: string, next: ReadonlyArray<HeaderChip | null | undefined> | null): void {
  const before = byRoute.get(routeKey) ?? EMPTY;
  const chips = normalizeHeaderChips(next);
  if (signature(chips) === signature(before)) return;
  if (chips.length) byRoute.set(routeKey, chips);
  else byRoute.delete(routeKey);
  listeners.forEach((l) => l());
}

export function headerChipsFor(routeKey: string): HeaderChip[] {
  return byRoute.get(routeKey) ?? EMPTY;
}

function subscribe(l: () => void): () => void {
  listeners.add(l);
  return () => void listeners.delete(l);
}

/** The facts this route's header shows right now. */
export function useHeaderChips(routeKey: string): HeaderChip[] {
  return useSyncExternalStore(subscribe, () => headerChipsFor(routeKey), () => EMPTY);
}

/** A page hands its header its facts; they go away with the page. */
export function useHeaderContext(routeKey: string, next: ReadonlyArray<HeaderChip>): void {
  const sig = signature(next);
  useEffect(() => {
    setHeaderChips(routeKey, next);
    // `sig` is the dependency on purpose: it is the content of `next`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, sig]);
  useEffect(() => () => setHeaderChips(routeKey, null), [routeKey]);
}
