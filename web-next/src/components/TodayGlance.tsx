"use client";

import Link from "next/link";
import { useId, useState } from "react";

import { AccentCard } from "@/components/AccentCard";
import { PositionBadge } from "@/components/PositionBadge";
import { Collapse } from "@/components/ui/Presence";
import { StatusMark } from "@/components/ui/StatusMark";
import { todayRoomTone } from "@/lib/todayHeroView";
import type { TodayRoomChip } from "@/lib/todayView";

const TONE = {
  success: "var(--color-success)",
  danger: "var(--color-danger)",
  warning: "var(--color-warning)",
  accent: "var(--color-accent)",
  muted: "var(--color-text-primary)",
} as const;

/** Red is never drawn: a weak room reads amber (lib/todayHeroView.ts todayRoomTone). */
const tone = (c: TodayRoomChip): keyof typeof TONE => (c.tone === "muted" ? "muted" : todayRoomTone(c.tone));

const KICKER_STYLE = { color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" } as const;

/**
 * Position rooms as small chips ("QB !  RB !  WR !  TE ✓") that open into one meter bar per room (concept C). The bars
 * draw the room's label, not a measurement. The weakest room links to Trade Hub. Mobile twin: components/TodayGlance.tsx.
 */
export function TodayRooms({ chips, tradeHref }: { chips: TodayRoomChip[]; tradeHref: string }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  if (chips.length === 0) return null;
  const weakest = chips.find((c) => c.weakest);
  return (
    <AccentCard accent={weakest ? "var(--color-warning)" : "var(--color-accent)"} as="section" compact data-testid="today-rooms">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={bodyId}
        aria-label={`Position rooms: ${chips.map((c) => `${c.position} ${c.label}`).join(", ")}. ${open ? "Collapse" : "Expand"}`}
        className="flex w-full items-center gap-2 text-left"
        style={{ minHeight: "var(--touch-target-min)", color: "inherit" }}
      >
        <span className="flex min-w-0 flex-1 flex-col gap-1">
          <span className="text-caption font-extrabold uppercase" style={KICKER_STYLE}>
            Position rooms
          </span>
          <span className="flex flex-wrap gap-1.5">
            {chips.map((c) => (
              <span
                key={c.position}
                className="inline-flex items-center gap-1 px-2 text-xs font-extrabold"
                style={{ borderRadius: "var(--radius-pill)", minHeight: 24, border: `1px solid ${TONE[tone(c)]}`, color: c.tone === "muted" ? "var(--color-text-secondary)" : TONE[tone(c)], background: `color-mix(in srgb, ${c.tone === "muted" ? "var(--color-text-muted)" : TONE[tone(c)]} 10%, transparent)` }}
                data-testid={`today-room-chip-${c.position}`}
              >
                {c.position}
                {c.mark === "!" ? <span aria-hidden="true">!</span> : c.mark === "check" ? <StatusMark kind="check" size={12} /> : null}
              </span>
            ))}
          </span>
        </span>
        <span aria-hidden="true" className="shrink-0 text-sm" style={{ color: "var(--color-accent)" }}>
          {open ? "Hide" : "Expand"} {open ? "⌃" : "⌄"}
        </span>
      </button>
      <Collapse open={open} id={bodyId}>
        <ul className="m-0 flex list-none flex-col gap-2 p-0 pt-1" data-testid="today-room-bars">
          {chips.map((c) => (
            <li key={c.position} className="grid items-center gap-2" style={{ gridTemplateColumns: "2rem minmax(0,1fr) auto" }}>
              <PositionBadge position={c.position} />
              <span className="h-2 overflow-hidden" style={{ borderRadius: "var(--radius-pill)", background: "var(--color-surface-muted)" }} role="img" aria-label={`${c.position} room: ${c.label}`}>
                <span className="block h-full" style={{ width: `${Math.round(c.fill * 100)}%`, background: c.tone === "muted" ? "var(--color-text-muted)" : TONE[tone(c)] }} />
              </span>
              <span className="text-xs font-bold" style={{ color: c.tone === "muted" ? "var(--color-text-secondary)" : TONE[tone(c)] }}>
                {c.label}
              </span>
            </li>
          ))}
        </ul>
        {weakest ? (
          <Link href={tradeHref} className="tap-link mt-1 inline-flex items-center text-sm font-bold" style={{ color: "var(--color-accent)", minHeight: "var(--touch-target-min)", textDecoration: "none" }}>
            Improve {weakest.position} first: Trade Hub ideas →
          </Link>
        ) : null}
      </Collapse>
    </AccentCard>
  );
}
