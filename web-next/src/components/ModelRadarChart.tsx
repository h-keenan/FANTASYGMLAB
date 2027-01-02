"use client";

// weekly-chart-ok: a radar of sub-ratings, not a weekly-points chart
import { useState } from "react";
import { PolarAngleAxis, PolarGrid, Radar, RadarChart, ResponsiveContainer } from "recharts";

import { SUB_RATING_DISPLAY } from "@/lib/playerQuickViewPresentation";

/** As big as the box allows: the words sit beside the shape, and the longest one needs about 84px on each side. */
const radiusFor = (width: number) => Math.round(Math.max(50, Math.min(76, width / 2 - 84)));

type RadarRatings = Partial<Record<(typeof SUB_RATING_DISPLAY)[number]["key"], number | null>>;

/**
 * Market/Opportunity/Scarcity/Role/Durability as a 5-axis radar chart —
 * ports modules/player_quick_view.py's model_radar_chart_html (coridian_:
 * "it needs to be one of those multi-axis graphs where it shows the
 * multiple strengths of different attributes... like they have in RPGs").
 * Same SUB_RATING_DISPLAY 0-99 values SubRatingRow already renders as
 * chips — this is a second, visual representation of the identical real
 * numbers, not a new metric.
 *
 * Renders nothing unless all 5 ratings are present — a radar polygon needs
 * a real point on every axis to be an honest shape; a missing factor
 * plotted as 0 would read as "worst," not "no confident read," which is
 * exactly the fabrication this app's valuation code refuses to do
 * elsewhere (see OvrGauge's own docstring for the same principle). The
 * chip row stays the fallback for a player without a full Model read on
 * every factor — same split the Python source makes.
 */
export function ModelRadarChart({ model }: { model: RadarRatings }) {
  const [radius, setRadius] = useState(radiusFor(288));
  const data = SUB_RATING_DISPLAY.map(({ key, abbr, label }) => ({ abbr, label, value: model[key] }));
  if (data.some((point) => point.value == null)) return null;

  // Full word with its value under it, placed by the axis angle: top above, bottom below, sides beside.
  const renderTick = (props: { x?: number | string; y?: number | string; cx?: number | string; cy?: number | string; index?: number; payload?: { value?: string | number } }) => {
    const x = Number(props.x);
    const y = Number(props.y);
    const cx = Number(props.cx);
    const cy = Number(props.cy);
    const point = data.find((d) => d.label === props.payload?.value);
    if (!point || !Number.isFinite(x) || !Number.isFinite(y)) return <g />;
    const dx = x - cx;
    const anchor = Math.abs(dx) < 6 ? "middle" : dx > 0 ? "start" : "end";
    const top = y < cy - radius * 0.8;
    const bottom = y > cy + radius * 0.3;
    const labelY = top ? y - 16 : bottom ? y + 6 : y - 4;
    return (
      <text x={x} textAnchor={anchor} fontWeight={700}>
        <tspan x={x} y={labelY} fontSize={12} fill="var(--color-text-muted)">{point.label}</tspan>
        <tspan x={x} y={labelY + 15} fontSize={14} fontWeight={800} fill="var(--color-text-primary)">{point.value}</tspan>
      </text>
    );
  };

  return (
    <div style={{ width: "100%", maxWidth: "20rem", height: 250, margin: "0 auto", display: "block" }} aria-hidden="true">
      <ResponsiveContainer onResize={(width) => setRadius(radiusFor(width))}>
        <RadarChart data={data} outerRadius={radius} cx="50%" cy="50%">
          <PolarGrid stroke="var(--color-border)" polarRadius={[radius / 2, radius]} />
          <PolarAngleAxis dataKey="label" tick={renderTick} />
          <Radar
            dataKey="value"
            stroke="var(--color-accent-strong)"
            fill="var(--color-accent-strong)"
            fillOpacity={0.2}
            strokeWidth={1.5}
            dot={{ r: 2.5, fill: "var(--color-accent-strong)", strokeWidth: 0 }}
            isAnimationActive={false}
          />
        </RadarChart>
      </ResponsiveContainer>
      {/* Visually-hidden text equivalent of the Python version's
          role="img" aria-label — recharts' SVG output isn't labeled the
          same way, so the chart itself stays aria-hidden above and this
          carries the accessible description instead. */}
      <span className="sr-only">
        Model attributes: {data.map((point) => `${point.abbr} ${point.value}`).join(", ")}
      </span>
    </div>
  );
}
