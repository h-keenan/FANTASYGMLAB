/**
 * The Today bento layout, shared by the loaded tiles and the loading skeleton so the two cannot drift (a skeleton with its own
 * numbers is how a layout jump happens). Pure; byte-identical twin of mobile/src/lib/todayBento.ts.
 *
 * Tiles are a flat two-column grid: `span: 1` is a half tile, `span: 2` a wide one. Min-height is decided by the tile's MODE, and
 * the mode by its content: a `full` tile (a figure, faces, a player) sizes to its content above a per-span minimum; a `quiet` tile (nothing to
 * draw: empty / unavailable / "all handled" with no figure) is compact, content centred with a status icon, and a quiet wide
 * tile collapses to one line; `loading` uses the full minimums (the skeleton only ever shows while loading).
 */
import type { OverviewKey } from "./todayOverview.ts";

export interface BentoSlot {
  key: OverviewKey;
  span: 1 | 2;
}

/**
 * Display order (the model's row order is fixed separately in `OVERVIEW_KEYS`). Phone, 2 columns: Lineup, Waivers, Trades (wide),
 * Playoffs + Next week (halves), News (wide, so the headline fits on one or two lines with its face and age). Every row is full.
 */
export const BENTO_SLOTS: ReadonlyArray<BentoSlot> = [
  { key: "lineup", span: 2 },
  { key: "waivers", span: 2 },
  { key: "trades", span: 2 },
  { key: "playoffs", span: 1 },
  { key: "nextWeek", span: 1 },
  { key: "news", span: 2 },
];

export const BENTO_GAP = 8;
/** The matchup hero's fixed height in px (its content is a fixed anatomy: two teams and a score). */
export const BENTO_HERO_HEIGHT = 216;
/** Phone: the matchup card sizes to its content (a minimum height left a dead block under the win bar); the loading skeleton holds this much so nothing jumps. Desktop keeps BENTO_HERO_HEIGHT as a floor so the card lines up with the rail. */
export const BENTO_HERO_PHONE_HEIGHT = 184;
/**
 * Tile MINIMUM heights in px. Tiles never have a fixed height: they size to their content (a fixed 168 / 156 clipped the Lineup
 * tile's faces and Fix button on a real phone) and the grid row stretches the two half tiles to the taller one. The minimums
 * only keep a row from looking squashed, and the skeleton uses the same ones so a tile that fills in does not jump.
 */
export const BENTO_HALF_MIN_HEIGHT = 132;
export const BENTO_WIDE_MIN_HEIGHT = 112;
/** A quiet half tile's minimum height; a quiet wide tile is a status row (64: 36px icon tile, 17px title, 14px line). */
export const BENTO_QUIET_HALF_MIN_HEIGHT = 96;
export const BENTO_QUIET_WIDE_MIN_HEIGHT = 64;

export type BentoMode = "full" | "quiet" | "loading";

/** The tile's minimum height in px for its span and mode. There is no fixed height: content decides the rest. */
export function bentoMinHeight(span: 1 | 2, mode: BentoMode = "full"): number {
  if (mode === "quiet") return span === 2 ? BENTO_QUIET_WIDE_MIN_HEIGHT : BENTO_QUIET_HALF_MIN_HEIGHT;
  return span === 2 ? BENTO_WIDE_MIN_HEIGHT : BENTO_HALF_MIN_HEIGHT;
}
