"use client";

import { rosterValueRankLabel } from "@/lib/computedSurface";
import { PageTitle } from "@/components/PageTitle";
import { InfoMark } from "@/components/ui/InfoMark";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";

import {
  api,
  type PortfolioFailedLeague,
  type PortfolioLeague,
  type PortfolioResponse,
  type PortfolioSavedLeague,
} from "@/lib/api";
import { Button, ButtonLink } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { LeagueCrest } from "@/components/LeagueCrest";
import { ListRow } from "@/components/ui/kit";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Icon } from "@/components/ui/Icon";
import { LargeTitle, SectionTitle } from "@/components/ui/TitleKit";
import { LEAGUE_ROW_COPY } from "@/lib/leagueRowView";
import { shortPlayerName } from "@/lib/playerNameDisplay";
import { ConfirmInPlace } from "@/components/ui/ConfirmInPlace";
import { PortfolioExposureView } from "@/components/PortfolioExposureView";
import { PortfolioFreeStanding } from "@/components/PortfolioFreeStanding";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { SampleLeagueLink } from "@/components/SampleLeagueBanner";
import { formatRank } from "@/components/SnapshotTile";
import { SkeletonBlock } from "@/components/Skeleton";
import { PORTFOLIO_CARD_MIN_HEIGHT, PORTFOLIO_SHELL_SKELETON_COUNT } from "@/lib/portfolioLoader";
import { ArchivedLeaguesSection, LeagueArchiveMenu, type ArchiveResult } from "@/components/LeagueArchive";
import { useUndoableRemoval } from "@/components/ui/UndoToast";
import { ARCHIVE_COPY } from "@/lib/archivedLeagues";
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
  if (league.wins == null && league.losses == null) return "";
  const base = `${league.wins ?? 0}-${league.losses ?? 0}`;
  return league.ties ? `${base}-${league.ties}` : base;
}

function rankLabel(league: PortfolioLeague): string {
  if (league.power_rank == null) return "";
  return `Roster Power ${formatRank(league.power_rank, league.power_rank_tied)}`;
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
    <div className="plain-list">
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
    </div>
  );
}

/** ESPN leagues (reason "espn_not_supported", modules/espn_leagues.py) have no
 * Portfolio summary yet. Not a failure, so not in FailedLeaguesNote's
 * "Couldn't load / Not your league? Remove" list. */
