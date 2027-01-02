"use client";

import { DeskColumns } from "@/components/ui/DeskColumns";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { toUserErrorMessage } from "@/lib/errorMessages";
import { percentColorVar } from "@/lib/verdictToneCss";
import { LeagueMore } from "@/components/LeagueMore";
import { PageTabBar } from "@/components/PageTabBar";
import { BEGINNER_HELP } from "@/lib/experienceCopy";
import { useRef, useState, useSyncExternalStore } from "react";

import { useFlipList } from "@/lib/useFlipList";
import { useIsPro } from "@/lib/useIsPro";
import { leagueServes } from "@/lib/leaguePlatform";

import { usePageHelp } from "@/components/PageHelpLines";
import { Button } from "@/components/Button";
import { FreshnessLabel } from "@/components/ui/FreshnessLabel";
import { api, type LeagueTeamRankingsResponse, type PlayoffOddsResponse, type PlayoffOddsTeam, type TeamRanking } from "@/lib/api";
import {
  boardSecondaryParts,
  formatRank,
  metricToneColor,
  percentileFromRank,
  playoffOddsReasonMessage,
  RANK_BOARD_CONFIG,
  sortByBoard,
  teamBadgeTone,
  teamRankingsReasonMessage,
  type RankBoardKey,
  boardScoreText,
} from "@/lib/leagueRankingsPresentation";
import { STANDINGS_EMPTY } from "@/lib/leagueStandings";
import { RANKINGS_COPY, type RankingsView } from "@/lib/leagueRankingsView";
import { RankingsHero, TopAndYouList } from "@/components/RankingsGlass";
import { LargeTitle } from "@/components/ui/TitleKit";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { SectionHeading } from "@/components/SectionHeading";
import { CompactModule } from "@/components/ui/CompactModule";
import { TeamAvatar } from "@/components/TeamAvatar";
import { PremiumUpsellCard } from "@/components/PremiumUpsellCard";
import { ToneBadge } from "@/components/ToneBadge";
import { NextSteps } from "@/components/NextSteps";
import { ValuesCredit } from "@/components/ValuesCredit";
import { EmptyState } from "@/components/EmptyState";
import { ErrorState } from "@/components/ErrorState";
import { rankBoardAnchor } from "@/lib/insightLinks";
import { PageTitle } from "@/components/PageTitle";
import { SkeletonText } from "@/components/Skeleton";

import dynamic from "next/dynamic";

// Perf pass 2026-11: the manager sheet only mounts after a tap on a team, so it is its own chunk instead of first-load JS.
const ManagerProfileSheet = dynamic(() => import("@/components/ManagerProfileSheet").then((m) => m.ManagerProfileSheet), {
  loading: () => null,
});

/**
 * Ports app.py's "League Rankings" page (current_page == "rankings",
 * forced_league_section == "Rankings" — renamed from "League Overview" by
 * PR #1072, page content untouched by that rename) for Revision 6:
 * Standings, Playoff Odds (gated behind an explicit tap, same Monte Carlo
 * cost boundary the real page preserves), and the five Roster Power /
 * Franchise Value / Draft Capital / Starter Quality / Bench Depth boards.
 * All backed by the one GET .../team-rankings endpoint mobile's
 * TeamsScreen.tsx already uses (extended this revision to also expose the
 * raw scores/standings presentation fields the web boards need — see that
 * endpoint's docstring) plus GET .../playoff-odds for the deferred board.
 *
 * Deliberately NOT ported this revision: the "League Insights" decision-
 * card/leader-card band and the New-Startup "Post-Draft Roster Read" tiles
 * beneath it, and the "How to read these boards" concept-band disclosure.
 * Those aren't in the task's named board list (Standings/Playoff Odds/
 * Roster Power/Franchise Value/Draft Capital/Starter Quality/Bench Depth)
 * and would need a new decision-cards endpoint beyond team-rankings, not a
 * thin wrapper — left for a future revision rather than guessed at here.
 */

