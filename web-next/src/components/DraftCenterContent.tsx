"use client";

import { DeskGrid } from "@/components/ui/DeskColumns";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SkeletonList } from "@/components/Skeleton";
import { useMemo, useState, type ReactNode } from "react";

import { InsightLink } from "@/components/ui/InsightLink";
import type { InsightKey } from "@/lib/insightLinks";

import type { PositionNeedGroup, DraftCard, DraftCenterResponse, DraftPickAsset, LiveDraftDiscoveryResponse, PremiumUpsell } from "@/lib/api";
import { PickRow, draftPickRowProps } from "@/components/PickRow";
import { PickGroupList } from "@/components/PickGroupList";
import dynamic from "next/dynamic";

import { SkeletonCard } from "@/components/Skeleton";
import { liveDraftIds } from "@/lib/liveDraftPresentation";
import { pickProvenance } from "@/lib/pickGroups";
import { PillRow } from "@/components/PillRow";
import { CompactModule } from "@/components/ui/CompactModule";
import { formatRank } from "@/components/SnapshotTile";
import { SnapshotTileGlyph, type SnapshotGlyphName } from "@/components/SnapshotTileGlyph";
import { AccentCard } from "@/components/AccentCard";
import { EmptyState } from "@/components/EmptyState";
import { IconRow } from "@/components/IconRow";
import { ToneBadge } from "@/components/ToneBadge";
import { ValueRing } from "@/components/ValueRing";
import { percentileFromRank } from "@/lib/leagueRankingsPresentation";
import { metricToneBand } from "@/lib/playerPresentation";
import {
  POSTURE_REASON_MESSAGE,
  draftToneColor,
  leagueSizeFromPicks,
  showsScopeToggle,
  visibleDraftPicks,
  type PickScope,
} from "@/lib/draftCenterPresentation";
import {
  DRAFT_CENTER_NOT_READY_ACTION,
  DRAFT_CENTER_NOT_READY_SUBTITLE,
  DRAFT_CENTER_NOT_READY_TITLE,
  draftCenterNotReady,
} from "@/lib/draftCenterReason";
import { ValuesCredit } from "@/components/ValuesCredit";
import { RookieAdpBoard } from "@/components/RookieAdpBoard";
import { StructuredRow, StructuredRowList } from "@/components/ui/StructuredRow";
import { TeamAvatar } from "@/components/TeamAvatar";
import { TeamNameLink } from "@/components/TeamNameLink";
import { cardRows, signalPills, signalSpokenLabel, strategyTone, type DraftSignalRow } from "@/lib/draftSignals";
import { PageTitle } from "@/components/PageTitle";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { ProspectsTab } from "@/components/ProspectsTab";
import { TopProspectsAtPick } from "@/components/TopProspectsAtPick";
import { topicVar } from "@/lib/destinationAccent";
import { needPositionsFrom } from "@/lib/scoutingLens";

// The live room is only ever opened while a draft is live: its own chunk keeps it out of every Draft page visit.
const LiveDraftRoom = dynamic(() => import("@/components/LiveDraftRoom").then((m) => m.LiveDraftRoom), {
  loading: () => <SkeletonCard lines={4} />,
});

/**
 * Ports mobile's DraftCenterScreen.tsx (the GM_TOOLS "Draft Center" nav
 * destination) for Revision 14 — same two endpoints, same scope: your own
 * draft stance, pick values with a My Picks/League toggle, and the
 * league-wide decision/partner cards. The page is named "Draft" in the nav
 * (2026-11-16 consolidation): the live draft room is its "Live room" tab, which
 * exists only while a Sleeper draft is in progress or paused (the old Live Draft
 * route redirects to ?tab=live; with no live draft it opens Overview). College
 * prospect scouting moved to Players > Prospects (`?tab=scouting` here redirects there).
 */
export type DraftCenterTab = "overview" | "picks" | "prospects" | "live";

export function parseDraftCenterTab(value: string | null | undefined): DraftCenterTab {
  return value === "picks" || value === "live" || value === "prospects" ? value : "overview";
}

