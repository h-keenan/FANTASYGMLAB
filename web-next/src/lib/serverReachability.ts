/**
 * "Can we reach our own server?" state, one definition for web and app (byte-identical lib twin): pure, no imports.
 * One failed request is a blip (a dropped connection, a tab waking up), so the full "can't reach FantasyDesk" screen only
 * appears after UNREACHABLE_AFTER_FAILURES transport failures in a row with no answer in between. Any answer from the server,
 * even an error status, proves it is reachable and clears the state. Timeouts are "slow", not "unreachable", and are never recorded.
 */

export const UNREACHABLE_AFTER_FAILURES = 3;
/** The screen checks again on its own this often (web and app). */
export const UNREACHABLE_RECHECK_MS = 30_000;

let failures = 0;
const listeners = new Set<() => void>();

export function isServerUnreachable(): boolean {
  return failures >= UNREACHABLE_AFTER_FAILURES;
}

/** Record one request outcome: `true` when the server answered at all, `false` when the request never reached it. */
export function recordServerOutcome(reachable: boolean): void {
  const before = isServerUnreachable();
  failures = reachable ? 0 : Math.min(failures + 1, UNREACHABLE_AFTER_FAILURES);
  if (before !== isServerUnreachable()) for (const notify of [...listeners]) notify();
}

export function subscribeServerReachability(notify: () => void): () => void {
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
  };
}

/** Test helper: back to the initial state. */
export function resetServerReachabilityForTests(): void {
  failures = 0;
  listeners.clear();
}
