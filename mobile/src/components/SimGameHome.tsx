import { SimAchievementsModule } from './SimAchievements';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AccentCard from './AccentCard';
import HoldWhileClosing from './HoldWhileClosing';
import AppText from './AppText';
import Button from './Button';
import ErrorState from './ErrorState';
import PositionBadge from './PositionBadge';
import SimGlyph from './SimGlyph';
import { SimMoreNote } from './SimMoreNote';
import { MatchupHeroCard } from './MatchupModule';
import { simMatchupCardModel } from '../lib/matchupModules';
import { SimSeasonArcBody } from './SimArcParts';
import { SimArcCard, SimCrestTap, SimFeedPreview, SimHomeHero, SimMilestoneCard, SimNameTap, SimThisWeekCard } from './SimHomeParts';
import { SimScoreCrest } from './SimTeamIdentity';
import VersusRow, { type VersusSide } from './VersusRow';
import PlayerAvatar from './PlayerAvatar';
import PlayerName from './PlayerName';
import { VERSUS_AVATAR, type VersusLead } from '../lib/versusRow';
import { simShowsProjections } from '../lib/simSource';
import { simSidePoints } from '../lib/simReal';
import { simArcModel, simChecklistChipLabel, simFeedItems, simFeedPreview, simHeroModel, simMilestoneModel, simThisWeekModel } from '../lib/simHomeView';
import CompactModule from './CompactModule';
import ListRow from './ListRow';
import { Surface } from './kit';
import BridgeCard from './BridgeCard';
import { simLeagueParts } from '../lib/simSummaries';
import { SkeletonCard } from './Skeleton';
import {
  SimByeCard,
  SimHotColdCard,
  SimInboxCard,
  SimInjuriesCard,
  SimLeagueMovesCard,
  SimStandingsCard,
  SimClaimBusyContext,
  SimWaiverCard,
} from './SimGameHomeCards';
import { SimSectionTitle, SimSheet, SimTeamLink, SimToneBadge, createSimStyles, simToneColor, type SimCtx } from './SimGameParts';
import { ClaimSheet } from './SimGameTeam';
import { SimRealismBanner } from './SimRealism';
import { useSimAutoSet } from './useSimAutoSet';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { simFetchOnce } from '../lib/simFetchOnce';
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
  simTeamNameMap,
  type SimLeagueResponse,
  simSlotLabels,
  type SimGamePlayer,
  type SimHomeMatchup,
  type SimHomeResponse,
  type SimWaiverClaim,
  simGameReasonMessage,
} from '../lib/simGame';
import type { SimTab } from '../lib/simGameFlow';
import { radii, spacing, type ThemeColors, FS } from '../theme';
import { SIM_LOAD_ERROR } from '../lib/simErrorCopy';
import RefreshFailedStrip from './RefreshFailedStrip';

/**
 * The game's landing tab: this week's head-to-head, what to do this week,
 * bye-week cover, waiver targets for your holes, your trade inbox, injuries,
 * the standings and playoff picture, hot/cold players and what happened
 * around the league. One read-only call (GET /home); each card links to the
 * tab that handles it. Mirrors web-next's SimHomeTab.
 */