type RankBadgeTone = "positive" | "negative" | "neutral" | "injury";

function rankBadgeColor(tone: RankBadgeTone = "neutral"): string {
  // Red is for injuries only; any other negative reads amber.
  return tone === "positive" ? "var(--color-success)" : tone === "injury" ? "var(--color-danger)" : tone === "negative" ? "var(--color-warning)" : "var(--color-text-muted)";
}

/** Rank boards stay scannable: a row shows its first few badges, the rest as "+N". */
const MAX_ROW_BADGES = 2;
/** Rank boards open on the leaders; "Show all" reveals the rest of the league. */
const BOARD_PREVIEW_COUNT = 3;

export function RankingRow({
  rankLabel,
  teamName,
  avatarUrl,
  ownerName,
  primaryMetric,
  metricLabel,
  toneColor,
  isCurrent,
  firstPlace,
  secondary,
  badges,
  onOpen: onOpenProp,
  leagueId,
  rosterId,
  seat,
}: {
  rankLabel: string;
  teamName: string;
  avatarUrl?: string | null;
  ownerName: string | null;
  primaryMetric: string;
  metricLabel: string;
  toneColor: string;
  isCurrent?: boolean;
  firstPlace?: boolean;
  secondary?: string[];
  badges?: { label: string; tone?: RankBadgeTone }[];
  /** Opens the manager profile (Manager Tendencies) for this team. */
  onOpen?: () => void;
  /** With a roster id, the whole row opens the shared team sheet itself (no per-screen sheet wiring). */
  leagueId?: string | null;
  rosterId?: string | number | null;
  /** The team's roster id when the row does not open the sheet itself: the crest colour follows it. */
  seat?: string | number | null;
}) {
  const [showSheet, setShowSheet] = useState(false);
  const canSheet = Boolean(!onOpenProp && leagueId && rosterId != null && String(rosterId).length > 0);
  const onOpen = onOpenProp ?? (canSheet ? () => setShowSheet(true) : undefined);
  return (
    <>
    <div
      role={onOpen ? "button" : undefined}
      tabIndex={onOpen ? 0 : undefined}
      onClick={onOpen}
      onKeyDown={onOpen ? (event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onOpen(); } } : undefined}
      className={`flex items-center gap-3 py-2.5 px-1${onOpen ? " cursor-pointer" : ""}`}
      style={{
        borderBottom: "var(--border-width-default) solid var(--color-border)",
        background: isCurrent ? "var(--color-accent-soft)" : "transparent",
      }}
    >
      <span
        className="text-sm font-extrabold shrink-0 text-center"
        style={{ color: firstPlace ? "var(--color-accent)" : "var(--color-text-muted)", minWidth: "2.25rem" }}
      >
        {rankLabel}
      </span>
      <TeamAvatar avatarUrl={avatarUrl} name={teamName} seat={seat ?? rosterId} size={32} ringColor={firstPlace ? "var(--color-accent)" : "var(--color-border)"} />
      <div className="flex-1 flex flex-col gap-0.5 min-w-0">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-bold [overflow-wrap:anywhere]" style={{ color: "var(--color-text-primary)" }}>
            {teamName}
          </span>
          {isCurrent ? <ToneBadge label="You" color={rankBadgeColor("positive")} /> : null}
        </div>
        <span className="text-xs break-words" style={{ color: "var(--color-text-muted)" }}>
          {ownerName || "Manager"}
        </span>
        {secondary && secondary.length > 0 ? (
          <span className="text-xs break-words" style={{ color: "var(--color-text-muted)" }}>
            {secondary.join(" · ")}
          </span>
        ) : null}
        {badges && badges.length > 0 ? (
          <div className="flex flex-wrap gap-1.5 mt-0.5">
            {badges.slice(0, MAX_ROW_BADGES).map((badge) => (
              <ToneBadge key={badge.label} label={badge.label} color={rankBadgeColor(badge.tone)} />
            ))}
            {badges.length > MAX_ROW_BADGES ? (
              <span className="text-xs self-center" style={{ color: "var(--color-text-muted)" }}>
                +{badges.length - MAX_ROW_BADGES}
              </span>
            ) : null}
          </div>
        ) : null}
      </div>
      <div className="flex flex-col items-end gap-0.5 shrink-0 max-w-[30%] text-right">
        <span className="text-sm font-extrabold" style={{ color: toneColor }}>
          {primaryMetric}
        </span>
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {metricLabel}
        </span>
      </div>
      {onOpen ? <span className="sr-only">. Open manager profile</span> : null}
    </div>
    {showSheet && leagueId && rosterId != null ? (
      <ManagerProfileSheet leagueId={leagueId} rosterId={rosterId} teamName={teamName} ownerName={ownerName} avatarUrl={avatarUrl} onClose={() => setShowSheet(false)} />
    ) : null}
    </>
  );
}

