"use client";

import { useEffect, useLayoutEffect, useState } from "react";

import { TickNumber } from "@/components/TickNumber";
import { ToneBadge } from "@/components/ToneBadge";
import { TradeCompactCard } from "@/components/ui/TradeCompactCard";
import {
  LANDING_SAMPLE,
  LANDING_SAMPLE_BALANCE,
  LANDING_SAMPLE_FOOTNOTE,
  LANDING_SAMPLE_LABEL,
  landingSampleAsset,
} from "@/lib/landingSample";

const fmt = (n: number) => Math.round(n).toLocaleString();
const fmtSigned = (n: number) => `${n >= 0 ? "+" : "-"}${Math.round(Math.abs(n)).toLocaleString()}`;

/**
 * The landing hero: the REAL trade card (ui/TradeCompactCard) on sample data. On first paint the balance meter fills
 * from the centre and the values count up (TickNumber + FairnessMeterRow, the shared motion tokens in lib/motion).
 * The server HTML carries the final numbers; before first paint on the client they drop to zero and animate back,
 * unless the visitor prefers reduced motion, in which case nothing moves.
 */
export function LandingTradeHero() {
  const [shown, setShown] = useState(true);
  useLayoutEffect(() => {
    const reduced = typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Deliberate pre-paint reset: the counted-up state must start from zero before the browser paints the sample.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!reduced) setShown(false);
  }, []);
  useEffect(() => {
    if (shown) return;
    const id = window.requestAnimationFrame(() => setShown(true));
    return () => window.cancelAnimationFrame(id);
  }, [shown]);

  const give = shown ? LANDING_SAMPLE.give.value : 0;
  const get = shown ? LANDING_SAMPLE.get.value : 0;
  const balance = shown ? LANDING_SAMPLE_BALANCE : 0;
  return (
    <div className="lp-trade" data-testid="landing-trade-hero">
      <TradeCompactCard
        testId="landing-trade-card"
        title={
          <span className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-2">
              <ToneBadge label="Trade idea" color="var(--color-accent)" />
              <span className="text-xs font-bold" style={{ color: "var(--color-text-secondary)" }}>
                Balance <TickNumber value={balance} decimals={0} format={fmtSigned} style={{ color: "var(--color-success)" }} testId="landing-trade-balance" />
              </span>
            </span>
            <span className="text-xs font-bold" style={{ color: "var(--color-text-muted)" }} data-testid="landing-trade-sample-label">
              {LANDING_SAMPLE_LABEL}
            </span>
          </span>
        }
        give={[landingSampleAsset("give", give, <TickNumber value={give} decimals={0} format={fmt} />)]}
        get={[landingSampleAsset("get", get, <TickNumber value={get} decimals={0} format={fmt} />)]}
      />
      <p className="lp-trade-foot">{LANDING_SAMPLE_FOOTNOTE}</p>
    </div>
  );
}
