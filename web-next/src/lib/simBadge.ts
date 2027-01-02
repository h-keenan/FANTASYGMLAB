/**
 * Fantasy Sim achievement badges: one symbol per achievement key (modules/sim/game_achievements.py is the list; every key it can
 * emit has its own entry here and lib/simBadge.test.ts reads the Python file so a new key fails until it gets a symbol).
 *
 * The symbols are stroked line drawings on a 24 grid in one hand (round caps and joins, 1.9 wide), or a number where the number is
 * the point (a win streak "W5", a losing streak "L5", Back-to-Back "2x", Three-peat "3x"). The fill follows rarity: epic gold with a dark symbol, rare teal
 * with white, common and every bad badge neutral (never red or green), locked the same symbol in a muted outline. The rarity word
 * stays in the row, so colour is never the only signal. A key from a newer server falls back to a trophy.
 *
 * Pure and import-free (byte-identical twin, scripts/check_lib_twins.mjs): web draws the paths as inline SVG, the app with react-native-svg.
 */

export interface BadgePath {
  d: string;
  /** "stroke" (default) outlines the path, "fill" paints it solid, "both" does both. */
  mode?: "stroke" | "fill" | "both";
  /** Stroke width in grid units when it is not the badge default. */
  w?: number;
}

export type BadgeSymbol = { kind: "art"; paths: BadgePath[] } | { kind: "number"; text: string };

export const BADGE_GRID = 24;
export const BADGE_STROKE = 1.9;

/** The symbol box inside a badge of `size` px: 64% of it (it was 58%, which blurred the fine symbols at the 28px list size). */
export function badgeSymbolPx(size: number): number {
  return Math.round(size * 0.64);
}

/** The font size of a number badge ("5", "2x", "W5", "W12"): smaller as the text gets longer so three characters still sit inside the circle at 28px. */
export function badgeNumberPx(size: number, text: string): number {
  const f = text.length <= 1 ? 0.46 : text.length === 2 ? 0.4 : text.length === 3 ? 0.33 : 0.28;
  return Math.max(10, Math.round(size * f));
}

/** The stroke in grid units for a symbol drawn at `px`: never thinner than 1.7 device pixels, so lines stay crisp at 28px and 36px. */
export function badgeStrokeWidth(px: number): number {
  return Math.max(BADGE_STROKE, Math.round(((1.7 * BADGE_GRID) / Math.max(1, px)) * 100) / 100);
}

const art = (...paths: (string | BadgePath)[]): BadgeSymbol => ({ kind: "art", paths: paths.map((p) => (typeof p === "string" ? { d: p } : p)) });
const num = (text: string): BadgeSymbol => ({ kind: "number", text });
const ellipse = (cx: number, cy: number, rx: number, ry: number): BadgePath => ({ d: `M${cx - rx} ${cy}a${rx} ${ry} 0 1 0 ${2 * rx} 0a${rx} ${ry} 0 1 0 ${-2 * rx} 0z`, mode: "fill" });

const TROPHY = art("M7.5 4h9v5.5a4.5 4.5 0 0 1-9 0zM7.5 5.5H4.5V7a3 3 0 0 0 3.2 3M16.5 5.5h3V7a3 3 0 0 1-3.2 3M12 14v3.5M8.5 20h7");

