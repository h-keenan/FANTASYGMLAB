import { EMPTY_COPY, WAIVER_PRO_GATE_NOTE } from "@/lib/pageCopy";
import { toneColorVar, verdictColorVar } from "@/lib/verdictToneCss";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { FreshnessLabel } from "@/components/ui/FreshnessLabel";
import { TERMS } from "@/lib/terms";
import { PageTabBar } from "@/components/PageTabBar";
import type { TabIconName } from "@/lib/tabIcons";
import { leaguePlatformName, leaguePlatformUrl } from "@/lib/leaguePlatform";
import { useRefreshableLoad } from "@/lib/useRefreshableLoad";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { PlayerIdentity } from "@/components/PlayerRow";
import { ValueStat } from "@/components/ValueStat";
import Link from "next/link";
import { Button, ButtonLink } from "@/components/Button";
import { useMemo, useState, type ReactNode } from "react";
import type { WaiverTab } from "@/lib/pageTabs";

import { api, type WaiverPlayer, type WaiverPriorityAdd, type WaiversResponse } from "@/lib/api";
import { RemoveLeagueAction } from "@/components/RemoveLeagueAction";
import { LEAGUE_DELETED_REASON } from "@/lib/notReadyMessages";
import { WaiverBoardSection, WaiverExploreTable } from "@/components/WaiverBoard";
import { PageTitle } from "@/components/PageTitle";
import { HeroCard } from "@/components/ui/HeroCard";
import { moreCountLabel, seeAllLabel, topCountLabel, WAIVER_LIST_SHOWN } from "@/lib/waiverPickView";
import { SectionTitle, LargeTitle } from "@/components/ui/TitleKit";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { WAIVER_COPY, WAIVER_ROW_COPY, WAIVER_TAB_LABELS, waiverHeroKicker, waiverHeroSub, waiverNeedTag, waiverPositionChipLabel, waiverRowSub, waiverSheetTitle, waiverWhyText } from "@/lib/waiverHeroView";
import { abbreviatePlayerName } from "@/lib/formatPlayerName";
import type { CompactPart } from "@/lib/compactModule";
import { ConfidenceMeter } from "@/components/ConfidenceMeter";
import { HighlightTarget } from "@/components/HighlightTarget";
import { InfoMark } from "@/components/ui/InfoMark";
import { OvrGauge } from "@/components/OvrGauge";
import { FilterDropdownButton } from "@/components/FilterDropdownButton";
import { Chip, ListRow, Surface } from "@/components/ui/kit";
import { Sheet } from "@/components/ui/Sheet";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerAvatarSlot } from "@/components/ui/PlayerAvatarSlot";
import { PlayerIdentityTrigger } from "@/components/PlayerIdentityTrigger";
import { PositionBadge } from "@/components/PositionBadge";
import { SectionHeading } from "@/components/SectionHeading";
import { ToneBadge } from "@/components/ToneBadge";
import { useExperienceCopy } from "@/context/ExperienceLevelContext";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import {
  confidenceColor,
  acquisitionView,
  waiverBidPillText,
  filterByRecommendation,
  formatWaiverScore,
  freeAgentContextLine,
  trendingAddLabel,
  waiverInjuryDisplay,
  waiverReasonChips,
  waiversReasonMessage,
  type WaiverRecFilter,
} from "@/lib/waiversPresentation";
import { sharedBidNote, sharedDropCandidate } from "@/lib/waiverGroups";
import type { ValuationLens } from "@/lib/valuationLens";
import { useWatchedFreeAgents } from "@/lib/useWatchedFreeAgents";
import { useLeaguePlayerSearchState } from "@/lib/leaguePlayerSearch";
import { waiverPoolWithSearch } from "@/lib/waiverSearch";
import { isIdpPositionFilter, withIdpPositionOptions } from "@/lib/idpPresentation";
import { ValuesCredit } from "@/components/ValuesCredit";
import { DroppablePlayersSection, NeedsBreakdown, SharedDropNote, SuggestedDrop, SuggestedDropPair } from "@/components/SuggestedDrop";
import { CompactModule } from "@/components/ui/CompactModule";
import { waiversHeaderParts } from "@/lib/waiversHeader";
import { limitedDataNote, needsHeadline, teamNeedStat } from "@/lib/dropsPresentation";
import { EmptyState } from "@/components/EmptyState";
import { PlayerName } from "@/components/PlayerName";
import { MONEY_COLOR, Money } from "@/components/Money";
import { TickNumber } from "@/components/TickNumber";
import { formatMoney } from "@/lib/money";
import { SkeletonList, SkeletonText } from "@/components/Skeleton";
import { Collapse } from "@/components/ui/Presence";
import { SurfaceChipRow } from "@/components/ui/SurfaceChips";
import { faabConfidenceHint, rosterRoomChip, waiverContextChips } from "@/lib/computedSurface";
import { Icon } from "@/components/ui/Icon";
import { trackUse } from "@/lib/analytics";
import { metaPartsFromLine } from "@/lib/playerMetaFit";

/**
 * Waivers page, laid out as: compact header + 3-stat strip, a
 * Recommended | Explore | Watchlist tab row, and (Recommended) the Top
 * Waiver Target card, "More recommended adds" with All/Add/Stash/Watch
 * filter pills, a Position Snapshot and the Stash / depth / FAAB tile rows.
 * Reads the same GET .../waivers endpoint mobile's WaiversScreen.tsx calls —
 * no ranking, confidence or FAAB logic here, only presentation. Reason
 * chips come only from already-computed signals (waiverReasonChips).
 *
 * The Watchlist tab is the user's Watchlist (getGmTargets) filtered to
 * players who are currently free agents in this league. There is no in-app
 * claim/add API, so the disclosure below is kept (short line + ⓘ).
 */

const disclosureText = (platform: string) =>
  `FantasyDesk does not submit waiver claims for you. Place the claim in your ${platform} league once you've decided.`;



const TAB_OPTIONS: { label: string; value: WaiverTab; glyph: TabIconName }[] = [
  { label: WAIVER_TAB_LABELS.recommended, value: "recommended", glyph: "recommended" },
  { label: "Explore", value: "explore", glyph: "explore" },
  { label: "Watchlist", value: "watchlist", glyph: "watchlist" },
];

