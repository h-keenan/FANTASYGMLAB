/**
 * The Today bento layout, shared by the loaded tiles and the loading skeleton so the two cannot drift (a skeleton with its own
 * numbers is how a layout jump happens). Pure; byte-identical twin of mobile/src/lib/todayBento.ts.
 *
 * Tiles are a flat two-column grid: `span: 1` is a half tile, `span: 2` a wide one. Each tile has ONE fixed height (empty and
 * full states included), so a tile filling in, switching to its "nothing to do" state or loading never moves what is below.
 */
import type { OverviewKey } from "./todayOverview.ts";

export interface BentoSlot {
  key: OverviewKey;
  span: 1 | 2;
}

/** Display order (the model's row order is fixed separately in `OVERVIEW_KEYS`): Lineup + Playoffs, Waiver, Trade, News + Next week. */
export const BENTO_SLOTS: ReadonlyArray<BentoSlot> = [
  { key: "lineup", span: 1 },
  { key: "playoffs", span: 1 },
  { key: "waivers", span: 2 },
  { key: "trades", span: 2 },
  { key: "news", span: 1 },
  { key: "nextWeek", span: 1 },
];

export const BENTO_GAP = 10;
/** Tile heights in px: the matchup hero, a half tile, a wide tile. */
export const BENTO_HERO_HEIGHT = 216;
export const BENTO_HALF_HEIGHT = 140;
export const BENTO_WIDE_HEIGHT = 148;

export function bentoHeight(span: 1 | 2): number {
  return span === 2 ? BENTO_WIDE_HEIGHT : BENTO_HALF_HEIGHT;
}
