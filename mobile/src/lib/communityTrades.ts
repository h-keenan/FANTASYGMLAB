/**
 * Community "craziest trades this week" feed: the one place its copy and its
 * pure logic live (import-free, byte-identical twin of mobile/src/lib/communityTrades.ts).
 * Web renders it in CommunityTradesContent; the app in CommunityTradesFeed.
 * The reaction emoji themselves come from the server (reaction_emoji), never from here.
 */

export const COMMUNITY_FEED_TITLE = "Craziest trades this week";
export const COMMUNITY_FEED_INFO =
  'Craziest trades this week: real confirmed trades from other users\' leagues, always shown as "Team A" and "Team B", never a real team or user name. Flagged here because our own trade-grading system found an unexpectedly good or bad outcome once the trade had a few weeks to play out, the same system behind your own Trade History.';
export const COMMUNITY_EMPTY_TITLE = "No standout trades yet.";
export const COMMUNITY_EMPTY_SUBTITLE = "Check back once more confirmed trades across the app have had a few weeks to play out.";
export const COMMUNITY_TRADE_HEADLINE = "Team A traded with Team B";
export const COMMUNITY_SIDE_SENT = "Team A sent";
export const COMMUNITY_SIDE_RECEIVED = "Team A received";
export const COMMUNITY_EDGE_LEFT = "Team B ahead";
export const COMMUNITY_EDGE_RIGHT = "Team A ahead";
export const COMMUNITY_REACT_FAILED = "Could not save your reaction. It was undone.";
export const COMMUNITY_REPORT_FAILED = "Could not send your report. Try again.";

/** Structural slice of CommunityTradeItem this module needs (keeps the file import-free). */
export interface ReactableTrade {
  reactions: Record<string, number>;
  my_reactions: string[];
}

/**
 * Flip the viewer's reaction on one trade, optimistically. It is its own
 * inverse: applying it twice returns the original counts, so a failed request
 * reverts by calling it again (no snapshot needed, safe with other taps in flight).
 */
export function toggleReaction<T extends ReactableTrade>(item: T, emoji: string): T {
  const active = item.my_reactions.includes(emoji);
  const nextCount = Math.max(0, (item.reactions[emoji] ?? 0) + (active ? -1 : 1));
  const reactions = { ...item.reactions, [emoji]: nextCount };
  if (nextCount === 0) delete reactions[emoji];
  const my_reactions = active ? item.my_reactions.filter((e) => e !== emoji) : [...item.my_reactions, emoji];
  return { ...item, reactions, my_reactions };
}

/** Toggle one trade inside a list, leaving the others untouched. */
export function toggleReactionInList<T extends ReactableTrade & { id: string }>(list: T[], id: string, emoji: string): T[] {
  return list.map((item) => (item.id === id ? toggleReaction(item, emoji) : item));
}

/** The server action for the tap: remove when already reacted, else add. */
export function reactionAction(item: ReactableTrade, emoji: string): "add" | "remove" {
  return item.my_reactions.includes(emoji) ? "remove" : "add";
}

/** True when a react response means the write did not land (a thrown request is handled by the caller). */
export function reactionFailed(result: { ok?: boolean } | null | undefined): boolean {
  return !result || result.ok === false;
}

/** True when a report response means the server did not take it (a thrown request is handled by the caller). The trade is hidden only after it was taken. */
export function reportFailed(result: { ok?: boolean } | null | undefined): boolean {
  return !result || result.ok !== true;
}

/** "+3.2 PPR pts/wk edge since the trade · +12% value trend edge" (same rounding as Trade History). */
export function communityVerdictDetail(result: {
  production: { avg_net_per_week: number } | null;
  value: { net_delta_pct: number } | null;
}): string {
  const parts: string[] = [];
  if (result.production) {
    const avg = result.production.avg_net_per_week;
    parts.push(`${avg > 0 ? "+" : ""}${avg.toFixed(1)} PPR pts/wk edge since the trade`);
  }
  if (result.value) {
    const net = result.value.net_delta_pct;
    parts.push(`${net > 0 ? "+" : ""}${net.toFixed(0)}% value trend edge`);
  }
  return parts.join(" · ");
}

/** Accessible name for a reaction button, e.g. "emoji 5, you reacted. Tap to remove". */
export function reactionLabel(emoji: string, count: number, active: boolean): string {
  const base = count > 0 ? `${emoji} ${count}` : emoji;
  return active ? `${base}, you reacted. Tap to remove` : `${base}. Tap to react`;
}
