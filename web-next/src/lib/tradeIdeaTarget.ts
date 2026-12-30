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
