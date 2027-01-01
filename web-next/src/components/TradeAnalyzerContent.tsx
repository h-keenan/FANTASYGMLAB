import { bandColorVar } from "@/lib/verdictToneCss";
import { mergeSearchMatches, useAccumulatedPlayerSearch } from "@/lib/leaguePlayerSearch";
import { dropAssetsNotOnPartner, heldAssetsLine, partnerChangeLine, remapHeldAssets } from "@/lib/heldAssets";
import { toUserErrorMessage } from "@/lib/errorMessages";
import type { OfferPrefill } from "@/lib/tradeOffer";
import { bridgeNotice, resolveBridgeTrade, type BridgeTrade } from "@/lib/tradeBridge";
import { VerdictTrust } from "@/components/VerdictTrust";
import type { VerdictAssumptions } from "@/lib/verdictTrust";
import type { RosterOverflow } from "@/lib/api";
import { RosterOverflowNote } from "@/components/SuggestedDrop";
import { CompactModule } from "@/components/ui/CompactModule";
import { Button, ButtonLink } from "@/components/Button";
import { LimitWall } from "@/components/LimitWall";
import { useAuth } from "@/context/AuthContext";
import { limitWallForReason, type LimitWallModel } from "@/lib/limitWall";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ToneBadge } from "@/components/ToneBadge";
import { TradeOddsEffect } from "@/components/TradeOddsEffect";

import {
  api,
  type DraftPickAsset,
  type MyRosterResponse,
  type RankedPlayer,
  type TeamProfile,
  type TradeAsset,
  type TradeVerdict,
} from "@/lib/api";
import { trackUse } from "@/lib/analytics";
import { isCompletedShare } from "@/lib/shareImage";
import { cautionDetail, cautionShareLine, verdictCautions } from "@/lib/tradeCautions";
import { TeamNameLink } from "@/components/TeamNameLink";
import { teamPickerLabel } from "@/lib/teamLabel";
import { pickCompactLabel, pickProjectionLine } from "@/lib/tradeIdeaPick";
import { useShareImage } from "@/lib/useShareImage";
import { isPrivacyMode } from "@/lib/privacy";
import { shareCardCacheKey } from "@/lib/shareCard/cacheKey";
import { InfoMark } from "@/components/ui/InfoMark";
import { ExchangeSide } from "@/components/TradeAssetExchange";
import { LineupModelSurface } from "@/components/ui/LineupModelSurface";
import { lineupSigmaLabel } from "@/lib/dataSurface";
import { ErrorState } from "@/components/ErrorState";
import { TradePickerSheet } from "@/components/TradePickerSheet";
import { TradeScale } from "@/components/ui/TradeScale";
import type { TradeCardAsset } from "@/components/ui/TradeCompactCard";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import { Select } from "@/components/Input";
import { selectedItems, type SheetItem } from "@/lib/tradeSheetPicker";
import { TradeVerdictHero, ImpactTiles, FactRow } from "@/components/TradeVerdictHero";
import { InjuryTimingNote } from "@/components/ui/InjuryTimingNote";
import { injuryLineFor } from "@/lib/dataSurface";
import { tradeScoreOf } from "@/lib/tradeVerdictHero";
import { TradesTabBar } from "@/components/TradesTabBar";
import { selectionPrimary } from "@/lib/bottomNav";
import { usePillState } from "@/lib/useBottomPillContext";
import { ConfidenceMeter } from "@/components/ConfidenceMeter";
import { PostureChip } from "@/components/PostureChip";
import { useExperienceCopy } from "@/context/ExperienceLevelContext";
import { ManagerTendenciesCard } from "@/components/ManagerTendenciesCard";
import {
  confidenceLevel,
  formatTradeGain,
  LEVEL_SEGMENTS,
  levelColor,
  tradeShareRecord,
} from "@/lib/tradeHubPresentation";
import {
  ALL_TEAMS_ID,
  analyzeFailureMessage,
  pickToSheetItem,
  pickToTradeAsset,
  playerToSheetItem,
  playerToTradeAsset,
  tradeAnalyzerReasonMessage,
} from "@/lib/tradeAnalyzerPresentation";
import { dropRepeatedSentences, shortSummary } from "@/lib/verdictText";
import { ShareToCommunityToggle } from "@/components/ShareToCommunityToggle";
import { NextSteps } from "@/components/NextSteps";
import { ValuesCredit } from "@/components/ValuesCredit";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { PageTitle } from "@/components/PageTitle";
import { MultiTeamTradeContent, TradeModeToggle, type TradeMode } from "@/components/MultiTeamTradeContent";
import { TradeValueBar } from "@/components/TradeValueBar";
import { dealSizeFor, valueDirectionLabel } from "@/lib/tradeValueBands.generated";
import { importedPlatformLabel, isEspnLeagueId } from "@/lib/leaguePlatform";
import { useLatestGate } from "@/lib/useLatestGate";
import type { MultiTransfer } from "@/lib/multiTeamTrade";
import { UnresolvedAssets } from "@/components/UnresolvedAssets";
import { unresolvedHeld, type HeldAsset, type UnresolvedAsset } from "@/lib/tradeUnresolved";

/**
 * Trade Analyzer (Revision 15) — the manual "evaluate an offer you
 * received" builder: modules/trade_analyzer_ui.py's roster-browse assembly
 * + modules/trade_offer_analyzer.py's accept/decline/counter verdict,
 * reading/writing the exact same POST .../trade-analyzer mobile's
 * TradeAnalyzerScreen.tsx calls (no valuation logic duplicated here).
 * Distinct from Trade Hub's auto-generated ideas (TradeHubContent.tsx,
 * Revision 3): here the user picks the exact players/picks on each side.
 *
 * The builder: tap "You send" or "You receive" and the shared piece-picker sheet (TradePickerSheet, also used by
 * the multi-team builder and the Fantasy Sim trades builder) opens with that side's players and picks; Apply commits
 * the whole selection at once and the page keeps only a compact summary per side. Before 2026-11 a side tap just
 * flagged a hidden "active side" for a list far below the fold, which took several taps (see the repro in
 * scripts/trade_sheet_playwright). The  * verdict card below it follows the CURRENT, already
 * width-fill-fixed / zone-separated Streamlit result card
 * (build_offer_result_card_html): the give/receive matchup reuses
 * TradeHubContent's exact `minmax(0,1fr)` grid (never shrink-to-fit, the
 * bug fixed three times tonight) inside its own elevated panel, with a
 * single value-lean bar (LeanBarMeter, extracted for this page — see that
 * component's own docstring) and the Why → Action → Confidence → Risk
 * ordering `build_offer_result_card_html`'s own "Magna Carta §30" comment
 * documents.
 *
 * Revision 20 adds `quickAddPlayerId` — Players' "Add to Trade" row action
 * threads a tapped player's id through as ?playerId= (same gamePlanTileHref
 * convention Waivers/Trade Hub already read). On mount this resolves which
 * roster owns that player (myRosterIds / otherTeams, both already computed
 * below for the roster-browse search pool) and genuinely pre-populates the
 * builder — not just a highlight/scroll like Waivers' HighlightTarget: sets
 * selectedTeamId and the matching side's player list directly. A player on
 * the user's OWN roster goes to "You send" instead of "You receive" — a
 * deliberate, sensible deviation for that one edge case. Fails open (plain Trade Analyzer view, no crash) when the id is
 * missing, stale, or isn't on any roster in this league, and says so in a short note (data-testid "quick-add-missed", the
 * app's words).
 *
 * Used by Players' "Add to Trade" and the Player Quick View / Player
 * Profile "Add to Trade" action; the owning team is preselected as the
 * trade partner so the other side's sheet opens on the right roster.
 *
 * Revision 21 (coridian_, "add picks to all trade sections" audit): "Build
 * the counter" used to only ever appear/apply for a counter_action whose
 * asset_type was "player" — modules/trade_offer_analyzer.py's
 * build_counter_guidance has always been able to name a pick as the asset
 * to remove from your send side or ask for back (e.g. the weakest
 * outgoing asset in an overpay is often a cheap future pick, not a
 * player), the button just silently never rendered for that case. Fixed
 * on both ends: pick_asset_from_mapping now stamps a pick_id (the same
 * DraftPickAsset.pick_id format every picks list on this page already
 * keys on) onto every pick-type trade asset, and this component's
 * applyCounterAction branches on asset_type to mutate sendPicks/
 * receivePicks instead of sendPlayers/receivePlayers when it's set.
 */

