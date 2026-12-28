"use client";

import { useState } from "react";

import { Delta } from "@/components/ui/Delta";
import { Collapse } from "@/components/ui/Presence";
import type { WeatherNote } from "@/lib/computedSurface";
import { Icon } from "@/components/ui/Icon";

/**
 * An honesty caveat as a chip ("Win % assumes 2 projected starters"). Amber, never red. With a `note` the chip is a button
 * that opens the server's plain-words explanation under it; without one it is a plain chip. App twin: components/CaveatChip.tsx.
 */
export function CaveatChip({ label, note, testId = "caveat-chip" }: { label: string; note?: string | null; testId?: string }) {
  const [open, setOpen] = useState(false);
  const color = "var(--color-warning)";
  const pill = (
    <span
      className="inline-flex items-center gap-1 text-caption font-bold px-2 min-w-0 max-w-full break-words text-left"
      style={{ color, borderRadius: "var(--radius-pill)", background: `color-mix(in srgb, ${color} 12%, transparent)`, lineHeight: "1.25rem" }}
    >
      {label}
      {note ? (
        <span aria-hidden="true" style={{ opacity: 0.8 }}>
          <Icon name={open ? "chevron-up" : "chevron-down"} size="sm" />
        </span>
      ) : null}
    </span>
  );
  if (!note) return <span data-testid={testId}>{pill}</span>;
  return (
    <span className="flex flex-col items-start gap-1 min-w-0" data-testid={testId}>
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="inline-flex items-center min-w-0 max-w-full" style={{ minHeight: "var(--touch-target-min)", background: "none", border: "none", padding: 0, cursor: "pointer" }}>
        {pill}
      </button>
      <Collapse open={open}>
        <p className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid={`${testId}-note`}>
          {note}
        </p>
      </Collapse>
    </span>
  );
}

/** "Weather: Heavy rain forecast: passing outlook lowered  ▼ 2.1" under a player; renders nothing without a reason. */
export function WeatherNoteLine({ note, testId = "weather-note" }: { note: WeatherNote | null | undefined; testId?: string }) {
  if (!note) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 text-caption" style={{ color: "var(--color-text-secondary)" }} data-testid={testId}>
      <span className="font-extrabold uppercase" style={{ color: "var(--color-warning)", letterSpacing: "var(--letter-spacing-badge)" }}>
        Weather
      </span>
      <span className="min-w-0 break-words">{note.reason}</span>
      <Delta value={note.delta} decimals={1} suffix=" pts" epsilon={0.04} hideFlat className="text-caption" testId={`${testId}-delta`} />
    </span>
  );
}
