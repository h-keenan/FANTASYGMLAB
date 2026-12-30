import { trackUse } from "@/lib/analytics";
import type { TradeIdea } from "@/lib/api";
import { type TradeIdeaFilter, boardPositions, impactTagCounts } from "@/lib/tradeHubFilters";
import { SkeletonBlock } from "@/components/Skeleton";
import { DeskColumns } from "@/components/ui/DeskColumns";

function chipStyle(active: boolean) {
  return {
    color: active ? "var(--pill-active-fg, var(--color-accent))" : "var(--color-text-secondary)",
    border: `1px solid ${active ? "var(--color-accent)" : "var(--color-border)"}`,
    background: active ? "var(--pill-active-bg, color-mix(in srgb, var(--color-accent) 12%, transparent))" : "var(--color-surface-muted)",
    borderRadius: "var(--radius-pill)",
    minHeight: "var(--touch-target-min)",
  } as const;
}

/**
 * Trade Hub filter chips: All (N), one chip per engine impact tag present on
 * the board (Buy Low / Sell High / High Impact), and one chip per position on the board (tap an active chip to clear it). There
 * is no My Trades chip (every idea is built around the user's own players) and
 * no Leagues picker (Trade Hub is one league per view).
 */
export function TradeHubFilters({
  ideas,
  filter,
  onChange: rawOnChange,
}: {
  ideas: TradeIdea[];
  filter: TradeIdeaFilter;
  onChange: (next: TradeIdeaFilter) => void;
}) {
  const onChange = (next: TradeIdeaFilter) => {
    const kind = next.impact !== filter.impact ? "impact" : "position";
    trackUse("trade_hub_filters", "filter_changed", {
      props: { item_kind: kind, result: (kind === "impact" ? next.impact : next.position) || "all" },
    });
    rawOnChange(next);
  };
  const impacts = impactTagCounts(ideas);
  const positions = boardPositions(ideas);
  const allActive = !filter.impact && !filter.position;
  return (
    <div className="flex flex-nowrap items-center gap-2 overflow-x-auto max-w-full" role="group" aria-label="Filter trade ideas">
      <button
        type="button"
        onClick={() => onChange({ impact: null, position: null })}
        aria-pressed={allActive}
        className="px-4 text-sm font-bold shrink-0 whitespace-nowrap"
        style={chipStyle(allActive)}
      >
        All ({ideas.length})
      </button>
      {impacts.map((entry) => {
        const active = filter.impact === entry.tag;
        return (
          <button
            key={entry.tag}
            type="button"
            onClick={() => onChange({ ...filter, impact: active ? null : entry.tag })}
            aria-pressed={active}
            className="px-4 text-sm font-bold shrink-0 whitespace-nowrap"
            style={chipStyle(active)}
          >
            {entry.label} ({entry.count})
          </button>
        );
      })}
      {positions.length > 1
        ? positions.map((pos) => {
            const active = filter.position === pos;
            return (
              <button
                key={pos}
                type="button"
                onClick={() => onChange({ ...filter, position: active ? null : pos })}
                aria-pressed={active}
                aria-label={`Position ${pos}`}
                className="px-4 text-sm font-bold shrink-0 whitespace-nowrap"
                style={chipStyle(active)}
              >
                {pos}
              </button>
            );
          })
        : null}
    </div>
  );
}

/** Loading placeholder that reserves the card height so the board doesn't jump. */
export function TradeHubSkeleton() {
  return (
    <div className="flex flex-col gap-4" aria-busy="true" aria-label="Loading trade ideas" data-testid="trade-hub-skeleton">
      <DeskColumns
        main={
          <>
            {[0, 1, 2].map((key) => (
              <div key={key} className="glass-surface flex flex-col gap-3 p-4" style={{ minHeight: "22rem" }}>
                <SkeletonBlock width="40%" height={16} />
                <SkeletonBlock width="65%" height={22} />
                <SkeletonBlock width="90%" height={14} />
                <SkeletonBlock width="100%" height={120} />
                <SkeletonBlock width="100%" height={44} />
              </div>
            ))}
          </>
        }
        side={
          <div className="desk-only glass-surface flex flex-col gap-3 p-4" style={{ minHeight: "14rem" }}>
            <SkeletonBlock width="50%" height={16} />
            <SkeletonBlock width="100%" height={60} />
            <SkeletonBlock width="100%" height={60} />
          </div>
        }
      />
    </div>
  );
}
