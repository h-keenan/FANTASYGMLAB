import { SimAchievementsModule } from './SimAchievements';
import React, { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AccentCard from './AccentCard';
import AppText from './AppText';
import Button from './Button';
import ErrorState from './ErrorState';
import PositionBadge from './PositionBadge';
import SimGlyph from './SimGlyph';
import { SimMoreNote } from './SimMoreNote';
import { MatchupHeroCard } from './MatchupModule';
import { simMatchupCardModel } from '../lib/matchupModules';
import { SimSeasonArcBody } from './SimArcParts';
import { SimArcCard, SimFeedPreview, SimHomeHero, SimMilestoneCard, SimThisWeekCard } from './SimHomeParts';
import { simArcModel, simFeedItems, simFeedPreview, simHeroModel, simMilestoneModel, simThisWeekModel } from '../lib/simHomeView';
import CompactModule from './CompactModule';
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
  SimWaiverCard,
} from './SimGameHomeCards';
import { SimMiniPlayer, SimSectionTitle, SimSheet, SimTeamLink, SimToneBadge, createSimStyles, simToneColor, type SimCtx } from './SimGameParts';
import { ClaimSheet } from './SimGameTeam';
import { SimRealismBanner } from './SimRealism';
import { useSimAutoSet } from './useSimAutoSet';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import {
  simChecklistProgress,
  simChecklistTarget,
  simHomeDynastyLine,
  simChecklistTone,
  simProjText,
  simFmtRecord,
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

/**
 * The game's landing tab: this week's head-to-head, what to do this week,
 * bye-week cover, waiver targets for your holes, your trade inbox, injuries,
 * the standings and playoff picture, hot/cold players and what happened
 * around the league. One read-only call (GET /home); each card links to the
 * tab that handles it. Mirrors web-next's SimHomeTab.
 */
export function SimHomeTab({ ctx, setClaims, onTab }: { ctx: SimCtx; setClaims: (claims: SimWaiverClaim[]) => void; onTab: (tab: SimTab) => void }) {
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
    Promise.resolve(api.getSimLeague(gameId))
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

  async function claim(player: SimGamePlayer) {
    let roster: SimGamePlayer[] = [];
    if (teamId) {
      try {
        roster = (await api.getSimGameTeam(gameId, teamId)).players ?? [];
      } catch {
        roster = [];
      }
    }
    setClaiming({ player, roster });
  }

  if (failed && !home) {
    return (
      <ErrorState
        title={SIM_LOAD_ERROR.home}
        message={failed}
        onRetry={() => {
          setFailed(null);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  if (!home) return <SkeletonCard rows={6} />;

  const names = { ...leagueNames, ...Object.fromEntries((home.standings?.rows ?? []).map((r) => [r.team_id, r.name])) };
  const youName = ctx.game.you?.name ?? 'Your team';
  const hero = simHeroModel({ name: youName, home, week: home.week ?? home.matchup?.week ?? ctx.game.week, regularWeeks: ctx.game.settings.regular_weeks, fallbackRecord: ctx.game.you });
  const thisWeek = simThisWeekModel(home);
  const feed = simFeedPreview(simFeedItems({ league, names, youId: teamId, injuries: home.injuries, week: home.week ?? null }));
  const arc = simArcModel(home, ctx.game.settings.playoff_teams);
  const milestone = simMilestoneModel(home.achievements);
  return (
    <View style={common.stack} testID="sim-home">
      <SimRealismBanner ctx={ctx} />
      <SimHomeHero model={hero} onOpen={() => onTab('team')} />
      {thisWeek ? <SimThisWeekCard model={thisWeek} youName={youName} onOpenPlayer={ctx.openPlayer} onSetLineup={() => onTab('team')} onMatchup={() => setMatchupOpen(true)} /> : null}
      {matchupOpen && home.matchup && !home.matchup.bye ? (
        <SimSheet title={`Week ${home.matchup.week} matchup`} onClose={() => setMatchupOpen(false)}>
          <SimMatchupCard ctx={ctx} matchup={home.matchup} onTab={onTab} />
        </SimSheet>
      ) : null}
      <SimFeedPreview items={feed} names={names} onOpenPlayer={ctx.openPlayer} onOpenTeam={ctx.openTeam} onFull={() => onTab('league')} />
      {arc ? <SimArcCard model={arc} arc={home.arc} onOpen={() => (home.arc ? setArcOpen(true) : onTab('league'))} /> : null}
      {arcOpen && home.arc ? (
        <SimSheet title={`Season arc · Week ${Math.max(1, (home.arc.week ?? 1) - 1)} of ${home.arc.regular_weeks}`} onClose={() => setArcOpen(false)}>
          <SimSeasonArcBody arc={home.arc} youName={youName} youId={teamId} onOpenPlayer={ctx.openPlayer} />
        </SimSheet>
      ) : null}
      {milestone ? <SimMilestoneCard model={milestone} /> : null}
      <BridgeCard game={{ phase: ctx.game.phase, week: home.week ?? ctx.game.week }} />
      <SimChecklistCard home={home} onTab={onTab} onAuto={home.matchup && !home.matchup.bye ? auto.run : undefined} autoBusy={auto.busy} optimal={auto.optimal} />
      <SimReservesStrip home={home} onTab={onTab} />
      <SimInboxCard ctx={ctx} inbox={home.inbox} onTab={onTab} />
      <SimWaiverCard ctx={ctx} suggestions={home.waiver_suggestions ?? []} onClaim={claim} onTab={onTab} />
      <SimByeCard ctx={ctx} alerts={home.bye_alerts ?? []} onTab={onTab} onClaim={claim} />
      <SimInjuriesCard ctx={ctx} injuries={home.injuries ?? []} />
      <SimAchievementsModule payload={home.achievements} seasonNo={ctx.game.dynasty?.season_no ?? 1} />
      {/* One scroll: the old "This week | League" tabs are gone; the league cards sit in a collapsed section. */}
      <CompactModule id="home.league" title="League" testID="home-league-section" parts={simLeagueParts(home.standings, home.league?.recent.length ?? 0, home.hot_cold ? { hot: home.hot_cold.hot.length, cold: home.hot_cold.cold.length } : undefined)}>
        <SimStandingsCard ctx={ctx} standings={home.standings} onTab={onTab} />
        <SimHotColdCard ctx={ctx} hotCold={home.hot_cold} onClaim={claim} />
        <SimLeagueMovesCard ctx={ctx} league={home.league} names={names} onTab={onTab} />
      </CompactModule>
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
    </View>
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
  const prob = matchup.win_prob ?? 0.5;
  const youProj = matchup.you_projection ?? 0;
  const oppProj = matchup.opp_projection ?? 0;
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
    rows: matchup.rows,
  });
  return (
    <MatchupHeroCard
      model={cardModel}
      bare
      testID="sim-matchup-hero"
      onOpenPlayer={(p) => {
        const hit = matchup.rows.flatMap((r) => [r.you, r.opp]).find((pl) => pl && pl.name === p.name);
        if (hit) ctx.openPlayer(hit);
      }}
      action={<Button label="Set lineup" onPress={() => onTab('team')} />}
    >
      <View testID="sim-matchup-records" style={{ gap: 2 }}>
        <SimTeamLink teamId={opp.team_id} name={opp.name} size="row" />
        <AppText style={common.muted}>
          {[matchup.you_record ? `You ${simFmtRecord(matchup.you_record)}` : null, opp.record ? `They ${simFmtRecord(opp.record)}` : null, opp.persona.label].filter(Boolean).join(' · ')}
        </AppText>
      </View>

      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: lineupsOpen }}
        onPress={() => setShowLineups(!lineupsOpen)}
        style={{ minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' }}
      >
        <AppText style={{ fontSize: FS.caption, fontWeight: '800', color: colors.accent }}>{lineupsOpen ? 'Hide lineups' : `Show lineups (${matchup.rows.length} slots${flagged > 0 ? `, ${flagged} out or on bye` : ''})`}</AppText>
      </Pressable>
      {lineupsOpen ? (
        <View style={common.tight}>
      <View accessibilityLabel="Lineups head to head">
          {matchup.rows.map((row, index) => {
            const edge = simRowEdge(row);
            return (
              <View key={`${row.slot}-${index}`} style={styles.slotRow}>
                <Side player={row.you} win={edge === 'you'} lose={edge === 'opp'} align="left" ctx={ctx} />
                <View style={styles.slotMid}>
                  <PositionBadge position={row.slot} label={labels[index]} />
                </View>
                <Side player={row.opp} win={edge === 'opp'} lose={edge === 'you'} align="right" ctx={ctx} />
              </View>
            );
          })}
        </View>
        <SimMoreNote>Their lineup is what their manager will start. Projections update when injuries or byes change.</SimMoreNote>
        </View>
      ) : null}
    </MatchupHeroCard>
  );
}

function Side({ player, win, lose, align, ctx }: { player: SimGamePlayer | null; win: boolean; lose: boolean; align: 'left' | 'right'; ctx: SimCtx }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tint = win ? colors.success : lose ? colors.textTertiary : colors.textSecondary;
  const end = align === 'right';
  if (!player) {
    return (
      <View style={[styles.side, end && styles.sideRight]}>
        <AppText style={styles.empty}>Empty</AppText>
      </View>
    );
  }
  // Projection above the name so the name keeps the whole cell width (two lines allowed).
  return (
    <View style={[styles.side, end && styles.sideRight, win && { backgroundColor: colors.successMuted }]}>
      <AppText style={[styles.sideProj, { color: player.status === 'healthy' ? tint : colors.textTertiary }]}>{simProjText(player)}</AppText>
      <SimMiniPlayer player={player} align={align} onOpen={ctx.openPlayer} size={24} wrap />
    </View>
  );
}

/** One tappable line for dynasty / IR games (season, picks, IR and taxi use); nothing in redraft. */
function SimReservesStrip({ home, onTab }: { home: SimHomeResponse; onTab: (tab: SimTab) => void }) {
  const { colors } = useThemeMode();
  const line = simHomeDynastyLine(home);
  if (!line) return null;
  return (
    <Pressable
      onPress={() => onTab('team')}
      accessibilityRole="button"
      accessibilityLabel={`${line}. Open Team`}
      testID="home-reserves-strip"
      style={{ minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, paddingHorizontal: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface }}
    >
      <AppText style={{ flex: 1, minWidth: 0, fontSize: FS.caption, fontWeight: '800', color: colors.textSecondary }}>{line}</AppText>
      <AppText style={{ fontSize: FS.caption, fontWeight: '800', color: colors.accent }}>Team</AppText>
    </Pressable>
  );
}

function SimChecklistCard({ home, onTab, onAuto, autoBusy = false, optimal = false }: { home: SimHomeResponse; onTab: (tab: SimTab) => void; onAuto?: () => void; autoBusy?: boolean; optimal?: boolean }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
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
        const color = simToneColor(simChecklistTone(item.severity), colors);
        return (
          <View key={item.id} style={index > 0 ? common.divider : undefined}>
            <AccentTap onPress={() => { const t = simChecklistTarget(item); if (t) onTab(t as SimTab); }} label={`${item.label}. ${item.detail}`}>
              <View style={[styles.check, { backgroundColor: item.done ? colors.success : colors.glassInset }]}>
                <SimGlyph name={item.done ? 'check' : item.severity === 'accent' ? 'trade' : 'alert'} color={item.done ? colors.onAccent : color} size={14} />
              </View>
              <View style={common.grow}>
                <AppText style={[common.bodyStrong, item.done && { color: colors.textTertiary, textDecorationLine: 'line-through' }]}>{item.label}</AppText>
                {item.done ? null : <AppText style={common.small}>{item.detail}</AppText>}
              </View>
              <SimToneBadge label={item.done ? 'Done' : item.severity === 'danger' ? 'Fix' : item.severity === 'accent' ? 'New' : 'To do'} tone={item.done ? 'success' : simChecklistTone(item.severity)} />
            </AccentTap>
          </View>
        );
      })}
    </CompactModule>
  );
}

function AccentTap({ onPress, label, children }: { onPress: () => void; label: string; children: React.ReactNode }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={label} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, minHeight: 48, paddingVertical: spacing.sm }}>
      {children}
    </Pressable>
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
    side: { flex: 1, alignItems: 'flex-start', gap: 2, minWidth: 0, borderRadius: radii.md, paddingHorizontal: 6, paddingVertical: 4 },
    sideRight: { alignItems: 'flex-end' },
    sideProj: { fontSize: FS.bodySm, fontWeight: '800' },
    empty: { fontSize: FS.caption, color: colors.textTertiary },
    thinTrack: { height: 6, borderRadius: radii.pill, overflow: 'hidden', backgroundColor: colors.glassInset },
    thinFill: { height: 6 },
    check: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  });
}
