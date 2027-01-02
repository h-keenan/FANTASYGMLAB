"use client";

import { rosterValueRankLabel } from "@/lib/computedSurface";
import { PageTitle } from "@/components/PageTitle";
import { InfoMark } from "@/components/ui/InfoMark";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import {
  api,
  type BriefingItem,
  type PortfolioFailedLeague,
  type PortfolioLeague,
  type PortfolioResponse,
  type PortfolioSavedLeague,
} from "@/lib/api";
import { categoryColorVar, categoryLabel } from "@/lib/portfolioPresentation";
import { BriefingItemPlayers, briefingItemIsSinglePlayer } from "@/components/BriefingItemPlayers";
import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { HeroCard } from "@/components/ui/HeroCard";
import { LeagueCrest } from "@/components/LeagueCrest";
import { PhotoRow } from "@/components/ui/PhotoRow";
import { ListRow, Surface } from "@/components/ui/kit";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Tag } from "@/components/ui/Tag";
import { Icon } from "@/components/ui/Icon";
import { LargeTitle, SectionTitle } from "@/components/ui/TitleKit";
import { continueInStats, LEAGUE_ROW_COPY, leagueRowSub } from "@/lib/leagueRowView";
import { shortPlayerName } from "@/lib/playerNameDisplay";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { PortfolioExposureView } from "@/components/PortfolioExposureView";
import { PortfolioFreeStanding } from "@/components/PortfolioFreeStanding";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { SampleLeagueLink } from "@/components/SampleLeagueBanner";
import { FillBar, formatRank } from "@/components/SnapshotTile";
import { TeamAvatar } from "@/components/TeamAvatar";
import { ToneBadge } from "@/components/ToneBadge";
import { SkeletonBlock } from "@/components/Skeleton";
import { PORTFOLIO_CARD_MIN_HEIGHT, PORTFOLIO_SHELL_SKELETON_COUNT } from "@/lib/portfolioLoader";
import { ArchivedLeaguesSection, LeagueArchiveMenu, type ArchiveResult } from "@/components/LeagueArchive";
import { useUndoableRemoval } from "@/components/ui/UndoToast";
import { ARCHIVE_COPY, restoreWithNotice } from "@/lib/archivedLeagues";
import { importedLeaguesNote, savedLeaguesUnavailable, SAVED_LEAGUES_UNAVAILABLE_COPY } from "@/lib/portfolioUnreadable";
import { ErrorState } from "@/components/ErrorState";
import { clearLastLeague } from "@/lib/lastLeagueHint";
import { resetSavedLeaguesCache } from "@/lib/savedLeaguesShare";

/**
 * Ports modules/portfolio_page.py's render_portfolio_page — the cross-
 * league "Portfolio" view (coridian_-approved: a single surface showing a
 * user's standing/needs/opportunities across ALL their connected leagues at
 * once). Every row's data comes from the exact same GET /v1/portfolio
 * endpoint mobile's PortfolioScreen.tsx already calls, which itself reuses
 * modules.dashboard_engine.build_league_summary (the identical engine the
 * single-league Dashboard uses) — this component adds no new aggregation,
 * ranking, or valuation math of its own.
 *
 * Each league card renders up to PORTFOLIO_MAX_SIGNALS (3) quick-glance
 * signals (`top_items`) — value trending down, an injury, a live news
 * story, actionable waiver info — the same multi-signal expansion PR #1071
 * added to both the Streamlit page and mobile's PortfolioScreen, so all
 * three surfaces agree on what a league's card shows.
 *
 * Unlike every other page ported so far, Portfolio has no `leagueId` in its
 * own route — it spans every saved league at once. "Open Dashboard" on a
 * card is the only place a `leagueId` appears, linking into the already-
 * built Next.js Dashboard page (app/dashboard/[leagueId]).
 */

function recordLabel(league: PortfolioLeague): string {
  if (league.wins == null || league.losses == null) return "";
  const base = `${league.wins}-${league.losses}`;
  return league.ties ? `${base}-${league.ties}` : base;
}

function rankLabel(league: PortfolioLeague): string {
  if (league.power_rank == null) return "";
  return `Roster Power ${formatRank(league.power_rank, league.power_rank_tied)}`;
}

