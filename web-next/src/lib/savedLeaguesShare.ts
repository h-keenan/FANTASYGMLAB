/**
 * Short-lived sharing of the signed-in user's saved-leagues read (lib/useSavedLeagues.ts). The two headers (the wide bar mounts
 * first, the phone shell takes over once the shell nav resolves) used to each send their own request a moment apart on every
 * league page. Kept free of the Supabase client so test setup can reset it without loading that module.
 */
import { accountEpoch, registerAccountCacheReset } from "./accountCaches";

export const SAVED_LEAGUES_REUSE_MS = 5_000;

let shared: { at: number; promise: Promise<unknown> } | null = null;

/** Runs `load` unless a read started within SAVED_LEAGUES_REUSE_MS can be reused (`fresh` forces a new one). A failed read is never kept. */
export function shareSavedLeaguesRead<T>(load: () => Promise<T>, fresh: boolean): Promise<T> {
  if (!fresh && shared && Date.now() - shared.at < SAVED_LEAGUES_REUSE_MS) return shared.promise as Promise<T>;
  // An answer for an account that has since left is never handed on (it rejects, and the caller reads again for the new account).
  const epoch = accountEpoch();
  const promise = load().then((rows) => {
    if (epoch !== accountEpoch()) throw new Error("account changed");
    return rows;
  });
  const entry = { at: Date.now(), promise };
  shared = entry;
  promise.catch(() => {
    if (shared === entry) shared = null;
  });
  return promise;
}

/** Forget the shared read: Registered with the account caches, so it runs when the signed-in account changes (the rows belong to one user); tests too. */
export function resetSavedLeaguesCache(): void {
  shared = null;
}

registerAccountCacheReset(resetSavedLeaguesCache);
