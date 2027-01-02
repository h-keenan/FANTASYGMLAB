"use client";

import { OverlayPortal } from "@/components/ui/OverlayPortal";
import { AdpCredit } from "@/components/AdpInline";
import { ToneBadge } from "@/components/ToneBadge";
import { ExplorerLeagueProvider } from "@/context/ExplorerLeagueContext";
import dynamic from "next/dynamic";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";

import { api, type PlayerAward, type PlayerNewsResponse, type QuickViewResponse, type ScheduleWeek } from "@/lib/api";
import type { PlayerQuickViewIdentity } from "@/context/PlayerQuickViewContext";
import { InfoMark } from "@/components/ui/InfoMark";
import { useExperienceCopy } from "@/context/ExperienceLevelContext";
import { playerQuickViewHelpLines } from "@/lib/beginnerScreenHelp";
import { PlayerQuickTop, type QuickTopNumber } from "@/components/PlayerQuickTop";
import { PlayerQuickDetails, PlayerQuickOverviewHead, PlayerQuickUsageRow } from "@/components/PlayerQuickOverviewHead";
import { PlayerUsageBlock } from "@/components/PlayerUsageBlock";
import { SeasonStatsRows } from "@/components/SeasonStatsRows";
import { HeadlineTiles } from "@/components/StatRows";
import { headlineRows } from "@/lib/statRowsPresentation";
import { nextGameNumber, overviewFacts, projectedNumber, quickAdvice, roleAfterTier, valueLabelWithRank } from "@/lib/playerQuickTop";
import { formatScore } from "@/lib/leagueRankingsPresentation";
import { PlayerValueHistory } from "@/components/PlayerValueHistory";
import { PlayerTrendsPanel } from "@/components/PlayerTrendsPanel";
import { PercentileExplorerSheet } from "@/components/PercentileExplorerSheet";
import { SheetHandle } from "@/components/SheetHandle";
import { orderPlayerSheetTabs, peekSheetHeight, type SheetSnap } from "@/lib/playerAnatomy";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import { explorerStatKey } from "@/lib/percentileExplorer";
import { CHART_HEIGHT } from "@/components/weeklyPointsChartHeight";
import { chromeDock } from "@/lib/sheetTabs";
import { OverlayBack } from "@/components/OverlayBack";
import { useOverlay } from "@/lib/useOverlay";
import { useSheetDragDismiss } from "@/lib/useSheetDragDismiss";
import { LatestNewsSection } from "@/components/PlayerQuickViewNews";
import { DepthChartSection } from "@/components/PlayerDepthInjury";
import { InjuryChip } from "@/components/InjuryChip";
import { InjuryPanel } from "@/components/InjuryPanel";
import { injuryChipView, injuryPanelView } from "@/lib/injuryChip";
import type { DepthChartData, InjuryRecordData } from "@/lib/playerDepthInjury";
import { Tabs } from "@/components/Tabs";
import { ListRow, Surface } from "@/components/ui/kit";
import { PlayerQuickActions, leagueStatusNote, usePlayerLeagueActions } from "@/components/PlayerLeagueActions";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { bioRows, heroRankLine } from "@/lib/playerHeroView";
import { pqvBioForContext, pqvRealWorld } from "@/lib/pqvContext";
import { rowsAsOf, simAsOfSeason } from "@/lib/simAsOf";
import { byePillText, cleanInjuryLabel, playerProfileNewsHref } from "@/lib/playerAvailabilityPresentation";
import { waiverInjuryDisplay } from "@/lib/waiversPresentation";
import {
  SUB_RATING_DISPLAY,
  awardTierTone,
  overallRatingBand,
  ordinal,
  rookieBadge,
  sentenceCase,
  statPercentileBand,
  tierOpportunityMismatchCaption,
  opportunityUsageCaption,
  opportunityLabelTone,
} from "@/lib/playerQuickViewPresentation";
import { ValuesCredit } from "@/components/ValuesCredit";
import { PlayerBadge, PlayerBadges, SymbolKeyTap } from "@/components/ui/PlayerBadge";
import { badgeFromInjury, badgeFromTag } from "@/lib/playerBadges";
import { SkeletonBlock } from "@/components/Skeleton";
import { SheetCloseButton } from "@/components/ui/SheetChrome";

// The radar is the only thing here that needs recharts (~110 KB gzip); this file
// is also imported statically by the full Player Profile page. The placeholder
// is the chart's exact footprint, so the swap does not move anything.
const ModelRadarChart = dynamic(() => import("@/components/ModelRadarChart").then((m) => m.ModelRadarChart), {
  ssr: false,
  loading: () => <div style={{ width: "100%", maxWidth: "16rem", height: 220, margin: "0 auto" }} aria-hidden="true" />,
});

/**
 * Player Quick View (Revision 22) — the web port of app.py's Player Quick
 * View pop-up (modules/player_quick_view.py), opened by
 * usePlayerQuickView().openPlayer(identity) from any player identity row.
 *
 * Deliberately a condensed MODAL, not mobile's full-screen PlayerDetail
 * push: coridian_ asked for "the popups like pqv", and app.py's own PQV is
 * itself a dialog (DECISION_SURFACE_DIALOG_CSS) with a separate, bigger
 * "Open Profile" destination for the full dossier. This modal stays scoped
 * to what a *quick* look needs: identity, value/rank, health/usage signals,
 * season stats with position percentiles, the Model sub-rating chips +
 * Decision Fit sentence, verified awards, and bio — not career
 * season-by-season history or the schedule tab mobile's deeper screen also
 * carries. The "Open Full Profile" link in this modal's actions row (below)
 * is the real full-profile destination (players/[leagueId]/[playerId],
 * PlayerProfileContent.tsx) — mobile's PlayerDetailScreen.tsx's Stats/
 * Trends/Schedule/Career/Model tabs, ported (coridian_, 2026-10-19: "the
 * pqv on the app has tabs that the site doesnt. Thats a consistency
 * error" — see docs/roadmap.md's "PQV parity gap" entry).
 *
 * Identity (name/team/position/photo) is NOT part of GET .../quick-view's
 * response (that endpoint is league-independent and assumes the caller
 * already has it — see lib/api.ts's QuickViewResponse docstring), so it
 * comes from the `identity` prop a caller's existing row data already
 * carries. The portrait is a real PlayerAvatar (Sleeper's headshot CDN,
 * tier-colored ring) — coridian_, 2026-10-16: "still need player pfp in
 * pqv" — falling back to a blank ringed circle for a player with no photo
 * on file, same as every other avatar in the app.
 */
