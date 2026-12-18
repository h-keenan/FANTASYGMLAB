// Today's swipe-left-to-dismiss, the shared rules (web + mobile twin, byte-identical).
// Dismissals live in this module's memory only, per league: nothing is written to localStorage, sessionStorage,
// AsyncStorage, cookies or the server, so a reload or an app relaunch brings every module back. The platform layers own
// the gesture and the animation; this file owns which modules are hidden, the counts and the swipe decision.
import { SWIPE_COMMIT_DISTANCE, SWIPE_FLICK_MIN_DISTANCE, SWIPE_FLICK_VELOCITY, lockSwipeAxis } from "./swipeTabs.ts";

/** The dismissable Today modules (the page header, footer pill, GM orb and league switcher are never in this list). */
export const TODAY_MODULE_IDS = ["hero", "matchup", "also", "allclear", "beginner", "deadline"] as const;
export type TodayModuleId = (typeof TODAY_MODULE_IDS)[number];

export const TODAY_DISMISS_COPY = {
  action: "Dismiss",
  restore: (n: number): string => `Show ${n} dismissed`,
} as const;

const NONE: readonly string[] = Object.freeze([]);
const hidden = new Map<string, readonly string[]>();
const listeners = new Set<() => void>();

function emit(): void {
  listeners.forEach((fn) => fn());
}

/** Dismissed module ids for a league. The same array instance until it changes (safe as a useSyncExternalStore snapshot). */
export function dismissedIds(leagueId: string): readonly string[] {
  return hidden.get(leagueId) ?? NONE;
}

export function isDismissed(leagueId: string, id: string): boolean {
  return dismissedIds(leagueId).includes(id);
}

export function dismissedCount(leagueId: string): number {
  return dismissedIds(leagueId).length;
}

export function dismissModule(leagueId: string, id: string): void {
  if (isDismissed(leagueId, id)) return;
  hidden.set(leagueId, Object.freeze([...dismissedIds(leagueId), id]));
  emit();
}

/** Bring every dismissed module for this league back. */
export function restoreDismissed(leagueId: string): void {
  if (!hidden.has(leagueId)) return;
  hidden.delete(leagueId);
  emit();
}

export function subscribeDismissed(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Test reset: forget everything (what a reload does). */
export function resetDismissedForTests(): void {
  hidden.clear();
  emit();
}

/** The "Show N dismissed" line, or null when nothing is dismissed. */
export function restoreLabel(count: number): string | null {
  return count > 0 ? TODAY_DISMISS_COPY.restore(count) : null;
}

/** How far a module follows the finger: left only, never right of rest. */
export function dismissDrag(dx: number): number {
  return Math.min(0, dx);
}

/**
 * Does a finished gesture dismiss? Only a clearly horizontal swipe to the LEFT: far enough, or a quick flick.
 * `velocityX` is px/ms, signed like dx.
 */
export function decideDismiss(dx: number, dy: number, velocityX: number): boolean {
  if (dx >= 0 || lockSwipeAxis(dx, dy) !== "horizontal") return false;
  const far = -dx >= SWIPE_COMMIT_DISTANCE;
  const flick = -velocityX >= SWIPE_FLICK_VELOCITY && -dx >= SWIPE_FLICK_MIN_DISTANCE;
  return far || flick;
}
