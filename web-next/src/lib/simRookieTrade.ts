// Twin file: web-next/src/lib/simRookieTrade.ts and mobile/src/lib/simRookieTrade.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// The panels of the yearly rookie draft. Pure, no React. Backend: modules/sim/game_dynasty_view.py (`draft.trade`, the same block as the first draft's).

/** The panels of the yearly rookie draft: the board, and (a game made with draft trades, trading open) the same Trade panel as the first draft's. Null when there is nothing to switch to, so an older save shows no tab. The Trade label carries the offers still open (an ended one is not counted). */
export function simRookieTradeTabs(trade: { open: boolean; offers?: { draft?: { open?: boolean } | null }[] } | null | undefined): { key: "draft" | "trade"; label: string }[] | null {
  if (!trade?.open) return null;
  const waiting = (trade.offers ?? []).filter((o) => o.draft?.open !== false).length;
  return [
    { key: "draft", label: "Draft" },
    { key: "trade", label: waiting ? `Trade ${waiting}` : "Trade" },
  ];
}
