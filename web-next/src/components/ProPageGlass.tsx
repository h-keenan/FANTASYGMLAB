"use client";

import { useState, type ReactNode } from "react";

import { FeatureIncludedGlyph, PlanTierGlyph } from "@/components/PremiumGlyph";
import { Button, ButtonLink } from "@/components/Button";
import { PhotoRow } from "@/components/ui/PhotoRow";
import { Collapse } from "@/components/ui/Presence";
import { PRO_PAGE_COPY, haveRows, moreRowsStartOpen, proGroups, type ProRowInput } from "@/lib/proPageView";
import { APPLE_SUBSCRIPTIONS_URL, BILLING_COPY, GOOGLE_SUBSCRIPTIONS_URL, manageBilling } from "@/lib/billingSource";

/**
 * The Pro page glass modules (twin of the app's PaywallScreen sections; every sentence, grouping and order comes
 * from lib/proPageView.ts). Free: ONE compact header folded into the first glass card (title, one line of copy, the
 * weekly rows with Free against Pro), the rest of what the server gates listed in full when it is short, otherwise behind "Show more". Subscriber: the status
 * card and a "What you have" list. No prices or purchase logic live here.
 */

function Chevron({ open }: { open: boolean }) {
  return (
    <svg aria-hidden="true" width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="shrink-0" style={{ transition: "transform var(--motion-base) var(--ease-out)", transform: open ? "rotate(180deg)" : "none" }}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}

/** Free pitch: the hero line and the weekly rows in one glass card; the other gated rows expand in place. */
export function ProUnlocks({ rows }: { rows: ProRowInput[] }) {
  const groups = proGroups(rows);
  const weekly = groups.find((g) => g.key === "weekly");
  const more = groups.find((g) => g.key === "more");
  // A long list folds behind "Show more" (closed until tapped); a short one is shown in full with no toggle at all.
  const [open, setOpen] = useState(false);
  return (
    <section className="glass-surface flex flex-col gap-2 p-4" aria-label={PRO_PAGE_COPY.unlocksTitle} data-testid="pro-preview">
      <div className="flex flex-col gap-1">
        <h1 className="m-0 font-bold" style={{ fontSize: "var(--text-title)", lineHeight: "var(--text-title--line-height)", letterSpacing: "-0.01em", color: "var(--color-text-primary)" }}>
          {PRO_PAGE_COPY.heroTitle}
        </h1>
        <p className="m-0 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
          {PRO_PAGE_COPY.heroSub}
        </p>
      </div>
      {weekly ? (
        <div className="flex flex-col">
          <div className="flex items-baseline justify-between gap-3 pt-1">
            <h2 className="m-0 text-body font-bold" style={{ color: "var(--color-text-primary)" }}>{weekly.title}</h2>
            <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{PRO_PAGE_COPY.unlocksHint}</span>
          </div>
          <ul className="m-0 flex flex-col p-0" style={{ listStyle: "none" }}>
            {weekly.rows.map((row, i) => (
              <li key={row.key}>
                <PhotoRow title={row.title} subSecondary={row.freeLine} trailingTag={{ label: row.proText, tone: "accent" }} last={i === weekly.rows.length - 1 && !more} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {more && moreRowsStartOpen(more) ? (
        // A short list is just more of the same list: no toggle to tap, no second heading.
        <div data-testid="pro-comparison">
          <ul className="m-0 flex flex-col p-0" style={{ listStyle: "none" }}>
            {more.rows.map((row, i) => (
              <li key={row.key}>
                <PhotoRow title={row.title} subSecondary={row.freeLine} trailingTag={{ label: row.proText, tone: "accent" }} last={i === more.rows.length - 1} />
              </li>
            ))}
          </ul>
        </div>
      ) : more ? (
        <div className="flex flex-col" data-testid="pro-comparison">
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex w-full items-center justify-between gap-2 text-body-sm font-semibold" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-accent)", cursor: "pointer" }}>
            <span>{open ? PRO_PAGE_COPY.moreHide : `${PRO_PAGE_COPY.moreShow}: ${more.title}`}</span>
            <Chevron open={open} />
          </button>
          <Collapse open={open}>
            <ul className="m-0 flex flex-col p-0" style={{ listStyle: "none" }}>
              {more.rows.map((row, i) => (
                <li key={row.key}>
                  <PhotoRow title={row.title} subSecondary={row.freeLine} trailingTag={{ label: row.proText, tone: "accent" }} last={i === more.rows.length - 1} />
                </li>
              ))}
            </ul>
          </Collapse>
        </div>
      ) : null}
    </section>
  );
}

/** Subscriber status: the plan, a trial-end chip when there is a real one, and the one manage action. */
export function ProStatusCard({ sub, trialLabel, error, busy, onManage, billingSource }: { sub: string; trialLabel: string; error: string | null; busy: boolean; onManage: () => void; billingSource?: unknown }) {
  const manage = manageBilling(billingSource, "web");
  return (
    <section className="glass-surface glass-surface--primary premium-glow-card flex flex-col gap-3 p-4" data-testid="pro-status">
      <div className="flex items-center gap-3">
        <span className="glass-nested flex shrink-0 items-center justify-center" aria-hidden="true" style={{ width: 44, height: 44, borderRadius: "var(--radius-pill)", color: "var(--color-premium)" }}>
          <PlanTierGlyph name="pro" size={22} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h1 className="m-0 font-bold" style={{ fontSize: "var(--text-title)", lineHeight: "var(--text-title--line-height)", color: "var(--color-text-primary)" }}>{PRO_PAGE_COPY.subscriberTitle}</h1>
          <p className="m-0 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{sub}</p>
        </div>
      </div>
      {trialLabel ? (
        <p className="m-0 self-start px-2.5 py-0.5 text-label font-semibold" style={{ color: "var(--color-premium)", borderRadius: "var(--radius-pill)", background: "color-mix(in srgb, var(--color-premium) 16%, transparent)" }}>
          {trialLabel}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>
          {error}
        </p>
      ) : null}
      {manage.action === "store_settings" ? (
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={APPLE_SUBSCRIPTIONS_URL} variant="primary" target="_blank" rel="noopener noreferrer">
            {BILLING_COPY.openAppStore}
          </ButtonLink>
          <ButtonLink href={GOOGLE_SUBSCRIPTIONS_URL} variant="primary" target="_blank" rel="noopener noreferrer">
            {BILLING_COPY.openGooglePlay}
          </ButtonLink>
        </div>
      ) : (
        <Button variant="primary" type="button" onClick={onManage} loading={busy} fullWidth>
          {busy ? "Opening…" : manage.label}
        </Button>
      )}
      {manage.note ? (
        <p className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }}>
          {manage.note}
        </p>
      ) : null}
    </section>
  );
}

/** Subscriber's "What you have": every row the server gates, Pro side only. */
export function ProHave({ rows, footer }: { rows: ProRowInput[]; footer?: ReactNode }) {
  const items = haveRows(rows);
  if (items.length === 0) return null;
  return (
    <section className="flex flex-col gap-2" aria-label={PRO_PAGE_COPY.haveTitle} data-testid="pro-have">
      <h2 className="m-0 font-bold" style={{ fontSize: "var(--text-title)", lineHeight: "var(--text-title--line-height)", color: "var(--color-text-primary)" }}>{PRO_PAGE_COPY.haveTitle}</h2>
      <ul className="glass-surface m-0 flex flex-col px-4 py-0" style={{ listStyle: "none" }}>
        {items.map((row, i) => (
          <li key={row.key}>
            <PhotoRow
              title={row.title}
              leading={<span aria-hidden="true" className="flex shrink-0" style={{ color: "var(--color-success)" }}><FeatureIncludedGlyph size={18} /></span>}
              trailingTag={{ label: row.proText, tone: "accent" }}
              last={i === items.length - 1}
            />
          </li>
        ))}
      </ul>
      {footer}
    </section>
  );
}
