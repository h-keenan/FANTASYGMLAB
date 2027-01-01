"use client";

import { Icon } from "@/components/ui/Icon";
import { useState } from "react";

import { HeroCard } from "@/components/ui/HeroCard";
import { Tag } from "@/components/ui/Tag";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { PlayerTap } from "@/components/ui/PlayerOpenContext";
import { PlayerName } from "@/components/PlayerName";
import { Button } from "@/components/Button";
import { Collapse } from "@/components/ui/Presence";
import { ShareTradeButton, TradeIdeaCardView } from "@/components/TradeIdeaCard";
import { useDisplayPreferences } from "@/context/DisplayPreferencesContext";
import type { TradeAsset, TradeIdea } from "@/lib/api";
import { pickCompactLabel } from "@/lib/tradeIdeaPick";
import {
  TRADE_HUB_COPY,
  tradeAssetSub,
  tradeBandTag,
  tradeEdgeText,
  tradeEdgeTone,
  tradeFullRationale,
  tradePartnerTag,
  type TradeEdgeTone,
} from "@/lib/tradeHeroView";

const EDGE_COLOR: Record<TradeEdgeTone, string> = {
  positive: "var(--color-success)",
  caution: "var(--color-warning)",
  neutral: "var(--color-text-primary)",
};

function HeroSide({ label, assets, testId }: { label: string; assets: TradeAsset[]; testId: string }) {
  return (
    <div
      data-testid={testId}
      className="flex min-w-0 flex-1 flex-col items-center gap-2 p-3 text-center"
      style={{ borderRadius: "var(--radius-md, 14px)", background: "color-mix(in srgb, var(--color-text-primary) 6%, transparent)" }}
    >
      {/* The players sit in the middle of the tile and the label on the bottom edge, so a 2-for-1 is two even tiles, not a hole under the lone player. */}
      <div className="flex flex-1 flex-col items-center justify-center gap-2" data-testid={`${testId}-assets`}>
      {assets.map((asset, index) =>
        asset.asset_type === "pick" ? (
          <div key={`pick-${index}`} className="flex flex-col items-center gap-0.5">
            <p className="text-body-lg font-bold" style={{ color: "var(--color-text-primary)" }}>{pickCompactLabel(asset.label, asset.season, asset.round)}</p>
            {asset.projected_range ? <p className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{asset.projected_range}</p> : null}
          </div>
        ) : (
          <PlayerTap
            key={asset.player_id ?? `p-${index}`}
            player={{ id: asset.player_id ?? null, name: asset.name || "Player", position: asset.position, team: asset.team, age: asset.age, tier: asset.tier }}
            className="flex min-w-0 flex-col items-center gap-1 text-center"
          >
            <span className="flex flex-col items-center gap-1" data-testid="trade-hero-player">
              <PlayerAvatarSlot
                player={{ id: asset.player_id ?? null, name: asset.name || "Player", position: asset.position, team: asset.team, age: asset.age, tier: asset.tier }}
                tier={index === 0 ? "sheet" : "card"}
                eager
              />
              <PlayerName name={asset.name} short as="span" className="block text-body-lg font-bold" style={{ color: "var(--color-text-primary)" }} />
              <span className="block text-body-sm" style={{ color: "var(--color-text-secondary)" }}>{tradeAssetSub(asset)}</span>
            </span>
          </PlayerTap>
        ),
      )}
      </div>
      <p className="text-label" style={{ color: "var(--color-text-secondary)" }}>{label}</p>
    </div>
  );
}

/**
 * The Trade hub hero (twin of mobile/src/components/TradeHeroCard.tsx): the top idea as two photo sides (you send,
 * you get), the value edge (green when it favours you, amber when it does not, never red), the rationale in full and
 * two actions. "Details" opens the full idea card in place.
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
  const [open, setOpen] = useState(highlighted);
  const { showExplanations } = useDisplayPreferences();
  const tone = tradeEdgeTone(idea.trade_gain, idea.value_edge_band);
  const partner = tradePartnerTag(idea);
  const why = tradeFullRationale(idea);
  return (
    <div className="flex flex-col gap-3" data-testid="trade-hub-hero">
      <HeroCard
        kicker={TRADE_HUB_COPY.heroKicker}
        title={idea.partner_team_name}
        tag={tradeBandTag(idea.value_edge_band) ?? undefined}
        testId="trade-hero-card"
      >
        <div className="flex items-stretch gap-2">
          <HeroSide label={TRADE_HUB_COPY.youSend} assets={idea.package.send} testId="trade-hero-give" />
          <span aria-hidden="true" className="self-center text-title" style={{ color: "var(--color-text-muted)" }}><Icon name="swap" size="lg" /></span>
          <HeroSide label={TRADE_HUB_COPY.youGet} assets={idea.package.receive} testId="trade-hero-get" />
        </div>
        <div className="flex items-end justify-between gap-3">
          <div>
            <p className="text-label" style={{ color: "var(--color-text-secondary)" }}>{TRADE_HUB_COPY.valueEdge}</p>
            <p data-testid="trade-hero-edge" data-tone={tone} className="text-display font-bold tabular-nums" style={{ color: EDGE_COLOR[tone] }}>
              {tradeEdgeText(idea.trade_gain)}
            </p>
          </div>
          {partner ? <Tag label={partner.label} tone={partner.tone} /> : null}
        </div>
        {showExplanations && why ? (
          <p className="text-body" style={{ color: "var(--color-text-secondary)" }} data-testid="trade-hero-why">
            {why}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <ShareTradeButton idea={idea} leagueId={leagueId} strategy={strategy} lens={lens} />
          <Button variant="secondary" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
            {TRADE_HUB_COPY.details}
          </Button>
        </div>
      </HeroCard>
      <Collapse open={open}>
        <TradeIdeaCardView idea={idea} leagueId={leagueId} strategy={strategy} lens={lens} highlighted={highlighted} />
      </Collapse>
    </div>
  );
}
