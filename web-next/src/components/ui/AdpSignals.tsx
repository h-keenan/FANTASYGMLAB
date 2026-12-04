import { Delta } from "@/components/ui/Delta";
import { SurfaceChipPill } from "@/components/ui/SurfaceChips";
import type { AdpSignals } from "@/lib/dataSurface";

/**
 * Live draft: how the room is moving on a player. Face = a "Value" / "Reach" chip and a riser / faller `Delta` (ADP going
 * earlier is green, later is amber); two items at most. Each hides on its own; nothing renders without either. App twin:
 * components/AdpSignals.tsx.
 */
export function AdpFaceSignals({ signals }: { signals: AdpSignals | null }) {
  if (!signals || (!signals.verdict && signals.riser === null)) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5" data-testid="adp-face-signals">
      {signals.verdict ? <SurfaceChipPill chip={signals.verdict} testId="adp-verdict" /> : null}
      <Delta value={signals.riser} decimals={1} label="ADP" epsilon={0.04} hideFlat className="text-caption" testId="adp-riser" />
    </span>
  );
}

/** Expansion: sample size, the format-independent rank and the Est. SF gap versus our rank. */
export function AdpDetailLine({ signals }: { signals: AdpSignals | null }) {
  if (!signals || (!signals.drafts && !signals.canonical && signals.estSfDelta === null)) return null;
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="adp-detail">
      {signals.canonical ? <span data-testid="adp-canonical">{signals.canonical}</span> : null}
      {signals.drafts ? <span data-testid="adp-drafts">{signals.drafts}</span> : null}
      {signals.estSfDelta !== null ? (
        <span className="inline-flex items-center gap-1">
          Est. SF vs our rank <Delta value={signals.estSfDelta} decimals={1} className="text-xs" testId="adp-est-sf-delta" />
        </span>
      ) : null}
    </span>
  );
}
