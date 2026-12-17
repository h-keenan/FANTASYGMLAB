"use client";

import Link from "next/link";

import { PremiumComparison } from "@/components/PremiumComparison";
import { ToneBadge } from "@/components/ToneBadge";
import { PhotoRow } from "@/components/ui/PhotoRow";
import type { BillingPlan } from "@/lib/api";
import {
  PAYWALL_BEST_VALUE,
  PAYWALL_COMPARISON_TITLE,
  PAYWALL_PREVIEW_NOTE,
  PAYWALL_PREVIEW_SAMPLES,
  PAYWALL_PREVIEW_TITLE,
  annualSavingsPercent,
  perMonthEquivalent,
  proPreviewRows,
} from "@/lib/paywallCopy";
import type { PremiumComparisonRow } from "@/lib/premiumComparison";

/**
 * Hero product preview: photo-led rows built from the server's own Today / Trade Hub / Waiver rows (Free limit under
 * the line, Pro on the right), so it shows the real product gap and never an invented number. The players are sample
 * placeholders (PAYWALL_PREVIEW_SAMPLES), labeled as such.
 */
export function ProPreview({ rows }: { rows: PremiumComparisonRow[] }) {
  const items = proPreviewRows(rows);
  if (items.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-testid="pro-preview">
      <div className="flex items-baseline justify-between gap-3">
        <h2 className="text-title-sm font-bold m-0" style={{ color: "var(--color-text-primary)" }}>
          {PAYWALL_PREVIEW_TITLE}
        </h2>
        <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
          Free, then Pro
        </span>
      </div>
      <ul className="glass-surface flex flex-col m-0 px-4 py-0" style={{ listStyle: "none" }}>
        {items.map((row, i) => {
          const sample = PAYWALL_PREVIEW_SAMPLES[row.key];
          const [first, second] = sample?.photos ?? [];
          return (
            <li key={row.key}>
              <PhotoRow
                title={row.label}
                sub={sample?.sub}
                subSecondary={`Free: ${row.free}`}
                photo={first ? { playerId: null, name: first.name, position: first.position } : undefined}
                extraPhoto={second ? { playerId: null, name: second.name, position: second.position } : undefined}
                trailingTag={{ label: row.pro, tone: "accent" }}
                last={i === items.length - 1}
              />
            </li>
          );
        })}
      </ul>
      <p className="text-caption m-0" style={{ color: "var(--color-text-secondary)" }}>
        {PAYWALL_PREVIEW_NOTE}
      </p>
    </div>
  );
}

/** The full Free-vs-Pro table, folded behind one "Compare plans" tap row (still in the DOM; a native details element). */
export function ComparisonCard({ rows }: { rows: PremiumComparisonRow[] }) {
  return (
    <section className="max-lg:order-last" aria-label={PAYWALL_COMPARISON_TITLE} data-testid="pro-comparison">
      <details className="glass-surface compare-details">
        <summary className="compare-summary flex items-center justify-between gap-3 p-4 text-title-sm font-bold" style={{ minHeight: "var(--touch-target-min)", cursor: "pointer" }}>
          {PAYWALL_COMPARISON_TITLE}
          <svg className="compare-chevron" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </summary>
        <div className="flex flex-col gap-2 px-4 pb-4">
          <h2 className="text-base font-bold m-0">Free vs Pro</h2>
          <PremiumComparison rows={rows} />
        </div>
      </details>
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
        <span className="text-base font-extrabold" style={{ color: "var(--color-success)" }}>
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
