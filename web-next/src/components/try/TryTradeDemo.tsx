"use client";

import { PublicTradeAnalyzer, type TradePreset } from "@/components/seo/PublicTradeAnalyzer";

/** A realistic dynasty 2-for-1 consolidation, resolved by name against the live value board. */
export const TRY_TRADE_PRESET: TradePreset = {
  send: ["Garrett Wilson", "Travis Etienne"],
  get: ["Ja'Marr Chase"],
  format: "1qb",
};

/** The real public trade analyzer with the preset trade loaded. */
export default function TryTradeDemo() {
  return <PublicTradeAnalyzer preset={TRY_TRADE_PRESET} />;
}
