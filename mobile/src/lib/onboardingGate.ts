/**
 * Has this ACCOUNT finished the intro tutorial? Pure (no react-native imports) so it runs under node --test.
 *
 * The flag is per account (`u:<userId>:fgl:onboarding-complete`), so a brand-new account on a phone where another
 * account already finished the tutorial still gets it. Before that, one device-wide flag was used. Accounts that
 * predate the change keep it: an account older than NEW_ACCOUNT_WINDOW_MS that finds the old device flag counts as
 * done. A brand-new account never inherits it.
 */
export const NEW_ACCOUNT_WINDOW_MS = 24 * 60 * 60 * 1000;

export interface OnboardingGateInput {
  /** This account's own flag ('1' when finished). */
  scoped: string | null;
  /** The old device-wide flag. */
  legacy: string | null;
  /** The account's creation time (ISO string) when known. */
  accountCreatedAt: string | null | undefined;
  now: number;
}

export function decideOnboardingComplete(input: OnboardingGateInput): boolean {
  if (input.scoped === '1') return true;
  if (input.legacy !== '1') return false;
  const created = input.accountCreatedAt ? Date.parse(input.accountCreatedAt) : NaN;
  // Unknown creation time: an existing install's flag wins (never trap a returning user in the tutorial).
  if (Number.isNaN(created)) return true;
  return input.now - created > NEW_ACCOUNT_WINDOW_MS;
}

/**
 * The "does this account already have saved leagues" check that skips the tutorial after a reinstall. It is a network read, and the
 * app waits on its answer before showing anything, so it gets a deadline: a bad connection must not leave the app on the loading screen.
 * (The client's own PostgREST timeout is 15s and does not cover a slow token refresh; this is shorter and covers both.)
 */
export const SAVED_LEAGUES_CHECK_MS = 8000;

export type SavedLeaguesCheck = 'has_leagues' | 'none' | 'unknown';

/** What a saved_leagues read told us. A failed or timed-out read is "unknown", never "none". */
export function interpretSavedLeaguesCheck(result: { data?: unknown; error?: unknown } | 'timeout'): SavedLeaguesCheck {
  if (result === 'timeout' || result.error) return 'unknown';
  if (!Array.isArray(result.data)) return 'unknown';
  return result.data.length > 0 ? 'has_leagues' : 'none';
}

/**
 * When the check could not be answered, which way to go for an account with no local flag. The two mistakes are not equal:
 * a brand-new account sent past the tutorial misses its only guided start, while a long-standing account sent through it is
 * asked to sit through something it has seen. So an account created inside the new-account window keeps the first run, and any
 * older account skips it (without saving the flag, so the next launch with a connection checks again).
 */
export function completeWhenLeagueCheckUnknown(accountCreatedAt: string | null | undefined, now: number): boolean {
  const created = accountCreatedAt ? Date.parse(accountCreatedAt) : NaN;
  if (Number.isNaN(created)) return true;
  return now - created > NEW_ACCOUNT_WINDOW_MS;
}

/** Resolves with the promise's value, or 'timeout' after `ms`. The timer is always cleared. */
export async function withinDeadline<T>(promise: PromiseLike<T>, ms: number): Promise<T | 'timeout'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      Promise.resolve(promise),
      new Promise<'timeout'>((resolve) => {
        timer = setTimeout(() => resolve('timeout'), ms);
      }),
    ]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
