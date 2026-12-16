"use client";

import { useEffect } from "react";

import { ButtonLink } from "@/components/Button";
import { CompactModule } from "@/components/ui/CompactModule";
import { useExperienceLevel } from "@/context/ExperienceLevelContext";
import { trackBridgeCardTapped, trackBridgeCardViewed } from "@/lib/beginnerAnalytics";
import { BRIDGE_CARD, bridgeCardSummary, bridgeMilestone, showsBridgeCard } from "@/lib/beginnerBridge";
import { GUIDE_WEB_PATH } from "@/lib/firstLeagueGuide";

/**
 * "Ready for a real league?": ONE compact card on the practice-season home, for new_to_fantasy and beginner accounts
 * only, once three weeks are finished or the season is done. It opens the existing "Start your first league" guide
 * (app/start-your-first-league), not a second guide. Rules and copy: lib/beginnerBridge.ts. Mobile twin: components/BridgeCard.tsx.
 */
export function BridgeCard({ game }: { game: { phase?: string | null; week?: number | null } }) {
  const { level } = useExperienceLevel();
  const milestone = bridgeMilestone(game);
  const visible = showsBridgeCard(level, milestone) && milestone !== null;
  useEffect(() => {
    if (visible && milestone) trackBridgeCardViewed(milestone);
  }, [visible, milestone]);
  if (!visible || !milestone) return null;
  return (
    <CompactModule id="sim.bridge_card" testId="bridge-card" title={BRIDGE_CARD.title} icon="today" parts={[{ key: "s", text: bridgeCardSummary(milestone) }]}>
      <div className="flex flex-col gap-3">
        <p className="m-0 text-sm" style={{ color: "var(--color-text-secondary)" }}>
          {BRIDGE_CARD.body}
        </p>
        <ButtonLink href={GUIDE_WEB_PATH} variant="primary" onClick={() => trackBridgeCardTapped(milestone)} data-testid="bridge-card-cta">
          {BRIDGE_CARD.cta}
        </ButtonLink>
      </div>
    </CompactModule>
  );
}
