import React, { useMemo, useRef, useState } from 'react';
import { View } from 'react-native';

import Button from './Button';
import ProgressiveRows from './ProgressiveRows';

import HoldWhileClosing from './HoldWhileClosing';
import AppText from './AppText';

import { SimCollapse } from './SimGameDynastyParts';
import { SIM_PLAYER_ROW_HEIGHT, SimRosterLine, SimSheet, createSimStyles, type SimCtx } from './SimGameParts';
import type { SimMoveHandle } from './SimMoveStrip';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import {
  simBlockable,
  simGameGate,
  simMakeRoomOptions,
  simMoveNeedsRoom,
  simReserveReasonText,
  simReserveUsedLine,
  type SimGamePlayer,
  type SimSwapTarget,
  type SimLineupResponse,
  type SimMakeRoomTo,
  type SimMoveContext,
  type SimReserveMoveTo,
  type SimReserves,
} from '../lib/simGame';
import { simMoveNotes, simMoveSpecs, type SimMoveInput, type SimMoveKind } from '../lib/simMove';

/** Everything the move menu needs to know about the squads. */
export interface SimReserveState {
  reserves: SimReserves | null | undefined;
  rosterSize: number | null | undefined;
  rosterLimit: number | null | undefined;
}

function moveContext(state: SimReserveState): SimMoveContext {
  return { reserves: state.reserves, rosterSize: state.rosterSize, rosterLimit: state.rosterLimit };
}

/** What a screen tells the row about the lineup: which slots the player fits, or that he is a starter changing his own slot. */
export interface SimRowMoveOptions {
  swapTargets?: readonly SimSwapTarget[] | null;
  changeSlot?: string | null;
  lineupLocked?: boolean;
  onSwapTo?: (index: number) => void | Promise<unknown>;
  onChangeSlot?: () => void;
  /** Hide the trade block action (an incoming / non-tradable context). */
  noBlock?: boolean;
  /** Starters cannot be cut from the lineup (bench, IR and taxi can). */
  noCut?: boolean;
}

/**
 * The runtime behind every roster row's Move strip: IR / taxi / activate / taxi swap through the one move endpoint (a move the
 * backend refuses shows its message under that row's strip), the trade block toggle, cut and swap through the screen's own
 * handlers. `handleFor(player, options)` returns what SimPlayerLine's `move` prop takes: the possible specs and one `run`.
 */
