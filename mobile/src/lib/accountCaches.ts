/**
 * Registry of in-memory caches that hold account or league data (byte-identical lib twin, imports nothing).
 * A module that keeps module-level data fetched or typed for one account registers a reset here; the account purge calls
 * `resetAccountCaches()` (web: applySessionUser, app: purgeAccountStorage) when the user id changes, so nothing fetched for
 * user A can be served to user B in the same session. A guest account that is converted keeps its user id and is not reset.
 *
 * A read that was already in flight for the old account must not land after the switch: take `accountEpoch()` before the read
 * and drop the answer when `accountEpoch()` is no longer the same (or stop the read in the registered reset). Screens that read
 * on mount read again when the epoch changes (`subscribeAccountEpoch`).
 * Audit: docs/audits/2026-11-account-isolation.md.
 */
const resets = new Set<() => void>();
const epochListeners = new Set<() => void>();
let epoch = 0;

/** Registers a cache reset; returns an unregister function. */
export function registerAccountCacheReset(reset: () => void): () => void {
  resets.add(reset);
  return () => {
    resets.delete(reset);
  };
}

/** Counts the account switches so far. A read compares it before and after to know its answer is for an account that left. */
export function accountEpoch(): number {
  return epoch;
}

export function subscribeAccountEpoch(listener: () => void): () => void {
  epochListeners.add(listener);
  return () => {
    epochListeners.delete(listener);
  };
}

/** Runs every registered reset. A throwing reset never stops the others. */
export function resetAccountCaches(): void {
  epoch += 1;
  for (const reset of [...resets]) {
    try {
      reset();
    } catch {
      /* keep going */
    }
  }
  for (const listener of [...epochListeners]) {
    try {
      listener();
    } catch {
      /* keep going */
    }
  }
}
