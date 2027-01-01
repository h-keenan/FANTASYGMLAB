import { FreshnessLabel } from "@/components/ui/FreshnessLabel";
import dynamic from "next/dynamic";
import { useState, type MouseEvent } from "react";

import type { DashboardResponse, LeagueTeamRankingsResponse } from "@/lib/api";
import { GuillotineCard, useGuillotineState } from "@/components/GuillotineCard";
import { formatRank } from "@/components/SnapshotTile";
import { useTeamStatusData, type TeamStatusInitial, type TeamStatusPrefetch } from "@/lib/useTeamStatusData";
import { useSeasonOdds } from "@/components/DashboardOddsStrip";
import { TodayHealthModule } from "@/components/TodayHealthModule";
import { DismissibleModule, TodayRestoreLine } from "@/components/DismissibleModule";
import { SkeletonTodayHero } from "@/components/Skeleton";
import { TodayMatchupCard } from "@/components/TodayMatchupCard";
import { TodayScoreStrip } from "@/components/TodayScoreStrip";
import { TodayLineupList } from "@/components/TodayLineupList";
import { todayGames, todayLineupRows } from "@/lib/todayDay";
import { TodayPriorityCard } from "@/components/TodayPriorityCard";
import { TodayAllClear, TodayAlsoSection, TodayDoFirstCard, decisionHref, handledRows } from "@/components/TodayDoFirst";
import { LargeTitle } from "@/components/ui/TitleKit";
import { TODAY_COPY, todayAlsoRows, todayPriorityFromSwap } from "@/lib/todayHeroView";
import { BeginnerWeeklyCard } from "@/components/BeginnerWeeklyCard";
import { SwitchToFullToolsPrompt } from "@/components/SwitchToFullToolsPrompt";
import { TodayOverview, swapHref } from "@/components/TodayOverview";
import { availableLeagueHref, importedPlatformLabel, leagueServes, notAvailableMessage } from "@/lib/leaguePlatform";
import { TodayTopMovesRail, TodayTopMovesRailSkeleton } from "@/components/TodayTopMovesRail";
import { buildTopMovesRail } from "@/lib/todayRail";
import { buildDoThisFirst } from "@/lib/todayFirst";
import { useTodayAlerts } from "@/lib/useTodayAlerts";
import { GAME_PLAN_INTERNAL_ROUTES, gamePlanTileHref, resolveGamePlanTargetPlayerId } from "@/lib/gamePlanPresentation";
import { buildBeginnerWeekly } from "@/lib/beginnerWeekly";
import { buildDecisionQueue } from "@/lib/decisionQueue";
import { nextLockAtMs } from "@/lib/lineupLock";
import { useWaiverCut } from "@/lib/useWaiverCut";
import { LEAGUE_DELETED_REASON, notReadyReasonMessage, todayEmptyRosterCopy } from "@/lib/notReadyMessages";
import { RemoveLeagueAction } from "@/components/RemoveLeagueAction";
import { isTradeItem } from "@/lib/dashboardLayout";
import { buildTeamStatusMatchup, buildTeamStatusOdds, buildTeamStatusStanding } from "@/lib/teamStatus";
import { bestTradeIdea, todayMatchupMove, todayTradeIdea } from "@/lib/todayView";
import { LeagueSettingsCard } from "@/components/LeagueSettingsCard";
import { shouldAskOnToday, type SettingsCheck } from "@/lib/leagueSettingsCheck";
import { sampleTodayModel } from "@/lib/sampleDashboard";
import { boardTile } from "@/lib/waiverBoard";
import { buildTodayOverview, byeEntries, waiverBidLine, waiverStealFor, waiverVerdictFor } from "@/lib/todayOverview";