export function DraftCenterContent({
  leagueId,
  leagueName,
  data,
  picks,
  myRosterId,
  initialTab = "overview",
  onTabChange,
  needGroups = null,
  liveDiscovery = null,
  lens = "Dynasty",
  proLock = null,
  picksFailed = false,
  onRetryPicks,
  rosterFailed = false,
  onRetryRoster,
  liveDiscoveryPending = false,
  onRetry,
}: {
  /** With it, the posture cells link to the rankings / plan that explain them. */
  leagueId?: string;
  leagueName: string;
  data: DraftCenterResponse;
  /** The league's pick assets; null while they are still loading (never shown as "no picks"). */
  picks: DraftPickAsset[] | null;
  /** The picks read failed: the Picks tab says so with Retry instead of "no picks". */
  picksFailed?: boolean;
  onRetryPicks?: () => void;
  /** Reading "which team is mine" failed: My Picks says so with Retry instead of quietly showing the whole league. */
  rosterFailed?: boolean;
  onRetryRoster?: () => void;
  /** Read Draft Center again (the "not ready yet" note offers it as Try again). */
  onRetry?: () => void;
  /** The live-draft discovery has not answered yet: a `?tab=live` link waits on the Live room instead of showing Overview and jumping. */
  liveDiscoveryPending?: boolean;
  myRosterId: string;
  initialTab?: DraftCenterTab;
  onTabChange?: (tab: DraftCenterTab) => void;
  needGroups?: PositionNeedGroup[] | null;
  /** The league's Sleeper draft discovery: the "Live room" tab shows only while it reports a drafting/paused draft. */
  liveDiscovery?: LiveDraftDiscoveryResponse | null;
  lens?: string;
  /**
   * Free callers: the Prospects tab and the "Top prospects at your pick" module are free, everything else here is Pro.
   * With this set the page shows only Overview (that module plus the Pro upsell card) and Prospects.
   */
  proLock?: { upsell: PremiumUpsell | null } | null;
}) {
  const league = leagueId ? { id: leagueId, name: leagueName } : null;
  const [selectedTab, setTab] = useState<DraftCenterTab>(initialTab);
  const liveAvailable = liveDraftIds(liveDiscovery).live.length > 0;
  // `?tab=live` with no live draft (a stale bookmark, the retired Live Draft route) is just the Draft page.
  // A Free caller can only open Overview and Prospects; a stale ?tab=picks or ?tab=live lands on Overview.
  const tab: DraftCenterTab =
    (selectedTab === "live" && !liveAvailable && !liveDiscoveryPending) || (proLock && (selectedTab === "picks" || selectedTab === "live")) ? "overview" : selectedTab;
  // The GM orb can pick another Draft Center tab while this page is mounted.
  const [seenInitialTab, setSeenInitialTab] = useState(initialTab);
  if (initialTab !== seenInitialTab) {
    setSeenInitialTab(initialTab);
    setTab(initialTab);
  }
  // Nothing to scope to without a resolved roster — don't strand the user
  // on an empty "My Picks" tab they can't fill, same guard mobile's screen
  // applies to its own initial pickScope.
  // The scope follows the roster once it lands (it can arrive after first paint); a tap on the toggle is the user's own choice and wins.
  const [pickScopeChoice, setPickScopeChoice] = useState<PickScope | null>(null);
  const pickScope: PickScope = pickScopeChoice ?? (myRosterId || rosterFailed ? "mine" : "league");
  const pickReads = { picksFailed, rosterFailed, myRosterId };
  const setPickScope = setPickScopeChoice;
  const pickList = useMemo(() => picks ?? [], [picks]);

  const visiblePicks = useMemo(
    () => visibleDraftPicks(pickList, pickScope, myRosterId),
    [pickList, pickScope, myRosterId],
  );

  const myPicks = useMemo(
    () => (myRosterId ? pickList.filter((pick) => pick.owner_roster_id === myRosterId) : []),
    [pickList, myRosterId],
  );
  const leagueSize = useMemo(() => leagueSizeFromPicks(pickList), [pickList]);

  const { posture, posture_reason: postureReason, decision_cards: decisionCards, partner_cards: partnerCards } = data;
  // The server answered with a reason (rankings or player data not built yet): say so, with Try again, in place of the empty sections.
  const notReady = draftCenterNotReady(data);

  return (
    <main className="page-shell page-shell-desk">
      <header className="flex flex-col gap-1">
        <PageTitle page="Draft" leagueName={leagueName} />
      </header>

      <PillRow topic="draft"
        sticky
        fullWidth
        ariaLabel="Draft section"
        options={[
          { label: "Overview", value: "overview", glyph: "overview" },
          ...(proLock ? [] : [{ label: "Picks", value: "picks", glyph: "picks" as const }]),
          { label: "Prospects", value: "prospects", glyph: "prospects" },
          ...(liveAvailable && !proLock ? [{ label: "Live room", value: "live", glyph: "scores" as const }] : []),
        ]}
        active={tab}
        onSelect={(value) => {
          const next = parseDraftCenterTab(value);
          setTab(next);
          onTabChange?.(next);
        }}
      />

      {tab === "overview" ? (
        <DeskGrid className="desk-fill gap-[var(--page-gap)]">
          <TopProspectsAtPick
          myPicks={myPicks}
          needPositions={needGroups ? needPositionsFrom(needGroups) : null}
          onSeeAll={() => {
            setTab("prospects");
            onTabChange?.("prospects");
          }}
        />
          {proLock ? (
        <PremiumUpsellCard
          bare
          kicker="Draft"
          leagueName={leagueName}
          upsell={proLock.upsell}
          fallbackTitle="Know where you stand on draft capital"
          fallbackBody="Your draft stance, league-wide pick decision signals, pick values and the best trade partners for your picks are Pro. Go Pro to unlock them."
        />
      ) : null}
          {notReady && !proLock ? (
            <EmptyState
              title={DRAFT_CENTER_NOT_READY_TITLE}
              subtitle={DRAFT_CENTER_NOT_READY_SUBTITLE}
              actionLabel={onRetry ? DRAFT_CENTER_NOT_READY_ACTION : undefined}
              onAction={onRetry}
            />
          ) : null}
          {!proLock && !notReady ? (
      <div className="desk-tall">
      <CompactModule
        id="draft.posture"
        title="Your draft stance"
        persist={false}
        defaultOpen
        tone={posture ? "accent" : "muted"}
        accent={posture ? draftToneColor(posture.tone) : undefined}
        parts={
          posture
            ? [
                { key: "label", text: posture.label, strong: true },
                { key: "firsts", text: `${posture.first_rounders ?? 0} firsts` },
                { key: "picks", text: `${posture.pick_count ?? 0} picks` },
                posture.draft_capital_rank ? { key: "cap", text: `Capital ${formatRank(posture.draft_capital_rank, posture.draft_capital_rank_tied)}` } : null,
              ]
            : [{ key: "none", text: POSTURE_REASON_MESSAGE[postureReason] ?? "Your draft stance isn't available right now.", tone: "muted" }]
        }
      >
        {posture ? (
          <AccentCard accent={draftToneColor(posture.tone)} as="div">
            <div className="flex flex-wrap items-center gap-2">
              <ToneBadge label={posture.label} color={draftToneColor(posture.tone)} wrap />
              <span className="ml-auto flex flex-wrap gap-1.5">
                <ToneBadge label={`${posture.first_rounders ?? 0} firsts`} color="var(--color-accent)" />
                <ToneBadge label={`${posture.pick_count ?? 0} picks`} color="var(--color-information)" />
              </span>
            </div>
            <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
              {posture.note}
            </p>
            <div className="grid grid-cols-1 min-[420px]:grid-cols-[repeat(3,minmax(min-content,1fr))] gap-2">
              <CapitalCell
                insight="draft_capital"
                league={league}
                label="Draft Capital"
                rank={posture.draft_capital_rank}
                tied={posture.draft_capital_rank_tied}
                leagueSize={leagueSize}
                note={posture.draft_capital != null ? `${Math.round(posture.draft_capital)} total capital` : undefined}
                glyph="franchise"
              />
              <CapitalCell
                insight="future_capital"
                league={league}
                label="Future Capital"
                rank={posture.future_draft_capital_rank}
                tied={posture.future_draft_capital_rank_tied}
                leagueSize={leagueSize}
                note={
                  posture.future_draft_capital != null
                    ? `${Math.round(posture.future_draft_capital)} beyond this draft`
                    : undefined
                }
                glyph="bench"
              />
              <MaybeInsight insight="strategy" league={league} spoken={["Strategy", posture.strategy_display]}>
              <div className="glass-surface flex flex-col gap-1 p-3 min-w-0">
                <span className="flex items-center gap-1 text-xs" style={{ color: "var(--color-text-muted)" }}>
                  <span style={{ color: topicVar("draft") }}><SnapshotTileGlyph name="power" /></span>
                  Strategy
                </span>
                <span style={{ font: "var(--type-primary-metric)", color: "var(--color-text-primary)" }}>
                  {posture.strategy_display || "—"}
                </span>
                <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                  {`Roster Power ${formatRank(posture.power_rank, posture.power_rank_tied)} · Franchise ${formatRank(
                    posture.franchise_rank,
                    posture.franchise_rank_tied,
                  )}`}
                </span>
              </div>
              </MaybeInsight>
            </div>
          </AccentCard>
        ) : (
          <EmptyState title={POSTURE_REASON_MESSAGE[postureReason] ?? "Your draft stance isn't available right now."} />
        )}
      </CompactModule>
      </div>
      ) : null}
          {!proLock && !notReady ? (
            <>
              <RookieAdpBoard
                board={data.rookie_adp_board}
                onOpenProspects={() => {
                  setTab("prospects");
                  onTabChange?.("prospects");
                }}
              />
              <DraftCardSection id="decision-signals-heading" title="League Draft Decision Signals" cards={decisionCards} myRosterId={myRosterId} leagueId={leagueId} />
              <DraftCardSection id="partner-discovery-heading" title="Draft Partner Discovery" cards={partnerCards} myRosterId={myRosterId} leagueId={leagueId} />
            </>
          ) : null}
        </DeskGrid>
      ) : null}

      {tab === "prospects" ? <ProspectsTab leagueId={leagueId} lens={lens} /> : null}

      {tab === "picks" ? (
        <div className="desk-prose mx-auto w-full">
        <CompactModule
          id="draft.pick-values"
          title="Pick Values"
          persist={false}
          defaultOpen
          parts={[
            { key: "n", text: `${visiblePicks.length} ${pickScope === "league" ? "league " : ""}pick${visiblePicks.length === 1 ? "" : "s"}`, strong: true },
            visiblePicks[0] ? { key: "first", text: [visiblePicks[0].season, visiblePicks[0].round ? `Rd ${visiblePicks[0].round}` : null].filter(Boolean).join(" ") || "Top pick listed first" } : null,
            { key: "scope", text: pickScope === "mine" ? "Your picks" : "Whole league", tone: "muted" },
          ]}
        >
          {showsScopeToggle(pickReads) ? (
            <PillRow
              options={[
                { label: "My Picks", value: "mine" },
                { label: "League", value: "league" },
              ]}
              active={pickScope}
              onSelect={(value) => setPickScope(value as PickScope)}
            />
          ) : null}
          {pickScope === "mine" && rosterFailed && !myRosterId && !picksFailed ? (
            <RefreshFailedStrip text="Couldn't find your team, so your picks can't be shown." onRetry={onRetryRoster ?? (() => undefined)} testId="picks-roster-failed" />
          ) : visiblePicks.length > 0 ? (
            <PickGroupList
              picks={visiblePicks}
              renderPick={(pick) => {
                const row = draftPickRowProps(pick, false);
                const context = [pickProvenance(pick, { showOwner: pickScope === "league" }), pick.pick_tier, pick.projected_pick_range]
                  .filter(Boolean)
                  .join(" · ");
                return <PickRow {...row} pickNo={undefined} context={context} showDivider />;
              }}
            />
          ) : picks === null && !picksFailed ? (
            <SkeletonList label="your picks" count={3} />
          ) : picksFailed && pickList.length === 0 ? (
            <RefreshFailedStrip text="Couldn't load the pick values." onRetry={onRetryPicks ?? (() => undefined)} testId="picks-load-failed" />
          ) : (
            <EmptyState
              title={
                pickScope === "mine"
                  ? "You don't hold any tracked picks in this league right now."
                  : "No draft pick assets available for this league yet."
              }
            />
          )}
        </CompactModule>
        </div>
      ) : null}

      {tab === "live" && liveDiscovery && leagueId ? <LiveDraftRoom leagueId={leagueId} leagueName={leagueName} discovery={liveDiscovery} lens={lens} /> : null}
      {tab === "live" && !liveDiscovery && liveDiscoveryPending ? <SkeletonList label="the live draft room" count={3} /> : null}

      <ValuesCredit />
    </main>
  );
}

