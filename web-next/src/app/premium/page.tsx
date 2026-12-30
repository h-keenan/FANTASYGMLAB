"use client";

import { useAuth } from "@/context/AuthContext";
import { api, type BillingPlansResponse, type MeResponse } from "@/lib/api";
import { planOf } from "@/lib/plan";
import { PremiumContent } from "@/components/PremiumContent";
import { PublicPricingContent } from "@/components/PublicPricingContent";
import { ErrorState } from "@/components/ErrorState";
import { loadData } from "@/lib/loadState";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { normalizePremiumComparison } from "@/lib/premiumComparison";
import { LoadingScreen } from "@/components/LoadingScreen";
import { toUserErrorMessage } from "@/lib/errorMessages";

// First real checkout surface in web-next — every other "Upgrade" link
// still points at Streamlit's `?page=premium` (see streamlitLink.ts), this
// is the page they're being migrated to point at instead. Unlike every
// league page, this has no [leagueId] segment (same reasoning as
// Portfolio) — a subscription applies to the account, not one league.
export default function PremiumPage() {
  const { session, loading: authLoading } = useAuth();

  const ready = !authLoading && Boolean(session);
  // Both reads are one load with its own Try again (no page reload).
  const load = useRefreshableLoad<{ me: MeResponse; plans: BillingPlansResponse }>(
    () => (ready ? Promise.all([api.getMe(), api.getBillingPlans()]).then(([me, plans]) => ({ me, plans })) : new Promise(() => {})),
    ready ? "pro" : "waiting",
    0,
    (err) => toUserErrorMessage(err, "Could not load Pro."),
  );
  const loaded = loadData(load.state);

  if (authLoading) {
    return <LoadingScreen label="Pro" layout="detail" />;
  }

  // P0 UX audit, 2026-10-27: this used to `router.replace("/")` a signed-out
  // visitor before they ever saw a price -- /premium had no public content
  // at all. Real checkout needs an account (Stripe Checkout attaches to a
  // signed-in customer), so this shows pricing and a "Create your account"
  // CTA instead of a live Subscribe button; see PublicPricingContent.
  if (!session) {
    return <PublicPricingContent />;
  }

  if (load.state.status === "loading") {
    return <LoadingScreen label="Pro" layout="detail" />;
  }

  if (load.state.status === "error" || !loaded) {
    return <ErrorState message={load.state.status === "error" ? load.state.message : "Could not load Pro."} onRetry={load.retry} />;
  }
  const { me, plans } = loaded;

  // A failed profile read is not a Free verdict: never offer a second checkout to someone who may already be Pro.
  const plan = planOf(me.user);
  if (plan === "unknown") {
    return <ErrorState message="We could not confirm your plan right now. Nothing about your subscription has changed." onRetry={load.retry} />;
  }

  return <PremiumContent entitlement={plan === "pro" ? "premium" : "free"} plans={plans.plans} publishableKey={plans.stripe_publishable_key} trialEndsAt={me.user.trial_ends_at} billingSource={me.user.billing_source} comparison={normalizePremiumComparison(me.premium_comparison)} />;
}