type OpenManager = (rosterId: string, teamName: string, ownerName: string | null, avatarUrl: string | null) => void;

function PlayoffOddsRow({ team, rankLabel, myRosterId }: { team: PlayoffOddsTeam; rankLabel: string; myRosterId: string }) {
  const statusBadge = team.clinched
    ? { label: "Clinched", tone: "positive" as const }
    : team.eliminated
      ? { label: "Eliminated", tone: "negative" as const }
      : undefined;
  return (
    <RankingRow
      rankLabel={rankLabel}
      teamName={team.team_name || "Team"}
      avatarUrl={team.avatar_url}
      ownerName={team.owner_name}
      primaryMetric={`${Math.round(team.playoff_probability)}%`}
      metricLabel="Playoff Odds"
      toneColor={percentColorVar(team.playoff_probability)}
      isCurrent={team.roster_id === myRosterId}
      seat={team.roster_id}
      firstPlace={rankLabel === "#1"}
      secondary={[`Proj ${team.median_final_wins}-${team.median_final_losses}`, `Seed #${team.median_seed}`, team.record_label].filter(Boolean) as string[]}
      badges={statusBadge ? [statusBadge] : undefined}
    />
  );
}

/** The one real fact the Playoff Odds wall can show a Free user: where they
 * stand right now, straight from this page's own standings. */
function playoffOddsExample(team: TeamRanking | undefined, leagueName: string): string | undefined {
  if (!team || team.standing_rank == null || !team.record_label) return undefined;
  const status = team.playoff_status ? ` (${team.playoff_status})` : "";
  return `Right now you're ${formatRank(team.standing_rank)} in ${leagueName} at ${team.record_label}${status}. Playoff Odds turns that into a real playoff chance.`;
}