/** The symbol of every achievement key the server can send. */
export const BADGE_SYMBOLS: Record<string, BadgeSymbol> = {
  perfect_season: art("M4.5 17.5L3.5 8l4.5 4 4-7 4 7 4.5-4-1 9.5zM5.5 20.5h13"),
  undefeated_regular: art("M12 3l7 2.5V11c0 4.5-3 8-7 10-4-2-7-5.5-7-10V5.5z", "M8.8 12l2.4 2.4 4-4.4"),
  unbeaten_regular: art("M12 3l7 2.5V11c0 4.5-3 8-7 10-4-2-7-5.5-7-10V5.5z", "M9 10.5h6M9 13.5h6"),
  winless: art("M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM6 18L18 6"),
  tank_commander: art("M4 15.5h15a2.3 2.3 0 0 1 0 4.5H5.5A2.3 2.3 0 0 1 4 15.5zM6.5 15.5V12h9v3.5M8.5 12V9h4.5v3M13 10.3h7.5"),
  champion: TROPHY,
  three_peat: num("3×"),
  back_to_back: num("2×"),
  dynasty: art("M5 20.5h14M6.5 20.5V10M17.5 20.5V10M5 10V5.5h2.5v2.5H10V5.5h4v2.5h2.5V5.5H19V10zM10.5 20.5v-4a1.5 1.5 0 0 1 3 0v4"),
  underdog: art(ellipse(6, 11, 1.8, 2.3), ellipse(9.8, 7, 1.8, 2.5), ellipse(14.2, 7, 1.8, 2.5), ellipse(18, 11, 1.8, 2.3), {
    d: "M12 11.5c-2.8 0-5 3-5 5.3 0 1.7 1.3 2.4 2.6 2.2 1-.2 1.6-.5 2.4-.5s1.4.3 2.4.5c1.3.2 2.6-.5 2.6-2.2 0-2.3-2.2-5.3-5-5.3z",
    mode: "fill",
  }),
  heartbreaker: art("M12 20.5S3.5 15.5 3.5 9.5a4.3 4.3 0 0 1 8.5-1 4.3 4.3 0 0 1 8.5 1C20.5 15.5 12 20.5 12 20.5z", "M12 8.5l-2 3.5 3 2-2 4.5"),
  worst_to_first: art("M3.5 20h4.5v-4.5h4.5V11H17V6.5h3.5", "M4 10l5-5M5.5 4.5H9.5V8.5"),
  first_to_worst: art("M12 3.5v12M7 11l5 5 5-5M5 20.5h14"),
  comeback_year: art("M4 12a8 8 0 1 0 2.4-5.7M4 4.5V8.5h4"),
  free_fall: art("M3 5.5l6 6 4-3.5 8 9M21 17.5V12M21 17.5h-5.5"),
  blowout: {
    kind: "art",
    paths: [{ d: "M6.6 3.5h3.8a1.1 1.1 0 0 1 1.1 1.1v14.8a1.1 1.1 0 0 1-1.1 1.1H6.6a1.1 1.1 0 0 1-1.1-1.1V4.6a1.1 1.1 0 0 1 1.1-1.1zM15.1 15h3.8a1.1 1.1 0 0 1 1.1 1.1v3.3a1.1 1.1 0 0 1-1.1 1.1h-3.8a1.1 1.1 0 0 1-1.1-1.1v-3.3a1.1 1.1 0 0 1 1.1-1.1z", mode: "fill" }],
  },
  closest_win: art("M12 20.3a6.8 6.8 0 1 0 0-13.6 6.8 6.8 0 0 0 0 13.6zM12 13.5l2.6-2.6M10 3.5h4M12 3.5v3M17.5 7l1.3-1.3"),
  win_streak: num("W5"),
  loss_streak: num("L5"),
  record_week: art("M13.5 3L5.5 13.5H11L10 21l8.5-11H13z"),
  record_season: art("M12 15a5 5 0 1 0 0-10 5 5 0 0 0 0 10zM9 14.5L7.5 21l4.5-2 4.5 2-1.5-6.5"),
  perfect_lineup: art("M8.5 5H6v15h12V5h-2.5M8.5 3.5h7V7h-7zM8.8 13.3l2.3 2.3 4.2-4.6"),
  mvp_season: art("M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9z"),
  roy: art("M8.5 4L3.5 7l1.7 4 2.3-.9V20h9V10.1l2.3.9 1.7-4-5-3c-.8 1.5-2 2.2-3.5 2.2S9.3 5.5 8.5 4z", "M10.8 13.2l1.7-1.2v6.5"),
  trade_shark: art({ d: "M6 15.5C7.5 9.5 11 5.5 17 4.5c-1.5 3.5-1.2 7.5.8 11z", mode: "both" }, "M2.5 19.5c1.6-1.3 3.1-1.3 4.7 0s3.1 1.3 4.8 0 3.2-1.3 4.8 0 3.1 1.3 4.7 0"),
  waiver_wizard: art("M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM15.3 15.3L20.5 20.5M10.5 7.8v5.4M7.8 10.5h5.4"),
  career_wins: art("M12 3c1 3.5 5.5 5.5 5.5 10.5a5.5 5.5 0 0 1-11 0c0-2 1-3.2 2.3-4.3.2 1.4.9 2.3 2 2.6C10.4 8.6 10.9 5.8 12 3z"),
  career_seasons: art("M4.5 6h15v14.5h-15zM4.5 10.5h15M8.5 3.5v4M15.5 3.5v4M8 14.5h2M14 14.5h2"),
  playoff_streak: art("M3.5 4.5h5v4h-5zM3.5 15.5h5v4h-5zM8.5 6.5h3v11h-3M11.5 12H15M15 9.5h5.5v5H15z"),
};