/** The Fantasy Sim's own tab contents inside the Player Quick View (see `simSections`). */
export interface SimPqvSections {
  overview: ReactNode;
  /** A real NFL league: no market value exists, so the page draws no FantasyCalc credit. */
  noMarket?: boolean;
  /** The ring's letter grade (a ring, like the player score ring). Present in the sim: the numeric Player score ring, Value tile and overall / position ranks never show there. */
  heroGrade?: ReactNode;
  /** The one advice sentence under the numbers (the Sim builds it from its own answer); null or absent = no sentence. */
  advice?: string | null;
  /** The action row's buttons in place of the main action, Compare and "..." (the Sim: Add to trade, Put on the block). */
  actions?: ReactNode;
  outlook?: ReactNode;
  scouting?: ReactNode;
  history?: ReactNode;
  /** The sim's own depth order at his position (undefined = still loading, null = not on a chart), drawn by the shared DepthChartSection. */
  depthChart?: DepthChartData | null;
  /** The numbers shown in place of Value, next game and Projected (the sim: this week, rest of season, ADP; the sim never shows the model's value). */
  heroTiles?: { label: string; value: string; note: string; caption?: string }[];
  /** Real-NFL record cut to the as-of season (career + game log), shown first in the Stats tab. */
  stats?: ReactNode;
  /** A Profile tab of the world's own (college prospect: recruiting, hometown). */
  profile?: ReactNode;
  /** College prospect header: the "Class of 2027 · 6'4" · 215 lb" line that replaces "Age N", and the school logo. */
  headerMeta?: { line: string; logo?: string | null };
}

/**
 * A header tag as a badge glyph. The owner "Your team" is the exception: it would draw the lone "★" glyph on a row of its own
 * (UI audit B10), so it reads as the labelled "Owner  <team>" cue, the same for you and for an AI team.
 */
function headerBadge(tag: { key?: string; label?: string }) {
  const badge = badgeFromTag(tag);
  return tag.key === "owner" && badge?.kind === "yours" ? null : badge;
}

const TAG_TONE_COLOR = {
  success: "var(--color-success)",
  accent: "var(--color-accent)",
  warning: "var(--color-warning)",
  danger: "var(--color-danger)",
  muted: "var(--color-text-secondary)",
} as const;

