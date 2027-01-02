/**
 * The crest family: one picture language for everything that has no photo of its own.
 *
 * The shape says what it is (a team is a shield, a league a rounded square, a person a circle). The colour is one solid fill from one
 * restrained palette, picked by a stable hash of the key, so the same team, league or person is the same colour on web and app, in
 * every list, with no stored art. A faint inner rim and the initials in white finish it (one letter at 20px and below, and always
 * one letter for a person). Every palette colour holds white text at 4.5:1 or better and none is red (scripts/check_verdict_colors.mjs).
 *
 * Pure and import-free, so web (inline SVG) and the app (react-native-svg) draw the same description (byte-identical twin,
 * scripts/check_lib_twins.mjs). Coordinates are in a 64x64 box.
 */

export type CrestKind = "team" | "league" | "person";

/** One solid fill per crest; white initials read on every one of them at 4.5:1 or better. */
export const CREST_PALETTE: readonly string[] = [
  "#1e4fa3",
  "#0f6b5c",
  "#6a3fa0",
  "#8a4a1f",
  "#2f6b2f",
  "#0d6175",
  "#7a3a5e",
  "#4a5568",
  "#3c47a8",
  "#7a6212",
  "#0b6a8f",
  "#9a5b13",
];

export const CREST_INK = "#ffffff";

const SHAPES: Record<CrestKind, string> = {
  team: "M32 3.5C39 7.5 47.5 9.5 56 9.8C57.3 9.9 58 10.7 58 12V31C58 46.5 47.5 55.5 32 61.5C16.5 55.5 6 46.5 6 31V12C6 10.7 6.7 9.9 8 9.8C16.5 9.5 25 7.5 32 3.5Z",
  league: "M18 4H46A14 14 0 0 1 60 18V46A14 14 0 0 1 46 60H18A14 14 0 0 1 4 46V18A14 14 0 0 1 18 4Z",
  person: "M4 32a28 28 0 1 0 56 0a28 28 0 1 0 -56 0Z",
};

/** FNV-1a, 32 bit: stable across platforms and JS engines. */
export function simCrestHash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** The fill of a key: the same key is the same colour everywhere, forever. Case and padding do not matter. */
export function crestColor(key: string | null | undefined): string {
  const k = (key ?? "").trim().toLowerCase() || "?";
  // A murmur-style finalizer so keys that differ in the last characters (ids, seats) still land on different colours.
  let h = simCrestHash(k);
  h ^= h >>> 13;
  h = Math.imul(h, 0x5bd1e995) >>> 0;
  h ^= h >>> 15;
  return CREST_PALETTE[(h >>> 0) % CREST_PALETTE.length];
}

const FILLER = /^(the|a|an|of|and|team|fc|league|dynasty|fantasy|football|superflex|ppr|\d+)$/i;
const isAlnum = (c: string) => /[\p{L}\p{N}]/u.test(c);
const firstLetter = (word: string): string => Array.from(word).find(isAlnum)?.toUpperCase() ?? "";

/**
 * The letters on a crest. A person always gets one (the first letter of the name, a leading @ skipped). A team or league gets two
 * (first letters of the first two meaningful words, or the first two letters of a single word) and one at 20px and below.
 * Works on code points, so a name ending in an emoji never yields half a surrogate pair. Nothing to show gives "?".
 */
export function crestInitials(kind: CrestKind, name: string | null | undefined, size = 32): string {
  const raw = (name ?? "").trim();
  const words = raw.split(/\s+/).filter((w) => Array.from(w).some(isAlnum));
  if (words.length === 0) return "?";
  if (kind === "person" || size <= 20) return firstLetter(words.find((w) => !FILLER.test(w)) ?? words[0]) || "?";
  const real = words.filter((w) => !FILLER.test(w));
  const use = real.length > 0 ? real : words;
  if (use.length === 1) return Array.from(use[0]).filter(isAlnum).slice(0, 2).join("").toUpperCase() || "?";
  return (firstLetter(use[0]) + firstLetter(use[1])).toUpperCase();
}

export interface CrestArt {
  viewBox: string;
  kind: CrestKind;
  outline: string;
  fill: string;
  ink: string;
  text: string;
  textX: number;
  textY: number;
  fontSize: number;
  /** The faint inner rim: a white stroke drawn twice this wide and clipped to the outline. */
  rimWidth: number;
  rimOpacity: number;
}

/** Everything a renderer needs. `key` picks the colour (a team name, a league id, a person's seed); `name` supplies the letters. */
export function crestArt(kind: CrestKind, key: string | null | undefined, name: string | null | undefined, size = 32): CrestArt {
  const text = crestInitials(kind, name, size);
  return {
    viewBox: "0 0 64 64",
    kind,
    outline: SHAPES[kind],
    fill: crestColor(key ?? name),
    ink: CREST_INK,
    text,
    textX: 32,
    textY: kind === "team" ? 40 : 41,
    fontSize: text.length > 1 ? 25 : 31,
    rimWidth: 5,
    rimOpacity: 0.28,
  };
}

/** Plain-language description for screen readers. */
export function crestLabel(kind: CrestKind, name: string | null | undefined): string {
  const n = (name ?? "").trim();
  if (kind === "league") return `${n || "League"} league emblem`;
  if (kind === "person") return `${n || "Player"} profile picture`;
  return `${n || "Team"} emblem`;
}
