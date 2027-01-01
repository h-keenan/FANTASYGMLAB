"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { Button } from "@/components/Button";
import { PaywallLegalLinks, PlanOption } from "@/components/PaywallParts";
import { ProUnlocks } from "@/components/ProPageGlass";
import { SectionTitle } from "@/components/ui/TitleKit";
import type { BillingPlan } from "@/lib/api";
import { PRO_PAGE_COPY } from "@/lib/proPageView";
import { FALLBACK_PREMIUM_COMPARISON } from "@/lib/premiumComparison";
import { SkeletonCard } from "@/components/Skeleton";
import { fetchPublicBillingPlans } from "@/lib/publicPricing";
import { LANDING_SIGNIN_PATH, rememberReturnPath } from "@/lib/landingEntry";
import { useRouter } from "@/lib/useAppRouter";
import { useRadioGroup } from "@/lib/useRadioGroup";

/**
 * Public pricing for a signed-out visitor who lands on /premium (shared
 * link, bookmark, search result). P0 UX audit, 2026-10-27: this page used
 * to `router.replace("/")` anyone without a session before they ever saw a
 * price -- there was no public pricing page anywhere on the site. Real
 * checkout still requires an account (Stripe Checkout needs a signed-in
 * customer to attach the subscription to), so the CTA here is "Create your
 * account," not a live Subscribe button; an already-signed-in visitor still
 * gets the full PremiumContent (plan cards with embedded checkout).
 *
 * storeCurrentPathForReturnAfterSignIn before the CTA covers the one real
 * case that matters here: an EXISTING account, signed out, that clicked a
 * /premium link and should land back on /premium after signing back in
 * (see LandingAuthIsland's existing-saved-leagues branch, which is the only
 * place this gets consumed). A brand-new signup goes through the normal
 * onboarding carousel -> paywall sequence regardless, which already shows
 * equivalent paid-plan content.
 */
export function PublicPricingContent() {
  const router = useRouter();
  // null = still loading. No fallback price exists: until the live plans arrive the page shows a neutral loading state,
  // and if they cannot be read it says so with a retry (never a number).
  const [plans, setPlans] = useState<BillingPlan[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    void fetchPublicBillingPlans(controller.signal).then((live) => {
      if (controller.signal.aborted) return;
      if (live) setPlans(live);
      else setFailed(true);
    });
    return () => controller.abort();
  }, [attempt]);

  // Pro plans only: Front Office is not sold here. Annual first (the better deal), selected by default.
  const proPlans = (plans ?? []).filter((p) => p.tier === "pro").sort((a, b) => Number(b.interval === "annual") - Number(a.interval === "annual"));
  const [selected, setSelected] = useState<string | null>(null);
  const active = proPlans.find((p) => p.interval === selected) ?? proPlans[0] ?? null;
  const monthly = proPlans.find((p) => p.interval === "monthly") ?? null;
  const radios = useRadioGroup(proPlans.findIndex((p) => p.interval === active?.interval));

  const createAccount = () => {
    rememberReturnPath();
    router.push(LANDING_SIGNIN_PATH);
  };

  return (
    <main className="page-shell page-shell-app premium-page">
      <div className="premium-columns">
        <ProUnlocks rows={FALLBACK_PREMIUM_COMPARISON} />
        <section className="flex flex-col gap-3 max-lg:contents" aria-labelledby="plans-heading">
          <SectionTitle id="plans-heading">{PRO_PAGE_COPY.planTitle}</SectionTitle>
          {plans === null && !failed ? <SkeletonCard lines={2} /> : null}
          {failed && plans === null ? (
            <div role="alert" className="flex flex-col gap-2">
              <p className="text-sm m-0" style={{ color: "var(--color-text-secondary)" }}>
                Plans could not load. Check your connection and try again.
              </p>
              <Button
                variant="secondary"
                onClick={() => {
                  setFailed(false);
                  setAttempt((n) => n + 1);
                }}
              >
                Try again
              </Button>
            </div>
          ) : null}
          <div {...radios.group} aria-label="Billing period" className="flex flex-col gap-2">
            {proPlans.map((plan, planIndex) => (
              <PlanOption
                key={`${plan.tier}-${plan.interval}`}
                plan={plan}
                monthlyPlan={monthly}
                selected={active?.interval === plan.interval}
                onSelect={() => setSelected(plan.interval)}
                radio={radios.item(planIndex)}
              />
            ))}
          </div>
          <div className="premium-cta-sticky flex flex-col gap-2">
            {active ? (
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-bold">Pro {active.label}</span>
                <span style={{ color: "var(--color-text-primary)", font: "var(--type-primary-metric)" }}>
                  {active.price}{" "}
                  <span className="text-xs font-normal" style={{ color: "var(--color-text-muted)" }}>
                    {active.cadence}
                  </span>
                </span>
              </div>
            ) : null}
            <Button variant="primary" type="button" onClick={createAccount} fullWidth>
              Create your account
            </Button>
            <p className="text-xs text-center m-0" style={{ color: "var(--color-text-muted)" }}>
              Cancel anytime. Already have an account?{" "}
              <Link href={LANDING_SIGNIN_PATH} onClick={() => rememberReturnPath()} className="underline tap-link" style={{ color: "var(--color-text-secondary)" }}>
                Sign in
              </Link>
              .
            </p>
          </div>
        </section>
      </div>
      <PaywallLegalLinks />
    </main>
  );
}
