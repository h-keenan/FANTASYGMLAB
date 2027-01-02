"use client";

import { Button } from "@/components/Button";
import { SimTradesTab } from "@/components/SimGameTrades";
import type { SimCtx } from "@/components/SimGameParts";
import type { SimDraftState } from "@/lib/simGame";

/** The words above the draft room's trade panel. One place, so the website and the app say the same thing. */
export const DRAFT_TRADE_WORDS = {
  goToPick: "Go to my pick",
  title: "Trade",
} as const;

/**
 * Trading inside the draft room (a game made with draft trades). A strip with the pick clock stays on top so the time is in view
 * while you read an offer; the offers waiting and the builder are the same ones as in the Trades tab, so Accept / Counter / Decline and
 * the builder's limits are written once. The panel is a tab of its own: it never sits on top of the pick action. It stays mounted
 * once opened (the caller hides it) so a half-built offer is not lost when your turn comes and you go and make the pick. On a computer the clock card is already on the
 * same page, so `clockLine` is null there and the strip only says the rule.
 */
export function SimDraftTrade({ ctx, draft, clockLine, onGoToPick }: { ctx: SimCtx; draft: SimDraftState; clockLine: string | null; onGoToPick: () => void }) {
  const onClock = Boolean(draft.on_the_clock?.is_you) && draft.status === "in_progress";
  return (
    <div className="flex flex-col gap-3" data-testid="draft-trade-panel">
      <div className="glass-surface flex flex-col gap-2 p-3" data-testid="draft-trade-clock">
        {clockLine ? (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-extrabold" style={{ color: "var(--color-accent)" }}>{clockLine}</p>
            {onClock ? <Button size="sm" onClick={onGoToPick}>{DRAFT_TRADE_WORDS.goToPick}</Button> : null}
          </div>
        ) : null}
        {draft.trade?.rules ? <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>{draft.trade.rules}</p> : null}
      </div>
      <SimTradesTab ctx={ctx} seed={null} onSeedUsed={() => undefined} />
    </div>
  );
}
