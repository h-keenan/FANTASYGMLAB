// "Sync my purchases": the signed-in user's own entitlement is re-read from RevenueCat on the server and written to
// their profile, for the case where the store charged them but no webhook has landed (yet, or ever: sandbox in live mode,
// a transfer between accounts). The client sends nothing but its JWT; who is asked about and what they are entitled
// to both come from the server. A failed read never downgrades anyone.

import { RevenueCatConfig, rcApiConfigured, rcExpectedEnvironment, rcSandboxUnlockAllowed } from "./config.ts";
import {
  buildRevenueCatPayload,
  environmentDecision,
  fetchActiveEntitlementLookupKeys,
  revenueCatOrderingParams,
} from "./revenuecat_events.ts";
import { BillingStore } from "./stripe_events.ts";
import { FetchFn } from "./supabase_rest.ts";
import { isObj, Json, st } from "./util.ts";

export interface SyncResult {
  ok: boolean;
  /** Plan the account has AFTER this call: "free" | "premium" | "front_office". */
  entitlement: string;
  /** This call moved the plan up. */
  changed: boolean;
  /** Machine-readable outcome, for the app's message. */
  reason:
    | "synced"
    | "already_current"
    | "no_active_entitlement"
    | "sandbox_not_allowed"
    | "environment_mismatch"
    | "environment_unknown"
    | "not_applied"
    | "read_failed"
    | "not_configured"
    | "profile_unreadable";
}

export type ProfileReader = (userId: string) => Promise<Json | null>;

const ACCESS_STATUSES = new Set(["active", "trialing", "in_grace_period", "grace_period", "billing_retry"]);

/**
 * Environments of the customer's subscriptions that currently give access: a set of "PRODUCTION" / "SANDBOX", or null
 * when RevenueCat could not say. (Assumption, not proven against the live API: v2 subscription objects carry
 * `environment` and `gives_access`/`status`. If that ever changes this returns null and a live deployment fails closed.)
 */
export async function fetchAccessEnvironments(
  appUserId: string,
  config: RevenueCatConfig,
  fetchFn: FetchFn,
): Promise<Set<string> | null> {
  const res = await fetchFn(
    `https://api.revenuecat.com/v2/projects/${config.projectId}/customers/${encodeURIComponent(st(appUserId))}/subscriptions`,
    { headers: { Authorization: `Bearer ${config.secretKey}` } },
  );
  if (res.status === 404) return new Set();
  if (res.status >= 400) return null;
  const data = await res.json();
  if (!isObj(data) || !Array.isArray(data.items)) return null;
  const out = new Set<string>();
  for (const item of data.items) {
    if (!isObj(item)) continue;
    const gives = item.gives_access === true || ACCESS_STATUSES.has(st(item.status).toLowerCase());
    const env = st(item.environment).toUpperCase();
    if (gives && (env === "PRODUCTION" || env === "SANDBOX")) out.add(env);
  }
  return out;
}

const plan = (profile: Json | null) => st(profile?.entitlement).toLowerCase() || "free";

export async function syncPurchases(
  userId: string,
  config: RevenueCatConfig,
  store: BillingStore,
  readProfile: ProfileReader,
  fetchFn: FetchFn,
  now: Date = new Date(),
): Promise<SyncResult> {
  const before = await readProfile(userId);
  if (before === null) return { ok: false, entitlement: "free", changed: false, reason: "profile_unreadable" };
  const current = plan(before);
  if (!rcApiConfigured(config)) return { ok: false, entitlement: current, changed: false, reason: "not_configured" };

  let active: Set<string>;
  try {
    active = await fetchActiveEntitlementLookupKeys(userId, config, fetchFn);
  } catch {
    return { ok: false, entitlement: current, changed: false, reason: "read_failed" };
  }
  const tier = active.has(config.frontOfficeEntitlementLookupKey)
    ? "front_office"
    : active.has(config.entitlementLookupKey)
    ? "premium"
    : "free";
  // This path only ever GRANTS. Taking Pro away stays with the webhooks, which carry ordering and the Stripe guard.
  if (tier === "free") return { ok: true, entitlement: current, changed: false, reason: "no_active_entitlement" };

  let environments: Set<string> | null = null;
  try {
    environments = await fetchAccessEnvironments(userId, config, fetchFn);
  } catch {
    environments = null;
  }
  // Production access wins: someone with both a real and a sandbox subscription is a real customer.
  const environment = environments?.has("PRODUCTION") ? "PRODUCTION" : environments?.has("SANDBOX") ? "SANDBOX" : "";
  if (!environment && rcExpectedEnvironment(config) === "PRODUCTION") {
    // Live mode and RevenueCat would not say where the purchase came from: never guess it is real.
    return { ok: false, entitlement: current, changed: false, reason: "environment_unknown" };
  }
  const resolved = environment || rcExpectedEnvironment(config);
  const decision = environmentDecision(resolved, config);
  if (decision === "mismatch") {
    return {
      ok: true,
      entitlement: current,
      changed: false,
      reason: resolved === "SANDBOX" && !rcSandboxUnlockAllowed(config) ? "sandbox_not_allowed" : "environment_mismatch",
    };
  }
  const sandbox = decision === "sandbox";

  const action: Record<string, string> = {
    event_id: `sync:${userId}:${now.getTime()}`,
    event_type: "SYNC_PURCHASES",
    user_id: userId,
    environment: resolved,
    entitlement: tier,
    event_created_ms: String(now.getTime()),
    reason: "sync",
  };
  const payload = buildRevenueCatPayload(action, now);
  const written = await store.updateProfile(userId, payload, revenueCatOrderingParams(payload, sandbox));
  if (!written.ok) return { ok: false, entitlement: current, changed: false, reason: "not_applied" };

  // The write can be refused by a guard (live Stripe, a production Pro, a newer webhook) without an error: report what is true now.
  const after = await readProfile(userId);
  const nowPlan = after === null ? current : plan(after);
  const granted = nowPlan !== "free";
  if (!granted) return { ok: true, entitlement: nowPlan, changed: false, reason: "not_applied" };
  return { ok: true, entitlement: nowPlan, changed: nowPlan !== current, reason: nowPlan !== current ? "synced" : "already_current" };
}

/** Best-effort fixed window per signed-in user, per function instance (the app also only calls on a mismatch). */
export function createSyncLimiter(max = 6, windowMs = 60_000) {
  const hits = new Map<string, number[]>();
  return (key: string, nowMs: number = Date.now()): boolean => {
    const recent = (hits.get(key) ?? []).filter((t) => nowMs - t < windowMs);
    if (recent.length >= max) {
      hits.set(key, recent);
      return false;
    }
    recent.push(nowMs);
    hits.set(key, recent);
    return true;
  };
}
