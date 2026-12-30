/**
 * One "plan changed" step for the whole app. The shared purchase and restore helpers (lib/revenuecat.ts), the late-purchase
 * listener and the purchase-sync watcher call `announcePlanChanged()`; the root watcher answers by refetching every query,
 * and any screen that keeps the plan in its own state reads `usePlanVersion()` and reloads when it moves. A screen never
 * has to know which door the purchase came through (Paywall, onboarding plans, a late store callback).
 */
import { useSyncExternalStore } from 'react';

type Listener = () => void;

let version = 0;
const listeners = new Set<Listener>();

/** Tell everything that shows a plan that it changed. */
export function announcePlanChanged(): void {
  version += 1;
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // One listener failing must never stop the others hearing it.
    }
  }
}

/** Run `fn` whenever the plan changes. Returns the unsubscribe. */
export function onPlanChanged(fn: Listener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getPlanVersion(): number {
  return version;
}

/** The plan-change counter. Put it in a screen's load dependencies so a purchase made anywhere reloads that screen. */
export function usePlanVersion(): number {
  return useSyncExternalStore(onPlanChanged, getPlanVersion, getPlanVersion);
}

/** Test seam. */
export function resetPlanChangeForTests(): void {
  version = 0;
  listeners.clear();
}
