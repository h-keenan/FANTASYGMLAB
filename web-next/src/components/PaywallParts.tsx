"use client";

import Link from "next/link";

import { ToneBadge } from "@/components/ToneBadge";
import type { BillingPlan } from "@/lib/api";
import { annualSavingsPercent, perMonthEquivalent } from "@/lib/paywallCopy";
import { planNote, savingBadge } from "@/lib/proPageView";

/** One selectable plan: radio card, gold selected state, the real saving badge on annual (only when yearly is really cheaper). */
export function PlanOption({
  plan,
  monthlyPlan,
  selected,
  onSelect,
  radio,
}: {
  plan: BillingPlan;
  monthlyPlan: BillingPlan | null;
  selected: boolean;
  onSelect: () => void;
  /** This plan's radio props from the group's useRadioGroup (role, aria-checked, one tab stop). */
  radio: { role: "radio"; "aria-checked": boolean; tabIndex: number };
}) {
  const isAnnual = plan.interval === "annual";
  const savings = isAnnual && monthlyPlan ? annualSavingsPercent(monthlyPlan.price, plan.price) : null;
  const perMonth = isAnnual ? perMonthEquivalent(plan.price) : null;
  return (
    <button
      type="button"
      {...radio}
      onClick={onSelect}
      className="glass-surface plan-option flex items-center gap-3 p-3 text-left w-full"
      style={{
        minHeight: "var(--touch-target-min)",
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: selected ? "var(--color-accent)" : "var(--color-border)",
        background: selected ? "color-mix(in srgb, var(--color-accent) 10%, transparent)" : undefined,
      }}
    >
      <span
        aria-hidden="true"
        className="shrink-0"
        style={{
          width: 20,
          height: 20,
          borderRadius: 9999,
          border: `2px solid ${selected ? "var(--color-accent)" : "var(--color-text-muted)"}`,
          background: selected ? "radial-gradient(var(--color-accent) 45%, transparent 50%)" : "transparent",
        }}
      />
      <span className="flex flex-col min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 text-base font-bold">
          {plan.label}
          {savingBadge(savings) ? <ToneBadge label={savingBadge(savings)} color="var(--color-accent)" /> : null}
        </span>
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {planNote(isAnnual, perMonth)}
        </span>
      </span>
      <span className="flex flex-col items-end shrink-0">
        <span className="text-base font-extrabold" style={{ color: "var(--color-text-primary)" }}>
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
