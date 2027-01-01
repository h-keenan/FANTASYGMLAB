"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";

import { Button, ButtonLink } from "@/components/Button";
import { SkeletonCard } from "@/components/Skeleton";
import { api, type BillingPlan } from "@/lib/api";
import {
  PLANS_BEST_VALUE,
  PLANS_CONTINUE_FREE,
  PLANS_FREE_TITLE,
  PLANS_LOAD_ERROR,
  PLANS_PRO_TITLE,
  PLANS_RETRY_LABEL,
  PLANS_SUBSCRIBE_CTA,
} from "@/lib/onboardingFlow";
import { FALLBACK_PREMIUM_COMPARISON, normalizePremiumComparison, type PremiumComparisonRow } from "@/lib/premiumComparison";
import { fetchPublicBillingPlans } from "@/lib/publicPricing";
import { priceWithCadence } from "@/lib/trialCopy";
import { useRadioGroup } from "@/lib/useRadioGroup";

type Status = "loading" | "ready" | "failed";

/** The one line under the web Subscribe button: price and renewal, no trial (web has no free trial). */
export function planTermsLine(plan: Pick<BillingPlan, "price" | "cadence">): string {
  return `${priceWithCadence(plan)}. Renews automatically until you cancel. Cancel anytime.`;
}

/**
 * The onboarding plans step (web). Free next to Pro (the server's `premium_comparison` rows), then ONLY the Pro plans
 * the billing function really returns, with their real prices. Web has NO free trial, so there is no trial wording and the
 * button says Subscribe. If the plans cannot load, Free stays usable with a Try again button and no invented price.
 * Front Office is not offered here: it is only sold from the Pro page after sign-in (and only if the server lists it).
 * Subscribing opens the existing /premium checkout; skipping never blocks.
 */
export function OnboardingPlans({ onContinue, onLeave }: { onContinue: () => void; onLeave: () => void }) {
  const [status, setStatus] = useState<Status>("loading");
  const [plans, setPlans] = useState<BillingPlan[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [rows, setRows] = useState<PremiumComparisonRow[]>(FALLBACK_PREMIUM_COMPARISON);
  const mounted = useRef(true);

  const load = useCallback(async () => {
    const live = await fetchPublicBillingPlans();
    if (!mounted.current) return;
    const pro = (live ?? []).filter((p) => p.tier === "pro").sort((a, b) => Number(b.interval === "annual") - Number(a.interval === "annual"));
    setPlans(pro);
    setSelected((cur) => cur ?? pro[0]?.interval ?? null);
    setStatus(pro.length > 0 ? "ready" : "failed");
    try {
      const me = await api.getMe();
      if (mounted.current) setRows(normalizePremiumComparison(me.premium_comparison));
    } catch {
      // Keep the static rows (they equal the server's output).
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one fetch on mount; state is set after the await
    void load();
    return () => {
      mounted.current = false;
    };
  }, [load]);

  const active = plans.find((p) => p.interval === selected) ?? plans[0] ?? null;
  const radios = useRadioGroup(active ? plans.findIndex((p) => p.interval === active.interval) : -1);

  return (
    <div className="onboarding-plans" data-testid="onboarding-plans">
      <div className="onboarding-glass onboarding-plan-table" role="table" aria-label="Free and Pro">
        <div className="onboarding-plan-row onboarding-plan-head" role="row">
          <span role="columnheader" />
          <span role="columnheader">{PLANS_FREE_TITLE}</span>
          <span role="columnheader" className="onboarding-plan-pro">
            {PLANS_PRO_TITLE}
          </span>
        </div>
        {rows.map((row) => (
          <div key={row.key} className="onboarding-plan-row" role="row">
            <span role="rowheader" className="onboarding-plan-label">
              {row.label}
            </span>
            <span role="cell">{row.free}</span>
            <span role="cell" className="onboarding-plan-pro">
              {row.pro}
            </span>
          </div>
        ))}
      </div>

      {status === "loading" ? <SkeletonCard lines={2} /> : null}

      {status === "ready" ? (
        <div {...radios.group} aria-label="Billing period" className="ob-list">
          {plans.map((plan, planIndex) => {
            const isSel = active?.interval === plan.interval;
            return (
              <button
                key={plan.interval}
                type="button"
                {...radios.item(planIndex)}
                onClick={() => setSelected(plan.interval)}
                className="ob-row"
              >
                <span className="ob-row-text">
                  <span className="ob-row-title">{plan.label}</span>
                  {plan.interval === "annual" ? <span className="ob-row-body">{PLANS_BEST_VALUE}</span> : null}
                </span>
                <span className="onboarding-plan-price">
                  {plan.price}
                  <small> {plan.cadence}</small>
                </span>
                <span className="ob-radio" data-on={isSel ? "true" : "false"} aria-hidden="true" />
              </button>
            );
          })}
        </div>
      ) : null}

      {status === "failed" ? (
        <div role="alert" className="onboarding-plan-failed">
          <p className="onboarding-body">{PLANS_LOAD_ERROR}</p>
          <Button variant="secondary" fullWidth onClick={() => {
              setStatus("loading");
              void load();
            }}>
            {PLANS_RETRY_LABEL}
          </Button>
        </div>
      ) : null}

      {status === "ready" && active ? (
        <>
          <ButtonLink href="/premium" variant="primary" fullWidth onClick={onLeave} data-testid="onboarding-plans-subscribe">
            {PLANS_SUBSCRIBE_CTA}
          </ButtonLink>
          <p className="onboarding-plan-terms" data-testid="onboarding-plans-terms">
            {planTermsLine(active)}
          </p>
          <Button variant="ghost" fullWidth onClick={onContinue}>
            {PLANS_CONTINUE_FREE}
          </Button>
        </>
      ) : (
        <Button variant="primary" fullWidth onClick={onContinue}>
          {PLANS_CONTINUE_FREE}
        </Button>
      )}

      <p className="onboarding-plan-terms">
        By subscribing you agree to the <Link href="/legal/terms">Terms</Link>, <Link href="/legal/subscription_terms">Subscription Terms</Link> and{" "}
        <Link href="/legal/privacy">Privacy Policy</Link>. Free needs no card.
      </p>
    </div>
  );
}
