import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import HoldWhileClosing from './HoldWhileClosing';
import AccentCard from './AccentCard';
import { SimAchievementsModule } from './SimAchievements';
import type { SimAchievementsPayload } from '../lib/simAchievements';
import AppText from './AppText';
import { OffseasonGlyph } from './OffseasonGlyph';
import Button from './Button';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import SegmentedTabBar from './SegmentedTabBar';
import CompactModule from './CompactModule';
import CompactPlayerCard from './CompactPlayerCard';
import { SimDraftIconButton, SimDraftRow } from './SimDraftBoard';
import { SimRosterStrip } from './SimRosterStrip';
import { SimRookieOverview } from './SimDraftOverview';
import { SimDraftTrade } from './SimDraftTrade';
import { SkeletonCard, SkeletonList } from './Skeleton';
import { SimDynastyStrip } from './SimGameDynasty';
import { SimCollapse, SimGeneratedChip, SimGeneratedNoticeSheet, SimPickLine, SimRookieNoticeGate, useSimPicks } from './SimGameDynastyParts';
import { SimTeamIdentity } from './SimTeamIdentity';
import { SimPlayerChip, SimRosterLine, SimToneBadge, createSimStyles, simToneColor, type SimCtx } from './SimGameParts';
import { SimReserveGroups, useSimRosterMoves } from './SimGameReserves';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { simRookieSummaryParts, simSuppressedBadges } from '../lib/simDraft';
import { simRookieTradeTabs } from '../lib/simRookieTrade';
import {
  offseasonAgingParts,
  offseasonLogParts,
  offseasonPickCountParts,
  offseasonPicksParts,
  offseasonRetireParts,
  offseasonRosterParts,
  offseasonSeasonParts,
  offseasonStepper,
  type OffseasonStepperItem,
} from '../lib/simOffseasonSummary';
import {
  simArchiveToYear,
  simFmtPts,
  simMoverText,
  simOffseasonHeading,
  simOffseasonSteps,
  simPicksOf,
  simPlayoffOutcomeTone,
  simPlayoffResultLabel,
  simPositionsFor,
  simReservesOn,
  simPlayerAnatomyRef,
  simRetireesSorted,
  simRookieClassChip,
  simRookieClockLine,
  simRookiePickLine,
  type SimDynastyYear,
  type SimGamePlayer,
  type SimOffseason,
  type SimOffseasonResponse,
  type SimPos,
  type SimTeamRosterResponse,
  simSeasonText,
  simLimitBlocks,
  simOverLimitNote,
} from '../lib/simGame';
import { playerSurname } from '../lib/playerNameDisplay';
import RefreshFailedStrip from './RefreshFailedStrip';
import { LOAD_LOADING, loadFailed, loadRetrying, loadSucceeded, type LoadState } from '../lib/loadState';
import { SIM_LOAD_ERROR } from '../lib/simErrorCopy';

import { FS, spacing, radii } from '../theme';
type Busy = 'start' | 'pick' | 'auto' | 'season' | null;

/**
 * The dynasty offseason, one screen per stage. Review (last season, retirees,
 * aging, your picks), the rookie draft (the board of available rookies), and
 * the roster check before the next season. Each block is collapsible with a
 * summary line first, and the one big button sits at the bottom of the screen.
 */
