import { plural } from '../lib/displayFormat';
import React, { useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Button from './Button';
import CompactModule from './CompactModule';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import { LetterGrade } from './LetterGrade';
import RefreshFailedStrip from './RefreshFailedStrip';
import SectionHeading from './SectionHeading';
import SegmentedTabBar from './SegmentedTabBar';
import { Sheet } from './Sheet';
import { SimDraftBar } from './SimDraftBar';
import { SimDraftBoard, SimDraftIconButton } from './SimDraftBoard';
import { SimDraftGrid } from './SimDraftGrid';
import { SimDraftOverview, SimFullBoardSheet, SimRecentStrip } from './SimDraftOverview';
import { SimDraftRecapView } from './SimGameDraft';
import { DRAFT_TRADE_WORDS } from './SimDraftTrade';
import { SimLeagueScreens } from './SimLeagueGame';
import { SimPlayerChip, SimPlayerLine, SimRealContext, SimSectionTitle, SimToneBadge, createSimStyles } from './SimGameParts';
import { simShowsProjections } from '../lib/simSource';
import { LeagueScroll } from './SimLeagueChrome';
import { useDraftRoom, useTicker } from './SimLeagueDraftHooks';
import { RoomDraftCard } from './SimDraftCard';
import Surface from './GlassCard';
import { SimLeagueReplaceWithStandings } from './SimLeagueReplace';
import { SimLeagueDraftCommissioner, SimLeagueDraftTeams, SimLeagueScheduled } from './SimLeagueDraftParts';
import { SimRosterStrip } from './SimRosterStrip';
import { SkeletonCard } from './Skeleton';
import Toggle from './Toggle';
import { useNotice } from './NoticeToast';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import { clockText } from '../lib/autoDraft';
import { useDraftAnnouncements } from '../lib/useDraftAnnouncements';
import { useBottomPillContext } from '../lib/useBottomPillContext.ts';
import { createQueueSaver, type QueueSaveStatus, type QueueSaver } from '../lib/draftQueueSaver';
import { playerSurname, shortPlayerName } from '../lib/playerNameDisplay';
import { simDraftBarModel, simDraftNeedPills, simDraftSummaryParts, simRecentPickCards } from '../lib/simDraft';
import { SIM_QUEUE_FULL_TEXT, SIM_QUEUE_MAX, simPositionsFor, simQueueReducer, simRosterNeeds, simValueOverAdpLabel, simValueOverAdpTone, type SimGamePlayer } from '../lib/simGame';
import { simGradeOf } from '../lib/simGrade';
import { simErrorText } from '../lib/simErrorText';
import {
  DRAFT_AUTO_EARLY_OFF,
  DRAFT_AUTO_EARLY_ON,
  DRAFT_AUTO_MISSED,
  DRAFT_AUTO_NOTE,
  DRAFT_GO_TO_LEAGUE,
  DRAFT_LOAD_ERROR,
  DRAFT_ON_CLOCK,
  DRAFT_PAUSED,
  DRAFT_PAUSED_NOTE,
  DRAFT_QUEUE_NOT_SAVED,
  clockSecondsLeft,
  commissionerRoute,
  createPickGate,
  draftReasonMessage,
  isOnTheClock,
  roomPlayer,
  roomRecap,
  roomToDraftState,
  teamLabel,
  teamTag,
  type CommissionerKey,
  type DraftRoom,
  type RoomRowPlayer,
} from '../lib/simLeagueDraft';
import { FS, radii, spacing, type ThemeColors } from '../theme';

/**
 * The live draft room of a friend or real league. It is the SOLO draft's screens (grid, pinned bar, recent strip, board, queue, roster, recap)
 * fed from the room by ONE adapter (lib/simLeagueDraft.ts roomToDraftState), plus what only a room with other people has: the server clock,
 * who is here, AI GM and autopick labels, and the commissioner's controls. Web twin: web-next/src/components/SimLeagueDraft.tsx.
 */
type Panel = 'clock' | 'board' | 'queue' | 'team' | 'trade';

export function SimLeagueDraft({ id, onOpenLeague, onStandings }: { id: string; onOpenLeague: () => void; onStandings: () => void }) {
  const { room, offsetMs, status, feed } = useDraftRoom(id);
  // A league with no live draft open or coming has no draft room to show (and no entry to one): open the standings, replacing this page so Back is not trapped.
  if (status.phase === 'gone') return <SimLeagueReplaceWithStandings onGo={onStandings} />;
  if (!room) {
    if (status.phase === 'error') {
      return (
        <LeagueScroll>
          <ErrorState title={DRAFT_LOAD_ERROR} message="Check your connection and try again." onRetry={() => feed.current?.refresh({ room: true })} />
        </LeagueScroll>
      );
    }
    return (
      <LeagueScroll>
        <SkeletonCard rows={2} />
        <SkeletonCard rows={4} />
      </LeagueScroll>
    );
  }
  return (
    <LeagueScroll>
      {/* The room's own capabilities decide it: a real NFL league has no projection, grade or ADP value, so no row, bar or sheet draws one. */}
      <SimRealContext.Provider value={room.caps?.real === true}>
        <DraftRoomView id={id} room={room} offsetMs={offsetMs} behind={status.problem ? status.message : ''} onRefresh={(roomToo) => feed.current?.refresh({ room: roomToo })} onOpenLeague={onOpenLeague} />
      </SimRealContext.Provider>
    </LeagueScroll>
  );
}

function DraftRoomView({ id, room, offsetMs, behind, onRefresh, onOpenLeague }: { id: string; room: DraftRoom; offsetMs: number; behind: string; onRefresh: (room?: boolean) => void; onOpenLeague: () => void }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const notify = useNotice();
  const now = useTicker(500, room.state !== 'complete');
  const [panel, setPanel] = useState<Panel>('clock');
  // The trade panel stays mounted once opened, so an offer being built survives a trip to the pick.
  const [tradeSeen, setTradeSeen] = useState(false);
  const [fullBoard, setFullBoard] = useState(false);
  const [sheet, setSheet] = useState<RoomRowPlayer | null>(null);
  const [queue, dispatchQueue] = useReducer(simQueueReducer, { ids: [] });
  const [added, setPlayers] = useState<Record<string, RoomRowPlayer>>({});
  const [queueStatus, setQueueStatus] = useState<QueueSaveStatus>('saved');
  const [pickBusy, setPickBusy] = useState<string | null>(null);
  const [unsent, setUnsent] = useState<{ player: RoomRowPlayer; message: string } | null>(null);
  const [optimisticPick, setOptimistic] = useState<string | null>(null);
  const [autoBusy, setAutoBusy] = useState(false);
  const [command, setCommand] = useState<CommissionerKey | null>(null);
  const [missing, setMissing] = useState<string[] | null>(null);
  const saver = useRef<QueueSaver | null>(null);
  const queueLoaded = useRef(false);

  const you = room.you ?? null;
  const slots = useMemo(() => room.draft.slots ?? [], [room.draft.slots]);
  const teamCount = room.teams?.length ?? 0;
  const secondsLeft = clockSecondsLeft(room.clock, room.state, offsetMs, now);
  const onClock = isOnTheClock(room);
  const draft = useMemo(() => roomToDraftState(room, queue.ids), [room, queue.ids]);
  const taken = useMemo(() => new Set((room.picks ?? []).map((p) => p.player.id)), [room.picks]);
  // A pick on screen as drafted stops being "picking" once the room says so.
  const optimistic = optimisticPick && !taken.has(optimisticPick) ? optimisticPick : null;

  // Every player the room has shown (the queue, the best list and the picks), plus the ones the board and the sheet added.
  const shown = useMemo(() => {
    const next: Record<string, RoomRowPlayer> = {};
    for (const p of room.my_queue ?? []) next[p.id] = roomPlayer(p);
    for (const p of room.best?.items ?? []) next[p.id] = roomPlayer(p);
    for (const p of room.picks ?? []) next[p.player.id] = roomPlayer(p.player);
    return next;
  }, [room.my_queue, room.best, room.picks]);
  const players = useMemo(() => ({ ...added, ...shown }), [added, shown]);

  // The queue is saved one request at a time (lib/draftQueueSaver.ts); the server's copy only replaces the screen's when nothing is waiting to save.
  useEffect(() => {
    const created = createQueueSaver({
      send: async (ids) => {
        try {
          return Boolean((await api.leagueDraftQueue(id, ids)).ok);
        } catch {
          return false;
        }
      },
      onStatus: setQueueStatus,
    });
    saver.current = created;
    return () => {
      created.dispose();
      if (saver.current === created) saver.current = null;
    };
  }, [id]);
  const serverQueue = useMemo(() => (room.my_queue ?? []).map((p) => p.id), [room.my_queue]);
  useEffect(() => {
    if (queueLoaded.current && saver.current?.hasUnsaved()) return;
    saver.current?.markSaved(serverQueue);
    dispatchQueue({ type: 'set', ids: serverQueue });
    queueLoaded.current = true;
  }, [serverQueue]);
  useEffect(() => {
    if (queueLoaded.current) saver.current?.request(queue.ids);
  }, [queue.ids]);
  useEffect(() => {
    if (taken.size) dispatchQueue({ type: 'prune', taken: [...taken] });
  }, [taken]);

  const gate = useMemo(() => createPickGate((pid, commandId) => api.leagueDraftPick(id, pid, commandId)), [id]);

  const pick = useCallback(
    async (player: RoomRowPlayer) => {
      if (gate.pending()) return;
      setPickBusy(player.id);
      setOptimistic(player.id);
      setUnsent(null);
      const out = await gate.tap(player.id);
      setPickBusy(null);
      if (out.kind === 'ignored') return;
      if (out.kind === 'picked') {
        notify(`Drafted ${player.name}`, 'success');
        setSheet(null);
      } else {
        setOptimistic(null);
        if (out.kind === 'unsent' || out.kind === 'limited') setUnsent({ player, message: out.message });
        else notify(out.message, 'error');
      }
      onRefresh(true);
    },
    [gate, onRefresh, notify],
  );

  const setAuto = useCallback(
    async (on: boolean) => {
      if (autoBusy) return;
      setAutoBusy(true);
      try {
        const out = await api.leagueDraftAuto(id, on);
        if (!out.ok) notify(draftReasonMessage(out.reason, out.message), 'error');
      } catch (error) {
        notify(simErrorText(error, 'Could not change autopick. Try again.'), 'error');
      } finally {
        setAutoBusy(false);
        onRefresh(true);
      }
    },
    [autoBusy, id, onRefresh, notify],
  );

  const runCommand = useCallback(
    async (key: CommissionerKey) => {
      if (command) return;
      setCommand(key);
      try {
        const { route, body } = commissionerRoute(key);
        const out = await api.leagueDraftCommand(id, route, body);
        if (key === 'start' && out.reason === 'not_everyone_here' && out.waiting_for?.length) setMissing(out.waiting_for); // ask first, naming them
        else if (!out.ok) notify(draftReasonMessage(out.reason, out.message), 'error');
        else setMissing(null);
      } catch (error) {
        notify(simErrorText(error, 'Could not do that. Try again.'), 'error');
      } finally {
        setCommand(null);
        onRefresh(true);
      }
    },
    [command, id, onRefresh, notify],
  );

  /** The commissioner's new time per pick, while the draft is paused. */
  const setPickTime = useCallback(
    async (seconds: number) => {
      if (command || seconds === room.draft.seconds) return;
      try {
        const out = await api.leagueDraftCommand(id, 'settings', { seconds });
        if (!out.ok) notify(draftReasonMessage(out.reason, out.message), 'error');
      } catch (error) {
        notify(simErrorText(error, 'Could not change the time per pick. Try again.'), 'error');
      } finally {
        onRefresh(true);
      }
    },
    [command, id, onRefresh, notify, room.draft.seconds],
  );

  const toggleQueue = useCallback(
    (player: RoomRowPlayer) => {
      const inQueue = queue.ids.includes(player.id);
      if (!inQueue && queue.ids.length >= SIM_QUEUE_MAX) {
        notify(SIM_QUEUE_FULL_TEXT, 'info');
        return;
      }
      setPlayers((prev) => ({ ...prev, [player.id]: player }));
      dispatchQueue({ type: inQueue ? 'remove' : 'add', id: player.id });
    },
    [queue.ids, notify],
  );

  const need = simDraftNeedPills(draft.your_roster, slots);
  const needs = simRosterNeeds(draft.your_roster, slots);
  const queued = queue.ids.map((pid) => players[pid]).filter(Boolean);
  const names = useMemo(() => Object.fromEntries((room.teams ?? []).map((t) => [t.team_id, t])), [room.teams]);
  const holder = room.clock ? names[room.clock.team_id] : undefined;
  const autoOn = Boolean(you?.auto);

  // The draft room speaks for a screen reader (lib/draftAnnounce.ts): your turn once, each new pick once, 30 and 10 seconds on your own clock.
  const spokenPicks = useMemo(
    () =>
      (room.picks ?? []).map((pk) => ({
        id: String(pk.n),
        text: `Pick ${pk.n}: ${teamLabel(names[pk.team_id])} takes ${pk.player.name}${pk.player.pos ? `, ${pk.player.pos}` : ''}.`,
      })),
    [room.picks, names],
  );
  useDraftAnnouncements({ picks: spokenPicks, onClock, secondsLeft, turnKey: room.clock ? `${room.clock.team_id}:${room.picks_made ?? room.picks?.length ?? 0}` : null });

  // The player the bar offers: the head of your queue, else the best player your team can take.
  const suggestion: { player: RoomRowPlayer; kicker: string } | null = (() => {
    const fromQueue = queued.find((p) => !taken.has(p.id));
    if (fromQueue) return { player: fromQueue, kicker: 'Next in your queue' };
    const best = (room.best?.items ?? []).find((p) => p.fits !== false) ?? room.best?.items?.[0];
    return best ? { player: roomPlayer(best), kicker: 'Best available' } : null;
  })();
  // The panel tabs live in the bottom bar, as in the solo draft; on the clock its button drafts the suggested player. Web twin: SimLeagueDraft.tsx.
  const short = suggestion ? shortPlayerName(suggestion.player.name) : '';
  const inRoom = room.state === 'live' || room.state === 'paused';
  const tabs = [
    { key: 'clock' as const, label: 'Clock', glyph: 'history' as const },
    { key: 'board' as const, label: 'Best', glyph: 'players' as const },
    { key: 'queue' as const, label: `Queue${queue.ids.length ? ` ${queue.ids.length}` : ''}`, glyph: 'queue' as const },
    { key: 'team' as const, label: 'Team', glyph: 'recaps' as const },
    ...(room.trade?.open ? [{ key: 'trade' as const, label: DRAFT_TRADE_WORDS.title, glyph: 'trades' as const }] : []),
  ];
  function openPanel(next: Panel) {
    if (next === 'trade') setTradeSeen(true);
    setPanel(next);
  }
  const pillOwnsTabs = useBottomPillContext(
    inRoom
      ? {
          id: 'league-draft',
          label: 'Draft panels',
          tabs,
          activeKey: panel,
          onSelect: (key) => openPanel(key as Panel),
          primary: onClock && suggestion
            ? { key: 'draft', label: `Draft ${short}`, busy: Boolean(pickBusy), onPress: () => void pick(suggestion.player) }
            : { key: 'autopick', label: autoOn ? 'Autopick on' : 'Autopick', glyph: 'recommended', disabled: autoBusy, onPress: () => void setAuto(!autoOn) },
        }
      : null,
  );

  const loadBest = useCallback(
    async (query: string, signal: AbortSignal) => {
      const q = new URLSearchParams(query);
      const params = new URLSearchParams({ page: q.get('page') ?? '1', page_size: q.get('page_size') ?? '25', only: 'players' });
      if (q.get('q')) params.set('q', q.get('q') as string);
      if (q.get('pos')) params.set('pos', q.get('pos') as string);
      const body = await api.getLeagueDraft(id, params.toString(), signal);
      if (!body.ok || !body.best) throw new Error(body.message ?? DRAFT_LOAD_ERROR);
      return { items: body.best.items.map(roomPlayer), total: body.best.total };
    },
    [id],
  );
  // The board re-reads when the number of picks changes, at most every few seconds, so a busy draft does not eat the read limit.
  const boardKey = useThrottledKey(room.picks_made ?? 0, 6000);

  if (room.state === 'complete') {
    return (
      <View style={common.stack}>
        {room.caps?.real ? (
          // No projection exists in a real league, so no team is graded and no pick is a steal or a reach: the board and the way on are all it shows.
          <View style={common.stack}>
            <AppText variant="heading">Your team is set.</AppText>
            <Button label={DRAFT_GO_TO_LEAGUE} onPress={onOpenLeague} />
          </View>
        ) : (
          <SimDraftRecapView recap={roomRecap(room)} youTeamId={you?.team_id} onStart={onOpenLeague} startLabel={DRAFT_GO_TO_LEAGUE} heading="Your team is set." />
        )}
        <SimDraftGrid draft={draft} teams={teamCount} onOpen={(p) => setSheet(p as RoomRowPlayer)} />
        <LeaguePlayerSheet player={sheet} onClose={() => setSheet(null)} />
      </View>
    );
  }

  const rowActions = (player: SimGamePlayer) => {
    const row = player as RoomRowPlayer;
    return onClock ? <SimDraftIconButton icon="checkmark" primary filled={queue.ids[0] === player.id} label={`Draft ${player.name}`} disabled={row.fits === false || Boolean(pickBusy)} onPress={() => pick(row)} /> : (
      <SimDraftIconButton icon={queue.ids.includes(player.id) ? 'bookmark' : 'bookmark-outline'} active={queue.ids.includes(player.id)} label={queue.ids.includes(player.id) ? `Remove ${player.name} from queue` : `Queue ${player.name}`} onPress={() => toggleQueue(row)} />
    );
  };
  const rowChips = (player: SimGamePlayer) => {
    const row = player as RoomRowPlayer;
    const inQueue = queue.ids.includes(player.id);
    const full = !inQueue && queue.ids.length >= SIM_QUEUE_MAX;
    return (
      <View style={common.wrapRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ selected: inQueue }}
          accessibilityLabel={inQueue ? `Remove ${player.name} from queue` : full ? `Queue is full, ${SIM_QUEUE_MAX} players` : `Queue ${player.name}`}
          hitSlop={{ top: 10, bottom: 10, left: 6, right: 6 }}
          onPress={() => toggleQueue(row)}
          style={[styles.queueChip, inQueue && { backgroundColor: colors.accentMuted }]}
        >
          <AppText style={[styles.queueChipText, inQueue && { color: colors.accent }]}>{inQueue ? 'Queued' : full ? 'Queue full' : '+ Queue'}</AppText>
        </Pressable>
        {row.fits === false ? <AppText style={common.muted}>Does not fit your lineup right now</AppText> : null}
      </View>
    );
  };

  const board = (
    <SimDraftBoard
      gameId=""
      load={loadBest}
      hideIds={taken}
      showSort={false}
      positions={simPositionsFor(slots).map((pos) => ({ label: pos, value: pos }))}
      draftedIds={optimistic ? [optimistic] : undefined}
      onOpen={(p) => setSheet(p as RoomRowPlayer)}
      actions={rowActions}
      chipsExtra={rowChips}
      refreshKey={boardKey}
      onItems={(items) => setPlayers((prev) => ({ ...prev, ...Object.fromEntries(items.map((p) => [p.id, p as RoomRowPlayer])) }))}
    />
  );

  const queuePanel = (
    <View style={common.stack}>
      <SimSectionTitle glyph="checklist" title="Queue" caption={`${DRAFT_AUTO_NOTE} ${queue.ids.length}/${SIM_QUEUE_MAX}`} />
      {queued.length === 0 ? (
        <EmptyState icon="list-outline" title="Nothing queued" subtitle="Tap Queue on any player to line up your picks." />
      ) : (
        queued.map((player, index) => (
          <SimPlayerLine
            key={player.id}
            player={player}
            onOpen={(p) => setSheet(p as RoomRowPlayer)}
            trailing={onClock ? <SimDraftIconButton icon="checkmark-circle" primary filled={index === 0} label={`Draft ${player.name}`} disabled={Boolean(pickBusy)} onPress={() => pick(player)} /> : undefined}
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

  const recent = [...(draft.picks ?? [])].reverse().slice(0, 40);
  const teamPanel = (
    <View style={common.stack} testID="draft-team-panel">
      <SectionHeading title="Your roster" caption={`Starters: ${slots.join(', ')}.`} />
      {needs.length ? (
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
      ) : null}
      {draft.your_roster.length === 0 ? (
        <EmptyState icon="people-outline" title="No picks yet" subtitle="Tap a player to draft them." />
      ) : (
        draft.your_roster.map((player) => <SimPlayerLine key={player.id} player={player} onOpen={(p) => setSheet(p as RoomRowPlayer)} />)
      )}
      <SectionHeading title="Pick log" caption={simShowsProjections(room.caps) ? 'Newest first. Steal and reach compare a pick to its ADP.' : 'Newest first.'} />
      {recent.length === 0 ? (
        <EmptyState icon="time-outline" title="No picks yet" subtitle="Picks show up here as the draft moves." />
      ) : (
        recent.map((pk) => {
          const owner = names[pk.team_id];
          const tag = owner?.is_ai ? ' · AI GM' : pk.auto ? ' · Autopick' : '';
          return (
            <SimPlayerLine
              key={pk.pick_no}
              player={pk.player}
              onOpen={(p) => setSheet(p as RoomRowPlayer)}
              extra={<AppText style={common.muted}>#{pk.pick_no} · {teamLabel(owner)}{tag}</AppText>}
              trailing={pk.value_over_adp != null && simValueOverAdpLabel(pk.value_over_adp) ? <SimToneBadge label={simValueOverAdpLabel(pk.value_over_adp)} tone={simValueOverAdpTone(pk.value_over_adp)} /> : null}
            />
          );
        })
      )}
    </View>
  );

  const recentCards = simRecentPickCards(draft, 6);
  const barPlayer = suggestion?.player ?? null;
  const last = barPlayer ? playerSurname(barPlayer.name) : '';
  const clockLine = (
    <View style={common.tight} testID="draft-status">
      {room.state === 'paused' ? (
        <>
          <AppText style={[common.bodyStrong, { color: colors.warning }]} accessibilityRole="alert">{DRAFT_PAUSED}</AppText>
          <AppText style={common.small}>{DRAFT_PAUSED_NOTE}</AppText>
        </>
      ) : null}
      <View style={common.rowBetween}>
        {onClock ? (
          <AppText style={[common.title, { color: colors.accent }]} testID="on-the-clock">{DRAFT_ON_CLOCK}</AppText>
        ) : (
          <AppText style={[common.bodyStrong, common.grow]} testID="who-is-up">
            {holder ? `${teamLabel(holder)}${teamTag(holder) ? ` (${teamTag(holder)})` : ''} is picking` : 'Waiting for the next pick'}
          </AppText>
        )}
        {secondsLeft !== null ? (
          <AppText accessibilityRole="timer" style={[common.title, styles.clock, { color: secondsLeft <= 10 && room.state === 'live' ? colors.warning : onClock ? colors.accent : colors.textPrimary }]} testID="pick-clock">
            {clockText(secondsLeft)}
          </AppText>
        ) : null}
      </View>
      {room.clock?.time_added ? <AppText style={common.muted}>Time was added to this pick.</AppText> : null}
    </View>
  );
  const header = (
    <CompactModule
      id="league.draft.clock"
      title="Draft clock"
      testID="draft-clock-module"
      tone="accent"
      persist={false}
      parts={simDraftSummaryParts(draft, teamCount, need, { picking: Boolean(pickBusy) })}
      preview={
        <View style={common.stack} testID="draft-pinned">
          {clockLine}
          {barPlayer ? (
            <SimDraftBar
              model={simDraftBarModel(barPlayer, need)}
              kicker={suggestion?.kicker}
              onOpen={() => setSheet(barPlayer)}
              grade={simGradeOf(barPlayer)}
              action={onClock ? <Button size="sm" label={`Draft ${last}`} loading={pickBusy === barPlayer.id} disabled={Boolean(pickBusy)} onPress={() => pick(barPlayer)} /> : null}
            />
          ) : null}
          {unsent ? (
            <View style={common.tight} accessibilityRole="alert" testID="pick-unsent">
              <AppText style={[common.small, { color: colors.warning }]}>{unsent.message}</AppText>
              <Button size="sm" variant="secondary" label={`Try again: ${unsent.player.name}`} loading={pickBusy === unsent.player.id} onPress={() => pick(unsent.player)} />
            </View>
          ) : null}
          <View style={styles.autoRow} testID="auto-draft-bar">
            <AppText style={common.bodyStrong}>Autopick</AppText>
            <View style={styles.autoRow}>
              <AppText style={common.small}>{autoOn ? 'On' : 'Off'}</AppText>
              <Toggle value={autoOn} disabled={autoBusy} onValueChange={(on) => void setAuto(on)} label="Autopick" />
            </View>
          </View>
          {autoOn && (you?.missed_in_a_row ?? 0) >= 2 ? <AppText style={common.muted}>{DRAFT_AUTO_MISSED}</AppText> : null}
          <SimRecentStrip
            cards={recentCards}
            onOpenPlayer={(card) => {
              const found = players[card.player.id];
              if (found) setSheet(found);
            }}
            onFullBoard={() => setFullBoard(true)}
          />
          <SimRosterStrip roster={draft.your_roster} slots={slots} rosterLimit={room.draft.roster_limit ?? slots.length} bench={room.draft.bench} onOpen={(p) => setSheet(p as RoomRowPlayer)} />
        </View>
      }
    >
      <AppText style={common.muted}>{autoOn ? 'Autopick is on. It takes your queue first, then the best player that fits.' : DRAFT_AUTO_NOTE}</AppText>
    </CompactModule>
  );

  const failedStrip = queueStatus === 'failed' ? <RefreshFailedStrip testID="queue-not-saved" text={DRAFT_QUEUE_NOT_SAVED} onRetry={() => saver.current?.retry()} /> : null;
  const behindStrip = behind ? <AppText style={common.small} accessibilityRole="alert" testID="draft-behind">{behind}</AppText> : null;
  const commissioner = <SimLeagueDraftCommissioner room={room} busy={command} onRun={(key) => void runCommand(key)} missing={missing} onCancelStart={() => setMissing(null)} onPickTime={(s) => void setPickTime(s)} />;

  if (room.state === 'scheduled') {
    return (
      <View style={common.stack}>
        {behindStrip}
        <SimLeagueScheduled
          room={room}
          offsetMs={offsetMs}
          now={now}
          autopick={
            <Surface>
              <View style={common.tight} testID="draft-autopick-early">
                <View style={styles.autoRow}>
                  <AppText style={common.bodyStrong}>Autopick</AppText>
                  <View style={styles.autoRow}>
                    <AppText style={common.small}>{autoOn ? 'On' : 'Off'}</AppText>
                    <Toggle value={autoOn} disabled={autoBusy} onValueChange={(on) => void setAuto(on)} label="Autopick" />
                  </View>
                </View>
                <AppText style={common.small}>{autoOn ? DRAFT_AUTO_EARLY_ON : DRAFT_AUTO_EARLY_OFF}</AppText>
              </View>
            </Surface>
          }
          commissioner={
            <>
              <RoomDraftCard room={room} leagueId={id} onSaved={() => onRefresh(true)} />
              {commissioner}
            </>
          }
          queue={
            <View style={common.stack}>
              {failedStrip}
              {queuePanel}
              <SimSectionTitle glyph="people" title="Players" caption="Tap Queue to line up your first picks." />
              {board}
            </View>
          }
        />
        <LeaguePlayerSheet player={sheet} onClose={() => setSheet(null)} queued={sheet ? queue.ids.includes(sheet.id) : false} onToggleQueue={toggleQueue} />
      </View>
    );
  }

  return (
    <View style={common.stack}>
      {behindStrip}
      {failedStrip}
      {pillOwnsTabs ? null : <SegmentedTabBar<Panel> options={tabs} active={panel} onChange={openPanel} />}
      {panel === 'clock' ? header : null}
      {panel === 'clock' ? commissioner : null}
      {panel === 'clock' ? <SimLeagueDraftTeams room={room} /> : null}
      {panel === 'clock' ? <SimDraftOverview draft={draft} teams={teamCount} onFullBoard={() => setFullBoard(true)} /> : null}
      <SimFullBoardSheet open={fullBoard} onClose={() => setFullBoard(false)} draft={draft} teams={teamCount} onOpen={(p) => setSheet(p as RoomRowPlayer)} />
      {room.trade?.open && (tradeSeen || panel === 'trade') ? (
        <View style={panel === 'trade' ? undefined : { display: 'none' }}>
          <SimLeagueScreens id={id} screen="draft" onTab={() => setPanel('clock')} fallback={null} draftTrade={{ onClock, clockLine: room.state === 'live' ? (onClock ? `You are on the clock ${clockText(secondsLeft ?? 0)}` : `On the clock ${clockText(secondsLeft ?? 0)}`) : 'The draft is paused.', onGoToPick: () => setPanel('clock') }} />
        </View>
      ) : null}
      {panel === 'board' ? board : panel === 'queue' ? queuePanel : panel === 'team' ? teamPanel : null}
      <LeaguePlayerSheet player={sheet} onClose={() => setSheet(null)} onClock={onClock} busy={Boolean(pickBusy)} onDraft={(p) => void pick(p)} queued={sheet ? queue.ids.includes(sheet.id) : false} onToggleQueue={toggleQueue} />
    </View>
  );
}

/** A number that follows `value`, but changes at most once in `ms`: the board's own reads are paced by it. */
function useThrottledKey(value: number, ms: number): number {
  const [key, setKey] = useState(0);
  const last = useRef(0);
  const seen = useRef(value);
  useEffect(() => {
    if (value === seen.current) return undefined;
    seen.current = value;
    const wait = Math.max(0, last.current + ms - Date.now());
    const timer = setTimeout(() => {
      last.current = Date.now();
      setKey((k) => k + 1);
    }, wait);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return key;
}

/** Tap a player anywhere in the draft: who he is, what he is worth to your team, and Draft or Queue. */
function LeaguePlayerSheet({
  player,
  onClose,
  onClock = false,
  busy = false,
  onDraft,
  queued = false,
  onToggleQueue,
}: {
  player: RoomRowPlayer | null;
  onClose: () => void;
  onClock?: boolean;
  busy?: boolean;
  onDraft?: (player: RoomRowPlayer) => void;
  queued?: boolean;
  onToggleQueue?: (player: RoomRowPlayer) => void;
}) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const grade = player ? simGradeOf(player) : null;
  const real = useContext(SimRealContext);
  const rank = (player as (RoomRowPlayer & { overall_rank?: number | null }) | null)?.overall_rank;
  const facts: [string, string][] = player
    ? [
        ['Team', player.team ?? 'Free agent'],
        ...(real && player.age == null ? [] : [['Age', player.age != null ? String(Math.floor(player.age)) : 'Not listed'] as [string, string]]),
        ...(real && player.bye_week == null ? [] : [['Bye week', player.bye_week != null ? `Week ${player.bye_week}` : 'Not listed'] as [string, string]]),
        ...(real ? (rank ? [['Overall rank', `#${rank}`] as [string, string]] : []) : [['Projection', player.projection ? `${player.projection.toFixed(1)} a game` : 'Not listed'] as [string, string]]),
        ['Status', player.status === 'out' ? (player.out_weeks > 0 ? `Out ${plural(player.out_weeks, 'week')}` : 'Out') : 'Healthy'],
      ]
    : [];
  return (
    <Sheet open={Boolean(player)} onClose={onClose} title={player?.name ?? 'Player'} size="sm">
      {player ? (
        <View style={common.stack} testID="league-draft-player">
          <SimPlayerChip player={player} size={48} nonInteractive="This is the player's own sheet" extra={grade?.grade ? <LetterGrade grade={grade} size="md" /> : undefined} />
          {facts.map(([label, value]) => (
            <View key={label} style={common.rowBetween}>
              <AppText style={common.muted}>{label}</AppText>
              <AppText style={common.bodyStrong}>{value}</AppText>
            </View>
          ))}
          {player.fits === false ? <AppText style={common.small}>This player does not fit your team right now. You still have starting spots to fill.</AppText> : null}
          {onClock && onDraft ? <Button label={`Draft ${player.name}`} loading={busy} disabled={player.fits === false} onPress={() => onDraft(player)} /> : null}
          {onToggleQueue ? <Button variant="secondary" label={queued ? 'Remove from queue' : 'Add to queue'} onPress={() => onToggleQueue(player)} /> : null}
        </View>
      ) : null}
    </Sheet>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    autoRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm },
    clock: { fontVariant: ['tabular-nums'] },
    queueChip: { minHeight: 24, paddingHorizontal: spacing.sm, borderRadius: radii.pill, justifyContent: 'center', backgroundColor: colors.glassInput },
    queueChipText: { fontSize: FS.caption, fontWeight: '700', color: colors.textSecondary },
    needs: { flexDirection: 'row', gap: spacing.sm },
    need: { flex: 1, alignItems: 'center', paddingVertical: spacing.sm, borderRadius: radii.pill, backgroundColor: colors.glass, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.glassBorder },
    needValue: { fontSize: FS.bodyLg, fontWeight: '800' },
  });
}
