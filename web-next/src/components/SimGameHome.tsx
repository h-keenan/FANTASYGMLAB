"use client";

import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SIM_NEGATIVE_TONE } from "@/lib/simTone";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { AccentCard } from "@/components/AccentCard";
import { Button } from "@/components/Button";
import { EmptyState } from "@/components/EmptyState";
import { PositionBadge } from "@/components/PositionBadge";
import { SimAchievementsModule } from "@/components/SimAchievements";
import { SimGlyph } from "@/components/SimGlyph";
import { SimMoreNote } from "@/components/SimMoreNote";
import {
  SimByeCard,
  SimClaimBusyContext,
  SimHotColdCard,
  SimInboxCard,
  SimInjuriesCard,
  SimLeagueMovesCard,
  SimStandingsCard,
  SimWaiverCard,
} from "@/components/SimGameHomeCards";
import { PlayerAvatar } from "@/components/PlayerAvatar";
import { PlayerName } from "@/components/PlayerName";
import { VersusRow, type VersusSide } from "@/components/ui/VersusRow";
import { VERSUS_AVATAR, type VersusLead } from "@/lib/versusRow";
import { SimSectionTitle, SimToneBadge, simToneColor, useSimWide, type SimCtx } from "@/components/SimGameParts";
import { SimSeasonArcBody } from "@/components/SimArcParts";
import { BridgeCard } from "@/components/BridgeCard";
import { SimArcCard, SimCrestTap, SimFeedPreview, SimHomeHero, SimMilestoneCard, SimNameTap, SimThisWeekCard } from "@/components/SimHomeParts";
import { SimScoreCrest } from "@/components/SimTeamIdentity";
import { Sheet } from "@/components/ui/Sheet";
import { ListRow, Surface } from "@/components/ui/kit";
import { simShowsProjections } from "@/lib/simSource";
import { simSidePoints } from "@/lib/simReal";
import { simArcModel, simChecklistChipLabel, simFeedItems, simFeedPreview, simHeroModel, simMilestoneModel, simThisWeekModel } from "@/lib/simHomeView";
import { CompactModule } from "@/components/ui/CompactModule";
import { MatchupHeroCard } from "@/components/ui/MatchupModule";
import { simMatchupCardModel } from "@/lib/matchupModules";
import { simLeagueParts } from "@/lib/simSummaries";
import { useSimAutoSet } from "@/components/useSimAutoSet";
import { ClaimSheet } from "@/components/simLazy";
import { SimRealismBanner } from "@/components/SimRealism";
import { SkeletonCard } from "@/components/Skeleton";
import { simFetchOnce } from "@/lib/simFetchOnce";
import { api } from "@/lib/api";
import {
  simChecklistProgress,
  simChecklistTarget,
  simHomeDynastyLine,
  simChecklistTone,
  simProjText,
  simFmtRecord,
  simHeadshotId,
  simGameDayLabel,
  simRowEdge,
  simSlotLabels,
  simTeamNameMap,
  type SimLeagueResponse,
  type SimGamePlayer,
  type SimHomeMatchup,
  type SimHomeResponse,
  type SimWaiverClaim,
  simGameReasonMessage,
} from "@/lib/simGame";
import type { SimTab } from "@/lib/simGameFlow";
import { SIM_LOAD_ERROR } from "@/lib/simErrorCopy";

/**
 * The game's landing tab: this week's head-to-head, what to do this week,
 * bye-week cover, waiver targets for your holes, your trade inbox, injuries,
 * the standings and playoff picture, hot/cold players and what happened
 * around the league. Everything comes from one read-only call (GET /home);
 * each card links to the tab that handles it. Built from the main app's
 * shared pieces (AccentCard, SectionHeading, ToneBadge, PositionBadge).
 */
