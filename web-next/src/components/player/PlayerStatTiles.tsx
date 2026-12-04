import { FitText } from "@/components/ui/FitText";
import type { PlayerTile } from "@/lib/playerPage";

const TONE_COLOR = { good: "var(--color-success)", neutral: "var(--color-text-primary)", muted: "var(--color-text-secondary)" } as const;

/**
 * The 3-4 big-number tiles under the hero (this season's PPG, usage, last four weeks, next game). Takes the models from
 * lib/playerPage; renders nothing when none is known. Colour never goes red: good is green, everything else is text.
 * Mobile twin: mobile/src/components/PlayerStatTiles.tsx.
 */
export function PlayerStatTiles({ tiles, label = "Season at a glance" }: { tiles: readonly PlayerTile[]; label?: string }) {
  if (tiles.length === 0) return null;
  return (
    <section className="pp-tiles" aria-label={label} data-testid="player-stat-tiles">
      {tiles.map((tile) => (
        <div key={tile.key} className="glass-surface pp-tile" data-testid={`player-tile-${tile.key}`}>
          <span className="text-caption font-bold uppercase tracking-[0.08em]" style={{ color: "var(--color-text-muted)" }}>
            {tile.label}
          </span>
          <FitText className="pp-tile-value" style={{ color: TONE_COLOR[tile.tone] }} testId={`player-tile-${tile.key}-value`}>
            {tile.value}
          </FitText>
          {tile.sub ? (
            <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
              {tile.sub}
            </span>
          ) : null}
        </div>
      ))}
    </section>
  );
}
