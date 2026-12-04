"use client";

import Link from "next/link";

import { PremiumComparison } from "@/components/PremiumComparison";
import { ToneBadge } from "@/components/ToneBadge";
import type { BillingPlan } from "@/lib/api";
import {
  PAYWALL_BEST_VALUE,
  PAYWALL_COMPARISON_TITLE,
  PAYWALL_PREVIEW_TITLE,
  annualSavingsPercent,
  perMonthEquivalent,
  proPreviewRows,
} from "@/lib/paywallCopy";
import type { PremiumComparisonRow } from "@/lib/premiumComparison";

/**
 * Hero product preview: a glass "what Pro unlocks" card built from the server's
 * own Today / Trade Hub / Waiver rows (Free limit on the left, Pro on the right),
 * so it shows the real product gap and never an invented number.
 */
export function ProPreview({ rows }: { rows: PremiumComparisonRow[] }) {
  const items = proPreviewRows(rows);
  if (items.length === 0) return null;
  return (
    <div
      className="glass-surface p-4 flex flex-col gap-2"
      data-testid="pro-preview"
      style={{ borderColor: "color-mix(in srgb, var(--color-premium) 45%, transparent)" }}
    >
      <span className="text-xs font-bold uppercase" style={{ color: "var(--color-premium)", letterSpacing: "var(--letter-spacing-badge)" }}>
        {PAYWALL_PREVIEW_TITLE}
      </span>
      <ul className="flex flex-col gap-2 m-0 p-0" style={{ listStyle: "none" }}>
        {items.map((row) => (
          <li
            key={row.key}
            className="flex items-center justify-between gap-3 px-3 py-2"
            style={{
              background: "color-mix(in srgb, var(--color-text-primary) 7%, transparent)",
              border: "1px solid var(--color-border)",
              borderRadius: "var(--radius-md, 14px)",
            }}
          >
            <span className="flex flex-col min-w-0">
              <span className="text-sm font-bold">{row.label}</span>
              <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                Free: {row.free}
              </span>
            </span>
            <span className="text-sm font-extrabold text-right" style={{ color: "var(--color-premium)" }}>
              {row.pro}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The full Free-vs-Pro table, always visible (a glass card, Pro column in gold). */
export function ComparisonCard({ rows }: { rows: PremiumComparisonRow[] }) {
  return (
    <section className="glass-surface p-4 flex flex-col gap-2 max-lg:order-last" aria-label={PAYWALL_COMPARISON_TITLE} data-testid="pro-comparison">
      <h2 className="text-base font-bold m-0">Free vs Pro</h2>
      <PremiumComparison rows={rows} />
    </section>
  );
}

/** One selectable plan: radio card, gold selected state, "Best value" + real saving on annual. */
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
      className="glass-surface plan-option flex items-center gap-3 p-3 text-left w-full"
      style={{
        minHeight: "var(--touch-target-min)",
        borderWidth: 2,
        borderStyle: "solid",
        borderColor: selected ? "var(--color-premium)" : "var(--color-border)",
        background: selected ? "color-mix(in srgb, var(--color-premium) 10%, transparent)" : undefined,
        boxShadow: selected ? "0 0 24px var(--color-premium-glow-soft)" : undefined,
      }}
    >
      <span
        aria-hidden="true"
        className="shrink-0"
        style={{
          width: 20,
          height: 20,
          borderRadius: 9999,
          border: `2px solid ${selected ? "var(--color-premium)" : "var(--color-text-muted)"}`,
          background: selected ? "radial-gradient(var(--color-premium) 45%, transparent 50%)" : "transparent",
        }}
      />
      <span className="flex flex-col min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 text-base font-bold">
          {plan.label}
          {isAnnual ? (
            <ToneBadge label={savings ? `${PAYWALL_BEST_VALUE} · Save ${savings}%` : PAYWALL_BEST_VALUE} color="var(--color-premium)" />
          ) : null}
        </span>
        {perMonth ? (
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            About {perMonth}/month, billed yearly
          </span>
        ) : (
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            Cancel anytime
          </span>
        )}
      </span>
      <span className="flex flex-col items-end shrink-0">
        <span className="text-base font-extrabold" style={{ color: "var(--color-premium)" }}>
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
