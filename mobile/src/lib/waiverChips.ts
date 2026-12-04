/**
 * Short reason chips for a waiver recommendation, mirroring web-next's
 * waiverReasonChips (lib/waiversPresentation.ts). Mapped ONLY from signals
 * the server already computed (modules/faab.py `reasons`: breakout, usage/
 * role trend, depth-chart move, Sleeper trending adds, own need, wire depth,
 * competition; plus injury_replacement_fit). A signal that isn't present
 * produces no chip — nothing is invented. Rule order is display priority
 * (catalysts before own-need).
 */
const CHIP_RULES: Array<[RegExp, (match: RegExpMatchArray) => string]> = [
  [/^Trending on Sleeper/i, () => 'Trending'],
  [/^Usage up (\d+)%/i, (m) => `Usage +${m[1]}%`],
  [/^Breakout/i, () => 'Breakout'],
  [/^Role rising/i, () => 'Role rising'],
  [/^Moved up/i, () => 'Depth chart up'],
  [/^Fills a starting/i, () => 'Fills need'],
  [/^Would start/i, () => 'Would start'],
  [/^Clear best/i, () => 'Best on wire'],
  [/^\d+ teams? (need|needs) /i, () => 'Rival demand'],
];

export function biggerUpgradeChip(lineupPpw: number | null | undefined): string {
  return typeof lineupPpw === 'number' && Number.isFinite(lineupPpw)
    ? `Bigger than your need: +${lineupPpw.toFixed(1)} pts/wk`
    : 'Bigger than your need';
}

/** The "add now" chip: a free agent needs no bid and no waiting (modules/acquisition_status.py). */
export const FREE_AGENT_CHIP = 'Free agent · add now';

export type AcquisitionKind = 'free_agent' | 'waivers' | 'locked' | 'unknown' | 'none';

/** What the server's `acquisition` means for the UI. Missing status (older server) is "none": the row renders as
 * before. Web twin: lib/waiversPresentation.ts. */
export function acquisitionView(player: { acquisition?: string | null; acquisition_reason?: string | null }): {
  kind: AcquisitionKind;
  addNow: boolean;
  reason: string;
} {
  const reason = (player.acquisition_reason ?? '').trim();
  switch (player.acquisition) {
    case 'free_agent_now':
      return { kind: 'free_agent', addNow: true, reason };
    case 'on_waivers':
      return { kind: 'waivers', addNow: false, reason };
    case 'locked_until_waivers':
      return { kind: 'locked', addNow: false, reason };
    case 'unknown':
      return { kind: 'unknown', addNow: false, reason };
    default:
      return { kind: 'none', addNow: false, reason };
  }
}

export function waiverReasonChips(
  player: {
    acquisition?: string | null;
    faab?: { reasons?: string[] } | null;
    sleeper_trending_add?: boolean;
    injury_replacement_fit?: boolean;
    /** Names the starter this add covers for; the row then says "Covers: X" instead of a bare "Injury cover". */
    injury_cover_for?: string | null;
    /** Server: best stash at your top need when nobody on the wire would start there. */
    stash_for_need?: boolean;
    /** Server: worth far more lineup points than the best fix at the biggest need. */
    bigger_upgrade?: boolean;
    lineup_ppw?: number | null;
  },
  max = 2,
): string[] {
  const hits = new Map<string, number>();
  // One line, always first: the add outprices what the team's need would fetch.
  if (player.acquisition === 'free_agent_now') hits.set(FREE_AGENT_CHIP, -2);
  if (player.bigger_upgrade) hits.set(biggerUpgradeChip(player.lineup_ppw), -1);
  if (player.sleeper_trending_add) hits.set('Trending', 0);
  for (const reason of player.faab?.reasons ?? []) {
    CHIP_RULES.some(([pattern, toChip], index) => {
      const match = reason.match(pattern);
      if (match) {
        const chip = toChip(match);
        hits.set(chip, Math.min(index, hits.get(chip) ?? index));
      }
      return Boolean(match);
    });
  }
  if (player.injury_replacement_fit && !player.injury_cover_for) hits.set('Injury cover', CHIP_RULES.length);
  if (player.stash_for_need) hits.set('Stash for need', CHIP_RULES.length + 1);
  return [...hits.entries()]
    .sort((a, b) => a[1] - b[1])
    .map(([chip]) => chip)
    .slice(0, max);
}

/** The row's ONE short reason line: the top reason chip (or the usage flag when nothing else applies) plus how many more
 * the expanded "why" holds. The full list (chips, usage flag, Fit, schedule, bye, handcuff / injury cover, bid history)
 * stays in the expansion. Web twin: lib/waiversPresentation.ts. */
export function waiverReasonLine(
  player: Parameters<typeof waiverReasonChips>[0] & { usage_flag?: { label: string } | null },
): { line: string | null; more: number } {
  const all = [...waiverReasonChips(player, 6), ...(player.usage_flag?.label ? [player.usage_flag.label] : [])];
  return { line: all[0] ?? null, more: Math.max(0, all.length - 1) };
}

export type WaiverRecFilter = 'all' | 'Add' | 'Stash' | 'Watch';

/** Filter pills for "More recommended adds" — by the server's own
 * recommendation_label (waiver_recommendation: Add / Stash / Watch). */
export function filterByRecommendation<T extends { recommendation_label: string }>(
  rows: T[],
  filter: WaiverRecFilter,
): T[] {
  return filter === 'all' ? rows : rows.filter((row) => row.recommendation_label === filter);
}
