/**
 * Pure pieces of "the store charged me, so unlock Pro" (build 69: "I bought Pro but it says I don't have entitlement").
 * Kept free of react-native so `node --test` covers them; lib/revenuecat.ts binds them to the SDK.
 *
 * The three failure modes this answers:
 *   1. The purchase was made before RevenueCat knew WHO was signed in (anonymous id), so no webhook could ever match it.
 *      `ensureIdentity` makes sure the SDK's user id is the signed-in user, retrying logIn, before a purchase or restore.
 *   2. The charge went through but the plan is still Free (webhook late, dropped, or a sandbox purchase in live mode).
 *      `shouldSyncPurchases` + `requestPurchaseSync` ask the server to re-read THIS user's entitlements itself.
 *   3. The paywall said "Purchase failed" for case 2. `unlockingMessage` / `stillLockedMessage` say what happened.
 */

export interface IdentityDeps {
  expected: string;
  getAppUserID: () => Promise<string>;
  logIn: (id: string) => Promise<unknown>;
  /** Tries including the first. */
  attempts?: number;
  wait?: (ms: number) => Promise<void>;
}

/** true once the SDK's user id equals `expected`. Never throws. */
export async function ensureIdentity(deps: IdentityDeps): Promise<boolean> {
  const attempts = deps.attempts ?? 3;
  const wait = deps.wait ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      if ((await deps.getAppUserID()) === deps.expected) return true;
      await deps.logIn(deps.expected);
      if ((await deps.getAppUserID()) === deps.expected) return true;
    } catch {
      // fall through to the next attempt
    }
    if (attempt < attempts) await wait(attempt * 600);
  }
  return false;
}

/** The store says Pro (or higher) while the server still says Free. Only then is a sync worth a request. */
export function shouldSyncPurchases(input: { storeTier: string; serverPlan: string | null | undefined }): boolean {
  const store = input.storeTier === 'pro' || input.storeTier === 'front_office';
  const server = (input.serverPlan ?? '').toLowerCase();
  return store && (server === 'free' || server === '');
}

export interface SyncOutcome {
  /** The server answered. */
  reached: boolean;
  /** The server now says Pro or higher. */
  isPro: boolean;
  reason: string;
}

export interface SyncDeps {
  supabaseUrl: string;
  anonKey: string;
  accessToken: string;
  fetchFn: (url: string, init: { method: string; headers: Record<string, string>; body: string }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;
}

/** POST /functions/v1/sync-purchases: the body is empty on purpose, the server uses the verified user from the token. */
export async function requestPurchaseSync(deps: SyncDeps): Promise<SyncOutcome> {
  try {
    const res = await deps.fetchFn(`${deps.supabaseUrl.replace(/\/+$/, '')}/functions/v1/sync-purchases`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${deps.accessToken}`, apikey: deps.anonKey, 'Content-Type': 'application/json' },
      body: '{}',
    });
    type Body = { is_pro?: unknown; reason?: unknown } | null;
    let body = null as Body;
    try {
      body = (await res.json()) as Body;
    } catch {
      body = null;
    }
    if (!res.ok) return { reached: false, isPro: false, reason: typeof body?.reason === 'string' ? body.reason : 'http_error' };
    return { reached: true, isPro: body?.is_pro === true, reason: typeof body?.reason === 'string' ? body.reason : '' };
  } catch {
    return { reached: false, isPro: false, reason: 'network' };
  }
}

/** Runs the sync, and once more after a pause when it could not be reached (cold function, bad cell signal). */
export async function syncWithRetry(run: () => Promise<SyncOutcome>, wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms))): Promise<SyncOutcome> {
  const first = await run();
  if (first.reached) return first;
  await wait(1500);
  return run();
}

export const UNLOCKING_MESSAGE = "Your purchase went through. We're unlocking Pro";
export const UNLOCKING_RETRY_LABEL = 'Check again';
export const STILL_LOCKED_MESSAGE =
  "Your purchase went through, but Pro is not unlocked on this account yet. Tap Restore purchases. If it stays locked, contact support and we'll sort it out.";
export const IDENTITY_FAILED_MESSAGE = "We couldn't link this purchase to your account. Check your connection and try again. You have not been charged.";

/** What the paywall tells the person when the charge went through but Pro is not active yet. */
export type PurchaseFollowUp = 'unlocked' | 'unlocking' | 'still_locked';

export function followUpAfterSync(outcome: SyncOutcome): PurchaseFollowUp {
  if (outcome.isPro) return 'unlocked';
  return outcome.reached ? 'still_locked' : 'unlocking';
}
