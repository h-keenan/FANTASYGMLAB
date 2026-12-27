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