export function SimHomeTab({ ctx, setClaims, onTab, leagueHome }: {
  ctx: SimCtx;
  setClaims: (claims: SimWaiverClaim[]) => void;
  onTab: (tab: SimTab) => void;
  /**
   * A shared league's own words for this page (solo passes nothing): when the game plays, the one quiet line under the buttons, and what sits
   * right under the week (Trades and recap, chat, reactions), so the team and its week come first.
   */
  leagueHome?: { playsAt: string; note: string; after: React.ReactNode };
}) {
  const { gameId } = ctx;
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [home, setHome] = useState<SimHomeResponse | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [matchupOpen, setMatchupOpen] = useState(false);
  const [arcOpen, setArcOpen] = useState(false);
  const [claiming, setClaiming] = useState<{ player: SimGamePlayer; roster: SimGamePlayer[] } | null>(null);
  const teamId = ctx.game.you?.team_id;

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
        // A failed roster read is never an empty roster (that would claim with nobody to drop): stop here and let them tap Claim again.
        ctx.notify('Your roster did not load, so the claim is on hold. Tap Claim to try again.', 'danger');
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
        <ErrorState
          title={SIM_LOAD_ERROR.home}
          message={failed}
          onRetry={() => {
            setFailed(null);
            setAttempt((n) => n + 1);
          }}
        />
        {leagueHome?.after}
      </>
    );
  }
  if (!home) {
    return (
      <>
        <SkeletonCard rows={6} />
        {leagueHome?.after}
      </>
    );
  }

  const names = { ...leagueNames, ...Object.fromEntries((home.standings?.rows ?? []).map((r) => [r.team_id, r.name])) };
  const youName = ctx.game.you?.name ?? 'Your team';
  const hero = simHeroModel({ name: youName, teamId: ctx.game.you?.team_id, home, week: home.week ?? home.matchup?.week ?? ctx.game.week, regularWeeks: ctx.game.settings.regular_weeks, fallbackRecord: ctx.game.you });
  const thisWeek = simThisWeekModel(home, 4, simShowsProjections(ctx.caps));
  const feed = simFeedPreview(simFeedItems({ league, names, youId: teamId, injuries: home.injuries, week: home.week ?? null }));
  const arc = simArcModel(home, ctx.game.settings.playoff_teams);
  const milestone = simMilestoneModel(home.achievements);
  // A shared league has no AI trade inbox, no achievements and its own standings: those cards are left out.
  const inLeague = ctx.caps.kind === 'league';
  return (
    <SimClaimBusyContext.Provider value={claimBusyId}>
    <View style={common.stack} testID="sim-home">
      {/* A re-read that failed (after the week moved on, say) keeps the last Home on screen and says so, with Retry. */}
      {failed ? (
        <RefreshFailedStrip
          testID="sim-home-refresh-failed"
          onRetry={() => {
            setFailed(null);
            setAttempt((n) => n + 1);
          }}
        />
      ) : null}
      {inLeague ? null : <SimRealismBanner ctx={ctx} />}
      <SimHomeHero model={hero} onOpen={() => onTab('team')} />
      {thisWeek ? <SimThisWeekCard model={thisWeek} youName={youName} youId={ctx.game.you?.team_id} onOpenPlayer={ctx.openPlayer} onSetLineup={() => onTab('team')} onMatchup={() => setMatchupOpen(true)} playsAt={leagueHome?.playsAt} note={leagueHome?.note} /> : null}
      <HoldWhileClosing>
        {matchupOpen && home.matchup && !home.matchup.bye ? (
          <SimSheet title={`Week ${home.matchup.week} matchup`} onClose={() => setMatchupOpen(false)}>
            <SimMatchupCard ctx={ctx} matchup={home.matchup} onTab={onTab} />
          </SimSheet>
        ) : null}
      </HoldWhileClosing>
      {/* A league whose week card has no game to time (a bye, no matchup read) still says when it plays and what happens if you are away. */}
      {leagueHome && !(thisWeek && !thisWeek.bye && thisWeek.opponentName) && (leagueHome.playsAt || leagueHome.note) ? (
        <View style={common.tight} testID="sim-league-week-line">
          {leagueHome.playsAt ? <AppText style={common.muted}>{leagueHome.playsAt}</AppText> : null}
          {leagueHome.note ? <AppText style={common.muted}>{leagueHome.note}</AppText> : null}
        </View>
      ) : null}
      {leagueHome?.after}
      <SimFeedPreview items={feed} names={names} onOpenPlayer={ctx.openPlayer} onOpenTeam={ctx.openTeam} onFull={() => onTab('league')} />
      {arc ? <SimArcCard model={arc} arc={home.arc} onOpen={() => (home.arc ? setArcOpen(true) : onTab('league'))} /> : null}
      <HoldWhileClosing>
        {arcOpen && home.arc ? (
          <SimSheet title={`Season arc · Week ${Math.max(1, (home.arc.week ?? 1) - 1)} of ${home.arc.regular_weeks}`} onClose={() => setArcOpen(false)}>
            <SimSeasonArcBody arc={home.arc} youName={youName} youId={teamId} onOpenPlayer={ctx.openPlayer} />
          </SimSheet>
        ) : null}
      </HoldWhileClosing>
      {milestone ? <SimMilestoneCard model={milestone} /> : null}
      <BridgeCard game={{ phase: ctx.game.phase, week: home.week ?? ctx.game.week }} />
      <SimChecklistCard home={home} onTab={onTab} onAuto={home.matchup && !home.matchup.bye ? auto.run : undefined} autoBusy={auto.busy} optimal={auto.optimal} />
      <SimReservesStrip home={home} onTab={onTab} />
      {inLeague ? null : <SimInboxCard ctx={ctx} inbox={home.inbox} onTab={onTab} />}
      <SimWaiverCard ctx={ctx} suggestions={home.waiver_suggestions ?? []} onClaim={claim} onTab={onTab} />
      <SimByeCard ctx={ctx} alerts={home.bye_alerts ?? []} onTab={onTab} onClaim={claim} />
      <SimInjuriesCard ctx={ctx} injuries={home.injuries ?? []} />
      {inLeague ? null : <SimAchievementsModule payload={home.achievements} seasonNo={ctx.game.dynasty?.season_no ?? 1} />}
      {/* One scroll: the old "This week | League" tabs are gone; the league cards sit in a collapsed section. */}
      <CompactModule id="home.league" title="League" testID="home-league-section" parts={simLeagueParts(home.standings, home.league?.recent.length ?? 0, home.hot_cold ? { hot: home.hot_cold.hot.length, cold: home.hot_cold.cold.length } : undefined)}>
        {inLeague ? null : <SimStandingsCard ctx={ctx} standings={home.standings} onTab={onTab} />}
        <SimHotColdCard ctx={ctx} hotCold={home.hot_cold} onClaim={claim} />
        <SimLeagueMovesCard ctx={ctx} league={home.league} names={names} onTab={onTab} />
      </CompactModule>
      <HoldWhileClosing>
      {claiming ? (
        <ClaimSheet
          ctx={ctx}
          player={claiming.player}
          roster={claiming.roster}
          onClose={() => setClaiming(null)}
          onClaimed={(next) => {
            setClaims(next);
            ctx.bump();
          }}
        />
      ) : null}
      </HoldWhileClosing>
    </View>
    </SimClaimBusyContext.Provider>
  );
}

