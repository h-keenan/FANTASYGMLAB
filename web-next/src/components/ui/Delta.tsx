import type { CSSProperties } from "react";

import { DELTA_ARROW, DELTA_WORD, deltaDirection, formatDeltaValue, type DeltaDirection } from "@/lib/colorMeaning";

const COLOR: Record<DeltaDirection, string> = { up: "var(--color-delta-up)", down: "var(--color-delta-down)", flat: "var(--color-delta-flat)" };

/**
 * THE shared delta (colour with meaning, docs/ui-patterns.md): a green triangle-up or an amber triangle-down plus a signed
 * number, so a change reads three ways (arrow, sign, colour) and never by hue alone. Down is amber, never red. Flat is a slate dash.
 * Renders nothing when `value` is missing or not finite: a delta is never fabricated. `pill` draws it as a tinted capsule
 * (Today's "+14 value"); the default is inline text. `label` is a trailing word ("pts this week"). Mobile twin: components/Delta.tsx.
 */
export function Delta({
  value,
  decimals = 0,
  suffix = "",
  label,
  pill = false,
  epsilon = 0,
  hideFlat = false,
  className,
  style,
  testId = "delta",
}: {
  value: number | null | undefined;
  decimals?: number;
  suffix?: string;
  label?: string;
  pill?: boolean;
  /** Changes within +/- epsilon read as flat. */
  epsilon?: number;
  /** Draw nothing for a flat change instead of a slate dash. */
  hideFlat?: boolean;
  className?: string;
  style?: CSSProperties;
  testId?: string;
}) {
  const dir = deltaDirection(value, epsilon);
  if (dir === null || typeof value !== "number") return null;
  if (dir === "flat" && hideFlat) return null;
  const color = COLOR[dir];
  const text = dir === "flat" ? `0${suffix}` : formatDeltaValue(value, decimals, suffix);
  const spoken = `${DELTA_WORD[dir]} ${dir === "flat" ? "" : formatDeltaValue(Math.abs(value), decimals, suffix)}${label ? ` ${label}` : ""}`.trim();
  return (
    <span
      data-testid={testId}
      data-delta={dir}
      role="img"
      aria-label={spoken}
      className={`inline-flex items-center gap-1 whitespace-nowrap font-extrabold tabular-nums${className ? ` ${className}` : ""}`}
      style={{
        color,
        ...(pill ? { background: `color-mix(in srgb, ${color} 15%, transparent)`, border: `1px solid color-mix(in srgb, ${color} 38%, transparent)`, borderRadius: "var(--radius-pill)", padding: "1px 8px" } : null),
        ...style,
      }}
    >
      <span aria-hidden="true" style={{ fontSize: "0.7em", lineHeight: 1 }}>
        {DELTA_ARROW[dir]}
      </span>
      <span aria-hidden="true">{text}</span>
      {label ? (
        <span aria-hidden="true" className="font-semibold">
          {" "}
          {label}
        </span>
      ) : null}
    </span>
  );
}
