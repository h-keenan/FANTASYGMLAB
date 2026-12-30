import type { TeamRanking } from './api.ts';

/**
 * The real, data-backed read on a team that the league list shows under its name: its archetype, its trade history
 * (only when it has one), and every team signal. Plain muted words, joined by middle dots; nothing here is colored red.
 * These used to be a second Roster Power list under the standings list; one list now carries them.
 */
export function rankingsRowSignals(team: Pick<TeamRanking, 'archetype_label' | 'trade_tendency' | 'team_badges'>): string[] {
  const out: string[] = [];
  if (team.archetype_label) out.push(team.archetype_label);
  if (team.trade_tendency && team.trade_tendency !== 'Neutral') out.push(`Real history of ${team.trade_tendency === 'Seller' ? 'selling' : 'buying'}`);
  for (const badge of team.team_badges ?? []) if (badge) out.push(badge);
  return out;
}
