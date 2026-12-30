/**
 * Whether a missing session really means "signed out", one rule for web and app (byte-identical lib twin; pure, no imports).
 *
 * The auth client answers "no session" in two very different cases: the person is signed out, or the saved sign-in could not be
 * renewed right now (offline, the auth service is slow, the page is running while a new release goes out). In the second case the
 * client keeps the saved sign-in and tries again by itself, and it deletes the saved copy only when the sign-in is really over.
 * So the saved copy decides: while it is there, the person stays signed in, and a request that needs a fresh token says "check
 * your connection" instead of every page sending them to the sign-in screen.
 */

export interface StoredSessionShape {
  access_token: string;
  refresh_token: string;
  user: { id: string };
}

/** The saved sign-in, or null when there is none or it is not usable. */
export function parseStoredSession<T extends StoredSessionShape>(raw: string | null | undefined): T | null {
  if (!raw) return null;
  try {
    const stored = JSON.parse(raw) as Partial<StoredSessionShape> | null;
    if (!stored || !stored.access_token || !stored.refresh_token || !stored.user?.id) return null;
    return stored as T;
  } catch {
    return null;
  }
}

/** The session to go on with after a lookup or an auth event. Only a real SIGNED_OUT, or no saved sign-in, signs anyone out. */
export function sessionToKeep<T>(input: { event: string | null; found: T | null; stored: T | null }): T | null {
  if (input.found) return input.found;
  if (input.event === "SIGNED_OUT") return null;
  return input.stored;
}