export function SimGameOffseason({ ctx, onTrade, onTeam }: { ctx: SimCtx; onTrade: () => void; onTeam: () => void }) {
  const { gameId, call } = ctx;
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  // The offseason read with the rule that a failed re-read never replaces what is on screen (lib/loadState.ts). `boardPos` is the
  // position filter the loaded rookie board was read for: if the read for a newly picked filter fails, the old filter's rows
  // are not shown as that filter's (see RookieStage).
  const [load, setLoad] = useState<LoadState<{ off: SimOffseason; boardPos: SimPos | '' }>>(LOAD_LOADING);
  const [pos, setPos] = useState<SimPos | ''>('');
  const [busy, setBusy] = useState<Busy>(null);
  const [years, setYears] = useState<SimDynastyYear[]>([]);
  const [achievements, setAchievements] = useState<SimAchievementsPayload | null>(null);
  const [attempt, setAttempt] = useState(0);
  const off = load.status === 'ready' ? load.data.off : null;

  useEffect(() => {
    let cancelled = false;
    api
      .getSimOffseason(gameId, pos)
      .then((body) => {
        if (cancelled) return;
        const next = body.offseason;
        setLoad((cur) => (next ? loadSucceeded({ off: next, boardPos: pos }) : loadFailed(cur, 'Check your connection and try again.')));
      })
      .catch(() => {
        if (!cancelled) setLoad((cur) => loadFailed(cur, 'Check your connection and try again.'));
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, pos, ctx.tick, attempt]);

  // The per-year strip: every finished season (GET /dynasty), loaded once.
  useEffect(() => {
    let cancelled = false;
    api
      .getSimDynasty(gameId)
      .then((body) => {
        if (!cancelled && body.dynasty) {
          setYears(body.dynasty.by_year ?? []);
          setAchievements(body.achievements ?? null);
        }
      })
      .catch(() => {
        /* the strip is optional */
      });
    return () => {
      cancelled = true;
    };
  }, [gameId]);

  const apply = useCallback(
    (body: SimOffseasonResponse) => {
      const next = body.offseason;
      // An action's answer updates the stage, but it was not read for the picked filter: a board that failed to load for that filter stays flagged (its own re-read, started below by the bump, clears it).
      if (next) setLoad((cur) => (cur.status === 'ready' ? { ...loadSucceeded({ off: next, boardPos: cur.data.boardPos }), refreshFailed: cur.refreshFailed } : cur));
      if (body.game) ctx.setGame(body.game);
      ctx.bump();
    },
    [ctx],
  );

  const running = useRef(false);
  async function run(kind: Exclude<Busy, null>, fn: () => Promise<SimOffseasonResponse>, message?: (body: SimOffseasonResponse) => string) {
    // A second tap while one step is still running does nothing (the buttons only disable after a render).
    if (running.current) return;
    running.current = true;
    setBusy(kind);
    const body = await call(fn);
    running.current = false;
    setBusy(null);
    if (body) {
      apply(body);
      const text = message?.(body);
      if (text) ctx.notify(text, 'success');
    }
  }

  if (load.status === 'loading') {
    return (
      <View style={common.stack}>
        <SkeletonCard rows={3} />
        <SkeletonCard rows={5} />
      </View>
    );
  }
  if (load.status === 'error' || !off) {
    return (
      <ErrorState
        title={SIM_LOAD_ERROR.offseason}
        message={load.status === 'error' ? load.message : undefined}
        onRetry={() => {
          setLoad(LOAD_LOADING);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  const retryRead = () => {
    setLoad((cur) => loadRetrying(cur));
    setAttempt((n) => n + 1);
  };

  const steps = offseasonStepper(simOffseasonSteps(off.stage));

  return (
    <View style={common.stack} testID="offseason">
      {load.refreshFailed ? <RefreshFailedStrip onRetry={retryRead} /> : null}
      <OffseasonHero off={off} steps={steps} />

      {years.length > 0 && off.stage === 'review' ? <SimDynastyStrip years={years} /> : null}

      {off.stage === 'review' ? <SimAchievementsModule payload={achievements} seasonNo={off.season_no} id="offseason.achievements" openOnPhone /> : null}

      {off.stage === 'review' ? <ReviewStage off={off} ctx={ctx} years={years} /> : null}
      {off.stage === 'rookie_draft' ? (
        <RookieStage
          off={off}
          ctx={ctx}
          pos={pos}
          setPos={setPos}
          boardStale={load.refreshFailed && load.data.boardPos !== pos}
          onRetryBoard={retryRead}
          busy={busy}
          onPick={(player) => run('pick', () => api.pickSimRookie(gameId, player.id), (b) => `Drafted ${player.name}.${(b.made?.length ?? 0) > 1 ? ' The AI picks ran up to your next turn.' : ''}`)}
        />
      ) : null}
      {off.stage === 'cutdown' ? <CutdownStage off={off} ctx={ctx} onTrade={onTrade} onTeam={onTeam} /> : null}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Hero: the one big thing on the page. Heading + a compact icon stepper, nothing else.

function OffseasonHero({ off, steps }: { off: SimOffseason; steps: OffseasonStepperItem[] }) {
  const { colors } = useThemeMode();
  return (
    <AccentCard accent={colors.accent} compact>
      <View style={{ flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: 8 }}>
        <AppText style={{ flexShrink: 1, fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary }} accessibilityRole="header">{simOffseasonHeading(off)}</AppText>
        <AppText style={{ fontSize: FS.caption, color: colors.textTertiary }}>
          Next: season {off.season_no + 1}/{off.seasons} · {off.year}
        </AppText>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }} accessibilityLabel="Offseason steps" testID="offseason-stepper">
        {steps.map((step, i) => {
          const color = step.state === 'current' ? colors.accent : step.state === 'done' ? colors.success : colors.textTertiary;
          return (
            <View key={step.key} style={{ flexDirection: 'row', alignItems: 'center', flex: i === steps.length - 1 ? 0 : 1 }} accessible accessibilityLabel={step.aria}>
              <View style={{ alignItems: 'center', minWidth: 52, gap: 2 }}>
                <View
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: radii.md,
                    alignItems: 'center',
                    justifyContent: 'center',
                    backgroundColor: `${color}22`,
                    borderWidth: step.state === 'current' ? 2 : 1,
                    borderColor: color,
                    opacity: step.state === 'todo' ? 0.8 : 1,
                  }}
                >
                  {step.state === 'done' ? <OffseasonGlyph name="draft" size={14} color={color} /> : <OffseasonGlyph name={step.icon} size={14} color={color} />}
                </View>
                <AppText style={{ fontSize: FS.caption, fontWeight: '700', color: step.state === 'todo' ? colors.textTertiary : colors.textPrimary }} importantForAccessibility="no">
                  {step.short}
                </AppText>
              </View>
              {i < steps.length - 1 ? <View style={{ flex: 1, height: 1, marginHorizontal: spacing.xs, marginBottom: 14, backgroundColor: step.state === 'done' ? colors.success : colors.borderStrong, opacity: step.state === 'done' ? 0.7 : 0.4 }} /> : null}
            </View>
          );
        })}
      </View>
    </AccentCard>
  );
}

// ---------------------------------------------------------------------------
// Review

function ReviewStage({ off, ctx, years }: { off: SimOffseason; ctx: SimCtx; years: SimDynastyYear[] }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const last = off.last_season;
  const lastYear = last ? simArchiveToYear(last) : null;
  const retired = simRetireesSorted(off.retired);
  const yours = retired.filter((r) => r.is_yours);
  const movers = off.movers ?? [];
  const mine = off.your_picks_this_draft ?? [];
  const titles = ctx.game.dynasty?.titles ?? years.filter((y) => y.champion?.is_you).length;
  const classChip = simRookieClassChip(off);
  const [notice, setNotice] = useState(false);
  return (
    <>
      <HoldWhileClosing>{notice ? <SimGeneratedNoticeSheet onClose={() => setNotice(false)} /> : null}</HoldWhileClosing>
      {last && lastYear ? (
        <SimCollapse
          title={simSeasonText(last)}
          icon="season"
          parts={offseasonSeasonParts(lastYear, last.champion)}
          tone={last.champion?.is_you ? 'success' : 'accent'}
          defaultOpen
          testID="off-last-season"
        >
          <View style={common.wrapRow}>
            <SimToneBadge label={simPlayoffResultLabel(lastYear.playoff_result)} tone={simPlayoffOutcomeTone(lastYear.playoff_result)} />
            <AppText style={common.bodyStrong}>{lastYear.record}</AppText>
            <AppText style={common.muted}>{simFmtPts(lastYear.pf)} PF</AppText>
          </View>
          <AppText style={[common.muted, last.champion?.is_you && { color: colors.success }]}>
            Champion: {last.champion ? `${last.champion.name}${last.champion.is_you ? ' (you)' : ''}` : 'none'}
            {titles > 0 ? ` · ${titles} title${titles === 1 ? '' : 's'} so far` : ''}
          </AppText>
          {lastYear.top_scorers.length > 0 ? (
            <View style={common.stack}>
              <AppText style={common.small}>Top scorers</AppText>
              {lastYear.top_scorers.map((s) => (
                <SimPlayerChip key={s.id} player={{ id: s.id, name: s.name, pos: s.pos as SimGamePlayer['pos'] }} size={24} extra={<AppText style={common.small}>{`${s.pts.toFixed(1)} pts`}</AppText>} />
              ))}
            </View>
          ) : null}
        </SimCollapse>
      ) : null}

      <SimCollapse
        title="Retirements"
        icon="retire"
        parts={offseasonRetireParts(retired)}
        tone={yours.length ? 'warning' : 'muted'}
        defaultOpen={yours.length > 0}
        testID="off-retired"
      >
        {retired.length === 0 ? (
          <AppText style={common.muted}>No notable retirements this year.</AppText>
        ) : (
          retired.map((r) => (
            <View key={r.id} style={[common.rowBetween, common.divider, { paddingVertical: spacing.sm }]}>
              <View style={common.grow}>
                <CompactPlayerCard player={simPlayerAnatomyRef(r)} detail={r.age != null ? `age ${r.age}` : null} testID="retiree-player" />
              </View>
              {r.is_yours ? <SimToneBadge label="Yours" tone="warning" /> : null}
            </View>
          ))
        )}
      </SimCollapse>

      <SimCollapse title="Aging" icon="aging" parts={offseasonAgingParts(movers)} defaultOpen={movers.length > 0} testID="off-aging">
        {movers.length === 0 ? (
          <AppText style={common.muted}>Your roster held steady.</AppText>
        ) : (
          <>
            <AppText style={common.muted}>Change in expected points per game, last season to this one.</AppText>
            {movers.map((m) => {
              const t = simMoverText(m);
              return (
                <SimRosterLine
                  key={m.id}
                  player={m}
                  onOpen={ctx.openPlayer}
                  trailing={
                    <View style={{ alignItems: 'flex-end' }} testID="mover">
                      <AppText style={{ fontSize: FS.body, fontWeight: '800', color: simToneColor(t.tone, colors) }}>
                        {t.arrow} {t.delta}
                      </AppText>
                      {t.age ? <AppText style={common.muted}>Age {t.age}</AppText> : null}
                    </View>
                  }
                />
              );
            })}
          </>
        )}
      </SimCollapse>

      {classChip ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 }} testID="review-class">
          <SimGeneratedChip label={classChip} onInfo={() => setNotice(true)} />
          <AppText style={common.muted}>Preview of the incoming class.</AppText>
        </View>
      ) : null}
      <SimCollapse
        title="Your picks"
        icon="picks"
        parts={offseasonPicksParts(mine, off.draft.round_count)}
        defaultOpen={mine.length > 0}
        testID="off-picks"
      >
        {mine.length === 0 ? (
          <AppText style={common.muted}>You traded them all away. You can still trade for picks before the draft starts.</AppText>
        ) : (
          mine.map((row) => (
            <View key={row.pick} style={[common.rowBetween, common.divider, { paddingVertical: spacing.sm }]}>
              <AppText style={[common.bodyStrong, common.grow]}>{simRookiePickLine(row)}</AppText>
              {row.traded ? <SimToneBadge label="Traded for" tone="accent" /> : null}
            </View>
          ))
        )}
      </SimCollapse>
    </>
  );
}

// ---------------------------------------------------------------------------
// Rookie draft

function RookieStage({
  off,
  ctx,
  pos,
  setPos,
  boardStale,
  onRetryBoard,
  busy,
  onPick,
}: {
  off: SimOffseason;
  ctx: SimCtx;
  pos: SimPos | '';
  setPos: (pos: SimPos | '') => void;
  /** The read for the picked position failed, so `off.draft.available` is another filter's rows. */
  boardStale: boolean;
  onRetryBoard: () => void;
  busy: Busy;
  onPick: (player: SimGamePlayer) => void;
}) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const d = off.draft;
  const positions = simPositionsFor(ctx.game.settings.slots);
  const mine = off.your_picks_this_draft ?? [];
  const made = d.order.filter((o) => o.made);
  const toMake = mine.filter((m) => !m.made).length;
  const suppressed = simSuppressedBadges(d.available);
  const classChip = simRookieClassChip(off);
  const [notice, setNotice] = useState(false);
  // Your whole roster (veterans plus the rookies drafted so far) for the clock's roster strip; refetched as picks land.
  const teamId = ctx.game.you?.team_id;
  const [rosterPlayers, setRosterPlayers] = useState<SimGamePlayer[]>([]);
  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;
    api
      .getSimGameTeam(ctx.gameId, teamId)
      .then((body) => {
        if (!cancelled && !body.reason) setRosterPlayers(body.players ?? []);
      })
      .catch(() => {
        /* the strip just stays as it was */
      });
    return () => {
      cancelled = true;
    };
  }, [ctx.gameId, teamId, made.length]);
  // The same Trade panel as the first draft's (a game made with draft trades). It stays mounted once opened, so a half-built offer survives a trip back to the board.
  const tabs = simRookieTradeTabs(d.trade);
  const [panel, setPanel] = useState<'draft' | 'trade'>('draft');
  const [tradeSeen, setTradeSeen] = useState(false);
  const onTrade = Boolean(tabs) && panel === 'trade';
  return (
    <>
      {tabs ? (
        <SegmentedTabBar<'draft' | 'trade'>
          options={tabs.map((t) => ({ key: t.key, label: t.label, ...(t.key === 'trade' ? { glyph: 'trades' as const } : {}) }))}
          active={onTrade ? 'trade' : 'draft'}
          onChange={(key) => {
            setPanel(key);
            if (key === 'trade') setTradeSeen(true);
          }}
        />
      ) : null}
      {tabs && (tradeSeen || onTrade) ? (
        <View style={onTrade ? undefined : { display: 'none' }} testID="rookie-trade-panel">
          <SimDraftTrade ctx={ctx} onClock={d.your_turn} rules={d.trade?.rules} clockLine={simRookieClockLine(d)} onGoToPick={() => setPanel('draft')} />
        </View>
      ) : null}
      <View style={[common.stack, onTrade ? { display: 'none' } : undefined]} testID="rookie-board-panel">
      {classChip ? <SimRookieNoticeGate gameId={ctx.gameId} /> : null}
      <HoldWhileClosing>{notice ? <SimGeneratedNoticeSheet onClose={() => setNotice(false)} /> : null}</HoldWhileClosing>
      <AppText style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} accessibilityLiveRegion="polite" announce={false} testID="rookie-clock">{simRookieClockLine(d)}</AppText>
      <CompactModule
        id="rookie.clock"
        title="Rookie draft"
        testID="rookie-clock-module"
        tone="accent"
        persist={false}
        parts={simRookieSummaryParts(d, toMake)}
        preview={<SimRosterStrip roster={rosterPlayers} slots={ctx.game.settings.slots} rosterLimit={ctx.game.settings.roster_limit} bench={ctx.game.settings.bench} onOpen={ctx.openPlayer} />}
        action={
          d.your_turn && d.available[0] && !boardStale ? (
            <Button size="sm" label={`Draft ${playerSurname(d.available[0].name)}`} loading={busy === 'pick'} disabled={busy !== null && busy !== 'pick'} onPress={() => onPick(d.available[0])} />
          ) : null
        }
      >
        {classChip ? <SimGeneratedChip label={classChip} onInfo={() => setNotice(true)} /> : null}
        <View testID="rookie-mine">
          <AppText style={common.muted}>Your picks: {mine.filter((m) => m.made).length} of {mine.length} made</AppText>
          {mine.length === 0 ? (
            <AppText style={common.muted}>You have no picks in this draft.</AppText>
          ) : (
            mine.map((row) => (
              <View key={row.pick} style={[common.rowBetween, common.divider, { paddingVertical: spacing.sm }]}>
                <AppText style={[common.bodyStrong, common.grow]}>{simRookiePickLine(row)}</AppText>
                {row.made ? <SimToneBadge label={row.made.pos} tone="success" /> : d.on_clock?.pick === row.pick ? <SimToneBadge label="On the clock" tone="accent" /> : null}
              </View>
            ))
          )}
        </View>
      </CompactModule>
      <SimRookieOverview order={d.order} onClockPick={d.on_clock?.pick} round={d.on_clock?.round ?? 1} made={made.length} total={d.total} />

      <View style={common.stack}>
        <SegmentedTabBar<string>
          scrollable
          options={[{ key: '', label: 'All' }, ...positions.map((p) => ({ key: p as string, label: p }))]}
          active={pos}
          onChange={(key) => setPos(key as SimPos | '')}
        />
        {boardStale ? (
          <ErrorState compact title="These rookies didn't load" message="Check your connection and try again." onRetry={onRetryBoard} />
        ) : d.available.length === 0 ? (
          <EmptyState title="No rookies left that match" subtitle="Try a different position." />
        ) : (
          <View>
            {d.available.map((player) => (
              <SimDraftRow
                key={player.id}
                player={player}
                onOpen={ctx.openPlayer}
                onGeneratedInfo={() => setNotice(true)}
                suppressBadges={suppressed}
                actions={d.your_turn ? <SimDraftIconButton icon="checkmark" primary label={`Draft ${player.name}`} disabled={busy !== null} onPress={() => onPick(player)} /> : null}
              />
            ))}
          </View>
        )}
      </View>

      <SimCollapse title="Draft log" icon="log" parts={offseasonLogParts(made.length, d.total)} testID="rookie-log">
        {made.length === 0 ? (
          <AppText style={common.muted}>No picks yet.</AppText>
        ) : (
          [...made]
            .reverse()
            .slice(0, 30)
            .map((row) => (
              <View key={row.pick} style={[common.rowBetween, common.divider, { paddingVertical: 6 }]}>
                <AppText style={[common.small, common.grow]}>
                  #{row.n} {row.made?.name} ({row.made?.pos})
                </AppText>
                {row.is_yours || !row.team_name ? <AppText style={[common.muted, { color: colors.accent }]}>You</AppText> : <SimTeamIdentity name={row.team_name} seat={row.team_id} size='inline' bold={false} fontSize={12} />}
              </View>
            ))
        )}
      </SimCollapse>
      </View>
    </>
  );
}

