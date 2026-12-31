"use client";

import { GainSplit } from "@/components/ui/GainSplit";
import { offerGainLines } from "@/lib/computedSurface";
import { bandColorVar } from "@/lib/verdictToneCss";
import { useCallback, useEffect, useState } from "react";

import { useLatestGate } from "@/lib/useLatestGate";
import { toUserErrorMessage } from "@/lib/errorMessages";

import { ButtonLink } from "@/components/Button";
import { DeskGrid } from "@/components/ui/DeskColumns";
import { EmptyState } from "@/components/EmptyState";
import { TradeCompactCard } from "@/components/ui/TradeCompactCard";
import { tradeCardAsset } from "@/components/TradeIdeaCard";
import { LoadingScreen } from "@/components/LoadingScreen";
import { PageTitle } from "@/components/PageTitle";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { ToneBadge } from "@/components/ToneBadge";
import { api, type TradeTargetOffer, type TradeTargetResponse } from "@/lib/api";
import { trackFeatureUse } from "@/lib/analytics";
import { offerAnalyzerHref } from "@/lib/tradeOffer";
import { useRouter } from "@/lib/useAppRouter";

const ACCEPT_COLOR: Record<TradeTargetOffer["acceptance"]["label"], string> = {
  Likely: bandColorVar("good"),
  Possible: bandColorVar("caution"),
  "Long shot": bandColorVar("bad"),
};

/**
 * "Build an offer": the user picked a player on ANOTHER team and the engine
 * (GET .../trade-target, modules/trade_target_offers.py) built 2-3 packages:
 * what to send, what the other side should add back, how likely they are to
 * say yes and why. Each card opens in the Trade Analyzer to tweak and share.
 * Pro, gated the same way as Trade Finder. Mobile twin: TradeOfferScreen.tsx.
 */
export function TradeOfferContent({
  leagueId,
  leagueName,
  playerId,
  lens,
}: {
  leagueId: string;
  leagueName: string;
  playerId: string;
  lens: string;
}) {
  const router = useRouter();
  const [result, setResult] = useState<TradeTargetResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  const gate = useLatestGate();

  const load = useCallback(() => {
    const isCurrent = gate.begin();
    setResult(null);
    setError(null);
    if (!playerId) {
      setError("Pick a player on another team to build an offer for.");
      return;
    }
    trackFeatureUse("trade_offer_built", { leagueId, dedupe: false });
    api
      // "auto": the server resolves your team posture (Team Situation first).
      .getTradeTargetOffers(leagueId, playerId, "auto", lens)
      .then((value) => {
        if (isCurrent()) setResult(value);
      })
      .catch((err) => {
        if (isCurrent()) setError(toUserErrorMessage(err, "Could not build an offer."));
      });
  }, [gate, leagueId, playerId, lens]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on mount / when the target changes
    load();
  }, [load]);

  if (error) {
    return (
      <main className="page-shell page-shell-desk">
        <EmptyState title="Could not build an offer." subtitle={error} actionLabel="Try again" onAction={load} />
      </main>
    );
  }
  if (!result) return <LoadingScreen label="your offers" layout="cards" wide />;

  if (result.status === "locked") {
    return (
      <PremiumUpsellCard
        kicker="Build an offer"
        leagueName={leagueName}
        upsell={result.upsell}
        fallbackTitle="Build an offer for any player"
        fallbackBody="Pick a player on another team and Pro builds the offer for you. Upgrade to Pro to unlock it."
      />
    );
  }

  const target = result.target;
  return (
    <main className="page-shell page-shell-desk">
      <header className="flex flex-col gap-1">
        <PageTitle page="Build an Offer" leagueName={leagueName} />
        {result.offers.length > 0 ? (
          <p className="text-sm" style={{ color: "var(--color-text-muted)" }} data-testid="offer-headline">
            {result.headline || (target ? `Offers for ${target.label}` : "")}
          </p>
        ) : null}
      </header>

      {result.status === "error" ? (
        <EmptyState title="The search hit a problem." subtitle={result.headline} actionLabel="Try again" onAction={load} />
      ) : result.offers.length === 0 ? (
        <EmptyState
          title="No offer to show"
          subtitle={result.headline}
          actionLabel={result.status === "not_rostered" ? "Go to Waivers" : undefined}
          onAction={
            result.status === "not_rostered"
              ? () => router.push(`/waivers/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`)
              : undefined
          }
        />
      ) : (
        <DeskGrid className="gap-4">
          {result.offers.map((offer, index) => (
            // An odd last offer takes the whole row from 1440px, so a card is never left beside a hole.
            <div key={offer.rank} className={index === result.offers.length - 1 && index % 2 === 0 && index > 0 ? "desk-span" : undefined}>
              <OfferCard offer={offer} leagueId={leagueId} leagueName={leagueName} />
            </div>
          ))}
        </DeskGrid>
      )}
    </main>
  );
}

export function OfferCard({ offer, leagueId, leagueName }: { offer: TradeTargetOffer; leagueId: string; leagueName: string }) {
  const give = offer.package.send.map((a, i) => tradeCardAsset(a, i));
  const get = offer.package.receive.map((a, i) => tradeCardAsset(a, i));
  return (
    <TradeCompactCard
      testId="offer-card"
      defaultOpen
      title={
        <span className="flex items-center justify-between gap-2">
          <span className="min-w-0 text-sm font-bold">
            Offer {offer.rank}: {offer.title}
          </span>
          <ToneBadge label={`${offer.acceptance.label} to accept`} color={ACCEPT_COLOR[offer.acceptance.label]} title={offer.acceptance.reason} />
        </span>
      }
      give={give}
      get={get}
      netValue={offer.receive_value - offer.send_value}
    >
      {offer.price_note ? (
        <p className="text-sm font-semibold" data-testid="offer-price-note">
          {offer.price_note}
        </p>
      ) : null}
      <GainSplit gains={offerGainLines(offer)} />
      <ul className="flex flex-col gap-1 list-disc pl-5 text-sm" style={{ color: "var(--color-text-secondary)" }}>
        {offer.why.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
      <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        {offer.acceptance.reason}
      </p>
      <ButtonLink
        href={offerAnalyzerHref(leagueId, leagueName, offer)}
        variant="primary"
        fullWidth
        onClick={() => trackFeatureUse("trade_offer_opened_in_analyzer", { leagueId, dedupe: false })}
      >
        Open in Trade Analyzer
      </ButtonLink>
    </TradeCompactCard>
  );
}
