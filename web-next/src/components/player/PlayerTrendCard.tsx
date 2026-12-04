"use client";

import { useMemo, useState } from "react";

import { PillRow } from "@/components/PillRow";
import { Delta } from "@/components/ui/Delta";
import { RatingHistoryChart } from "@/components/RatingHistoryChart";
import type { RatingHistoryPoint } from "@/lib/api";
import { defaultRange, rangeLabel, sliceByRange, TREND_RANGES, trendCaption, trendDelta, type TrendRange } from "@/lib/playerPage";

/**
 * The value trend: the player's 0-99 rating over the REAL stored daily snapshots (the series behind
 * /v1/players/{id}/rating-history and its public twin /v1/public/players/{id}/rating-history), drawn by the one
 * TrendChart, with 30 / 90 / 1Y ranges and the first-to-last delta. Never padded or estimated: a short history says how
 * short it is, and with fewer than two stored days it shows the current value and when history starts.
 * Mobile twin: mobile/src/components/PlayerTrendCard.tsx.
 */
export function PlayerTrendCard({
  points,
  status,
  firstDate,
  currentRating,
  bare = false,
}: {
  points: readonly RatingHistoryPoint[];
  status: "ok" | "insufficient_history" | "unavailable" | null | undefined;
  firstDate?: string | null;
  currentRating?: number | null;
  /** Kept for callers; the chart names itself "Overall rating". */
  name?: string;
  /** Drop the glass card and heading (for use inside a popover or compact module). */
  bare?: boolean;
}) {
  const [picked, setPicked] = useState<TrendRange | null>(null);
  const range = picked ?? defaultRange(points);
  const slice = useMemo(() => sliceByRange(points, range), [points, range]);
  const caption = trendCaption(points, range, status, firstDate);
  const delta = trendDelta(slice);
  const latest = currentRating ?? points[points.length - 1]?.rating ?? null;

  const body = (
    <>
      <div className="pp-trend-head">
        <div className="flex flex-col">
          {bare ? null : (
            <h2 className="text-label font-bold uppercase tracking-[0.08em]" style={{ color: "var(--color-accent)" }}>
              Value trend
            </h2>
          )}
          {caption.headline && delta ? (
            <p className="text-title font-extrabold tabular-nums" data-testid="player-trend-delta" aria-label={caption.headline}>
              <Delta value={delta.delta} label={`over ${delta.spanDays} day${delta.spanDays === 1 ? "" : "s"}`} />
            </p>
          ) : latest != null ? (
            <p className="text-title font-extrabold tabular-nums" data-testid="player-trend-current">
              Rating {latest}
            </p>
          ) : null}
        </div>
        {points.length >= 2 ? (
          <PillRow
            options={TREND_RANGES.map((days) => ({ label: rangeLabel(days), value: String(days) }))}
            active={String(range)}
            onSelect={(value) => setPicked(Number(value) as TrendRange)}
            variant="compact"
            ariaLabel="Trend range"
          />
        ) : null}
      </div>
      {caption.chart ? (
        <RatingHistoryChart points={slice as RatingHistoryPoint[]} lineColor={delta?.direction === "up" ? "var(--color-delta-up)" : delta?.direction === "down" ? "var(--color-delta-down)" : undefined} />
      ) : null}
      <p className="text-caption" style={{ color: "var(--color-text-muted)" }} data-testid="player-trend-note">
        {caption.note}
        {!caption.chart && latest != null && caption.headline == null && points.length === 1 ? ` Latest rating ${latest}.` : ""}
      </p>
    </>
  );
  if (bare) return <div className="flex flex-col gap-2" data-testid="player-trend">{body}</div>;
  return (
    <section className="glass-surface flex flex-col gap-3 p-4" aria-label="Value trend" data-testid="player-trend">
      {body}
    </section>
  );
}
