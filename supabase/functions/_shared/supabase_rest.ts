// Supabase access via plain fetch (PostgREST + GoTrue). Uses the service-role
// key that the platform injects into every Edge Function; it never leaves the
// function runtime. `fetchFn` is injectable so tests never touch the network.

import { SupabaseConfig } from "./config.ts";
import { BillingStore, ProfilePayload } from "./stripe_events.ts";
import { HttpError, isObj, Json, st } from "./util.ts";

export type FetchFn = (input: string, init?: RequestInit) => Promise<Response>;

function serviceHeaders(cfg: SupabaseConfig, extra: Record<string, string> = {}): Record<string, string> {
  return {
    apikey: cfg.serviceRoleKey,
    Authorization: `Bearer ${cfg.serviceRoleKey}`,
    "Content-Type": "application/json",
    ...extra,
  };
}

async function errorMessage(res: Response): Promise<string> {
  try {
    const data = await res.json();
    if (isObj(data)) {
      for (const k of ["message", "hint", "details", "code"]) {
        const v = st(data[k]);
        if (v) return v;
      }
    }
  } catch { /* fall through */ }
  return "";
}

/** PATCH public.profiles for one user. Port of update_profile_entitlement's HTTP half. */
export function profilePatcher(
  cfg: SupabaseConfig,
  fetchFn: FetchFn,
  columnHint: { provider: string; columns: string[]; sqlFile: string },
) {
  return async (
    userId: string,
    payload: ProfilePayload,
    orderingParams: Record<string, string>,
  ): Promise<{ ok: boolean; error: string }> => {
    const url = (body: ProfilePayload) => {
      void body;
      const q = new URLSearchParams({ user_id: `eq.${userId}`, ...orderingParams });
      return `${cfg.url}/rest/v1/profiles?${q.toString()}`;
    };
    const patch = (body: ProfilePayload) =>
      fetchFn(url(body), {
        method: "PATCH",
        headers: serviceHeaders(cfg, { Prefer: "return=representation" }),
        body: JSON.stringify(body),
      });
    let res: Response;
    try {
      res = await patch(payload);
      if (res.status >= 400 && "trial_ends_at" in payload) {
        const msg = (await errorMessage(res.clone())).toLowerCase();
        if (msg.includes("trial_ends_at")) {
          // docs/supabase_free_trial.sql not applied: entitlement must still flow.
          const { trial_ends_at: _drop, ...rest } = payload;
          res = await patch(rest);
        }
      }
    } catch {
      return { ok: false, error: "Could not reach Supabase profiles table." };
    }
    if (res.status >= 400) {
      const lowered = (await errorMessage(res)).toLowerCase();
      if (lowered.includes("column") && columnHint.columns.some((c) => lowered.includes(c))) {
        return {
          ok: false,
          error: `Supabase profiles billing columns are missing. Run ${columnHint.sqlFile} before enabling the ${columnHint.provider} webhook.`,
        };
      }
      return { ok: false, error: "Supabase entitlement update failed." };
    }
    // PATCH matches zero rows both when the ordering guard rejects a stale event
    // (row exists) and when the user has no profile row yet (e.g. a guest/anonymous
    // account that never created one). The second case must not be silently
    // "applied": create the row so the paid entitlement actually lands.
    try {
      const updated = await res.clone().json();
      if (Array.isArray(updated) && updated.length === 0) {
        const probe = await fetchFn(
          `${cfg.url}/rest/v1/profiles?${new URLSearchParams({ user_id: `eq.${userId}`, select: "user_id", limit: "1" })}`,
          { headers: serviceHeaders(cfg) },
        );
        const exists = probe.status === 200 ? await probe.json() : null;
        if (Array.isArray(exists) && exists.length === 0) {
          const insert = (body: ProfilePayload) =>
            fetchFn(`${cfg.url}/rest/v1/profiles?on_conflict=user_id`, {
              method: "POST",
              headers: serviceHeaders(cfg, { Prefer: "resolution=merge-duplicates,return=minimal" }),
              body: JSON.stringify({ user_id: userId, ...body }),
            });
          let ins = await insert(payload);
          if (ins.status >= 400 && "trial_ends_at" in payload) {
            // Same older-schema fallback as the PATCH above (docs/supabase_free_trial.sql not applied).
            const msg = (await errorMessage(ins.clone())).toLowerCase();
            if (msg.includes("trial_ends_at")) {
              const { trial_ends_at: _drop, ...rest } = payload;
              ins = await insert(rest);
            }
          }
          if (ins.status >= 400) {
            // The auth user no longer exists (self-service account deletion cancels the
            // Stripe subscription first, so its `subscription.deleted` webhook arrives
            // after the user is gone). Nothing to entitle: ack so Stripe stops retrying.
            const insMsg = (await errorMessage(ins.clone())).toLowerCase();
            if (ins.status === 409 || insMsg.includes("foreign key") || insMsg.includes("23503")) {
              return { ok: true, error: "" };
            }
            return { ok: false, error: "Supabase entitlement profile create failed." };
          }
        }
      }
    } catch { /* a non-JSON success body (older stubs) is treated as applied */ }
    return { ok: true, error: "" };
  };
}

