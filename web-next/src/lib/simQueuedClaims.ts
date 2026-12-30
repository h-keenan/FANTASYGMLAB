import { useCallback, useEffect, useRef, useState } from 'react';

import type { SimWaiverClaim } from './simGame';

/**
 * The waiver claims queued this week, as the game's players read lists them (`queued_claims`). The server only used to send
 * claims in the answer to adding or canceling one, so a reopened game lost them. An older server does not send the key:
 * that is `null` ("unknown, keep what is on screen"), never an empty list ("no claims").
 */
export function simQueuedClaimsOf(body: unknown): SimWaiverClaim[] | null {
  const list = (body as { queued_claims?: unknown } | null | undefined)?.queued_claims;
  return Array.isArray(list) ? (list as SimWaiverClaim[]) : null;
}

/** The query that reads the claims cheaply: the same players read the Waivers tab uses, one row. */
export const SIM_QUEUED_CLAIMS_QUERY = 'status=available&page_size=1';

/**
 * The one source of truth for queued claims. `read` answers the players read; the claims are re-read when the game (`subject`)
 * or a `tick` (a week was played, undone or reset) changes. An answer that arrives after the person added or canceled a claim
 * (or after another read started) is dropped, so a late, out-of-order answer never undoes what they just did; a failed read
 * or an older server keeps what is on screen. The setter is for the answers to add / cancel and for optimistic rows.
 */
export function useSimQueuedClaims(
  read: (signal: AbortSignal) => Promise<unknown>,
  subject: string,
  tick: unknown,
): [SimWaiverClaim[], (next: SimWaiverClaim[]) => void] {
  const [claims, setClaimsState] = useState<SimWaiverClaim[]>([]);
  const edits = useRef(0);
  const latest = useRef(read);
  useEffect(() => {
    latest.current = read;
  });

  useEffect(() => {
    if (!subject) return undefined;
    const controller = new AbortController();
    const editsAtStart = edits.current;
    Promise.resolve()
      .then(() => latest.current(controller.signal))
      .then(
        (body) => {
          if (controller.signal.aborted || edits.current !== editsAtStart) return;
          const next = simQueuedClaimsOf(body);
          if (next) setClaimsState(next);
        },
        () => undefined,
      );
    return () => controller.abort();
  }, [subject, tick]);

  const setClaims = useCallback((next: SimWaiverClaim[]) => {
    edits.current += 1;
    setClaimsState(next);
  }, []);
  return [claims, setClaims];
}