export function useSimRosterMoves({
  ctx,
  state,
  taxi = [],
  roster = [],
  onMoved,
  onCut,
}: {
  ctx: SimCtx;
  state: SimReserveState;
  taxi?: SimGamePlayer[];
  /** The active roster, for the "who do you cut or move to make room" picker when an activation meets a full roster. */
  roster?: SimGamePlayer[];
  onMoved: (body: SimLineupResponse, player: SimGamePlayer, to: SimReserveMoveTo) => void;
  onCut?: (player: SimGamePlayer) => void | Promise<unknown>;
}) {
  const [refusal, setRefusal] = useState<{ id: string; message: string } | null>(null);
  const [roomFor, setRoomFor] = useState<SimGamePlayer | null>(null);
  // One roster move at a time: a second tap while a move (or the two halves of a swap) is in flight would send it again. Web twin.
  const moving = useRef(false);
  async function exclusive<T>(move: () => Promise<T>): Promise<T | undefined> {
    if (moving.current) return undefined;
    moving.current = true;
    try {
      return await move();
    } finally {
      moving.current = false;
    }
  }
  const reservesOn = Boolean(state.reserves?.enabled);
  const blocksOn = (ctx.game.settings.block_v ?? 0) >= 1;

  async function reserveMove(player: SimGamePlayer, to: SimReserveMoveTo, room?: { id: string; to: SimMakeRoomTo }, afterPartial?: string): Promise<boolean> {
    // `afterPartial` names the half of a swap that already happened, so a refusal of the other half says so plainly.
    const say = (message: string) => (afterPartial ? `${afterPartial} ${message}` : message);
    setRefusal(null);
    try {
      const body = await api.moveSimPlayer(ctx.gameId, room ? { player_id: player.id, to, make_room: room.id, make_room_to: room.to } : { player_id: player.id, to });
      const gate = simGameGate(body);
      if (gate.kind === 'ready') {
        onMoved(body, player, to);
        return true;
      }
      if (gate.kind === 'blocked') setRefusal({ id: player.id, message: say(simReserveReasonText(gate.reason, body.message)) });
      else await ctx.call(async () => body); // paywall, conflict and busy go through the one shared call path
    } catch (error) {
      const status = (error as { status?: number } | null)?.status;
      if (status === 409 || status === 503 || status === 404) await ctx.call(async () => Promise.reject(error));
      else setRefusal({ id: player.id, message: say(error instanceof Error && error.message ? error.message : 'Could not move this player. Try again.') });
    }
    return false;
  }

  async function swapOnto(player: SimGamePlayer, other: SimGamePlayer) {
    // No single backend call does this: make_room only applies when the active roster is full, and a full taxi squad refuses the
    // move-in until the taxi player has left. So promote the taxi player first (that frees the taxi slot), then move him in.
    // The first half is real and stays: the roster is refreshed from it, and a refusal of the second half says so.
    setRefusal(null);
    try {
      const freed = await api.moveSimPlayer(ctx.gameId, { player_id: other.id, to: 'roster' });
      const gate = simGameGate(freed);
      if (gate.kind === 'blocked') {
        setRefusal({ id: player.id, message: simReserveReasonText(gate.reason, freed.message) });
        return;
      }
      if (gate.kind !== 'ready') {
        await ctx.call(async () => freed);
        return;
      }
      onMoved(freed, other, 'roster');
    } catch {
      // The reply may have been lost after the move landed, so reread the roster before saying anything.
      ctx.bump();
      setRefusal({ id: player.id, message: 'Could not swap. Check your roster, then try again.' });
      return;
    }
    await reserveMove(player, 'taxi', undefined, `${other.name} is now on your active roster, but ${player.name} is not on the taxi squad yet.`);
  }

  async function toggleBlock(player: SimGamePlayer) {
    const on = Boolean(player.block?.mine);
    const res = await ctx.call(() => api.putSimBlock(ctx.gameId, { asset_id: player.id, on: !on }));
    if (res && !res.reason) {
      ctx.bump();
      ctx.notify(!on ? `${player.name} is on your block.` : `${player.name} is off your block.`, 'success');
    }
  }

  const handleFor = function handleFor(player: SimGamePlayer, o: SimRowMoveOptions = {}): SimMoveHandle {
    const input: SimMoveInput = {
      player,
      reserve: reservesOn ? moveContext(state) : null,
      taxi,
      swapTargets: o.swapTargets,
      changeSlot: o.changeSlot,
      lineupLocked: o.lineupLocked,
      canCut: Boolean(onCut) && !o.noCut,
      inTrade: Boolean(ctx.caps?.in_trade?.includes(player.id)),
      block: blocksOn && !o.noBlock && simBlockable(ctx.game.settings, player.pos) ? { on: Boolean(player.block?.mine) } : null,
      profile: true,
    };
    const specs = simMoveSpecs(input);
    const run = async (kind: SimMoveKind, key?: string) => {
      if (kind === 'swap') return key != null ? o.onSwapTo?.(Number(key)) : o.onChangeSlot?.();
      if (kind === 'roster' && roster.length > 0 && simMoveNeedsRoom(state)) {
        setRoomFor(player); // a full roster is not a refusal: ask who to cut or move, then do both in one call
        return undefined;
      }
      if (kind === 'roster' || kind === 'ir' || kind === 'taxi') return exclusive(() => reserveMove(player, kind));
      if (kind === 'taxi_swap') {
        const other = taxi.find((t) => t.id === key);
        return other ? exclusive(() => swapOnto(player, other)) : undefined;
      }
      if (kind === 'block') return toggleBlock(player);
      if (kind === 'cut') return onCut?.(player);
      return undefined;
    };
    return { specs, run, notes: simMoveNotes(input), refusal: refusal?.id === player.id ? refusal.message : null };
  };
  const roomSheet = (
    <HoldWhileClosing>
    {roomFor ? (
    <SimMakeRoomSheet
      incoming={roomFor}
      roster={roster}
      state={state}
      onClose={() => setRoomFor(null)}
      onPick={async (other, to) => {
        const target = roomFor;
        setRoomFor(null);
        await exclusive(() => reserveMove(target, 'roster', { id: other.id, to }));
      }}
    />
    ) : null}
    </HoldWhileClosing>
  );
  return Object.assign(handleFor, { roomSheet });
}