interface OtherTeam {
  rosterId: string;
  label: string;
  playerIds: Set<string>;
}

/** Reusable 2-column (builder) / 3-column-with-FOR-divider (verdict review)
 * matchup grid — `minmax(0,1fr)` on every asset column, never max-content,
 * so a short side never lets the row shrink to its content width instead of
 * filling the half it owns (the dead-space-on-the-right bug Trade Hub's own
 * idea cards, GM Plan's teasers, and Streamlit's own give/get boxes all hit
 * and fixed separately tonight). */
function TradeMatchup({ sendAssets, receiveAssets, injuryLines }: { sendAssets: TradeAsset[]; receiveAssets: TradeAsset[]; injuryLines?: TradeVerdict["injury_lines"] }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-[minmax(0,1fr)_1.5rem_minmax(0,1fr)] gap-3 items-start">
      <ExchangeSide label="You send" dotColor="var(--color-text-muted)" assets={sendAssets} injuryLines={injuryLines} />
      <div
        className="hidden sm:flex items-center justify-center text-xs font-bold  self-stretch"
        style={{ color: "var(--color-accent)" }}
        aria-hidden="true"
      >
        FOR
      </div>
      <ExchangeSide label="You receive" dotColor="var(--color-success)" assets={receiveAssets} injuryLines={injuryLines} />
    </div>
  );
}

/** Team identity for the share card, all from data already on the page. */
export interface AnalyzerCardTeams {
  partnerAvatarUrl?: string | null;
  myTeamName?: string | null;
  myAvatarUrl?: string | null;
}

/** Shares the reviewed package as a branded PNG (falling back to text)
 * and records it for the "Did this trade happen?" prompt, same payload as
 * mobile's Analyzer share (TradeSharePreviewModal.recordShare). */
function ShareVerdictButton({
  leagueId,
  partnerTeamName,
  lens,
  verdict,
  sendAssets,
  receiveAssets,
  cardTeams,
}: {
  leagueId: string;
  partnerTeamName: string;
  lens: string;
  verdict: TradeVerdict;
  sendAssets: TradeAsset[];
  receiveAssets: TradeAsset[];
  cardTeams: AnalyzerCardTeams;
}) {
  const [copied, setCopied] = useState(false);
  const label = (assets: TradeAsset[]) => assets.map((a) => a.name).join(", ") || "nothing";

  const recordShare = () => {
    trackUse("trade_analyzer", "shared", { leagueId });
    void api
      .recordTradeShare(
        leagueId,
        tradeShareRecord({
          partnerTeamName,
          send: sendAssets,
          receive: receiveAssets,
          valueEdgeLabel: verdict.band,
          lens,
        }),
      )
      .catch(() => {});
  };

  const title = partnerTeamName ? `Trade vs. ${partnerTeamName}` : "Trade analysis";
  const text =
    `${title}: ${verdict.ui_verdict} (${verdict.band})\n` +
    `You send: ${label(sendAssets)}\nYou get: ${label(receiveAssets)}\n` +
    `Trade score: ${formatTradeGain(tradeScoreOf(verdict))}` +
    (cautionShareLine(verdict) ? `\n${cautionShareLine(verdict)}` : "");

  // Branded PNG (QR + "For <partner>") drawn in the browser from the
  // analysis already on screen (no server call, no quota use). It is built
  // as soon as the result is on screen, so the Share tap calls
  // navigator.share({files}) inside the user gesture (iOS Safari).
  const params = { sendAssets, receiveAssets, verdict, lens, partnerName: partnerTeamName, ...cardTeams };
  const share = useShareImage({
    cacheKey: shareCardCacheKey({ params, privacy: isPrivacyMode() }),
    build: async () => {
      const { renderAnalyzerCardBlob } = await import("@/lib/shareCard/clientRender");
      return renderAnalyzerCardBlob(params);
    },
    filename: "fantasydesk-trade.png",
    text,
    title,
    itemKind: "trade_analyzer",
    leagueId,
    onOutcome: (outcome) => {
      if (isCompletedShare(outcome)) recordShare();
      if (outcome === "copied" || outcome === "copied-image" || outcome === "saved-image") {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      }
    },
  });

  return (
    <span className="inline-flex flex-col items-stretch gap-1">
      <Button variant="secondary" fullWidth onClick={share.onClick} disabled={share.busy}>
        {copied ? "Copied!" : share.label("Share")}
      </Button>
      {share.status ? (
        <span role="status" className="text-xs font-normal normal-case" style={{ color: "var(--color-text-muted)" }}>
          {share.status}
        </span>
      ) : null}
    </span>
  );
}