function SignalRow({ item, showDivider }: { item: BriefingItem; showDivider: boolean }) {
  const color = categoryColorVar(item.category);
  const label = categoryLabel(item.category);
  // coridian_, 2026-10-18, screenshot: "not specific just says watch for no
  // reason" — a signal like "Usage down 13% (high confidence)..." read with
  // no subject at all, because this only ever showed reason OR headline,
  // never both. GamePlanCard/WatchListCard show headline (the subject,
  // e.g. "Ashton Jeanty trending down") AND reason (the detail) as two
  // separate lines; this now does the same instead of picking just one.
  const reasonText = item.reason || "";
  const headlineText = item.headline || "";
  const showReason = Boolean(reasonText) && reasonText !== headlineText;
  if (!headlineText && !reasonText) return null;

  const hasPlayerVisual = Boolean(
    (item.presentation?.trade_package &&
      (item.presentation.trade_package.send.length > 0 || item.presentation.trade_package.receive.length > 0)) ||
      (item.route_player_name && item.route_player_id) ||
      (item.mentioned_players && item.mentioned_players.length > 0),
  );
  // Same dedup as modules/daily_gm_briefing_ui.py's _should_show_reason:
  // a Watch item's reason text is often the same pipe-delimited identity
  // dump the chips below now already show — showing both is redundant.
  const showReasonText =
    showReason && !(item.category === "watch" && hasPlayerVisual && (reasonText.includes(" | ") || reasonText.includes(" - ")));

  const badge = <ToneBadge label={label} color={color} />;
  const text = (
    <div className="flex flex-col flex-1 min-w-0">
      {headlineText ? (
        <span className="text-sm font-bold" style={{ color: "var(--color-text-primary)" }}>
          {headlineText}
        </span>
      ) : null}
      {showReasonText ? (
        <span className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
          {reasonText}
        </span>
      ) : null}
    </div>
  );
  // coridian_, 2026-10-18, screenshot: "this portfolio looks terrible, with
  // zero player PFPs. These need to have the compact player cards that we
  // were supposed to make" — every signal here was a pipe-separated text
  // dump of player names with no identity at all. Same BriefingItemPlayers
  // chips Today's Game Plan already uses.
  const players = <BriefingItemPlayers item={item} sourceLabel="Portfolio" />;

  // coridian_, 2026-10-19, screenshot: "the player card location looks
  // really awkward with it being under the related text" — for the common
  // single-player case, the card now sits beside the category pill instead
  // of stacked below the article text. A trade package (2-column send/
  // receive grid) or several mentioned players can't realistically sit
  // beside a small pill without looking cramped, so those keep the
  // original stacked layout.
  if (briefingItemIsSinglePlayer(item)) {
    return (
      <div
        className="flex flex-col gap-1.5 mt-2"
        style={
          showDivider
            ? { paddingTop: "var(--space-sm)", borderTop: "var(--border-width-default) solid var(--color-border)" }
            : undefined
        }
      >
        <div className="flex items-center gap-2">
          {badge}
          {players}
        </div>
        {text}
      </div>
    );
  }

  return (
    <div
      className="flex flex-col gap-1.5 mt-2"
      style={
        showDivider
          ? { paddingTop: "var(--space-sm)", borderTop: "var(--border-width-default) solid var(--color-border)" }
          : undefined
      }
    >
      <div className="flex items-start gap-2">
        {badge}
        {text}
      </div>
      {players}
    </div>
  );
}

/**
 * coridian_, 2026-10-19: a league stuck mid-draft (Sleeper doesn't assign
 * roster players until the whole draft completes — same reason Dashboard's
 * quiet state already explains this via notReadyReasonMessage) landed here
 * with the same scary "Couldn't load" warning styling as a genuine failure
 * (no linked account, league gone, Sleeper down). Split the two: an
 * `empty_roster` league gets a calm, non-warning note that links straight
 * into Live Draft — the feature actually built for "my draft isn't done
 * yet" — instead of a dead-end error asking if it's even your league.
 */
function DraftingLeaguesNote({ leagues }: { leagues: PortfolioFailedLeague[] }) {
  return (
    <Surface padding="none">
      <p className="px-4 pt-3 pb-1 text-sm" style={{ color: "var(--color-text-secondary)" }}>
        {leagues.length === 1 ? "Draft still in progress:" : "Drafts still in progress:"} rosters will show up here
        once each draft finishes.
      </p>
      {leagues.map((league) => (
        <ListRow
          key={league.league_id}
          avatar={<LeagueCrest leagueId={league.league_id} name={league.league_name} size={36} />}
          title={league.league_name}
          subtitle="Watch live draft"
          href={`/draft-center/${encodeURIComponent(league.league_id)}?name=${encodeURIComponent(league.league_name)}&tab=live`}
          ariaLabel={`Watch live draft, ${league.league_name}`}
        />
      ))}
    </Surface>
  );
}

/** ESPN leagues (reason "espn_not_supported", modules/espn_leagues.py) have no
 * Portfolio summary yet. Not a failure, so not in FailedLeaguesNote's
 * "Couldn't load / Not your league? Remove" list. */
