import { hasPickBreakdown, pickBuckets, pickConfidenceLabel, pickFormulaLine, pickSlotLabel, type PickBucket, type PickValuationLike } from "@/lib/dataSurface";

const BUCKET_COLOR: Record<PickBucket["key"], string> = {
  early: "var(--color-success)",
  mid: "var(--color-accent)",
  late: "var(--color-text-secondary)",
};

/**
 * What stands behind a pick's value (port of the app's Pick Detail): a three-segment early / mid / late landing bar, the slot
 * percentile, the model's confidence, and "Value 1,240 = base 1,500 x 0.83 future discount x 1.05 class strength". Every line
 * hides on its own when the server did not send its fields; nothing renders when none exist. App twin: the Pick Detail screen
 * and components/PickValuationBreakdown.tsx.
 */
export function PickValuationBreakdown({ pick }: { pick: PickValuationLike }) {
  if (!hasPickBreakdown(pick)) return null;
  const buckets = pickBuckets(pick);
  const total = buckets.reduce((sum, b) => sum + b.pct, 0);
  const formula = pickFormulaLine(pick);
  const slot = pickSlotLabel(pick);
  const confidence = pickConfidenceLabel(pick);
  return (
    <div className="flex flex-col gap-2 px-3 pb-2" data-testid="pick-valuation">
      {buckets.length > 0 && total > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="text-caption font-bold uppercase" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
            Where it likely lands in the round
          </span>
          <div className="flex h-2 w-full overflow-hidden" style={{ borderRadius: "var(--radius-pill)", background: "var(--color-surface-muted)" }} role="img" aria-label={buckets.map((b) => `${b.label} ${b.pct}%`).join(", ")} data-testid="pick-buckets">
            {buckets.map((b) => (
              <span key={b.key} data-bucket={b.key} style={{ width: `${(b.pct / total) * 100}%`, background: BUCKET_COLOR[b.key] }} />
            ))}
          </div>
          <div className="flex flex-wrap gap-x-3 text-xs font-semibold tabular-nums" style={{ color: "var(--color-text-secondary)" }}>
            {buckets.map((b) => (
              <span key={b.key} className="inline-flex items-center gap-1">
                <span aria-hidden="true" className="inline-block h-2 w-2" style={{ borderRadius: "50%", background: BUCKET_COLOR[b.key] }} />
                {b.label} {b.pct}%
              </span>
            ))}
          </div>
        </div>
      ) : null}
      {slot ? (
        <p className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="pick-slot">
          {slot}
        </p>
      ) : null}
      {confidence ? (
        <p className="m-0 text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="pick-confidence">
          {confidence}
        </p>
      ) : null}
      {formula ? (
        <p className="m-0 text-xs break-words" style={{ color: "var(--color-text-muted)" }} data-testid="pick-formula">
          {formula}
        </p>
      ) : null}
    </div>
  );
}
