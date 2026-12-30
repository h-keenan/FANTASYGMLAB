import { Button } from "@/components/Button";
import { deltaBand } from "@/lib/verdictTone";
import { bandColorVar } from "@/lib/verdictToneCss";
import { BEGINNER_HELP } from "@/lib/experienceCopy";
import { TradeCompactCard, type TradeCardAsset } from "@/components/ui/TradeCompactCard";
import { tradeIdeaGainText } from "@/lib/tradeIdeaSummary";
import { partnerFitLine, pickCompactLabel, pickProjectionLine } from "@/lib/tradeIdeaPick";
import { ManagerTendenciesCard } from "@/components/ManagerTendenciesCard";
import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { api, type TradeAsset, type TradeIdea } from "@/lib/api";
import { InfoMark } from "@/components/ui/InfoMark";
import { ToneBadge } from "@/components/ToneBadge";
import { IdeaPosture } from "@/components/IdeaPosture";
import { RosterOverflowNote } from "@/components/SuggestedDrop";
import { LeanBarMeter } from "@/components/LeanBarMeter";
import { TradeOddsEffect } from "@/components/TradeOddsEffect";
import { PlayerTap } from "@/components/ui/PlayerOpenContext";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { TeamNameLink } from "@/components/TeamNameLink";
import { TradeCategoryGlyph } from "@/components/TradeCategoryGlyph";
import { ConfidenceMeter } from "@/components/ConfidenceMeter";
import { LEVEL_SEGMENTS, levelColor } from "@/lib/tradeHubPresentation";
import { useDisplayPreferences } from "@/context/DisplayPreferencesContext";
import { useExperienceCopy } from "@/context/ExperienceLevelContext";
import { isCompletedShare } from "@/lib/shareImage";
import { useShareImage } from "@/lib/useShareImage";
import { trackUse } from "@/lib/analytics";
import { ideaTags, shortReason } from "@/lib/tradeHubFilters";
import {
  LOW_CONFIDENCE_USER_NOTE,
  confidenceLevel,
  fairnessBandColor,
  formatTradeGain,
  realismLevel,
  tradeIdeaShareRecord,
  tradeIdeaShareText,
} from "@/lib/tradeHubPresentation";
import { PlayerName } from "@/components/PlayerName";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import { motionSafeScrollBehavior } from "@/lib/scrollBehavior";

const ManagerProfileSheet = dynamic(() => import("@/components/ManagerProfileSheet").then((m) => m.ManagerProfileSheet), { ssr: false });

/**
 * Shares the branded trade card PNG (app/share-card/trade, drawn by
 * web-next from the app's design tokens) via the Files-capable Web Share
 * API when this idea/league/browser supports it, falling back to the text
 * share, then a clipboard copy (lib/shareImage).
 */
