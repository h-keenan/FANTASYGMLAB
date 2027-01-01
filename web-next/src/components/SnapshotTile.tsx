import { compactValueFontSize } from "@/lib/snapshotTileSizing";
import type { SnapshotGlyphName } from "@/components/SnapshotTileGlyph";
import { Money } from "@/components/Money";
import type { Topic } from "@/lib/topicColors";
import { ProgressFill } from "@/components/Motion";

function formatRank(rank: number | null, tied: boolean): string {
  if (rank === null || rank === undefined) return "—";
  return tied ? `T-${rank}` : `#${rank}`;
}

export function fillColor(fill: number): string {
  return fill >= 0.67 ? "var(--color-success)" : "var(--color-warning)";
}

/** Thin standing meter (0..1), green at the top third, amber below it. Never red: amber is the floor. */
export function FillBar({ fill, label }: { fill: number; label: string }) {
  const pct = Math.round(Math.min(1, Math.max(0, fill)) * 100);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={pct}
      className="mt-1 h-1 w-full overflow-hidden"
      style={{ background: "var(--color-surface-muted)", borderRadius: "var(--radius-pill)" }}
    >
      <ProgressFill percent={pct} color={fillColor(fill)} />
    </div>
  );
}

/** Rank position as a 0..1 standing (1st of N = 1, last = 0); null when unknown. */
export function rankFill(rank: number | null | undefined, size: number | null | undefined): number | null {
  if (rank === null || rank === undefined || !size || size < 2 || rank < 1 || rank > size) return null;
  return (size - rank) / (size - 1);
}

export function SnapshotTile({
  label,
  value,
  tone = "neutral",
  note,
  wrapNote = false,
  compact = false,
  dense = false,
  fill,
}: {
  /** 0..1 relative standing (rank position, win share): draws a thin meter
   * under the value, green / amber / red by third. Omit (or null) for a
   * tile with no honest relative scale. */
  fill?: number | null;
  label: string;
  value: string;
  // "premium" (Revision 14, Draft Center) is the gold highlight for a #1
  // league rank — same --color-premium lane the Teams screen's power-rank
  // trophy treatment uses on mobile, not a new color concept.
  tone?: "neutral" | "risk" | "positive" | "premium";
  /** Optional caption line under the value — e.g. "42 total capital". */
  note?: string;
  /** coridian_, 2026-10-17: "the dashboard needs more glyph icons... so
   * people can quickly scan the page" — every tile had a plain text label
   * and no icon at all before this. Optional so a caller with no sensible
   * glyph (rare) can omit it. */
  glyph?: SnapshotGlyphName;
  /** The page topic (lib/topicColors.ts) that colours the glyph of a neutral tile; a risk / positive / premium tone keeps its state colour. */
  topic?: Topic;
  /** Caps the tile's width so a longer caption (e.g. beginner helper text
   * from lib/experienceCopy.ts) wraps instead of stretching the tile
   * across the whole row. Off by default, so existing callers keep their
   * current layout. */
  wrapNote?: boolean;
  /** Equal-column strip form: no min width, tighter padding, smaller value. */
  compact?: boolean;
  /** Half-height strip tile (GM Plan overview): tight label (no glyph, so a full label fits four-up at 390px) over a value with its note inline; a note that does not fit goes under the value, never past the tile. */
  dense?: boolean;
  /** Reserves two label lines so wrapped labels (Power Rank) and one-line
   * ones (Record) keep their values on the same line across a 4-up strip. */
  reserveLabelLines?: boolean;
}) {
  const toneColor =
    tone === "risk"
      ? "var(--color-danger)"
      : tone === "positive"
        ? "var(--color-success)"
        : tone === "premium"
          ? "var(--color-accent)"
          : "var(--color-text-primary)";
  // Module 5: the tile is number first, label under, no glyph, no outline. A state stays visible: a risk / positive / premium value is drawn in its colour, and the tile keeps
  // its accessible name (label then value) for a reader.
  return (
    <div
      className={`nested-tile flex min-w-0 flex-col items-start gap-0.5 text-left ${dense ? "px-3 py-2" : compact ? "px-3 py-2.5" : `min-w-[7rem] p-3${note && wrapNote ? " max-w-[16rem]" : ""}`}`}
      data-dense-tile={dense ? "" : undefined}
    >
      <span
        className="max-w-full whitespace-nowrap font-bold tabular-nums leading-tight"
        style={{ fontSize: compactValueFontSize(value), letterSpacing: "-0.02em", color: toneColor }}
      >
        <Money>{value}</Money>
      </span>
      <span data-tile-label="" className="min-w-0 max-w-full break-words text-label leading-tight" style={{ color: "var(--color-text-muted)" }}>
        {label}
      </span>
      {fill !== null && fill !== undefined ? <FillBar fill={fill} label={label} /> : null}
      {note ? (
        <span className="text-caption leading-tight" style={{ color: "var(--color-text-muted)" }}>
          <Money>{note}</Money>
        </span>
      ) : null}
    </div>
  );
}

export { formatRank };
