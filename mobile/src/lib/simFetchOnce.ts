/**
 * One read for several panels. Panels that sit on the same page and want the same answer (the Sim team hero and the league feed
 * both read the home payload, the player sheet's two history tabs both read the player's history) used to each send their own
 * request. Calls with the same key inside a short window share one in-flight / just-finished promise; a failed read is dropped
 * at once so a retry asks again. Pure: the clock is passed in.
 */
import { registerAccountCacheReset } from './accountCaches.ts';

const WINDOW_MS = 3000;
const MAX_ENTRIES = 40;

const entries = new Map<string, { at: number; promise: Promise<unknown> }>();

export function simFetchOnce<T>(key: string, load: () => Promise<T>, now: number = Date.now(), fresh = false): Promise<T> {
  const hit = fresh ? undefined : entries.get(key);
  if (hit && now - hit.at < WINDOW_MS) return hit.promise as Promise<T>;
  const promise = Promise.resolve().then(load);
  entries.set(key, { at: now, promise });
  promise.catch(() => {
    if (entries.get(key)?.promise === promise) entries.delete(key);
  });
  if (entries.size > MAX_ENTRIES) {
    const oldest = entries.keys().next().value;
    if (oldest !== undefined) entries.delete(oldest);
  }
  return promise;
}

/** Forget everything (tests; a sign-out). */
export function simFetchOnceReset(): void {
  entries.clear();
}

// Sign-out and account switch clear it through the one account purge.
registerAccountCacheReset(simFetchOnceReset);
