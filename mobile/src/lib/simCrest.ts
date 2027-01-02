/**
 * The crest family: one picture language for everything that has no photo of its own.
 *
 * The shape says what it is (a team is a shield, a league a rounded square, a person a circle). The colour is one solid fill from one
 * restrained palette, picked by a stable hash of the key, so the same team, league or person is the same colour on web and app, in
 * every list, with no stored art. A faint inner rim and the initials in white finish it (one letter at 20px and below, and always
 * one letter for a person). Every palette colour holds white text at 4.5:1 or better and none is red (scripts/check_verdict_colors.mjs).
 *
 * A team that has a fixed seat in a league (Sleeper roster_id, Fantasy Sim team id) gets its look from that seat instead of from its name
 * (crestSlotLook): colour = palette[(seat - 1) * 5 mod 12], so any 12 seats have 12 different colours (the step of 5 sends neighbouring
 * seats to far-apart colours), and seats 13 to 36 repeat the colours with a second flat trait in a darker shade of the same colour
 * (a split, then a chevron). No name, no stored art: the same seat is the same crest on every page, web and app, and a name-only
 * place keeps the name hash, so a team must be given its seat wherever the seat is known (docs/ui-patterns.md, "Crest family").
 *
 * Pure and import-free, so web (inline SVG) and the app (react-native-svg) draw the same description (byte-identical twin,
 * scripts/check_lib_twins.mjs). Coordinates are in a 64x64 box.
 */

export type CrestKind = "team" | "league" | "person";

/**
 * One solid fill per crest; white initials read on every one of them at 4.5:1 or better. The twelve are chosen so that no two are
 * close to each other, also for people with red-green colour blindness (deuteranopia, protanopia): the closest pair is at least 25
 * CIELAB units apart in normal vision and 16 in both simulations (lib/simCrest.test.ts computes it).
 */
export const CREST_PALETTE: readonly string[] = [
  "#2a3a53",
  "#40238b",
  "#876a56",
  "#c24380",
  "#3976b5",
  "#3b3c0f",
  "#19615e",
  "#52407e",
  "#527c2f",
  "#3834cc",
  "#586ad3",
  "#963c00",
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

/** The fill of a team's shield: from its seat when the seat is known (crestSeat), else from its name. The tint a page draws around a team must use this, so it matches the crest. */
export function crestTeamColor(name: string | null | undefined, seat?: string | number | null): string {
  const n = crestSeat(seat);
  return n === null ? crestColor(name) : crestSlotLook(n).fill;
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

/** The second trait of a seat beyond the twelfth colour: a flat darker shade of the same colour on part of the shield. */
export type CrestMark = "none" | "split" | "chevron";
const MARKS: readonly CrestMark[] = ["none", "split", "chevron"];
/** Colours times marks: the most seats that are all different (36). Past that a seat repeats an earlier one. */
export const CREST_SEAT_CAPACITY = CREST_PALETTE.length * MARKS.length;

/** The drawing of each mark, in the 64 box; painted in the darker shade and clipped to the team shield. */
const MARK_SHAPES: Record<Exclude<CrestMark, "none">, string> = {
  split: "M32 0H64V64H32Z",
  chevron: "M0 53L32 43L64 53V64H0Z",
};

/** A seat number (1 is the first seat) from a Sleeper roster_id or a Sim team id: a whole number of 1 or more, or the trailing digits of an id like "t4". Anything else is null. */
export function crestSeat(id: string | number | null | undefined): number | null {
  if (id === null || id === undefined) return null;
  if (typeof id === "number") return Number.isInteger(id) && id >= 1 ? id : null;
  const m = /(\d{1,4})\s*$/.exec(String(id));
  const n = m ? Number(m[1]) : 0;
  return n >= 1 ? n : null;
}

/**
 * The colour key of a PERSON (a leaderboard row, a Daily row, a blocked person, a friend): the username, folded, so the same person is the same
 * colour on every page and on both platforms. Only a person with no username (a name-only row) falls back to the name shown. People are circles,
 * teams are shields: a team in a league takes its colour from its seat, a person from this key.
 */
export function personCrestSeed(username: string | null | undefined, fallbackName?: string | null): string {
  return (username ?? "").trim().toLowerCase() || (fallbackName ?? "").trim().toLowerCase();
}

/** The team id of a name when the league's own names are at hand ({ id: name }) and exactly one team has it; else null (two look-alike names never guess). */
export function crestSeatByName(names: Record<string, string> | null | undefined, name: string | null | undefined): string | null {
  if (!names || !name) return null;
  const hits = Object.keys(names).filter((id) => names[id] === name);
  return hits.length === 1 ? hits[0] : null;
}

const toRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** The darker shade of a colour used for a mark: 38% toward black, so white text still reads on it. */
export function crestShade(hex: string): string {
  return `#${toRgb(hex).map((v) => Math.round(v * 0.62).toString(16).padStart(2, "0")).join("")}`;
}

/** What a seat looks like: its colour and its mark. Seats 1 to 12 are 12 different colours with no mark, 13 to 36 add a mark. */
export function crestSlotLook(seat: number): { fill: string; mark: CrestMark } {
  const i = Math.max(0, Math.floor(seat) - 1);
  return { fill: CREST_PALETTE[(i * 5) % CREST_PALETTE.length], mark: MARKS[Math.floor(i / CREST_PALETTE.length) % MARKS.length] };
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
  /** A second flat trait in a darker shade of the fill (a seat beyond the twelfth colour); null for every other crest. */
  mark: { d: string; fill: string } | null;
  /** The faint inner rim: a white stroke drawn twice this wide and clipped to the outline. */
  rimWidth: number;
  rimOpacity: number;
}

/**
 * Everything a renderer needs. `key` picks the colour (a team name, a league id, a person's seed); `name` supplies the letters.
 * A team that knows its seat (`seat`, see crestSeat) takes its colour and mark from the seat instead of the key.
 */
export function crestArt(kind: CrestKind, key: string | null | undefined, name: string | null | undefined, size = 32, seat?: string | number | null): CrestArt {
  const text = crestInitials(kind, name, size);
  const n = kind === "team" ? crestSeat(seat) : null;
  const look = n === null ? null : crestSlotLook(n);
  const fill = look ? look.fill : crestColor(key ?? name);
  return {
    viewBox: "0 0 64 64",
    kind,
    outline: SHAPES[kind],
    fill,
    mark: look && look.mark !== "none" ? { d: MARK_SHAPES[look.mark], fill: crestShade(fill) } : null,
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
