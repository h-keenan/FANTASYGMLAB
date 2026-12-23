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

/** The bio facts the Player card lists, in order. Rows with no value are dropped (never a dash row). */
export const BIO_FIELDS = [
  ["years_in_league", "Experience"],
  ["draft_capital", "Draft capital"],
  ["college", "College"],
  ["height", "Height"],
  ["weight", "Weight"],
  ["bye_week", "Bye week"],
  ["contract_status", "Contract"],
] as const;

export function bioRows(bio: Record<(typeof BIO_FIELDS)[number][0], string | null | undefined>): { label: string; value: string }[] {
  return BIO_FIELDS.flatMap(([key, label]) => (bio[key] ? [{ label, value: String(bio[key]) }] : []));
}

export type LeagueActionKey = "build_offer" | "add_to_trade" | "find_trades" | "watch";

/**
 * One primary per Player card: the first trade action that applies (Build an offer, else Add to Trade, else Find trades).
 * Everything else, including the Watchlist toggle, stays secondary. `available` is in display order.
 */
export function leagueActionLayout(available: LeagueActionKey[]): { primary: LeagueActionKey | null; secondary: LeagueActionKey[] } {
  const primary = available.find((key) => key !== "watch") ?? null;
  return { primary, secondary: available.filter((key) => key !== primary) };
}
