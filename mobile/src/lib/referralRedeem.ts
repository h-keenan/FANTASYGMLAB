/**
 * Redeeming a waiting invite code, one flow for web and app (byte-identical lib twin, imports nothing).
 *
 * The code is kept on the device until the SERVER says it is settled (POST /v1/referrals/redeem answers `settled: true`: credited
 * now or before, or a code that can never count). Anything else (a guest, no Sleeper league saved yet, a failed credit, no
 * connection) keeps it and the next try asks again. Called once when the session is a real account (not a guest) and a code is
 * waiting: on sign-in, at start, and after a league is saved. Two calls at the same moment share one request.
 */
export interface ReferralRedeemAnswer {
  settled?: boolean;
  status?: string;
}

export interface ReferralRedeemDeps {
  /** The stored code, or "". */
  getCode: () => string | Promise<string>;
  /** Forget the stored code. */
  clearCode: () => void | Promise<void>;
  /** POST /v1/referrals/redeem. May throw (offline): the code is kept. */
  redeem: (code: string) => Promise<ReferralRedeemAnswer>;
}

let inFlight: Promise<boolean> | null = null;

/** True when a code was settled (and cleared) by this call. `isGuest` skips the call: a guest never counts, so nothing is asked. */
export function redeemPendingReferral(deps: ReferralRedeemDeps, opts: { isGuest: boolean }): Promise<boolean> {
  if (opts.isGuest) return Promise.resolve(false);
  if (inFlight) return inFlight;
  const run = (async () => {
    try {
      const code = await deps.getCode();
      if (!code) return false;
      const answer = await deps.redeem(code);
      if (answer?.settled !== true) return false;
      // Only the code that was sent: a newer invite stored meanwhile is not thrown away with it.
      if ((await deps.getCode()) === code) await deps.clearCode();
      return true;
    } catch {
      return false;
    }
  })();
  inFlight = run.finally(() => {
    inFlight = null;
  });
  return inFlight;
}
