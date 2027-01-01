import type { ReactNode } from "react";

import { Delta } from "@/components/ui/Delta";
import { FitText } from "@/components/ui/FitText";
import { TierGems } from "@/components/ui/TierGems";
import { DELTA_ARROW } from "@/lib/colorMeaning";
import type { PlayerTile } from "@/lib/playerPage";
import { resolvePlayerTier } from "@/lib/playerTier";

/** The compact strip steps its value down the small end of the type ramp (title, title-sm, body-lg) so four facts share a line. */
const COMPACT_VALUE_STEPS = ["title", "title-sm", "body-lg"] as const;

const GLYPH_COLOR = { up: "var(--color-delta-up)", flat: "var(--color-delta-flat)", down: "var(--color-delta-down)" } as const;

const TONE_COLOR = { good: "var(--color-success)", neutral: "var(--color-text-primary)", muted: "var(--color-text-secondary)" } as const;

/**
 * The 3-4 big-number tiles under the hero (this season's PPG, usage, last four weeks, next game). Takes the models from
 * lib/playerPage; renders nothing when none is known. `compact` is the one-line strip (the signed-in player page): smaller values, two by two on a phone, four across when wider. Colour never goes red: good is green, everything else is text.
 * Mobile twin: mobile/src/components/PlayerStatTiles.tsx.
 */
export function PlayerStatTiles({ tiles, label = "Season at a glance", wrapTile, testId = "player-stat-tiles", compact = false }: { compact?: boolean; tiles: readonly PlayerTile[]; label?: string; /** Wraps one tile (the in-app profile makes Value a tap-for-why trigger). */ wrapTile?: (key: string, node: ReactNode) => ReactNode; testId?: string }) {
  if (tiles.length === 0) return null;
  return (
    <section className={`pp-tiles pp-order-2${compact ? " pp-tiles--compact" : ""}`} aria-label={label} data-testid={testId}>
      {tiles.map((tile) => {
        const node = (
        <div key={tile.key} className="glass-surface pp-tile" data-testid={`player-tile-${tile.key}`}>
          <span className="pp-tile-label text-caption font-bold" style={{ color: "var(--color-text-muted)" }}>
            {tile.label}
          </span>
          <FitText className="pp-tile-value" steps={compact ? COMPACT_VALUE_STEPS : undefined} style={{ color: tile.tier ? `var(${resolvePlayerTier(tile.tier).colorVar})` : TONE_COLOR[tile.tone] }} testId={`player-tile-${tile.key}-value`}>
            {tile.glyph ? (
              <span aria-hidden="true" data-testid="player-tile-glyph" data-glyph={tile.glyph} style={{ color: GLYPH_COLOR[tile.glyph], marginRight: "0.3em", fontSize: "0.6em" }}>
                {DELTA_ARROW[tile.glyph]}
              </span>
            ) : null}
            {tile.delta != null ? <Delta value={tile.delta} testId="player-tile-delta" style={{ fontSize: "inherit" }} /> : tile.value}
          </FitText>
          {tile.sub ? (
            <span className="pp-tile-sub text-caption" style={{ color: "var(--color-text-secondary)" }}>
              {tile.tier ? (
                <>
                  <TierGems tier={tile.tier} />{" "}
                </>
              ) : null}
              {tile.sub}
            </span>
          ) : null}
        </div>
        );
        const wrapped = wrapTile ? wrapTile(tile.key, node) : node;
        return wrapTile ? <div key={tile.key} className="contents">{wrapped}</div> : wrapped;
      })}
    </section>
  );
}