function SimMatchupCard({ ctx, matchup, onTab }: { ctx: SimCtx; matchup: SimHomeMatchup; onTab: (tab: SimTab) => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const opp = matchup.opponent;
  const [showLineups, setShowLineups] = useState(true);
  if (matchup.bye || !opp) {
    return (
      <AccentCard accent={colors.warning}>
        <SimSectionTitle glyph="bye" tone="warning" title={`Week ${matchup.week} bye`} />
        <SimMoreNote>You do not play this week. Use it to work the wire and your trades.</SimMoreNote>
      </AccentCard>
    );
  }
  // A missing win chance or projection stays missing (no bar, no score), never a made-up 50% or 0.0.
  const prob = matchup.win_prob ?? null;
  const youProj = matchup.you_projection ?? null;
  const oppProj = matchup.opp_projection ?? null;
  const labels = simSlotLabels(matchup.rows);
  const flagged = (matchup.you_flagged ?? 0) + (matchup.opp_flagged ?? 0);
  const lineupsOpen = showLineups;
  const cardModel = simMatchupCardModel({
    week: matchup.week,
    playoff: matchup.kind === 'playoff',
    opponentName: opp.name,
    youName: 'You',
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
        mine: { name: 'You', record: matchup.you_record ? simFmtRecord(matchup.you_record) : null, crest: (size) => <SimScoreCrest name={ctx.game.you?.name ?? 'Your team'} seat={ctx.game.you?.team_id} size={size} /> },
        theirs: {
          name: opp.name,
          record: opp.record ? simFmtRecord(opp.record) : null,
          crest: (size) => <SimCrestTap teamId={opp.team_id} name={opp.name} size={size} />,
          wrapName: (content) => <SimNameTap teamId={opp.team_id} name={opp.name}>{content}</SimNameTap>,
        },
      }}
      bare
      testID="sim-matchup-hero"
      onOpenPlayer={(p) => {
        const hit = matchup.rows.flatMap((r) => [r.you, r.opp]).find((pl) => pl && pl.name === p.name);
        if (hit) ctx.openPlayer(hit);
      }}
      action={<Button label="Set lineup" onPress={() => onTab('team')} />}
    >
      {opp.persona.label ? <AppText style={common.muted} testID="sim-matchup-records">{opp.persona.label}</AppText> : null}

      <Button
        label={lineupsOpen ? 'Hide lineups' : `Show lineups (${matchup.rows.length} slots${flagged > 0 ? `, ${flagged} out or on bye` : ''})`}
        variant="ghost"
        expanded={lineupsOpen}
        onPress={() => setShowLineups(!lineupsOpen)}
        style={{ alignSelf: 'flex-start' }}
      />
      {lineupsOpen ? (
        <View style={common.tight}>
      <View accessibilityLabel="Lineups head to head">
          {matchup.rows.map((row, index) => {
            const edge = simRowEdge(row);
            const projections = simShowsProjections(ctx.caps);
            return (
              <VersusRow
                key={`${row.slot}-${index}`}
                first={index === 0}
                centerLabel={`${labels[index]} slot`}
                position={<PositionBadge position={row.slot} label={labels[index]} />}
                close={projections && edge === 'even' && row.you != null && row.opp != null}
                mine={simVersusSide(row.you, edge === 'you' ? 'win' : edge === 'opp' ? 'lose' : 'even', ctx)}
                theirs={simVersusSide(row.opp, edge === 'opp' ? 'win' : edge === 'you' ? 'lose' : 'even', ctx, row.opp_hidden === true)}
              />
            );
          })}
        </View>
        <SimMoreNote>{simShowsProjections(ctx.caps) ? 'Their lineup is what their manager will start. Projections update when injuries or byes change.' : 'A player on their side shows once his own game has started. Points are provisional until the week settles.'}</SimMoreNote>
        </View>
      ) : null}
    </MatchupHeroCard>
  );
}