/** Durable idempotency log: public.billing_webhook_events (docs/supabase_billing_edge.sql). */
export function eventLog(cfg: SupabaseConfig, fetchFn: FetchFn) {
  return {
    async eventSeen(provider: string, eventId: string): Promise<boolean> {
      const q = new URLSearchParams({
        provider: `eq.${provider}`,
        event_id: `eq.${eventId}`,
        select: "event_id",
        limit: "1",
      });
      const res = await fetchFn(`${cfg.url}/rest/v1/billing_webhook_events?${q}`, {
        headers: serviceHeaders(cfg),
      });
      if (res.status >= 400) throw new HttpError(500, "Could not read webhook event log.");
      const rows = await res.json();
      return Array.isArray(rows) && rows.length > 0;
    },
    async recordEvent(row: Json): Promise<void> {
      const res = await fetchFn(`${cfg.url}/rest/v1/billing_webhook_events?on_conflict=provider,event_id`, {
        method: "POST",
        headers: serviceHeaders(cfg, { Prefer: "resolution=ignore-duplicates,return=minimal" }),
        body: JSON.stringify(row),
      });
      // A failed log write must not fail the webhook: the profile update already
      // committed and its own ordering guard keeps replays harmless.
      if (res.status >= 400) console.error("billing_webhook_events insert failed", res.status);
    },
  };
}

export function stripeStore(cfg: SupabaseConfig, fetchFn: FetchFn): BillingStore {
  const log = eventLog(cfg, fetchFn);
  return {
    eventSeen: log.eventSeen,
    recordEvent: log.recordEvent,
    updateProfile: profilePatcher(cfg, fetchFn, {
      provider: "Stripe",
      sqlFile: "docs/supabase_stripe_billing.sql",
      columns: [
        "stripe_customer_id",
        "stripe_subscription_id",
        "stripe_subscription_status",
        "stripe_price_id",
        "premium_updated_at",
        "stripe_event_id",
        "stripe_event_created_at",
        "entitlement",
      ],
    }),
  };
}

// ---- user auth + profile reads for checkout / portal ----

export interface VerifiedUser {
  id: string;
  email: string;
  /** GoTrue `is_anonymous`: a guest session with no email/identity. */
  isAnonymous: boolean;
}

/** Verify the caller's Supabase JWT with GoTrue. Email comes from here, never from the request body. */
export async function verifyUserJwt(cfg: SupabaseConfig, fetchFn: FetchFn, authorization: string): Promise<VerifiedUser> {
  const m = /^Bearer\s+(.+)$/i.exec(st(authorization));
  if (!m) throw new HttpError(401, "Sign in to continue.");
  const res = await fetchFn(`${cfg.url}/auth/v1/user`, {
    headers: { apikey: cfg.anonKey || cfg.serviceRoleKey, Authorization: `Bearer ${m[1].trim()}` },
  });
  if (res.status !== 200) throw new HttpError(401, "Sign in to continue.");
  const user = await res.json();
  const id = isObj(user) ? st(user.id) : "";
  if (!id) throw new HttpError(401, "Sign in to continue.");
  return { id, email: isObj(user) ? st(user.email) : "", isAnonymous: isObj(user) && user.is_anonymous === true };
}

/** Billing-history columns for trial eligibility, progressively narrower for older schemas. Returns null if unreadable. */
const TRIAL_PROFILE_SELECTS = [
  "entitlement,stripe_customer_id,stripe_subscription_id,stripe_subscription_status,revenuecat_app_user_id,trial_ends_at",
  "entitlement,stripe_customer_id,stripe_subscription_id,stripe_subscription_status",
  "entitlement,stripe_customer_id,stripe_subscription_id",
];

export async function fetchBillingProfile(cfg: SupabaseConfig, fetchFn: FetchFn, userId: string): Promise<Json | null> {
  for (const select of TRIAL_PROFILE_SELECTS) {
    const q = new URLSearchParams({ user_id: `eq.${userId}`, select, limit: "1" });
    const res = await fetchFn(`${cfg.url}/rest/v1/profiles?${q}`, { headers: serviceHeaders(cfg) });
    if (res.status < 400) {
      const rows = await res.json();
      return Array.isArray(rows) && isObj(rows[0]) ? rows[0] : {};
    }
  }
  return null;
}

