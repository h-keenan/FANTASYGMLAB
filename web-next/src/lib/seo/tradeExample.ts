import type { TradePreset } from "@/components/seo/PublicTradeAnalyzer";

/** A realistic dynasty 2-for-1 consolidation, resolved by name against the live value board (the /try/trade page and the public analyzer's example). */
export const TRY_TRADE_PRESET: TradePreset = {
  send: ["Garrett Wilson", "Travis Etienne"],
  get: ["Ja'Marr Chase"],
  format: "1qb",
};