function SimEmptySide({ hidden }: { hidden: boolean }) {
  const { colors } = useThemeMode();
  return <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }}>{hidden ? 'Shows at kickoff' : 'Empty'}</AppText>;
}

/** One side of a Fantasy Sim matchup row as the shared VersusRow draws it: face, projection (or points), name, status. */
function simVersusSide(player: SimGamePlayer | null, lead: VersusLead, ctx: SimCtx, hidden = false): VersusSide | null {
  if (!player) {
    return { avatar: null, score: null, lead, name: null, empty: <SimEmptySide hidden={hidden} /> };
  }
  const unavailable = player.status === 'out' || player.status === 'bye';
  return {
    avatar: <PlayerAvatar playerId={simHeadshotId(player)} name={player.name} position={player.pos} team={player.team} size={VERSUS_AVATAR} />,
    score: simShowsProjections(ctx.caps) ? simProjText(player) : simSidePoints(player),
    lead: unavailable ? 'lose' : lead,
    name: <PlayerName name={player.name} />,
    small: player.status === 'out' ? <SimToneBadge label="Out" tone="danger" /> : player.status === 'bye' ? <SimToneBadge label="Bye" tone="warning" /> : simGameDayLabel(player) ? <SimToneBadge label={simGameDayLabel(player)!} tone={simGameDayLabel(player) === 'Doubtful' ? 'danger' : 'warning'} /> : <AppText style={{ fontSize: FS.caption }}>{player.team ?? 'FA'}</AppText>,
    wrap: (content) => (
      <Pressable onPress={() => ctx.openPlayer(player)} accessibilityRole="button" accessibilityLabel={`${player.name}. Open player details`}>
        {content}
      </Pressable>
    ),
  };
}