function PlayoffOddsSection({
  leagueId,
  leagueName,
  lens,
  myRosterId,
  myTeam,
}: {
  leagueId: string;
  leagueName: string;
  /** The league's valuation lens: the simulation's strength is Roster Power under it. */
  lens: string;
  myRosterId: string;
  myTeam?: TeamRanking;
}) {
  const [state, setState] = useState<"idle" | "loading" | "error" | "ready">("idle");
  const [result, setResult] = useState<PlayoffOddsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  // A confirmed Free account sees the Pro lock at once: no "Calculate" tap just to learn the page is locked (the server still gates the run).
  const isPro = useIsPro();
  const lockedUp = isPro === false || (state === "ready" && result?.is_premium === false);

  const calculate = () => {
    setState("loading");
    setError(null);
    api
      .getLeaguePlayoffOdds(leagueId, lens)
      .then((response) => {
        setResult(response);
        setState("ready");
      })
      .catch((err) => {
        setError(toUserErrorMessage(err, "Couldn't calculate playoff odds. Try again."));
        setState("error");
      });
  };

  return (
    <section id="playoff-odds" className="flex flex-col gap-3 scroll-mt-4">
      <SectionHeading
        icon="odds"
        topic="rankings"
        kicker="What might happen next"
        note="A real Monte Carlo simulation of the rest of the season. Your real schedule, real Roster Power, thousands of simulated outcomes."
      >
        Playoff Odds
      </SectionHeading>
      {state === "idle" && !lockedUp ? (
        <Button onClick={calculate} className="self-start">
          Calculate playoff odds
        </Button>
      ) : null}
      {state === "loading" ? (
        <SkeletonText label="simulated outcomes" lines={2} />
      ) : null}
      {state === "error" ? (
        <ErrorState compact message={error ?? "Couldn't calculate playoff odds. Try again."} onRetry={calculate} />
      ) : null}
      {lockedUp ? (
        <PremiumUpsellCard
          bare
          kicker="Playoff Odds"
          leagueName={leagueName}
          example={playoffOddsExample(myTeam, leagueName)}
          upsell={result?.upsell ?? null}
          fallbackTitle="Your real shot at the playoffs"
          fallbackBody="Playoff Odds is a Pro feature: a rest-of-season simulation of your league's real schedule, every team's playoff chance and projected seed. Go Pro to unlock it."
        />
      ) : null}
      {state === "ready" && result && result.is_premium !== false && result.sleeper_data_as_of ? (
        <FreshnessLabel datasets={[]} report={null} leagueAsOf={result.sleeper_data_as_of} className="block text-xs" />
      ) : null}
      {state === "ready" && result && result.is_premium !== false ? (
        result.reason || result.teams.length === 0 ? (
          <EmptyState title={playoffOddsReasonMessage(result.reason)} />
        ) : (
          <div className="glass-surface flex flex-col">
            {result.teams.map((team, index) => (
              <PlayoffOddsRow key={team.roster_id} team={team} rankLabel={formatRank(index + 1)} myRosterId={myRosterId} />
            ))}
          </div>
        )
      ) : null}
    </section>
  );
}