// Below-the-fold and conditional modules load as their own chunks (after the above-the-fold content has hydrated), so they are not
// part of Today's first-load JS. Each renders nothing until its chunk lands; none sits above the matchup card.
const StartHereCard = dynamic(() => import("@/components/StartHereCard").then((m) => m.StartHereCard), { loading: () => null });
const FirstValueOfferCard = dynamic(() => import("@/components/FirstValueOfferCard").then((m) => m.FirstValueOfferCard), { loading: () => null });
const TradeDeadlineCard = dynamic(() => import("@/components/TradeDeadlineCard").then((m) => m.TradeDeadlineCard), { loading: () => null });
const DirectionCheckinCard = dynamic(() => import("@/components/DirectionCheckinCard").then((m) => m.DirectionCheckinCard), { loading: () => null });
const DashboardAlerts = dynamic(() => import("@/components/DashboardAlerts").then((m) => m.DashboardAlerts), { loading: () => null });

/**
 * Ports modules/dashboard_workflow.py's render_dashboard_workflow for
 * Revision 1 (see PR description for exactly what's deferred: What
 * Changed, roster-aware News Alert tiles, league recap teaser, orientation
 * tour, startup-mode/ESPN-degraded variants — all of those need either a
 * new engine endpoint beyond a thin wrapper or are Streamlit-session-state-
 * shaped and aren't core to this milestone). League Pulse, originally
 * deferred for the same reason, now has its own thin wrapper after all —
 * GET .../team-rankings' real transaction_activity_count/current_streak
 * fields (modules.manager_activity/modules.team_streaks) — see
 * LeaguePulseCard.tsx.
 * Covers: Today's Game Plan (GET .../dashboard's `items`, entitlement-
 * capped) and Team Snapshot (the same response's `team_snapshot`, which on
 * this backend already combines web's separate League Snapshot + Team
 * Snapshot tile rows into one object).
 *
 * Pulled out of app/dashboard/[leagueId]/page.tsx as a pure presentational
 * component (data in, markup out) so it can be smoke-tested directly with
 * a fixture, without needing to mock Supabase auth/fetch.
 */

