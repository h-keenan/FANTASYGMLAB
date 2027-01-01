"use client";

import { planOf } from "@/lib/plan";
import { SectionTitle } from "@/components/ui/TitleKit";
import { useEffect, useState } from "react";

import { trackFeatureUse } from "@/lib/analytics";

import { useAuth } from "@/context/AuthContext";
import { TrialAccountGate, isAccountRequiredError } from "@/components/TrialAccountGate";
import { api, type BillingPlan } from "@/lib/api";
import { BILLING_COPY } from "@/lib/billingSource";
import { trialEndLabel } from "@/lib/trialCopy";
import dynamic from "next/dynamic";

// Stripe.js + react-stripe-js load only when a checkout is actually opened.
const EmbeddedCheckoutModal = dynamic(() => import("@/components/EmbeddedCheckoutModal").then((m) => m.EmbeddedCheckoutModal), {
  ssr: false,
});
import { Button } from "@/components/Button";
import { PaywallLegalLinks, PlanOption } from "@/components/PaywallParts";
import { ProHave, ProStatusCard, ProUnlocks } from "@/components/ProPageGlass";
import { HelpLink } from "@/components/HelpLink";
import { FALLBACK_PREMIUM_COMPARISON } from "@/lib/premiumComparison";
import { PAYWALL_TRIAL_REASSURANCE, perMonthEquivalent } from "@/lib/paywallCopy";
import { PRO_PAGE_COPY } from "@/lib/proPageView";
import type { PremiumComparisonRow } from "@/lib/premiumComparison";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { useRadioGroup } from "@/lib/useRadioGroup";

const TIER_LABELS: Record<BillingPlan["tier"], string> = {
  pro: "Pro",
  front_office: "Front Office",
};

/** The plans offered on this page. Front Office is not for sale, so it stays hidden even if the server lists it; add it here when it is. The app never shows it either. */
const TIERS_ON_SALE: ReadonlySet<BillingPlan["tier"]> = new Set<BillingPlan["tier"]>(["pro"]);

/**
 * One plan at a time: price, the per-month equivalent for yearly, a full-width
 * CTA, and the cancel reassurance (web has no free trial; an existing trial still shows its end date). All billing logic (checkout start,
 * guest gate, embedded modal) is unchanged from the old per-plan cards; only
 * the layout changed. Benefits live once above (ProHighlights), never repeated
 * per plan.
 */
