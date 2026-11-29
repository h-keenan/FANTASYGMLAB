/**
 * The Today bento layout, shared by the loaded tiles and the loading skeleton so the two cannot drift (a skeleton with its own
 * numbers is how a layout jump happens). Pure; byte-identical twin of mobile/src/lib/todayBento.ts.
 *
 * Tiles are a flat two-column grid: `span: 1` is a half tile, `span: 2` a wide one. Height is decided by the tile's MODE, and
 * the mode by its content: a `full` tile (a figure, faces, a player) has one fixed height per span; a `quiet` tile (nothing to
 * draw: empty / unavailable / "all handled" with no figure) is compact, content centred with a status icon, and a quiet wide
 * tile collapses to one line; `loading` uses the full heights (the skeleton only ever shows while loading). Heights depend only
 * on the mode, so a tile that stays full (or stays quiet) from loading to loaded never moves what is below.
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
/** A quiet half tile's minimum height (it stretches to its row mate); a quiet wide tile is one compact line. */
export const BENTO_QUIET_HALF_MIN_HEIGHT = 96;
export const BENTO_QUIET_WIDE_HEIGHT = 52;

export type BentoMode = "full" | "quiet" | "loading";

/** Fixed height in px for a tile, or null when it is only bounded below (`bentoMinHeight`) and stretches to its row. */
export function bentoHeight(span: 1 | 2, mode: BentoMode = "full"): number | null {
  if (mode === "quiet") return span === 2 ? BENTO_QUIET_WIDE_HEIGHT : null;
  return span === 2 ? BENTO_WIDE_HEIGHT : BENTO_HALF_HEIGHT;
}

export function bentoMinHeight(span: 1 | 2, mode: BentoMode = "full"): number | null {
  return mode === "quiet" && span === 1 ? BENTO_QUIET_HALF_MIN_HEIGHT : null;
}
