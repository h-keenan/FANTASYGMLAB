"use client";

import { useState } from "react";

import { Delta } from "@/components/ui/Delta";
import { Collapse } from "@/components/ui/Presence";
import { SurfaceChipPill } from "@/components/ui/SurfaceChips";
import { injuryHealthyNote, injuryTimingLabel, injuryValueCost, type InjuryLineLike } from "@/lib/dataSurface";
import { Icon } from "@/components/ui/Icon";

/**
 * Under a trade asset face: an amber "OUT ~4-8 wk" chip plus a Delta for the value the injury takes off the price. With a
 * healthy-value figure the pair is a button that opens "Priced at 1,100 after injury, 1,450 if healthy". Two items at most;
 * renders nothing when the server gave neither timing nor a cost. App twin: components/InjuryTimingNote.tsx.
 */
export function InjuryTimingNote({ line }: { line: InjuryLineLike }) {
  const [open, setOpen] = useState(false);
  const label = injuryTimingLabel(line);
  const cost = injuryValueCost(line);
  const note = injuryHealthyNote(line);
  if (!label && cost === null) return null;
  const face = (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0" data-testid="injury-timing">
      {label ? <SurfaceChipPill chip={{ key: "injury-weeks", label, tone: "warning" }} testId="injury-weeks" /> : null}
      <Delta value={cost} suffix=" value" className="text-caption" testId="injury-cost" />
      {note ? (
        <span aria-hidden="true" className="text-caption" style={{ color: "var(--color-text-muted)" }}>
          <Icon name={open ? "chevron-up" : "chevron-down"} size="sm" />
        </span>
      ) : null}
    </span>
  );
  if (!note) return <div className="pb-1">{face}</div>;
  return (
    <div className="flex flex-col items-start gap-0.5 pb-1">
      <button type="button" aria-expanded={open} onClick={() => setOpen((v) => !v)} className="text-left" style={{ background: "none", border: "none", padding: 0, color: "inherit", cursor: "pointer", minHeight: "var(--touch-target-min)" }}>
        {face}
      </button>
      <Collapse open={open}>
        <p className="m-0 text-caption" style={{ color: "var(--color-text-secondary)" }} data-testid="injury-healthy-note">
          {note}
        </p>
      </Collapse>
    </div>
  );
}