function VerdictCard({
  verdict,
  sendAssets,
  receiveAssets,
  onBuildCounter,
  leagueId,
  leagueName,
  partnerTeamName,
  lens,
  cardTeams,
}: {
  verdict: TradeVerdict;
  sendAssets: TradeAsset[];
  receiveAssets: TradeAsset[];
  onBuildCounter: () => void;
  leagueId: string;
  leagueName: string;
  partnerTeamName: string;
  lens: string;
  cardTeams: AnalyzerCardTeams;
}) {
  const confidenceLvl = confidenceLevel(verdict.confidence);
  const alternatePackages = verdict.alternate_packages ?? [];
  const copy = useExperienceCopy();
  // The lineup sentence used to print twice (lineup explanation + rationale).
  // Show a one-sentence summary by default; the rest sits behind "Read more".
  const lineupExplanation = verdict.lineup_model?.explanation ?? "";
  const summary = shortSummary(verdict.rationale || lineupExplanation);
  const rationaleRest = dropRepeatedSentences(verdict.rationale ?? "", [summary]);
  const lineupRest = dropRepeatedSentences(lineupExplanation, [summary, verdict.rationale ?? ""]);

  const hasCounter = Boolean(verdict.counter_action);
  const weakest = verdict.lineup_model?.worst_position ?? "";
  const riskLine = shortSummary(verdict.risk_summary ?? "");
  const confidenceText = `${verdict.confidence}${verdict.confidence_pct != null ? ` (${Math.round(verdict.confidence_pct)}%)` : ""}`;
  const whyLabel = verdict.rationale_label === "The trade-off" ? "Trade-off" : "Why";

  return (
    <div className="flex flex-col gap-3" data-testid="verdict-body">
      <ImpactTiles verdict={verdict} />

      <div className="desk-stack grid grid-cols-1 gap-2 md:grid-cols-2">
        {summary ? (
          <FactRow label={whyLabel} color="var(--color-information)" summary={summary} testId="verdict-why">
            {verdict.band !== verdict.ui_verdict ? <strong>{verdict.band}</strong> : null}
            {verdict.rationale_label ? <strong>{verdict.rationale_label}</strong> : null}
            {rationaleRest ? <p className="m-0">{rationaleRest}</p> : null}
            {lineupRest ? <p className="m-0">{lineupRest}</p> : null}
            {verdict.roster_summary ? <p className="m-0"><strong>Roster impact:</strong> {verdict.roster_summary}</p> : null}
            {verdict.strategy_summary ? <p className="m-0"><strong>Strategy fit:</strong> {verdict.strategy_summary}</p> : null}
            {verdict.posture_note ? <p className="m-0">{verdict.posture_note}</p> : null}
          </FactRow>
        ) : null}
        {riskLine || weakest || verdict.confidence ? (
          <FactRow
            label="Risks"
            color="var(--color-warning)"
            testId="verdict-risks"
            summary={
              <>
                {riskLine}
                {weakest ? <> {weakest} becomes your weakest spot.</> : null} {confidenceText}.
              </>
            }
          >
            {verdict.risk_summary ? <p className="m-0">{verdict.risk_summary}</p> : null}
            <div className="flex items-center">
              <ConfidenceMeter
                label="Confidence"
                value={verdict.confidence_pct != null ? `${verdict.confidence} (${Math.round(verdict.confidence_pct)}%)` : verdict.confidence}
                level={LEVEL_SEGMENTS[confidenceLvl]}
                color={levelColor(confidenceLvl)}
              />
              <InfoMark label="confidence" lines={[copy.help("analyzerConfidence")]} beginnerOnly />
            </div>
          </FactRow>
        ) : null}
      </div>

      {verdict.posture ? <PostureChip posture={verdict.posture} leagueId={leagueId} /> : null}
      {verdictCautions(verdict).map((caution) => (
        <div
          key={caution.code}
          role="note"
          data-testid="verdict-caution"
          className="flex flex-col gap-0.5 p-3"
          style={{ background: "var(--color-warning-soft)", borderLeft: "4px solid var(--color-warning)" }}
        >
          <span className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
            {caution.tag}
          </span>
          <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
            {cautionDetail(caution, verdict.band)}
          </span>
        </div>
      ))}

      {(verdict.lineup_warnings ?? []).length > 0 ? (
        <ul className="flex flex-col gap-2" aria-label="Lineup warnings" data-testid="lineup-warnings">
          {(verdict.lineup_warnings ?? []).map((warning) => {
            const critical = warning.severity === "critical";
            return (
              <li
                key={`${warning.code}-${warning.position}`}
                role={critical ? "alert" : undefined}
                className="flex flex-col gap-0.5 p-3"
                style={{
                  background: "var(--color-warning-soft)",
                  borderLeft: "4px solid var(--color-warning)",
                }}
              >
                <span className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
                  {warning.headline}
                </span>
                <span className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
                  {warning.detail}
                </span>
              </li>
            );
          })}
        </ul>
      ) : null}

      <div className="grid grid-flow-col auto-cols-fr items-stretch gap-2" data-testid="verdict-actions">
        {hasCounter ? (
          <Button fullWidth onClick={onBuildCounter}>
            Counter
          </Button>
        ) : null}
        <ShareVerdictButton
          leagueId={leagueId}
          partnerTeamName={partnerTeamName}
          lens={lens}
          verdict={verdict}
          sendAssets={sendAssets}
          receiveAssets={receiveAssets}
          cardTeams={cardTeams}
        />
      </div>

      <CompactModule
        id="analyzer.lineup"
        title="Lineup and odds"
        persist={false}
        parts={[
          verdict.lineup_model
            ? { key: "pts", text: `${formatLineupPoints(verdict.lineup_model.points.ros_delta)}${lineupSigmaLabel(verdict.lineup_model) ? ` ${lineupSigmaLabel(verdict.lineup_model)}` : ""} lineup pts ROS`, strong: true, tone: verdict.posture_assessment?.lineup_costly ? "warning" : undefined }
            : { key: "pts", text: "Playoff and title odds effect", tone: "muted" },
          verdict.lineup_model ? { key: "wk", text: `${formatLineupPoints(verdict.lineup_model.points.this_week_delta)} this week` } : null,
        ]}
      >
      {verdict.lineup_model ? (
        <div className="flex flex-col gap-1" data-testid="lineup-model">
          <span
            className="text-xs  font-bold"
            style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}
          >
            Lineup impact
          </span>
          <p
            className="text-sm font-bold"
            style={{
              color: verdict.posture_assessment?.lineup_costly ? bandColorVar("caution") : "var(--color-text-primary)",
              fontVariantNumeric: "tabular-nums",
            }}
          >
            {formatLineupPoints(verdict.lineup_model.points.ros_delta)}
            {lineupSigmaLabel(verdict.lineup_model) ? (
              <span data-testid="lineup-sigma" title="Typical range around this estimate, in lineup points" role="img" aria-label={`${lineupSigmaLabel(verdict.lineup_model)}, the typical range around this estimate, in lineup points`} style={{ color: "var(--color-text-muted)" }}>
                {" "}
                {lineupSigmaLabel(verdict.lineup_model)}
              </span>
            ) : null}{" "}
            lineup pts over Weeks {verdict.lineup_model.weeks.first}-
            {verdict.lineup_model.weeks.last} ({formatLineupPoints(verdict.lineup_model.points.this_week_delta)} this week)
          </p>
          <LineupModelSurface model={verdict.lineup_model} />
        </div>
      ) : null}

      <TradeOddsEffect leagueId={leagueId} send={sendAssets} receive={receiveAssets} lens={lens} />
      </CompactModule>

      <CompactModule
        id="analyzer.counter"
        title="Next move and alternatives"
        persist={false}
        defaultOpen={Boolean(verdict.counter_guidance)}
        parts={[
          verdict.counter_guidance ? { key: "g", text: shortSummary(verdict.counter_guidance) } : null,
          alternatePackages.length > 0
            ? { key: "alt", text: `${alternatePackages.length} alternative${alternatePackages.length === 1 ? "" : "s"}`, strong: true }
            : { key: "alt", text: verdict.counter_search?.status === "none" ? "No better package found" : "No alternatives", tone: "muted" },
        ]}
      >
      {verdict.counter_guidance ? (
        <InsightRow color="var(--color-accent)" label="Next move" icon={<path d="M5 12h14M13 6l6 6-6 6" />}>
          <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
            {verdict.counter_guidance}
          </p>
          {verdict.counter_action ? (
            <button
              type="button"
              onClick={onBuildCounter}
              className="self-start text-sm font-bold"
              style={{ color: "var(--color-accent)" }}
            >
              Build the counter →
            </button>
          ) : null}
        </InsightRow>
      ) : null}

      {alternatePackages.length > 0 ? (
        <div className="flex flex-col gap-2">
          <span
            className="text-xs  font-bold"
            style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}
          >
            {alternatePackages.every((pkg) => pkg.clears_bar === false) ? "Closest counter" : "Try this instead"}
          </span>
          {alternatePackages.map((pkg, index) => (
            <div
              key={`${pkg.label}-${index}`}
              className="p-3"
              style={{ background: "var(--color-surface-raised)", border: "var(--border-width-default) solid var(--color-border)" }}
            >
              <div className="flex items-center justify-between gap-2 flex-wrap mb-2">
                <span className="text-sm font-bold">{pkg.label}</span>
                <span className="text-xs font-bold " style={{ color: "var(--color-text-muted)" }}>
                  {pkg.ui_verdict || pkg.band}
                </span>
              </div>
              {pkg.why ? (
                <p className="text-xs mb-2" style={{ color: "var(--color-text-secondary)" }}>
                  {pkg.why}
                </p>
              ) : null}
              <TradeMatchup sendAssets={pkg.send_assets} receiveAssets={pkg.receive_assets} />
              <p className="text-xs mt-2" style={{ color: "var(--color-text-muted)", fontVariantNumeric: "tabular-nums" }}>
                Trade score {formatTradeGain(pkg.trade_score ?? pkg.value_delta)}
              </p>
            </div>
          ))}
        </div>
      ) : verdict.counter_search?.status === "none" ? (
        <p className="text-sm font-bold" data-testid="no-counter-found" style={{ color: "var(--color-text-secondary)" }}>
          {verdict.counter_search.message || "No better package found."}
        </p>
      ) : null}
      </CompactModule>

      <ShareToCommunityToggle
        key={[...sendAssets, ...receiveAssets].map((a) => a.player_id || a.label || a.name).join("|") + verdict.band}
        verdict={verdict}
        sendAssets={sendAssets}
        receiveAssets={receiveAssets}
      />

      <NextSteps title="Want other options?" steps={["trade-finder", "trade-hub"]} leagueId={leagueId} leagueName={leagueName} />

      <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        Reply to your partner directly. There is no in-app accept.
      </p>
    </div>
  );
}

