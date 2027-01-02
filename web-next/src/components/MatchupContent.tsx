"use client";

import { InfoMark } from "@/components/ui/InfoMark";
import { SegmentedControl } from "@/components/ui/SegmentedControl";
import { Tag } from "@/components/ui/Tag";
import { LargeTitle } from "@/components/ui/TitleKit";
import { BestSwapCard, MatchupSummaryHero, matchupScoreSides } from "@/components/MatchupSummary";
import { LINEUP_VIEW_OPTIONS, MATCHUP_COPY, bestSwapOf, matchupHeroView, matchupStateTag, matchupSwapView, matchupWeekTag, resolveLineupView, type MatchupTab } from "@/lib/matchupView";
import { CaveatChip, WeatherNoteLine } from "@/components/ui/CaveatChip";
import { edgeCountsLine, imputedCaveat, lineupBasisLine, weatherNote } from "@/lib/computedSurface";
import { FreshnessLabel } from "@/components/ui/FreshnessLabel";
import { PageTabBar } from "@/components/PageTabBar";
import { BEGINNER_HELP } from "@/lib/experienceCopy";
import { RangeCompare } from "@/components/RangeCompare";
import { TickNumber } from "@/components/TickNumber";
import { RANGE_CAPTION, leanLabel, rangeDisplayRows } from "@/lib/startSitRange";
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";

import type {
  MatchupPositionEdge,
  MatchupResponse,
  MatchupSide,
  MatchupSuggestedMove,
} from "@/lib/api";
import { Button } from "@/components/Button";
import { usePageHelp } from "@/components/PageHelpLines";
import { PageTitle } from "@/components/PageTitle";
import { EmptyState } from "@/components/EmptyState";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { leaguePlatformName } from "@/lib/leaguePlatform";
import { FilterDropdownButton } from "@/components/FilterDropdownButton";
import { NextSteps } from "@/components/NextSteps";
import { PlannerBar, SwapSheet, useLineupPlanner } from "@/components/MatchupPlanner";
import { ComparisonHeader, SlotList } from "@/components/MatchupLineup";
import { feedKey, liveFeedStore } from "@/lib/liveFeed";
import { mergeLivePlays } from "@/lib/matchupLive";
import { playersLeftFromMatchup } from "@/lib/matchupPlayersLeft";
import { useIsDesktop } from "@/components/useIsDesktop";
import { PlayerIdentityTrigger } from "@/components/PlayerIdentityTrigger";
import { PlayerCard } from "@/components/PlayerCardKit";
import { playerCardFromStarter } from "@/lib/playerCard";
import { PositionBadge } from "@/components/PositionBadge";
import { StatStrip } from "@/components/StatStrip";
import { CompactModule } from "@/components/ui/CompactModule";
import { ExpandChevron } from "@/components/ui/ExpandHeader";
import { MatchupHeroCard, MatchupLiveSectionsView, PlayersLeftModule, SwingPlayers, WinOddsModule, type MatchupLiveSections } from "@/components/ui/MatchupModule";
import { usePlayerQuickView } from "@/context/PlayerQuickViewContext";
import { bandColorVar } from "@/lib/verdictToneCss";
import { deltaBand } from "@/lib/verdictTone";
import { edgeChips, insightsParts, insightsValue, lineupParts, lineupValue, matchupCardModel, matchupSwingPlayers, movesParts, movesValue, swingInputsFromMatchup, teamsValuesParts, teamsValuesValue } from "@/lib/matchupModules";
import { TeamNameLink } from "@/components/TeamNameLink";
import { ToneBadge } from "@/components/ToneBadge";
import { freshnessLabel } from "@/lib/liveScores";
import { PageStatusLine } from "@/components/ui/PageStatusLine";
import { WeatherReasonChip } from "@/components/WeatherReasonChip";
import { ValuesCredit } from "@/components/ValuesCredit";
import {
  edgeExplanation,
  formatSeasonValue,
  formatSigned,
  hasKickedOff,
  lineupComparisonRows,
  lineupTotals,
  matchupActionLabel,
  matchupNextAction,
  matchupReasonMessage,
  matchupVerdict,
  moveOverParts,
  moveSlotLabel,
  recordLabel,
  winProbabilityNote,
  winProbabilityUnavailableMessage,
} from "@/lib/matchupPresentation";
import { compareLineupSlots, type SlotSortMode } from "@/lib/lineupSlots";
import { emptySlotsOf, plannerBase, plannerOpponentPlayers, slotIndexFor, winPercent } from "@/lib/matchupPlanner";
import { parseMatchupPlan } from "@/lib/todayView";
import { useRouter } from "@/lib/useAppRouter";
import { RemoveLeagueAction } from "@/components/RemoveLeagueAction";
import { LEAGUE_DELETED_REASON } from "@/lib/notReadyMessages";

/**
 * Weekly Matchup, laid out to the owner's concept (2026-10-21): header with
 * week + LIVE, scoreboard, Matchup Insights, Lineup Comparison with
 * Suggested | Actual tabs, and Suggested Moves. Every number is from
 * GET .../leagues/{id}/matchup (the same endpoint mobile reads); this file
 * only arranges it. The concept's own colors/chrome are mapped onto the
 * shared tokens and components (glass-surface cards, SnapshotTile,
 * PositionBadge, ToneBadge, .winprob-bar-*).
 *
 * FantasyDesk can't set a Sleeper lineup, so the Suggested tab and the
 * moves list are a planner; the copy says so. "Plan lineup" turns the
 * user's own column into a swap planner (components/MatchupPlanner.tsx):
 * every number for an edited lineup comes from POST .../matchup/what-if.
 */

const MOVES_PREVIEW_COUNT = 3;

/** Margin colouring: green when up, muted otherwise (a down move gets an arrow, not red; verdictTone.ts). */
function deltaTone(value: number | null | undefined): "positive" | "neutral" {
  return deltaBand(value) === "good" ? "positive" : "neutral";
}

