"use client";

import { useState } from "react";

import { Sheet } from "@/components/ui/Sheet";
import { Surface } from "@/components/ui/Surface";
import { REAL_ATTRIBUTION, realClaimsText, realWeekLines, realWeekShort } from "@/lib/simReal";
import type { SimCaps } from "@/lib/simSource";

export type RealNoteScreen = "home" | "players" | "other";

/**
 * Where a real NFL league's week stands, as ONE short line about right now with a tap to read how it works (kickoff and lock, when claims run, why
 * it waits, no live play-by-play). League home shows the line and the tap; the Players page shows only when claims run; other pages show nothing.
 * App twin: mobile/src/components/SimRealWeek.tsx.
 */
export function SimRealWeekNote({ caps, screen = "home" }: { caps: SimCaps; screen?: RealNoteScreen }) {
  const [open, setOpen] = useState(false);
  if (!caps.real || !caps.real_week || screen === "other") return null;
  if (screen === "players") {
    const claims = realClaimsText(caps.real_week).split(". ")[0];
    return claims ? <p className="text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="real-claims-line">{claims.endsWith(".") ? claims : `${claims}.`}</p> : null;
  }
  return (
    <Surface>
      <div className="flex items-center justify-between gap-3" data-testid="real-week" role="status">
        <p className="text-sm font-semibold">{realWeekShort(caps.real_week)}</p>
        <button type="button" onClick={() => setOpen(true)} className="tap-link shrink-0 text-xs font-bold" style={{ color: "var(--color-accent)", minHeight: "var(--touch-target-min)" }} data-testid="real-week-how">How it works</button>
      </div>
      <Sheet open={open} onClose={() => setOpen(false)} title="How the week works" size="sm" testId="real-week-sheet">
        <div className="flex flex-col gap-2">
          {realWeekLines(caps.real_week).map((line, i) => <p key={i} className="text-sm" style={i === 0 ? undefined : { color: "var(--color-text-secondary)" }}>{line}</p>)}
        </div>
      </Sheet>
    </Surface>
  );
}

/** The data credit, once, at the bottom of a real league's page. */
export function SimRealCredit({ caps }: { caps: SimCaps }) {
  if (!caps.real) return null;
  return <p className="text-label" style={{ color: "var(--color-text-secondary)" }} data-testid="real-attribution">{REAL_ATTRIBUTION}</p>;
}