const MAKE_ROOM_LABEL: Record<SimMakeRoomTo, string> = { cut: 'Cut', ir: 'To IR', taxi: 'To taxi' };

/** The picker a full-roster activation opens: the active roster as the shared roster rows, one tap to cut (or move) a player. */
export function SimMakeRoomSheet({
  incoming,
  roster,
  state,
  onClose,
  onPick,
  title,
  blurb,
  cutOnly = false,
}: {
  incoming: SimGamePlayer;
  /** A shared league makes room with a cut only (no IR or taxi move): the other choices are not drawn. */
  cutOnly?: boolean;
  /** Override the heading and the line under it (an offer brings several players, not one coming back). */
  title?: string;
  blurb?: string;
  roster: SimGamePlayer[];
  state: SimReserveState;
  onClose: () => void;
  onPick: (player: SimGamePlayer, to: SimMakeRoomTo) => void | Promise<unknown>;
}) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  return (
    <SimSheet title={title ?? `Make room for ${incoming.name}`} onClose={onClose}>
      <AppText style={common.muted}>{blurb ?? `Your roster is full. Pick who to cut or move and ${incoming.name} comes back at the same time.`}</AppText>
      <View testID="make-room-list">
        <ProgressiveRows
          items={roster}
          rowHeight={SIM_PLAYER_ROW_HEIGHT}
          renderItem={(player) => (
            <SimRosterLine
              key={player.id}
              player={player}
              trailing={
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 6 }}>
                  {(cutOnly ? (["cut"] as SimMakeRoomTo[]) : simMakeRoomOptions(player, moveContext(state))).map((to) => (
                    <Button key={to} size="sm" variant="secondary" label={MAKE_ROOM_LABEL[to]} onPress={() => void onPick(player, to)} />
                  ))}
                </View>
              }
            />
          )}
        />
      </View>
    </SimSheet>
  );
}

/**
 * IR and Taxi groups for the Team tab, below the bench: a summary line with used / slots first, each group collapsible,
 * every row the same single-Move row (Activate / Promote, Swap onto taxi, Cut, Profile).
 */
export function SimReserveGroups({
  ir,
  taxi,
  state,
  openPlayer,
  handleFor,
}: {
  ir: SimGamePlayer[];
  taxi: SimGamePlayer[];
  state: SimReserveState;
  openPlayer: (player: SimGamePlayer) => void;
  handleFor: (player: SimGamePlayer, o?: SimRowMoveOptions) => SimMoveHandle;
}) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const r = state.reserves;
  if (!r) return null;
  const groups = [
    { kind: 'ir' as const, title: 'Injured reserve', players: ir, slots: r.ir_slots, empty: 'Nobody on IR. An injured player can go here and stops using a roster spot.' },
    { kind: 'taxi' as const, title: 'Taxi squad', players: taxi, slots: r.taxi_slots, empty: 'Nobody on the taxi squad. Rookies and young players can stash here and do not use a roster spot.' },
  ].filter((g) => g.slots > 0 || g.players.length > 0);
  if (groups.length === 0) return null;
  return (
    <View style={common.stack} testID="reserve-groups">
      <AppText style={common.muted} testID="reserve-summary">
        {groups.map((g) => simReserveUsedLine(g.kind, r)).join(' · ')}. These players do not score or count toward the roster limit.
      </AppText>
      {groups.map((g) => (
        <SimCollapse key={g.kind} title={g.title} summary={simReserveUsedLine(g.kind, r)} tone={g.kind === 'ir' ? 'danger' : 'accent'} defaultOpen={g.players.length > 0} testID={`reserve-${g.kind}`}>
          {g.players.length === 0 ? (
            <AppText style={common.muted}>{g.empty}</AppText>
          ) : (
            g.players.map((player) => {
              const p = { ...player, squad: g.kind };
              return <SimRosterLine key={player.id} player={p} suppressBadges={[g.kind]} onOpen={openPlayer} move={handleFor(p, { noBlock: true })} />;
            })
          )}
        </SimCollapse>
      ))}
    </View>
  );
}
