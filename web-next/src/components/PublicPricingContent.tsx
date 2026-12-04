"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/Button";
import { ComparisonCard, PaywallLegalLinks, PlanOption, ProPreview } from "@/components/PaywallParts";
import { SectionHeading } from "@/components/SectionHeading";
import type { BillingPlan } from "@/lib/api";
import { PAYWALL_HERO_TITLE } from "@/lib/paywallCopy";
import { FALLBACK_PREMIUM_COMPARISON } from "@/lib/premiumComparison";
import { FALLBACK_PUBLIC_PLANS, fetchPublicBillingPlans } from "@/lib/publicPricing";
import { storeCurrentPathForReturnAfterSignIn } from "@/lib/protectedRouteReturn";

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
  const [plans, setPlans] = useState<BillingPlan[]>(FALLBACK_PUBLIC_PLANS);

  useEffect(() => {
    const controller = new AbortController();
    void fetchPublicBillingPlans(controller.signal).then((live) => {
      if (live && !controller.signal.aborted) setPlans(live);
    });
    return () => controller.abort();
  }, []);

  // Pro plans only: Front Office is not sold here. Annual first (the better deal), selected by default.
  const proPlans = plans.filter((p) => p.tier === "pro").sort((a, b) => Number(b.interval === "annual") - Number(a.interval === "annual"));
  const [selected, setSelected] = useState<string | null>(null);
  const active = proPlans.find((p) => p.interval === selected) ?? proPlans[0] ?? null;
  const monthly = proPlans.find((p) => p.interval === "monthly") ?? null;

  const createAccount = () => {
    storeCurrentPathForReturnAfterSignIn();
    router.push("/");
  };

  return (
    <main className="page-shell page-shell-app premium-page">
      <header className="premium-hero">
        <div className="flex flex-col gap-2">
          <span className="text-xs font-bold uppercase" style={{ color: "var(--color-premium)", letterSpacing: "var(--letter-spacing-badge)" }}>
            Pro
          </span>
          <h1 style={{ font: "var(--font-page-title)" }}>{PAYWALL_HERO_TITLE}</h1>
          <p className="text-base m-0" style={{ color: "var(--color-text-secondary)" }}>
            Create a free account to get started: connect your league, look around, and upgrade to Pro whenever you&apos;re ready.
          </p>
        </div>
        <ProPreview rows={FALLBACK_PREMIUM_COMPARISON} />
      </header>

      <div className="premium-columns">
        <ComparisonCard rows={FALLBACK_PREMIUM_COMPARISON} />
        <section className="flex flex-col gap-3 max-lg:contents" aria-labelledby="plans-heading">
          <SectionHeading id="plans-heading">Plans</SectionHeading>
          <div role="radiogroup" aria-label="Billing period" className="flex flex-col gap-2">
            {proPlans.map((plan) => (
              <PlanOption
                key={`${plan.tier}-${plan.interval}`}
                plan={plan}
                monthlyPlan={monthly}
                selected={active?.interval === plan.interval}
                onSelect={() => setSelected(plan.interval)}
              />
            ))}
          </div>
          <div className="premium-cta-sticky flex flex-col gap-2">
            {active ? (
              <div className="flex items-baseline justify-between gap-2">
                <span className="text-sm font-bold">Pro {active.label}</span>
                <span style={{ color: "var(--color-premium)", font: "var(--type-primary-metric)" }}>
                  {active.price}{" "}
                  <span className="text-xs font-normal" style={{ color: "var(--color-text-muted)" }}>
                    {active.cadence}
                  </span>
                </span>
              </div>
            ) : null}
            <Button variant="premium" type="button" onClick={createAccount} fullWidth>
              Create your account
            </Button>
            <p className="text-xs text-center m-0" style={{ color: "var(--color-text-muted)" }}>
              Cancel anytime. Already have an account?{" "}
              <Link href="/" className="underline tap-link" style={{ color: "var(--color-text-secondary)" }}>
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
