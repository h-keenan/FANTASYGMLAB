import React, { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AccentCard from './AccentCard';
import AppText from './AppText';
import Button from './Button';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import FadeInView from './FadeInView';
import { PopIn, PulseChip } from './Motion';
import SectionHeading from './SectionHeading';
import SegmentedTabBar from './SegmentedTabBar';
import Toggle from './Toggle';
import { SegmentedControl } from './kit';
import { useBottomPillContext } from '../lib/useBottomPillContext.ts';
import { SkeletonCard } from './Skeleton';
import CompactModule from './CompactModule';
import { SimDraftBoard, SimDraftIconButton } from './SimDraftBoard';
import { SimRosterStrip } from './SimRosterStrip';
import { SimDraftOverview, SimFullBoardSheet, SimRecentStrip, SimSurvivalLine } from './SimDraftOverview';
import { SimDraftHero } from './SimDraftHero';
import { SimPlayerChip, SimPlayerLine, SimPopIn, SimStat, SimToneBadge, createSimStyles, type SimCtx } from './SimGameParts';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import {
  AUTO_DRAFT_COPY,
  AUTO_DRAFT_DEFAULT_MODE,
  AUTO_DRAFT_MODES,
  AUTO_DRAFT_STEP_MS,
  SIM_PICK_CLOCK_SECONDS,
  clockExpired,
  clockSecondsLeft,
  clockStartAfterReturn,
  clockStartFromServer,
  clockText,
  shouldAutoDraftNow,
  type AutoDraftMode,
} from '../lib/autoDraft';
import { SimDraftBar } from './SimDraftBar';
import { DRAFT_TRADE_WORDS, SimDraftTrade } from './SimDraftTrade';
import { simDraftBarModel, simDraftNeedPills, simDraftSummaryParts, simDraftSurvival, simRecentPickCards } from '../lib/simDraft';
import { simGradeOf } from '../lib/simGrade';
import { LetterGrade } from './LetterGrade';
import { SimPickBanner } from './SimMoments';
import { simBannerPush } from '../lib/simMoments';
import { useSimCelebrations } from '../lib/useSimCelebrationsNative';
import {
  SIM_QUEUE_MAX,
  SIM_QUEUE_FULL_TEXT,
  simFmtPts,
  simProjText,
  simQueueReducer,
  simFilterPositionsFor,
  simPositionsFor,
  simRosterNeeds,
  simValueOverAdpLabel,
  simValueOverAdpTone,
  type SimDraftHint,
  type SimDraftPick,
  type SimDraftRecap,
  type SimDraftState,
  type SimGamePlayer,
} from '../lib/simGame';
import { spacing, type ThemeColors, FS, radii } from '../theme';
import { playerSurname, shortPlayerName } from '../lib/playerNameDisplay';
import { SIM_LOAD_ERROR } from '../lib/simErrorCopy';
import { createQueueSaver, type QueueSaveStatus, type QueueSaver } from '../lib/draftQueueSaver';
import RefreshFailedStrip from './RefreshFailedStrip';

type Panel = 'clock' | 'board' | 'queue' | 'recap' | 'trade';

/**
 * The draft room: ONE compact clock module (a dense status line with the pick action, expanding to needs, best
 * available and auto-pick), who has been drafted (recent picks + mini board) always on the page, and ONE tab row:
 * Clock, Best (search, one filter/sort row), Queue and Recap (your roster by need and the pick log). The pick clock runs only on your turn; at zero,
 * and while AUTO DRAFT is on, your queue goes first and then your chosen mode picks. A pick resolves every AI pick up to your next turn in one call.
 */

export function SimGameDraft({ ctx, onComplete }: { ctx: SimCtx; onComplete: (recap: SimDraftRecap | null) => void }) {
  const { gameId, game, call } = ctx;
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [draft, setDraft] = useState<SimDraftState | null>(null);
  const [hint, setHint] = useState<SimDraftHint | null>(null);
  const [loadState, setLoadState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [queue, dispatchQueue] = useReducer(simQueueReducer, { ids: [] });
  const [players, setPlayers] = useState<Record<string, SimGamePlayer>>({});
  const [panel, setPanel] = useState<Panel>('clock');
  // The trade panel stays mounted once opened, so an offer being built survives a trip to the pick.
  const [tradeSeen, setTradeSeen] = useState(false);
  const [busy, setBusy] = useState<'pick' | 'auto' | null>(null);
  // Optimistic pick: the player just tapped, shown as drafted until the server answers.
  const [optimistic, setOptimistic] = useState<SimGamePlayer | null>(null);
  const pickInFlight = useRef(false);
  // AUTO DRAFT: one switch, usable at any time (the server makes each pick: queue first, then the mode).
  const [autoOn, setAutoOn] = useState(false);
  const [autoMode, setAutoMode] = useState<AutoDraftMode>(AUTO_DRAFT_DEFAULT_MODE);
  // The Auto draft choice is saved with the game (server), so reopening on any device restores it. `saved` is the last value the server
  // confirmed (a failed save puts the switch back to it); `want` is a newer tap waiting for the request in flight.
  const autoSync = useRef<{ saved: { on: boolean; mode: AutoDraftMode }; want: { on: boolean; mode: AutoDraftMode } | null; saving: boolean }>({
    saved: { on: false, mode: AUTO_DRAFT_DEFAULT_MODE },
    want: null,
    saving: false,
  });
  const [turnStart, setTurnStart] = useState<{ pickNo: number; at: number }>({ pickNo: -1, at: 0 });
  const [now, setNow] = useState(() => Date.now());
  // The pick number an auto pick already fired for, so a clock still at zero cannot fire twice for one turn.
  const autoFiredFor = useRef<number | null>(null);
  const [freshPickNos, setFreshPickNos] = useState<number[]>([]);
  // The players that just landed on YOUR roster (kept until the next pick), and whether the sim picked them.
  const [landed, setLanded] = useState<{ ids: string[]; auto: boolean }>({ ids: [], auto: false });
  const [attempt, setAttempt] = useState(0);
  const [fullBoard, setFullBoard] = useState(false);
  const queueLoaded = useRef(false);
  // Saves the queue one request at a time, newest last, a few tries, then "not saved" with Retry (lib/draftQueueSaver.ts).
  const [queueStatus, setQueueStatus] = useState<QueueSaveStatus>('saved');
  const saver = useRef<QueueSaver | null>(null);
  const callRef = useRef(call);
  useEffect(() => {
    callRef.current = call;
  });
  const saveAuto = useCallback(
    async (next: { on: boolean; mode: AutoDraftMode }) => {
      const sync = autoSync.current;
      setAutoOn(next.on);
      setAutoMode(next.mode);
      sync.want = next;
      if (sync.saving) return;
      sync.saving = true;
      while (sync.want) {
        const sending = sync.want;
        sync.want = null;
        const body = await callRef.current(() => api.putSimDraftAutoSetting(gameId, sending));
        if (body) {
          sync.saved = body.auto_draft ?? sending;
        } else {
          sync.want = null; // the call already said why; the switch goes back to what is really saved
          setAutoOn(sync.saved.on);
          setAutoMode(sync.saved.mode);
          break;
        }
      }
      sync.saving = false;
    },
    [gameId],
  );
  useEffect(() => {
    const created = createQueueSaver({
      send: async (ids) => Boolean(await callRef.current(() => api.putSimDraftQueue(gameId, ids))),
      onStatus: setQueueStatus,
    });
    saver.current = created;
    return () => {
      created.dispose();
      if (saver.current === created) saver.current = null;
    };
  }, [gameId]);

  // The first load, and after a conflict/retry.
  useEffect(() => {
    let cancelled = false;
    api
      .getSimDraft(gameId, 'page=1&page_size=1')
      .then((body) => {
        if (cancelled) return;
        if (body.reason) {
          ctx.notify(body.message ?? 'The draft is not ready yet.', 'danger');
          setLoadState('error');
          return;
        }
        setDraft(body.draft ?? null);
        setHint(body.hint ?? null);
        const serverQueue = body.draft?.queue ?? [];
        // A refetch must not overwrite edits not yet saved.
        const unsaved = queueLoaded.current && Boolean(saver.current?.hasUnsaved());
        if (!unsaved) {
          saver.current?.markSaved(serverQueue);
          dispatchQueue({ type: 'set', ids: serverQueue });
        }
        queueLoaded.current = true;
        const savedAuto = body.draft?.auto_draft;
        if (savedAuto && !autoSync.current.saving && !autoSync.current.want) {
          autoSync.current.saved = savedAuto;
          setAutoOn(savedAuto.on);
          setAutoMode(savedAuto.mode);
        }
        if (body.draft) rememberPlayers(body.draft.your_roster, body.draft.picks);
        setLoadState('ready');
      })
      .catch(() => {
        if (!cancelled) setLoadState('error');
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameId, attempt]);

  function rememberPlayers(roster: SimGamePlayer[] | undefined, picks: SimDraftPick[] | undefined) {
    setPlayers((prev) => {
      const next = { ...prev };
      for (const p of roster ?? []) next[p.id] = p;
      for (const pick of picks ?? []) next[pick.player.id] = pick.player;
      return next;
    });
  }

  // Persist the queue shortly after it changes (auto-pick reads it server-side).
  useEffect(() => {
    if (!queueLoaded.current) return;
    saver.current?.request(queue.ids);
  }, [queue.ids]);

  // Best player still on the board by ADP: the bar's avatar line when the server has no pick suggestion for you.
  const [topAvailable, setTopAvailable] = useState<SimGamePlayer | null>(null);
  const madePicks = draft?.picks?.length ?? 0;
  useEffect(() => {
    if (hint || loadState !== 'ready') return;
    let cancelled = false;
    Promise.resolve(api.getSimGamePlayers(gameId, 'status=available&sort=adp&page=1&page_size=1'))
      .then((body) => {
        if (!cancelled) setTopAvailable(body?.items?.[0] ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [gameId, hint, loadState, madePicks, ctx.tick]);

  const [celebrate] = useSimCelebrations();
  const [banner, setBanner] = useState<{ queue: SimDraftPick[]; board: SimDraftPick[] }>({ queue: [], board: [] });
  const applyResult = useCallback(
    (body: { picks?: SimDraftPick[]; draft?: Partial<SimDraftState>; completed?: boolean; recap?: SimDraftRecap | null; game?: typeof game }, auto = false) => {
      const made = body.picks ?? [];
      const mine = new Set((body.draft?.your_roster ?? []).map((p) => p.id));
      setLanded({ ids: made.filter((m) => mine.has(m.player.id)).map((m) => m.player.id), auto });
      setDraft((prev) => {
        if (!prev) return prev;
        const merged = { ...prev, ...(body.draft ?? {}) } as SimDraftState;
        merged.picks = [...(prev.picks ?? []), ...made];
        return merged;
      });
      rememberPlayers(body.draft?.your_roster, made);
      setFreshPickNos(made.map((m) => m.pick_no));
      if (made.length) dispatchQueue({ type: 'prune', taken: made.map((m) => m.player.id) });
      if (body.game) ctx.setGame(body.game);
      ctx.bump();
      if (body.completed) onComplete(body.recap ?? null);
    },
    [ctx, onComplete],
  );

  async function pick(player: SimGamePlayer) {
    // A ref, not state: two taps in one frame must still submit once.
    if (busy || pickInFlight.current) return;
    pickInFlight.current = true;
    setBusy('pick');
    setOptimistic(player);
    const body = await call(() => api.simDraftPick(gameId, player.id, draft?.pick_no));
    setBusy(null);
    pickInFlight.current = false;
    setOptimistic(null);
    if (body) {
      applyResult(body);
      // The pick moment (Celebrations on): a top banner shows your pick, already revealed. Not on the draft's last pick: the recap follows.
      const youId = ctx.game.you?.team_id;
      const mine = youId && !body.completed ? (body.picks ?? []).find((m) => m.team_id === youId) : undefined;
      if (celebrate && mine) setBanner((b) => ({ queue: simBannerPush(b.queue, mine), board: [...(draft?.picks ?? []), ...(body.picks ?? [])].filter((m) => m.team_id === youId) }));
      // Refresh the hint for the next turn.
      api
        .getSimDraft(gameId, 'page=1&page_size=1')
        .then((next) => setHint(next.hint ?? null))
        .catch(() => {});
    } else {
      // Rejected (player_taken / already_picked / clock / offline): roll the row back and reload a fresh board. The call already said
      // the real reason (someone else took him, the clock, no connection) in its own notice; a second generic red one would replace it.
      setAttempt((n) => n + 1);
      ctx.bump();
    }
  }

  /** One auto pick for the turn on the clock (the clock ran out, or AUTO DRAFT is on). Never the whole draft. */
  const autoPickOnce = useCallback(async () => {
    if (pickInFlight.current || autoFiredFor.current === draft?.pick_no) return;
    autoFiredFor.current = draft?.pick_no ?? null;
    pickInFlight.current = true;
    setBusy('auto');
    const body = await call(() => api.simDraftAuto(gameId, { mode: autoMode, once: true, pickNo: draft?.pick_no }));
    setBusy(null);
    pickInFlight.current = false;
    if (body) {
      applyResult(body, true);
    } else {
      autoFiredFor.current = null;
      void saveAuto({ on: false, mode: autoMode }); // a failed auto pick hands control back (and saves it) instead of retrying in a loop
      setTurnStart({ pickNo: draft?.pick_no ?? -1, at: Date.now() });
    }
  }, [call, gameId, autoMode, draft?.pick_no, applyResult, saveAuto]);

  const turnNow = Boolean(draft?.on_the_clock?.is_you) && draft?.status === 'in_progress';
  const completeNow = draft?.status === 'complete';
  // The clock ticks once a second while the draft runs, and every turn of yours starts a fresh one (derived from the pick number).
  useEffect(() => {
    if (completeNow) return;
    let last = Date.now();
    const id = setInterval(() => {
      const t = Date.now();
      // A gap between ticks means the app or tab was in the background: the clock kept counting, but the player gets a fair short grace on return.
      if (t - last > 5000) setTurnStart((prev) => (prev.pickNo < 0 ? prev : { ...prev, at: clockStartAfterReturn(prev.at, t) }));
      last = t;
      setNow(t);
    }, 1000);
    return () => clearInterval(id);
  }, [completeNow]);
  if (turnNow && draft && turnStart.pickNo !== draft.pick_no) {
    // The server stamped when this pick went on the clock: show its seconds left (a person who was away gets a fresh full clock).
    const t = Date.now();
    setTurnStart({ pickNo: draft.pick_no, at: clockStartFromServer(draft.clock, t) ?? t });
  }
  const secondsLeft = turnStart.pickNo === draft?.pick_no ? clockSecondsLeft(turnStart.at, now) : SIM_PICK_CLOCK_SECONDS;
  const busyNow = busy !== null;
  // The clock ran out: the queue first, then your mode.
  useEffect(() => {
    if (game.daily) return; // a Daily draft has no pick clock: it waits for you, and leaving it resumes where you were
    if (!clockExpired({ secondsLeft, onClock: turnNow, complete: completeNow, busy: busyNow })) return;
    const id = setTimeout(() => void autoPickOnce(), 0);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft, turnNow, completeNow, busyNow]);
  // AUTO DRAFT on: every turn of yours is picked for you after a short pause. Switching it off hands control straight back.
  useEffect(() => {
    if (!shouldAutoDraftNow({ enabled: autoOn, onClock: turnNow, complete: completeNow, busy: busyNow })) return;
    const id = setTimeout(() => void autoPickOnce(), AUTO_DRAFT_STEP_MS);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOn, turnNow, completeNow, busyNow, draft?.pick_no]);

  const teamNames = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of draft?.teams ?? []) map[t.team_id] = t.is_you ? `${t.name} (you)` : t.name;
    return map;
  }, [draft?.teams]);

  // Phones (concept A; web twin: SimGameDraft.tsx): the panel tabs live in the bottom pill. On the clock the chip is "Draft T. Okafor"
  // (the suggested pick); otherwise it is Auto draft. Tabs: Clock, Best, Queue, Recap.
  const onClockNow = Boolean(draft?.on_the_clock?.is_you) && draft?.status === 'in_progress';
  // The first tab is the pick itself; a Daily draft has no pick clock, so it is not called one.
  const clockTab = game.daily ? { label: 'Draft', glyph: 'picks' as const } : { label: 'Clock', glyph: 'history' as const };
  const hintName = hint?.player.name?.trim() ?? '';
  const hintShort = hintName ? shortPlayerName(hintName) : '';
  const draftChip = onClockNow && hint && hintShort ? { key: 'draft', label: `Draft ${hintShort}`, busy: busy === 'pick', onPress: () => void pick(hint.player) } : null;
  const tradeOpen = Boolean(draft?.trade?.open);
  const tradeOffers = draft?.trade?.offers?.filter((o) => o.draft?.open !== false).length ?? 0;
  const tradeTab = { key: 'trade' as Panel, label: tradeOffers ? `Trade ${tradeOffers}` : DRAFT_TRADE_WORDS.title, glyph: 'trades' as const };
  function openPanel(next: Panel) {
    if (next === 'trade') setTradeSeen(true);
    setPanel(next);
  }
  const pillOwnsTabs = useBottomPillContext(
    loadState === 'ready' && draft
      ? {
          id: 'sim-draft',
          label: 'Draft panels',
          tabs: [
            { key: 'clock', ...clockTab },
            { key: 'board', label: 'Best', glyph: 'players' },
            { key: 'queue', label: queue.ids.length ? `Queue ${queue.ids.length}` : 'Queue', glyph: 'queue' },
            { key: 'recap', label: 'Recap', glyph: 'recaps' },
            ...(tradeOpen ? [tradeTab] : []),
          ],
          activeKey: panel,
          onSelect: (key) => openPanel(key as Panel),
          primary: draftChip ?? { key: 'auto-pick', label: autoOn ? 'Auto draft on' : 'Auto draft', glyph: 'recommended', disabled: draft.status === 'complete' || busy === 'pick', onPress: () => void saveAuto({ on: !autoOn, mode: autoMode }) },
        }
      : null,
  );

  if (loadState === 'loading') {
    return (
      <View style={common.stack}>
        <SkeletonCard rows={2} />
        <SkeletonCard rows={4} />
      </View>
    );
  }
  if (loadState === 'error' || !draft) {
    return (
      <ErrorState
        title={SIM_LOAD_ERROR.draft}
        message="Check your connection and try again."
        onRetry={() => {
          setLoadState('loading');
          setAttempt((n) => n + 1);
        }}
      />
    );
  }

  const onClock = Boolean(draft.on_the_clock?.is_you) && draft.status === 'in_progress';
  const queued = queue.ids.map((id) => players[id]).filter(Boolean);
  const picks = draft.picks ?? [];
  const recent = [...picks].reverse().slice(0, 40);
  const needs = simRosterNeeds(draft.your_roster, game.settings.slots);

  /** ONE trailing action: Draft while you are on the clock. The Queue toggle is a small chip at the end of the chips line. */
  const boardActions = (player: SimGamePlayer) =>
    onClock ? <SimDraftIconButton icon="checkmark" primary filled={queue.ids[0] === player.id} label={`Draft ${player.name}`} disabled={busy === 'pick'} onPress={() => pick(player)} /> : null;
  const boardChipsExtra = (player: SimGamePlayer) => {
    const inQueue = queue.ids.includes(player.id);
    const full = !inQueue && queue.ids.length >= SIM_QUEUE_MAX;
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ selected: inQueue }}
        accessibilityLabel={inQueue ? `Remove ${player.name} from queue` : full ? `Queue is full, ${SIM_QUEUE_MAX} players` : `Queue ${player.name}`}
        hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
        onPress={() => {
          if (full) {
            ctx.notify(SIM_QUEUE_FULL_TEXT, 'warning');
            return;
          }
          setPlayers((prev) => ({ ...prev, [player.id]: player }));
          dispatchQueue({ type: inQueue ? 'remove' : 'add', id: player.id });
        }}
        style={[styles.queueChip, inQueue && { backgroundColor: colors.accentMuted }]}
      >
        <AppText style={[styles.queueChipText, inQueue && { color: colors.accent }]}>{inQueue ? 'Queued' : full ? 'Queue full' : '+ Queue'}</AppText>
      </Pressable>
    );
  };

  const board = (
    <SimDraftBoard
      gameId={gameId}
      positions={simFilterPositionsFor(game.settings.slots)}
      week={game.week}
      draftedIds={optimistic ? [optimistic.id] : undefined}
      onOpen={ctx.openPlayer}
      actions={boardActions}
      chipsExtra={boardChipsExtra}
      refreshKey={ctx.tick}
      onItems={(items) => setPlayers((prev) => ({ ...prev, ...Object.fromEntries(items.map((p) => [p.id, p])) }))}
    />
  );

  const side = () => {
    if (panel === 'queue') {
      return (
        <View style={common.stack}>
          <SectionHeading title="Queue" caption={`Auto-pick drafts from the top of your queue first. ${queue.ids.length}/${SIM_QUEUE_MAX}`} />
          {queued.length === 0 ? (
            <EmptyState icon="list-outline" title="Nothing queued" subtitle="Tap Queue on any player to line up your picks." />
          ) : (
            queued.map((player, index) => (
              <SimPlayerLine
                key={player.id}
                player={player}
                onOpen={ctx.openPlayer}
                trailing={onClock ? <SimDraftIconButton icon="checkmark-circle" primary filled={index === 0} label={`Draft ${player.name}`} disabled={busy === 'pick'} onPress={() => pick(player)} /> : undefined}
                expandedExtra={
                  <View style={common.wrapRow} testID="queue-controls">
                    <SimDraftIconButton icon="chevron-up" label={`Move ${player.name} up`} disabled={index === 0} onPress={() => dispatchQueue({ type: 'move', id: player.id, delta: -1 })} />
                    <SimDraftIconButton icon="chevron-down" label={`Move ${player.name} down`} disabled={index === queued.length - 1} onPress={() => dispatchQueue({ type: 'move', id: player.id, delta: 1 })} />
                    <SimDraftIconButton icon="close" label={`Remove ${player.name}`} onPress={() => dispatchQueue({ type: 'remove', id: player.id })} />
                  </View>
                }
              />
            ))
          )}
        </View>
      );
    }
    const rosterSection = (
      <View style={common.stack}>
        <SectionHeading title="Your roster" caption={`Starters: ${game.settings.slots.join(', ')}.`} />
        <View style={styles.needs}>
          {needs.map((n) => (
            <View key={n.pos} style={styles.need}>
              <AppText style={common.bodyStrong}>{n.pos}</AppText>
              <AppText style={[styles.needValue, { color: n.have >= n.starters ? colors.success : colors.warning }]}>
                {n.have}/{n.starters}
              </AppText>
            </View>
          ))}
        </View>
        {draft.your_roster.length === 0 ? (
          <EmptyState icon="people-outline" title="No picks yet" subtitle="Tap a player to draft them." />
        ) : (
          draft.your_roster.map((player) => {
            const justLanded = landed.ids.includes(player.id);
            const line = <SimPlayerLine key={player.id} player={player} onOpen={ctx.openPlayer} trailing={justLanded && landed.auto ? <PulseChip label="Auto-picked" /> : undefined} />;
            return justLanded ? <PopIn key={player.id}>{line}</PopIn> : line;
          })
        )}
      </View>
    );
    return (
      <View style={common.stack} testID="draft-recap-panel">
        {rosterSection}
        <SectionHeading title="Pick log" caption="Newest first. Steal and reach compare a pick to its ADP." />
        {recent.length === 0 ? (
          <EmptyState icon="time-outline" title="No picks yet" subtitle="Picks show up here as the draft moves." />
        ) : (
          recent.map((pk) => {
            const line = (
              <SimPlayerLine
                key={pk.pick_no}
                player={pk.player}
                onOpen={ctx.openPlayer}
                extra={
                  <AppText style={common.muted}>
                    #{pk.pick_no} · {teamNames[pk.team_id] ?? 'Team'}
                  </AppText>
                }
                trailing={
                  pk.value_over_adp != null && simValueOverAdpLabel(pk.value_over_adp) ? (
                    <SimToneBadge label={simValueOverAdpLabel(pk.value_over_adp)} tone={simValueOverAdpTone(pk.value_over_adp)} />
                  ) : null
                }
              />
            );
            return freshPickNos.includes(pk.pick_no) ? <FadeInView key={pk.pick_no}>{line}</FadeInView> : line;
          })
        )}
      </View>
    );
  };

  const needPills = simDraftNeedPills(draft.your_roster, game.settings.slots);
  const hintLast = hint ? playerSurname(hint.player.name) : '';
  // The pinned bar's second line: the server's pick for you, else the top ADP player still on the board.
  const barPlayer = hint?.player ?? topAvailable;
  const recentCards = simRecentPickCards(draft, 6);
  // Who survives to your pick: your queue first, then the best-ADP players the board has loaded that are still available (public ADP only).
  const takenIds = new Set(picks.map((pk) => pk.player.id));
  const survivalTargets = [...queued, ...Object.values(players).filter((pl) => pl.adp != null)].filter((pl) => !takenIds.has(pl.id) && !draft.your_roster.some((r) => r.id === pl.id));
  const survival = simDraftSurvival(draft, survivalTargets, needPills);
  const tradeClock = game.daily ? '' : draft.on_the_clock?.is_you ? `You are on the clock ${clockText(secondsLeft)}` : `On the clock: ${draft.on_the_clock?.name ?? 'a team'}. You pick in ${draft.picks_until_you} ${draft.picks_until_you === 1 ? 'pick' : 'picks'}.`;
  return (
    <View style={common.stack}>
      {queueStatus === 'failed' ? (
        <RefreshFailedStrip testID="queue-not-saved" text="Queue not saved. Auto-pick may use an older queue until it saves." onRetry={() => saver.current?.retry()} />
      ) : null}
      {panel === 'clock' ? (
      <CompactModule
        id="draft.clock"
        title={draft.status === 'complete' ? 'Draft' : game.daily ? 'Draft day' : 'Draft clock'}
        testID="draft-clock-module"
        tone="accent"
        persist={false}
        parts={simDraftSummaryParts(draft, game.settings.teams, needPills, { picking: Boolean(optimistic) })}
        preview={
          (
            <View style={common.stack} testID="draft-pinned">
              {draft.status !== 'complete' && barPlayer ? <SimDraftBar model={simDraftBarModel(barPlayer, needPills)} onOpen={() => ctx.openPlayer(barPlayer)} grade={simGradeOf(barPlayer)} action={onClock && hint ? <Button size="sm" label={`Draft ${hintLast}`} loading={busy === 'pick'} onPress={() => pick(hint.player)} /> : null} /> : null}
              {draft.status !== 'complete' ? (
                <View style={styles.autoRow} testID="auto-draft-bar">
                  <AppText style={[common.small, { color: onClock && !game.daily && secondsLeft <= 10 ? colors.warning : colors.accent, fontWeight: '800' }]} testID="pick-clock">
                    {onClock ? (game.daily ? 'Your pick' : `On the clock ${clockText(secondsLeft)}`) : AUTO_DRAFT_COPY.title}
                  </AppText>
                  <View style={styles.autoRow}>
                    <AppText style={common.small}>{onClock ? `${AUTO_DRAFT_COPY.title} ${autoOn ? 'on' : 'off'}` : autoOn ? 'On' : 'Off'}</AppText>
                    <Toggle value={autoOn} onValueChange={(on) => void saveAuto({ on, mode: autoMode })} label="Auto draft" />
                  </View>
                </View>
              ) : null}
              <SimRecentStrip
                cards={recentCards}
                onOpenPlayer={(card) => {
                  const found = players[card.player.id];
                  if (found) ctx.openPlayer(found);
                }}
                onFullBoard={() => setFullBoard(true)}
              />
              <SimSurvivalLine survival={survival} />
              <SimRosterStrip roster={draft.your_roster} slots={game.settings.slots} rosterLimit={game.settings.roster_limit} bench={game.settings.bench} onOpen={ctx.openPlayer} />
            </View>
          )
        }
      >
        {onClock && hint ? (
          <FadeInView>
            <View style={common.tight} testID="draft-hint">
              <AppText style={common.muted}>{hint.why}</AppText>
              <SimPlayerChip player={hint.player} extra={hint.player.grade ? <LetterGrade grade={simGradeOf(hint.player)} size="sm" /> : undefined} />
            </View>
          </FadeInView>
        ) : null}
        <SimDraftHero gameId={gameId} draft={draft} teams={game.settings.teams} slots={game.settings.slots} positions={simPositionsFor(game.settings.slots)} tick={ctx.tick} onOpen={ctx.openPlayer} />
        <View style={common.tight} testID="auto-draft">
          <SegmentedControl options={AUTO_DRAFT_MODES.map((m) => ({ key: m.value, label: m.label }))} active={autoMode} onChange={(key) => void saveAuto({ on: autoOn, mode: key as AutoDraftMode })} />
          <AppText style={common.muted}>
            {autoOn ? AUTO_DRAFT_COPY.on : AUTO_DRAFT_COPY.off} {AUTO_DRAFT_COPY.order}
          </AppText>
        </View>
      </CompactModule>
      ) : null}
      {panel === 'clock' ? <SimDraftOverview draft={draft} teams={game.settings.teams} onFullBoard={() => setFullBoard(true)} /> : null}
      <SimFullBoardSheet open={fullBoard} onClose={() => setFullBoard(false)} draft={draft} teams={game.settings.teams} onOpen={ctx.openPlayer} />
      {pillOwnsTabs ? null : (
      <SegmentedTabBar<Panel>
        options={[
          { key: 'clock', ...clockTab },
          { key: 'board', label: 'Best', glyph: 'players' },
          { key: 'queue', label: `Queue${queue.ids.length ? ` ${queue.ids.length}` : ''}`, glyph: 'queue' },
          { key: 'recap', label: 'Recap', glyph: 'recaps' },
          ...(tradeOpen ? [tradeTab] : []),
        ]}
        active={panel}
        onChange={openPanel}
      />
      )}
      {tradeOpen && (tradeSeen || panel === 'trade') ? (
        <View style={panel === 'trade' ? undefined : { display: 'none' }}>
          <SimDraftTrade ctx={ctx} onClock={Boolean(draft.on_the_clock?.is_you) && draft.status === 'in_progress'} rules={draft.trade?.rules} clockLine={tradeClock} onGoToPick={() => setPanel('clock')} />
        </View>
      ) : null}
      {panel === 'board' ? board : panel === 'clock' || panel === 'trade' ? null : side()}
      {banner.queue.length ? <SimPickBanner queue={banner.queue} board={banner.board} onQueue={(queue) => setBanner((b) => ({ ...b, queue }))} /> : null}
    </View>
  );
}

/** The draft recap: team grades with your best/worst pick, then "Start the season". */
export function SimDraftRecapView({
  recap,
  ctx,
  onStart,
  youTeamId,
  startLabel = 'Start the season',
  heading = 'Your team is set for Week 1.',
}: {
  recap: SimDraftRecap | null;
  /** The solo game's controller; a league draft has none and passes `youTeamId` instead. */
  ctx?: SimCtx;
  onStart: () => void;
  youTeamId?: string | null;
  startLabel?: string;
  heading?: string;
}) {
  const youId = youTeamId ?? ctx?.game.you?.team_id;
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const teams = [...(recap?.teams ?? [])].sort((a, b) => b.starter_projection - a.starter_projection);
  const mine = recap?.your_team ?? teams.find((t) => t.is_you) ?? null;
  const nameOf = (pick: unknown) => (pick as { player?: SimGamePlayer } | null | undefined)?.player;

  return (
    <SimPopIn style={common.stack}>
      <AccentCard accent={colors.success}>
        <AppText style={styles.kicker}>Draft complete</AppText>
        <AppText style={common.title}>{heading}</AppText>
        {mine ? (
          <View style={common.wrapRow}>
            <ToneBadge label={`Draft grade ${mine.grade}`} color={colors.success} />
            <AppText style={common.small}>Starters project {simFmtPts(mine.starter_projection)} a week.</AppText>
          </View>
        ) : null}
        {nameOf(mine?.best_pick) ? (
          <View style={common.stack}>
            <AppText style={common.muted}>Best pick</AppText>
            <SimPlayerChip player={nameOf(mine?.best_pick)!} />
          </View>
        ) : null}
        {nameOf(mine?.worst_pick) ? (
          <View style={common.stack}>
            <AppText style={common.muted}>Biggest reach</AppText>
            <SimPlayerChip player={nameOf(mine?.worst_pick)!} />
          </View>
        ) : null}
        <Button label={startLabel} onPress={onStart} />
      </AccentCard>
      {teams.length > 0 ? (
        <View style={common.stack}>
          <SectionHeading title="How every team drafted" caption="Graded on how strong each team's starting lineup projects." />
          {teams.map((team, index) => (
            <AccentCard key={team.team_id} accent={team.is_you || team.team_id === youId ? colors.accent : colors.borderStrong} compact>
              <View style={common.rowBetween}>
                <AppText style={[common.bodyStrong, common.grow]}>
                  {index + 1}. {team.name}
                </AppText>
                <View style={common.row}>
                  <AppText style={common.muted}>{simFmtPts(team.starter_projection)}</AppText>
                  <ToneBadge label={team.grade} color={colors.accent} size="xs" />
                </View>
              </View>
            </AccentCard>
          ))}
        </View>
      ) : null}
    </SimPopIn>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    kicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary },
    autoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    queueChip: { minHeight: 24, paddingHorizontal: spacing.sm, borderRadius: radii.pill, justifyContent: 'center', backgroundColor: colors.glassInput },
    queueChipText: { fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
    needs: { flexDirection: 'row', gap: spacing.sm },
    need: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: spacing.sm,
      borderRadius: radii.pill,
      backgroundColor: colors.glass,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.glassBorder,
    },
    needValue: { fontSize: FS.bodyLg, fontWeight: '800' },
  });
}
