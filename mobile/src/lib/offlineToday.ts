/**
 * Offline Today (app and web): the pure pieces behind "You are offline. Showing what we last loaded." plus "Last updated X ago".
 * The data itself is the per-user, versioned last-known Today in lib/todaySnapshot.ts (user-scoped key, purged on sign-out);
 * this module only decides how old a copy may be while offline, words its age, and holds the one "shown as of" stamp the
 * shared OfflineBanner reads. App twin: mobile/src/lib/offlineToday.ts; the app stamps it from the Today query's dataUpdatedAt (persisted react-query cache, 24h).
 */
import { registerAccountCacheReset } from "./accountCaches.ts";

/** Online a stored Today is only a placeholder (6h, see todaySnapshot.ts); offline it is the whole screen, so it may be older. */
export const OFFLINE_SNAPSHOT_MAX_AGE_MS = 3 * 24 * 60 * 60 * 1000;

export const OFFLINE_ACTIONS_PAUSED_TEXT = "Actions that need a connection are paused until you are back online.";

/** "Last updated just now", "Last updated 12 min ago", "Last updated 3 h ago", "Last updated 2 d ago". */
export function lastUpdatedText(atMs: number, nowMs: number = Date.now()): string {
  const minutes = Math.max(0, Math.floor((nowMs - atMs) / 60_000));
  if (minutes < 1) return "Last updated just now";
  if (minutes < 60) return `Last updated ${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `Last updated ${hours} h ago`;
  return `Last updated ${Math.floor(hours / 24)} d ago`;
}

let shownAt: number | null = null;
const listeners = new Set<() => void>();

/** The time (ms) of the Today data on screen: set when it was loaded or read from this device, null when none is shown. */
export function setTodayShownAt(at: number | null): void {
  if (shownAt === at) return;
  shownAt = at;
  for (const notify of [...listeners]) notify();
}

export function getTodayShownAt(): number | null {
  return shownAt;
}

export function subscribeTodayShownAt(notify: () => void): () => void {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

registerAccountCacheReset(() => setTodayShownAt(null));