function RankBoardSection({ board, teams, myRosterId, onOpenManager }: { board: RankBoardKey; teams: TeamRanking[]; myRosterId: string; onOpenManager?: OpenManager }) {
  const config = RANK_BOARD_CONFIG[board];
  const ordered = sortByBoard(teams, board);
  const [expanded, setExpanded] = useState(false);
  const canCollapse = ordered.length > BOARD_PREVIEW_COUNT + 1;
  const listRef = useRef<HTMLDivElement>(null);
  // Collapsed: the top three, plus the caller's own row if they sit below it.
  const visible = !canCollapse || expanded
    ? ordered
    : ordered.filter((team, index) => index < BOARD_PREVIEW_COUNT || team.roster_id === myRosterId);

  // A rank board is a compact module: collapsed it names the leader and where you sit; the Roster Power board (and any
  // board an insight link targets with #board-x) opens by default.
  const anchor = rankBoardAnchor(board);
  const hashOpen = useSyncExternalStore(
    (notify) => {
      window.addEventListener("hashchange", notify);
      return () => window.removeEventListener("hashchange", notify);
    },
    () => window.location.hash === `#${anchor}`,
    () => false,
  );
  // Rows glide to their new rank when the board re-sorts (a refresh, a different board order); at most 24 rows.
  useFlipList(listRef, visible.map((team) => team.roster_id).join(","));
  const leader = ordered[0];
  const mine = ordered.find((team) => team.roster_id === myRosterId);
  // The collapsed summary carries what the hero does NOT: the leader and the score gap. Your own RANK lives in the
  // "Your standing" hero (one owner per fact), so it is not repeated here.
  const leaderScore = leader ? boardScoreText(board, leader[config.scoreField] as number | null) : "";
  const mineScore = mine ? boardScoreText(board, mine[config.scoreField] as number | null) : "";
  const iLead = Boolean(leader && mine && leader.roster_id === mine.roster_id);
  const parts = [
    leader ? { key: "leader", text: `${iLead ? "You lead" : `1. ${leader.team_name || "Team"}`} · ${leaderScore}`, strong: true } : null,
    mine && !iLead ? { key: "you", text: `You ${mineScore}`, tone: "accent" as const } : null,
  ];
  return (
    <section id={anchor} className="scroll-mt-4" data-testid={`rank-board-${board}`}>
      <CompactModule key={hashOpen ? "hash" : "idle"} id={`league.board.${board}`} title={config.title} parts={parts} defaultOpen={hashOpen || board === "power"} persist={!hashOpen}>
      <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>{config.note}</p>
      <div ref={listRef} className="glass-surface flex flex-col">
        {visible.map((team) => {
          const rank = team[config.rankField] as number | null;
          const tied = Boolean(team[config.tiedField]);
          const score = team[config.scoreField] as number | null;
          const percentile = percentileFromRank(rank, ordered.length);
          const badges: { label: string; tone?: RankBadgeTone }[] = [];
          if (team.archetype_label) badges.push({ label: team.archetype_label, tone: "neutral" });
          if (team.health_flag && team.health_flag !== "Stable") {
            badges.push({ label: team.health_flag, tone: "injury" });
          }
          (team.team_badges || []).forEach((label) => badges.push({ label, tone: teamBadgeTone(label) }));
          return (
            <div key={team.roster_id} data-flip-key={team.roster_id}>
            <RankingRow
              rankLabel={formatRank(rank, tied)}
              teamName={team.team_name || "Team"}
              avatarUrl={team.avatar_url}
              ownerName={team.owner_name}
              primaryMetric={boardScoreText(board, score)}
              metricLabel={config.scoreLabel}
              toneColor={metricToneColor(percentile)}
              isCurrent={team.roster_id === myRosterId}
              seat={team.roster_id}
              firstPlace={rank === 1}
              secondary={boardSecondaryParts(board, team)}
              badges={badges}
              onOpen={onOpenManager ? () => onOpenManager(team.roster_id, team.team_name || "Team", team.owner_name, team.avatar_url) : undefined}
            />
            </div>
          );
        })}
        {canCollapse ? (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            className="tap-link text-sm font-bold py-3"
            style={{ color: "var(--color-accent)" }}
          >
            {expanded ? "Show top 3" : `Show all ${ordered.length} teams`}
          </button>
        ) : null}
      </div>
      </CompactModule>
    </section>
  );
}

