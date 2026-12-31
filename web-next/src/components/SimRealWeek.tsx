"use client";

import { Surface } from "@/components/ui/Surface";
import { REAL_ATTRIBUTION, realWeekLines } from "@/lib/simReal";
import type { SimCaps } from "@/lib/simSource";

/**
 * Where a real NFL league's week stands, in plain words: kickoff and lock, when claims run and the week settles, why it is waiting, and that
 * points come after games finish (no live play-by-play). Shown above the solo screens of a real league only. App twin: mobile/src/components/SimRealWeek.tsx.
 */
export function SimRealWeekNote({ caps }: { caps: SimCaps }) {
  if (!caps.real) return null;
  const lines = realWeekLines(caps.real_week);
  return (
    <Surface>
      <div className="flex flex-col gap-1" data-testid="real-week" role="status">
        {lines.map((line, i) => (
          <p key={i} className={i === 0 ? "text-sm font-semibold" : "text-sm"} style={i === 0 ? undefined : { color: "var(--color-text-secondary)" }}>{line}</p>
        ))}
        <p className="text-label" style={{ color: "var(--color-text-secondary)" }} data-testid="real-attribution">{REAL_ATTRIBUTION}</p>
      </div>
    </Surface>
  );
}