export function PlayerQuickView({
  identity,
  onClose,
  simOverlay,
  asOfSeason,
  simSections,
  customSections,
  remote: remoteProp = true,
}: {
  identity: PlayerQuickViewIdentity;
  onClose: () => void;
  /**
   * Fantasy Sim: game-specific sections (this sim's projection band, status,
   * week-by-week outlook, results, owner, actions) rendered right under the
   * hero, so the game's player detail is this same Quick View. Omit everywhere else.
   */
  simOverlay?: ReactNode;
  /**
   * Fantasy Sim only: the last fully finished real season at the sim's start (see lib/simAsOf.ts). Real season stats and
   * awards are cut to it; the in-progress real season, current usage / trend charts and value history never show.
   */
  asOfSeason?: number;
  /**
   * Fantasy Sim, split by tab (preferred over `simOverlay`): the game's own Overview, Outlook (week-by-week), Scouting
   * (generated rookies) and History (draft slot, moves, seasons). Present = this is the sim's world, not the real one.
   */
  simSections?: SimPqvSections;
  /**
   * A player who is not an NFL player (a college prospect): the same shell, but every tab is the caller's own and nothing
   * real-NFL (news, injuries, depth chart, bye, value) shows. Same slots as `simSections`; use with `remote={false}`.
   */
  customSections?: SimPqvSections;
  /** false for a synthetic sim player with no real data behind the id: same layout, no remote fetches. */
  remote?: boolean;
}) {
  // Fantasy Sim (coridian_, 2026-11-13: "inside of Fantasy Sim there should not be real news in there whatsoever"): the sim
  // overlay marks this as the game's own world. Real news, real injury / availability notes, the real depth-chart note and
  // the real bye never show here; the sim's own status, news and outlook (simOverlay) are the only source.
  const sim: SimPqvSections | null = simSections ?? customSections ?? (simOverlay != null ? { overview: simOverlay } : null);
  const isSim = sim != null;
  // The sim's own ids (generated rookies, DEF-<TEAM>, fixtures) are not Sleeper ids: they never hit the real endpoints.
  const remote = remoteProp && (!isSim || /^\d+$/.test(identity.player_id));
  const realWorld = pqvRealWorld(isSim);
  const pathname = usePathname();
  // Who holds the player and the trade / Watchlist actions: one owner, drawn as pills under the header, the footer and the extras.
  const leagueActions = usePlayerLeagueActions({
    leagueId: identity.leagueId ?? "",
    leagueName: identity.leagueName || "",
    playerId: identity.player_id,
    sourceSurface: "player_quick_view",
    hideAddToTrade: (pathname ?? "").startsWith("/trade-analyzer"),
    enabled: Boolean(identity.leagueId),
  });
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  // The close X floats over the top of the scroll area; the tab strip sits below it in the scroll flow.
  useLayoutEffect(() => {
    const scroll = scrollRef.current;
    const close = closeButtonRef.current;
    if (!scroll || !close) return;
    const measure = () => scroll.style.setProperty("--tabs-dock", `${chromeDock(close.getBoundingClientRect().bottom, scroll.getBoundingClientRect().top)}px`);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(measure);
    ro.observe(scroll);
    return () => ro.disconnect();
  });
  // Peek sheet (coridian_ pick 1b): opens half height with the header and pills, drag the handle up for full.
  const [snap, setSnap] = useState<SheetSnap>("peek");
  const [detail, setDetail] = useState<QuickViewResponse | null>(null);
  const [awards, setAwards] = useState<PlayerAward[]>([]);
  const [loading, setLoading] = useState(remote);
  // News loads lazily and independently: it never gates the sheet. null =
  // not loaded (or failed -> section renders nothing).
  const [weeks, setWeeks] = useState<ScheduleWeek[] | null>(null);
  // false until the schedule answered or failed: the next game and Projected numbers hold their place until then.
  const [scheduleDone, setScheduleDone] = useState(false);
  // The league the pop-up was opened from: points per game follow that league's scoring. Never for a game inside the Sim.
  const leagueIdForStats = isSim ? null : (identity.leagueId ?? null);
  const [news, setNews] = useState<PlayerNewsResponse | null>(null);
  const [newsLoading, setNewsLoading] = useState(remote && realWorld.fetchNews);
  // Depth chart and injury history load lazily and independently too. undefined = loading, null = failed/none.
  const [depthChart, setDepthChart] = useState<DepthChartData | null | undefined>(remote && realWorld.fetchDepthChart ? undefined : null);
  const [injuryOpen, setInjuryOpen] = useState(false);
  const helpCopy = useExperienceCopy();
  const [injuryRecord, setInjuryRecord] = useState<InjuryRecordData | null | undefined>(remote && realWorld.fetchInjuryHistory ? undefined : null);
  // Peek height from the content: compact header + pill row + one content line (--pqv-peek-h; CSS keeps 65dvh as the fallback).
  // Measured with the header in its compact state only (never mid-transition), re-measured when the content above the pills resizes.
  useLayoutEffect(() => {
    const modal = dialogRef.current;
    const scroll = scrollRef.current;
    if (!modal || !scroll || snap !== "peek") return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const measure = () => {
      if (!window.matchMedia?.("(max-width: 480px)")?.matches) { modal.style.removeProperty("--pqv-peek-h"); return; }
      const strip = scroll.querySelector<HTMLElement>(".tabs-strip");
      if (!strip || scroll.scrollTop > 0) return;
      const bottomInset = parseFloat(getComputedStyle(modal).paddingBottom) || 0;
      const anchorBottom = strip.getBoundingClientRect().bottom - modal.getBoundingClientRect().top;
      // The layout viewport minus a REAL keyboard (--kb-inset is 0 unless a field is focused): never the raw visualViewport height, which iOS can leave stale-small and made the peek open tiny.
      const viewportH = window.innerHeight - (parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--kb-inset")) || 0);
      modal.style.setProperty("--pqv-peek-h", `${peekSheetHeight({ anchorBottom, viewportH, bottomInset })}px`);
    };
    const later = (ms: number) => { if (timer) clearTimeout(timer); timer = setTimeout(measure, ms); };
    measure();
    later(300); // after the expand -> peek header transition settles
    if (typeof ResizeObserver === "undefined") return () => { if (timer) clearTimeout(timer); };
    const ro = new ResizeObserver(() => later(300));
    scroll.querySelectorAll(".pqv-hero-shell, .tabs-strip").forEach((el) => ro.observe(el));
    const onResize = () => later(100);
    window.addEventListener("resize", onResize);
    return () => { ro.disconnect(); window.removeEventListener("resize", onResize); if (timer) clearTimeout(timer); };
  }, [snap, loading, detail]);

  // Swipe-down-to-dismiss on touch devices: the shared sheet gesture (see
  // lib/useSheetDragDismiss.ts). Only closes when the body is scrolled to
  // its top, so scrolling back up inside a long PQV never closes it.
  const { sheetRef, sheetStyle, backdropStyle } = useSheetDragDismiss({ onDismiss: onClose });
  // One pop-up at a time (lib/overlayStack.ts): opened from another pop-up this replaces it on screen and gets "‹ Back".
  const overlay = useOverlay({ title: identity.name || "Player", onClose });
  const [loadError, setLoadError] = useState(false);
  // Retry after a failed detail read: bumping it runs the fetch again (the sheet would otherwise have to be closed and reopened).
  const [detailAttempt, setDetailAttempt] = useState(0);

  // Fetch detail/awards for this player. The provider mounts one
  // PlayerQuickView per player_id (key={identity.player_id} — see
  // PlayerQuickViewContext.tsx), so a new player is always a fresh mount
  // with fresh initial state rather than a reset done imperatively here.
  // Both calls are independent (one 404-shaped reason never blocks the
  // other). Weekly stats (coridian_, 2026-10-17: "the PQV is missing info
  // like the week by week points") is fetched separately via .catch
  // rather than inside the same Promise.all — a missing/failed weekly-stats
  // fetch must never block the identity/value/model data the rest of this
  // modal actually needs, same reasoning as awards. Reuses the exact same
  // GET .../weekly-stats endpoint + WeeklyPointsPanel component Player
  // Compare's dual chart already does, not a new fetch/chart.
  useEffect(() => {
    if (!remote) return;
    let cancelled = false;

    // Awards are a best-effort extra: a failed / slow awards request is an empty strip, never the sheet's error state.
    api
      .getPlayerAwards(identity.player_id)
      .then((awardsResponse) => {
        if (!cancelled) setAwards(awardsResponse.ok ? awardsResponse.awards : []);
      })
      .catch(() => {});
    api
      .getPlayerQuickView(identity.player_id, leagueIdForStats)
      .then((quickView) => {
        if (cancelled) return;
        setDetail(quickView);
      })
      .catch(() => {
        if (cancelled) return;
        setLoadError(true);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [identity.player_id, leagueIdForStats, remote, detailAttempt]);

  // The next game tile. Best effort: without it the tile falls back to the bye week, or is simply not there.
  useEffect(() => {
    if (!remote || isSim) return;
    let cancelled = false;
    api
      .getPlayerSchedule(identity.player_id, leagueIdForStats)
      .then((schedule) => {
        if (!cancelled) setWeeks(schedule.weeks);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setScheduleDone(true);
      });
    return () => {
      cancelled = true;
    };
  }, [identity.player_id, leagueIdForStats, remote, isSim]);

  useEffect(() => {
    if (!remote || !realWorld.fetchNews) return;
    let cancelled = false;
    api
      .getPlayerNews(identity.player_id, 3, { groupDuplicates: true })
      .then((result) => {
        if (!cancelled && result.ok) setNews(result);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setNewsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [identity.player_id, remote, realWorld.fetchNews]);

  useEffect(() => {
    if (!remote || !realWorld.fetchDepthChart) return;
    let cancelled = false;
    api
      .getPlayerDepthChart(identity.player_id)
      .then((result) => { if (!cancelled) setDepthChart(result.ok ? result : null); })
      .catch(() => { if (!cancelled) setDepthChart(null); });
    return () => { cancelled = true; };
  }, [identity.player_id, remote, realWorld.fetchDepthChart]);

  useEffect(() => {
    if (!remote || !realWorld.fetchInjuryHistory) return;
    let cancelled = false;
    api
      .getPlayerInjuryHistory(identity.player_id)
      .then((result) => { if (!cancelled) setInjuryRecord(result.ok ? result : null); })
      .catch(() => { if (!cancelled) setInjuryRecord(null); });
    return () => { cancelled = true; };
  }, [identity.player_id, remote, realWorld.fetchInjuryHistory]);

  // Focus moves into the dialog whenever it becomes the visible pop-up (first open, or returning from one opened on top).
  // Page scroll lock, history and layering belong to the overlay runtime, not to this shell.
  const visible = !overlay.hidden;
  useEffect(() => {
    if (visible) closeButtonRef.current?.focus({ preventScroll: true });
  }, [visible]);

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (event.key === "Escape") {
      event.stopPropagation();
      overlay.back();
      return;
    }
    if (event.key !== "Tab") return;
    const container = dialogRef.current;
    if (!container) return;
    const focusable = container.querySelectorAll<HTMLElement>(
      'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
    );
    if (focusable.length === 0) return;
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }

  // Fantasy Sim "as-of" cut: only seasons up to the sim's start; nothing current (usage trend / profile, value history).
  const asOf = isSim ? (asOfSeason ?? simAsOfSeason(null)) : null;
  const stats = detail?.stats ? (asOf != null ? { ...detail.stats, seasons: rowsAsOf(detail.stats.seasons, asOf) } : detail.stats) : null;
  const bio = detail?.bio ?? null;
  const model = detail?.model ? (asOf != null ? { ...detail.model, usage_trend: null, usage_profile: null } : detail.model) : null;
  const shownAwards = asOf != null ? rowsAsOf(awards, asOf) : awards;
  const resolved = detail?.identity ?? null;
  // The server's availability block (directory status) wins; the row's raw
  // status only drives the chip until it arrives, with a clean label.
  const availability = realWorld.showAvailability ? (resolved?.availability ?? null) : null;
  const injuryLabel = cleanInjuryLabel(identity.injury_status);
  const injury = {
    label: availability ? null : injuryLabel,
    tone: waiverInjuryDisplay(identity.injury_status).tone,
  };
  // ONE injury chip beside the name (red / yellow) that opens ONE panel (replaces the availability block and the Injury history card).
  const chip = injuryChipView({
    status: availability?.status ?? identity.injury_status,
    bodyPart: availability?.body_part ?? injuryRecord?.current?.body_part,
    expectedReturn: injuryRecord?.ok ? injuryRecord.current_season_snapshots?.expected_return : null,
  });
  const injuryPanelId = "pqv-injury-panel";
  const injuryPanel =
    chip && !isSim && remote
      ? injuryPanelView({
          chip,
          bodyPart: availability?.body_part,
          report: availability?.report,
          record: injuryRecord,
          news: news?.injury_item ?? null,
        })
      : null;
  // Fantasy Sim: no numeric rating of any kind (the grade tile replaces the ring); the real world's score, value and ranks never show.
  const overallRating = isSim ? null : (identity.overall_rating ?? stats?.overall_rating ?? resolved?.overall_rating ?? null);
  const name = identity.name || resolved?.name || `Player ${identity.player_id}`;
  // What a remote tab shows instead of its content while the detail loads or when it failed (null = show the content).
  const bodyGate: ReactNode | null = loading ? (
    <PqvBodySkeleton />
  ) : !remote || (loadError && isSim) ? null : loadError ? ( // a sim player's own tabs stand alone: the real record is a bonus there
    <RefreshFailedStrip
      testId="pqv-detail-failed"
      text="This player's detail didn't load."
      onRetry={() => {
        setLoadError(false);
        setLoading(true);
        setDetailAttempt((n) => n + 1);
      }}
    />
  ) : null;

  // The next game moved to the top (the numbers row), so the Overview's headline tiles no longer repeat it.
  const headline = headlineRows(stats ?? null, model?.usage_profile, detail?.league_ppg);

  // ---- The top: the three numbers, the one sentence, the action row (design A) ----
  const score = isSim ? null : (identity.score ?? resolved?.value_score ?? null);
  const valueWord = identity.value_label ?? "Value";
  const byeWeek = realWorld.showBye ? (resolved?.bye_week ?? null) : null;
  const spokenNumber = (label: string, value: string, sub: string | null) => `${label}: ${value === "—" ? "none yet" : value}${sub ? `, ${sub}` : ""}`;
  let numbers: QuickTopNumber[];
  if (sim?.heroTiles && sim.heroTiles.length > 0) {
    numbers = sim.heroTiles.map((t) => ({ key: t.label, testId: "pqv-sim-tile", value: t.value, label: t.caption ?? t.label, stack: t.caption != null, spoken: spokenNumber(t.label, t.value, t.note || null) }));
  } else {
    const next = nextGameNumber(weeks, byeWeek);
    const projected = projectedNumber(weeks);
    const valueText = score != null ? formatScore(score) : "—";
    numbers = [
      {
        key: "value",
        value: valueText,
        label: valueLabelWithRank(valueWord, isSim ? null : identity.overall_rank),
        spoken: score != null ? `${valueWord} ${valueText}` : "Value, none yet",
        why:
          score != null
            ? { metric: identity.value_label ? "trade_value" : "value", chart: asOf != null ? null : <PlayerValueHistory playerId={identity.player_id} bare />, testId: "pqv-value-why" }
            : loading
              ? undefined
              : {
                  metric: identity.value_label ? "trade_value" : "value",
                  title: "Why there is no value",
                  extra: [identity.value_note ?? resolved?.value_note ?? "No market value yet", "A player gets a value once the market prices him. Until then the tile stays empty rather than showing a made-up number."],
                  testId: "pqv-value-empty",
                },
      },
      { key: "next", value: next.value, label: next.sub ?? next.label, spoken: spokenNumber(next.label, next.value, next.sub) },
      { key: "projected", value: projected.value, label: projected.label, spoken: spokenNumber(projected.label, projected.value, null) },
    ];
  }
  const numbersLoading = !isSim && remote && (loading || !scheduleDone);
  const advice = quickAdvice(sim ? sim.advice : model?.decision_fit_narrative);
  // Overview's quiet line: tier, role, owner, other tags, rookie, bye, where he sits in the league, his ranks. The rest is under Profile.
  const rookie = rookieBadge(bio);
  const rankLine = isSim ? "" : heroRankLine({ position: identity.position || resolved?.position, overallRank: identity.overall_rank, positionRank: identity.position_rank });
  const leagueNote = leagueStatusNote(leagueActions);
  const shownAge = identity.age ?? resolved?.age ?? null;
  const byeText = byeWeek != null ? byePillText(byeWeek, resolved?.on_bye_this_week ?? false, availability?.unavailable ?? false) : null;
  const tierText = identity.tier ? `${sentenceCase(identity.tier)} tier` : null;
  const overview = overviewFacts([
    resolved?.on_bye_this_week ? byeText : null, // a bye this week comes first; any other bye waits its turn
    tierText,
    roleAfterTier(identity.tier, identity.opportunity_label),
    ...(identity.tags ?? []).map((tag) => (tag.key === "owner" && !/^your\b/i.test(tag.label) ? `On ${tag.label}` : tag.label)),
    rookie ? rookie.label : null,
    byeText,
    leagueNote,
    rankLine,
  ]);
  // Under Profile: the facts that have no badge of their own (the injury chip takes the age's place beside the team, so the age is here).
  const details = overviewFacts([tierText, chip && shownAge != null ? `Age ${shownAge}` : null, byeText, leagueNote, rankLine], Infinity);
  const hasDetails = details.length > 0 || Boolean(identity.opportunity_label || identity.tags?.length || rookie || (injury.label && !chip));
  const overviewNotes = [
    ...(tierOpportunityMismatchCaption(identity.tier, identity.opportunity_label) ? [tierOpportunityMismatchCaption(identity.tier, identity.opportunity_label)!] : []),
    ...(opportunityUsageCaption(identity.opportunity_label, model?.usage_trend ?? null) ? [opportunityUsageCaption(identity.opportunity_label, model?.usage_trend ?? null)!] : []),
    ...(realWorld.showDepthChartNote && model?.depth_chart_note ? [model.depth_chart_note] : []),
    // The numbers row shows a figure and a caption only; a sim or prospect tile's extra line (range, market pick, class year) reads here.
    ...(sim?.heroTiles ?? []).filter((t) => t.note).map((t) => `${t.label}: ${t.note}`),
  ];
  const signalChips = (
    <>
      {identity.opportunity_label ? <ToneBadge label={identity.opportunity_label} color={TAG_TONE_COLOR[opportunityLabelTone(identity.opportunity_label)]} size="xs" testId="pqv-opportunity-chip" /> : null}
      {identity.tags?.length ? (
        <>
          <PlayerBadges badges={identity.tags.map((tag) => headerBadge(tag))} max={6} showDetail testId="pqv-badges" />
          {identity.tags.filter((tag) => !headerBadge(tag)).map((tag) =>
            tag.key === "owner" ? (
              // The owning fantasy team: a small "Owner" cue ahead of the (unaltered) team name so it never reads as a stray tag.
              <span key={tag.key} className="pqv-owner-tag" role="group" aria-label={`Owner: ${tag.label}`} data-testid="pqv-owner-tag">
                <span className="pqv-owner-label" aria-hidden="true">Owner</span>
                <ToneBadge label={tag.label} color={TAG_TONE_COLOR[tag.tone]} size="xs" truncate testId="pqv-tag" />
              </span>
            ) : (
              <ToneBadge key={tag.key} label={tag.label} color={TAG_TONE_COLOR[tag.tone]} size="xs" truncate testId="pqv-tag" />
            ),
          )}
        </>
      ) : injury.label && !chip ? (
        badgeFromInjury(injury.label) ? (
          <PlayerBadges badges={[{ kind: badgeFromInjury(injury.label)!, detail: injury.label }]} showDetail testId="pqv-badges" />
        ) : (
          <span className={`pqv-chip pqv-chip--${injury.tone}`}>Health: {injury.label}</span>
        )
      ) : null}
      {rookie ? (
        <span data-testid="pqv-rookie-badge" title={rookie.detail ?? undefined}>
          <PlayerBadge kind="rookie" detail={rookie.detail} />
        </span>
      ) : null}
      {byeWeek != null && realWorld.showBye && resolved?.on_bye_this_week && !(availability?.unavailable ?? false) ? (
        <SymbolKeyTap id="bye" label="On bye">
          <ToneBadge label="On bye this week" color="var(--color-text-muted)" />
        </SymbolKeyTap>
      ) : null}
    </>
  );
  // Sim: its own buttons (Add to trade, Put on the block). Desk: the main action, Compare and the "..." menu.
  const actionsRow = sim ? (
    sim.actions ? <div className="pp-action-row pqv-action-row" data-testid="pqv-actions">{sim.actions}</div> : null
  ) : identity.leagueId ? (
    <PlayerQuickActions
      m={leagueActions}
      compareHref={`/player-compare/${encodeURIComponent(identity.leagueId)}?a=${encodeURIComponent(identity.player_id)}&name=${encodeURIComponent(identity.leagueName || "")}`}
      fullHref={`/players/${encodeURIComponent(identity.leagueId)}/${encodeURIComponent(identity.player_id)}?name=${encodeURIComponent(identity.leagueName || "")}`}
    />
  ) : null;

  return (
    <OverlayPortal>
      <div
        className="pqv-backdrop"
        style={backdropStyle}
        hidden={overlay.hidden}
        onMouseDown={(event) => {
          if (event.target === event.currentTarget) overlay.closeAll();
        }}
      >
        <div
          ref={(node) => {
            dialogRef.current = node;
            sheetRef.current = node;
          }}
          className="pqv-modal"
          data-snap={snap}
          role="dialog"
          aria-modal="true"
          aria-labelledby="pqv-name"
          onKeyDown={handleKeyDown}
          style={sheetStyle}
        >
          {/* coridian_, 2026-10-18: "Also need that moving background behind
              the pqv" — same field/sweep texture as the GM orb sheet,
              contained to this modal rather than the viewport-fixed global
              layer (which sits behind this modal's own opaque background). */}
          <div className="pqv-field" aria-hidden="true" />
          <div className="pqv-sweep" aria-hidden="true" />
          <SheetHandle snap={snap} onSnap={setSnap} />
          <OverlayBack overlay={overlay} />
          <SheetCloseButton ref={closeButtonRef} label="Close player details" onClose={overlay.closeAll} />

          <div className="pqv-scroll" ref={scrollRef}>

          <PlayerQuickTop
            playerId={identity.player_id}
            avatarId={remote ? identity.player_id : null}
            name={name}
            nameId="pqv-name"
            contextLabel={identity.sourceLabel}
            position={identity.position || resolved?.position}
            team={identity.team || resolved?.team}
            ageText={sim?.headerMeta?.line ?? String(identity.age ?? resolved?.age ?? (loading ? "—" : "N/A"))}
            tier={identity.tier}
            loadingIdentity={loading}
            teamLogo={sim?.headerMeta?.logo ?? null}
            nameAccessory={chip ? <InjuryChip compact chip={chip} expanded={injuryOpen} onToggle={injuryPanel ? () => setInjuryOpen((open) => !open) : undefined} controlsId={injuryPanelId} /> : null}
            belowIdentity={injuryPanel ? <InjuryPanel view={injuryPanel} open={injuryOpen} id={injuryPanelId} /> : null}
            ring={isSim ? (sim?.heroGrade ?? null) : undefined}
            overallRating={overallRating}
            ovrChart={model && !isSim ? <SubRatingRow model={model} bare /> : null}
            numbers={numbers}
            numbersLoading={numbersLoading}
            advice={advice}
            adviceLoading={loading && !isSim}
          >
            {actionsRow}
          </PlayerQuickTop>

          <ExplorerLeagueProvider leagueId={identity.leagueId}>
            <Tabs
              id="pqv"
              // Not pinned: a pinned strip over the glass sheet clipped the rows scrolling under it and, with its
              // tallest-tab minimum, left empty space under short tabs (coridian_ 2026-11-16, "tabs clip" / "wasted space").
              sticky={false}
              ariaLabel="Player sections"
              tabs={orderPlayerSheetTabs([
                {
                  key: "overview",
                  label: "Overview",
                  render: () => (
                    <>
                      <PlayerQuickOverviewHead facts={overview} notes={overviewNotes} />
                      {sim?.overview ?? null}
                      {isSim && realWorld.showDepthChart && sim?.depthChart !== undefined ? <DepthChartSection chart={sim.depthChart} idPrefix="simpqv" /> : null}
                      <div className="pqv-body">
                        {bodyGate ?? (
                          <>
                            {isSim ? null : <PlayerQuickUsageRow trend={model?.usage_trend ?? null} loading={loading} locked={model?.usage_profile?.gated === true} />}
                            <HeadlineTiles rows={headline} playerId={identity.player_id} />
                          </>
                        )}
                      </div>
                      {!loadError && remote && realWorld.showNews ? (
                        <LatestNewsSection
                          items={news ? news.items : null}
                          hideItem={injuryPanel ? news?.injury_item ?? null : null}
                          loading={newsLoading}
                          playerId={identity.player_id}
                          name={name}
                          seeAllHref={identity.leagueId ? playerProfileNewsHref(identity.leagueId, identity.player_id, identity.leagueName || "") : undefined}
                        />
                      ) : null}
                      {!isSim && remote && realWorld.showDepthChart ? <DepthChartSection chart={depthChart} /> : null}
                    </>
                  ),
                },
                ...(sim?.outlook || (remote && !isSim)
                  ? [
                      {
                        key: "outlook",
                        label: "Outlook",
                        render: () => (
                          <div className="pqv-body">
                            {sim?.outlook ?? null}
                            {!isSim ? (bodyGate ?? <PlayerTrendsPanel playerId={identity.player_id} name={identity.name || "This player"} gradientId="pqv-weekly-fill" />) : null}
                          </div>
                        ),
                      },
                    ]
                  : []),
                ...(remote || sim?.stats
                  ? [
                      {
                        key: "stats",
                        label: "Stats",
                        render: () => (
                          <div className="pqv-body">
                            {sim?.stats ?? null}
                            {!remote ? null : bodyGate ?? (
                              <>
                                <PlayerUsageBlock profile={model?.usage_profile} position={stats?.position ?? identity.position} playerId={identity.player_id} />
                                <SeasonStatsRows stats={stats ?? null} usageProfile={model?.usage_profile} playerId={identity.player_id} headlineLabels={[]} />
                                {stats && stats.college.length > 0 ? (
                                  <section className="pqv-stat-season">
                                    <h3>College</h3>
                                    <StatGroup title="College Stats" items={stats.college} hideTitle />
                                  </section>
                                ) : null}
                              </>
                            )}
                          </div>
                        ),
                      },
                    ]
                  : []),
                ...(remote || sim?.profile || hasDetails
                  ? [
                      {
                        key: "profile",
                        label: "Profile",
                        render: () => (
                          <div className="pqv-body">
                            {hasDetails ? (
                              <PlayerQuickDetails
                                facts={details}
                                chips={signalChips}
                                help={
                                  <InfoMark
                                    beginnerOnly
                                    label={isSim ? "Overall and Tier" : "Value, Overall and Tier"}
                                    lines={playerQuickViewHelpLines(helpCopy, { value: identity.score != null && !isSim, overall: overallRating != null, tier: Boolean(identity.tier) })}
                                  />
                                }
                              />
                            ) : null}
                            {sim?.profile ?? null}
                            {!remote ? null : bodyGate ?? (
                              <>
                                {shownAwards.length > 0 ? <AwardsStrip awards={shownAwards} /> : null}
                                {bio ? <BioGrid bio={pqvBioForContext(bio, isSim)} /> : null}
                                {detail?.adp && detail.adp.adp != null ? (
                                  <section className="pqv-stat-season" data-testid="pqv-adp">
                                    <h3>Market ADP</h3>
                                    <p className="text-label" style={{ color: "var(--color-text-secondary)" }}>
                                      {detail.adp.label} {detail.adp.adp.toFixed(1)}
                                      {detail.adp.our_rank != null ? ` · our rank ${detail.adp.our_rank}` : ""}
                                      {detail.adp.verdict ? ` · ${detail.adp.read}` : ""}
                                    </p>
                                    {detail.adp.source ? <AdpCredit asOf={detail.adp.source.as_of} /> : null}
                                  </section>
                                ) : null}
                              </>
                            )}
                          </div>
                        ),
                      },
                    ]
                  : []),
                ...(sim?.scouting ? [{ key: "scouting", label: "Scouting", render: () => <>{sim.scouting}</> }] : []),
                ...(sim?.history ? [{ key: "history", label: "History", render: () => <>{sim.history}</> }] : []),
              ])}
            />
          </ExplorerLeagueProvider>

          {customSections || sim?.noMarket ? null : <ValuesCredit className="text-center" freshness={["values", "injuries"]} />}
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}

/** coridian_, 2026-10-20: "it expands the background of the PQV as those
 * modules load in and looks very clunky" — rendered in place of the old
 * single "Loading player detail…" line while `detail`/`awards` are in
 * flight. Shaped/sized like the content that replaces it (a decision-fit
 * line, the trends chart's own CHART_HEIGHT footprint, a few stat-tile
 * grids using the exact same .pqv-stat-row/.pqv-stat-grid classes as the
 * real stats, a model chip row, an awards chip row) so the modal's height
 * is already roughly reserved before the fetch resolves — no visible
 * "grow" when the real content swaps in. Decorative only (aria-hidden);
 * the real status text stays as an sr-only live region right below it so
 * assistive tech and existing "Loading player detail" assertions both
 * still see it. */
export function PqvBodySkeleton() {
  return (
    <>
      <div role="status" aria-busy="true" aria-label="Loading player detail">
        <div className="pqv-skeleton-section">
          <SkeletonBlock height="0.7rem" />
          <SkeletonBlock width="70%" height="0.7rem" />
        </div>
        <div className="pqv-skeleton-section">
          <SkeletonBlock width="35%" height="0.6rem" />
          <SkeletonBlock height={CHART_HEIGHT} />
        </div>
        {["Production", "Fantasy", "Usage"].map((group) => (
          <div className="pqv-skeleton-section" key={group}>
            <SkeletonBlock width="35%" height="0.6rem" />
            <div className="pqv-stat-grid">
              {Array.from({ length: 6 }, (_, index) => (
                <div key={index} className="pqv-stat-row pqv-skeleton-tile">
                  <SkeletonBlock width="45%" height="0.65rem" />
                  <SkeletonBlock width="70%" height="0.65rem" />
                </div>
              ))}
            </div>
          </div>
        ))}
        <div className="pqv-skeleton-section">
          <SkeletonBlock width="35%" height="0.6rem" />
          <div className="pqv-skeleton-chip-row">
            {Array.from({ length: 5 }, (_, index) => (
              <SkeletonBlock key={index} width="4.5rem" height="1.6rem" />
            ))}
          </div>
        </div>
      </div>
    </>
  );
}

/** Exported (not just this modal's private renderer) so the full Player
 * Profile page (players/[leagueId]/[playerId]) can reuse the identical
 * stat-row + percentile markup for its Stats tab instead of a second
 * copy — see that page's own module doc comment. */
export function StatGroup({
  title,
  items,
  hideTitle = false,
  playerId,
}: {
  title: string;
  items: { label: string; value: string; note: string; percentile: number | null }[];
  hideTitle?: boolean;
  /** When set, tiles that carry a percentile open the Percentile Explorer. */
  playerId?: string;
}) {
  const [explorer, setExplorer] = useState<{ key: string; label: string } | null>(null);
  const { openPlayer } = usePlayerQuickView();
  if (items.length === 0) return null;
  return (
    <div className="pqv-stat-group">
      {hideTitle ? null : <h4>{title}</h4>}
      <div className="pqv-stat-grid">
        {items.map((item) => {
          const statKey = playerId && item.percentile != null ? explorerStatKey(item.label) : null;
          const content = (
            <>
              <div className="pqv-stat-label">{item.label}</div>
              <div className="pqv-stat-value">{item.value}</div>
              {item.percentile != null ? (
                <div
                  className={`pqv-percentile pqv-percentile--${statPercentileBand(item.percentile)}`}
                  title={`${ordinal(Math.round(item.percentile))} percentile at ${item.label}`}
                >
                  <span className="pqv-percentile-dot" aria-hidden="true" />
                  <span className="pqv-percentile-label">{ordinal(Math.round(item.percentile))} pct</span>
                </div>
              ) : null}
            </>
          );
          return statKey ? (
            <button
              key={item.label}
              type="button"
              className="pqv-stat-row pqv-stat-row--tap"
              aria-label={`${item.label} percentile explorer`}
              onClick={() => setExplorer({ key: statKey, label: item.label })}
            >
              {content}
            </button>
          ) : (
            <div key={item.label} className="pqv-stat-row">
              {content}
            </div>
          );
        })}
      </div>
      {explorer && playerId ? (
        <PercentileExplorerSheet
          playerId={playerId}
          statKey={explorer.key}
          statLabel={explorer.label}
          onClose={() => setExplorer(null)}
          onOpenPlayer={(player) => {
            setExplorer(null);
            openPlayer({ ...player, sourceLabel: "Percentile Explorer" });
          }}
        />
      ) : null}
    </div>
  );
}

/** Exported for the full Player Profile page's Model tab — same
 * chip-row/radar-chart renderer, not a second copy. */
export function SubRatingRow({
  model,
  bare = false,
}: {
  /** Drop the "Model" heading (used inside the tap-the-OVR popover, which has its own title). */
  bare?: boolean;
  model: {
    market_rating?: number | null;
    opportunity_rating?: number | null;
    scarcity_rating?: number | null;
    role_rating?: number | null;
    durability_rating?: number | null;
  };
}) {
  const chips = SUB_RATING_DISPLAY.map(({ key, abbr, label }) => ({
    abbr,
    label,
    rating: model[key],
  })).filter((chip) => chip.rating != null);
  if (chips.length === 0) return null;
  const hasFullRead = SUB_RATING_DISPLAY.every(({ key }) => model[key] != null);
  return (
    <section className={bare ? "flex flex-col gap-2" : "pqv-model-row"} aria-label="Model sub-ratings">
      {bare ? null : <h3>Model</h3>}
      {hasFullRead ? (
        <ModelRadarChart model={model} />
      ) : (
        <div className="pqv-sub-rating-row">
          {chips.map((chip) => (
            <span
              key={chip.abbr}
              className={`pqv-sub-rating-chip pqv-sub-rating-chip--${overallRatingBand(chip.rating as number)}`}
              aria-label={`${chip.label} rating ${chip.rating} of 99`}
            >
              <span className="pqv-sub-rating-chip-label">{chip.abbr}</span>
              <strong>{chip.rating}</strong>
            </span>
          ))}
        </div>
      )}
    </section>
  );
}

/** Exported for the full Player Profile page, which (like mobile's own
 * PlayerDetailScreen) shows Awards tab-agnostically rather than inventing a
 * sixth tab for it. */
export function AwardsStrip({ awards }: { awards: PlayerAward[] }) {
  return (
    <section className="pqv-awards" aria-label="Player awards">
      <h3>Awards</h3>
      <div className="pqv-awards-row">
        {awards.map((award, index) => (
          <span key={`${award.badge_id}-${award.season ?? index}`} className={`pqv-award pqv-award--${awardTierTone(award.tier)}`} title={award.description} {...(award.description ? { role: "img", "aria-label": `${award.short_label}${award.season ? ` ${award.season}` : ""}: ${award.description}` } : {})}>
            {award.short_label}
            {award.season ? ` · ${award.season}` : ""}
          </span>
        ))}
      </div>
    </section>
  );
}

/** Exported for the full Player Profile page, same tab-agnostic treatment
 * as AwardsStrip above. */
export function BioGrid({
  bio,
}: {
  bio: {
    years_in_league: string;
    draft_capital: string;
    college: string;
    height: string;
    weight: string;
    bye_week: string;
    contract_status: string;
  };
}) {
  const rows = bioRows(bio);
  if (rows.length === 0) return null;
  return (
    <section className="pqv-bio" aria-label="Player bio">
      <h3>Bio</h3>
      <Surface padding="none">
        {rows.map((row) => (
          <ListRow key={row.label} title={row.label} value={row.value} />
        ))}
      </Surface>
    </section>
  );
}