export function DashboardContent({
  leagueId,
  leagueName,
  data,
  teamRankings,
  prefetch,
  lastKnown,
  userId,
  accountCreatedAt,
  sample,
  lens,
  belowFoldOpen = true,
  tradeIdeasFailed = false,
  settingsCheck = null,
  onSettingsSaved,
}: {
  /** The one-time league settings check (lib/leagueSettingsCheck.ts), read with the page's other reads. Null: no card. */
  settingsCheck?: SettingsCheck | null;
  /** The card's answers were saved: the page reads everything that depends on the league again. */
  onSettingsSaved?: () => void;
  /** Valuation lens the page loaded the Dashboard with, reused for the hero's reads. */
  lens: string;
  /** The page's below-the-fold gate (lib/useAfterFullDashboard.ts): false until the full dashboard pass has settled, so the
   * guillotine, waivers, alerts and season-odds reads never compete with it. Defaults to open for callers with no second pass. */
  belowFoldOpen?: boolean;
  /** The full dashboard pass (trade ideas) failed after the first pass painted. */
  tradeIdeasFailed?: boolean;
  leagueId: string;
  leagueName: string;
  data: DashboardResponse;
  /** League Pulse's source, already in flight (the page starts it alongside
   * the Dashboard request). Omitted: the tile fetches it itself. */
  teamRankings?: Promise<LeagueTeamRankingsResponse>;
  /** The hero's matchup / roster-needs reads, also started by the page. */
  prefetch?: TeamStatusPrefetch;
  /** Last-known hero reads (lib/todaySnapshot.ts), shown until the live ones land. */
  lastKnown?: TeamStatusInitial;
  /** Signed-in user, for the first-run Start here card (omitted: no card). */
  userId?: string;
  accountCreatedAt?: string | null;
  /** Sample-league preview (static fictional `data`, see lib/sampleDashboard.ts):
   * renders the same modules without any fetch (no Guillotine lookup, no
   * games, no league-type control), inside a plain container instead of
   * <main>, and turns every link into a no-op that calls `onBlockedLink`. */
  sample?: { onBlockedLink: () => void };
}) {
  const snapshot = data.team_snapshot;
  const [settingsDone, setSettingsDone] = useState(false);
  // Below-the-fold reads (this, waivers, alerts, season odds) start only once the page's full-pass gate is open.
  const belowFold = !sample && belowFoldOpen;
  const { data: guillotine } = useGuillotineState(belowFold ? leagueId : undefined);
  const query = `?name=${encodeURIComponent(leagueName)}`;
  const Shell: "div" | "main" = sample ? "div" : "main";
  const watchItems = data.items.filter((item) => item.category !== "top_priority");
  // Module order: lib/dashboardLayout.ts DASHBOARD_MODULE_ORDER. Trade ideas are
  // one line (count + Trade Hub link); urgent items sit once in "Needs
  // attention"; "This week" keeps only what is left, so nothing shows twice.
  const tradeItems = data.items.filter((item) => item.category === "top_priority" && isTradeItem(item));
  // Decision Queue state is computed below, once the matchup read has settled.
  // My Team: six equal tiles (the odds come from the season simulator; until
  // it has something real the two slots hold Starter / Bench Strength), the
  // rest behind "More team stats".
  // The season simulation is the heaviest read on this page and only feeds one
  // hero number, so it starts with the other below-the-fold reads, once the full pass has settled.
  const { sim } = useSeasonOdds(leagueId, lens, belowFold);
  const teamStatus = useTeamStatusData(leagueId, lens, !sample, teamRankings, prefetch, lastKnown);
  const teams = teamStatus.rankings?.teams ?? null;
  // The Decision Queue (lib/decisionQueue.ts): ONE ranked, deduped list of what needs a decision (lineup swaps, waivers,
  // deadline, injuries, draft events). Until the matchup read has settled the queue is a skeleton, so nothing moves when
  // the lineup problems land.
  // The sample league's Today runs the same models over fictional fixtures (lib/sampleDashboard.ts sampleTodayModel).
  const [sampleToday] = useState(() => (sample ? sampleTodayModel() : null));
  const settled = sample ? true : teamStatus.settled;
  const matchupLine = sampleToday ? sampleToday.line : buildTeamStatusMatchup(teamStatus.matchup);
  const waiversServed = leagueServes(leagueId, "/waivers"); // an imported league has no waiver board: not asked for
  const waiverRead = useWaiverCut(leagueId, lens, !sample && waiversServed, data.items, belowFold);
  const queue = buildDecisionQueue({
    now: new Date(),
    waiverCut: waiverRead.cut,
    moves: teamStatus.matchup?.suggested_moves,
    openSlots: teamStatus.matchup?.open_slots?.length ?? 0,
    thisWeek: data.this_week,
    items: data.items,
    tradeWindow: data.trade_window,
    tradeIdeaCount: tradeItems.length,
    entitlement: data.entitlement ? { isPremium: data.entitlement.is_premium, hiddenCount: data.entitlement.hidden_count } : null,
    nextGame: matchupLine ? { week: matchupLine.week, opponentName: matchupLine.opponentName } : data.this_week?.week ? { week: data.this_week.week, opponentName: "" } : null,
    injuredStarters: snapshot?.injured_starters ?? null,
    lockAtMs: nextLockAtMs(teamStatus.matchup?.my_team?.starters, new Date().getTime()),
  });
  // Holds the place only while the overview's lineup row would otherwise read "all starters active" before the matchup has said otherwise.
  const queuePending = !sample && !settled && queue.total === 0;
  // The glance modules read the standing / odds / rooms models once; each fact lives in exactly one module.
  const standing = buildTeamStatusStanding({
    snapshot,
    rankings: teamStatus.rankings?.teams,
    standingsAvailable: teamStatus.rankings?.standings_available,
    myRosterId: teamStatus.matchup?.my_team?.roster_id,
    odds: buildTeamStatusOdds(sim),
  });
  const deadlinePassed = Boolean(data.trade_window?.trade_deadline_passed);
  // The best trade: the biggest positive gain. An idea that costs the user value is never the headline (lib/todayView.ts).
  const ideas = tradeItems.map(todayTradeIdea);
  const idea = bestTradeIdea(ideas);
  const ideaItem = idea ? tradeItems[ideas.indexOf(idea)] : null;
  const id = encodeURIComponent(leagueId);
  const tradeHubHref = `/trade-hub/${id}${query}`;
  // Imported leagues have no Trade Ideas or Finder: the Analyzer is their trades page.
  const ideaHref = availableLeagueHref(
    ideaItem
      ? gamePlanTileHref(GAME_PLAN_INTERNAL_ROUTES[ideaItem.destination] ?? "trade-hub", leagueId, leagueName, resolveGamePlanTargetPlayerId(ideaItem))
      : tradeHubHref,
  ) ?? `/trade-analyzer/${id}${query}`;

  const bestMove = todayMatchupMove(queue.all.find((d) => d.kind === "lineup")?.swaps);
  const shownMove = sampleToday ? sampleToday.move : bestMove;
  const move = shownMove ? { text: shownMove.text, href: swapHref(shownMove.swap, leagueId, leagueName) } : null;
  // The best swap is Today's hero (photos, one big number, Set lineup); the matchup card below then drops its own move line.
  const priority = settled ? todayPriorityFromSwap(shownMove?.swap) : null;

  // The roster-news feed: read once for the News row and its "all alerts" panel.
  const alerts = useTodayAlerts(leagueId, userId ?? "", belowFold);
  const notReady = data.reason ? notReadyReasonMessage(data.reason, { linkAccount: "Connect your Sleeper account to see what to do today.", emptyRoster: todayEmptyRosterCopy(data.league_status) }, importedPlatformLabel(leagueId)) || null : null;
  const lineupDecision = queue.all.find((d) => d.kind === "lineup");
  const waiverDecision = queue.all.find((d) => d.kind === "waiver") ?? null;
  const matchupLoaded = Boolean(matchupLine);
  // The six-row "This week" overview (lib/todayOverview.ts): always the same rows; nothing is estimated here.
  const overview = sampleToday ? sampleToday.overview : buildTodayOverview({
    unavailable: notReady,
    lineup: {
      known: settled && matchupLoaded,
      unavailableReason: !settled ? "Reading your lineup" : teamStatus.matchup?.reason ? "No lineup to check right now" : "Lineup unavailable right now",
      swaps: lineupDecision?.swaps ?? [],
      openSlots: teamStatus.matchup?.open_slots?.length ?? 0,
      roster: teamStatus.matchup?.my_team?.starters ?? null,
    },
    waiver: { decision: waiverDecision, bid: waiverBidLine(waiverRead.waivers, waiverDecision?.players[0]?.id), verdict: waiverVerdictFor(waiverRead.waivers, waiverDecision?.players[0]?.id), steal: waiverStealFor(waiverRead.waivers), board: boardTile(waiverRead.waivers?.waiver_board), readState: waiverRead.state, unavailableReason: waiversServed ? null : notAvailableMessage(leagueId) },
    trade: { idea: deadlinePassed ? null : idea, ideasLoading: Boolean(data.trade_ideas_deferred), ideasFailed: tradeIdeasFailed && Boolean(data.trade_ideas_deferred), tradeWindow: data.trade_window },
    news: { items: alerts.items, unavailableReason: alerts.unavailable, nowMs: new Date().getTime() },
    nextWeek: { currentWeek: data.this_week?.week ?? data.trade_window?.current_week ?? null, byes: byeEntries(watchItems) },
    playoffs: { standing, teamRank: snapshot && snapshot.power_rank != null ? { value: formatRank(snapshot.power_rank, snapshot.power_rank_tied), of: teams && teams.length > 1 ? teams.length : null } : null },
    decisions: queue.all,
  });

  // "Your 3 things this week" (beginner accounts only, shown by the card): read from the overview and matchup above.
  // "Do this first": the top-ranked decision (lib/todayFirst.ts buildDoThisFirst). A lineup swap keeps its two-photo card; every other kind uses the shared hero.
  const first = !sample && settled ? buildDoThisFirst(queue, overview) : null;
  const heroDecision = first?.decision ?? null;
  const beginnerItems = sample || !settled ? [] : buildBeginnerWeekly({ overview, matchup: matchupLine ? { week: matchupLine.week, opponentName: matchupLine.opponentName } : null });

  return (
    // coridian_, 2026-10-17 (screenshot): too much empty space above the
    // first real card on Dashboard — the one page most people land on
    // first. Tighter top padding/section gap than the other pages' shared
    // shell (gap-8 px-4 py-8) and the "Today's Game Plan" subtitle dropped
    // (it only restated what the heading already said; the real content —
    // the actionable cards below — is what should hit the fold).
    <Shell
      className={sample ? "today-shell flex flex-col gap-6" : "today-shell page-shell-app flex-1 flex flex-col gap-[var(--stack-gap)] px-4 py-3 w-full mx-auto lg:px-8"}
      {...(sample
        ? {
            "data-testid": "sample-dashboard",
            "data-inert-links": "",
            onClickCapture: (event: MouseEvent) => {
              if ((event.target as HTMLElement).closest("a")) {
                event.preventDefault();
                event.stopPropagation();
                sample.onBlockedLink();
              }
            },
          }
        : {})}
    >
      {/* The page title lives in the persistent Header (level with search and
          alerts); the league name stays here as the page's <h1> for screen
          readers and is already in the header's league switcher. */}
      {sample ? null : <h2 className="sr-only">{leagueName}</h2>}

      {/* One compact header row (route-overflow budget): the large title, with the served-from-last-known age beside it. */}
      {/* The title and its freshness lines are ONE head group (--title-gap between them, a small lead-in above so the title does not sit on the header row). */}
      <div className="flex flex-col gap-[var(--title-gap)] pt-[var(--title-gap)]" data-testid="today-head">
        <div className="flex items-end justify-between gap-3">
          <LargeTitle>{TODAY_COPY.title}</LargeTitle>
          {/* Served from last-known provider data after a failed refresh: say how old it is (shared FreshnessLabel). */}
          {data.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={data.sleeper_data_as_of} className="block pb-1 text-right text-caption" /> : null}
        </div>
        <FreshnessLabel datasets={["values", "injuries"]} className="block text-caption leading-snug [text-wrap:balance]" />
      </div>

      {userId ? <StartHereCard userId={userId} accountCreatedAt={accountCreatedAt} leagueId={leagueId} leagueName={leagueName} /> : null}

      {data.platform_notice ? (
        <p className="m-0 text-caption" style={{ color: "var(--color-text-muted)" }} data-testid="platform-notice">
          {data.platform_notice}
        </p>
      ) : null}

      {/* At most this one card, above the best move; it is gone for good after Save or Not now. */}
      {!sample && !settingsDone && settingsCheck && shouldAskOnToday(settingsCheck) ? (
        <LeagueSettingsCard leagueId={leagueId} check={settingsCheck} onSaved={() => onSettingsSaved?.()} onDone={() => setSettingsDone(true)} />
      ) : null}

      {/* This week's matchup: the one place Today states the score and the win chance (ring card, taps open the swing players). */}
      {sample && priority && move ? (
        <DismissibleModule leagueId={leagueId} id="hero" label={TODAY_COPY.doThisFirst}>
          <TodayPriorityCard view={priority} href={move.href} kicker={`${TODAY_COPY.doThisFirst} · Lineup`} />
        </DismissibleModule>
      ) : first?.lineup ? (
        <DismissibleModule leagueId={leagueId} id="hero" label={TODAY_COPY.doThisFirst}>
          <TodayPriorityCard view={first.lineup.view} href={swapHref(first.lineup.swap, leagueId, leagueName)} kicker={`${TODAY_COPY.doThisFirst} · Lineup`} note={first.note} />
        </DismissibleModule>
      ) : first ? (
        <DismissibleModule leagueId={leagueId} id="hero" label={TODAY_COPY.doThisFirst}>
          <TodayDoFirstCard decision={first.decision} href={decisionHref(first.decision, leagueId, leagueName)} bidLine={first.bidLine} />
        </DismissibleModule>
      ) : null}

      {!settled ? (
        <div aria-busy="true" data-testid="team-status-hero-loading">
          <SkeletonTodayHero />
        </div>
      ) : matchupLine ? (
        <DismissibleModule leagueId={leagueId} id="matchup" label="this week's matchup">
          <TodayMatchupCard leagueId={leagueId} leagueName={leagueName} line={matchupLine} matchup={teamStatus.matchup} href={`/matchup/${id}${query}`} move={heroDecision || (sample && priority) ? undefined : move} />
        </DismissibleModule>
      ) : null}

      {/* The real games of the players in this matchup (nothing without a matchup), then the lineup with points or projections. */}
      <TodayScoreStrip games={sampleToday ? sampleToday.day.games : todayGames(teamStatus.matchup)} />
      <TodayLineupList rows={sampleToday ? sampleToday.day.lineup : todayLineupRows(teamStatus.matchup)} />

      {/* Desktop (1024+) keeps the ranked list; phones read the same decisions as the "Also today" rows inside the overview below. */}
      {heroDecision && todayAlsoRows(queue.all.filter((d) => d !== heroDecision), 3).length > 0 ? (
        <div className="hidden lg:block">
          <DismissibleModule leagueId={leagueId} id="also" label={TODAY_COPY.alsoToday}>
            <TodayAlsoSection decisions={queue.all.filter((d) => d !== heroDecision)} leagueId={leagueId} leagueName={leagueName} />
          </DismissibleModule>
        </div>
      ) : null}

      <TodayHealthModule snapshot={snapshot} />

      <SwitchToFullToolsPrompt />

      {beginnerItems.length > 0 ? (
        <DismissibleModule leagueId={leagueId} id="beginner" label="this week's checklist">
          <BeginnerWeeklyCard items={beginnerItems} leagueId={leagueId} leagueName={leagueName} />
        </DismissibleModule>
      ) : null}

      {/* Desktop (1024+): the Top-moves rail beside the hero; phones and tablets get the same decisions in the tiles below (CSS .today-rail). */}
      {queuePending || !settled ? (
        <TodayTopMovesRailSkeleton />
      ) : (
        <TodayTopMovesRail rows={buildTopMovesRail(overview)} leagueId={leagueId} leagueName={leagueName} tradeHref={ideaHref} userId={alerts.userId} solo={!matchupLine} />
      )}

      {/* A few times a season: does the declared direction still fit? Server-decided,
          dismissible, once per moment (modules/direction_checkin.py). */}
      {/* One week before the real trade deadline: the Trade Hub ideas, week-based copy, once per season. */}
      {sample ? null : <TradeDeadlineCard leagueId={leagueId} ideas={ideas} totalIdeas={tradeItems.length} href={ideaHref} />}

      {sample ? null : <DirectionCheckinCard leagueId={leagueId} leagueName={leagueName} lens={lens} />}

      {!sample && data.reason === LEAGUE_DELETED_REASON ? (
        <div className="flex flex-col items-start gap-2">
          <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>{notReady}</p>
          <RemoveLeagueAction leagueId={leagueId} />
        </div>
      ) : null}

      <TodayOverview
        overview={overview}
        leagueId={leagueId}
        leagueName={leagueName}
        userId={alerts.userId}
        tradeHref={ideaHref}
        pending={queuePending}
        proUpsell={queue.proUpsell}
        entitlement={data.entitlement}
        quietReason={sample ? null : data.quiet_reason}
        heroKind={first?.kind ?? (sample && priority ? "lineup" : null)}
        newsBody={!sample && alerts.data && alerts.items && (alerts.items.length > 0 || watchItems.length > 0) ? <DashboardAlerts leagueId={leagueId} leagueName={leagueName} data={{ ...alerts.data, items: alerts.items }} userId={alerts.userId} watchItems={watchItems} /> : undefined}
      />

      {/* Everything already handled, folded into one collapsed group under the overview. */}
      {(heroDecision || sample) && handledRows(overview.rows).length > 0 ? (
        <DismissibleModule leagueId={leagueId} id="allclear" label={TODAY_COPY.allClear}>
          <TodayAllClear rows={overview.rows} />
        </DismissibleModule>
      ) : null}

      {/* First-run trial offer, after the person has seen their own Today
          briefing (paywall-after-connect). Dismissible; nothing is gated. */}
      {userId && !sample ? <FirstValueOfferCard userId={userId} isPremium={data.entitlement?.is_premium === true} /> : null}

      <GuillotineCard data={guillotine} />

      {/* Quiet restore line: only while something is dismissed (this visit only). Easy to remove with DismissibleModule. */}
      <TodayRestoreLine leagueId={leagueId} />

    </Shell>
  );
}