function EspnLeaguesNote({ leagues, onArchive }: { leagues: PortfolioFailedLeague[]; onArchive: (leagueId: string, leagueName: string) => Promise<ArchiveResult> }) {
  return (
    <Surface padding="none">
      <p className="px-4 pt-3 pb-1 text-sm" style={{ color: "var(--color-text-secondary)" }}>
        {importedLeaguesNote(leagues.map((league) => league.league_id))}
      </p>
      {leagues.map((league) => (
        // Archive is the same menu a Sleeper league's card has: it only writes the caller's own saved row, whatever the platform.
        <div key={league.league_id} className="flex items-center">
          <div className="min-w-0 flex-1">
            <ListRow
              avatar={<LeagueCrest leagueId={league.league_id} name={league.league_name} size={36} />}
              title={league.league_name}
              subtitle="Open My Team"
              href={`/my-team/${encodeURIComponent(league.league_id)}?name=${encodeURIComponent(league.league_name)}`}
            />
          </div>
          <div className="shrink-0 pr-2">
            <LeagueArchiveMenu leagueId={league.league_id} leagueName={league.league_name} onArchive={(id) => onArchive(id, league.league_name)} />
          </div>
        </div>
      ))}
    </Surface>
  );
}

function FailedLeaguesNote({
  leagues,
  busyLeagueId,
  onRemove,
  onRetry,
}: {
  leagues: PortfolioFailedLeague[];
  busyLeagueId: string | null;
  onRemove: (leagueId: string) => Promise<boolean>;
  onRetry?: (leagueId: string) => void;
}) {
  const plural = leagues.length === 1 ? "league" : "leagues";
  return (
    <div
      className="flex flex-col gap-1.5 px-3 py-2 text-sm"
      style={{ background: "var(--color-warning-soft)", border: "var(--border-width-default) solid var(--color-warning)", borderRadius: "var(--radius-panel)" }}
    >
      <span>{`${leagues.length} ${plural} didn't load. Everything else below is up to date.`}</span>
      {leagues.map((league) => (
        <div key={league.league_id} className="flex items-center justify-between gap-2">
          <span style={{ color: "var(--color-text-secondary)" }}>{league.league_name}</span>
          {onRetry && (league.reason === "unavailable" || league.reason === "timed_out") ? (
            <Button variant="ghost" size="sm" onClick={() => onRetry(league.league_id)}>
              Try again
            </Button>
          ) : null}
          <ConfirmInPlace
            plain
            variant="row"
            mode="sheet"
            keepLabel="Keep it"
            label="Not your league? Remove"
            prompt="Remove this league?"
            confirmLabel="Remove"
            disabled={busyLeagueId === league.league_id}
            errorText="Could not remove it. Try again."
            triggerClassName="text-xs font-bold text-right min-h-[var(--touch-target-min)]"
            triggerStyle={{ color: "var(--color-text-muted)", background: "none", border: 0, minHeight: "var(--touch-target-min)", cursor: "pointer" }}
            onConfirm={() => onRemove(league.league_id)}
          />
        </div>
      ))}
    </div>
  );
}

function ContinueInHero({ league }: { league: PortfolioLeague }) {
  const stats = continueInStats({
    record: recordLabel(league),
    rank: league.power_rank != null ? formatRank(league.power_rank, league.power_rank_tied) : null,
  });
  const topAsset = league.top_asset?.name ? league.top_asset : null;
  return (
    <HeroCard
      kicker={LEAGUE_ROW_COPY.continueIn}
      title={league.league_name}
      leading={<LeagueCrest leagueId={league.league_id} name={league.league_name} size={52} />}
      stats={stats}
      primaryLabel={LEAGUE_ROW_COPY.openLeague}
      primaryHref={`/dashboard/${encodeURIComponent(league.league_id)}?name=${encodeURIComponent(league.league_name)}`}
    >
      {topAsset ? (
        <PhotoRow
          last
          title={shortPlayerName(topAsset.name)}
          sub={leagueRowSub([LEAGUE_ROW_COPY.topAsset, topAsset.position, topAsset.team])}
          photo={{ playerId: topAsset.player_id, name: topAsset.name ?? "", position: topAsset.position, team: topAsset.team, tier: topAsset.tier }}
        />
      ) : null}
    </HeroCard>
  );
}