// ---------------------------------------------------------------------------
// Roster check

function CutdownStage({ off, ctx, onTrade, onTeam }: { off: SimOffseason; ctx: SimCtx; onTrade: () => void; onTeam: () => void }) {
  const { gameId, game, call } = ctx;
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const teamId = game.you?.team_id;
  const [roster, setRoster] = useState<SimTeamRosterResponse | null>(null);
  // The roster read failed (nothing to show yet): said with Retry, never a loading skeleton that never ends.
  const [rosterFailed, setRosterFailed] = useState(false);
  const [rosterAttempt, setRosterAttempt] = useState(0);
  const picks = useSimPicks(ctx);
  const r = off.roster;

  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;
    api
      .getSimGameTeam(gameId, teamId)
      .then((body) => {
        if (cancelled) return;
        if (body.reason) setRosterFailed(true);
        else {
          setRosterFailed(false);
          setRoster(body);
        }
      })
      .catch(() => {
        // The summary above still works; the list says it did not load.
        if (!cancelled) setRosterFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, teamId, ctx.tick, rosterAttempt]);

  async function cut(player: SimGamePlayer) {
    const body = await call(() => api.cutSimPlayer(gameId, player.id));
    if (body) {
      ctx.notify(`Cut ${player.name}.`, 'success');
      ctx.bump();
      await ctx.reloadGame();
    } else {
      // The failure itself was already announced; refetch so the list shows what the server really has.
      ctx.bump();
      await ctx.reloadGame();
    }
  }

  const over = r.cuts_needed > 0;
  const blocks = over && simLimitBlocks(r);
  const players = roster?.players ?? [];
  const reservesOn = simReservesOn(game.settings, roster?.reserves ?? r.reserves);
  const reserveState = { reserves: roster?.reserves ?? r.reserves, rosterSize: r.size, rosterLimit: r.limit };
  const handleFor = useSimRosterMoves({
    ctx,
    state: reserveState,
    taxi: roster?.taxi ?? r.taxi ?? [],
    roster: players,
    onCut: cut,
    onMoved: (_, player, to) => {
      ctx.notify(`${player.name} ${to === 'ir' ? 'is on IR' : to === 'taxi' ? 'is on the taxi squad' : 'is back on your roster'}.`, 'success');
      ctx.bump();
    },
  });
  const myPicks = simPicksOf(picks, teamId);
  const rosterSuppressed = simSuppressedBadges(players);
  return (
    <>
      <AppText style={{ position: 'absolute', width: 1, height: 1, opacity: 0 }} accessibilityRole={blocks ? 'alert' : undefined} testID="roster-check">
        {blocks ? `Cut ${r.cuts_needed} player${r.cuts_needed === 1 ? '' : 's'} to start the season.` : over ? simOverLimitNote(r.cuts_needed) : 'Your roster is ready for the season.'} {r.size} of {r.limit} roster spots. IR and taxi players do not count.
      </AppText>
      <SimCollapse
        title="Roster"
        icon="roster"
        tone={blocks ? 'danger' : over ? 'warning' : 'success'}
        defaultOpen={blocks}
        parts={offseasonRosterParts(r, players)}
        action={
          off.can_trade ? (
            <SimDraftIconButton icon="swap-horizontal" size={44} width={44} label="Shop a trade" onPress={onTrade} />
          ) : (
            <SimDraftIconButton icon="shirt-outline" size={44} width={44} label="Open Team tab" onPress={onTeam} />
          )
        }
        testID="cutdown-roster"
      >
        {off.can_trade ? (
          <View style={{ alignItems: 'flex-end' }}>
            <SimDraftIconButton icon="shirt-outline" size={36} width={36} label="Open Team tab" onPress={onTeam} />
          </View>
        ) : null}
        {players.length === 0 && rosterFailed ? (
          <EmptyState
            title="Your roster didn't load"
            subtitle="Check your connection and try again."
            actionLabel="Try again"
            onPressAction={() => {
              setRosterFailed(false);
              setRosterAttempt((n) => n + 1);
            }}
          />
        ) : players.length === 0 ? (
          <SkeletonList label="your roster" count={5} />
        ) : (
          players.map((player) => (
            <SimRosterLine
              key={player.id}
              player={player}
              suppressBadges={rosterSuppressed}
              onOpen={ctx.openPlayer}
              move={handleFor(player, { noBlock: true })}
            />
          ))
        )}
      </SimCollapse>

      {reservesOn ? <SimReserveGroups ir={roster?.ir ?? r.ir ?? []} taxi={roster?.taxi ?? r.taxi ?? []} state={reserveState} openPlayer={ctx.openPlayer} handleFor={handleFor} /> : null}
      {handleFor.roomSheet}

      {game.settings.mode === 'dynasty' && myPicks.length > 0 ? (
        <SimCollapse title="Future picks" icon="picks" parts={offseasonPickCountParts(myPicks.length)} testID="cutdown-picks">
          {myPicks.map((pick) => (
            <SimPickLine key={pick.id} pick={pick} draftYear={picks?.draft_year} />
          ))}
        </SimCollapse>
      ) : null}

    </>
  );
}
