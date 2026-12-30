/**
 * The one email sign-in sequence the app and the website share (web: SignInForm). One email step, then a password step with a
 * single Continue: sign in first; only when that fails, try to create the account; a "check your email" outcome when the new
 * account needs confirming. No pre-choice between "sign in" and "create account".
 */
export const PASSWORD_MIN_LENGTH = 6;
export const PASSWORD_HINT = 'New? Choose a password (6+). Have one? Enter it.';
export const EXISTING_ACCOUNT_MESSAGE = 'An account with this email already exists. Try signing in instead.';
export const WRONG_PASSWORD_MESSAGE = 'Incorrect password. Try again.';
/** Shown with the age question: the sign-in failed and it is not yet known whether the account exists. */
export const NO_MATCH_MESSAGE = 'That email and password did not match an account.';

/** Keyboard autofill and pasting add stray spaces; an email is never meaningful with them. */
export function normalizeEmail(email: string): string {
  return String(email ?? '').trim();
}

/** The auth client reports a lost connection as an ordinary error whose text is technical; the person gets this instead. */
export const AUTH_OFFLINE_MESSAGE = 'We could not reach the server. Check your connection and try again.';

export function isConnectionError(message: string): boolean {
  return /network request failed|failed to fetch|load failed|networkerror|timed? ?out|abort/i.test(message);
}

/** Any other auth error shown to a person (reset link, Google/Apple, new password): a lost connection reads in plain words. */
export function plainAuthError(message: string | null | undefined): string | null {
  if (message == null) return null;
  return isConnectionError(message) ? AUTH_OFFLINE_MESSAGE : message;
}

/** 'age-required': the sign-in failed, an account might have to be created, and the caller has not yet confirmed the person's age. */
export type EmailAuthOutcome = { kind: 'signed-in' } | { kind: 'check-email' } | { kind: 'age-required' } | { kind: 'error'; message: string };

export async function continueWithEmail(args: {
  email: string;
  password: string;
  signIn: (email: string, password: string) => Promise<{ error: string | null }>;
  signUp: (email: string, password: string) => Promise<{ error: string | null; signedIn?: boolean }>;
  /**
   * Asked once, only when the sign-in failed for a reason other than being offline and an account would be created next.
   * Return false when the person's age is not confirmed yet: nothing is created and the outcome is 'age-required' (the caller
   * asks, then calls again). Omit it where age is confirmed before the form (the app).
   */
  confirmAgeBeforeSignUp?: () => boolean | Promise<boolean>;
}): Promise<EmailAuthOutcome> {
  const email = normalizeEmail(args.email);
  const signedIn = await args.signIn(email, args.password);
  if (!signedIn.error) return { kind: 'signed-in' };
  // Offline says nothing about the account: never go on to create one.
  if (isConnectionError(signedIn.error)) return { kind: 'error', message: AUTH_OFFLINE_MESSAGE };
  // Either no account yet or a wrong password: the sign-up reply tells them apart (an "already exists" answer means the
  // earlier failure was the password).
  if (args.confirmAgeBeforeSignUp && !(await args.confirmAgeBeforeSignUp())) return { kind: 'age-required' };
  const created = await args.signUp(email, args.password);
  if (created.error) {
    if (isConnectionError(created.error)) return { kind: 'error', message: AUTH_OFFLINE_MESSAGE };
    return { kind: 'error', message: created.error.toLowerCase().includes('already exists') ? WRONG_PASSWORD_MESSAGE : created.error };
  }
  return created.signedIn === false ? { kind: 'check-email' } : { kind: 'signed-in' };
}
