import { useSyncExternalStore } from 'react';

/**
 * Whether the app footer (components/AppFooter.tsx) owns the GM orb right now. While it does, the orb lives inside the
 * footer pill and the floating orb + its scrim step aside (the sheet stays mounted, the pill opens it through
 * OPEN_ORB_MENU_EVENT). Same shape as simGameChrome.
 */
let active = false;
const listeners = new Set<() => void>();

export const appFooterChrome = {
  set(next: boolean): void {
    if (next === active) return;
    active = next;
    listeners.forEach((l) => l());
  },
  get: (): boolean => active,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
};

export function useAppFooterOwnsOrb(): boolean {
  return useSyncExternalStore(appFooterChrome.subscribe, appFooterChrome.get, appFooterChrome.get);
}