export function ShareTradeButton({
  idea,
  leagueId,
  strategy = "retool",
  lens = "Dynasty",
  cardImage = true,
}: {
  idea: TradeIdea;
  /** False for an idea that is not on the caller's Trade Hub board (Trade Finder results, All Trades): the branded card is drawn
   * only for a board idea, so these share as text instead of offering a picture that cannot be made. */
  cardImage?: boolean;
  /** Needed to fetch the branded share-card PNG — omitted (e.g. in an
   * older caller) simply skips straight to the text-only share path. */
  leagueId?: string;
  strategy?: string;
  lens?: string;
}) {
  const [copied, setCopied] = useState(false);
  const recommendationId = idea.recommendation_id;
  const canBuild = Boolean(cardImage && leagueId && recommendationId);

  // Records the share for the later "Did this trade happen?" prompt, same
  // as mobile's TradeSharePreviewModal.recordShare: fire-and-forget, once
  // per completed share (no dedupe, as on mobile; the prompt's "Didn't
  // send" answer covers a share that never really went out). Skipped
  // without a leagueId, since the endpoint is league-scoped.
  const recordShare = () => {
    trackUse("share_card", "shared", { leagueId, props: { item_kind: "trade_idea" } });
    if (!leagueId) return;
    void api.recordTradeShare(leagueId, tradeIdeaShareRecord(idea, lens)).catch(() => {});
  };

  // The PNG is pre-rendered once the card is on screen so the tap can call
  // navigator.share({files}) inside the user gesture (iOS Safari).
  const { observe, onClick: onShare, busy: preparingImage, label, status } = useShareImage({
    cacheKey: canBuild ? `trade:${leagueId}:${recommendationId}:${strategy}:${lens}` : null,
    build: canBuild ? () => api.getTradeHubIdeaShareCardBlob(leagueId!, recommendationId!, strategy, lens) : undefined,
    filename: `fantasydesk-trade-${recommendationId ?? "idea"}.png`,
    text: tradeIdeaShareText(idea),
    title: `Trade idea vs. ${idea.partner_team_name}`,
    itemKind: "trade_idea",
    leagueId,
    lazy: true,
    onOutcome: (outcome) => {
      if (isCompletedShare(outcome)) recordShare();
      if (outcome === "copied" || outcome === "copied-image" || outcome === "saved-image") {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    },
  });

  return (
    <>
    <Button
      ref={observe}
      variant="secondary"
      onClick={onShare}
      disabled={preparingImage}
      // coridian_, 2026-10-18: "The share trade button is still just text": it is a real bordered button now,
      // and since the UI consistency audit 4 it is the shared secondary accent Button, not a hand-rolled copy.
      className="flex-1 gap-1.5"
    >
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7" />
        <path d="M16 6l-4-4-4 4" />
        <path d="M12 2v13" />
      </svg>
      {copied ? "Copied!" : label("Share Trade")}
    </Button>
    {status ? (
      <p role="status" className="basis-full w-full text-xs" style={{ color: "var(--color-text-muted)" }}>
        {status}
      </p>
    ) : null}
    </>
  );
}

/**
 * The "You Send / You Get" trade-idea card — ports modules/trade_hub_ui.py's
 * render_trade_idea_card. Extracted out of TradeHubContent.tsx (Revision 17
 * CSS/redundancy cleanup pass) so Trade Finder's results
 * (TradeFinderContent.tsx) can render the exact same card for the exact same
 * wire shape (both .../trade-hub and .../trade-finder serialize through
 * modules.trade_hub_engine's shared card projection) instead of forking a
 * second copy of ~180 lines of card markup. Trade Hub is still the only
 * caller that passes a card with `category`/`impact_tag`/
 * `landed_gm_target_player_ids` populated with real content — Trade Finder's
 * engine call doesn't score against a GM Target list or a passive-board
 * category taxonomy, so those sections simply don't render for it, exactly
 * as they wouldn't render for any idea where the server sends empty values.
 */

export function ReasoningTags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {tags.map((tag) => (
        <span
          key={tag}
          className="px-1.5 py-0.5 text-xs font-bold"
          style={{ background: "var(--color-surface-muted)", color: "var(--color-text-secondary)" }}
        >
          {tag}
        </span>
      ))}
    </div>
  );
}

export function tradeCardAsset(asset: TradeAsset, index: number, open?: (asset: TradeAsset) => void): TradeCardAsset {
  if (asset.asset_type === "pick") {
    return { key: `pick-${index}`, pickLabel: pickCompactLabel(asset.label, asset.season, asset.round), pickDetail: pickProjectionLine(asset), value: asset.score ?? null };
  }
  return {
    key: asset.player_id ?? `p-${index}`,
    player: { id: asset.player_id ?? null, name: asset.name || "Player", position: asset.position, team: asset.team, age: asset.age, tier: asset.tier },
    detail: [asset.team, asset.age ? `Age ${asset.age}` : null].filter(Boolean).join(" · ") || null,
    value: asset.score ?? null,
    ovr: asset.overall_rating ?? null,
    onOpen: open && asset.player_id ? () => open(asset) : undefined,
  };
}