const REC_FILTER_OPTIONS: { label: string; value: WaiverRecFilter }[] = [
  { label: "All adds", value: "all" },
  { label: "Add", value: "Add" },
  { label: "Stash", value: "Stash" },
  { label: "Watch", value: "Watch" },
];

function WaiverIdentity({ player }: { player: WaiverPlayer }) {
  const injury = waiverInjuryDisplay(player.injury_status);
  const contextLine = freeAgentContextLine(player);
  const trending = trendingAddLabel(player);
  return (
    <PlayerIdentity
      identity={{ ...player, sourceLabel: "Waivers" }}
      playerId={player.player_id}
      name={player.name || "Unknown player"}
      position={player.position}
      tier={player.tier}
      injuryStatus={injury.label}
      after={
        trending ? (
          <span className="text-xs font-bold" style={{ color: "var(--color-accent)" }}>
            {trending}
          </span>
        ) : null
      }
    >
      {player.team || "FA"}
      {contextLine ? ` · ${contextLine}` : ""}
    </PlayerIdentity>
  );
}

/** A tile whose `amount` is set counts to its new dollar value (TickNumber: tween cap + reduced motion); `value` stays the text fallback. */
export type WaiverStatItem = { label: string; value: string; amount?: number | null };

export function StatStrip({ items }: { items: WaiverStatItem[] }) {
  return (
    <div
      className="glass-surface flex items-stretch self-start"
      aria-label="Waiver summary"
      style={{ border: "var(--border-width-default) solid var(--color-border)" }}
    >
      {items.map((item, index) => (
        <div
          key={item.label}
          className="flex flex-col items-center justify-center px-3 py-1.5"
          style={index > 0 ? { borderLeft: "var(--border-width-default) solid var(--color-border)" } : undefined}
        >
          <span className="text-base font-bold" style={{ color: "var(--color-text-primary)" }}>
            {item.amount !== undefined ? (
              // Money color on the wrapper so the tick's own up/down flash (CSS) can still override it.
              <span style={{ color: MONEY_COLOR }} data-money="true">
                <TickNumber value={item.amount} format={(n) => formatMoney(Math.round(n))} testId="faab-tick" />
              </span>
            ) : (
              <Money>{item.value}</Money>
            )}
          </span>
          <span className="text-caption  font-bold" style={{ color: "var(--color-text-muted)" }}>
            {item.label}
          </span>
        </div>
      ))}
    </div>
  );
}

function ReasonChips({ chips }: { chips: string[] }) {
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {chips.map((chip) => (
        <ToneBadge key={chip} label={chip} color="var(--color-accent)" wrap />
      ))}
    </div>
  );
}

/** Display-only role flag (modules/usage_trends.py) shown beside the other reason chips. */
function UsageFlagChip({ player }: { player: WaiverPriorityAdd }) {
  const flag = player.usage_flag;
  if (!flag) return null;
  return (
    <div className="flex flex-wrap gap-1.5" data-testid="waiver-usage-flag">
      <ToneBadge label={flag.label} color={toneColorVar(flag.tone)} />
    </div>
  );
}

function FaabRange({ player, prominent = false }: { player: WaiverPriorityAdd; prominent?: boolean }) {
  const { primary, secondary, isBid } = waiverBidPillText(player);
  return (
    <div className="flex flex-col items-end gap-0.5" title={player.faab?.why || undefined}>
      <span
        className={prominent ? "text-lg font-bold" : "text-sm font-bold"}
        style={{ color: "var(--color-text-secondary)" }}
      >
        {isBid ? <Money all>{primary}</Money> : primary}
      </span>
      <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        <Money>{secondary}</Money>
      </span>
      {player.faab?.why ? <span className="sr-only">{player.faab.why}</span> : null}
    </div>
  );
}

function ValueWithRing({ player, big = false }: { player: WaiverPlayer; big?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex flex-col items-start gap-0.5">
        <span className="text-caption  font-bold" style={{ color: "var(--color-text-muted)" }}>
          Value
        </span>
        <span
          className={big ? "text-2xl font-bold" : "text-base font-bold"}
          style={{ color: "var(--color-accent)" }}
        >
          {formatWaiverScore(player.score)}
        </span>
      </div>
      <OvrGauge rating={player.overall_rating} size={big ? "md" : "sm"} />
    </div>
  );
}

/**
 * The top waiver target on the Hero/StatusHeader anatomy (coridian_ 2026-11-14, UI pass 5 D8): a cyan-rail card with the
 * kicker, who, reasons, Value and bid, and the ONE primary action ("Review add" opens the player). Everything that used to
 * stack under it (why, usage, this add's roster move, confidence, the two explainers) lives in one CompactModule below, so the
 * top of the page is short and gold is gone.
 */
