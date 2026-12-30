/**
 * The "new trade ideas" glyph on the app menu's Trade Hub row, worked out from what is already known: the live idea count is the
 * number of trade-shaped Priority items in the Today read in the cache (the same count Today's Trades block shows), and the seen
 * count is what this device last stored from the Trade Hub screen (lib/tradeHubSeen.ts, stored in the same unit). No cached Today
 * read means no count and no glyph; the menu never makes a read just to light it.
 */
export function dashboardTradeIdeaCount(data: { items?: ReadonlyArray<{ category?: string; presentation?: { trade_package?: unknown } | null }>; quiet?: boolean } | null | undefined): number | null {
  if (!data || !Array.isArray(data.items)) return null;
  if (data.quiet) return 0;
  return data.items.filter((item) => item.category === 'top_priority' && Boolean(item.presentation?.trade_package)).length;
}

export function tradeIdeaDot(live: number | null, seen: number): boolean {
  return live != null && live > seen;
}
