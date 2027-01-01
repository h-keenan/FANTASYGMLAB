/**
 * The first session read at app start, with a deadline (pure, no react-native imports: runs under node --test).
 *
 * The auth client can take long to answer on a bad connection (it may be renewing the token). The loading screen must never wait
 * for that: after the deadline the app goes on with the saved sign-in, exactly as it does for a failed read (lib/sessionLookup.ts),
 * and the answer that arrives later is handed back so the caller can take it over. Nobody is signed out because of the deadline.
 */
import { withinDeadline } from './onboardingGate.ts';
import { sessionToKeep } from './sessionLookup.ts';

/** How long the first session read may hold the loading screen. */
export const FIRST_SESSION_READ_MS = 6000;
/** The saved sign-in is a local read; it gets a short deadline of its own so nothing else can hold the screen either. */
export const STORED_SESSION_READ_MS = 2000;

export interface FirstSessionRead<S> {
  /** The session to start with (the saved sign-in when the read failed or was too slow), or null. */
  session: S | null;
  /** Set only when the deadline passed: resolves with the session the auth client finally answered with (null if none or failed). */
  late: Promise<S | null> | null;
}

export async function readFirstSession<S>(input: {
  getSession: () => PromiseLike<{ data: { session: S | null } }>;
  readStored: () => Promise<S | null>;
  deadlineMs?: number;
}): Promise<FirstSessionRead<S>> {
  const lookup: Promise<S | null> = Promise.resolve()
    .then(() => input.getSession())
    .then(
      (r) => r.data.session,
      () => null,
    );
  const first = await withinDeadline(lookup, input.deadlineMs ?? FIRST_SESSION_READ_MS);
  const timedOut = first === 'timeout';
  const found = timedOut ? null : first;
  let stored: S | null = null;
  if (!found) {
    const read = await withinDeadline(input.readStored().catch(() => null), STORED_SESSION_READ_MS);
    stored = read === 'timeout' ? null : read;
  }
  return { session: sessionToKeep({ event: null, found, stored }), late: timedOut ? lookup : null };
}
