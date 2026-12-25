/**
 * Pure copy and gating for the Today injury-impact block ("why is my health flag up"). Byte-identical twin of
 * mobile/src/lib/teamHealthView.ts. Both platforms read the same `team_snapshot` fields the dashboard already returns
 * (health_flag, key_injuries_summary, top_injury_impact_summary, top_injury_impact_players); nothing is invented here.
 */

import type { InjuryImpactPlayer, TeamSnapshot } from "./api";

export const TEAM_HEALTH_COPY = {
  fallbackTitle: "Health context",
  keyInjuries: "Key injuries:",
  drivingFlag: "Driving the flag",
} as const;

/** True when a snapshot has anything worth rendering as injury/health context. */
export function hasHealthContext(snapshot: TeamSnapshot | null | undefined): boolean {
  if (!snapshot) return false;
  const players = snapshot.top_injury_impact_players ?? [];
  const keyInjuries = snapshot.key_injuries_summary?.trim() ?? "";
  const fallbackSummary = snapshot.top_injury_impact_summary?.trim() ?? "";
  return players.length > 0 || Boolean(keyInjuries) || Boolean(fallbackSummary);
}

/** The block's heading: the engine's health flag, or the neutral fallback. */
export function teamHealthTitle(snapshot: TeamSnapshot): string {
  return snapshot.health_flag?.trim() || TEAM_HEALTH_COPY.fallbackTitle;
}

/** "Key injuries: ..." caption, or "" when the engine sent none. */
export function teamHealthKeyInjuries(snapshot: TeamSnapshot): string {
  const keyInjuries = snapshot.key_injuries_summary?.trim() ?? "";
  return keyInjuries ? `${TEAM_HEALTH_COPY.keyInjuries} ${keyInjuries}` : "";
}

/** The "why" part of one player's line: status, roster relevance, impact, and a freshness caveat only when it undercuts the read. */
export function injuryImpactContextLine(player: InjuryImpactPlayer): string {
  const status = player.injury_status || player.injury_level;
  return [
    status,
    player.roster_relevance,
    player.impact_contribution != null ? `impact ${player.impact_contribution}` : "",
    ["stale", "aging", "update unknown"].includes(player.freshness_label) ? player.freshness_label : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