function PortfolioLeagueCard({ league, signalsPending = false, menu }: { league: PortfolioLeague; signalsPending?: boolean; menu?: ReactNode }) {
  // Same fallback as modules/portfolio_page.py / mobile's PortfolioScreen:
  // `top_items` is the already-ranked/deduped signal list, falling back to
  // a one-item list built from `top_item` for a cached/mocked response from
  // before PR #1071 added the multi-signal list.
  const signals = league.top_items?.length ? league.top_items : league.top_item ? [league.top_item] : [];
  const record = recordLabel(league);
  // Top-3 gets the gold/silver/bronze pill badge below instead of this
  // "Roster Power #N" text — showing both would say the same rank twice
  // (mirrors modules/portfolio_page.py: `rank_text` is only set when there's
  // no `rank_badge`).
  const showRankBadge = league.power_rank != null && league.power_rank <= 3;
  const valueRank = rosterValueRankLabel(league.roster_value_rank, league.roster_value_rank_tied);
  const metadata = [record, showRankBadge ? "" : rankLabel(league)].filter(Boolean).join(" · ");
  const topAsset = league.top_asset?.name ? league.top_asset : null;
  const games = (league.wins ?? 0) + (league.losses ?? 0) + (league.ties ?? 0);
  const winFill = games > 0 ? ((league.wins ?? 0) + (league.ties ?? 0) / 2) / games : null;
  const showHealthFlag = Boolean(league.health_flag) && league.health_flag !== "Stable";
  const dashboardHref = `/dashboard/${encodeURIComponent(league.league_id)}?name=${encodeURIComponent(league.league_name)}`;

  return (
    <article className="portfolio-row-in" data-portfolio-card="" style={{ minHeight: PORTFOLIO_CARD_MIN_HEIGHT }}>
      <Surface padding="none" style={{ minHeight: PORTFOLIO_CARD_MIN_HEIGHT }}>
      <div className="narrow-stack flex items-center">
        <div className="min-w-0 flex-1">
          {/* Same Sleeper CDN avatar the user's own roster has everywhere else. The whole header row opens the
              dashboard; the archive menu is its own 44px control beside it, never inside the row. */}
          {/* team-tap-exempt: the user's own team inside the row that opens its dashboard (no second tap target in a link) */}
          <ListRow
            divider={false}
            avatar={<TeamAvatar avatarUrl={league.team_avatar_url} name={league.team_name} seat={league.roster_id} size={32} />}
            title={`${league.team_name || "Unclaimed team"} in ${league.league_name}`}
            subtitle={metadata || undefined}
            trailing={showRankBadge ? <ToneBadge label={formatRank(league.power_rank, league.power_rank_tied)} color="var(--color-accent)" /> : undefined}
            href={dashboardHref}
            ariaLabel={`Open ${league.league_name} Dashboard`}
          />
        </div>
        <div className="shrink-0 pr-2">{menu}</div>
      </div>
      {valueRank ? (
        <p className="px-4 text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="portfolio-value-rank">
          {valueRank}
        </p>
      ) : null}
      <div className="flex flex-col px-4 pb-3">

      {topAsset ? (
        <div className="mt-2" data-testid="portfolio-top-asset">
          <PhotoRow
            last
            title={shortPlayerName(topAsset.name)}
            sub={leagueRowSub([LEAGUE_ROW_COPY.topAsset, topAsset.position, topAsset.team])}
            photo={{ playerId: topAsset.player_id, name: topAsset.name ?? "", position: topAsset.position, team: topAsset.team, tier: topAsset.tier }}
          />
        </div>
      ) : null}

      {winFill !== null ? (
        <div className="mt-2" data-testid="portfolio-record-bar">
          <FillBar fill={winFill} label={`${league.league_name} win rate`} />
        </div>
      ) : null}

      {showHealthFlag ? (
        <div className="mt-2">
          <Tag label={league.health_flag} tone="caution" />
        </div>
      ) : null}

      {signals.length > 0 ? (
        <div className="flex flex-col">
          {/* coridian_, 2026-10-19 (screenshot): "this is a trade and a
              usage alert and something else, but they're not clearly
              segregated, and so it all looks one interconnected piece of
              information" — Dashboard's own Today's Game Plan already
              separates TOP PRIORITY/WATCH cards with a real divider
              (GamePlanCard/WatchListCard each render as their own bordered
              card); this compact Portfolio list stacked the same signals
              with nothing but a category chip to tell them apart. */}
          {signals.map((item, index) => (
            <SignalRow key={item.recommendation_id || `${item.category}-${index}`} item={item} showDivider={index > 0} />
          ))}
        </div>
      ) : signalsPending ? (
        // Headline-first row: the signals are still being computed server-side.
        <div className="flex flex-col gap-2 mt-3" aria-busy="true" data-portfolio-signals-pending="">
          <span className="sr-only">Loading signals…</span>
          <SkeletonBlock width="85%" height={14} />
          <SkeletonBlock width="65%" height={12} />
        </div>
      ) : (
        <p className="text-sm mt-2" style={{ color: "var(--color-text-muted)" }}>
          Open this league to see your Next Move.
        </p>
      )}

      <ButtonLink href={dashboardHref} variant="ghost" fullWidth className="mt-3">
        Open {league.league_name} Dashboard
      </ButtonLink>
      </div>
      </Surface>
    </article>
  );
}