export function LeagueRankingsContent({
  leagueId,
  leagueName,
  data,
  myRosterId = "",
  onRetryMyRoster,
  myRosterPending = false,
  lens,
}: {
  leagueId: string;
  leagueName: string;
  data: LeagueTeamRankingsResponse;
  /** The league's valuation lens, sent with the Playoff Odds read. */
  lens: string;
  /** Set when looking up the user's own roster failed: the page says so (the "You" highlight is missing) and offers Retry. */
  onRetryMyRoster?: () => void;
  /** Your team is still being looked up (the page stopped waiting for it): the "Your standing" place is held so Top 3 does not move when it lands. */
  myRosterPending?: boolean;
  /** The signed-in user's own roster_id in this league, if resolvable —
   * powers the "You" highlight each board already shows elsewhere
   * (My Team's Team Snapshot, Matchup). Empty when it couldn't be resolved
   * (e.g. no linked Sleeper username); every row just renders unhighlighted
   * in that case, same as the other pages' best-effort "You" badge. */
  myRosterId?: string;
}) {
  const [view, setView] = useState<RankingsView>("power");
  const pageHelp = usePageHelp([BEGINNER_HELP.playoffOddsIntro, BEGINNER_HELP.playoffOddsTerms]);
  const notReady = !data.ok || data.teams.length === 0;
  // Power rank, record and standings live in the "Your standing" hero (one owner per fact), not also in the header ribbon.
  const [profile, setProfile] = useState<{ rosterId: string; teamName: string; ownerName: string | null; avatarUrl: string | null } | null>(null);
  // An imported league's platform has no team sheet or manager tendencies to open: its rows are not tappable.
  const openManager: OpenManager | undefined = leagueServes(leagueId, "/teams/0/sheet")
    ? (rosterId, teamName, ownerName, avatarUrl) => setProfile({ rosterId, teamName, ownerName, avatarUrl })
    : undefined;

  return (
    <main className="page-shell page-shell-desk">
      {leagueId ? <PageTabBar family="league" active="rankings" leagueId={leagueId} leagueName={leagueName} /> : null}
      <PageTitle page="League Rankings" leagueName={leagueName} info={pageHelp} hideHeading />
      {/* ONE header row: the large title left, the Standings / Roster power switch right (the hero is the first module). */}
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2" data-testid="rankings-title-row">
        <LargeTitle>{RANKINGS_COPY.title}</LargeTitle>
        {notReady ? null : (
          <div className="max-w-full min-w-0">
            <SegmentedControl<RankingsView>
              ariaLabel="Rankings view"
              options={[
                { key: "standings", label: RANKINGS_COPY.standings },
                { key: "power", label: RANKINGS_COPY.power },
              ]}
              active={view}
              onChange={setView}
              testId="rankings-view-select"
            />
          </div>
        )}
      </div>

      {onRetryMyRoster ? <RefreshFailedStrip text="Couldn't find your team, so it isn't highlighted." onRetry={onRetryMyRoster} testId="my-roster-failed" /> : null}
      {notReady ? (
        <EmptyState title="Rankings aren't ready yet" subtitle={teamRankingsReasonMessage(data.reason)} />
      ) : (
        <>
          <DeskColumns
            sideSize="wide"
            main={
              <>
                <RankingsHero teams={data.teams} myRosterId={myRosterId} playoffTeams={data.playoff_teams} weekLabel={data.week_label} standingsAvailable={data.standings_available} pending={myRosterPending} />
                {view === "standings" && !data.standings_available ? (
                  <EmptyState title={data.standings_message || STANDINGS_EMPTY} />
                ) : (
                  <TopAndYouList key={view} teams={data.teams} view={view} myRosterId={myRosterId} onOpenManager={openManager} />
                )}
              </>
            }
            side={
              <>
                {leagueServes(leagueId, "/playoff-odds") ? <PlayoffOddsSection key={`${leagueId}|${lens}`} leagueId={leagueId} leagueName={leagueName} lens={lens} myRosterId={myRosterId} myTeam={data.teams.find((team) => team.roster_id === myRosterId)} /> : null}
                <RankBoardSection board="franchise" teams={data.teams} myRosterId={myRosterId} onOpenManager={openManager} />
                <RankBoardSection board="draft_capital" teams={data.teams} myRosterId={myRosterId} onOpenManager={openManager} />
                <RankBoardSection board="starter" teams={data.teams} myRosterId={myRosterId} onOpenManager={openManager} />
                <RankBoardSection board="bench" teams={data.teams} myRosterId={myRosterId} onOpenManager={openManager} />
                <RankBoardSection board="age" teams={data.teams} myRosterId={myRosterId} onOpenManager={openManager} />
              </>
            }
          />
        </>
      )}
      {profile ? (
        <ManagerProfileSheet
          leagueId={leagueId}
          leagueName={leagueName}
          rosterId={profile.rosterId}
          teamName={profile.teamName}
          ownerName={profile.ownerName}
          avatarUrl={profile.avatarUrl}
          onClose={() => setProfile(null)}
        />
      ) : null}
      {notReady || !leagueId ? null : <LeagueMore leagueId={leagueId} leagueName={leagueName} lens={lens} />}
      {notReady ? null : <NextSteps title="Make a move" steps={["trade-hub", "matchup"]} leagueId={leagueId} leagueName={leagueName} />}
      <ValuesCredit />
    </main>
  );
}