export function PlanCheckout({
  plan,
  monthlyPlan,
  returnTo,
  publishableKey,
}: {
  plan: BillingPlan;
  /** The same tier's monthly plan, for the per-month equivalent and savings. */
  monthlyPlan?: BillingPlan | null;
  returnTo?: string;
  publishableKey: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [clientSecret, setClientSecret] = useState<string | null>(null);
  const { isGuest } = useAuth();
  // Also set when the server says account_required (stale/out-of-sync guest state).
  const [accountRequired, setAccountRequired] = useState(false);

  // Zach, 2026-10-19: "We need to try to embed stripe so theres not a
  // million redirectes" — mounts Stripe's own Checkout UI in place
  // (EmbeddedCheckoutModal) instead of leaving the app for
  // checkout.stripe.com. Stripe itself still navigates the page to
  // return_url once payment completes.
  const subscribe = async () => {
    setBusy(true);
    setError(null);
    trackFeatureUse("premium_cta_clicked", { dedupe: false, props: { tier: plan.tier, interval: plan.interval } });
    try {
      const result = await api.startBillingCheckout(plan.tier, plan.interval, returnTo, "embedded");
      if (!result.client_secret) throw new Error("Could not start checkout.");
      trackFeatureUse("checkout_started", { dedupe: false, props: { tier: plan.tier, interval: plan.interval } });
      setClientSecret(result.client_secret);
    } catch (err) {
      if (isAccountRequiredError(err)) {
        setAccountRequired(true);
        return;
      }
      setError(toUserErrorMessage(err, "Could not start checkout."));
    } finally {
      setBusy(false);
    }
  };

  const perMonth = plan.interval === "annual" ? perMonthEquivalent(plan.price) : null;

  return (
    <div className="plan-cta-bar flex flex-col gap-2" data-testid="plan-checkout">
      <div className="flex items-baseline justify-between gap-2" aria-live="polite">
        <span className="text-sm font-bold">
          {TIER_LABELS[plan.tier]} {plan.label}
        </span>
        <span style={{ color: "var(--color-text-primary)", font: "var(--type-primary-metric)" }}>
          {plan.price} <span className="text-xs font-normal" style={{ color: "var(--color-text-muted)" }}>{plan.cadence}</span>
          {perMonth ? <span className="sr-only"> About {perMonth} per month</span> : null}
        </span>
      </div>
      {error ? (
        <p role="alert" className="text-xs m-0" style={{ color: "var(--color-warning)" }}>
          {error}
        </p>
      ) : null}
      {isGuest || accountRequired ? (
        <TrialAccountGate onSignedIn={() => setAccountRequired(false)} />
      ) : (
        <Button variant="primary" type="button" onClick={subscribe} loading={busy} fullWidth>
          {busy ? "Starting checkout…" : "Subscribe"}
        </Button>
      )}
      <p className="text-xs text-center m-0" style={{ color: "var(--color-text-muted)" }}>
        {PAYWALL_TRIAL_REASSURANCE}
      </p>
      {clientSecret ? (
        <EmbeddedCheckoutModal clientSecret={clientSecret} publishableKey={publishableKey} onClose={() => setClientSecret(null)} />
      ) : null}
    </div>
  );
}

/** Plan selector for one tier (annual preselected, the better deal) with the purchase bar beneath it; sticky to the bottom on phones. */
function TierPlans({ plans, publishableKey }: { plans: BillingPlan[]; publishableKey: string }) {
  const monthly = plans.find((p) => p.interval === "monthly") ?? null;
  const annual = plans.find((p) => p.interval === "annual") ?? null;
  const [interval, setInterval] = useState<string>(annual ? "annual" : plans[0].interval);
  const active = plans.find((p) => p.interval === interval) ?? plans[0];
  // Annual first: it is the recommended plan.
  const ordered = [...plans].sort((a, b) => Number(b.interval === "annual") - Number(a.interval === "annual"));
  const radios = useRadioGroup(ordered.findIndex((p) => p.interval === active.interval));
  return (
    <div className="flex flex-col gap-3 max-lg:contents">
      {plans.length > 1 ? (
        <div {...radios.group} aria-label="Billing period" className="flex flex-col gap-2">
          {ordered.map((p, i) => (
            <PlanOption key={p.interval} plan={p} monthlyPlan={monthly} selected={p.interval === active.interval} onSelect={() => setInterval(p.interval)} radio={radios.item(i)} />
          ))}
        </div>
      ) : null}
      <div className="premium-cta-sticky">
        <PlanCheckout plan={active} monthlyPlan={monthly} publishableKey={publishableKey} />
      </div>
    </div>
  );
}

function ManageBilling({ trialEndsAt, billingSource }: { trialEndsAt?: string; billingSource?: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const openPortal = async () => {
    setBusy(true);
    setError(null);
    try {
      const result = await api.openBillingPortal();
      window.location.href = result.portal_url;
    } catch (err) {
      setBusy(false);
      setError(toUserErrorMessage(err, BILLING_COPY.portalError));
    }
  };

  return <ProStatusCard sub={PRO_PAGE_COPY.subscriberSubWeb} trialLabel={trialEndLabel(trialEndsAt)} error={error} busy={busy} onManage={openPortal} billingSource={billingSource} />;
}

export function PremiumContent({
  entitlement,
  plans,
  publishableKey,
  trialEndsAt,
  billingSource,
  comparison,
}: {
  /** From planOf(me.user): the page never renders this for an unreadable plan. */
  entitlement: "free" | "premium";
  plans: BillingPlan[];
  publishableKey: string;
  trialEndsAt?: string;
  /** me.user.billing_source: where the Pro plan is billed, so Manage goes to the right place. */
  billingSource?: string;
  comparison?: PremiumComparisonRow[];
}) {
  const isPro = planOf({ entitlement, profile_status: "ok" }) === "pro";
  useEffect(() => {
    trackFeatureUse("premium_viewed", { props: { tier: isPro ? "pro" : "free" } });
  }, [isPro]);
  const rows = comparison ?? FALLBACK_PREMIUM_COMPARISON;
  const tiers = Array.from(new Set(plans.map((p) => p.tier))).filter((tier) => TIERS_ON_SALE.has(tier));
  // A subscriber is never offered a second Pro checkout: only plans of OTHER tiers on sale stay purchasable (none today).
  const sellable = isPro ? tiers.filter((t) => t !== "pro") : tiers;
  return (
    <main className="page-shell page-shell-app premium-page">
      <div className="premium-columns">
        {isPro ? (
          <div className="flex flex-col gap-3">
            <ManageBilling trialEndsAt={trialEndsAt} billingSource={billingSource} />
            <ProHave rows={rows} />
          </div>
        ) : (
          <ProUnlocks rows={rows} />
        )}
        {sellable.length > 0 ? (
          <section className="flex flex-col gap-3 max-lg:contents" aria-labelledby="plans-heading">
            <SectionTitle id="plans-heading">{isPro ? "Other plans" : PRO_PAGE_COPY.planTitle}</SectionTitle>
            {sellable.map((tier) => (
              <TierPlans key={tier} plans={plans.filter((p) => p.tier === tier)} publishableKey={publishableKey} />
            ))}
          </section>
        ) : null}
      </div>
      <div className="flex flex-col gap-2 premium-footer">
        <PaywallLegalLinks />
        <div className="flex justify-center">
          <HelpLink context={{ topic: "premium_page" }} />
        </div>
      </div>
    </main>
  );
}