function EspnLeaguesNote({ leagues }: { leagues: PortfolioFailedLeague[] }) {
  return (
    <div className="plain-list">
      <p className="px-4 pt-3 pb-1 text-sm" style={{ color: "var(--color-text-secondary)" }}>
        Portfolio isn&apos;t available for ESPN leagues yet. Open them from My Team instead.
      </p>
      {leagues.map((league) => (
        <ListRow
          key={league.league_id}
          avatar={<LeagueCrest leagueId={league.league_id} name={league.league_name} size={36} />}
          title={league.league_name}
          subtitle="Open My Team"
          href={`/my-team/${encodeURIComponent(league.league_id)}?name=${encodeURIComponent(league.league_name)}`}
        />
      ))}
    </div>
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
      style={{ background: "var(--color-warning-soft)", border: "var(--border-width-default) solid var(--color-warning)" }}
    >
      <span>{`Couldn't load ${leagues.length} ${plural} right now. Everything else below is up to date.`}</span>
      {leagues.map((league) => (
        <div key={league.league_id} className="flex items-center justify-between gap-2">
          <span style={{ color: "var(--color-text-secondary)" }}>{league.league_name}</span>
          {onRetry && league.reason === "unavailable" ? (
            <Button variant="ghost" size="sm" onClick={() => onRetry(league.league_id)}>
              Try again
            </Button>
          ) : null}
          <ConfirmInPlace
            plain
            variant="row"
            mode="ask"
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

/**
 * One league as a plain row in the Home list (Apple dark): the league name, then one line of team, record and ranks, then one
 * useful line (the first signal's headline; else the top asset; else the value rank), a chevron and the archive menu. No card,
 * no photo ring, no unlabelled bar. The other signals and the full standing live on that league's Today and My Team.
 */
function PortfolioLeagueRow({ league, signalsPending = false, menu }: { league: PortfolioLeague; signalsPending?: boolean; menu?: ReactNode }) {
  // `top_items` is the already-ranked/deduped signal list, falling back to a one-item list built from `top_item` for a cached response.
  const signals = league.top_items?.length ? league.top_items : league.top_item ? [league.top_item] : [];
  const valueRank = rosterValueRankLabel(league.roster_value_rank, league.roster_value_rank_tied);
  const health = league.health_flag && league.health_flag !== "Stable" ? league.health_flag : "";
  const line2 = [league.team_name || "Unclaimed team", recordLabel(league), rankLabel(league), valueRank, health].filter(Boolean).join(" \u00B7 ");
  const topAsset = league.top_asset?.name ? league.top_asset : null;
  const lead = signals[0];
  const useful = lead ? lead.headline || lead.reason : topAsset ? `Top asset: ${shortPlayerName(topAsset.name)}${topAsset.position ? `, ${topAsset.position}` : ""}` : "";
  const dashboardHref = `/dashboard/${encodeURIComponent(league.league_id)}?name=${encodeURIComponent(league.league_name)}`;
  return (
    <article className="portfolio-row-in flex items-center" data-portfolio-card="" style={{ minHeight: PORTFOLIO_CARD_MIN_HEIGHT }}>
      <Link href={dashboardHref} aria-label={`Open ${league.league_name} Today`} className="flex min-w-0 flex-1 items-center gap-3 py-3 no-underline" style={{ minHeight: "var(--touch-target-min)", color: "inherit" }}>
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="text-body-lg font-semibold [overflow-wrap:break-word]" data-testid="portfolio-league-name">{league.league_name}</span>
          <span className="text-body-sm [overflow-wrap:break-word]" style={{ color: "var(--color-text-secondary)" }} data-testid="portfolio-value-rank">{line2}</span>
          {useful ? (
            <span className="text-body-sm [overflow-wrap:break-word]" style={{ color: "var(--color-text-primary)" }} data-testid="portfolio-useful-line">{useful}</span>
          ) : signalsPending ? (
            <span className="sr-only" aria-busy="true" data-portfolio-signals-pending="">Loading signals</span>
          ) : null}
        </span>
        <span aria-hidden="true" className="shrink-0" style={{ color: "var(--color-text-muted)" }}><Icon name="chevron-right" size="sm" /></span>
      </Link>
      <div className="shrink-0">{menu}</div>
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
    <article className="flex flex-col gap-2 py-3" aria-busy="true" data-portfolio-skeleton="" style={{ minHeight: PORTFOLIO_CARD_MIN_HEIGHT }}>
      <span className="sr-only">Loading {league ? league.league_name : "your leagues"}…</span>
      <div className="flex min-w-0 flex-col gap-2" aria-hidden="true">
        {league ? <span className="text-body-lg font-semibold" style={{ color: "var(--color-text-muted)" }}>{league.league_name}</span> : <SkeletonBlock width="55%" height={18} />}
        <SkeletonBlock width="70%" height={12} />
      </div>
      {slow && league && onRetry ? (
        <p className="text-xs flex items-center gap-2" style={{ color: "var(--color-text-muted)" }}>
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
    <div className="plain-list">
      <ListRow
        href="/connect-league"
        title="Connect a league"
        avatar={
          <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center" style={{ width: 36, height: 36, borderRadius: "50%", border: "var(--border-width-default) solid var(--color-border-strong)", color: "var(--color-text-secondary)" }}>
            <Icon name="plus" size="sm" />
          </span>
        }
      />
      {/* The account row: one place for plan, notifications and sign-out, so Home does not repeat it as a banner or a second button. */}
      <ListRow divider={false} href="/account" title="Account" subtitle="Plan, notifications and sign out" testId="home-account-row" />
    </div>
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
    <main className="page-shell" data-portfolio-shell="">
      <PortfolioHeader title="Your leagues" />
      <div className="plain-list">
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
}: {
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
    restore: (leagueId) => void restoreOne(leagueId),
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
    showArchivedToast(leagueId);
    onArchiveChange?.({ kind: "archived", leagueId, needsReload: false });
    return { ok: true };
  };

  const activeCards = data.leagues.filter((league) => !archivedNowIds.includes(league.league_id));
  const pendingCards = pending.filter((league) => !archivedNowIds.includes(league.league_id));
  const handleRestore = async (leagueId: string) => {
    setRestoringId(leagueId);
    try {
      await restoreOne(leagueId);
    } finally {
      setRestoringId(null);
    }
  };
  const [busyLeagueId, setBusyLeagueId] = useState<string | null>(null);
  // `/leagues?view=exposure` (the Desk's Exposure row) opens straight on exposure.
  const [view, setView] = useState<"leagues" | "exposure">(() => (typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "exposure" ? "exposure" : "leagues"));
  // `/leagues#standing` (the retired /portfolio route's redirect): the section renders after the data lands, so the
  // browser's own hash scroll has nothing to land on yet.
  useEffect(() => {
    if (window.location.hash === "#standing") document.getElementById("standing")?.scrollIntoView({ block: "start" });
  }, []);
  const allFailedLeagues = data.failed_leagues.filter((league) => !removedIds.includes(league.league_id));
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
      <main className="page-shell">
        <PageTitle page="Your leagues" />
        <div id="standing" style={{ scrollMarginTop: "calc(var(--shell-header-height, 3.5rem) + 0.5rem)" }}>
          <PortfolioFreeStanding />
        </div>
        <PremiumUpsellCard
          bare
          kicker="Portfolio"
          upsell={data.upsell}
          fallbackTitle="See every league at a glance"
          fallbackBody="Portfolio is a Pro feature. Free accounts keep one saved league, so there's nothing to aggregate yet. Upgrade to Pro to save every league you're in and see your record, rank, and top need or opportunity across all of them in one place."
        />
      </main>
    );
  }

  if (activeCards.length === 0 && allFailedLeagues.length === 0 && pendingCards.length === 0) {
    return (
      <main className="page-shell">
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
        <ArchivedLeaguesSection leagues={archivedList} busyLeagueId={restoringId} onRestore={handleRestore} />
        {archivedToast}
      </main>
    );
  }

  return (
    <main className="page-shell">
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
      <span id="standing" aria-hidden="true" style={{ scrollMarginTop: "calc(var(--shell-header-height, 3.5rem) + 0.5rem)" }} />

      {view === "exposure" ? (
        <PortfolioExposureView lens={data.lens} />
      ) : (
        <>
      {draftingLeagues.length > 0 ? <DraftingLeaguesNote leagues={draftingLeagues} /> : null}

      {espnLeagues.length > 0 ? <EspnLeaguesNote leagues={espnLeagues} /> : null}

      {failedLeagues.length > 0 ? (
        <FailedLeaguesNote leagues={failedLeagues} busyLeagueId={busyLeagueId} onRemove={removeFailedLeague} onRetry={onRetryLeague} />
      ) : null}

      {activeCards.length === 0 && pendingCards.length === 0 && failedLeagues.length > 0 ? (
        <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
          None of your saved leagues could be loaded right now. Try again in a moment.
        </p>
      ) : activeCards.length > 0 || pendingCards.length > 0 ? (
        <div className="flex flex-col gap-2">
          <SectionTitle>{LEAGUE_ROW_COPY.allLeagues}</SectionTitle>
          <div className="flex items-center">
            <span className="text-body-sm" style={{ color: "var(--color-text-secondary)" }}>
              Roster Power
            </span>
            <InfoMark label="Roster Power" glossary={["rosterPower"]} />
          </div>
          <div className="plain-list">
          {cardSlots(activeCards, pendingCards, order).map((slot, position) => (
            <Fragment key={slot.league.league_id}>
              {/* The first league still waiting on the loader's window: scrolling
                  it near the viewport releases the next few (lib/portfolioLoader). */}
              {onNearEnd && position === windowSize ? <NearEndSentinel key={windowSize} onNearEnd={onNearEnd} /> : null}
              {slot.kind === "league" ? (
                <PortfolioLeagueRow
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
        </div>
      ) : null}
      <AddLeagueRow />
        </>
      )}
      <ArchivedLeaguesSection leagues={archivedList} busyLeagueId={restoringId} onRestore={handleRestore} />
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
  return <div ref={ref} aria-hidden="true" data-portfolio-sentinel="" style={{ height: 0, marginTop: "-1rem" }} />;
}

type CardSlot = { kind: "league"; league: PortfolioLeague } | { kind: "pending"; league: PortfolioSavedLeague };

/** Loaded cards and still-loading skeletons, in saved-league order (so a
 * card never jumps position when an earlier league finishes later). */
/** The league the Continue in hero points at: the first loaded league in saved order. */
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