export function SimHomeTab({
  ctx,
  setClaims,
  onTab,
  leagueHome,
}: {
  ctx: SimCtx;
  setClaims: (claims: SimWaiverClaim[]) => void;
  onTab: (tab: SimTab) => void;
  /**
   * A shared league's own words for this page (solo passes nothing): when the game plays, the one quiet line under the buttons, and what
   * sits right under the week (Trades and recap, chat, reactions), so the team and its week come first.
   */
  leagueHome?: { playsAt: string; note: string; after: ReactNode };
}) {
  const { gameId } = ctx;
  const [home, setHome] = useState<SimHomeResponse | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [matchupOpen, setMatchupOpen] = useState(false);
  const [arcOpen, setArcOpen] = useState(false);
  const [claiming, setClaiming] = useState<{ player: SimGamePlayer; roster: SimGamePlayer[] } | null>(null);
  const teamId = ctx.game.you?.team_id;
  const wide = useSimWide();

  useEffect(() => {
    let cancelled = false;
    api
      .getSimHome(gameId)
      .then((body) => {
        if (cancelled) return;
        if (body.reason) setFailed(body.message || simGameReasonMessage(body.reason, body));
        else {
          setFailed(null);
          // A card the server could not build comes back null with its name in `errors`: hide it, keep the page.
          setHome({ ...body, standings: body.standings ?? undefined, league: body.league ?? undefined, hot_cold: body.hot_cold ?? undefined });
        }
      })
      .catch((error: unknown) => {
        const status = (error as { status?: number } | null)?.status ?? 0;
        if (!cancelled) setFailed(status >= 500 ? "The server hit a problem building Home. Your other tabs still work. Try again in a moment." : "Check your connection and try again.");
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, ctx.tick, attempt]);

  // The league read feeds the "Around the league" preview (upsets, trades, streaks). Best effort: Home never waits on it.
  const [league, setLeague] = useState<SimLeagueResponse | null>(null);
  useEffect(() => {
    let cancelled = false;
    simFetchOnce(`league:${gameId}:${ctx.tick}`, () => Promise.resolve(api.getSimLeague(gameId)))
      .then((body) => {
        if (!cancelled && body && !body.reason) setLeague(body);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [gameId, ctx.tick]);
  const leagueNames = useMemo(() => simTeamNameMap(league?.teams), [league?.teams]);

  // Auto-set best lineup (shared hook): names the swap in a toast; the matchup card refreshes in place.
  const auto = useSimAutoSet(ctx, (applied) =>
    setHome((prev) =>
      prev?.matchup
        ? { ...prev, matchup: { ...prev.matchup, you_projection: applied.projected_total ?? prev.matchup.you_projection, rows: prev.matchup.rows.map((row, i) => ({ ...row, you: applied.slots?.[i]?.player ?? row.you })) } }
        : prev,
    ),
  );

  const claimLoading = useRef(false);
  const [claimBusyId, setClaimBusyId] = useState<string | null>(null);
  async function claim(player: SimGamePlayer) {
    if (claimLoading.current) return;
    let roster: SimGamePlayer[] = [];
    if (teamId) {
      claimLoading.current = true;
      setClaimBusyId(player.id);
      try {
        roster = (await api.getSimGameTeam(gameId, teamId)).players ?? [];
      } catch {
        // A failed roster read is never an empty roster (that would claim with nobody to drop): stop here and let them click Claim again.
        ctx.notify("Your roster did not load, so the claim is on hold. Click Claim to try again.", SIM_NEGATIVE_TONE);
        return;
      } finally {
        claimLoading.current = false;
        setClaimBusyId(null);
      }
    }
    setClaiming({ player, roster });
  }

  if (failed && !home) {
    return (
      <>
        <EmptyState title={SIM_LOAD_ERROR.home} subtitle={failed} actionLabel="Try again" onAction={() => { setFailed(null); setAttempt((n) => n + 1); }} />
        {leagueHome?.after}
      </>
    );
  }
  if (!home) {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <span className="sr-only" role="status">Loading your home screen</span>
        <SkeletonCard lines={6} />
        <SkeletonCard lines={4} />
        {leagueHome?.after}
      </div>
    );
  }

  const names = { ...leagueNames, ...Object.fromEntries((home.standings?.rows ?? []).map((r) => [r.team_id, r.name])) };
  // A re-read that failed (after the week moved on, say) keeps the last Home on screen and says so, with Retry.
  const staleStrip = failed ? <RefreshFailedStrip testId="sim-home-refresh-failed" onRetry={() => { setFailed(null); setAttempt((n) => n + 1); }} /> : null;
  const sheet = claiming ? (
    <ClaimSheet ctx={ctx} player={claiming.player} roster={claiming.roster} onClose={() => setClaiming(null)} onClaimed={(next) => { setClaims(next); ctx.bump(); }} />
  ) : null;

  const youName = ctx.game.you?.name ?? "Your team";
  const hero = simHeroModel({ name: youName, teamId: ctx.game.you?.team_id, home, week: home.week ?? home.matchup?.week ?? ctx.game.week, regularWeeks: ctx.game.settings.regular_weeks, fallbackRecord: ctx.game.you });
  const thisWeek = simThisWeekModel(home, 4, simShowsProjections(ctx.caps));
  const feed = simFeedPreview(simFeedItems({ league, names, youId: teamId, injuries: home.injuries, week: home.week ?? null }));
  const arc = simArcModel(home, ctx.game.settings.playoff_teams);
  const milestone = simMilestoneModel(home.achievements);

  const heroNode = <SimHomeHero model={hero} onOpen={() => onTab("team")} />;
  const weekNode = thisWeek ? (
    <>
      <SimThisWeekCard model={thisWeek} youName={youName} youId={ctx.game.you?.team_id} onOpenPlayer={ctx.openPlayer} onSetLineup={() => onTab("team")} onMatchup={() => setMatchupOpen(true)} playsAt={leagueHome?.playsAt} note={leagueHome?.note} />
      {home.matchup && !home.matchup.bye ? (
        <Sheet open={matchupOpen} onClose={() => setMatchupOpen(false)} title={`Week ${home.matchup.week} matchup`} size="lg">
          <SimMatchupCard ctx={ctx} matchup={home.matchup} onTab={onTab} />
        </Sheet>
      ) : null}
    </>
  ) : null;
  // A league whose week card has no game to time (a bye, no matchup read) still says when it plays and what happens if you are away.
  const weekDrawsGame = Boolean(thisWeek && !thisWeek.bye && thisWeek.opponentName);
  const leagueNode = leagueHome ? (
    <>
      {weekDrawsGame || !(leagueHome.playsAt || leagueHome.note) ? null : (
        <div className="flex flex-col gap-1 text-sm" style={{ color: "var(--color-text-secondary)" }} data-testid="sim-league-week-line">
          {leagueHome.playsAt ? <p>{leagueHome.playsAt}</p> : null}
          {leagueHome.note ? <p>{leagueHome.note}</p> : null}
        </div>
      )}
      {leagueHome.after}
    </>
  ) : null;
  const feedNode = <SimFeedPreview items={feed} names={names} onOpenPlayer={ctx.openPlayer} onOpenTeam={ctx.openTeam} onFull={() => onTab("league")} />;
  const arcNode = arc ? <SimArcCard model={arc} arc={home.arc} onOpen={() => (home.arc ? setArcOpen(true) : onTab("league"))} /> : null;
  const arcSheet = home.arc ? (
    <Sheet open={arcOpen} onClose={() => setArcOpen(false)} title={`Season arc · Week ${Math.max(1, (home.arc.week ?? 1) - 1)} of ${home.arc.regular_weeks}`} size="lg">
      <SimSeasonArcBody arc={home.arc} youName={youName} youId={teamId} onOpenPlayer={ctx.openPlayer} />
    </Sheet>
  ) : null;
  const milestoneNode = milestone ? <SimMilestoneCard model={milestone} /> : null;
  const bridgeNode = <BridgeCard game={{ phase: ctx.game.phase, week: home.week ?? ctx.game.week }} />;
  const todoNode = <SimChecklistCard home={home} onTab={onTab} onAuto={home.matchup && !home.matchup.bye ? auto.run : undefined} autoBusy={auto.busy} optimal={auto.optimal} />;

  // Phones: one scrolling column. The identity hero and this week's game first, then the league story, the arc and the
  // milestone, then every working module as one compact row (to-do, trade inbox, waivers, bye cover, injuries, achievements,
  // league). Desktop keeps one two-column page: identity + game on the left, the league story + arc on the right.
  // A shared league draws this inside its own two columns (the league's side column is the second): the page is one column from 1440px, and the cards a league has no use for are left out.
  const inLeague = ctx.caps.kind === "league";
  if (!wide) {
    return (
      <SimClaimBusyContext.Provider value={claimBusyId}>
      <div className="flex flex-col gap-3" data-testid="sim-home">
        {staleStrip}
        {inLeague ? null : <SimRealismBanner ctx={ctx} />}
        {heroNode}
        {weekNode}
        {leagueNode}
        {feedNode}
        {arcNode}
        {milestoneNode}
        {bridgeNode}
        {todoNode}
        <SimReservesStrip home={home} onTab={onTab} />
        {inLeague ? null : <SimInboxCard ctx={ctx} inbox={home.inbox} onTab={onTab} />}
        <SimWaiverCard ctx={ctx} suggestions={home.waiver_suggestions ?? []} onClaim={claim} onTab={onTab} />
        <SimByeCard ctx={ctx} alerts={home.bye_alerts ?? []} onTab={onTab} onClaim={claim} />
        <SimInjuriesCard ctx={ctx} injuries={home.injuries ?? []} />
        {inLeague ? null : <SimAchievementsModule payload={home.achievements} seasonNo={ctx.game.dynasty?.season_no ?? 1} />}
        <CompactModule id="home.league" testId="home-league-section" title="League" parts={simLeagueParts(home.standings, home.league?.recent.length ?? 0, home.hot_cold ? { hot: home.hot_cold.hot.length, cold: home.hot_cold.cold.length } : undefined)}>
          <div className="flex flex-col gap-3">
            {inLeague ? null : <SimStandingsCard ctx={ctx} standings={home.standings} onTab={onTab} />}
            <SimHotColdCard ctx={ctx} hotCold={home.hot_cold} onClaim={claim} />
            <SimLeagueMovesCard ctx={ctx} league={home.league} names={names} onTab={onTab} />
          </div>
        </CompactModule>
        {sheet}
        {arcSheet}
      </div>
      </SimClaimBusyContext.Provider>
    );
  }
  return (
    <SimClaimBusyContext.Provider value={claimBusyId}>
    <div className={`flex flex-col gap-4 ${inLeague ? "lg:max-[1439px]:grid lg:max-[1439px]:grid-cols-2 lg:max-[1439px]:items-start" : "lg:grid lg:grid-cols-2 lg:items-start"}`} data-testid="sim-home">
      <div className="flex flex-col gap-4">
        {staleStrip}
        {inLeague ? null : <SimRealismBanner ctx={ctx} />}
        {heroNode}
        {weekNode}
        {leagueNode}
        {milestoneNode}
        {bridgeNode}
        {todoNode}
        <SimReservesStrip home={home} onTab={onTab} />
        <SimInjuriesCard ctx={ctx} injuries={home.injuries ?? []} />
        {inLeague ? null : <SimStandingsCard ctx={ctx} standings={home.standings} onTab={onTab} />}
        <SimHotColdCard ctx={ctx} hotCold={home.hot_cold} onClaim={claim} />
      </div>
      <div className="flex flex-col gap-4">
        {feedNode}
        {arcNode}
        <SimByeCard ctx={ctx} alerts={home.bye_alerts ?? []} onTab={onTab} onClaim={claim} />
        <SimWaiverCard ctx={ctx} suggestions={home.waiver_suggestions ?? []} onClaim={claim} onTab={onTab} />
        {inLeague ? null : <SimInboxCard ctx={ctx} inbox={home.inbox} onTab={onTab} />}
        {inLeague ? null : <SimAchievementsModule payload={home.achievements} seasonNo={ctx.game.dynasty?.season_no ?? 1} />}
        <SimLeagueMovesCard ctx={ctx} league={home.league} names={names} onTab={onTab} />
      </div>
      {sheet}
      {arcSheet}
    </div>
    </SimClaimBusyContext.Provider>
  );
}

function SimMatchupCard({ ctx, matchup, onTab }: { ctx: SimCtx; matchup: SimHomeMatchup; onTab: (tab: SimTab) => void }) {
  const opp = matchup.opponent;
  const week = matchup.week;
  if (matchup.bye || !opp) {
    return (
      <AccentCard accent="var(--color-warning)" as="section">
        <SimSectionTitle glyph="bye" tone="warning">Week {week} bye</SimSectionTitle>
        <SimMoreNote className="text-sm">You do not play this week. Use it to work the wire and your trades.</SimMoreNote>
      </AccentCard>
    );
  }
  // A missing win chance stays missing (no bar, no percentage), never a made-up 50%.
  const prob = matchup.win_prob ?? null;
  // A missing projection stays missing (shown as a dash), never a made-up 0.0.
  const youProj = matchup.you_projection ?? null;
  const oppProj = matchup.opp_projection ?? null;
  const labels = simSlotLabels(matchup.rows);
  const flagged = (matchup.you_flagged ?? 0) + (matchup.opp_flagged ?? 0);
  return <MatchupBody ctx={ctx} matchup={matchup} onTab={onTab} prob={prob} youProj={youProj} oppProj={oppProj} labels={labels} flagged={flagged} />;
}

function MatchupBody({ ctx, matchup, onTab, prob, youProj, oppProj, labels, flagged }: { ctx: SimCtx; matchup: SimHomeMatchup; onTab: (tab: SimTab) => void; prob: number | null; youProj: number | null; oppProj: number | null; labels: string[]; flagged: number }) {
  const opp = matchup.opponent!;
  const [showLineups, setShowLineups] = useState<boolean | null>(null);
  const lineupsOpen = showLineups ?? true;
  const cardModel = simMatchupCardModel({
    week: matchup.week,
    playoff: matchup.kind === "playoff",
    opponentName: opp.name,
    youName: "You",
    youProjection: youProj,
    oppProjection: oppProj,
    winProb: prob,
    projections: simShowsProjections(ctx.caps),
    rows: matchup.rows,
  });
  return (
    <MatchupHeroCard
      model={cardModel}
      sides={{
        mine: { name: "You", record: matchup.you_record ? simFmtRecord(matchup.you_record) : null, crest: (size) => <SimScoreCrest name={ctx.game.you?.name ?? "Your team"} seat={ctx.game.you?.team_id} size={size} /> },
        theirs: {
          name: opp.name,
          record: opp.record ? simFmtRecord(opp.record) : null,
          crest: (size) => <SimCrestTap teamId={opp.team_id} name={opp.name} size={size} />,
          wrapName: (content) => <SimNameTap teamId={opp.team_id} name={opp.name} end>{content}</SimNameTap>,
        },
      }}
      bare
      testId="sim-matchup-hero"
      onOpenPlayer={(p) => {
        const hit = matchup.rows.flatMap((r) => [r.you, r.opp]).find((pl) => pl && pl.name === p.name);
        if (hit) ctx.openPlayer(hit);
      }}
      action={<Button fullWidth onClick={() => onTab("team")}>Set lineup</Button>}
    >
      {opp.persona.label ? <p className="m-0 text-xs" style={{ color: "var(--color-text-muted)" }} data-testid="sim-matchup-records">{opp.persona.label}</p> : null}

      <Button variant="ghost" aria-expanded={lineupsOpen} aria-controls="sim-matchup-lineups" onClick={() => setShowLineups(!lineupsOpen)}>
        {lineupsOpen ? "Hide lineups" : `Show lineups (${matchup.rows.length} slots${flagged > 0 ? `, ${flagged} out or on bye` : ""})`}
      </Button>
      {lineupsOpen ? (
        <div id="sim-matchup-lineups" className="flex flex-col gap-2">
          <ol className="m-0 flex list-none flex-col p-0" aria-label="Lineups head to head">
            {matchup.rows.map((row, index) => {
              const edge = simRowEdge(row);
              const projections = simShowsProjections(ctx.caps);
              return (
                <VersusRow
                  key={`${row.slot}-${index}`}
                  slot={labels[index]}
                  first={index === 0}
                  centerLabel={`${labels[index]} slot`}
                  position={<PositionBadge position={row.slot} label={labels[index]} />}
                  close={projections && edge === "even" && row.you != null && row.opp != null}
                  mine={simVersusSide(row.you, edge === "you" ? "win" : edge === "opp" ? "lose" : "even", false, ctx)}
                  theirs={simVersusSide(row.opp, edge === "opp" ? "win" : edge === "you" ? "lose" : "even", true, ctx, row.opp_hidden === true)}
                />
              );
            })}
          </ol>
          <SimMoreNote className="text-xs">{simShowsProjections(ctx.caps) ? "Their lineup is what their manager will start. Projections update when injuries or byes change." : "A player on their side shows once his own game has started. Points are provisional until the week settles."}</SimMoreNote>
        </div>
      ) : null}
    </MatchupHeroCard>
  );
}

/** One side of a Fantasy Sim matchup row as the shared VersusRow draws it: face, projection (or points), name, status. */
function simVersusSide(player: SimGamePlayer | null, lead: VersusLead, end: boolean, ctx: SimCtx, hidden = false): VersusSide | null {
  if (!player) {
    return { avatar: null, score: null, lead, name: null, empty: <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{hidden ? "Shows at kickoff" : "Empty"}</span> };
  }
  const unavailable = player.status === "out" || player.status === "bye";
  return {
    avatar: <PlayerAvatar playerId={simHeadshotId(player)} name={player.name} position={player.pos} team={player.team} size={VERSUS_AVATAR} />,
    score: simShowsProjections(ctx.caps) ? simProjText(player) : simSidePoints(player),
    lead: unavailable ? "lose" : lead,
    name: <PlayerName name={player.name} className="text-label" style={{ textDecoration: player.status === "out" ? "line-through" : undefined }} />,
    small: player.status === "out" ? <SimToneBadge label="Out" tone="danger" /> : player.status === "bye" ? <SimToneBadge label="Bye" tone="warning" /> : simGameDayLabel(player) ? <SimToneBadge label={simGameDayLabel(player)!} tone={simGameDayLabel(player) === "Doubtful" ? "danger" : "warning"} /> : <span className="break-words">{player.team ?? "FA"}</span>,
    wrap: (content, cls) => (
      <button type="button" className={`${cls} ${end ? "" : "text-left"}`} style={{ color: "inherit" }} onClick={() => ctx.openPlayer(player)}>
        {content}
        <span className="sr-only">{`${player.name}. Open player details`}</span>
      </button>
    ),
  };
}

/** One tappable line for dynasty / IR games (season, picks, IR and taxi use); nothing in redraft. */
function SimReservesStrip({ home, onTab }: { home: SimHomeResponse; onTab: (tab: SimTab) => void }) {
  const line = simHomeDynastyLine(home);
  if (!line) return null;
  return (
    <Surface padding="none" testId="home-reserves-strip">
      <ListRow title={line} onPress={() => onTab("team")} ariaLabel={`${line}. Open Team`} divider={false} />
    </Surface>
  );
}

function SimChecklistCard({ home, onTab, onAuto, autoBusy = false, optimal = false }: { home: SimHomeResponse; onTab: (tab: SimTab) => void; onAuto?: () => void; autoBusy?: boolean; optimal?: boolean }) {
  const items = home.checklist ?? [];
  const wide = useSimWide();
  const { done, total } = simChecklistProgress(items);
  const allDone = total > 0 && done === total;
  const nextItem = items.find((item) => !item.done);
  return (
    // One compact row (progress chip is cyan until it is all done, then green); the steps and Auto-set open inline.
    <CompactModule
      id="home.todo"
      testId="sim-checklist"
      title="What to do this week"
      label="What to do this week"
      icon="today"
      tone={allDone ? "success" : "accent"}
      value={`${done}/${total}`}
      valueTone={allDone ? "success" : "accent"}
      parts={[{ key: "next", text: nextItem ? nextItem.label : "All set for this week", strong: true }, nextItem?.detail ? { key: "detail", text: nextItem.detail } : null]}
      defaultOpen={wide}
    >
      <div className="flex flex-col gap-3">
        <div className="h-1.5 w-full overflow-hidden" style={{ borderRadius: "var(--radius-pill)", background: "var(--color-surface-muted)" }} aria-hidden="true">
          <div className="h-full" style={{ width: total ? `${(done / total) * 100}%` : 0, background: allDone ? "var(--color-success)" : "var(--color-accent)" }} />
        </div>
        {onAuto ? (
          <Button variant="secondary" size="sm" loading={autoBusy} disabled={optimal} onClick={onAuto} data-testid="auto-lineup">
            <SimGlyph name={optimal ? "check" : "checklist"} size={16} />
            <span className="ml-2">{optimal ? "Lineup is optimal" : "Auto-set best lineup"}</span>
          </Button>
        ) : null}
        <ul className="flex flex-col" aria-label="This week's checklist">
          {items.map((item) => {
            const tone = simChecklistTone(item.severity);
            const color = simToneColor(tone);
            const target = simChecklistTarget(item);
            return (
              <li key={item.id}>
                <ListRow
                  avatar={
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center"
                      style={{ borderRadius: "50%", color: item.done ? "var(--color-on-accent)" : color, background: item.done ? "var(--color-success)" : `color-mix(in srgb, ${color} 16%, transparent)` }}
                    >
                      <SimGlyph name={item.done ? "check" : item.severity === "accent" ? "trade" : "alert"} size={16} />
                    </span>
                  }
                  title={item.label}
                  subtitle={item.done ? undefined : item.detail}
                  trailing={<SimToneBadge label={simChecklistChipLabel(item)} tone={item.done ? "success" : tone} />}
                  onPress={target ? () => onTab(target as SimTab) : undefined}
                  chevron={Boolean(target)}
                />
              </li>
            );
          })}
        </ul>
      </div>
    </CompactModule>
  );
}