/** A verdict insight: tinted glyph, ToneBadge label, then the text. Replaces bare  text labels. */
function InsightRow({
  color,
  label,
  icon,
  children,
}: {
  color: string;
  label: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="flex items-start gap-3">
      <span
        className="inline-flex items-center justify-center shrink-0"
        style={{
          width: 32,
          height: 32,
          borderRadius: "var(--radius-pill)",
          background: `color-mix(in srgb, ${color} 15%, transparent)`,
          color,
        }}
        aria-hidden="true"
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          {icon}
        </svg>
      </span>
      <div className="flex flex-col gap-1 items-start min-w-0 flex-1">
        <ToneBadge label={label} color={color} wrap />
        {children}
      </div>
    </div>
  );
}

/** Signed lineup points with one decimal under 10, none above: "+4.2", "-92". */
function formatLineupPoints(points: number): string {
  const rounded = Math.abs(points) < 10 ? Math.round(points * 10) / 10 : Math.round(points);
  return `${rounded > 0 ? "+" : rounded < 0 ? "-" : ""}${Math.abs(rounded)}`;
}

export function TradeAnalyzerContent({
  leagueId,
  leagueName,
  myRoster,
  rankings,
  picks,
  rosters,
  teamProfiles,
  quickAddPlayerId,
  bridgeTrade,
  lens = "Dynasty",
  offerPrefill,
  multiPrefill,
  picksUnread = false,
  refreshNotice,
  onHeldPlayerIds,
}: {
  leagueId: string;
  leagueName: string;
  myRoster: MyRosterResponse;
  rankings: RankedPlayer[];
  picks: DraftPickAsset[];
  rosters: Array<Record<string, unknown>>;
  teamProfiles: Record<string, TeamProfile>;
  /** See this component's own docstring (Revision 20) — a Players row's
   * "Add to Trade" deep-link, ?playerId=. */
  quickAddPlayerId?: string;
  /** A trade entered on the public Trade Analyzer and carried through
   * sign-up (?a=&b=, see lib/tradeBridge.ts). Applied once on mount to the
   * builder, with a note for any player that does not fit this league. */
  bridgeTrade?: BridgeTrade | null;
  /** Valuation lens recorded with a shared trade. */
  lens?: string;
  /** A built offer ("Build an offer", ?send=&receive=&sendPicks=&receivePicks=)
   * to load into the builder so it can be tweaked, regraded and shared. */
  offerPrefill?: OfferPrefill | null;
  /** A 3-team trade (a Trade Hub idea, `?multi=`): opens the multi-team builder with it loaded and graded. */
  multiPrefill?: MultiTransfer[] | null;
  /** The picks could not be read this time (so a held pick keeps its old value instead of being dropped). */
  picksUnread?: boolean;
  /** The "could not refresh" strip the page shows while the last good read stays on screen. */
  refreshNotice?: ReactNode;
  /** Tells the page who is in the trade, so a re-read also asks for held players ranked below the top window. */
  onHeldPlayerIds?: (ids: string[]) => void;
}) {
  const reasonMessage = myRoster.reason ? tradeAnalyzerReasonMessage(myRoster.reason, importedPlatformLabel(leagueId)) : null;
  const myRosterId = String((myRoster.roster?.roster_id as string | number | undefined) ?? "");
  const myRosterIds = useMemo(() => {
    const players = Array.isArray(myRoster.roster?.players) ? (myRoster.roster!.players as unknown[]) : [];
    return new Set(players.map(String));
  }, [myRoster.roster]);

  const otherTeams = useMemo<OtherTeam[]>(() => {
    return rosters
      .map((roster) => {
        const rosterId = String((roster.roster_id as string | number | undefined) ?? "");
        const rosterPlayers = Array.isArray(roster.players) ? (roster.players as unknown[]) : [];
        const profile = teamProfiles[rosterId];
        const label = teamPickerLabel(profile?.team_name, profile?.owner_name, `Team ${rosterId}`);
        return { rosterId, label, playerIds: new Set(rosterPlayers.map(String)) };
      })
      .filter((team) => team.rosterId && team.rosterId !== myRosterId)
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [rosters, teamProfiles, myRosterId]);

  const [sendPlayers, setSendPlayers] = useState<RankedPlayer[]>([]);
  const [receivePlayers, setReceivePlayers] = useState<RankedPlayer[]>([]);
  const [sendPicks, setSendPicks] = useState<DraftPickAsset[]>([]);
  const [receivePicks, setReceivePicks] = useState<DraftPickAsset[]>([]);
  // Which side's piece-picker sheet is open (tap a side to open it), and its search text for server-side matches.
  const [sheetSide, setSheetSide] = useState<"send" | "receive" | null>(null);
  const [sheetSearch, setSheetSearch] = useState("");
  const { openPlayer } = usePlayerQuickView();
  const copy = useExperienceCopy();
  const [selectedTeamId, setSelectedTeamId] = useState(ALL_TEAMS_ID);
  const [analyzing, setAnalyzing] = useState(false);
  const { barPresent } = usePillState();
  const [verdict, setVerdict] = useState<TradeVerdict | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  // The ids the server could not find in the last answer (players and picks as sent); named and removable under the message.
  const [unresolvedIds, setUnresolvedIds] = useState<string[]>([]);
  const [limitWall, setLimitWall] = useState<LimitWallModel | null>(null);
  const { isGuest } = useAuth();
  // Non-empty once the league's trade deadline has passed — the analyzer
  // stays open for offseason planning, this note just says so.
  const [planningNote, setPlanningNote] = useState("");
  const [roleNotes, setRoleNotes] = useState<string[]>([]);
  const [roleNotesLocked, setRoleNotesLocked] = useState(false);
  const [assumptions, setAssumptions] = useState<VerdictAssumptions | null>(null);
  const [rosterOverflow, setRosterOverflow] = useState<RosterOverflow | null>(null);
  // The ONE way a verdict is retired: the verdict and everything said about it (role notes and their Pro lock, planning note,
  // assumptions, roster-overflow note) go together, so a previous trade's notes never sit under a new trade.
  function clearVerdict() {
    setVerdict(null);
    setPlanningNote("");
    setRoleNotes([]);
    setRoleNotesLocked(false);
    setAssumptions(null);
    setRosterOverflow(null);
  }
  // Said when a re-read of the rosters or a partner change took something out of the trade (cleared by the person's next edit).
  const [heldNote, setHeldNote] = useState("");

  // A read lands for another lens, or the rosters moved: what the trade holds takes the new read's values by id (the person's own
  // selection survives a lens change), anything no longer where the trade needs it is taken out and said so, and a verdict graded
  // on the old values is retired. Applied at render, like the quick-add below, so there is no frame of old values under new ones.
  const [seenRead, setSeenRead] = useState({ rankings, picks, lens });
  if (seenRead.rankings !== rankings || seenRead.picks !== picks || seenRead.lens !== lens) {
    setSeenRead({ rankings, picks, lens });
    // An empty side (own roster unreadable, or no other team in the read) is unknown to the shared rule: nothing is called "gone".
    const otherIds = new Set(otherTeams.flatMap((team) => [...team.playerIds]));
    const remap = remapHeldAssets(
      { send: sendPlayers, receive: receivePlayers, sendPicks, receivePicks },
      { players: rankings, picks: picksUnread ? null : picks, myPlayerIds: myRosterIds, otherPlayerIds: otherIds, myRosterId },
      (a, b) => {
        const x = a as RankedPlayer & DraftPickAsset;
        const y = b as RankedPlayer & DraftPickAsset;
        return x.score === y.score && x.overall_rating === y.overall_rating;
      },
    );
    if (remap.changed) {
      setSendPlayers(remap.held.send);
      setReceivePlayers(remap.held.receive);
      setSendPicks(remap.held.sendPicks);
      setReceivePicks(remap.held.receivePicks);
    }
    if (remap.changed || seenRead.lens !== lens) clearVerdict();
    setHeldNote(heldAssetsLine({ ...remap, repriced: remap.repriced && verdict !== null }));
  }

  useEffect(() => {
    onHeldPlayerIds?.([...sendPlayers, ...receivePlayers].map((p) => p.player_id));
  }, [onHeldPlayerIds, sendPlayers, receivePlayers]);

  // Two teams (this builder) or a 3 to 6 team trade (MultiTeamTradeContent).
  // Imported (ESPN, MFL, ...) leagues only get the two team Analyzer.
  const [tradeMode, setTradeMode] = useState<TradeMode>(multiPrefill?.length ? "multi" : "two");
  // Quick Compare: an instant, client-side players-only value readout (no server verdict). Picks never entered it, so they are cleared on entry.
  const quickMode = tradeMode === "quick";
  const multiTeamAvailable = !isEspnLeagueId(leagueId);

  // Entering Quick Compare drops staged picks and any stale verdict, so it never shows an ambiguous state.
  function changeTradeMode(next: TradeMode) {
    if (next === "quick") {
      setSendPicks([]);
      setReceivePicks([]);
      clearVerdict();
    }
    setTradeMode(next);
  }

  const hasAnyAssets = sendPlayers.length > 0 || receivePlayers.length > 0 || sendPicks.length > 0 || receivePicks.length > 0;

  // The rankings prop is the top-300 window; a rostered player ranked below it
  // (rookie backup, etc.) must still be tradeable, so the sheet's search also asks the server.
  // Every match found while the sheet is open stays in the pool, so a player found by search and picked is still there when the
  // search text changes or clears and Apply reads the selection.
  const [sheetSearchAttempt, setSheetSearchAttempt] = useState(0);
  const sheetSearchState = useAccumulatedPlayerSearch(leagueId, lens, sheetSearch, sheetSide !== null, sheetSearchAttempt);
  const searchMatches = sheetSearchState.players;
  const pool = useMemo(() => mergeSearchMatches(rankings, searchMatches), [rankings, searchMatches]);

  // Items for the open sheet: the side's own pool (your roster, or the partner's / everyone else's), plus whatever
  // that side already holds so applying never drops a prefilled asset that sits outside the pool.
  const sheetItems = useMemo<SheetItem<RankedPlayer | DraftPickAsset>[]>(() => {
    if (!sheetSide) return [];
    const partner = otherTeams.find((t) => t.rosterId === selectedTeamId);
    const players =
      sheetSide === "send"
        ? pool.filter((p) => myRosterIds.has(p.player_id))
        : selectedTeamId === ALL_TEAMS_ID
          ? pool.filter((p) => !myRosterIds.has(p.player_id))
          : partner
            ? pool.filter((p) => partner.playerIds.has(p.player_id))
            : [];
    const pickPool =
      sheetSide === "send"
        ? picks.filter((p) => p.owner_roster_id === myRosterId)
        : selectedTeamId === ALL_TEAMS_ID
          ? picks.filter((p) => p.owner_roster_id !== myRosterId)
          : picks.filter((p) => p.owner_roster_id === selectedTeamId);
    const held = sheetSide === "send" ? { players: sendPlayers, picks: sendPicks } : { players: receivePlayers, picks: receivePicks };
    const playerItems = [...new Map([...players, ...held.players].map((p) => [p.player_id, p])).values()].map(playerToSheetItem);
    if (quickMode) return playerItems;
    const pickItems = [...new Map([...pickPool, ...held.picks].map((p) => [p.pick_id, p])).values()].map(pickToSheetItem);
    return [...playerItems, ...pickItems];
  }, [sheetSide, pool, picks, myRosterIds, myRosterId, otherTeams, selectedTeamId, sendPlayers, sendPicks, receivePlayers, receivePicks, quickMode]);

  function openSheet(side: "send" | "receive") {
    setSheetSearch("");
    setSheetSide(side);
  }

  /** The sheet's Apply: replace this side's players and picks with the selection in one step. */
  function applySheet(keys: string[]) {
    if (!sheetSide) return;
    const chosen = selectedItems(sheetItems, keys);
    const players = chosen.filter((i) => i.kind === "player").map((i) => i.ref as RankedPlayer);
    const pickList = chosen.filter((i) => i.kind === "pick").map((i) => i.ref as DraftPickAsset);
    if (sheetSide === "send") {
      setSendPlayers(players);
      setSendPicks(pickList);
    } else {
      setReceivePlayers(players);
      setReceivePicks(pickList);
    }
    clearVerdict();
    setAnalyzeError(null);
    setHeldNote("");
    setSheetSide(null);
  }

  function removeFromSide(side: "send" | "receive", key: string) {
    const [kind, ...rest] = key.split(":");
    const id = rest.join(":");
    if (kind === "pick") removePick(side, id);
    else removePlayer(side, id);
  }

  // Players' "Add to Trade" quick-add (Revision 20) — see this component's
  // own docstring. Applied at render time (React's documented "adjusting
  // state when a prop changes" pattern — see
  // react.dev/learn/you-might-not-need-an-effect#adjusting-some-state-when-a-prop-changes
  // — guarded by comparing against `appliedQuickAddPlayerId` so it runs once
  // per id), not inside a useEffect: a setState called synchronously inside
  // an effect body trips react-hooks/set-state-in-effect, the same rule
  // PlayerCompareContent.tsx's modelsLoadedFor comment already documents
  // working around elsewhere in this app.
  const [appliedQuickAddPlayerId, setAppliedQuickAddPlayerId] = useState<string | null>(null);
  const [quickAddMissed, setQuickAddMissed] = useState(false);
  // Waits for the player to be in the read (the page asks for URL ids by id, so one ranked below the top window arrives with it).
  const quickAddPlayer = quickAddPlayerId ? rankings.find((p) => p.player_id === quickAddPlayerId) : undefined;
  if (quickAddPlayerId && quickAddPlayer && quickAddPlayerId !== appliedQuickAddPlayerId) {
    setAppliedQuickAddPlayerId(quickAddPlayerId);
    {
      if (myRosterIds.has(quickAddPlayerId)) {
        // On the user's own roster: "receive" would be nonsensical.
        setSendPlayers((prev) =>
          prev.some((p) => p.player_id === quickAddPlayer.player_id) ? prev : [...prev, quickAddPlayer],
        );
      } else {
        const owner = otherTeams.find((team) => team.playerIds.has(quickAddPlayerId));
        if (owner) {
          setSelectedTeamId(owner.rosterId);
          setReceivePlayers((prev) =>
            prev.some((p) => p.player_id === quickAddPlayer.player_id) ? prev : [...prev, quickAddPlayer],
          );
        }
        else setQuickAddMissed(true); // not on any roster in this league: said below, no crash.
      }
    }
    // else: missing/stale id, or not in this league's pool — fail open.
  }

  // Public Trade Analyzer bridge: same render-time "apply once" pattern as the
  // quick-add above (keyed on the trade's ids so it runs once per trade).
  const bridgeKey = bridgeTrade ? `${bridgeTrade.a.join(",")}|${bridgeTrade.b.join(",")}` : null;
  const [appliedBridgeKey, setAppliedBridgeKey] = useState<string | null>(null);
  const [bridgeMessage, setBridgeMessage] = useState("");
  if (bridgeTrade && bridgeKey !== appliedBridgeKey) {
    setAppliedBridgeKey(bridgeKey);
    const resolution = resolveBridgeTrade({ trade: bridgeTrade, rankings, myRosterIds, otherTeams });
    setSendPlayers(resolution.send);
    setReceivePlayers(resolution.receive);
    if (resolution.partnerRosterId) setSelectedTeamId(resolution.partnerRosterId);
    setBridgeMessage(bridgeNotice(resolution));
  }

  // "Build an offer" hand-off: same render-time "apply once" pattern as the
  // bridge above. Ids that are not in this league's pool are skipped, never
  // invented; the verdict is always the Analyzer's own regrade.
  const offerKey = offerPrefill
    ? [offerPrefill.send, offerPrefill.receive, offerPrefill.sendPicks, offerPrefill.receivePicks].map((l) => l.join(",")).join("|")
    : null;
  const [appliedOfferKey, setAppliedOfferKey] = useState<string | null>(null);
  if (offerPrefill && offerKey !== appliedOfferKey) {
    setAppliedOfferKey(offerKey);
    const byId = new Map(rankings.map((p) => [p.player_id, p]));
    const pickById = new Map(picks.map((p) => [p.pick_id, p]));
    const sendList = offerPrefill.send.map((id) => byId.get(id)).filter((p): p is RankedPlayer => Boolean(p));
    const receiveList = offerPrefill.receive.map((id) => byId.get(id)).filter((p): p is RankedPlayer => Boolean(p));
    setSendPlayers(sendList);
    setReceivePlayers(receiveList);
    setSendPicks(offerPrefill.sendPicks.map((id) => pickById.get(id)).filter((p): p is DraftPickAsset => Boolean(p)));
    setReceivePicks(offerPrefill.receivePicks.map((id) => pickById.get(id)).filter((p): p is DraftPickAsset => Boolean(p)));
    const owner = otherTeams.find((team) => receiveList.some((p) => team.playerIds.has(p.player_id)));
    if (owner) setSelectedTeamId(owner.rosterId);
  }

  function removePlayer(side: "send" | "receive", playerId: string) {
    if (side === "send") setSendPlayers((prev) => prev.filter((p) => p.player_id !== playerId));
    else setReceivePlayers((prev) => prev.filter((p) => p.player_id !== playerId));
    clearVerdict();
    setHeldNote("");
  }

  function removePick(side: "send" | "receive", pickId: string) {
    if (side === "send") setSendPicks((prev) => prev.filter((p) => p.pick_id !== pickId));
    else setReceivePicks((prev) => prev.filter((p) => p.pick_id !== pickId));
    clearVerdict();
    setHeldNote("");
  }

  // An answer only applies to the exact trade it was asked about: any edit to the assets or the partner retires the
  // outstanding request, so a slow answer for the old selection can never land on the new one.
  const analyzeGate = useLatestGate();
  const selectionKey = [
    sendPlayers.map((p) => p.player_id).join(","),
    receivePlayers.map((p) => p.player_id).join(","),
    sendPicks.map((p) => p.pick_id).join(","),
    receivePicks.map((p) => p.pick_id).join(","),
    selectedTeamId,
  ].join("|");
  useEffect(() => {
    analyzeGate.cancel();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- the retired request will never clear this itself
    setAnalyzing(false);
  }, [analyzeGate, selectionKey]);

  async function analyze() {
    if (quickMode) return;
    const isCurrent = analyzeGate.begin();
    setAnalyzeError(null);
    setUnresolvedIds([]);
    setLimitWall(null);
    setAnalyzing(true);
    try {
      const result = await api.postTradeAnalyzer(leagueId, {
        sendPlayerIds: sendPlayers.map((p) => p.player_id),
        receivePlayerIds: receivePlayers.map((p) => p.player_id),
        sendPickIds: sendPicks.map((p) => p.pick_id),
        receivePickIds: receivePicks.map((p) => p.pick_id),
        // Graded under the lens the values on screen were read under, so what is shared says what it was graded on.
        lens,
        partnerRosterId: selectedTeamId === ALL_TEAMS_ID ? "" : selectedTeamId,
      });
      if (!isCurrent()) return;
      setPlanningNote(result.planning_note ?? "");
      setRoleNotes(result.role_notes ?? []);
      setRoleNotesLocked(result.role_notes_locked === true);
      setAssumptions(result.assumptions ?? null);
      setRosterOverflow(result.roster_overflow ?? null);
      trackUse("trade_analyzer", "evaluated", { leagueId, props: { result: result.verdict ? "verdict" : "no_verdict" } });
      if (result.verdict) {
        setVerdict(result.verdict);
      } else {
        const wall = limitWallForReason(result.reason, { info: result.limit, isGuest });
        if (wall) setLimitWall(wall);
        else {
          setAnalyzeError(analyzeFailureMessage(result.reason, importedPlatformLabel(leagueId)));
          if (result.reason === "assets_unresolved") setUnresolvedIds(result.assets?.unresolved_ids ?? []);
        }
      }
    } catch (err) {
      if (isCurrent()) setAnalyzeError(toUserErrorMessage(err, "Could not analyze this trade."));
    } finally {
      if (isCurrent()) setAnalyzing(false);
    }
  }

  const heldAssets: HeldAsset[] = [
    ...sendPlayers.map((p): HeldAsset => ({ id: p.player_id, name: p.name ?? "", side: "send", kind: "player" })),
    ...receivePlayers.map((p): HeldAsset => ({ id: p.player_id, name: p.name ?? "", side: "receive", kind: "player" })),
    ...sendPicks.map((p): HeldAsset => ({ id: p.pick_id, name: p.label ?? "", side: "send", kind: "pick" })),
    ...receivePicks.map((p): HeldAsset => ({ id: p.pick_id, name: p.label ?? "", side: "receive", kind: "pick" })),
  ];
  const unresolvedAssets = unresolvedHeld(unresolvedIds, heldAssets);

  // Removing the last one that could not be found clears the message, so the person can analyze again.
  function removeUnresolved(asset: UnresolvedAsset) {
    removeFromSide(asset.side, `${asset.kind}:${asset.id}`);
    const rest = unresolvedIds.filter((id) => id !== asset.id);
    setUnresolvedIds(rest);
    if (rest.length === 0) setAnalyzeError(null);
  }

  function applyCounterAction() {
    const action = verdict?.counter_action;
    if (!action || !action.player_id) return;
    if (action.asset_type === "pick") {
      // Picks round-trip through `player_id` too (trade_analyzer_assembly.
      // pick_asset_from_mapping's `pick_id`, the same DraftPickAsset.pick_id
      // every other picks list on this page already keys on) — see this
      // function's player branch below for the original player-only version.
      if (action.action === "remove_from_send") {
        setSendPicks((prev) => prev.filter((p) => p.pick_id !== action.player_id));
      } else if (action.action === "add_to_receive") {
        const pick = picks.find((p) => p.pick_id === action.player_id);
        if (!pick) return;
        setReceivePicks((prev) => (prev.some((p) => p.pick_id === pick.pick_id) ? prev : [...prev, pick]));
      }
    } else if (action.action === "remove_from_send") {
      setSendPlayers((prev) => prev.filter((p) => p.player_id !== action.player_id));
    } else if (action.action === "add_to_receive") {
      const player = rankings.find((p) => p.player_id === action.player_id);
      if (!player) return;
      setReceivePlayers((prev) => (prev.some((p) => p.player_id === player.player_id) ? prev : [...prev, player]));
    }
    clearVerdict();
    setAnalyzeError(null);
  }

  if (reasonMessage) {
    return (
      <main className="flex-1 flex flex-col gap-4 items-center justify-center px-4">
        <TradesTabBar leagueId={leagueId} leagueName={leagueName} active="trade_analyzer" />
        <p className="text-sm text-center" style={{ color: "var(--color-text-muted)" }}>
          {reasonMessage}
        </p>
      </main>
    );
  }

  if (tradeMode === "multi" && multiTeamAvailable) {
    return (
      <MultiTeamTradeContent
        leagueId={leagueId}
        leagueName={leagueName}
        myRosterId={myRosterId}
        rankings={rankings}
        picks={picks}
        rosters={rosters}
        teamProfiles={teamProfiles}
        lens={lens}
        modeToggle={<TradeModeToggle mode={tradeMode} onChange={changeTradeMode} />}
        prefill={multiPrefill ?? undefined}
      />
    );
  }

  const sendAssets: TradeAsset[] = [...sendPlayers.map(playerToTradeAsset), ...sendPicks.map(pickToTradeAsset)];
  const receiveAssets: TradeAsset[] = [
    ...receivePlayers.map(playerToTradeAsset),
    ...receivePicks.map(pickToTradeAsset),
  ];

  const scalePlayer = (p: RankedPlayer): TradeCardAsset => ({
    key: `player:${p.player_id}`,
    player: { id: p.player_id, name: p.name ?? "", position: p.position ?? null, team: p.team ?? null, age: p.age ?? null },
    value: p.score,
    ovr: p.overall_rating ?? null,
    onOpen: () => openPlayer({ ...p, leagueId, leagueName, sourceLabel: "Trade Analyzer" }),
    footer: verdict && !quickMode ? (() => {
      const line = injuryLineFor(verdict.injury_lines, p.player_id);
      return line ? <InjuryTimingNote line={line} /> : undefined;
    })() : undefined,
  });
  // Same short pick label and projection line the Ideas cards use ("2027 2nd", "proj. 2.05 · Owner's pick").
  const scalePick = (p: DraftPickAsset): TradeCardAsset => ({
    key: `pick:${p.pick_id}`,
    pickLabel: pickCompactLabel(p.label, p.season, p.round),
    pickDetail: pickProjectionLine({ projected_range: p.projected_pick_range, original_team_name: p.original_team_name, owner_team_name: p.owner_team_name }),
    value: p.score,
  });
  const sendScaleAssets = [...sendPlayers.map(scalePlayer), ...sendPicks.map(scalePick)];
  const receiveScaleAssets = [...receivePlayers.map(scalePlayer), ...receivePicks.map(scalePick)];

  // Quick Compare's instant readout: what you receive minus what you send, players only, never server-computed.
  const sendTotal = sendPlayers.reduce((sum, p) => sum + (p.score ?? 0), 0);
  const receiveTotal = receivePlayers.reduce((sum, p) => sum + (p.score ?? 0), 0);
  const quickDelta = receiveTotal - sendTotal;
  const canAnalyze = hasAnyAssets;
  // One short word: the counts already sit on both sides, and a long label wrapped next to Tweak.
  const analyzeLabel = "Analyze";

  // Selection mode: once assets are picked the footer's primary IS the submit ("3 selected · Analyze trade").
  const footerPrimary = quickMode ? undefined : selectionPrimary({ count: canAnalyze ? sendAssets.length + receiveAssets.length : 0, verb: "Analyze trade", glyph: "analyzer", busy: analyzing, onPress: () => void analyze() });

  // The right column only exists when there is a real card for it (a verdict, a quick read, a limit or error, a note); the partner line and the hint stay under the trade scale.
  const sideHasCard = Boolean((verdict && !quickMode) || (quickMode && hasAnyAssets) || limitWall || analyzeError || planningNote || roleNotes.length || (roleNotesLocked && !roleNotes.length));
  const activeTeamLabel = otherTeams.find((t) => t.rosterId === selectedTeamId)?.label ?? "team";

  return (
    <main className="page-shell page-shell-desk">
      <TradesTabBar leagueId={leagueId} leagueName={leagueName} active="trade_analyzer" primary={footerPrimary} />
      <DeskColumns
        sideSize="wide"
        main={
      <>
      <header className="flex flex-col gap-1">
        <PageTitle page={quickMode ? "Quick Compare" : "Trade Analyzer"} leagueName={leagueName} />
        {multiTeamAvailable ? <TradeModeToggle mode={tradeMode} onChange={changeTradeMode} /> : null}
      </header>

      {bridgeMessage ? (
        <p className="m-0 text-sm" role="status" data-testid="bridge-notice" style={{ color: "var(--color-text-secondary)" }}>
          {bridgeMessage}
        </p>
      ) : null}

      {refreshNotice}
      {quickAddPlayerId && !quickAddPlayer && appliedQuickAddPlayerId !== quickAddPlayerId ? (
        <p className="m-0 text-sm" role="status" data-testid="quick-add-missed" style={{ color: "var(--color-text-secondary)" }}>
          Could not find that player in this league, so they were not added to the trade. Search for them below.
        </p>
      ) : quickAddMissed && appliedQuickAddPlayerId === quickAddPlayerId ? (
        <p className="m-0 text-sm" role="status" data-testid="quick-add-missed" style={{ color: "var(--color-text-secondary)" }}>
          That player is not on a team in this league, so they were not added to the trade.
        </p>
      ) : null}
      {heldNote ? (
        <p className="m-0 text-sm" role="status" data-testid="held-note" style={{ color: "var(--color-text-secondary)" }}>
          {heldNote}
        </p>
      ) : null}

      {otherTeams.length > 0 ? (
        <label className="flex flex-col gap-1">
          <span className="text-xs font-extrabold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
            Trading with
          </span>
          <Select
            aria-label="Trading with"
            value={selectedTeamId}
            onChange={(event) => {
              setSelectedTeamId(event.target.value);
              // A verdict graded for one partner never sits under another, and what you receive must come from the new partner.
              clearVerdict();
              const nextId = event.target.value;
              const partner = otherTeams.find((team) => team.rosterId === nextId);
              const change = dropAssetsNotOnPartner(
                { send: sendPlayers, receive: receivePlayers, sendPicks, receivePicks },
                partner ? nextId : "",
                partner?.playerIds ?? new Set<string>(),
              );
              if (change.dropped.length > 0) {
                setReceivePlayers(change.held.receive);
                setReceivePicks(change.held.receivePicks);
              }
              setHeldNote(partnerChangeLine(change.dropped, partner?.label ?? ""));
            }}
          >
            <option value={ALL_TEAMS_ID}>Any team</option>
            {otherTeams.map((team) => (
              <option key={team.rosterId} value={team.rosterId}>
                {team.label}
              </option>
            ))}
          </Select>
        </label>
      ) : null}

      {verdict && !quickMode ? (
        <TradeVerdictHero
          verdict={verdict}
          headerExtra={
            <InfoMark label="this verdict" lines={[copy.verdictHelp(verdict.ui_verdict), copy.help("analyzerValueBalance")]} beginnerOnly />
          }
        />
      ) : null}

      <TradeScale
        hideMeter={!quickMode}
        giveLabel="You send"
        getLabel="You receive"
        give={sendScaleAssets}
        get={receiveScaleAssets}
        addHint={{ give: "Add from your roster", get: selectedTeamId === ALL_TEAMS_ID ? "Add from any team" : `Add from ${activeTeamLabel}` }}
        onAdd={(side) => openSheet(side === "give" ? "send" : "receive")}
        onRemove={(side, key) => removeFromSide(side === "give" ? "send" : "receive", key)}
        // One Analyze path: the footer chip carries it when it is on screen; the in-page button is only for layouts without the footer (desktop).
        onSend={quickMode || barPresent ? undefined : analyze}
        sending={analyzing}
        canSend={canAnalyze}
        sendLabel={analyzing ? "Analyzing…" : analyzeLabel}
        buildingAction={
          quickMode ? null : canAnalyze ? (
            barPresent ? null : <Button onClick={analyze} loading={analyzing}>
              {analyzing ? "Analyzing…" : analyzeLabel}
            </Button>
          ) : (
            <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>Add players or picks to analyze.</p>
          )
        }
      />

      {selectedTeamId !== ALL_TEAMS_ID && teamProfiles[selectedTeamId]?.team_name ? (
        <div className="flex items-center gap-2" data-testid="analyzer-partner-team">
          <span className="text-xs  font-bold" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>Partner</span>
          <TeamNameLink
            leagueId={leagueId}
            leagueName={leagueName}
            rosterId={selectedTeamId}
            name={teamProfiles[selectedTeamId]?.team_name}
            avatarUrl={teamProfiles[selectedTeamId]?.avatar_url}
            ownerName={teamProfiles[selectedTeamId]?.owner_name}
            showAvatar
            avatarSize={24}
            className="text-sm font-bold"
          />
        </div>
      ) : null}
      {selectedTeamId !== ALL_TEAMS_ID ? (
        <ManagerTendenciesCard
          leagueId={leagueId}
          rosterId={selectedTeamId}
          teamName={teamProfiles[selectedTeamId]?.team_name ?? undefined}
        />
      ) : null}

      {quickMode && !hasAnyAssets ? (
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>Add players on both sides for an instant value read.</p>
      ) : null}
      {!sideHasCard && hasAnyAssets && !quickMode ? (
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
          When both sides are ready, tap Analyze for the verdict.
        </p>
      ) : null}
      </>
        }
        side={
      <>
      {quickMode ? (
        hasAnyAssets ? (
          <div className="flex flex-col gap-2" data-testid="quick-compare">
            <p className="m-0 text-sm font-bold">{valueDirectionLabel(quickDelta, dealSizeFor(sendTotal, receiveTotal))}</p>
            <TradeValueBar delta={quickDelta} />
            <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>
              Raw asset value only. Doesn&apos;t weigh roster fit or strategy; use Full Analysis for the verdict.
            </p>
          </div>
        ) : null
      ) : null}

      {/* Only when there is something to show: an empty wrapper still takes a full page gap above and below it. */}
      {limitWall || analyzeError ? (
        <div className="flex flex-col gap-2">
          {limitWall ? <LimitWall wall={limitWall} feature="trade_analyzer_weekly_limit" /> : null}
          {analyzeError ? <ErrorState bare message={analyzeError} onRetry={() => void analyze()} /> : null}
          <UnresolvedAssets assets={unresolvedAssets} onRemove={removeUnresolved} />
        </div>
      ) : null}

      {planningNote ? (
        <p className="glass-surface text-sm p-4" style={{ color: "var(--color-text-secondary)" }}>
          {planningNote}
        </p>
      ) : null}

      {roleNotes.length ? (
        <div className="glass-surface p-4 flex flex-col gap-1" data-testid="trade-role-notes">
          <span className="text-xs font-bold " style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>
            Role changes (Pro)
          </span>
          {roleNotes.map((line) => (
            <span key={line} className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              {line}
            </span>
          ))}
        </div>
      ) : null}

      {roleNotesLocked && !roleNotes.length ? (
        <div className="glass-surface p-3 flex flex-wrap items-center gap-2" data-testid="trade-role-notes-lock">
          <ToneBadge label="Pro" color="var(--color-premium)" />
          <span className="min-w-0 flex-1 text-sm" style={{ color: "var(--color-text-secondary)" }}>
            Role changes for players in this trade
          </span>
          <ButtonLink href="/premium" variant="primary" size="sm">
            See Pro
          </ButtonLink>
        </div>
      ) : null}

      {verdict && !quickMode ? (
        <>
        <VerdictCard
          verdict={verdict}
          sendAssets={sendAssets}
          receiveAssets={receiveAssets}
          onBuildCounter={applyCounterAction}
          leagueId={leagueId}
          leagueName={leagueName}
          partnerTeamName={selectedTeamId === ALL_TEAMS_ID ? "" : (teamProfiles[selectedTeamId]?.team_name ?? "")}
          lens={lens}
          cardTeams={{
            partnerAvatarUrl: selectedTeamId === ALL_TEAMS_ID ? null : (teamProfiles[selectedTeamId]?.avatar_url ?? null),
            myTeamName: teamProfiles[myRosterId]?.team_name ?? null,
            myAvatarUrl: teamProfiles[myRosterId]?.avatar_url ?? null,
          }}
        />
        {rosterOverflow ? <RosterOverflowNote overflow={rosterOverflow} /> : null}
        <VerdictTrust
          assumptions={assumptions}
          context={{
            surface: "trade_analyzer",
            platform: "web",
            leagueId,
            lens,
            strategy: verdict.posture?.key ?? "retool",
            sendIds: [...sendPlayers.map((p) => p.player_id), ...sendPicks.map((p) => p.pick_id)],
            receiveIds: [...receivePlayers.map((p) => p.player_id), ...receivePicks.map((p) => p.pick_id)],
            verdictLabel: verdict.ui_verdict,
            confidence: verdict.confidence,
            valueDelta: verdict.value_delta,
            assumptionsLine: assumptions?.line ?? "",
          }}
        />
        </>
      ) : sideHasCard && hasAnyAssets && !quickMode ? (
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
          When both sides are ready, tap Analyze for the verdict.
        </p>
      ) : null}
      </>
        }
        foot={
      <>
      {sheetSide ? (
        <TradePickerSheet
          key={sheetSide}
          title={sheetSide === "send" ? "You send" : "You receive"}
          subtitle={sheetSide === "send" ? "From your roster" : selectedTeamId === ALL_TEAMS_ID ? "From any team" : `From ${activeTeamLabel}`}
          tone={sheetSide === "send" ? "danger" : "success"}
          items={sheetItems}
          initialSelected={[
            ...(sheetSide === "send" ? sendPlayers : receivePlayers).map((p) => `player:${p.player_id}`),
            ...(sheetSide === "send" ? sendPicks : receivePicks).map((p) => `pick:${p.pick_id}`),
          ]}
          onApply={applySheet}
          onClose={() => setSheetSide(null)}
          onSearch={setSheetSearch}
          searching={sheetSearchState.pending}
          searchFailed={sheetSearchState.failed}
          onRetrySearch={() => setSheetSearchAttempt((n) => n + 1)}
          onInfo={(item) => {
            const player = item.ref as RankedPlayer;
            openPlayer({ ...player, leagueId, leagueName, sourceLabel: "Trade Analyzer" });
          }}
        />
      ) : null}

      <ValuesCredit />
      </>
        }
      />
    </main>
  );
}
