import type { TradeIdea } from './api';

/** A stable identity for a trade idea: who the partner is and exactly which assets move each way (order does not matter). */
export function tradeIdeaKey(idea: Pick<TradeIdea, 'partner_team_name' | 'partner_roster_id' | 'package'> & { source_roster_id?: string }): string {
  const assets = (list: ReadonlyArray<{ player_id?: string; label?: string; name?: string }> | undefined) =>
    (list ?? [])
      .map((a) => a.player_id ?? a.label ?? a.name ?? '')
      .sort()
      .join(',');
  return [idea.source_roster_id ?? '', idea.partner_roster_id ?? idea.partner_team_name ?? '', assets(idea.package?.send), assets(idea.package?.receive)].join('|');
}

/**
 * Keys for a list of ideas: each idea's own key, with a count suffix only if the very same idea appears twice. A card's open
 * state is keyed by this, so a list that reorders or loses its first card never hands one idea's open state to another.
 */
export function tradeIdeaKeys(ideas: ReadonlyArray<Parameters<typeof tradeIdeaKey>[0]>): string[] {
  const seen = new Map<string, number>();
  return ideas.map((idea) => {
    const base = tradeIdeaKey(idea);
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return n === 0 ? base : `${base}#${n}`;
  });
}
