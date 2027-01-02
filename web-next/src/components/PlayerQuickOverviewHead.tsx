"use client";

import type { ReactNode } from "react";

import { TapForWhy } from "@/components/ui/TapForWhy";
import { SkeletonBlock } from "@/components/Skeleton";
import type { UsageTrend } from "@/lib/api";
import { sentenceCase, usageTrendTone } from "@/lib/playerQuickViewPresentation";

/** The first thing in the Overview tab: one quiet line of up to three facts (tier, role, owner ...), then the notes. Everything else about him is under Profile. */
export function PlayerQuickOverviewHead({ facts, notes }: { facts: readonly string[]; notes: readonly string[] }) {
  if (facts.length === 0 && notes.length === 0) return null;
  return (
    <section className="pqv-ov-head" aria-label="Player facts" data-testid="pqv-ov-head">
      {facts.length > 0 ? (
        <p className="pqv-ov-line" data-testid="pqv-ov-line">
          {facts.join("\u00a0· ")}
        </p>
      ) : null}
      {notes.map((note) => (
        <p key={note} className="pqv-tier-mismatch-note">
          {note}
        </p>
      ))}
    </section>
  );
}

/** Every tag and fact he has, first in the Profile tab: the badges (each explains itself), the plain facts, and the beginner "?" beside the heading. */
export function PlayerQuickDetails({ facts, chips, help }: { facts: readonly string[]; chips: ReactNode; help?: ReactNode }) {
  return (
    <section className="pqv-stat-season" data-testid="pqv-details">
      <h3 className="flex items-center">
        Details
        {help}
      </h3>
      <div className="pqv-signal-row" data-testid="pqv-signal-row">
        {chips}
      </div>
      {facts.length > 0 ? <p className="pqv-ov-line">{facts.join("\u00a0· ")}</p> : null}
    </section>
  );
}

/**
 * Usage trend as one row in the Overview ("Up 12% over his last 4 games"), coloured by direction and severity (usageTrendTone: green
 * rising, amber for a confirmed decline, neutral for a mild one, never red). Tapping it explains the read. Free players see "Pro" (the
 * server withheld it); while the answer loads a skeleton holds the row's place.
 */
export function PlayerQuickUsageRow({ trend, loading, locked }: { trend: UsageTrend | null; loading: boolean; locked: boolean }) {
  if (!trend) {
    return (
      <div className="pqv-usage-row" aria-busy={loading || undefined} data-testid="pqv-usage-empty">
        <span className="pqv-row-label">Usage</span>
        {loading ? <SkeletonBlock width="60%" height="0.8rem" /> : <span className="pqv-usage-text pqv-usage-text--neutral">{locked ? "Pro" : "No clear trend"}</span>}
      </div>
    );
  }
  const tone = usageTrendTone(trend);
  const magnitude = Math.abs(trend.trend_pct);
  const games = Math.round(Number(trend.window ?? 0));
  const confidence = sentenceCase(trend.confidence_label);
  const text = `${trend.direction === "up" ? "Up" : "Down"} ${magnitude}% ${games > 0 ? `over his last ${games} games` : "recently"}`;
  return (
    <TapForWhy
      metric="usage_trend"
      variant="tile"
      className={`pqv-usage-row pqv-usage-row--tap`}
      spoken={`Usage ${trend.direction === "up" ? "up" : "down"} ${magnitude}%, ${confidence.toLowerCase()}`}
      extra={trend.detail ? [trend.detail] : undefined}
      testId="pqv-usage-tile"
      dataAttrs={{ "data-tone": tone }}
    >
      <span className="pqv-row-label">Usage</span>
      <span className={`pqv-usage-text pqv-usage-text--${tone}`} aria-hidden="true">
        {text}
        <span className="pqv-usage-conf">{`\u00a0·\u00a0${confidence}`}</span>
      </span>
    </TapForWhy>
  );
}