/** One tappable line for dynasty / IR games (season, picks, IR and taxi use); nothing in redraft. */
function SimReservesStrip({ home, onTab }: { home: SimHomeResponse; onTab: (tab: SimTab) => void }) {
  const line = simHomeDynastyLine(home);
  if (!line) return null;
  return (
    <Surface open padding="none" testID="home-reserves-strip">
      <ListRow title={line} onPress={() => onTab('team')} accessibilityLabel={`${line}. Open Team`} divider={false} />
    </Surface>
  );
}

function SimChecklistCard({ home, onTab, onAuto, autoBusy = false, optimal = false }: { home: SimHomeResponse; onTab: (tab: SimTab) => void; onAuto?: () => void; autoBusy?: boolean; optimal?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const items = home.checklist ?? [];
  const { done, total } = simChecklistProgress(items);
  const allDone = total > 0 && done === total;
  const nextItem = items.find((item) => !item.done);
  // Progress is cyan (action) until it is all done, then green: the orange bar read as a warning on a to-do list.
  const accent = allDone ? colors.success : colors.accent;
  return (
    <CompactModule
      id="home.todo"
      testID="sim-checklist"
      title="What to do this week"
      label="What to do this week"
      icon="today"
      tone={allDone ? 'success' : 'accent'}
      value={`${done}/${total}`}
      valueTone={allDone ? 'success' : 'accent'}
      parts={[{ key: 'next', text: nextItem ? nextItem.label : 'All set for this week', strong: true }, nextItem?.detail ? { key: 'detail', text: nextItem.detail } : null]}
    >
      <View style={styles.thinTrack}>
        <View style={[styles.thinFill, { width: total ? `${(done / total) * 100}%` : '0%', backgroundColor: accent }]} />
      </View>
      {onAuto ? (
        <Button label={optimal ? 'Lineup is optimal' : 'Auto-set best lineup'} variant="secondary" size="sm" loading={autoBusy} disabled={optimal} onPress={onAuto} />
      ) : null}
      {items.map((item, index) => {
        const tone = simChecklistTone(item.severity);
        const color = simToneColor(tone, colors);
        const target = simChecklistTarget(item);
        return (
          <ListRow
            key={item.id}
            avatar={
              <View style={[styles.check, { backgroundColor: item.done ? colors.success : colors.glassInset }]}>
                <SimGlyph name={item.done ? 'check' : item.severity === 'accent' ? 'trade' : 'alert'} color={item.done ? colors.onAccent : color} size={16} />
              </View>
            }
            title={item.label}
            subtitle={item.done ? undefined : item.detail}
            trailing={<SimToneBadge label={simChecklistChipLabel(item)} tone={item.done ? 'success' : tone} />}
            onPress={target ? () => onTab(target as SimTab) : undefined}
            chevron={Boolean(target)}
            divider={index < items.length - 1}
            accessibilityLabel={`${item.label}. ${item.detail}`}
          />
        );
      })}
    </CompactModule>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    chanceRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
    chance: { fontSize: FS.headline, fontWeight: '800' },
    track: { height: 8, borderRadius: radii.pill, overflow: 'hidden', backgroundColor: colors.dangerMuted },
    fill: { height: 8, backgroundColor: colors.success },
    proj: { fontSize: FS.bodyLg, fontWeight: '800', color: colors.textPrimary },
    slotRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.xs, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    slotMid: { width: 50, alignItems: 'center' },
    side: { flex: 1, alignItems: 'flex-start', gap: 2, minWidth: 0, borderRadius: radii.md, paddingHorizontal: 6, paddingVertical: spacing.xs },
    sideRight: { alignItems: 'flex-end' },
    sideProj: { fontSize: FS.bodySm, fontWeight: '800' },
    empty: { fontSize: FS.caption, color: colors.textTertiary },
    thinTrack: { height: 6, borderRadius: radii.pill, overflow: 'hidden', backgroundColor: colors.glassInset },
    thinFill: { height: 6 },
    check: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  });
}
