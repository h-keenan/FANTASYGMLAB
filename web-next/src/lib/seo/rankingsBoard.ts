import { resolvePlayerTier, type PlayerTierId } from "@/lib/playerTier";
import type { PublicPlayer, PublicRatingHistory } from "@/lib/seo/publicValues";

/** One row of the public rankings board. Everything optional is real data or absent, never filled in. */
export interface BoardRow {
  rank: number;
  player: PublicPlayer;
  /** Player page slug; null renders the name as plain text. */
  slug: string | null;
  /** The other format's rank and value (Superflex), when that board has the player. */
  other: { rank: number; value: number } | null;
  /** Change in the 0-99 rating over the last week, from stored daily snapshots. null = no history for him. */
  weekDelta: number | null;
}

export interface BoardTier {
  tierId: PlayerTierId;
  label: string;
  colorVar: string;
  number: number;
  min: number;
  max: number;
  rows: BoardRow[];
}

/** Consecutive rows sharing a stored tier become one tier card. Rows arrive best-first, so a tier is a contiguous run. */
export function groupTiers(rows: readonly BoardRow[]): BoardTier[] {
  const tiers: BoardTier[] = [];
  for (const row of rows) {
    const identity = resolvePlayerTier(row.player.tier);
    const last = tiers[tiers.length - 1];
    if (last && last.tierId === identity.tierId) {
      last.rows.push(row);
      last.min = Math.min(last.min, row.player.score);
      last.max = Math.max(last.max, row.player.score);
    } else {
      tiers.push({ tierId: identity.tierId, label: identity.semanticLabel, colorVar: identity.colorVar, number: tiers.length + 1, min: row.player.score, max: row.player.score, rows: [row] });
    }
  }
  return tiers;
}

const DAY_MS = 86_400_000;

/**
 * Rating change over the last `days` days: latest point minus the newest point at least `days` older. null when the
 * stored history does not reach back that far (a delta is never invented from a shorter span).
 */
export function ratingChange(history: Pick<PublicRatingHistory, "points"> | null, days = 7): number | null {
  const points = history?.points ?? [];
  if (points.length < 2) return null;
  const last = points[points.length - 1];
  const cutoff = Date.parse(last.date) - days * DAY_MS;
  if (Number.isNaN(cutoff)) return null;
  let base: { date: string; rating: number } | null = null;
  for (const p of points) if (Date.parse(p.date) <= cutoff) base = p;
  return base ? last.rating - base.rating : null;
}

/** The movers strip: the largest absolute moves among rows with a real, non-zero change. */
export function biggestMoves(rows: readonly BoardRow[], limit = 3): BoardRow[] {
  return rows
    .filter((r) => r.weekDelta !== null && r.weekDelta !== 0)
    .sort((a, b) => Math.abs(b.weekDelta ?? 0) - Math.abs(a.weekDelta ?? 0) || a.rank - b.rank)
    .slice(0, limit);
}

const SUFFIXES = new Set(["jr.", "sr.", "ii", "iii", "iv", "v"]);
const PARTICLES = new Set(["st.", "van", "von", "de", "la", "mc"]);

/** "Amon-Ra St. Brown" -> "St. Brown", "Malik Nabers" -> "Nabers", "Marvin Harrison Jr." -> "Harrison", "Jaxon Smith-Njigba" -> "JSN". */
export function shortSurname(name: string): string {
  const parts = name.trim().split(/\s+/).filter((p) => !SUFFIXES.has(p.toLowerCase()));
  if (parts.length <= 1) return parts[0] ?? name;
  const last = parts[parts.length - 1];
  // A long hyphenated surname would truncate in a chip: use the initials fans already call him by.
  if (last.includes("-") && last.length > 8) return `${parts[0][0]}${last.split("-").map((p) => p[0]).join("")}`.toUpperCase();
  const before = parts[parts.length - 2];
  return parts.length > 2 && PARTICLES.has(before.toLowerCase()) ? `${before} ${last}` : last;
}

/** Age-curve phrase from the position's calibrated curve (modules/age_profile.py), or null with no curve. */
export function agePhrase(player: Pick<PublicPlayer, "age_phase">): string | null {
  switch (player.age_phase) {
    case "rising":
      return "still rising";
    case "prime":
      return "in his prime";
    case "declining":
      return "past his prime";
    case "cliff":
      return "age-cliff risk";
    default:
      return null;
  }
}

function years(value: number): string {
  return String(Math.round(value));
}

/** The expanded "Age curve" line: where the prime window sits relative to him. */
export function ageCurveDetail(player: Pick<PublicPlayer, "age_phase" | "prime_window">): string | null {
  const window = player.prime_window;
  if (!player.age_phase || !window) return null;
  if (player.age_phase === "rising") return `Prime starts at ${years(window[0])}`;
  if (player.age_phase === "prime") return `Peak through ${years(window[1])}`;
  return `Prime ended at ${years(window[1])}`;
}

/** Row meta line: "SEA · 24 · in his prime"; each part dropped when we do not have it. */
export function metaLine(player: PublicPlayer): string {
  return [player.team, player.age !== null ? String(Math.floor(player.age)) : null, agePhrase(player)].filter(Boolean).join(" · ");
}
