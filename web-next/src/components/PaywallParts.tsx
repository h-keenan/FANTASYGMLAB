"use client";

import Link from "next/link";

import type { BillingPlan } from "@/lib/api";
import { annualSavingsPercent, perMonthEquivalent } from "@/lib/paywallCopy";
import { planNote, savingBadge } from "@/lib/proPageView";

/** One selectable plan: radio row, blue selected edge, the real saving badge on annual (only when yearly is really cheaper). */
export function PlanOption({
  plan,
  monthlyPlan,
  selected,
  onSelect,
}: {
  plan: BillingPlan;
  monthlyPlan: BillingPlan | null;
  selected: boolean;
  onSelect: () => void;
}) {
  const isAnnual = plan.interval === "annual";
  const savings = isAnnual && monthlyPlan ? annualSavingsPercent(monthlyPlan.price, plan.price) : null;
  const perMonth = isAnnual ? perMonthEquivalent(plan.price) : null;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className="plan-option flex items-center gap-3 px-3 py-3 text-left w-full"
      style={{
        minHeight: "var(--touch-target-min)",
        borderRadius: "var(--radius-control)",
        border: `${selected ? 2 : 1}px solid ${selected ? "var(--color-accent)" : "var(--color-border-strong)"}`,
        background: "var(--color-surface-primary)",
      }}
    >
      <span
        aria-hidden="true"
        className="flex shrink-0 items-center justify-center"
        style={{
          width: 22,
          height: 22,
          borderRadius: 9999,
          border: `2px solid ${selected ? "var(--color-accent)" : "var(--color-text-muted)"}`,
        }}
      >
        {selected ? <span style={{ width: 10, height: 10, borderRadius: 9999, background: "var(--color-accent)" }} /> : null}
      </span>
      <span className="flex flex-col min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-x-2 text-base font-bold" style={{ color: "var(--color-text-primary)" }}>
          {plan.label}
          {savingBadge(savings) ? (
            <span className="text-sm font-semibold" style={{ color: "var(--color-success)" }}>{savingBadge(savings)}</span>
          ) : null}
        </span>
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {planNote(isAnnual, perMonth)}
        </span>
      </span>
      <span className="flex flex-col items-end shrink-0">
        <span className="text-base font-bold" style={{ color: "var(--color-text-primary)" }}>
          {plan.price}
        </span>
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {plan.cadence}
        </span>
      </span>
    </button>
  );
}

/** Terms / subscription terms / privacy, one line. */
export function PaywallLegalLinks() {
  const link = (href: string, label: string) => (
    <Link href={href} className="underline" style={{ color: "var(--color-text-muted)" }}>
      {label}
    </Link>
  );
  return (
    <p className="text-xs text-center m-0" style={{ color: "var(--color-text-muted)" }}>
      By continuing you agree to our {link("/legal/terms", "Terms")}, {link("/legal/subscription_terms", "Subscription Terms")} and{" "}
      {link("/legal/privacy", "Privacy Policy")}.
    </p>
  );
}