function TopWaiverTargetCard({ player, addNowHref }: { player: WaiverPriorityAdd; addNowHref: string | null }) {
  const acquisition = acquisitionView(player);
  const { openPlayer } = usePlayerQuickView();
  const contextChips = waiverContextChips(player, waiverReasonChips(player, 6));
  const confidenceHint = faabConfidenceHint(player.faab);
  const moveParts: CompactPart[] = [
    { key: "move", text: player.drop_suggestion?.drop ? `Add ${abbreviatePlayerName(player.name)}, drop ${abbreviatePlayerName(player.drop_suggestion.drop.name)}` : "Roster move and reasoning", strong: true },
  ];
  const bid = waiverBidPillText(player);
  const why = waiverWhyText(player);
  const needTag = waiverNeedTag(player);
  const ref = { id: player.player_id, name: player.name || "Unknown player", position: player.position, tier: player.tier };
  const review = () => openPlayer({ ...player, sourceLabel: "Waivers" });
  return (
    <div className="flex flex-col gap-3" data-testid="top-waiver-target">
      <HeroCard
        kicker={waiverHeroKicker(player.steal_available)}
        title={abbreviatePlayerName(player.name) || "Unknown player"}
        subtitle={waiverHeroSub(player)}
        leading={<PlayerAvatarSlot player={{ ...ref, team: player.team }} tier="sheet" eager />}
        tag={needTag ?? undefined}
        stats={[{ value: bid.primary, label: bid.isBid ? WAIVER_COPY.suggestedBid : bid.secondary, money: bid.isBid }]}
        primaryLabel={acquisition.addNow && addNowHref ? undefined : WAIVER_COPY.reviewAdd}
        onPrimary={review}
      >
        {why ? (
          <p className="text-body" style={{ color: "var(--color-text-secondary)" }} data-testid={why === player.recommendation_reason ? "waiver-fit-reason" : "waiver-hero-why"}>
            <Money>{why}</Money>
          </p>
        ) : null}
        {player.drop_suggestion ? <SuggestedDropPair suggestion={player.drop_suggestion} showAdd={false} /> : null}
        <ReasonChips chips={waiverReasonChips(player)} />
        <SurfaceChipRow chips={contextChips} testId="waiver-context-chips" />
        <UsageFlagChip player={player} />
        <ValueWithRing player={player} big />
        {acquisition.addNow && addNowHref ? (
          <>
            <AddNowLink href={addNowHref} steal={player.steal_available === true} />
            <Button fullWidth variant="secondary" onClick={review}>
              {WAIVER_COPY.reviewAdd}
            </Button>
          </>
        ) : null}
      </HeroCard>
      <CompactModule id="waivers.top.detail" title="Why and roster move" icon="moves" tone="success" value={player.confidence_label} parts={moveParts}>
        <SurfaceChipRow chips={contextChips} only="hidden" testId="waiver-context-more" />
        {confidenceHint ? (
          <p className="text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="faab-low-confidence">
            {confidenceHint}
          </p>
        ) : null}
        {/* The hero already shows the bid's why (or the fit reason when there is no bid why) in full. */}
        {player.recommendation_reason && why !== player.recommendation_reason ? (
          <p className="text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="waiver-fit-reason">
            <span className="font-bold">Fit: </span>
            {player.recommendation_reason}
          </p>
        ) : null}
        {player.usage_flag ? (
          <p className="text-xs" style={{ color: "var(--color-text-secondary)" }}>
            <span className="font-bold">Usage: </span>
            {player.usage_flag.explanation}
          </p>
        ) : null}
        {player.drop_suggestion ? <SuggestedDrop suggestion={player.drop_suggestion} /> : null}
        {player.confidence_label ? (
          <ConfidenceMeter label="Confidence" value={player.confidence_label} color={confidenceColor(player.confidence_label)} />
        ) : null}
      </CompactModule>
    </div>
  );
}

/** A free agent is an instant add (no claim): hand off to the player's Sleeper league, where the add happens. */
function AddNowLink({ href, steal }: { href: string; steal: boolean }) {
  return (
    <ButtonLink
      fullWidth
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="waiver-add-now"
      onClick={() => trackUse("waivers", "sleeper_add_tapped")}
      aria-label={steal ? "Add now in Sleeper, steal available" : "Add now in Sleeper"}
    >
      Add now in Sleeper <Icon name="arrow-up-right" size="sm" />
    </ButtonLink>
  );
}

type ReasonIconKind = "up" | "down" | "spark";

function ReasonPill({ label, kind, tone }: { label: string; kind: ReasonIconKind; tone: "accent" | "success" | "warning" | "danger" }) {
  const color = tone === "accent" ? "var(--color-accent)" : verdictColorVar(tone);
  const path = kind === "up" ? "M7 17 17 7M9 7h8v8" : kind === "down" ? "M7 7l10 10M17 9v8H9" : "M13 3 5 13h6l-1 8 8-10h-6z";
  return (
    <span
      className="inline-flex items-center gap-1 text-caption font-bold px-1.5 min-w-0 max-w-full"
      style={{ color, borderRadius: "var(--radius-pill)", background: `color-mix(in srgb, ${color} 12%, transparent)`, lineHeight: "1.25rem" }}
      data-testid="waiver-reason"
    >
      <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="shrink-0">
        <path d={path} />
      </svg>
      <span className="break-words">{label}</span>
    </span>
  );
}

/**
 * "More on the wire" row on the shared kit: one ListRow (avatar, "J. Surname", position and team, the suggested bid in
 * money green). The whole row is the one tap target and opens the Sheet with everything else: value + gauge, the bid
 * range, why, usage, the cut (this add's own roster move) and the actions. A cut the whole group shares is said once
 * above the list (SharedDropNote); a row's sheet only names its cut when it differs. One primary action in the sheet:
 * "Add now in Sleeper" for a free agent, otherwise "Player details".
 */
