import { Delta } from "@/components/ui/Delta";
import { SurfaceChipPill } from "@/components/ui/SurfaceChips";
import { lineupSurface, type LineupModelLike } from "@/lib/dataSurface";

/**
 * The lineup model's supporting numbers under the big "+14 lineup pts" figure: the weakest spot after the trade, the
 * per-week change (two items on the first line), the free agent who wins points back, and the win-now vs future split.
 * Each piece hides on its own when the server did not send it; nothing renders when none exist. The "±5" spread sits on
 * the big number itself (`lineupSigmaLabel`). App twin: components/LineupModelSurface.tsx.
 */
export function LineupModelSurface({ model }: { model: LineupModelLike | null | undefined }) {
  const s = lineupSurface(model);
  if (!s) return null;
  const hasHead = s.worst !== null || s.perWeek !== null;
  return (
    <div className="flex flex-col gap-1.5" data-testid="lineup-surface">
      {hasHead ? (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
          {s.worst ? <SurfaceChipPill chip={s.worst} testId="lineup-worst" /> : null}
          <Delta value={s.perWeek} decimals={1} suffix=" pts/wk" epsilon={0.05} hideFlat className="text-caption" testId="lineup-per-week" />
        </div>
      ) : null}
      {s.pickup ? (
        <p className="m-0 flex flex-wrap items-center gap-x-1.5 text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="lineup-pickup">
          {s.pickup.text}
          <Delta value={s.pickup.recovers} decimals={1} suffix=" pts" className="text-xs" testId="lineup-pickup-delta" />
        </p>
      ) : null}
      {s.split ? (
        <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="lineup-split">
          <span className="flex items-center gap-1.5">
            Win now <Delta value={s.split.now} className="text-xs" testId="lineup-split-now" />
          </span>
          <span className="flex items-center gap-1.5">
            Future <Delta value={s.split.future} className="text-xs" testId="lineup-split-future" />
          </span>
        </p>
      ) : null}
    </div>
  );
}
