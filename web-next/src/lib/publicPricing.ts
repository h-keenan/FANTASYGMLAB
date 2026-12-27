import type { BillingPlan } from "@/lib/api";
import { env } from "@/lib/env";
import { fetchPublicBillingBody } from "@/lib/publicBillingBody";

/**
 * Plans for a LOGGED-OUT visitor (P0 UX audit, 2026-10-27): /premium used to
 * `router.replace("/")` anyone without a session, so there was no public
 * pricing page at all. api.getBillingPlans() can't be reused here -- it's
 * `authorizedBillingRequest`, which 401s without a session -- but the
 * underlying Supabase Edge Function (supabase/functions/billing-plans) is
 * explicitly public (its own comment: "works without a session (landing
 * page)"), so it is called the same unauthenticated way here, keeping the
 * full plan list (label/price/cadence/features).
 *
 * Resolves to null on any failure, or when NEXT_PUBLIC_BILLING_BACKEND is
 * "fastapi" (that rollback route requires auth)
 * -- callers show a neutral loading state and a retry, never a number. There is NO fallback price: a price shown to a
 * visitor must come from the live plans.
 */
export async function fetchPublicBillingPlans(signal?: AbortSignal): Promise<BillingPlan[] | null> {
  if (process.env.NEXT_PUBLIC_BILLING_BACKEND === "fastapi") return null;
  const base = (env.supabaseUrl ?? "").replace(/\/+$/, "");
  const anonKey = env.supabaseAnonKey ?? "";
  if (!base || !anonKey) return null;
  if (signal?.aborted) return null;
  const body = await fetchPublicBillingBody(base, anonKey);
  if (!body || signal?.aborted || !Array.isArray(body.plans)) return null;
  const plans = body.plans.filter(
    (p): p is BillingPlan =>
      !!p &&
      typeof p === "object" &&
      typeof (p as BillingPlan).tier === "string" &&
      typeof (p as BillingPlan).interval === "string" &&
      typeof (p as BillingPlan).label === "string" &&
      typeof (p as BillingPlan).price === "string" &&
      typeof (p as BillingPlan).cadence === "string" &&
      Array.isArray((p as BillingPlan).features),
  );
  return plans.length > 0 ? plans : null;
}