/**
 * Placeholder for a saved league whose row is still loading (progressive
 * Portfolio — see lib/portfolioProgress.ts). Shaped like
 * PortfolioLeagueCard (avatar + title/metadata, a few signal lines, the
 * Dashboard link) so swapping the real card in doesn't visibly jump the
 * page. Reuses the shared .pqv-skeleton-line shimmer rather than a new
 * loading treatment. The league name is real (it comes from the index), so
 * it's shown instead of a bar.
 */
export function PortfolioLeagueSkeleton({
  league,
  onRetry,
}: {
  league?: PortfolioSavedLeague;
  onRetry?: (leagueId: string) => void;
}) {
  // A league's row can take a long time to build server-side; after a beat,
  // say so and offer a retry instead of an unexplained skeleton.
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!league || !onRetry) return;
    const id = setTimeout(() => setSlow(true), 10_000);
    return () => clearTimeout(id);
  }, [league, onRetry]);
  return (
    <article
      className="glass-surface flex flex-col p-4"
      aria-busy="true"
      data-portfolio-skeleton=""
      style={{ minHeight: PORTFOLIO_CARD_MIN_HEIGHT }}
    >
      <span className="sr-only">Loading {league ? league.league_name : "your leagues"}…</span>
      <div className="flex items-start gap-2" aria-hidden="true">
        <SkeletonBlock width={32} height={32} radius="var(--radius-pill)" />
        <div className="flex flex-col gap-2 min-w-0 flex-1">
          {league ? (
            <h3 style={{ font: "var(--font-card-title)", color: "var(--color-text-muted)" }}>{league.league_name}</h3>
          ) : (
            <SkeletonBlock width="55%" height={18} />
          )}
          <SkeletonBlock width="35%" height={12} />
        </div>
      </div>
      <div className="flex flex-col gap-3 mt-4" aria-hidden="true">
        <SkeletonBlock width="85%" height={14} />
        <SkeletonBlock width="70%" height={12} />
        <SkeletonBlock width="80%" height={14} />
        <SkeletonBlock width="60%" height={12} />
      </div>
      <SkeletonBlock width="45%" height={14} className="mt-4" />
      {slow && league && onRetry ? (
        <p className="text-xs mt-3 flex items-center gap-2" style={{ color: "var(--color-text-muted)" }}>
          Taking longer than usual…
          <button type="button" className="tap-link font-bold" style={{ color: "var(--color-accent)" }} onClick={() => onRetry(league.league_id)}>
            Try again
          </button>
        </p>
      ) : null}
    </article>
  );
}

/** "Connect a league" (tap-depth audit #4): Portfolio is the multi-league
 * landing page and has no header league switcher, so this is the same
 * /connect-league route the switcher's "Connect a league" row uses, as the
 * last row under the league list. Only on the Premium views. A free account
 * sees the upsell card instead, which is already its upgrade path past the
 * one-league cap. */
function AddLeagueRow() {
  return (
    <Surface padding="none">
      <ListRow
        divider={false}
        href="/connect-league"
        title="Connect a league"
        avatar={
          <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center" style={{ width: 36, height: 36, borderRadius: "50%", border: "var(--border-width-default) solid var(--color-border-strong)", color: "var(--color-text-secondary)" }}>
            <Icon name="plus" size="sm" />
          </span>
        }
      />
    </Surface>
  );
}

function PortfolioHeader({ title }: { title: string }) {
  return (
    <header className="flex flex-col gap-1">
      <LargeTitle>{title}</LargeTitle>
    </header>
  );
}

/** Instant page shell: the real header plus skeleton cards of the final card
 * height, painted before the saved-leagues index arrives. */
export function PortfolioShell() {
  return (
    <main className="page-shell page-shell-desk" data-portfolio-shell="">
      <PortfolioHeader title="Your leagues" />
      <div className="desk-grid flex flex-col gap-4">
        {Array.from({ length: PORTFOLIO_SHELL_SKELETON_COUNT }, (_, index) => (
          <PortfolioLeagueSkeleton key={index} />
        ))}
      </div>
    </main>
  );
}

