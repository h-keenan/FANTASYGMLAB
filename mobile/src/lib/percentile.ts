import type { ThemeColors } from '../theme';
import { overallRatingBlend } from './overallRatingBands.ts';

/**
 * Shared percentile presentation helpers — extracted out of
 * PlayerDetailScreen so the new MetricCard/PercentileBar components (and the
 * screen's own remaining StatCell usage for Model/Bio/Career) read the exact
 * same amber -> gold -> green ramp instead of two copies drifting apart.
 * Pure presentation only: every value here comes from a percentile the
 * backend already computed (player_quick_view.py) — nothing is recomputed
 * or re-thresholded client-side.
 */

/** 1 -> "1st", 22 -> "22nd", 13 -> "13th". Teens are all "th" regardless of
 * their last digit, which is the case a naive last-digit switch gets wrong. */
export function ordinal(value: number): string {
  const rounded = Math.round(value);
  const lastTwo = Math.abs(rounded) % 100;
  const lastOne = Math.abs(rounded) % 10;
  if (lastTwo >= 11 && lastTwo <= 13) return `${rounded}th`;
  if (lastOne === 1) return `${rounded}st`;
  if (lastOne === 2) return `${rounded}nd`;
  if (lastOne === 3) return `${rounded}rd`;
  return `${rounded}th`;
}

/** "59 rush yards" says nothing about whether 59 is good for the position —
 * this is the peer-group answer the backend attaches to each stat. Absent
 * (null/undefined) whenever the position pool was too small to rank against,
 * in which case nothing renders rather than a made-up number. */
export function percentileLabel(percentile: number | null | undefined): string | null {
  if (percentile === null || percentile === undefined || !Number.isFinite(percentile)) return null;
  return `${ordinal(percentile)} pctl`;
}

function mixHex(from: string, to: string, t: number): string {
  const parse = (hex: string) => [
    parseInt(hex.slice(1, 3), 16),
    parseInt(hex.slice(3, 5), 16),
    parseInt(hex.slice(5, 7), 16),
  ];
  const [r1, g1, b1] = parse(from);
  const [r2, g2, b2] = parse(to);
  const channel = (a: number, b: number) =>
    Math.round(a + (b - a) * t)
      .toString(16)
      .padStart(2, '0');
  return `#${channel(r1, r2)}${channel(g1, g2)}${channel(b1, b2)}`;
}

/** Reads the percentile's color off an amber -> gold -> green ramp so "9th" and
 * "91st" don't arrive in the same flat blue. Anchored on the existing palette
 * (warning/amber at 0, premium at 50, successText at 100; never red) and interpolated
 * channel-wise rather than bucketed into three flat bands, so neighbouring
 * stats stay distinguishable instead of snapping at a cutoff. Anything
 * unrankable keeps the old accentSoft. */
export function percentileColor(percentile: number | null | undefined, colors: ThemeColors): string {
  if (percentile === null || percentile === undefined || !Number.isFinite(percentile)) {
    return colors.accentSoft;
  }
  const clamped = Math.max(0, Math.min(100, percentile));
  if (clamped <= 50) return mixHex(colors.warning, colors.premium, clamped / 50);
  return mixHex(colors.premium, colors.successText, (clamped - 50) / 50);
}

/** The OVR ring/badge tint: the web's `overallRatingTint`
 * (web-next/src/lib/playerPresentation.ts). Bands come from the shared
 * overallRatingBands.ts: warning (amber) at 0 -> premium at 50 -> success at
 * 100, read from the active theme so dark AND light values apply. No red
 * verdicts, so the floor is never `danger`. Differs from `percentileColor`
 * only at the top end (web uses `success`, percentile bars use
 * `successText`), so OVR looks the same on both surfaces. */
export function overallRatingColor(rating: number | null | undefined, colors: ThemeColors): string {
  if (rating === null || rating === undefined || !Number.isFinite(rating)) return colors.accent;
  const { from, to, toPct } = overallRatingBlend(rating);
  return mixHex(colors[from], colors[to], toPct / 100);
}

/** Best team in a group -> 100, worst -> 0. Several backend rank fields
 * (league_rankings.py's power_rank/draft_capital_rank/starter_rank/etc.)
 * only expose a dense rank (1 = best), never a raw 0-100 score, so this is
 * the honest way to turn "rank #3 of 12" into a percentile for the shared
 * percentile color ramp instead of fabricating a score. Originally lived
 * only in MyTeamScreen; promoted here once TeamsScreen needed the exact
 * same rank-to-percentile transform for every team in the league, not just
 * the caller's own. */
export function percentileFromRank(rank: number | null | undefined, totalTeams: number): number | null {
  if (rank == null || totalTeams <= 1) return null;
  return Math.round(((totalTeams - rank) / (totalTeams - 1)) * 100);
}

/** Low / middle / high banding for a percentile ring, same thresholds as the web's metricToneBand
 * (web-next/src/lib/playerPresentation.ts) and the server's _metric_tone_band: under 34, 34 to 66, 67 and up. */
export function metricToneBand(percentile: number | null | undefined): 'low' | 'mid' | 'high' | '' {
  if (percentile === null || percentile === undefined || !Number.isFinite(percentile)) return '';
  if (percentile < 34) return 'low';
  if (percentile < 67) return 'mid';
  return 'high';
}

/** The ring color for a band: amber, gold, green (the web's --value-ring--low / mid / high). No red verdicts, so the floor is amber. */
export function metricRingColor(percentile: number | null | undefined, colors: ThemeColors): string {
  const band = metricToneBand(percentile);
  if (band === 'low') return colors.warning;
  if (band === 'mid') return colors.premium;
  if (band === 'high') return colors.success;
  return colors.accent;
}

/** "#4" for a rank unique to one team, "T4" when 2+ teams share that exact
 * dense rank (see modules.league_rankings.add_rank_tie_metadata /
 * modules.league_workspace_ui._format_rank on the backend — the rank value
 * itself is already correct dense-rank math, this only adds the tie label).
 * Every screen that renders one of the league_rankings-derived team ranks
 * (power/franchise/draft-capital/starter/bench/age/future-draft-capital)
 * should format through this rather than building its own `#${n}` string, so
 * the tie indicator can't drift out of sync between screens. */
export function formatRank(rank: number | null | undefined, tied?: boolean): string {
  if (rank == null || !Number.isFinite(rank) || rank <= 0) return '—';
  return `${tied ? 'T' : '#'}${Math.round(rank)}`;
}

/** Rank position as a 0..1 standing (1st of N = 1, last = 0); null when unknown.
 * Mirrors web-next's rankFill (SnapshotTile). */
export function rankFill(rank: number | null | undefined, size: number | null | undefined): number | null {
  if (rank == null || !size || size < 2 || rank < 1 || rank > size) return null;
  return (size - rank) / (size - 1);
}

/** Share of decided games won (ties count half); null before any game is played. */
export function winShare(wins: number | null | undefined, losses: number | null | undefined, ties?: number | null): number | null {
  const w = wins ?? 0;
  const l = losses ?? 0;
  const t = ties ?? 0;
  const games = w + l + t;
  return games > 0 ? (w + t / 2) / games : null;
}

/** Real, not fabricated: the same percentile the badge text already shows,
 * just given a direction — at/above the 50th percentile reads as a trend
 * up, below it a trend down. Never a week-over-week delta (this app has no
 * such series for most stats). */
export function percentileTrendIcon(percentile: number | null | undefined): 'caret-up' | 'caret-down' | null {
  if (percentile === null || percentile === undefined || !Number.isFinite(percentile)) return null;
  return percentile >= 50 ? 'caret-up' : 'caret-down';
}