/** The fallback for a key this build does not know yet (an older app on a newer server): a plain trophy, never a crash. */
export const BADGE_FALLBACK: BadgeSymbol = TROPHY;

interface BadgeLike {
  key?: string | null;
  detail?: string | null;
  tier?: number | null;
  progress?: { target?: number | null } | null;
}

/** The number a streak badge shows ("5" for a 5-win streak); null for every other badge. */
export function badgeStreakNumber(a: BadgeLike | null | undefined): number | null {
  if (!a || !/(^|_)streak$/.test(String(a.key ?? ""))) return null;
  const fromDetail = /(\d+)/.exec(String(a.detail ?? ""));
  if (fromDetail) return Number(fromDetail[1]);
  if (typeof a.tier === "number" && a.tier > 0) return a.tier;
  if (a.progress && typeof a.progress.target === "number") return a.progress.target;
  return null;
}

/** What a badge draws: its own symbol, the real number for a streak, or the trophy for a key this build does not know. */
export function badgeSymbol(a: BadgeLike | null | undefined): BadgeSymbol {
  const key = String(a?.key ?? "");
  const n = badgeStreakNumber(a);
  if (n !== null) return num(`${key === "win_streak" ? "W" : key === "loss_streak" ? "L" : ""}${n}`);
  return Object.prototype.hasOwnProperty.call(BADGE_SYMBOLS, key) ? BADGE_SYMBOLS[key] : BADGE_FALLBACK;
}

export type BadgeTone = "epic" | "rare" | "neutral" | "locked";

export const BADGE_EPIC_FILL = "#f0c030";
export const BADGE_EPIC_INK = "#241a00";
export const BADGE_RARE_FILL = "#0e7c8c";
export const BADGE_RARE_INK = "#ffffff";

/**
 * How a badge is filled. Epic is gold with a dark symbol, rare is teal with white (fixed colours, they read on light and dark).
 * Common and every bad badge are neutral and locked is the same symbol in a muted outline: those two take the platform's own
 * neutral tokens, so `fill` and `ink` are null. Bad badges are never red and never green.
 */
export function badgeLook(a: { rarity: string; tone: string; unlocked: boolean }): { tone: BadgeTone; fill: string | null; ink: string | null } {
  if (!a.unlocked) return { tone: "locked", fill: null, ink: null };
  if (a.tone === "bad") return { tone: "neutral", fill: null, ink: null };
  if (a.rarity === "epic") return { tone: "epic", fill: BADGE_EPIC_FILL, ink: BADGE_EPIC_INK };
  if (a.rarity === "rare") return { tone: "rare", fill: BADGE_RARE_FILL, ink: BADGE_RARE_INK };
  return { tone: "neutral", fill: null, ink: null };
}

/** The theme colour name of the rarity word beside a badge: it follows the badge's own fill (gold, teal, or neutral), so the two never disagree. */
export function badgeTagToken(a: { rarity: string; tone: string; unlocked: boolean }): "premium" | "accent" | "text-secondary" | "text-muted" {
  const { tone } = badgeLook(a);
  return tone === "epic" ? "premium" : tone === "rare" ? "accent" : tone === "locked" ? "text-muted" : "text-secondary";
}