export function PortfolioContent({
  data,
  order,
  pending = [],
  signalsPending = [],
  onRetryLeague,
  onNearEnd,
  windowSize = Number.MAX_SAFE_INTEGER,
  archivedLeagues = [],
  onArchiveChange,
  refreshStrip,
  onRetryIndex,
}: {
  /** Reads the saved-leagues index again (the "could not read your leagues" state's Try again). */
  onRetryIndex?: () => void;
  /** The "could not refresh, Retry" strip (RefreshFailedStrip) shown above data that stayed on screen after a failed refresh. */
  refreshStrip?: React.ReactNode;
  data: PortfolioResponse;
  /** Saved-league order (progressive loading); defaults to data.leagues' own order. */
  order?: string[];
  /** Saved leagues whose row hasn't arrived yet — rendered as skeleton cards in place. */
  pending?: PortfolioSavedLeague[];
  /** Leagues whose card has its headline but not its signals yet. */
  signalsPending?: string[];
  /** Re-queue one league whose row failed to load (inline Retry). */
  onRetryLeague?: (leagueId: string) => void;
  /** The list's end came near the viewport: release more leagues for loading. */
  onNearEnd?: () => void;
  /** How many leagues (in saved order) the loader has released so far. */
  windowSize?: number;
  /** Leagues the account has archived (the index's archived_leagues): the "Archived (N)" section. */
  archivedLeagues?: PortfolioSavedLeague[];
  /** An archive or restore landed. "restored" of a league whose card was never loaded needs the index re-read. */
  onArchiveChange?: (change: { kind: "archived" | "restored"; leagueId: string; needsReload: boolean }) => void;
}) {
  const [removedIds, setRemovedIds] = useState<string[]>([]);
  // Archived in this visit (their cards are still in `data`, so Undo/Restore brings them straight back) and restored
  // ones from the server's archived list (their cards were never loaded, so the page re-reads the index).
  const [archivedNow, setArchivedNow] = useState<PortfolioSavedLeague[]>([]);
  const [restoredIds, setRestoredIds] = useState<string[]>([]);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  // A restore (Undo or the Restore button) that did not work: said in the Archived section, where Restore stays to try again.
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);
  const archivedNowIds = archivedNow.map((league) => league.league_id);
  const archivedList = [
    ...archivedLeagues.filter((league) => !restoredIds.includes(league.league_id) && !archivedNowIds.includes(league.league_id)),
    ...archivedNow,
  ];

  const restoreOne = async (leagueId: string): Promise<boolean> => {
    try {
      const result = await api.restoreSavedLeague(leagueId);
      if (!result.ok) return false;
    } catch {
      return false;
    }
    resetSavedLeaguesCache();
    const wasThisVisit = archivedNowIds.includes(leagueId);
    if (wasThisVisit) setArchivedNow((prev) => prev.filter((league) => league.league_id !== leagueId));
    else setRestoredIds((prev) => [...prev, leagueId]);
    onArchiveChange?.({ kind: "restored", leagueId, needsReload: !wasThisVisit });
    return true;
  };

  const { schedule: showArchivedToast, toast: archivedToast } = useUndoableRemoval<string>({
    message: () => ARCHIVE_COPY.toast,
    // The archive is already saved when the toast appears; Undo restores it.
    commit: () => {},
    restore: (leagueId) => void restoreWithNotice(restoreOne, leagueId, setRestoreNotice),
  });

  const archiveOne = async (leagueId: string, leagueName: string): Promise<ArchiveResult> => {
    try {
      const result = await api.archiveSavedLeague(leagueId);
      if (!result.ok) return { ok: false, message: ARCHIVE_COPY.failed };
    } catch (err) {
      const message = err instanceof Error && /archive not ready/i.test(err.message) ? ARCHIVE_COPY.notReady : ARCHIVE_COPY.failed;
      return { ok: false, message };
    }
    resetSavedLeaguesCache();
    clearLastLeague(leagueId);
    setArchivedNow((prev) => (prev.some((league) => league.league_id === leagueId) ? prev : [...prev, { league_id: leagueId, league_name: leagueName }]));
    setRestoreNotice(null);
    showArchivedToast(leagueId);
    onArchiveChange?.({ kind: "archived", leagueId, needsReload: false });
    return { ok: true };
  };

  const activeCards = data.leagues.filter((league) => !archivedNowIds.includes(league.league_id));
  const pendingCards = pending.filter((league) => !archivedNowIds.includes(league.league_id));
  const handleRestore = async (leagueId: string) => {
    setRestoringId(leagueId);
    try {
      await restoreWithNotice(restoreOne, leagueId, setRestoreNotice);
    } finally {
      setRestoringId(null);
    }
  };
  const [busyLeagueId, setBusyLeagueId] = useState<string | null>(null);
  const [view, setView] = useState<"leagues" | "exposure">("leagues");
  // `/leagues#standing` (the retired /portfolio route's redirect): the section renders after the data lands, so the
  // browser's own hash scroll has nothing to land on yet.
  useEffect(() => {
    if (window.location.hash === "#standing") document.getElementById("standing")?.scrollIntoView({ block: "start" });
  }, []);
  const allFailedLeagues = data.failed_leagues.filter((league) => !removedIds.includes(league.league_id) && !archivedNowIds.includes(league.league_id));
  const draftingLeagues = allFailedLeagues.filter((league) => league.reason === "empty_roster");
  const espnLeagues = allFailedLeagues.filter((league) => league.reason === "espn_not_supported");
  const failedLeagues = allFailedLeagues.filter(
    (league) => league.reason !== "empty_roster" && league.reason !== "espn_not_supported",
  );

  const removeFailedLeague = async (leagueId: string): Promise<boolean> => {
    setBusyLeagueId(leagueId);
    try {
      const result = await api.removeSavedLeague(leagueId);
      if (result.ok) setRemovedIds((prev) => [...prev, leagueId]);
      return Boolean(result.ok);
    } finally {
      setBusyLeagueId(null);
    }
  };

  if (!data.is_premium) {
    return (
      <main className="page-shell page-shell-desk">
        {refreshStrip}
        <PageTitle page="Your leagues" />
        <PortfolioFreeStanding>
          <PremiumUpsellCard
            bare
            kicker="Portfolio"
            upsell={data.upsell}
            fallbackTitle="See every league at a glance"
            fallbackBody="Portfolio is a Pro feature. Free accounts keep one saved league, so there's nothing to aggregate yet. Upgrade to Pro to save every league you're in and see your record, rank, and top need or opportunity across all of them in one place."
          />
        </PortfolioFreeStanding>
      </main>
    );
  }

  // The server could not read the saved leagues (HTTP 200, empty lists): say so, never "No saved leagues yet".
  if (savedLeaguesUnavailable(data)) {
    return (
      <main className="page-shell page-shell-desk">
        {refreshStrip}
        <header className="flex flex-col gap-1">
          <LargeTitle>Your leagues</LargeTitle>
        </header>
        <ErrorState bare message={SAVED_LEAGUES_UNAVAILABLE_COPY.message} onRetry={onRetryIndex} />
      </main>
    );
  }

  if (activeCards.length === 0 && allFailedLeagues.length === 0 && pendingCards.length === 0) {
    return (
      <main className="page-shell page-shell-desk">
        {refreshStrip}
        <header className="flex flex-col gap-1">
          <LargeTitle>Your leagues</LargeTitle>
        </header>
        <EmptyState
          title="No saved leagues yet"
          subtitle="Connect a league to see your standing, record, and top need across every league here."
        >
          <div className="flex flex-col items-start gap-1 mt-2">
            <ButtonLink href="/connect-league" size="sm">
              Connect a league
            </ButtonLink>
            <SampleLeagueLink />
          </div>
        </EmptyState>
        <ArchivedLeaguesSection leagues={archivedList} busyLeagueId={restoringId} onRestore={handleRestore} notice={restoreNotice} />
        {archivedToast}
      </main>
    );
  }

  return (
    <main className="page-shell page-shell-desk">
      {refreshStrip}
      {/* The Leagues / Exposure control leads the page, above the title (Apple pass). */}
      <SegmentedControl
        ariaLabel="League view"
        options={[
          { key: "leagues", label: "Leagues" },
          { key: "exposure", label: "Exposure" },
        ]}
        active={view}
        onChange={setView}
      />

      <PortfolioHeader title="Your leagues" />

      {/* Home (2026-11-16: Home + Portfolio became one): the league list below is both the switcher and your standing
          across every league. The heading is the target of /portfolio's redirect (#standing). */}
      <SectionTitle id="standing" icon="standings" topic="portfolio" style={{ scrollMarginTop: "calc(var(--shell-header-height, 3.5rem) + 0.5rem)" }}>
        Your standing across every league
      </SectionTitle>

      {view === "exposure" ? (
        <PortfolioExposureView lens={data.lens} />
      ) : (
        <>
      {draftingLeagues.length > 0 ? <DraftingLeaguesNote leagues={draftingLeagues} /> : null}

      {espnLeagues.length > 0 ? <EspnLeaguesNote leagues={espnLeagues} onArchive={archiveOne} /> : null}

      {activeCards.length === 0 && pendingCards.length === 0 && failedLeagues.length > 0 ? (
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
          None of your saved leagues could be loaded right now. Try again in a moment.
        </p>
      ) : activeCards.length > 0 || pendingCards.length > 0 ? (
        <div className="desk-grid flex flex-col gap-4">
          {activeCards.length >= 2 ? (
            <div className="desk-span"><ContinueInHero league={firstLoadedLeague(activeCards, order)} /></div>
          ) : activeCards.length + pendingCards.length >= 2 && pendingCards.length > 0 ? (
            // Two or more leagues are on their way: hold the "Continue in" place (its height) so the list does not slide down when the second card lands.
            <div className="desk-span"><SkeletonBlock height={CONTINUE_HERO_HEIGHT} radius="var(--radius-panel)" /></div>
          ) : null}
          <div className="desk-span"><SectionTitle icon="leagues" topic="portfolio">{LEAGUE_ROW_COPY.allLeagues}</SectionTitle></div>
          <div className="desk-span flex items-center">
            <span className="text-xs font-semibold" style={{ color: "var(--color-text-muted)" }}>
              Roster Power
            </span>
            <InfoMark label="Roster Power" glossary={["rosterPower"]} />
          </div>
          {cardSlots(activeCards, pendingCards, order).map((slot, position) => (
            <Fragment key={slot.league.league_id}>
              {/* The first league still waiting on the loader's window: scrolling
                  it near the viewport releases the next few (lib/portfolioLoader). */}
              {onNearEnd && position === windowSize ? <NearEndSentinel key={windowSize} onNearEnd={onNearEnd} /> : null}
              {slot.kind === "league" ? (
                <PortfolioLeagueCard
                  league={slot.league}
                  signalsPending={signalsPending.includes(slot.league.league_id)}
                  menu={
                    <LeagueArchiveMenu
                      leagueId={slot.league.league_id}
                      leagueName={slot.league.league_name}
                      onArchive={(id) => archiveOne(id, slot.league.league_name)}
                    />
                  }
                />
              ) : (
                <PortfolioLeagueSkeleton league={slot.league} onRetry={onRetryLeague} />
              )}
            </Fragment>
          ))}
        </div>
      ) : null}
      {/* A league that could not load is found out last (its own read fails after the others answered), so its note sits under the list: above it, it pushed every card down when it appeared. */}
      {failedLeagues.length > 0 ? (
        <FailedLeaguesNote leagues={failedLeagues} busyLeagueId={busyLeagueId} onRemove={removeFailedLeague} onRetry={onRetryLeague} />
      ) : null}
      <AddLeagueRow />
        </>
      )}
      <ArchivedLeaguesSection leagues={archivedList} busyLeagueId={restoringId} onRestore={handleRestore} notice={restoreNotice} />
      {archivedToast}
    </main>
  );
}