function signedTone(value: number | null | undefined): "positive" | "risk" | "neutral" {
  if (value == null || Math.abs(value) < 0.05) return "neutral";
  return value > 0 ? "positive" : "risk";
}


function MatchupHeader({ week, live, leagueName, tags = true }: { week: number | null; live: boolean; leagueName: string; /** False when the score card below carries the week and the state. */ tags?: boolean }) {
  const pageHelp = usePageHelp([BEGINNER_HELP.matchupIntro, BEGINNER_HELP.matchupWinProbability]);
  // ONE header row: the large title left, the Live and Week tags right. The hero card is the first module under it and the
  // Compare / Moves / Teams switch sits under the hero (route-overflow: first module within 110px of the nav at 390px).
  return (
    <>
      <PageTitle page="Matchup" leagueName={leagueName} info={pageHelp} hideHeading />
      <div className="flex items-center justify-between gap-3" data-testid="matchup-title-row">
        <LargeTitle>{MATCHUP_COPY.title}</LargeTitle>
        {tags ? <div className="flex items-center gap-1">
          {live ? (
            <span aria-label="Games in progress">
              <Tag label={MATCHUP_COPY.live} tone="positive" />
            </span>
          ) : null}
          {matchupWeekTag(week) ? <Tag label={matchupWeekTag(week)!} tone="accent" /> : null}
        </div> : null}
      </div>
    </>
  );
}

/** The quiet freshness line ("Updated 3m ago" and the refresh icon), at the foot of the page. */
function MatchupStatus({ ageSeconds, onRefresh, refreshing }: { ageSeconds?: number | null; onRefresh?: () => void; refreshing?: boolean }) {
  if (!onRefresh) return null;
  return (
    <PageStatusLine
      freshness={ageSeconds != null ? freshnessLabel(ageSeconds) : "Live scores"}
      onRefresh={onRefresh}
      refreshing={refreshing}
      testId="matchup-freshness"
    />
  );
}

function ScoreSide({
  side,
  mine,
  score,
  projected,
  kickedOff,
  leagueId,
  leagueName,
}: {
  side: MatchupSide;
  mine: boolean;
  /** Both teams' avatar + name open the shared team sheet (TeamNameLink). */
  leagueId?: string;
  leagueName?: string;
  score: number | null;
  projected: number | null;
  kickedOff: boolean;
}) {
  // Before any game kicks off, Sleeper's 0.0 isn't a score yet, so the
  // projection leads; once games start the real score leads.
  const live = kickedOff && score != null;
  const headline = live ? score : projected;
  const caption = live ? (projected != null ? <TickNumber value={projected} format={(n) => `Proj ${n.toFixed(1)}`} /> : null) : "Projected";
  return (
    <div className="flex-1 flex flex-col items-center text-center gap-1 min-w-0">
      <TeamNameLink
        leagueId={leagueId}
        leagueName={leagueName}
        rosterId={side.roster_id}
        name={side.team_name}
        ownerName={side.owner_name}
        avatarUrl={side.avatar_url}
        showAvatar
        avatarSize={56}
        ringColor={mine ? "var(--color-accent)" : "var(--color-border-strong)"}
        className="flex-col justify-center text-center text-sm font-bold w-full"
      />
      <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
        {recordLabel(side)}
      </span>
      <TickNumber value={headline} style={{ font: "var(--type-primary-metric)", color: "var(--color-text-primary)" }} />
      {caption ? (
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {caption}
        </span>
      ) : null}
    </div>
  );
}

function scoreboardFacts(matchup: MatchupResponse) {
  const odds = matchup.win_probability;
  const hasOdds = odds?.available === true && odds.probability != null;
  const myPct = hasOdds ? Math.round(odds!.probability! * 100) : null;
  const myProjected = hasOdds ? (odds!.my_projected_total ?? null) : null;
  const opponentProjected = hasOdds ? (odds!.opponent_projected_total ?? null) : null;
  const projectedMargin = myProjected != null && opponentProjected != null ? myProjected - opponentProjected : null;
  return { hasOdds, myPct, myProjected, opponentProjected, projectedMargin };
}

/**
 * Hero (V1): week + live state, win chance, both scores, the win bar, projection / players left, and the swing player on
 * each side (widest projection range still to play) with their avatars. "Open lineup" jumps to the lineup comparison.
 */
const EMPTY_FEED: ReturnType<typeof liveFeedStore.events> = [];

/** One read of the matchup for the hero and (from 1024) the right-hand cards, so both show the same numbers. */
function useMatchupHeroModel(matchup: MatchupResponse, leagueId?: string | null, ageSeconds?: number | null) {
  const mine = matchup.my_team!;
  const opponent = matchup.opponent!;
  const { myPct, myProjected, opponentProjected } = scoreboardFacts(matchup);
  const { inputs: swingInputs, playersLeft } = swingInputsFromMatchup(mine, opponent);
  const kicked = hasKickedOff(matchup);
  const model = matchupCardModel({
    week: matchup.week,
    live: matchup.game_state === "live",
    final: matchup.game_state === "final",
    myName: "You",
    opponentName: opponent.team_name,
    myScore: mine.has_live_data ? mine.real_points : null,
    opponentScore: opponent.has_live_data ? opponent.real_points : null,
    myProjected,
    opponentProjected,
    winPercent: myPct,
    kickedOff: kicked,
    playersLeft: kicked ? playersLeft : null,
    swing: matchupSwingPlayers(swingInputs, opponent.team_name),
    omitWeek: true,
    status: matchupStateTag(matchup.game_state),
  });
  const feedEvents = useSyncExternalStore(
    liveFeedStore.subscribe,
    () => (leagueId ? liveFeedStore.events(feedKey(leagueId, matchup.week)) : EMPTY_FEED),
    () => EMPTY_FEED,
  );
  const live = matchup.game_state === "live";
  const projected = myProjected != null && opponentProjected != null ? { mine: myProjected.toFixed(1), opponent: opponentProjected.toFixed(1) } : null;
  const liveSections: MatchupLiveSections | undefined = kicked
    ? {
        live,
        left: playersLeftFromMatchup(mine, opponent),
        plays: live || matchup.big_plays?.length ? mergeLivePlays(matchup.big_plays, feedEvents) : [],
        ageSeconds: ageSeconds ?? null,
        projectedLine: null,
        projected,
      }
    : undefined;
  return { model, liveSections, projected, myPct };
}

