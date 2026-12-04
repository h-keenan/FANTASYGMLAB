/**
 * Waivers-specific presentation helpers — pure ports of small, PURE
 * composition functions from modules/waivers_ui.py and modules/faab.py. No
 * valuation, confidence, or FAAB-math logic lives here: free-agent ranking,
 * confidence_label/confidence_reason, recommendation_label/tone, and the
 * faab block are all already computed server-side
 * (GET .../leagues/{id}/waivers) — these functions only decide how to
 * color/format an already-final value, the same tier of port
 * tradeHubPresentation.ts/myTeamPresentation.ts already are for their pages.
 */

import { injuryTone } from "./myTeamPresentation";
import { formatMoney, formatMoneyRange } from "./money";
import { notReadyReasonMessage } from "./notReadyMessages";
import type { WaiverFaabGuidance, WaiverPlayer } from "./api";
import { faabBand } from "./computedSurface";

/** Same not-ready `reason` values GET .../leagues/{id}/waivers can return —
 * copy matches mobile's WaiversScreen.tsx `reasonMessage` exactly. Shared
 * classification lives in lib/notReadyMessages.ts. */
export function waiversReasonMessage(reason: string): string | null {
  return notReadyReasonMessage(reason, {
    linkAccount: "Link your Sleeper account and join this league from Home to see waivers.",
    emptyRoster: "Your roster in this league looks empty, so there's nothing to weigh adds against yet.",
  });
}

/** modules.waivers_logic.waiver_recommendation's three tones -> this
 * app's existing semantic tokens (same opportunity/information/neutral
 * mapping mobile's recommendationToneColor uses: amber for "Add", cyan for
 * "Stash", muted slate for "Watch"). */
export function recommendationToneColor(tone: string | null | undefined): string {
  if (tone === "opportunity") return "var(--color-accent)";
  if (tone === "information") return "var(--color-accent)";
  return "var(--color-text-secondary)";
}

/** modules.waivers_ui.waiver_confidence_label's High/Medium/Low -> the same
 * tone vocabulary the recommendation pill above uses, so a Priority Add's
 * confidence reads in the same amber/"real signal" register as its Add/
 * Stash/Watch pill rather than a fourth ad hoc color. */
export function confidenceColor(label: string | null | undefined): string {
  const normalized = (label ?? "").trim().toLowerCase();
  if (normalized === "high") return "var(--color-accent)";
  if (normalized === "low") return "var(--color-text-muted)";
  return "var(--color-accent)";
}

/** Byte-for-byte port of modules/faab.py's FaabGuidance.as_label() split
 * into a prominent bid figure + a quieter budget-context caption, mirroring
 * mobile's FAABGuidance.tsx exactly (dollars when the league's remaining
 * budget is known, a percent-of-pool range otherwise) so this never
 * diverges from — or overstates the certainty of — the server's own
 * rule-of-thumb heuristic. */
export function faabIsBid(faab: WaiverFaabGuidance | null | undefined): faab is WaiverFaabGuidance {
  return faab != null && faab.applicable !== false;
}

/** Non-FAAB leagues (Sleeper rolling / reverse-standings waivers): no
 * dollars, only a claim label. Missing guidance renders the same way. */
export function waiverClaimText(faab: WaiverFaabGuidance | null | undefined): { primary: string; secondary: string } {
  const mode = faab?.waiver_mode;
  return {
    primary: "Waiver claim",
    secondary:
      mode === "rolling"
        ? "Rolling waivers · no FAAB"
        : mode === "reverse_standings"
          ? "Reverse-standings waivers · no FAAB"
          : "No FAAB bid",
  };
}

export function faabRangeText(faab: WaiverFaabGuidance | null | undefined): { primary: string; secondary: string } {
  if (!faabIsBid(faab)) return waiverClaimText(faab);
  const hasDollars = faab.dollars_known && faab.remaining != null;
  const band = faabBand(faab);
  return {
    primary: hasDollars ? formatMoneyRange(band.low, band.high) : `${faab.pct_low}–${faab.pct_high}%`,
    secondary: hasDollars && faab.remaining != null ? `of ${formatMoney(faab.remaining)} remaining` : "of remaining FAAB",
  };
}

/** Raw Sleeper injury_status ("questionable"/"out"/"ir"/...) -> a display
 * label + tone, reusing myTeamPresentation.ts's injuryTone (same
 * football_assets.py tone resolution) once the raw code is title-cased into
 * the label that function expects, instead of a second status->tone map. */
export function waiverInjuryDisplay(status: string | null | undefined): {
  label: string | null;
  tone: "warning" | "danger" | "neutral" | "success";
} {
  const trimmed = (status ?? "").trim();
  if (!trimmed) return { label: null, tone: "neutral" };
  const label = trimmed.charAt(0).toUpperCase() + trimmed.slice(1).toLowerCase();
  return { label, tone: injuryTone(label) };
}

/** modules.waivers_ui.annotate_sleeper_trending_add's pill copy — same
 * "Sleeper," never "in your league" framing (cross-league, last-24h signal,
 * not scoped to this league). */
export function trendingAddLabel(player: {
  sleeper_trending_add: boolean;
  sleeper_trending_add_count: number | null;
}): string | null {
  if (!player.sleeper_trending_add) return null;
  const count = player.sleeper_trending_add_count;
  return count ? `Trending on Sleeper +${count.toLocaleString()}` : "Trending on Sleeper";
}

/** The free-agent row's trailing context line: an injury-replacement note
 * takes priority over the plain opponent/opportunity-label context
 * (mirrors mobile's WaiversScreen.tsx contextLine derivation). */