/** Zero-height marker that calls `onNearEnd` once it comes within 600px of the
 * viewport (re-armed by re-keying it each time more leagues are released), so
 * leagues below the fold load as the list is scrolled to them, not before. */
function NearEndSentinel({ onNearEnd }: { onNearEnd: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      onNearEnd();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) onNearEnd();
      },
      { rootMargin: "0px 0px 600px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [onNearEnd]);
  return <div ref={ref} aria-hidden="true" className="desk-span" data-portfolio-sentinel="" style={{ height: 0, marginTop: "-1rem" }} />;
}

/** The "Continue in" hero's height, held while the leagues that decide whether it shows are still loading. */
const CONTINUE_HERO_HEIGHT = 108;

type CardSlot = { kind: "league"; league: PortfolioLeague } | { kind: "pending"; league: PortfolioSavedLeague };

/** Loaded cards and still-loading skeletons, in saved-league order (so a
 * card never jumps position when an earlier league finishes later). */
/** The league the Continue in hero points at: the first loaded league in saved order. */
function firstLoadedLeague(leagues: PortfolioLeague[], order?: string[]): PortfolioLeague {
  const byId = new Map(leagues.map((league) => [league.league_id, league]));
  return (order ?? []).map((id) => byId.get(id)).find(Boolean) ?? leagues[0];
}

function cardSlots(leagues: PortfolioLeague[], pending: PortfolioSavedLeague[], order?: string[]): CardSlot[] {
  if (!order) {
    return [
      ...leagues.map((league): CardSlot => ({ kind: "league", league })),
      ...pending.map((league): CardSlot => ({ kind: "pending", league })),
    ];
  }
  const loaded = new Map(leagues.map((league) => [league.league_id, league]));
  const waiting = new Map(pending.map((league) => [league.league_id, league]));
  const slots: CardSlot[] = [];
  for (const leagueId of order) {
    const league = loaded.get(leagueId);
    if (league) {
      slots.push({ kind: "league", league });
      loaded.delete(leagueId);
      continue;
    }
    const placeholder = waiting.get(leagueId);
    if (placeholder) slots.push({ kind: "pending", league: placeholder });
  }
  // Anything not named in `order` still renders rather than vanishing.
  for (const league of loaded.values()) slots.push({ kind: "league", league });
  return slots;
}
