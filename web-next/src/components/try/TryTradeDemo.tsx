"use client";

import { PublicTradeAnalyzer } from "@/components/seo/PublicTradeAnalyzer";
import { TRY_TRADE_PRESET } from "@/lib/seo/tradeExample";


/** The real public trade analyzer with the preset trade loaded. */
export default function TryTradeDemo() {
  return <PublicTradeAnalyzer preset={TRY_TRADE_PRESET} />;
}
