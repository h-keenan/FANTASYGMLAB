/**
 * Which player a GM Plan trade idea points at, so "View details" opens Trade Hub on THAT idea (the one whose package holds this
 * player) instead of the generic Hub. Shared by the app (Trades route param) and the web (?playerId=).
 */
export function tradeIdeaTargetPlayerId(item: { their_player_id?: string | null }): string | undefined {
  return item.their_player_id ? item.their_player_id : undefined;
}

/** True when the idea's package sends or receives this player. */
export function tradeIdeaInvolvesPlayer(
  idea: { package: { send: Array<{ player_id?: string | null }>; receive: Array<{ player_id?: string | null }> } },
  playerId: string | undefined,
): boolean {
  if (!playerId) return false;
  return [...idea.package.send, ...idea.package.receive].some((asset) => asset.player_id === playerId);
}

/**
 * The one way every entry (Today, the deadline card, GM Plan, Do-this-first) opens Trade Hub: on the idea that holds this player
 * when one is known, otherwise on the plain hub. App: the Trades route params; web: `?playerId=` (tradeHubQuery).
 */
export function tradeHubRouteParams(leagueId: string, leagueName: string, playerId?: string | null) {
  return {
    leagueId,
    leagueName,
    initialTab: 'block' as const,
    ...(playerId ? { highlightPlayerId: playerId } : {}),
  };
}

/** The headline player of an idea shown on Today: the first non-pick player it brings in. */
export function tradeIdeaHeadlinePlayerId(idea: { receive: Array<{ id?: string | null; isPick?: boolean }> } | null | undefined): string | undefined {
  const asset = idea?.receive.find((a) => !a.isPick && a.id);
  return asset?.id ?? undefined;
}