/** The plan columns a purchase sync needs; older schemas without the RevenueCat columns still answer with the plan. */
export async function fetchSyncProfile(cfg: SupabaseConfig, fetchFn: FetchFn, userId: string): Promise<Json | null> {
  for (const select of ["entitlement,stripe_subscription_status,revenuecat_environment", "entitlement,stripe_subscription_status", "entitlement"]) {
    const q = new URLSearchParams({ user_id: `eq.${userId}`, select, limit: "1" });
    const res = await fetchFn(`${cfg.url}/rest/v1/profiles?${q}`, { headers: serviceHeaders(cfg) });
    if (res.status < 400) {
      const rows = await res.json();
      return Array.isArray(rows) && isObj(rows[0]) ? rows[0] : {};
    }
  }
  return null;
}

export function revenueCatStore(cfg: SupabaseConfig, fetchFn: FetchFn): BillingStore {
  const log = eventLog(cfg, fetchFn);
  return {
    eventSeen: log.eventSeen,
    recordEvent: log.recordEvent,
    updateProfile: profilePatcher(cfg, fetchFn, {
      provider: "RevenueCat",
      sqlFile: "docs/supabase_revenuecat_billing.sql",
      columns: [
        "revenuecat_app_user_id",
        "revenuecat_event_id",
        "revenuecat_event_type",
        "revenuecat_environment",
        "revenuecat_event_created_at",
        "stripe_subscription_status",
        "premium_updated_at",
        "entitlement",
      ],
    }),
  };
}

/**
 * Anonymize everything that is kept but must stop identifying the user (referral links, analytics rows, feedback
 * context, billing-event user ids): public.anonymize_deleted_user (docs/supabase_account_deletion_2026_11.sql).
 * Best effort: returns false when the SQL has not been applied yet or the call fails.
 */
export async function anonymizeDeletedUser(
  cfg: SupabaseConfig,
  fetchFn: FetchFn,
  userId: string,
  refs: { analyticsHashes: string[]; feedbackHashes: string[] },
): Promise<boolean> {
  try {
    const res = await fetchFn(`${cfg.url}/rest/v1/rpc/anonymize_deleted_user`, {
      method: "POST",
      headers: serviceHeaders(cfg),
      body: JSON.stringify({ p_user_id: userId, p_analytics_hashes: refs.analyticsHashes, p_feedback_hashes: refs.feedbackHashes }),
    });
    return res.status < 400;
  } catch {
    return false;
  }
}

/** Mark the billing snapshot (written by the profiles delete trigger) as handled. Best effort. */
export async function markBillingHandled(
  cfg: SupabaseConfig,
  fetchFn: FetchFn,
  billingRef: string,
  state: { stripeCanceled: boolean; customerAnonymized: boolean },
): Promise<boolean> {
  try {
    const res = await fetchFn(`${cfg.url}/rest/v1/deleted_account_billing?user_ref=eq.${encodeURIComponent(billingRef)}`, {
      method: "PATCH",
      headers: serviceHeaders(cfg, { Prefer: "return=minimal" }),
      body: JSON.stringify({
        stripe_cancel_confirmed: state.stripeCanceled,
        stripe_customer_anonymized: state.customerAnonymized,
        handled_at: new Date().toISOString(),
      }),
    });
    return res.status < 400;
  } catch {
    return false;
  }
}

/** Remove the auth user (cascades to every app table). 404 = already deleted, which is success (idempotent retry). */
export async function deleteAuthUser(cfg: SupabaseConfig, fetchFn: FetchFn, userId: string): Promise<void> {
  const res = await fetchFn(`${cfg.url}/auth/v1/admin/users/${encodeURIComponent(userId)}`, {
    method: "DELETE",
    headers: serviceHeaders(cfg),
  });
  if (res.status >= 400 && res.status !== 404) throw new HttpError(502, "Could not delete the account. Please try again.");
}

/**
 * Tables with a user reference that does NOT cascade from auth.users: feedback_reports
 * (user_id is set null, so message/email would survive) and billing_webhook_events
 * (user_id is plain text). Deleted explicitly before the auth user. Best effort: a
 * failure here is logged and never blocks the deletion itself.
 */
export const NON_CASCADING_USER_TABLES = ["feedback_reports", "billing_webhook_events"] as const;

export async function deleteNonCascadingUserRows(cfg: SupabaseConfig, fetchFn: FetchFn, userId: string): Promise<string[]> {
  const failed: string[] = [];
  for (const table of NON_CASCADING_USER_TABLES) {
    try {
      const res = await fetchFn(`${cfg.url}/rest/v1/${table}?user_id=eq.${encodeURIComponent(userId)}`, {
        method: "DELETE",
        headers: serviceHeaders(cfg),
      });
      if (res.status >= 400) failed.push(table);
    } catch {
      failed.push(table);
    }
  }
  return failed;
}