export function TradeIdeaCardView({
  idea,
  leagueId,
  strategy,
  lens,
  highlighted = false,
  cardImage = true,
}: {
  idea: TradeIdea;
  /** See ShareTradeButton: false when the idea is not on the Trade Hub board. */
  cardImage?: boolean;
  leagueId?: string;
  strategy?: string;
  lens?: string;
  /** Recommendation-compliance audit, Check 3 — true when a GM Plan/
   * Dashboard trade tile named this exact idea (TradeHubContent matches its
   * ?playerId= against this idea's give/get package). Auto-expands the
   * package, scrolls it into view, and marks it, instead of leaving the
   * user to find it among every other idea on the board. */
  highlighted?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const { openPlayer } = usePlayerQuickView();
  const openAsset = (asset: TradeAsset) => {
    if (asset.player_id) openPlayer({ ...asset, player_id: asset.player_id, sourceLabel: "Trade Board", leagueId });
  };
  useEffect(() => {
    if (highlighted && ref.current && typeof ref.current.scrollIntoView === "function") {
      ref.current.scrollIntoView({ behavior: motionSafeScrollBehavior(), block: "center" });
    }
  }, [highlighted]);
  const gain = idea.trade_gain;
  const deltaText = formatTradeGain(gain);
  const deltaColor = gain > 0 ? bandColorVar(deltaBand(gain)) : "var(--color-text-secondary)";
  const isLowConfidence = idea.confidence_label.trim().toLowerCase() === "low";
  const landedNames = (idea.landed_gm_target_player_ids || [])
    .map((playerId) => idea.package.receive.find((asset) => asset.player_id === playerId)?.name)
    .filter((name): name is string => Boolean(name));

  const confidenceLvl = confidenceLevel(idea.confidence_label);
  const realismLvl = realismLevel(idea.market_realism_label);
  const copy = useExperienceCopy();
  const { showExplanations } = useDisplayPreferences();

  const tags = ideaTags(idea);
  const reason = shortReason(idea.rationale);
  const moreReason = (idea.rationale || "").trim().slice(reason.length).trim();

  return (
    <div
      ref={ref}
      data-highlighted={highlighted ? "true" : undefined}
      style={highlighted ? { outline: "2px solid var(--color-accent)", outlineOffset: "2px" } : undefined}
    >
    <TradeCompactCard
      testId="trade-idea-card"
      mode="desk"
      giveLabel="You send"
      getLabel="You get"
      title={
        <span className="flex items-center gap-2 min-w-0">
          <span className="min-w-0 flex-1">
            <TeamNameLink leagueId={leagueId} rosterId={idea.partner_roster_id} name={idea.partner_team_name} avatarUrl={idea.partner_team_avatar_url} showAvatar avatarSize={24} />
          </span>
          <span className="shrink-0 font-black" style={{ color: deltaColor }}>{tradeIdeaGainText(gain)}</span>
        </span>
      }
      give={idea.package.send.map((a, i) => tradeCardAsset(a, i, openAsset))}
      get={idea.package.receive.map((a, i) => tradeCardAsset(a, i, openAsset))}
      verdictLabel={idea.value_edge_band || null}
      netValue={idea.trade_gain}
      meta={[`${idea.confidence_label} confidence`]}
      note={partnerFitLine(idea.partner_fit_reason)}
      defaultOpen={highlighted}
    >
    <div className="flex flex-col gap-3">
      {tags.length > 0 || copy.impactTagHelp(idea.impact_tag) ? (
        <div className="flex items-center gap-2 flex-wrap">
          {tags.map((tag) => (
            <span
              key={tag.label}
              className="flex items-center gap-1 px-1.5 py-0.5  text-xs font-extrabold"
              style={{
                color: tag.color,
                background: "var(--color-surface-muted)",
                letterSpacing: "var(--letter-spacing-badge)",
              }}
            >
              {tag.kind === "category" ? <TradeCategoryGlyph category={idea.category} /> : null}
              {tag.label}
            </span>
          ))}
          <InfoMark label="this trade idea" lines={[copy.impactTagHelp(idea.impact_tag), copy.help("ideaBalance"), BEGINNER_HELP.ideaConfidence, BEGINNER_HELP.ideaRealism]} beginnerOnly />
        </div>
      ) : null}

      {/* Team posture this idea was graded and ranked under: the same chip, label and
          one-line trade-off the Trade Analyzer shows for this package. */}
      <IdeaPosture idea={idea} leagueId={leagueId} />
      {idea.roster_overflow ? <RosterOverflowNote overflow={idea.roster_overflow} compact /> : null}

      {landedNames.length > 0 ? (
        <div className="flex items-center gap-1.5 flex-wrap" data-testid="lands-target">
          <span className="text-xs font-bold" style={{ color: "var(--color-accent)" }}>
            Lands your target:
          </span>
          {(idea.landed_gm_target_player_ids || []).map((playerId) => {
            const asset = idea.package.receive.find((a) => a.player_id === playerId);
            return asset ? (
              <span
                key={playerId}
                className="inline-flex items-center gap-1 pr-2 text-xs font-bold"
                style={{ border: "var(--border-width-default) solid var(--color-accent)", borderRadius: "var(--radius-pill)", color: "var(--color-text-primary)" }}
              >
                <PlayerTap player={{ id: playerId, name: asset.name ?? "Player", position: asset.position, team: asset.team }} className="inline-flex items-center gap-1 text-left">
                  <PlayerAvatar playerId={playerId} name={asset.name} position={asset.position} team={asset.team} size={22} />
                  <PlayerName name={asset.name} className="max-w-[9rem]" />
                </PlayerTap>
              </span>
            ) : null;
          })}
        </div>
      ) : null}

      {idea.partner_team_archetype_label || idea.value_edge_band ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {idea.partner_team_archetype_label ? (
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {idea.partner_team_archetype_label}
            </span>
          ) : null}
          {idea.value_edge_band ? <ToneBadge label={idea.value_edge_band} color={fairnessBandColor(idea.value_edge_band)} /> : null}
        </div>
      ) : null}
      {showExplanations && reason ? (
        <p
          className="text-sm pl-3"
          style={{ color: "var(--color-text-secondary)", borderLeft: "2px solid var(--color-border-strong)" }}
        >
          {reason}
        </p>
      ) : null}
      <div className="flex flex-wrap items-center gap-1.5" data-testid="idea-signal-chips">
        <ToneBadge label={`${idea.market_realism_label}`} color={levelColor(realismLvl)} />
      </div>
      <ManagerTendenciesCard leagueId={leagueId} teamName={idea.partner_team_name} />
      {leagueId && idea.partner_roster_id ? (
        <>
          <Button size="sm" variant="secondary" onClick={() => setSheetOpen(true)}>
            View {idea.partner_team_name} team sheet
          </Button>
          {sheetOpen ? (
            <ManagerProfileSheet
              leagueId={leagueId}
              rosterId={idea.partner_roster_id}
              teamName={idea.partner_team_name}
              avatarUrl={idea.partner_team_avatar_url}
              onClose={() => setSheetOpen(false)}
            />
          ) : null}
        </>
      ) : null}

      <div className="flex items-baseline gap-2">
        <span className="text-xs  font-bold" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
          Balance
        </span>
        <span className="text-xl font-black" style={{ color: deltaColor, fontVariantNumeric: "tabular-nums" }}>
          {deltaText}
        </span>
      </div>

      {isLowConfidence ? (
        <p className="text-xs" style={{ color: "var(--color-warning)" }}>
          {LOW_CONFIDENCE_USER_NOTE}
        </p>
      ) : null}

      <div className="flex gap-2">
        <ShareTradeButton idea={idea} leagueId={leagueId} strategy={strategy} lens={lens} cardImage={cardImage} />
      </div>

      <div className="flex flex-col gap-3 pt-2" style={{ borderTop: "var(--border-width-default) solid var(--color-border)" }}>
          {showExplanations && moreReason ? (
            <div className="flex flex-col gap-1">
              <span className="text-xs  font-bold" style={{ color: "var(--color-information)" }}>
                Why this works
              </span>
              <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                {moreReason}
              </p>
            </div>
          ) : null}
          <LeanBarMeter sendScore={idea.send_score} receiveScore={idea.receive_score} />
          {leagueId ? (
            <TradeOddsEffect leagueId={leagueId} send={idea.package.send} receive={idea.package.receive} lens={lens} />
          ) : null}
          <div className="flex items-center gap-4 flex-wrap">
            <ConfidenceMeter
              label="Confidence"
              value={idea.confidence_label}
              level={LEVEL_SEGMENTS[confidenceLvl]}
              color={levelColor(confidenceLvl)}
            />
            <ConfidenceMeter
              label={copy.label("ideaRealism", "Realism")}
              value={idea.market_realism_label}
              level={LEVEL_SEGMENTS[realismLvl]}
              color={levelColor(realismLvl)}
            />
          </div>
          <ReasoningTags tags={idea.reasoning_tags} />
        </div>
    </div>
    </TradeCompactCard>
    </div>
  );
}
