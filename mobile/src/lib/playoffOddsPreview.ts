/** The Rankings page's Playoff Odds section: the few teams worth showing before "See all". Pure. */
export const ODDS_PREVIEW_COUNT = 3;

export interface OddsPreviewTeam {
  roster_id: string | number;
}

/** The first `count` teams (the server already orders by playoff chance), plus the caller's own team when it sits below them. */
export function oddsPreviewTeams<T extends OddsPreviewTeam>(teams: readonly T[], myRosterId: string, count: number = ODDS_PREVIEW_COUNT): T[] {
  const top = teams.slice(0, count);
  if (!myRosterId || top.some((t) => String(t.roster_id) === myRosterId)) return top;
  const mine = teams.find((t) => String(t.roster_id) === myRosterId);
  return mine ? [...top, mine] : top;
}
