/**
 * Shared layout constants and copy for the Player detail header (web PlayerHeroHeader, app PlayerHero).
 * Byte-identical twin on web and mobile (scripts/check_lib_twins.mjs), no imports, so both platforms show the same
 * photo size, tile captions and rank line. Captions are sentence case (no caps eyebrows); Value is a score, so it
 * is shown as a plain number, never with a fake +/- sign.
 */

/** Headshot size in the header, in px / dp (the small left photo of the hybrid layout). */
export const HERO_PHOTO_SIZE = 96;

/** The three tiles above the fold, in order. */
export const HERO_TILE_CAPTIONS = {
  score: "Player score",
  value: "Value",
  usage: "Usage trend",
} as const;

/** "Overall #12 · RB4" for the muted line under the tiles. Parts are dropped when the rank is missing. */
export function heroRankLine(args: {
  position?: string | null;
  overallRank?: number | null;
  positionRank?: number | null;
}): string {
  const pos = (args.position ?? "").trim().toUpperCase() || "Pos";
  const parts: string[] = [];
  if (args.overallRank) parts.push(`Overall #${args.overallRank}`);
  if (args.positionRank) parts.push(`${pos}${args.positionRank}`);
  return parts.join(" · ");
}
