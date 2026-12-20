"use client";

import { CompactModule } from "@/components/ui/CompactModule";
import { useVerdictScorecard } from "@/lib/useVerdictScorecard";
import {
  SCORECARD_COPY,
  dateRangeLine,
  rowLine,
  scorecardSummary,
  visibleRows,
  type VerdictScorecard as Card,
} from "@/lib/verdictScorecard";

/**
 * "How right our verdicts were": hit rate by verdict type with the sample size and date range, from the public scorecard
 * (GET /v1/public/verdict-scorecard). Compact, tap to expand. A rate shows only past the minimum sample; green marks a rate at
 * or above half, and a lower rate is plain text, never red. Mobile twin: mobile/src/components/VerdictScorecard.tsx; wording:
 * lib/verdictScorecard.ts.
 */
export function VerdictScorecardView({ card }: { card: Card }) {
  const rows = visibleRows(card);
  const range = dateRangeLine(card.overall?.first_date ?? null, card.overall?.last_date ?? null);
  const parts = scorecardSummary(card).map((text, index) => ({
    key: `s${index}`,
    text,
    strong: index === 0,
    tone: index === 0 && (card.overall?.hit_rate ?? null) !== null && (card.overall?.hit_rate ?? 0) >= 0.5 ? ("success" as const) : undefined,
  }));

  return (
    <CompactModule id="verdict-scorecard" title={SCORECARD_COPY.title} parts={parts} icon="trends" persist testId="verdict-scorecard">
      {rows.length === 0 ? (
        <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{SCORECARD_COPY.empty}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-1 p-0" data-testid="verdict-scorecard-rows">
          {rows.map((row) => (
            <li key={row.kind} className="flex items-baseline justify-between gap-3 text-sm">
              <span style={{ color: "var(--color-text-primary)" }}>{row.label}</span>
              <span
                className="text-right"
                style={{ color: row.hit_rate !== null && row.hit_rate >= 0.5 ? "var(--color-success)" : "var(--color-text-secondary)" }}
              >
                {rowLine(row)}
              </span>
            </li>
          ))}
        </ul>
      )}
      {range ? <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>{range}</p> : null}
      <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>{SCORECARD_COPY.caveat}</p>
    </CompactModule>
  );
}

/** Loads the public scorecard; a failed read says so briefly instead of leaving a blank. */
export function VerdictScorecard() {
  const { card, failed } = useVerdictScorecard();
  if (failed) {
    return (
      <CompactModule id="verdict-scorecard" title={SCORECARD_COPY.title} parts={[{ key: "err", text: "Could not load right now", strong: true }]} testId="verdict-scorecard-error">
        <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>{SCORECARD_COPY.loadError}</p>
      </CompactModule>
    );
  }
  return card ? <VerdictScorecardView card={card} /> : null;
}