/** One capital metric: rank as the headline, a percentile ring when the league size is known. */
function MaybeInsight({ insight, league, spoken, children }: { insight: InsightKey; league: { id: string; name: string } | null; spoken: ReadonlyArray<string | null | undefined>; children: ReactNode }) {
  if (!league) return <>{children}</>;
  return (
    <InsightLink insight={insight} league={league} spoken={spoken}>
      {children}
    </InsightLink>
  );
}

function CapitalCell({
  insight,
  league,
  label,
  rank,
  tied,
  leagueSize,
  note,
  glyph,
}: {
  insight: InsightKey;
  league: { id: string; name: string } | null;
  label: string;
  rank: number | null;
  tied: boolean;
  leagueSize: number | null;
  note?: string;
  glyph: SnapshotGlyphName;
}) {
  const percentile = leagueSize ? percentileFromRank(rank, leagueSize) : null;
  const percent = percentile === null ? null : Math.round(percentile);
  return (
    <MaybeInsight insight={insight} league={league} spoken={[label, formatRank(rank, tied), note]}>
    <div className="glass-surface flex items-center gap-2 p-3 min-w-0" style={rank === 1 ? { borderColor: "var(--color-accent)" } : undefined}>
      <div className="flex flex-col gap-1 min-w-0 flex-1">
        <span className="flex items-center gap-1 text-xs" style={{ color: "var(--color-text-muted)" }}>
          <span style={{ color: topicVar("draft") }}><SnapshotTileGlyph name={glyph} /></span>
          {label}
        </span>
        <span style={{ font: "var(--type-primary-metric)", color: rank === 1 ? "var(--color-accent)" : "var(--color-text-primary)" }}>
          {formatRank(rank, tied)}
        </span>
        {note ? (
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            {note}
          </span>
        ) : null}
      </div>
      {percent !== null ? (
        <ValueRing
          percent={percent}
          tone={metricToneBand(percent) || "mid"}
          display={`${percent}`}
          ariaLabel={`${label} percentile ${percent}`}
          size="sm"
        />
      ) : null}
    </div>
    </MaybeInsight>
  );
}