export function freeAgentContextLine(player: WaiverPlayer): string | null {
  if (player.injury_replacement_fit && player.injury_replacement_note) {
    return player.injury_replacement_note;
  }
  if (player.opponent) {
    return `${player.opponent_is_home ? "vs" : "@"} ${player.opponent}`;
  }
  return player.opportunity_label ?? null;
}

export function formatWaiverScore(score: number | null | undefined): string {
  return score !== null && score !== undefined ? String(Math.round(score)) : "—";
}

/** Short chips for a recommendation, mapped ONLY from signals the server
 * already computed (modules/faab.py `reasons`: breakout, usage/role trend,
 * depth-chart move, Sleeper trending adds, own need, wire depth,
 * competition; plus injury_replacement_fit). Nothing is invented: a signal
 * that isn't present produces no chip. Catalyst signals come first. */
const CHIP_RULES: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [/^Trending on Sleeper/i, () => "Trending"],
  [/^Usage up (\d+)%/i, (m) => `Usage +${m[1]}%`],
  [/^Breakout/i, () => "Breakout"],
  [/^Role rising/i, () => "Role rising"],
  [/^Moved up/i, () => "Depth chart up"],
  [/^Fills a starting/i, () => "Fills need"],
  [/^Would start/i, () => "Would start"],
  [/^Clear best/i, () => "Best on wire"],
  [/^\d+ teams? (need|needs) /i, () => "Rival demand"],
];

export function biggerUpgradeChip(lineupPpw: number | null | undefined): string {
  return typeof lineupPpw === "number" && Number.isFinite(lineupPpw)
    ? `Bigger than your need: +${lineupPpw.toFixed(1)} pts/wk`
    : "Bigger than your need";
}

/** The "add now" chip: a free agent needs no bid and no waiting (modules/acquisition_status.py). */
export const FREE_AGENT_CHIP = "Free agent · add now";

export type AcquisitionKind = "free_agent" | "waivers" | "locked" | "unknown" | "none";

/** What the server's `acquisition` means for the UI: the status kind, whether the row's action is "Add now" (free agent)
 * or a claim, and the one-line reason. Missing status (older server) is "none": the row renders as before. Mobile twin:
 * lib/waiverChips.ts. */
export function acquisitionView(player: { acquisition?: string | null; acquisition_reason?: string | null }): {
  kind: AcquisitionKind;
  addNow: boolean;
  reason: string;
} {
  const reason = (player.acquisition_reason ?? "").trim();
  switch (player.acquisition) {
    case "free_agent_now":
      return { kind: "free_agent", addNow: true, reason };
    case "on_waivers":
      return { kind: "waivers", addNow: false, reason };
    case "locked_until_waivers":
      return { kind: "locked", addNow: false, reason };
    case "unknown":
      return { kind: "unknown", addNow: false, reason };
    default:
      return { kind: "none", addNow: false, reason };
  }
}

/** The bid pill's text: a free agent has no bid, everyone else keeps the bid/claim range. */
export function waiverBidPillText(player: { acquisition?: string | null; faab?: WaiverFaabGuidance | null }): {
  primary: string;
  secondary: string;
  isBid: boolean;
} {
  if (player.acquisition === "free_agent_now") return { primary: "No bid", secondary: "Free agent", isBid: false };
  const { primary, secondary } = faabRangeText(player.faab);
  return { primary, secondary, isBid: faabIsBid(player.faab) };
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
  // Rule order is the display priority (catalysts before own-need), not the
  // order the server listed the reasons in.
  const hits = new Map<string, number>();
  // One line, always first: the add outprices what the team's need would fetch.
  if (player.acquisition === "free_agent_now") hits.set(FREE_AGENT_CHIP, -2);
  if (player.bigger_upgrade) hits.set(biggerUpgradeChip(player.lineup_ppw), -1);
  if (player.sleeper_trending_add) hits.set("Trending", 0);
  for (const reason of player.faab?.reasons ?? []) {
    CHIP_RULES.some(([pattern, toChip], index) => {
      const match = reason.match(pattern);
      if (match) hits.set(toChip(match), Math.min(index, hits.get(toChip(match)) ?? index));
      return Boolean(match);
    });
  }
  if (player.injury_replacement_fit && !player.injury_cover_for) hits.set("Injury cover", CHIP_RULES.length);
  if (player.stash_for_need) hits.set("Stash for need", CHIP_RULES.length + 1);
  return [...hits.entries()].sort((x, y) => x[1] - y[1]).map(([chip]) => chip).slice(0, max);
}

/** The row's ONE short reason line: the top reason chip (or the usage flag when nothing else applies) plus how many more
 * the expanded "why" holds. The full list (chips, usage flag, Fit, schedule, bye, handcuff / injury cover, bid history)
 * stays in the expansion. Mobile twin: lib/waiverChips.ts. */
export function waiverReasonLine(
  player: Parameters<typeof waiverReasonChips>[0] & { usage_flag?: { label: string } | null },
): { line: string | null; more: number } {
  const all = [...waiverReasonChips(player, 6), ...(player.usage_flag?.label ? [player.usage_flag.label] : [])];
  return { line: all[0] ?? null, more: Math.max(0, all.length - 1) };
}

export type WaiverRecFilter = "all" | "Add" | "Stash" | "Watch";

/** Filter pills for "More recommended adds" — by the server's own
 * recommendation_label (waiver_recommendation: Add / Stash / Watch). */
export function filterByRecommendation<T extends { recommendation_label: string }>(
  rows: T[],
  filter: WaiverRecFilter,
): T[] {
  return filter === "all" ? rows : rows.filter((row) => row.recommendation_label === filter);
}
