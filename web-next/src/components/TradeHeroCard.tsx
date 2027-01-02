"use client";

import { TradeIdeaCardView } from "@/components/TradeIdeaCard";
import type { TradeIdea } from "@/lib/api";
import { TRADE_HUB_COPY } from "@/lib/tradeHeroView";

/**
 * The Trade hub's top idea (twin of mobile/src/components/TradeHeroCard.tsx): the shared trade card (components/ui/TradeCard.tsx)
 * under a short kicker. Share and "Details" are the card's own buttons; Details opens the rest of the idea in place.
 */
export function TradeHeroCard({
  idea,
  leagueId,
  strategy,
  lens,
  highlighted = false,
}: {
  idea: TradeIdea;
  leagueId: string;
  strategy?: string;
  lens?: string;
  highlighted?: boolean;
}) {
  return (
    <div className="flex flex-col gap-2" data-testid="trade-hub-hero">
      <p className="m-0 text-label font-semibold" style={{ color: "var(--color-text-secondary)" }}>{TRADE_HUB_COPY.heroKicker}</p>
      <TradeIdeaCardView idea={idea} leagueId={leagueId} strategy={strategy} lens={lens} highlighted={highlighted} />
    </div>
  );
}