/**
 * League Draft Decision Signals / Draft Partner Discovery: an AccentCard per
 * card, railed and badged in the tone's semantic color (same vocabulary as the
 * `.tone-*` CSS classes), with the items as icon rows.
 */
function DraftCardSection({ id, title, cards, myRosterId, leagueId }: { id: string; title: string; cards: DraftCard[]; myRosterId: string; leagueId?: string }) {
  if (cards.length === 0) return null;
  return (
    <CompactModule
      id={`draft.${id}`}
      title={title}
      persist={false}
      parts={[
        { key: "n", text: `${cards.length} signal${cards.length === 1 ? "" : "s"}`, strong: true },
        { key: "labels", text: cards.slice(0, 2).map((card) => card.label).join(", ") },
      ]}
    >
      <div className="flex flex-col gap-3">
        {cards.map((card) => {
          const color = draftToneColor(card.tone);
          return (
            <AccentCard key={card.label} accent={color} as="div">
              <ToneBadge label={card.label} color={color} wrap />
              <p className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
                {card.title}
              </p>
              {(() => {
                // Schema 2 responses carry structured rows; a response from before that
                // (or a cached one) still renders the legacy strings.
                const rows = cardRows(card);
                if (rows) {
                  return (
                    <StructuredRowList
                      ariaLabel={card.label}
                      items={rows}
                      renderRow={(row) => <DraftSignalRowView row={row} leagueId={leagueId} mine={Boolean(myRosterId) && row.team_id === myRosterId} />}
                    />
                  );
                }
                return card.items.length > 0 ? (
                  <div className="flex flex-col gap-2">
                    {card.items.map((item, index) => (
                      <IconRow key={index} icon="arrow" color={color}>
                        {item}
                      </IconRow>
                    ))}
                  </div>
                ) : null;
              })()}
            </AccentCard>
          );
        })}
      </div>
    </CompactModule>
  );
}

