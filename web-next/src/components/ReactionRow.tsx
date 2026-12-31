import { reactionLabel } from "@/lib/communityTrades";

/**
 * The emoji reaction row: one button per emoji with its count, a pressed state for the viewer's own.
 * Used under the craziest trades and under each shared trade, so both read and behave the same.
 * Mirrors mobile/src/components/ReactionRow.tsx.
 */
export function ReactionRow({
  emoji,
  reactions,
  myReactions,
  onReact,
}: {
  emoji: string[];
  reactions: Record<string, number>;
  myReactions: string[];
  onReact: (emoji: string, active: boolean) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {emoji.map((symbol) => {
        const count = reactions[symbol] ?? 0;
        const active = myReactions.includes(symbol);
        return (
          <button
            key={symbol}
            type="button"
            aria-pressed={active}
            aria-label={reactionLabel(symbol, count, active)}
            onClick={() => onReact(symbol, active)}
            className="flex items-center justify-center gap-1 px-3 min-h-[var(--touch-target-min)] min-w-[var(--touch-target-min)] text-xs font-bold"
            style={{
              borderRadius: "var(--radius-pill)",
              border: `var(--border-width-default) solid ${active ? "var(--color-accent)" : "var(--color-border)"}`,
              background: active ? "color-mix(in srgb, var(--color-accent) 15%, transparent)" : "transparent",
              color: active ? "var(--color-accent)" : "var(--color-text-secondary)",
            }}
          >
            <span aria-hidden="true">{symbol}</span>
            {count > 0 ? <span aria-hidden="true">{count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}
