import { Delta } from "@/components/ui/Delta";
import type { OfferGainLines } from "@/lib/computedSurface";

/**
 * Who gains what from a built offer: two short columns, "You gain" (with the lineup points when the server priced them, as a Delta)
 * and "They gain". Words come straight from the server; nothing is turned into an invented number. Renders nothing when both
 * sides are empty. App twin: components/GainSplit.tsx.
 */
export function GainSplit({ gains }: { gains: OfferGainLines }) {
  if (!gains.you && !gains.they) return null;
  return (
    <div className="grid grid-cols-1 min-[420px]:grid-cols-2 gap-2" data-testid="gain-split">
      {gains.you ? (
        <div className="flex flex-col gap-0.5 min-w-0" data-testid="gain-you">
          <span className="flex items-center gap-1.5 text-caption font-extrabold uppercase" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
            You gain
            <Delta value={gains.you.points} decimals={1} suffix=" pts" epsilon={0.05} hideFlat testId="gain-you-delta" className="text-caption normal-case" />
          </span>
          {gains.you.text ? (
            <span className="text-xs break-words" style={{ color: "var(--color-text-secondary)" }}>
              {gains.you.text}
            </span>
          ) : null}
        </div>
      ) : null}
      {gains.they ? (
        <div className="flex flex-col gap-0.5 min-w-0" data-testid="gain-they">
          <span className="text-caption font-extrabold uppercase" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
            They gain
          </span>
          {gains.they.text ? (
            <span className="text-xs break-words" style={{ color: "var(--color-text-secondary)" }}>
              {gains.they.text}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