function RecommendedRow({
  addNowHref,
  player,
  showDivider,
  sharedDropId,
  open,
  onToggle,
}: {
  addNowHref: string | null;
  player: WaiverPriorityAdd;
  showDivider: boolean;
  sharedDropId: string | null;
  open: boolean;
  onToggle: () => void;
}) {
  const { openPlayer } = usePlayerQuickView();
  const injury = waiverInjuryDisplay(player.injury_status);
  const contextLine = freeAgentContextLine(player);
  const { primary, secondary, isBid } = waiverBidPillText(player);
  const acquisition = acquisitionView(player);
  const chips = waiverReasonChips(player, 6);
  const contextChips = waiverContextChips(player, chips);
  const confidenceHint = faabConfidenceHint(player.faab);
  const flag = player.usage_flag;
  const ownDrop = player.drop_suggestion?.drop?.player_id;
  // The group's cut is said once above the list (SharedDropNote); the sheet never repeats it.
  const sharesGroupDrop = sharedDropId != null && ownDrop === sharedDropId;
  const name = abbreviatePlayerName(player.name) || "Unknown player";
  const showAddNow = acquisition.addNow && Boolean(addNowHref);
  const details = () => openPlayer({ ...player, sourceLabel: "Waivers" });
  return (
    <div style={showDivider ? { borderBottom: "var(--border-width-default) solid var(--color-border)" } : undefined} data-testid="waiver-rec-row">
      <ListRow
        avatar={<PlayerAvatarSlot player={{ id: player.player_id, name: player.name || "Unknown player", position: player.position, tier: player.tier }} tier="card" nonInteractive="The row is one button that opens the details sheet, which has Player details" />}
        title={name}
        metaParts={metaPartsFromLine(player.position, waiverRowSub({ position: player.position, team: player.team, injuryLabel: injury.label, context: contextLine }))}
        value={primary}
        valueLabel={isBid ? WAIVER_ROW_COPY.suggested : undefined}
        valueTone={isBid ? "money" : "default"}
        onPress={onToggle}
        divider={false}
        ariaLabel={`${player.name || "Player"}, bid ${primary} ${secondary}, show details`}
        testId="waiver-rec-toggle"
      />
      <Sheet
        open={open}
        onClose={onToggle}
        title={waiverSheetTitle(name)}
        description={WAIVER_ROW_COPY.sheetDescription}
        footer={
          <div className="flex flex-col gap-2">
            {showAddNow ? (
              <ButtonLink fullWidth href={addNowHref!} target="_blank" rel="noopener noreferrer" data-testid="waiver-add-now" onClick={() => trackUse("waivers", "sleeper_add_tapped")}>
                {WAIVER_ROW_COPY.addNow} <Icon name="arrow-up-right" size="sm" />
              </ButtonLink>
            ) : null}
            <Button fullWidth variant={showAddNow ? "ghost" : "primary"} onClick={details}>
              {WAIVER_ROW_COPY.playerDetails}
            </Button>
          </div>
        }
      >
        <div className="flex flex-col gap-3" data-testid="waiver-rec-details">
          <div className="flex items-center justify-between gap-3">
            <ValueWithRing player={player} />
            <FaabRange player={player} />
          </div>
          {player.drop_suggestion ? <SuggestedDropPair suggestion={player.drop_suggestion} showAdd={false} /> : null}
          <SurfaceChipRow chips={contextChips} max={contextChips.length} testId="waiver-context-chips" />
          {confidenceHint ? (
            <p className="m-0 text-caption" style={{ color: "var(--color-text-secondary)" }} data-testid="faab-low-confidence">
              {confidenceHint}
            </p>
          ) : null}
          <span className="flex flex-wrap items-center gap-1 empty:hidden">
            {chips.map((chip) => (
              <ReasonPill key={chip} label={chip} kind="spark" tone="accent" />
            ))}
            {flag ? <ReasonPill label={flag.label} kind={flag.tone === "positive" ? "up" : "down"} tone={flag.tone === "positive" ? "success" : "warning"} /> : null}
          </span>
          {player.recommendation_reason ? (
            <p className="m-0 text-caption" style={{ color: "var(--color-text-secondary)" }} data-testid="waiver-fit-reason">
              <span className="font-bold">Fit: </span>
              {player.recommendation_reason}
            </p>
          ) : null}
          {player.faab?.why ? (
            <p className="m-0 text-caption" style={{ color: "var(--color-text-secondary)" }}>
              <span className="font-bold">Why: </span>
              <Money>{player.faab.why}</Money>
            </p>
          ) : null}
          {flag ? (
            <p className="m-0 text-caption" style={{ color: "var(--color-text-secondary)" }}>
              <span className="font-bold">Usage: </span>
              {flag.explanation}
            </p>
          ) : null}
          {player.drop_suggestion && !sharesGroupDrop ? <SuggestedDrop suggestion={player.drop_suggestion} bare /> : null}
          {acquisition.reason ? (
            <p className="m-0 text-caption" style={{ color: "var(--color-text-secondary)" }} data-testid="waiver-acquisition-reason">
              <span className="font-bold">Availability: </span>
              {acquisition.reason}
            </p>
          ) : null}
        </div>
      </Sheet>
    </div>
  );
}

function FreeAgentRow({ player }: { player: WaiverPlayer }) {
  return (
    <div
      className="flex flex-col gap-1 py-2"
      style={{
        borderBottom: "var(--border-width-default) solid var(--color-border)",
        opacity: player.stale_free_agent ? 0.55 : 1,
      }}
    >
      <WaiverIdentity player={player} />
      <div className="flex items-center gap-3 pl-1">
        <ValueStat value={formatWaiverScore(player.score)} align="left" />
        <OvrGauge rating={player.overall_rating} size="sm" />
        {player.position_rank ? (
          <PositionBadge position={player.position} rank={player.position_rank} title={`Ranked #${player.position_rank} among all ${player.position}s. Overall, not just free agents.`} />
        ) : null}
      </div>
    </div>
  );
}

/** Small tile used by Position Snapshot and the Stash / depth / FAAB rows. */
function PlayerTile({ position, player, note }: { position: string; player: WaiverPlayer; note?: string }) {
  return (
    <PlayerIdentityTrigger identity={{ ...player, sourceLabel: "Waivers" }} className="desk-tile min-w-[8.5rem]">
      <div className="glass-surface flex flex-col items-center gap-1 p-3">
        <PositionBadge position={position} />
        <PlayerAvatar playerId={player.player_id} name={player.name} position={player.position} team={player.team} tier={player.tier} size={40} />
        <OvrGauge rating={player.overall_rating} size="md" />
        <PlayerName name={player.name || "Unknown"} className="text-label font-bold text-center" style={{ color: "var(--color-text-primary)" }} />
        <div className="flex flex-col items-center gap-0.5">
          <ValueStat value={formatWaiverScore(player.score)} align="center" />
          {note ? (
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              {note}
            </span>
          ) : null}
        </div>
      </div>
    </PlayerIdentityTrigger>
  );
}

function TileRow({ title, players, highlightPlayerId, help }: { title: string; players: WaiverPlayer[]; highlightPlayerId?: string; help?: ReactNode }) {
  if (players.length === 0) return null;
  return (
    <section className="flex flex-col gap-2">
      <SectionHeading icon="addDrop" topic="waivers" help={help}>{title}</SectionHeading>
      <div className="desk-wrap flex gap-3 overflow-x-auto pb-1">
        {players.map((player) => (
          <HighlightTarget key={player.player_id} active={player.player_id === highlightPlayerId}>
            <PlayerTile position={player.position ?? ""} player={player} note={player.team ?? undefined} />
          </HighlightTarget>
        ))}
      </div>
    </section>
  );
}

// Skill positions first; K only as its own tile, last.
const BEST_AVAILABLE_POSITIONS = ["QB", "RB", "WR", "TE", "K"];
/** Free-agent rows drawn at first, and added by each "Show more": a 300-player wire must not paint all at once. */
const FREE_AGENT_LIST_PAGE_ROWS = 60;
const FILTER_POSITIONS = ["ALL", "QB", "RB", "WR", "TE", "K"];