const SIGNAL_TONE_COLOR = {
  success: "var(--color-success)",
  warning: "var(--color-warning)",
  accent: "var(--color-accent)",
  neutral: "var(--color-text-secondary)",
} as const;

/**
 * One Draft Center signal row: crest, team, direction chip, rank pills, one
 * short reason. Tapping it opens the full sentence and the numbers behind it.
 */
function DraftSignalRowView({ row, mine, leagueId }: { row: DraftSignalRow; mine: boolean; leagueId?: string }) {
  return (
    <StructuredRow
      // team-tap-exempt: the whole row is one tap target (opens the detail sheet, which holds the team sheet link)
      lead={<TeamAvatar avatarUrl={row.avatar_url} name={row.team_name} size={36} />}
      title={row.team_name}
      chip={{ label: row.strategy_display, color: SIGNAL_TONE_COLOR[strategyTone(row.strategy)] }}
      pills={signalPills(row)}
      reason={row.reason_short}
      highlight={mine}
      spoken={signalSpokenLabel(row)}
      detailTitle={row.team_name}
      detail={
        <>
          <TeamNameLink leagueId={leagueId} rosterId={row.team_id} name={row.team_name} avatarUrl={row.avatar_url} showAvatar avatarSize={28} className="text-sm font-bold" />
          <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
            {row.reason_long}
          </p>
          {row.evidence.length > 0 ? (
            <dl className="flex flex-col" aria-label="Evidence">
              {row.evidence.map((entry) => (
                <div
                  key={entry.key}
                  className="flex items-center justify-between gap-3 py-2"
                  style={{ borderBottom: "var(--border-width-default) solid var(--color-border)" }}
                >
                  <dt className="text-sm" style={{ color: "var(--color-text-muted)" }}>
                    {entry.label}
                  </dt>
                  <dd className="text-sm font-extrabold">{entry.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
        </>
      }
    />
  );
}