function WinProbabilityNote({ matchup, myPct }: { matchup: MatchupResponse; myPct: number | null }) {
  const caveat = myPct == null ? null : imputedCaveat(matchup.win_probability);
  // The caveat chip says it (and holds the server's note one tap away), so the plain note line is not repeated.
  if (caveat) return <CaveatChip label={caveat.label} note={caveat.note} testId="imputed-caveat" />;
  return myPct == null ? (
    <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>
      {winProbabilityUnavailableMessage(matchup)}
    </p>
  ) : winProbabilityNote(matchup) ? (
    <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }}>
      {winProbabilityNote(matchup)}
    </p>
  ) : null;
}

export function MatchupHero({ matchup, leagueId, leagueName, ageSeconds, desk = false, onOpenLineup }: { matchup: MatchupResponse; leagueId?: string | null; leagueName?: string; ageSeconds?: number | null; desk?: boolean; /** Absent in the sample league, which has no lineup page to open. */ onOpenLineup?: () => void }) {
  const { openPlayer } = usePlayerQuickView();
  const { model, liveSections, myPct } = useMatchupHeroModel(matchup, leagueId, ageSeconds);
  return (
    <>
      <MatchupHeroCard
        model={model}
        sides={matchupScoreSides(matchup.my_team!, matchup.opponent!, leagueId ?? undefined, leagueName)}
        headline
        liveSections={desk ? undefined : liveSections}
        desk={desk}
        onOpenPlayer={(p) => p.playerId && openPlayer({ player_id: p.playerId, name: p.name, position: p.position, team: p.team, tier: p.tier })}
        action={
          onOpenLineup ? (
            <Button
              fullWidth
              onClick={onOpenLineup}
              data-testid="matchup-open-lineup"
            >
              Open lineup
            </Button>
          ) : undefined
        }
      />
      <WinProbabilityNote matchup={matchup} myPct={myPct} />
    </>
  );
}

/** From 1024: the live reads beside the hero. Players left (both rosters only), win odds and projection, swing players, then the plays feed. */
function MatchupDeskAside({ matchup, leagueId, ageSeconds }: { matchup: MatchupResponse; leagueId?: string | null; ageSeconds?: number | null }) {
  const { openPlayer } = usePlayerQuickView();
  const { model, liveSections, projected } = useMatchupHeroModel(matchup, leagueId, ageSeconds);
  const left = liveSections?.left;
  return (
    <>
      {left && !(matchup.game_state === "final") ? <PlayersLeftModule left={left} mineName="You" opponentName={model.opponent.name} /> : null}
      <WinOddsModule model={model} projected={projected} />
      {model.swing.length > 0 ? (
        <section className="glass-surface flex flex-col p-4" data-testid="matchup-swing-module">
          <SwingPlayers bare swing={model.swing} onOpenPlayer={(p) => p.playerId && openPlayer({ player_id: p.playerId, name: p.name, position: p.position, team: p.team, tier: p.tier })} />
        </section>
      ) : null}
      {liveSections && (liveSections.live || liveSections.plays.length > 0) ? (
        <section className="glass-surface flex flex-col px-4 py-2" data-testid="matchup-plays-module">
          <MatchupLiveSectionsView model={model} sections={liveSections} mineName={model.mine.name} opponentName={model.opponent.name} onlyPlays />
        </section>
      ) : null}
    </>
  );
}

/** Teams, both scores, the win-probability bar and the value tiles: one compact module under the Hero. */
function TeamsValues({ matchup, leagueId, leagueName = "" }: { matchup: MatchupResponse; leagueId?: string; leagueName?: string }) {
  const mine = matchup.my_team!;
  const opponent = matchup.opponent!;
  const comparison = matchup.comparison!;
  const { myProjected, opponentProjected, projectedMargin } = scoreboardFacts(matchup);
  const kickedOff = hasKickedOff(matchup);
  const valueMargin =
    comparison.margin === 0 ? "0" : `${comparison.margin > 0 ? "+" : "-"}${formatSeasonValue(Math.abs(comparison.margin))}`;

  return (
    <CompactModule
      id="matchup.teams"
      title="Teams & values"
      defaultOpen
      icon="compare"
      tone="muted"
      value={teamsValuesValue({ valueMargin, edge: comparison.edge }).text}
      valueTone={teamsValuesValue({ valueMargin, edge: comparison.edge }).tone}
      testId="matchup-teams"
      parts={teamsValuesParts({
        myValue: formatSeasonValue(comparison.my_season_value),
        opponentValue: formatSeasonValue(comparison.opponent_season_value),
        valueMargin,
        edge: comparison.edge,
        projectedMargin,
      })}
    >
      <div className="flex flex-col gap-4" aria-label="Scoreboard">
        <div className="flex items-start gap-2">
          <ScoreSide
            side={mine}
            mine
            score={mine.has_live_data ? mine.real_points : null}
            projected={myProjected}
            kickedOff={kickedOff}
            leagueId={leagueId}
            leagueName={leagueName}
          />
          <span
            className="self-center text-xs font-extrabold"
            style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}
          >
            VS
          </span>
          <ScoreSide
            side={opponent}
            mine={false}
            score={opponent.has_live_data ? opponent.real_points : null}
            projected={opponentProjected}
            kickedOff={kickedOff}
            leagueId={leagueId}
            leagueName={leagueName}
          />
        </div>

        {/* Win chance, its bar and its label live in the hero (one owner per fact). */}

        {/* Symmetric: each team's season value on the outside, the two matchup-level margins inside. */}
        <StatStrip topic="matchup"
          columns={4}
          items={[
            { glyph: "starter", label: "Your value", value: formatSeasonValue(comparison.my_season_value) },
            {
              glyph: "power",
              label: "Proj margin",
              value: projectedMargin != null ? formatSigned(projectedMargin) : "n/a",
              tone: deltaTone(projectedMargin),
            },
            { glyph: "starter", label: "Their value", value: formatSeasonValue(comparison.opponent_season_value) },
            {
              glyph: "franchise",
              label: "Value margin",
              value: valueMargin,
              tone: comparison.edge === "you" ? "positive" : "neutral",
            },
          ]}
        />
      </div>
    </CompactModule>
  );
}