/** The free-agent list's empty line. A search still running (a loading skeleton), or one that failed (the strip above), never reads as "no players". */
function SearchEmpty({ pending, failed }: { pending: boolean; failed: boolean }) {
  if (pending) return <SkeletonList label="matching free agents" count={3} />;
  if (failed) return null; // the failed-search strip above the list says so and offers Try again
  return <EmptyState title="No free agents match." />;
}

/** "Showing 60 of 300" with a button that draws the next page of rows. */
function ShowMoreFreeAgents({ onShowMore, shown, total }: { onShowMore: () => void; shown: number; total: number }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>
        Showing {shown} of {total} available players.
      </p>
      <Button variant="secondary" onClick={onShowMore}>
        Show more
      </Button>
    </div>
  );
}

export function WaiversContent({
  leagueName,
  data,
  highlightPlayerId,
  initialTab,
  leagueId,
  lens,
}: {
  leagueName: string;
  data: WaiversResponse;
  /** See components/HighlightTarget.tsx — a GM Plan/Dashboard waiver tile's specific
   * player, threaded through as ?playerId= (gamePlanTileHref). */
  highlightPlayerId?: string;
  /** `?tab=` deep link (the GM orb's "Waivers > Explore"); wins over the player-based default. */
  initialTab?: WaiverTab;
  /** Needed for the Watchlist tab (Watchlist lookup) and the free-agent search. */
  leagueId?: string;
  /** The league's valuation lens: with `leagueId` it lets a typed search reach free agents beyond the loaded list. */
  lens?: ValuationLens;
}) {
  // Sleeper has no documented per-player add link, so "Add now" hands off to the league (same handoff as the claim note).
  const platform = leaguePlatformName(leagueId);
  const platformUrl = leaguePlatformUrl(leagueId);
  const addNowHref = platformUrl;
  // A GM Plan/Dashboard deep link to a player who isn't on the Recommended
  // tab opens Explore so the highlighted free agent is visible.
  const [tab, setTab] = useState<WaiverTab>(() => {
    if (initialTab) return initialTab;
    if (!highlightPlayerId) return "recommended";
    const onRecommended = [
      ...data.priority_adds,
      ...data.stash_candidates,
      ...data.watchlist_candidates,
      ...data.faab_targets,
    ].some((p) => p.player_id === highlightPlayerId);
    return onRecommended ? "recommended" : "explore";
  });
  // Already on Waivers when a tab link is picked: the page stays mounted.
  const [seenInitialTab, setSeenInitialTab] = useState(initialTab);
  if (initialTab !== seenInitialTab) {
    setSeenInitialTab(initialTab);
    if (initialTab) setTab(initialTab);
  }
  const [recFilter, setRecFilter] = useState<WaiverRecFilter>("all");
  const [openRowId, setOpenRowId] = useState<string | null>(highlightPlayerId ?? null);
  const [search, setSearch] = useState("");
  const [position, setPosition] = useState("ALL");
  const copy = useExperienceCopy();

  const notice = data.reason ? waiversReasonMessage(data.reason) : null;
  const limitedNote = limitedDataNote(data.model_status);

  // The Watchlist is read when its tab is open (a failed read says so and retries in place; leaving the tab and coming back reads again).
  const watchlistLoad = useRefreshableLoad<string[]>(
    async () => (tab === "watchlist" && leagueId ? (await api.getGmTargets(leagueId)).targets.map((t) => t.player_id) : []),
    tab === "watchlist" && leagueId ? `watchlist:${leagueId}` : "idle",
    0,
    "Couldn't load your Watchlist.",
  );
  const targetIds = watchlistLoad.state.status === "ready" ? watchlistLoad.state.data : null;

  const priorityAdds = data.priority_adds;
  // The board's Best add is the page's one hero; without a board the top Priority Add is. The rest are the list.
  const boardHeroId = data.waiver_board?.best_move?.player_id ?? null;
  const topPriority = boardHeroId ? null : (priorityAdds[0] ?? null);
  const secondaryPriority = priorityAdds.filter((p) => p.player_id !== topPriority?.player_id && p.player_id !== boardHeroId);
  const [moreOpen, setMoreOpen] = useState(false);
  const visibleSecondary = filterByRecommendation(secondaryPriority, recFilter);
  const sharedDrop = sharedDropCandidate(visibleSecondary);
  const bidNote = sharedBidNote(visibleSecondary);

  const bestAvailable = useMemo(() => {
    const recommendable = data.players.filter((p) => p.recommendable !== false);
    const activeAgents = recommendable.filter((p) => !p.stale_free_agent && (p.score ?? 0) > 0);
    const source = activeAgents.length > 0 ? activeAgents : recommendable;
    return BEST_AVAILABLE_POSITIONS.map((pos) => {
      const group = source.filter((p) => p.position === pos);
      if (group.length === 0) return null;
      const top = [...group].sort((a, b) => (b.score ?? 0) - (a.score ?? 0))[0];
      return { position: pos, player: top, count: group.length };
    }).filter((entry): entry is { position: string; player: WaiverPlayer; count: number } => entry !== null);
  }, [data.players]);

  const idpPlayers = useMemo(() => data.idp_players ?? [], [data.idp_players]);
  const positionFilters = withIdpPositionOptions(FILTER_POSITIONS, idpPlayers);

  // The loaded wire is the top free agents; a typed search also asks the server (free agents only) so a deeper one is still
  // findable. IDP free agents are loaded in full, so they need no server search. App twin: WaiversScreen.
  const idpTab = isIdpPositionFilter(position);
  const [searchAttempt, setSearchAttempt] = useState(0);
  const searchState = useLeaguePlayerSearchState(idpTab || !leagueId || !lens ? "" : leagueId, lens ?? "", search, { availableOnly: true, attempt: searchAttempt });
  const ownRosterIds = useMemo(() => new Set((data.droppable_players?.players ?? []).map((p) => p.player_id)), [data.droppable_players]);
  const filteredFreeAgents = useMemo(() => {
    const query = search.trim().toLowerCase();
    const pool = idpTab ? idpPlayers : waiverPoolWithSearch(data.players, searchState.players, ownRosterIds);
    return pool
      .filter((p) => position === "ALL" || p.position === position)
      .filter((p) => !query || (p.name ?? "").toLowerCase().includes(query));
  }, [data.players, idpPlayers, idpTab, position, search, searchState.players, ownRosterIds]);

  const [shownRows, setShownRows] = useState(FREE_AGENT_LIST_PAGE_ROWS);
  const showMoreRows = () => setShownRows((n) => n + FREE_AGENT_LIST_PAGE_ROWS);

  const visibleFreeAgents = useMemo(() => {
    const base = filteredFreeAgents.slice(0, shownRows);
    // A GM Plan tile's named player can be ranked below this list's preview
    // cutoff — guarantee it still surfaces (same fail-open principle).
    if (!highlightPlayerId || base.some((p) => p.player_id === highlightPlayerId)) return base;
    const target = filteredFreeAgents.find((p) => p.player_id === highlightPlayerId);
    return target ? [target, ...base] : base;
  }, [filteredFreeAgents, highlightPlayerId, shownRows]);

  const wire = useMemo(() => [...data.players, ...idpPlayers], [data.players, idpPlayers]);
  const watched = useWatchedFreeAgents(leagueId ?? "", lens ?? null, wire, targetIds);
  const watchlistPlayers = watched.players;

  const renderSecondary = (rows: WaiverPriorityAdd[], lastIsEnd: boolean) =>
    rows.map((player, i) => {
      return (
        <HighlightTarget key={player.player_id} active={player.player_id === highlightPlayerId}>
          <RecommendedRow
            addNowHref={addNowHref}
            player={player}
            showDivider={!(lastIsEnd && i === rows.length - 1)}
            sharedDropId={sharedDrop?.playerId ?? null}
            open={openRowId === player.player_id}
            onToggle={() => setOpenRowId((id) => (id === player.player_id ? null : player.player_id))}
          />
        </HighlightTarget>
      );
    });

  if (notice) {
    return (
      <main className="flex-1 flex items-center justify-center px-4">
        <div className="flex flex-col items-center gap-3">
          <p className="text-sm text-center" style={{ color: "var(--color-text-muted)" }}>
            {notice}
          </p>
          {leagueId && data.reason === LEAGUE_DELETED_REASON ? <RemoveLeagueAction leagueId={leagueId} /> : null}
        </div>
      </main>
    );
  }

  const faabItem =
    data.faab_enabled === false
      ? { label: "Waivers", value: data.waiver_mode === "reverse_standings" ? "Reverse" : "Rolling" }
      : { label: "FAAB", value: data.faab_remaining != null ? formatMoney(data.faab_remaining) : "—", amount: data.faab_remaining ?? null };
  const stats: WaiverStatItem[] = [
    { label: "Available", value: String(data.available_count ?? data.players.length) },
    faabItem,
    { label: "Team need", value: teamNeedStat(data) },
  ];

  // Beginner explanations ride behind the "?" next to the page name (PageTitle
  // `info`) instead of three orphan chips on their own row.
  const helpLines = [
    copy.help("waiversIntro"),
    data.faab_enabled !== false ? copy.help("faab") : null,
    copy.isBeginner ? copy.help("averageWireValue") : null,
    copy.help("waiverValue"),
    copy.help("waiverConfidence"),
  ].filter((line): line is string => Boolean(line));
  // The Position snapshot goes in the side column with the droppable players; when it would be the only thing there it sits under the board instead, so the board is not left beside a hole.
  const sideHasMore =
    Boolean(data.droppable_players) || !data.entitlement.is_premium;
  const snapshotInMain = !sideHasMore;
  const snapshotSection =
    bestAvailable.length > 0 ? (
      <section className="flex flex-col gap-2" aria-labelledby="snapshot-heading">
        <SectionTitle id="snapshot-heading" icon="stats" topic="waivers">{WAIVER_COPY.positionSnapshot}</SectionTitle>
        <div className="desk-wrap flex gap-3 overflow-x-auto pb-1">
          {bestAvailable.map(({ position: pos, player, count }) => (
            <PlayerTile key={pos} position={pos} player={player} note={`${count} active`} />
          ))}
        </div>
      </section>
    ) : null;

  const helpInfo =
    helpLines.length > 0 ? (
      <div className="flex flex-col gap-1">
        {helpLines.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    ) : undefined;

  return (
    <main className="page-shell page-shell-desk">
      {leagueId ? <PageTabBar family="team" active="waivers" leagueId={leagueId} leagueName={leagueName} /> : null}
      <DeskColumns
        solo="full"
        main={
      <>
      <header className="flex flex-col gap-2">
        <div className="flex flex-col gap-1">
          <PageTitle page="Waivers" leagueName={leagueName} info={helpInfo} hideHeading />
          <LargeTitle>{WAIVER_COPY.title}</LargeTitle>
          {data.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={data.sleeper_data_as_of} className="block text-xs" /> : null}
        </div>
        {/* ONE compact header module: summary "394 available · $81 FAAB · Need QB"; the stat strip, needs sentence,
            position badges, ranking notes, Sleeper link and injury cover are all inside, one tap away. Nothing was
            removed (coridian_: "look how much space is wasted by informational garbage"). App twin: WaiversScreen. */}
        <CompactModule
          id="waivers.header"
          testId="waivers-header-module"
          title={WAIVER_COPY.headerModuleTitle}
          icon="addDrop"
          topic="waivers"
          parts={waiversHeaderParts({ available: data.available_count ?? data.players.length, faabLabel: faabItem.label, faab: faabItem.value, need: teamNeedStat(data), room: rosterRoomChip(data.roster_state) })}
          action={
            platformUrl ? (
              <a href={platformUrl} target="_blank" rel="noopener noreferrer" className="tap-link inline-flex min-h-11 items-center text-sm font-bold" style={{ color: "var(--color-accent)" }}>
                {platform} <Icon name="arrow-up-right" size="sm" />
              </a>
            ) : undefined
          }
        >
          <div className="flex flex-col gap-3">
            <StatStrip items={stats} />
            {tab === "recommended" ? (
              <>
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-sm min-w-0" style={{ color: "var(--color-text-secondary)" }} data-testid="needs-headline">
                {needsHeadline(data)}
              </p>
              {data.needed_positions.length > 0 ? (
                <span className="inline-flex flex-wrap items-center gap-1" data-testid="needs-badges">
                  {data.needed_positions.map((pos) => (
                    <PositionBadge key={pos} position={pos} />
                  ))}
                </span>
              ) : null}
            </div>
            {data.needs_model ? <NeedsBreakdown needs={data.needs_model} /> : null}
            {limitedNote ? (
              <p className="text-xs" style={{ color: "var(--color-warning)" }} data-testid="limited-data-note">
                {limitedNote}
              </p>
            ) : null}
            <div className="flex items-center">
              <span className="text-xs font-semibold" style={{ color: "var(--color-text-muted)" }}>
                How Priority Adds rank
              </span>
              <InfoMark label="how Priority Adds rank" lines={["Need fits and injury cover rank first, then value.", disclosureText(platform)]} />
            </div>
            <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
              Place claims in {platform}. We don&apos;t submit them.
            </p>
            {data.team_defense?.empty_slot ? (
              <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                Your D/ST slot is open. Team defenses are not ranked here, so check {platform}&apos;s free agents for one.
              </p>
            ) : null}
            {data.injury_positions && data.injury_positions.length > 0 ? (
              <p className="text-xs" style={{ color: "var(--color-warning)" }}>
                Injury cover: {data.injury_positions.join(" / ")} ({data.injured_starters ?? 0} injured starter
                {data.injured_starters === 1 ? "" : "s"}).
              </p>
            ) : null}

              </>
            ) : null}
          </div>
        </CompactModule>
      </header>

      <div className="flex flex-wrap items-center gap-2" data-testid="waiver-controls">
        <div className="w-full">
          <SegmentedControl<WaiverTab>
            active={tab}
            options={TAB_OPTIONS.map((option) => ({ key: option.value, label: option.label }))}
            onChange={setTab}
            ariaLabel="View"
            testId="waivers-view-select"
          />
        </div>
        {tab === "explore" ? (
          <>
            <input
              type="text"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setShownRows(FREE_AGENT_LIST_PAGE_ROWS);
              }}
              placeholder="Search free agents"
              aria-label="Search free agents"
              className="filter-input px-3 text-sm flex-1 min-w-[8rem]"
              style={{ minHeight: "2.75rem" }}
            />
            <div role="group" aria-label={WAIVER_ROW_COPY.positionFilter} className="flex w-full gap-2 overflow-x-auto" data-testid="waiver-position-chips">
              {positionFilters.map((pos) => (
                <Chip
                  key={pos}
                  selected={position === pos}
                  onPress={() => {
                    setPosition(pos);
                    setShownRows(FREE_AGENT_LIST_PAGE_ROWS);
                  }}
                  testId="waiver-position-chip"
                >
                  {waiverPositionChipLabel(pos)}
                </Chip>
              ))}
            </div>
            {searchState.failed ? <RefreshFailedStrip text="Couldn't search every free agent." onRetry={() => setSearchAttempt((n) => n + 1)} testId="waiver-search-failed" /> : null}
            {searchState.pending && filteredFreeAgents.length > 0 ? <SkeletonText label="more free agents" lines={1} /> : null}
          </>
        ) : null}
      </div>

      {tab === "recommended" ? (
        <>
          {data.waiver_board ? <WaiverBoardSection board={data.waiver_board} addNowHref={addNowHref} /> : null}
          <section className="flex flex-col gap-3" aria-labelledby="priority-adds-heading">
            <span id="priority-adds-heading" className="sr-only">
              Priority Adds
            </span>
            {!topPriority && boardHeroId ? null : !topPriority ? (
              <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
                {data.waiver_board && data.waiver_board.total > 0
                  ? "No Priority Add is a need right now. The board above has the moves that still help."
                  : EMPTY_COPY.waiversNone}
              </p>
            ) : (
              <HighlightTarget active={topPriority.player_id === highlightPlayerId}>
                <TopWaiverTargetCard player={topPriority} addNowHref={addNowHref} />
              </HighlightTarget>
            )}
          </section>

          {secondaryPriority.length > 0 ? (
            <section className="flex flex-col gap-3" aria-labelledby="more-adds-heading">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SectionTitle id="more-adds-heading" icon="moves" topic="waivers" right={topCountLabel(visibleSecondary.length) ? <span className="text-body-sm font-semibold" style={{ color: "var(--color-text-secondary)" }}>{moreOpen ? `all ${visibleSecondary.length}` : topCountLabel(visibleSecondary.length)}</span> : undefined}>{WAIVER_COPY.moreOnTheWire}</SectionTitle>
                <FilterDropdownButton<WaiverRecFilter> label="Recommendation filter" options={REC_FILTER_OPTIONS} value={recFilter} onChange={setRecFilter} testId="waivers-rec-filter" />
              </div>
              {visibleSecondary.length === 0 ? (
                <EmptyState title="None in this group." />
              ) : (
                <Surface padding="none">
                  {sharedDrop || bidNote ? (
                    <div className="flex flex-col gap-0.5 px-4 py-1" style={{ borderBottom: "var(--border-width-default) solid var(--color-border)" }}>
                      {sharedDrop ? <SharedDropNote drop={sharedDrop.first.drop_suggestion!.drop!} count={sharedDrop.count} /> : null}
                      {bidNote ? (
                        <p className="m-0 text-xs pb-1" style={{ color: "var(--color-text-muted)" }} data-testid="waiver-bid-note">
                          Bid ranges are <Money>{bidNote}</Money>. Tap a row for its value, why and roster move.
                        </p>
                      ) : null}
                    </div>
                  ) : null}
                  {renderSecondary(visibleSecondary.slice(0, WAIVER_LIST_SHOWN), visibleSecondary.length <= WAIVER_LIST_SHOWN)}
                  {visibleSecondary.length > WAIVER_LIST_SHOWN ? (
                    <>
                      <Collapse open={moreOpen}>{renderSecondary(visibleSecondary.slice(WAIVER_LIST_SHOWN), true)}</Collapse>
                      <Button
                        variant="ghost"
                        fullWidth
                        aria-expanded={moreOpen}
                        onClick={() => setMoreOpen((o) => !o)}
                        data-testid="more-adds-expand"
                        className="justify-between w-full gap-2"
                      >
                        <span>{seeAllLabel("adds on the wire", visibleSecondary.length, WAIVER_LIST_SHOWN, moreOpen)}</span>
                        <span className="flex items-center gap-1" style={{ color: "var(--color-text-secondary)" }}>
                          {moreOpen ? null : moreCountLabel(visibleSecondary.length)}
                          <span aria-hidden="true" style={{ display: "inline-block", transition: "transform var(--motion-base) var(--ease-out)", transform: moreOpen ? "rotate(90deg)" : "none" }}><Icon name="chevron-right" size="sm" /></span>
                        </span>
                      </Button>
                    </>
                  ) : null}
                </Surface>
              )}
            </section>
          ) : null}

          {snapshotInMain ? snapshotSection : null}
        </>
      ) : null}

      {tab === "explore" ? (
        <>
        {data.waiver_board ? <WaiverExploreTable players={filteredFreeAgents} board={data.waiver_board} limit={shownRows} /> : null}
        {data.waiver_board && filteredFreeAgents.length === 0 ? <SearchEmpty pending={searchState.pending} failed={searchState.failed} /> : null}
        {data.waiver_board && filteredFreeAgents.length > shownRows ? <ShowMoreFreeAgents onShowMore={showMoreRows} shown={shownRows} total={filteredFreeAgents.length} /> : null}
        {data.waiver_board ? null : <section className="flex flex-col gap-3" aria-labelledby="all-free-agents-heading">
          <SectionHeading
            icon="players"
            topic="waivers"
            help={
              <InfoMark
                label="all free agents"
                lines={["Showing the best available players not currently on a roster in this league. Stale or retired profiles are pushed to the bottom."]}
              />
            }
          >
            <span id="all-free-agents-heading">{WAIVER_COPY.allFreeAgents}</span>
          </SectionHeading>
          {visibleFreeAgents.length === 0 ? (
            <SearchEmpty pending={searchState.pending} failed={searchState.failed} />
          ) : (
            <>
              <div className="glass-surface flex flex-col px-3">
                {visibleFreeAgents.map((player) => (
                  <HighlightTarget key={player.player_id} active={player.player_id === highlightPlayerId}>
                    <FreeAgentRow player={player} />
                  </HighlightTarget>
                ))}
              </div>
              {filteredFreeAgents.length > visibleFreeAgents.length ? (
                <ShowMoreFreeAgents onShowMore={showMoreRows} shown={visibleFreeAgents.length} total={filteredFreeAgents.length} />
              ) : null}
            </>
          )}
        </section>}
        </>
      ) : null}

      {tab === "watchlist" ? (
        <section className="flex flex-col gap-3" aria-labelledby="watchlist-heading">
          <SectionTitle id="watchlist-heading" icon="watchlist" topic="waivers">{WAIVER_COPY.watchlist}</SectionTitle>
          {watchlistLoad.state.status === "error" || !leagueId ? (
            <RefreshFailedStrip text="Couldn't load your Watchlist." onRetry={watchlistLoad.retry} testId="watchlist-load-failed" />
          ) : targetIds === null ? (
            <SkeletonList label={TERMS.watchlist} count={3} />
          ) : watched.pending && watchlistPlayers.length === 0 ? (
            <SkeletonList label={TERMS.watchlist} count={3} />
          ) : watchlistPlayers.length === 0 && !watched.failed ? (
            <EmptyState title="None of your Watchlist players are free agents right now." />
          ) : watchlistPlayers.length === 0 ? null : (
            <div className="glass-surface flex flex-col px-3">
              {watchlistPlayers.map((player) => (
                <FreeAgentRow key={player.player_id} player={player} />
              ))}
            </div>
          )}
          {watched.failed ? <RefreshFailedStrip text="Couldn't check everyone on your Watchlist." onRetry={watched.retry} testId="watchlist-check-failed" /> : null}
          {leagueId ? (
            <Link
              href={`/gm-targets/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`}
              className="inline-flex min-h-11 items-center text-sm font-bold self-start"
              style={{ color: "var(--color-accent)" }}
            >
              Manage Watchlist <Icon name="arrow-right" size="sm" />
            </Link>
          ) : null}
        </section>
      ) : null}
      </>
        }
        side={
          tab === "recommended" ? (
        <>
          <DroppablePlayersSection data={data.droppable_players} />

          {snapshotInMain ? null : snapshotSection}

          {!data.entitlement.is_premium ? (
            <div
              className="p-4 flex flex-col gap-2"
              style={{ background: "var(--color-action-soft)", border: "var(--border-width-default) solid var(--color-premium)" }}
            >
              <p className="text-sm font-bold">Full waiver board and FAAB shortlist</p>
              <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
                {WAIVER_PRO_GATE_NOTE}
              </p>
              {data.usage_gate ? (
                <p className="text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="waiver-usage-gate">
                  Pro also adds usage trends and role flags to each pickup.
                </p>
              ) : null}
              <ButtonLink href="/premium" variant="primary" size="sm">
                Upgrade <Icon name="arrow-right" size="sm" />
              </ButtonLink>
            </div>
          ) : null}
        </>
          ) : null
        }
        foot={
          <>
            {tab === "recommended" && data.entitlement.is_premium ? (
              <div className="desk-tiles">
                <TileRow
                  title="Top Stash Candidates"
                  players={data.stash_candidates}
                  highlightPlayerId={highlightPlayerId}
                  help={
                    <InfoMark
                      label="stash, depth and FAAB lists"
                      lines={[
                        "Stash, depth and FAAB lists are ranked by raw value. They include positions you don't currently need, so a higher number here can still rank below a lower one in Priority Adds above. Kickers and defenses are never stash candidates.",
                      ]}
                    />
                  }
                />
                <TileRow title={TERMS.depthAdds} players={data.watchlist_candidates} highlightPlayerId={highlightPlayerId} />
                <TileRow title="FAAB Shortlist" players={data.faab_targets} highlightPlayerId={highlightPlayerId} />
              </div>
            ) : null}
            <ValuesCredit freshness={["values", "injuries"]} />
          </>
        }
      />
    </main>
  );
}
