"use client";

import { useState, type ReactNode } from "react";

import { FeatureIncludedGlyph, PlanTierGlyph } from "@/components/PremiumGlyph";
import { Button } from "@/components/Button";
import { Collapse } from "@/components/ui/Presence";
import { PRO_PAGE_COPY, haveRows, proGroups, type ProRowInput } from "@/lib/proPageView";

/**
 * The Pro page glass modules (twin of the app's PaywallScreen sections; every sentence, grouping and order comes
 * from lib/proPageView.ts). Free: ONE compact header folded into the first glass card (title, one line of copy, the
 * weekly rows with Free against Pro), the rest of what the server gates behind "Show more". Subscriber: the status
 * card and a "What you have" list. No prices or purchase logic live here.
 */

function Chevron({ open }: { open: boolean }) {
  return (
    <svg aria-hidden="true" width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" strokeLinejoin="round" className="shrink-0" style={{ transition: "transform var(--motion-base) var(--ease-out)", transform: open ? "rotate(180deg)" : "none" }}>
      <path d="m6 9 6 6 6-6" />
    </svg>
  );
}


/** One plain comparison row: what the feature is and the Free line on the left, what Pro gives on the right. Wraps, never clips. */
function CompareRow({ title, freeLine, proText }: { title: string; freeLine: string; proText: string }) {
  return (
    <li className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-3">
      <div className="flex min-w-0 flex-col gap-0.5" style={{ flex: "1 1 8rem" }}>
        <span className="text-body font-semibold" style={{ color: "var(--color-text-primary)" }}>{title}</span>
        <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{freeLine}</span>
      </div>
      <span className="text-body-sm font-semibold" style={{ color: "var(--color-accent)", flex: "0 1 auto", maxWidth: "100%" }}>{proText}</span>
    </li>
  );
}

/** Free pitch: the hero line and the weekly rows in one glass card; the other gated rows expand in place. */
export function ProUnlocks({ rows }: { rows: ProRowInput[] }) {
  const [open, setOpen] = useState(false);
  const groups = proGroups(rows);
  const weekly = groups.find((g) => g.key === "weekly");
  const more = groups.find((g) => g.key === "more");
  return (
    <section className="flex flex-col gap-4" aria-label={PRO_PAGE_COPY.unlocksTitle} data-testid="pro-preview">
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
          <div className="flex items-baseline justify-between gap-3 pb-1">
            <h2 className="m-0 text-body font-bold" style={{ color: "var(--color-text-primary)" }}>{weekly.title}</h2>
            <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{PRO_PAGE_COPY.unlocksHint}</span>
          </div>
          <ul className="plain-list">
            {weekly.rows.map((row) => (
              <CompareRow key={row.key} title={row.title} freeLine={row.freeLine} proText={row.proText} />
            ))}
          </ul>
        </div>
      ) : null}
      {more ? (
        <div className="flex flex-col" data-testid="pro-comparison">
          <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="flex w-full items-center justify-between gap-2 text-body-sm font-semibold" style={{ minHeight: "var(--touch-target-min)", color: "var(--color-accent)", cursor: "pointer" }}>
            <span>{open ? PRO_PAGE_COPY.moreHide : `${PRO_PAGE_COPY.moreShow}: ${more.title}`}</span>
            <Chevron open={open} />
          </button>
          <Collapse open={open}>
            <ul className="plain-list">
              {more.rows.map((row) => (
                <CompareRow key={row.key} title={row.title} freeLine={row.freeLine} proText={row.proText} />
              ))}
            </ul>
          </Collapse>
        </div>
      ) : null}
    </section>
  );
}

/** Subscriber status: the plan, a trial-end chip when there is a real one, and the one manage action. */
export function ProStatusCard({ sub, trialLabel, error, busy, onManage }: { sub: string; trialLabel: string; error: string | null; busy: boolean; onManage: () => void }) {
  return (
    <section className="flex flex-col gap-3" data-testid="pro-status">
      <div className="flex items-center gap-3">
        <span className="flex shrink-0 items-center justify-center" aria-hidden="true" style={{ color: "var(--color-accent)" }}>
          <PlanTierGlyph name="pro" size={28} />
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h1 className="m-0 font-bold" style={{ fontSize: "var(--text-title)", lineHeight: "var(--text-title--line-height)", color: "var(--color-text-primary)" }}>{PRO_PAGE_COPY.subscriberTitle}</h1>
          <p className="m-0 text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{sub}</p>
        </div>
      </div>
      {trialLabel ? (
        <p className="m-0 text-body-sm font-semibold" style={{ color: "var(--color-text-primary)" }}>
          {trialLabel}
        </p>
      ) : null}
      {error ? (
        <p role="alert" className="m-0 text-xs" style={{ color: "var(--color-warning)" }}>
          {error}
        </p>
      ) : null}
      <Button variant="primary" type="button" onClick={onManage} loading={busy} fullWidth>
        {busy ? "Opening…" : PRO_PAGE_COPY.manageWeb}
      </Button>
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
      <ul className="plain-list">
        {items.map((row) => (
          <li key={row.key} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-3">
            <span className="flex min-w-0 items-center gap-2 text-body font-semibold" style={{ color: "var(--color-text-primary)", flex: "1 1 8rem" }}>
              <span aria-hidden="true" className="flex shrink-0" style={{ color: "var(--color-success)" }}><FeatureIncludedGlyph size={18} /></span>
              {row.title}
            </span>
            <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{row.proText}</span>
          </li>
        ))}
      </ul>
      {footer}
    </section>
  );
}