function EdgeArrow({ edge }: { edge: number }) {
  const tone = signedTone(edge);
  const color = tone === "positive" ? bandColorVar("good") : "var(--color-text-muted)";
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" style={{ color }}>
      {tone === "neutral" ? (
        <path d="M3 7h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      ) : (
        <path
          d={tone === "positive" ? "M7 12V2M3 6l4-4 4 4" : "M7 2v10M3 8l4 4 4-4"}
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        />
      )}
    </svg>
  );
}

/** Position edges as chips right beside the sentence they explain (biggest swing first). */
function EdgeChips({ edges }: { edges: MatchupPositionEdge[] }) {
  return (
    <ul className="flex flex-wrap gap-1.5" aria-label="Position edges">
      {edgeChips(edges).map((chip) => {
        const color = chip.tone === "success" ? bandColorVar("good") : "var(--color-text-muted)";
        const edge = edges.find((e) => e.position === chip.position)!;
        return (
          <li
            key={chip.position}
            className="inline-flex items-center gap-1.5 px-2 py-1"
            style={{ border: "var(--border-width-default) solid var(--color-border)", borderRadius: "var(--radius-pill)" }}
          >
            <EdgeArrow edge={edge.edge} />
            <PositionBadge position={chip.position} />
            <span className="text-sm font-extrabold tabular-nums" style={{ color }}>
              {formatSigned(edge.edge)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

function MatchupInsights({ matchup, platform }: { matchup: MatchupResponse; platform: string }) {
  const verdict = matchupVerdict(matchup);
  const actualEdges = matchup.position_edges?.actual ?? null;
  const edges = actualEdges ?? matchup.position_edges?.suggested ?? [];
  const explanation = edgeExplanation(edges);
  const basis = actualEdges
    ? hasKickedOff(matchup)
      ? `Position edges: your ${platform} lineups, real points for started games plus projections.`
      : `Position edges: this week's projections for your ${platform} lineups.`
    : `Position edges: projections for each team's suggested lineup (${platform} lineups aren't posted yet).`;

  return (
    <CompactModule
      id="matchup.insights"
      title="Matchup insights"
      icon="insights"
      tone="warning"
      value={insightsValue(edges)?.text}
      valueTone={insightsValue(edges)?.tone}
      testId="matchup-insights"
      defaultOpen
      parts={insightsParts(verdict.headline)}
    >
      <div className="flex flex-col gap-2.5">
        {explanation ? (
          <p className="text-sm" style={{ color: "var(--color-text-secondary)" }}>
            {explanation}
          </p>
        ) : (
          <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
            No position projections yet to compare.
          </p>
        )}
        {edges.length ? <EdgeChips edges={edges} /> : null}
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {basis}
        </p>
        {edgeCountsLine(edges) ? (
          <p className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="edge-counts">
            {edgeCountsLine(edges)}
          </p>
        ) : null}
        {lineupBasisLine(matchup.my_team, matchup.opponent) ? (
          <p className="text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="lineup-basis">
            {lineupBasisLine(matchup.my_team, matchup.opponent)}
          </p>
        ) : null}
      </div>
    </CompactModule>
  );
}

type LineupView = "suggested" | "actual";

export function LineupComparison({
  matchup,
  view,
  onViewChange,
  leagueId,
  planner,
  ageSeconds,
}: {
  matchup: MatchupResponse;
  view: LineupView;
  onViewChange: (view: LineupView) => void;
  leagueId?: string;
  planner?: ReturnType<typeof useLineupPlanner>;
  ageSeconds?: number | null;
}) {
  const mine = matchup.my_team!;
  const opponent = matchup.opponent!;
  const bestBall = matchup.best_ball === true;
  const actual = bestBall || view === "actual";
  const plan = planner?.plan ?? null;
  const canPlan = Boolean(planner && leagueId && !bestBall && plannerBase(matchup, view));
  const [helpOpen, setHelpOpen] = useState(false);
  const rows = useMemo(() => (plan
    ? lineupComparisonRows(
        plan.starters ?? [],
        plannerOpponentPlayers(matchup),
        emptySlotsOf(plan.slots),
        opponent.has_live_data ? (opponent.real_empty_slots ?? []) : (opponent.open_slots ?? []),
      )
    : actual
    ? lineupComparisonRows(
        mine.has_live_data ? mine.real_starters : [],
        opponent.has_live_data ? opponent.real_starters : [],
        mine.real_empty_slots ?? [],
        opponent.real_empty_slots ?? [],
      )
    : lineupComparisonRows(mine.starters, opponent.starters)), [plan, actual, mine, opponent, matchup]);
  const slots = useMemo(() => compareLineupSlots(rows), [rows]);
  const [sort, setSort] = useState<SlotSortMode>("lineup");
  const platform = leaguePlatformName(leagueId);
  const caption = plan
    ? `Tap one of your players to see who could take the slot. A planner only: make the final change in ${platform}.`
    : actual
    ? `Lineups as set in ${platform}.`
    : `Our best lineup for each team, run the same way for both sides. A planner only: set your lineup in ${platform}.`;

  const totals = lineupTotals(rows);
  // The help marks sit at the end of the quiet facts line under the controls (no row of their own above them).
  const helpIcons = (
    <span className="flex shrink-0 items-center">
      <InfoMark label="the lineup" glossary={["starter", "flex", "rosterSpots", "injuryDesignations", "byeWeek"]} beginnerOnly />
      <button
        type="button"
        aria-label={helpOpen ? "Hide explanation" : "How this works"}
        aria-expanded={helpOpen}
        onClick={() => setHelpOpen((v) => !v)}
        className="inline-flex items-center justify-center shrink-0"
        style={{ width: "var(--touch-target-min)", height: "var(--touch-target-min)" }}
      >
        <span
          className="inline-flex items-center justify-center font-bold text-xs"
          style={{ width: 22, height: 22, borderRadius: 9999, border: "var(--border-width-default) solid var(--color-border)", color: "var(--color-accent)", lineHeight: 1 }}
        >
          ?
        </span>
      </button>
    </span>
  );
  return (
    <CompactModule
      id="matchup.lineup"
      title="Lineup comparison"
      icon="compare"
      tone="accent"
      value={lineupValue(rows.length ? totals.mine : null, rows.length ? totals.opponent : null)?.text}
      valueTone={lineupValue(rows.length ? totals.mine : null, rows.length ? totals.opponent : null)?.tone}
      testId="matchup-lineup"
      defaultOpen
      parts={lineupParts({
        view: actual ? "actual" : "suggested",
        mineTotal: rows.length ? totals.mine : null,
        opponentTotal: rows.length ? totals.opponent : null,
        slotCount: rows.length,
        bestBall,
      })}
    >
    <div className="flex flex-col gap-2">
      {(() => {
        const controls = plan || bestBall ? null : (
          <div className="flex flex-wrap items-center gap-2">
            <FilterDropdownButton<LineupView> label="Lineup shown" options={LINEUP_VIEW_OPTIONS} value={view} onChange={onViewChange} testId="matchup-lineup-view" />
            {canPlan ? (
              <Button variant="secondary" size="sm" onClick={() => planner!.start(view)}>
                Plan lineup
              </Button>
            ) : null}
          </div>
        );
        return (
          <>
            {controls}
            {helpOpen ? (
              <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                {caption}
                {hasKickedOff(matchup) ? " Started games show real points; the rest show projections." : " Numbers are this week's projections."}
              </p>
            ) : null}
            {plan ? (
              <PlannerBar
                editing
                busy={plan.busy}
                error={plan.error ?? null}
                baselinePct={plan.baselinePct ?? null}
                currentPct={winPercent(plan.result?.win_probability)}
                leagueId={leagueId!}
                onEdit={() => planner!.start(view)}
                onReset={() => planner!.resetToSuggested()}
                onDone={() => planner!.exit()}
                onRetry={() => planner!.retry()}
              />
            ) : null}
          </>
        );
      })()}

      {rows.length === 0 ? (
        <p className="text-sm py-4 text-center" style={{ color: "var(--color-text-muted)" }}>
          {actual
            ? `${platform} hasn't posted lineups for this week yet.`
            : "No startable players on either roster right now."}
          <span className="mt-2 flex justify-end">{helpIcons}</span>
        </p>
      ) : (
        <>
          <ComparisonHeader
            slots={slots}
            odds={matchup.win_probability}
            ageSeconds={ageSeconds}
            live={matchup.game_state === "live"}
            sort={sort}
            onSort={setSort}
            trailing={helpIcons}
          />
          <SlotList
            slots={slots}
            sort={sort}
            planEditIndex={
              plan
                ? (slot) => {
                    const emptyOrdinal =
                      slot.row.mine === "empty"
                        ? rows.slice(0, slot.index).filter((r) => r.slot === slot.slot && r.mine === "empty").length
                        : 0;
                    const editIndex = slotIndexFor(plan.slots, slot.row.mine, slot.slot, emptyOrdinal);
                    return editIndex >= 0 ? () => void planner!.openSlot(editIndex) : undefined;
                  }
                : undefined
            }
          />
        </>
      )}
    </div>
    </CompactModule>
  );
}

/** "Over <name> (...)" under a suggested move; the benched player's name opens the player quick view like every other player on the page. */
function MoveOverLine({ move }: { move: MatchupSuggestedMove }) {
  const { before, name, after } = moveOverParts(move);
  const over = move.over;
  if (name == null || !over?.player_id) return <>{before}{name}<span className="whitespace-nowrap">{after}</span></>;
  return (
    <>
      {before}
      <PlayerIdentityTrigger
        identity={{ player_id: over.player_id, name: over.name, position: over.position, team: over.team, tier: over.tier, sourceLabel: "Matchup" }}
        className="!inline underline decoration-dotted underline-offset-2 font-bold"
      >
        {name}
      </PlayerIdentityTrigger>
      <span className="whitespace-nowrap">{after}</span>
    </>
  );
}

function MoveCard({ move, slotLabel }: { move: MatchupSuggestedMove; slotLabel: string }) {
  const tone = signedTone(move.gain);
  const gainColor = tone === "positive" ? bandColorVar("good") : "var(--color-text-muted)";
  const [rangeOpen, setRangeOpen] = useState(false);
  // No range data for either player: no "Weekly range" toggle (it would open onto nothing).
  const rangeRows = rangeDisplayRows(
    [
      { key: "start", label: "Start", range: move.range?.start ?? null },
      { key: "over", label: "Over", range: move.range?.over ?? null },
    ],
    move.range?.lean?.favors ?? null,
  );
  return (
    <li
      className="flex flex-col gap-2 p-3"
      style={{ border: "var(--border-width-default) solid var(--color-border)", background: "var(--color-muted-soft)" }}
    >
      <div className="flex flex-wrap items-center gap-3">
      <div className="flex-1 basis-56 flex flex-col gap-1.5 min-w-0">
        <span className="flex items-center gap-2">
          <PositionBadge position={move.slot} label={slotLabel} />
          <span className="text-label font-bold" style={{ color: "var(--color-success)" }}>
            {MATCHUP_COPY.start}
          </span>
        </span>
        <PlayerCard
          variant="compact"
          model={playerCardFromStarter({
            player_id: move.start.player_id,
            name: move.start.name,
            position: move.start.position,
            team: move.start.team,
            tier: move.start.tier,
            injury_label: move.start.injury_label,
            projection:
              move.start.points != null
                ? { status: "ok", point_estimate: move.start.points }
                : move.start.projection_status
                  ? { status: move.start.projection_status, point_estimate: null }
                  : null,
          })}
          identity={{
            player_id: move.start.player_id ?? "",
            name: move.start.name,
            position: move.start.position,
            team: move.start.team,
            tier: move.start.tier,
            sourceLabel: "Matchup",
          }}
          stats={[{ label: "Proj", value: move.start.points != null ? move.start.points.toFixed(1) : "n/a" }]}
        />
        <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {move.start.points == null ? `${move.start_note || MATCHUP_COPY.noProjection}. ` : ""}
          <MoveOverLine move={move} />
        </span>
        <WeatherReasonChip notes={move.weather_notes?.filter((note) => note.applied)} />
        {!move.weather_notes?.some((note) => note.applied && note.role === "start") && move.start.weather_reason ? <WeatherNoteLine note={weatherNote({ reason: move.start.weather_reason })} /> : null}
        {!move.weather_notes?.some((note) => note.applied && note.role === "over") && move.over?.weather_reason ? <WeatherNoteLine note={weatherNote({ reason: move.over.weather_reason })} testId="weather-note-over" /> : null}
      </div>
      <div className="flex flex-col items-center gap-1 shrink-0">
        <div
          className="flex flex-col items-center px-2.5 py-1.5"
          style={{
            background: `color-mix(in srgb, ${gainColor} 12%, transparent)`,
            border: `1px solid color-mix(in srgb, ${gainColor} 35%, transparent)`,
          }}
        >
          <span className="text-base font-extrabold tabular-nums" style={{ color: gainColor }}>
            {move.gain != null ? formatSigned(move.gain) : "n/a"}
          </span>
          <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
            Proj pts
          </span>
        </div>
        {move.locked ? <ToneBadge label="Locked" color="var(--color-text-muted)" /> : null}
      </div>
      </div>
      {move.range?.lean ? (
        <p className="text-xs" style={{ color: "var(--color-text-secondary)" }} data-testid="range-lean">
          <span className="font-bold" style={{ color: "var(--color-accent)" }}>
            {leanLabel(move.range.lean.kind)}
          </span>
          {" · "}
          {move.range.lean.why}
        </p>
      ) : null}
      {rangeRows.length > 0 ? (
        <details className="text-xs" open={rangeOpen} onToggle={(event) => setRangeOpen(event.currentTarget.open)}>
          <summary className="flex min-h-11 cursor-pointer items-center gap-1.5 font-bold" style={{ color: "var(--color-text-muted)" }}>
            Weekly range
            <ExpandChevron open={rangeOpen} />
          </summary>
          <div className="pt-2">
            <RangeCompare rows={rangeRows} lean={move.range?.lean ?? null} hideLean hideCaption />
          </div>
        </details>
      ) : null}
    </li>
  );
}

export function SuggestedMoves({ matchup, platform = "Sleeper" }: { matchup: MatchupResponse; platform?: string }) {
  const [expanded, setExpanded] = useState(false);
  const moves = matchup.suggested_moves ?? null;
  const actualStarters = matchup.my_team?.real_starters ?? [];
  const shown = moves ? (expanded ? moves : moves.slice(0, MOVES_PREVIEW_COUNT)) : [];
  const hiddenCount = moves ? moves.length - MOVES_PREVIEW_COUNT : 0;

  return (
    <CompactModule
      id="matchup.moves"
      title="Suggested moves"
      defaultOpen
      icon="moves"
      tone="success"
      value={movesValue(moves)}
      valueTone="success"
      testId="matchup-moves"
      parts={movesParts(moves ? moves.map((m) => ({ startName: m.start.name ?? "player", gain: m.gain ?? null })) : null)}
    >
      <div className="flex flex-col gap-3">
        {moves !== null && hiddenCount > 0 ? (
          <button
            type="button"
            onClick={() => setExpanded((value) => !value)}
            aria-expanded={expanded}
            className="inline-flex min-h-11 items-center self-start text-xs font-bold"
            style={{ color: "var(--color-accent)" }}
          >
            {expanded ? "Show fewer" : `View all (${moves.length})`}
          </button>
        ) : null}
        {moves === null ? (
          <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>
            Suggested moves appear once {platform} has your lineup for this week.
          </p>
        ) : moves.length === 0 ? (
          <EmptyState title={`Your ${platform} lineup already matches our suggested lineup.`} />
        ) : (
          <ul className="flex flex-col gap-2">
            {shown.map((move, index) => (
              <MoveCard
                key={`${move.start.player_id || move.start.name || index}-${move.slot}`}
                move={move}
                slotLabel={moveSlotLabel(move, actualStarters)}
              />
            ))}
          </ul>
        )}
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {RANGE_CAPTION} Weather shows only when it changes a projection.
        </p>
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          The suggested lineup ranks by this week&apos;s projected points (season-long value only breaks ties or fills in where a projection is missing); gains are projected points. FantasyDesk
          can&apos;t change your {platform} lineup, so make any swap in {platform}.
        </p>
      </div>
    </CompactModule>
  );
}

import { GuillotineCard, useGuillotine } from "@/components/GuillotineCard";

export function MatchupContent({
  leagueName,
  matchup,
  leagueId,
  lens = "Dynasty",
  ageSeconds,
  refreshing = false,
  refreshFailed = false,
  onRefresh,
}: {
  leagueName: string;
  matchup: MatchupResponse;
  leagueId?: string;
  lens?: string;
  /** Current age of the live scores (server as_of + time since received); omit to hide the indicator. */
  ageSeconds?: number | null;
  refreshing?: boolean;
  /** The last refresh failed; the matchup on screen is the last good one. */
  refreshFailed?: boolean;
  onRefresh?: () => void;
}) {
  const router = useRouter();
  const desktop = useIsDesktop();
  const guillotineData = useGuillotine(leagueId, lens);
  const guillotine = guillotineData?.is_guillotine ? guillotineData : null;
  const ready = matchup.ok && matchup.my_team && matchup.opponent && matchup.comparison;
  // "Fix all" (?plan=all) opens on the suggested lineup; a single swap opens on the real one. Until the person picks, the view
  // follows kickoff (Suggested before, Actual once games have started), like the app.
  const [viewChoice, setView] = useState<LineupView | null>(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("plan") === "all" ? "suggested" : null,
  );
  const view = resolveLineupView(viewChoice, Boolean(matchup.my_team?.has_live_data));
  const [tab, setTab] = useState<MatchupTab>("compare");
  const planner = useLineupPlanner(leagueId ?? "", lens, matchup);
  const edited = planner.plan?.result;
  // Today's "Swap" / "Fix all" open this page with the planner already on that move (?plan=swap&out=&in= / ?plan=all).
  const autoPlanned = useRef(false);
  useEffect(() => {
    if (autoPlanned.current || !ready || guillotine) return;
    autoPlanned.current = true;
    const params = new URLSearchParams(window.location.search);
    const request = parseMatchupPlan({ plan: params.get("plan"), out: params.get("out"), in: params.get("in") });
    if (!request) return;
    const source = request.kind === "swap" && matchup.my_team?.has_live_data ? "actual" : "suggested";
    planner.start(source, request.kind === "swap" && source === "actual" ? { out: request.out, in: request.in } : undefined);
    requestAnimationFrame(() => document.querySelector('[data-testid="matchup-lineup"]')?.scrollIntoView?.({ behavior: "smooth", block: "start" }));
  }, [ready, guillotine, matchup.my_team?.has_live_data, planner]);
  // While planning, the scoreboard and position edges show the edited
  // lineup (the API's numbers), everything else stays the real matchup.
  const shown = useMemo<MatchupResponse>(
    () =>
      edited?.win_probability
        ? {
            ...matchup,
            win_probability: edited.win_probability,
            position_edges: {
              actual: edited.position_edges ?? null,
              suggested: edited.position_edges ?? [],
            },
          }
        : matchup,
    [matchup, edited],
  );

  const bestMove = matchup.best_ball ? null : bestSwapOf(matchup.suggested_moves);
  const platform = leaguePlatformName(leagueId);
  // On a phone the lineup only exists on the Compare tab, so "Open lineup" switches to it first, then scrolls once it is mounted.
  const openLineup = () => {
    setTab("compare");
    const scroll = () => document.querySelector('[data-testid="matchup-lineup"]')?.scrollIntoView?.({ behavior: "smooth", block: "start" });
    requestAnimationFrame(() => requestAnimationFrame(scroll));
  };

  if (guillotine) {
    // No head-to-head in guillotine leagues: survival replaces win probability.
    return (
      <main className="page-shell page-shell-app">
        {leagueId ? <PageTabBar family="team" active="matchup" leagueId={leagueId} leagueName={leagueName} /> : null}
        <MatchupHeader week={guillotine.week ?? matchup.week} live={false} leagueName={leagueName} />
        <GuillotineCard data={guillotine} />
      </main>
    );
  }

  if (!ready) {
    const next = matchupNextAction(matchup.reason);
    const deleted = matchup.reason === LEAGUE_DELETED_REASON;
    const onNext = () => {
      if (next.action === "retry") return onRefresh ? onRefresh() : router.refresh();
      if (next.action === "connect" || !leagueId) return router.push("/connect-league");
      return router.push(`/dashboard/${encodeURIComponent(leagueId)}?name=${encodeURIComponent(leagueName)}`);
    };
    return (
      <main className="page-shell page-shell-app">
        {leagueId ? <PageTabBar family="team" active="matchup" leagueId={leagueId} leagueName={leagueName} /> : null}
        <MatchupHeader week={matchup.week} live={false} leagueName={leagueName} />
        {deleted && leagueId ? (
          <>
            <EmptyState title={matchupReasonMessage(matchup.reason, matchup.playoff_bracket, leaguePlatformName(leagueId))} />
            <div className="flex justify-center">
              <RemoveLeagueAction leagueId={leagueId} />
            </div>
          </>
        ) : (
          <EmptyState
            title={matchupReasonMessage(matchup.reason, matchup.playoff_bracket, leaguePlatformName(leagueId))}
            subtitle={next.subtitle}
            actionLabel={matchupActionLabel(next.action)}
            onAction={onNext}
          />
        )}
      </main>
    );
  }

  const mine = matchup.my_team!;
  const opponent = matchup.opponent!;
  const facts = scoreboardFacts(shown);
  const heroView = matchupHeroView({
    myProjected: facts.myProjected,
    opponentProjected: facts.opponentProjected,
    winProbability: facts.myPct != null ? facts.myPct / 100 : null,
    gameState: matchup.game_state,
    bestGain: bestMove?.gain ?? null,
  });
  // "Plan this swap": the same planner Today's Swap opens (a single swap on the real lineup, else the suggested one).
  const planBestSwap = () => {
    if (!bestMove) return;
    const source: LineupView = mine.has_live_data ? "actual" : "suggested";
    if (matchup.best_ball || plannerBase(matchup, source) == null) {
      setTab("moves");
      return;
    }
    setView(source);
    planner.start(source, source === "actual" && bestMove.over?.player_id && bestMove.start.player_id ? { out: bestMove.over.player_id, in: bestMove.start.player_id } : undefined);
    requestAnimationFrame(() => document.querySelector('[data-testid="matchup-lineup"]')?.scrollIntoView?.({ behavior: "smooth", block: "start" }));
  };
  const hero = hasKickedOff(matchup) ? (
    <MatchupHero matchup={shown} leagueId={leagueId} leagueName={leagueName} ageSeconds={ageSeconds} desk={desktop} onOpenLineup={openLineup} />
  ) : (
    <>
      <MatchupSummaryHero hero={heroView} week={matchupWeekTag(matchup.week)} mine={mine} opponent={opponent} leagueId={leagueId} leagueName={leagueName} />
      <WinProbabilityNote matchup={shown} myPct={facts.myPct} />
    </>
  );
  const bestSwap = bestMove ? (
    <BestSwapCard
      swap={matchupSwapView(bestMove, moveSlotLabel(bestMove, mine.real_starters ?? []))}
      moveCount={matchup.suggested_moves?.length ?? 0}
      onPlan={planBestSwap}
      onAllMoves={() => setTab("moves")}
      range={
        <RangeCompare
          rows={rangeDisplayRows(
            [
              { key: "start", label: "Start", range: bestMove.range?.start ?? null },
              { key: "over", label: "Over", range: bestMove.range?.over ?? null },
            ],
            bestMove.range?.lean?.favors ?? null,
          )}
          lean={bestMove.range?.lean ?? null}
          hideCaption
        />
      }
    />
  ) : null;
  const lineup = (
    <>
      <LineupComparison
        matchup={matchup}
        view={view}
        onViewChange={setView}
        leagueId={leagueId}
        planner={leagueId ? planner : undefined}
        ageSeconds={ageSeconds}
      />
      {planner.sheet && planner.plan ? (
        <SwapSheet
          sheet={planner.sheet}
          slot={planner.plan.slots[planner.sheet.index]?.slot ?? ""}
          onPick={planner.pick}
          onClose={planner.closeSheet}
          onRetry={() => void planner.openSlot(planner.sheet!.index)}
        />
      ) : null}
    </>
  );
  const moves = matchup.best_ball ? (
    // Best ball: Sleeper sets both lineups from the highest weekly
    // scorers, so there is no suggested lineup or start/sit call.
    <p className="glass-surface text-sm p-4" style={{ color: "var(--color-text-secondary)" }}>
      {matchup.lineup_advice_message}
    </p>
  ) : (
    <SuggestedMoves matchup={matchup} platform={platform} />
  );
  const unmapped =
    matchup.unmapped_players && matchup.unmapped_players.length > 0 ? (
      <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="unmapped-starters">
        Not matched to a FantasyDesk player, so left out of the lineups and win odds:{" "}
        {matchup.unmapped_players.map((p) => `${p.name} (${p.fantasy_team})`).join(", ")}.
      </p>
    ) : null;

  return (
    <main className="page-shell page-shell-app">
      {leagueId ? <PageTabBar family="team" active="matchup" leagueId={leagueId} leagueName={leagueName} /> : null}
      <MatchupHeader week={matchup.week} live={matchup.game_state === "live"} leagueName={leagueName} tags={false} />
      {matchup.sleeper_data_as_of ? <FreshnessLabel datasets={[]} report={null} leagueAsOf={matchup.sleeper_data_as_of} className="block text-xs" /> : null}
      {refreshFailed && onRefresh ? <RefreshFailedStrip onRetry={onRefresh} /> : null}
      {desktop ? (
        // From 1024: hero + lineup comparison on the left, the live reads (players left, win odds, swing, plays) and the
        // insight modules on the right. Phone keeps the single stack below.
        <div className="matchup-desk" data-testid="matchup-desk">
          <div className="matchup-desk-main">
            {hero}
            {unmapped}
            {bestSwap}
            {lineup}
            <TeamsValues matchup={shown} leagueId={leagueId} leagueName={leagueName} />
            {moves}
          </div>
          <div className="matchup-desk-aside">
            <MatchupDeskAside matchup={shown} leagueId={leagueId} ageSeconds={ageSeconds} />
            <MatchupInsights matchup={shown} platform={platform} />
          </div>
        </div>
      ) : (
        <>
          {hero}
          <SegmentedControl<MatchupTab>
            active={tab}
            options={[
              { key: "compare", label: MATCHUP_COPY.compare },
              { key: "moves", label: MATCHUP_COPY.moves },
              { key: "teams", label: MATCHUP_COPY.teams },
            ]}
            onChange={setTab}
            ariaLabel="Matchup view"
            testId="matchup-tabs"
          />
          <div className="flex flex-col gap-[var(--page-gap)]" data-testid="matchup-grid">
            {tab === "compare" ? (
              <>
                {unmapped}
                {bestSwap}
                <div className="flex flex-col gap-[var(--page-gap)] min-w-0">{lineup}</div>
                <MatchupInsights matchup={shown} platform={platform} />
              </>
            ) : null}
            {tab === "moves" ? moves : null}
            {tab === "teams" ? <TeamsValues matchup={shown} leagueId={leagueId} leagueName={leagueName} /> : null}
          </div>
        </>
      )}
      <MatchupStatus ageSeconds={ageSeconds} onRefresh={onRefresh} refreshing={refreshing} />
      {leagueId ? (
        <NextSteps
          title="Fix a weak spot"
          steps={["waivers", "trade-hub", "my-team"]}
          leagueId={leagueId}
          leagueName={leagueName}
        />
      ) : null}
      <ValuesCredit />
    </main>
  );
}
