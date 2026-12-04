import { FitText } from "@/components/ui/FitText";
import { TierGems } from "@/components/ui/TierGems";
import { DELTA_ARROW } from "@/lib/colorMeaning";
import type { PlayerTile } from "@/lib/playerPage";
import { resolvePlayerTier } from "@/lib/playerTier";

const GLYPH_COLOR = { up: "var(--color-delta-up)", flat: "var(--color-delta-flat)", down: "var(--color-delta-down)" } as const;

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
          <FitText className="pp-tile-value" style={{ color: tile.tier ? `var(${resolvePlayerTier(tile.tier).colorVar})` : TONE_COLOR[tile.tone] }} testId={`player-tile-${tile.key}-value`}>
            {tile.glyph ? (
              <span aria-hidden="true" data-testid="player-tile-glyph" data-glyph={tile.glyph} style={{ color: GLYPH_COLOR[tile.glyph], marginRight: "0.3em", fontSize: "0.6em" }}>
                {DELTA_ARROW[tile.glyph]}
              </span>
            ) : null}
            {tile.value}
          </FitText>
          {tile.sub ? (
            <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
              {tile.tier ? (
                <>
                  <TierGems tier={tile.tier} />{" "}
                </>
              ) : null}
              {tile.sub}
            </span>
          ) : null}
        </div>
      ))}
    </section>
  );
}
