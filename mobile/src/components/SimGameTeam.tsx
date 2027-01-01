import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { SimBidField } from './SimBidField';
import { SimBackupLine, SimBackupSheet, SimSubLine } from './SimAutosubParts';
import { AUTOSUB_LABEL, BACKUP_FAILED, autosubActive, autosubParts, autosubSwitchNote, backupChoices, slotAutosubLine, slotAutosubSpoken, type SimAutosubState } from '../lib/simAutosub';
import { SIM_NEGATIVE_TONE } from '../lib/simTone';
import { bidFrom } from '../lib/simFriendWaivers';
import { simAddLabel, simClaimQueuedLine, simClaimsNote, simClaimsShort, simShowsProjections } from '../lib/simSource';
import { createConfirmedValue, createLatestGate, createSingleFlight } from '../lib/latestRequest';
import { StyleSheet, View } from 'react-native';

import AccentCard from './AccentCard';
import AppText from './AppText';
import ProgressiveRows from './ProgressiveRows';
import PlayerName from './PlayerName';
import Button from './Button';
import ListRow from './ListRow';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import PlayerAvatar from './PlayerAvatar';
import PositionBadge from './PositionBadge';
import SimGlyph from './SimGlyph';
import Toggle from './Toggle';
import { ReviewGlyphChip } from './SeasonReviewSections';
import SegmentedTabBar from './SegmentedTabBar';
import { SkeletonCard } from './Skeleton';
import { useSimPicks } from './SimGameDynastyParts';
import { PickTap } from './PlayerOpenContext';
import { simPickRowView } from '../lib/simHomeView';
import { useBottomPillContext } from '../lib/useBottomPillContext.ts';
import { SimPlayerBrowser } from './SimGamePlayers';
import { SimReserveGroups, useSimRosterMoves, type SimRowMoveOptions } from './SimGameReserves';
import type { SimMoveHandle } from './SimMoveStrip';
import CompactModule from './CompactModule';
import { SimTeamProfileHero } from './SimTeamProfileHero';
import { simBenchParts, simLineupParts } from '../lib/simSummaries';
import { SIM_PLAYER_ROW_HEIGHT, SimFold, SimPlayerChip, SimPlayerLine, SimRosterLine, SimSectionTitle, SimSheet, SimStat, SimTeamLink, SimToneBadge, createSimStyles, simToneColor, type SimCtx } from './SimGameParts';
import { useThemeMode } from '../context/ThemeModeContext';
import { api } from '../lib/api';
import {
  simAssignSlot,
  simAutoManageNote,
  simBenchOffersReserveMove,
  simBenchSwapTargets,
  simClaimPayload,
  simProjText,
  simHeadshotId,
  simPlayerInitials,
  simSlotRepeatsPosition,
  simLineupPayload,
  simWeekLine,
  simSortOptionsFor,
  simNeedsDrop,
  simPicksOf,
  simPicksSummaryLine,
  simPickGroups,
  simFilterPositionsFor,
  simReservesOn,
  simSlotAccepts,
  simSlotCandidates,
  simSlotLabels,
  simWarningText,
  type SimGamePlayer,
  type SimLineupResponse,
  type SimLineupSlot,
  type SimPickAsset,
  type SimSlot,
  type SimWaiverClaim,
  simOptimisticClaim,
  simWithout,
  simLimitBlocks,
  simOverLimitNote,
} from '../lib/simGame';
import { positionColor, spacing, type ThemeColors, FS } from '../theme';
import { playerSurname } from '../lib/playerNameDisplay';
import RefreshFailedStrip from './RefreshFailedStrip';
import { SIM_LOAD_ERROR } from '../lib/simErrorCopy';

/** Lineup, bench and this week's matchup. Every change saves at once (PUT /lineup). */
/** Sim Players opens on the waiver wire (owner request); the last view picked is remembered for the rest of the session. */
let lastSimPlayersMode: 'all' | 'waivers' = 'waivers';

export function SimTeamTab({ ctx, onTrade }: { ctx: SimCtx; onTrade: () => void }) {
  const { gameId, game, call } = ctx;
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [lineup, setLineup] = useState<SimLineupResponse | null>(null);
  // 'error' with a lineup already loaded is a failed refresh: the lineup stays with a Retry strip; only with none is it the error screen (lib/loadState.ts).
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading');
  const [pickSlot, setPickSlot] = useState<number | null>(null);
  const [backupSlot, setBackupSlot] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const picks = useSimPicks(ctx);
  // The lineup action lives in the bottom pill on this page (web twin: SimGameTeam.tsx); it has no tab row to move.
  useBottomPillContext({
    id: 'sim-team',
    label: 'Team actions',
    tabs: [],
    activeKey: '',
    onSelect: () => {},
    primary: { key: 'auto-set', label: 'Auto-set', glyph: 'recommended', disabled: !lineup || lineup.locked, busy: saving, onPress: () => void auto() },
  });

  // The last lineup the server confirmed: a failed save goes back to it, never to an earlier change that also failed.
  const [confirmed] = useState(() => createConfirmedValue<SimLineupResponse>());
  useEffect(() => {
    let cancelled = false;
    api
      .getSimLineup(gameId)
      .then((body) => {
        if (cancelled) return;
        if (body.reason) {
          setState('error');
          return;
        }
        confirmed.set(body);
        setLineup(body);
        setState('ready');
      })
      .catch(() => {
        if (!cancelled) setState('error');
      });
    return () => {
      cancelled = true;
    };
  }, [gameId, ctx.tick, attempt, confirmed]);

  const refreshGame = useCallback(async () => {
    await ctx.reloadGame();
  }, [ctx]);

  // Lineup saves can overlap (two quick swaps, Auto-set during a save) and their answers can arrive out of order: only the newest
  // save's answer (or its rollback) is applied, so an older answer landing last never puts an old lineup back on screen.
  const [saves] = useState(() => createLatestGate());
  async function save(slots: NonNullable<SimLineupResponse['slots']>, bench: SimGamePlayer[]) {
    const isNewest = saves.begin();
    setLineup((l) => (l ? { ...l, slots, bench } : l));
    setSaving(true);
    const body = await call(() => api.putSimLineup(gameId, simLineupPayload(slots)));
    const newest = isNewest();
    if (newest) setSaving(false);
    if (body) {
      confirmed.set(body);
      if (newest) setLineup(body);
      ctx.bump();
      await refreshGame();
    } else if (newest) {
      setLineup(confirmed.get());
    }
  }

  async function auto() {
    const isNewest = saves.begin();
    setSaving(true);
    const body = await call(() => api.autoSimLineup(gameId));
    const newest = isNewest();
    if (newest) setSaving(false);
    if (body) {
      confirmed.set(body);
      if (newest) setLineup(body);
      ctx.bump();
      await refreshGame();
    } else if (newest) {
      setLineup(confirmed.get());
    }
  }

  // One save at a time: overlapping taps would each roll back to a different "previous" (same as the website).
  const [autoManageFlight] = useState(() => createSingleFlight());
  async function toggleAutoManage(next: boolean) {
    await autoManageFlight.run(() => saveAutoManage(next));
  }

  async function saveAutoManage(next: boolean) {
    setLineup((l) => (l ? { ...l, auto_manage: next } : l));
    const body = await call(() => api.setSimAutoManage(gameId, next));
    if (body) {
      confirmed.set(body);
      setLineup(body);
      ctx.bump();
      await refreshGame();
    } else {
      setLineup((l) => (l ? { ...l, auto_manage: !next } : l));
    }
  }

  // The solo Autosub switch: shows at once and rolls back when the server refuses.
  const [autosubFlight] = useState(() => createSingleFlight());
  async function toggleAutosub(next: boolean) {
    await autosubFlight.run(() => saveAutosub(next));
  }

  async function saveAutosub(next: boolean) {
    setLineup((l) => (l && l.autosub ? { ...l, autosub: { ...l.autosub, on: next } } : l));
    const body = await call(() => api.setSimAutosub(gameId, next));
    if (body) {
      confirmed.set(body);
      setLineup(body);
      ctx.bump();
      await refreshGame();
    } else {
      setLineup((l) => (l && l.autosub ? { ...l, autosub: { ...l.autosub, on: !next } } : l));
    }
  }

  // A backup for one starter (null: automatic). The server answers with the lineup, which is what the row then shows.
  async function saveBackup(starterId: string, backup: string | null) {
    const body = await call(() => api.putSimBackup(gameId, { starter: starterId, backup }));
    if (body) {
      confirmed.set(body);
      setLineup(body);
      ctx.bump();
      await refreshGame();
    } else {
      ctx.notify(BACKUP_FAILED, SIM_NEGATIVE_TONE);
    }
  }

  async function cut(player: SimGamePlayer) {
    const body = await call(() => api.cutSimPlayer(gameId, player.id));
    if (!body) {
      // The server may have finished the cut even though this call reported a failure (lost response, retry):
      // show what the server now holds instead of leaving a stale roster that needs a page refresh.
      ctx.bump();
      await refreshGame();
      return;
    }
    if (body) {
      ctx.notify(`Cut ${player.name}. He is back in the free-agent pool.`, 'success');
      ctx.bump();
      await refreshGame();
    }
  }

  const handleFor = useSimRosterMoves({
    ctx,
    state: { reserves: lineup?.reserves, rosterSize: lineup?.roster_size, rosterLimit: lineup?.roster_limit },
    taxi: lineup?.taxi ?? [],
    roster: [...(lineup?.slots ?? []).flatMap((s) => (s.player ? [s.player] : [])), ...(lineup?.bench ?? [])],
    onCut: cut,
    onMoved: (body, player, to) => {
      confirmed.set(body);
      setLineup(body);
      ctx.notify(`${player.name} ${to === 'ir' ? 'is on IR' : to === 'taxi' ? 'is on the taxi squad' : 'is back on your roster'}.`, 'success');
      ctx.bump();
      void refreshGame();
    },
  });

  if (state === 'loading') {
    return (
      <View style={common.stack}>
        <SkeletonCard rows={2} />
        <SkeletonCard rows={6} />
      </View>
    );
  }
  if (!lineup?.slots) {
    return (
      <ErrorState
        title={SIM_LOAD_ERROR.lineup}
        message="Check your connection and try again."
        onRetry={() => {
          setState('loading');
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  const refreshFailed = state === 'error';

  const slots = lineup.slots;
  const bench = lineup.bench ?? [];
  const labels = simSlotLabels(slots);
  const week = game.this_week;
  const overLimit = (game.pending?.cuts_needed ?? 0) > 0;
  const limitBlocks = simLimitBlocks(game.pending);
  const warnings = lineup.warnings ?? [];
  const playerById = Object.fromEntries([...slots.map((s) => s.player), ...bench].filter(Boolean).map((p) => [p!.id, p!]));
  const candidates = pickSlot != null ? simSlotCandidates(slots[pickSlot].slot, slots, bench) : [];
  const reservesOn = simReservesOn(game.settings, lineup.reserves);
  const reserveState = { reserves: lineup.reserves, rosterSize: lineup.roster_size, rosterLimit: lineup.roster_limit };
  const myPicks = simPicksOf(picks, game.you?.team_id);

  return (
    <View style={common.stack}>
      <SimTeamProfileHero
        ctx={ctx}
        roster={[...slots.map((sl) => sl.player), ...bench].filter((p): p is SimGamePlayer => Boolean(p))}
        weekLine={simWeekLine(week, simShowsProjections(ctx.caps))}
      />

      {overLimit ? (
        <AccentCard accent={limitBlocks ? colors.danger : colors.warning} compact>
          <View style={common.row}>
            <ReviewGlyphChip glyph="injury" tone={limitBlocks ? 'danger' : 'warning'} size={24} />
            <AppText style={[limitBlocks ? common.bodyStrong : common.small, common.grow]} accessibilityRole={limitBlocks ? 'alert' : undefined} testID="over-limit-note">
              {limitBlocks
                ? `Roster over the limit: cut ${game.pending?.cuts_needed} player${game.pending?.cuts_needed === 1 ? '' : 's'} from your bench before you advance.`
                : simOverLimitNote(game.pending?.cuts_needed ?? 0)}
            </AppText>
          </View>
        </AccentCard>
      ) : null}

      {refreshFailed ? <RefreshFailedStrip onRetry={() => { setState('ready'); setAttempt((n) => n + 1); }} /> : null}

      {warnings.length > 0 ? (
        <AccentCard accent={colors.warning} compact>
          {warnings.map((w, i) => (
            <View key={i} style={common.stack}>
              {w.player_id && playerById[w.player_id] ? <SimPlayerChip player={playerById[w.player_id]} /> : null}
              <View style={common.row}>
                <ReviewGlyphChip glyph="lineup" tone="warning" size={20} />
                <AppText style={[common.small, common.grow, { color: colors.warning }]}>{simWarningText(w, w.player_id ? playerById[w.player_id]?.name : undefined)}</AppText>
              </View>
            </View>
          ))}
        </AccentCard>
      ) : null}

      <CompactModule
        id="sim.team.lineup"
        testID="sim-lineup-module"
        label="Lineup"
        title={<View style={common.row}><SimGlyph name="team" color={colors.accent} size={14} /><AppText style={styles.kicker}>Lineup</AppText></View>}
        parts={[...simLineupParts({ slots, projected_total: lineup.projected_total, warnings }), ...autosubParts(slots, lineup.autosub)]}
        tone={warnings.length > 0 ? 'warning' : 'accent'}
        defaultOpen
        action={<Button label={saving ? 'Setting...' : 'Auto-set'} variant="secondary" size="sm" loading={saving} disabled={saving || lineup.locked} onPress={auto} accessibilityLabel="Auto-set best lineup" />}
      >
        {ctx.caps.can_auto_manage ? (
        <ListRow
          title="Auto-manage my lineup"
          subtitle={simAutoManageNote(Boolean(lineup.auto_manage), Boolean(lineup.lineup_edited))}
          trailing={<Toggle value={Boolean(lineup.auto_manage)} onValueChange={(next) => void toggleAutoManage(next)} disabled={lineup.locked} label="Auto-manage my lineup" />}
          testID="sim-auto-manage"
        />
        ) : null}
        {ctx.caps.can_auto_manage && lineup.autosub ? (
        <ListRow
          title={AUTOSUB_LABEL}
          subtitle={autosubSwitchNote(lineup.autosub.on)}
          trailing={<Toggle value={lineup.autosub.on} onValueChange={(next) => void toggleAutosub(next)} disabled={lineup.locked} label={AUTOSUB_LABEL} />}
          testID="sim-autosub"
        />
        ) : null}
        {slots.map((slot, index) => (
          <LineupRow key={`${slot.slot}-${index}`} week={game.week} slotLabel={labels[index]} slot={slot.slot} player={slot.player} locked={lineup.locked} onOpen={ctx.openPlayer} onPick={() => setPickSlot(index)} handleFor={handleFor} slotInfo={slot} autosub={lineup.autosub} onBackup={() => setBackupSlot(index)} />
        ))}
      </CompactModule>

      <CompactModule
        id="sim.team.bench"
        testID="sim-bench-module"
        label="Bench"
        title={<View style={common.row}><SimGlyph name="bye" color={colors.textTertiary} size={14} /><AppText style={styles.kicker}>Bench</AppText></View>}
        parts={simBenchParts(bench, lineup.roster_size, lineup.roster_limit)}
        tone={overLimit ? 'danger' : 'muted'}
        defaultOpen
      >
        {bench.length === 0 ? (
          <EmptyState icon="albums-outline" title="Empty bench" subtitle="Add free agents from the Players tab." />
        ) : (
          bench.map((player) => (
            <SimRosterLine
              key={player.id}
              player={player}
              week={game.week}
              onOpen={ctx.openPlayer}
              move={handleFor(player, {
                swapTargets: simBenchSwapTargets(player, slots, labels),
                lineupLocked: lineup.locked,
                onSwapTo: (index) => {
                  const next = simAssignSlot({ slots, bench }, index, player);
                  void save(next.slots, next.bench);
                },
              })}
            />
          ))
        )}
        {game.can_trade ? <Button size="sm" variant="ghost" label="Shop a trade" onPress={onTrade} style={styles.shop} /> : null}
        {reservesOn ? <SimReserveGroups ir={lineup.ir ?? []} taxi={lineup.taxi ?? []} state={reserveState} openPlayer={ctx.openPlayer} handleFor={handleFor} /> : null}
        {game.settings.mode === 'dynasty' && picks ? <SimYourPicks picks={myPicks} draftYear={picks.draft_year} /> : null}
      </CompactModule>

      {handleFor.roomSheet}
      {backupSlot != null && slots[backupSlot]?.player ? (
        <SimBackupSheet
          starter={slots[backupSlot].player!}
          slotLabel={labels[backupSlot]}
          candidates={backupChoices(slots[backupSlot].slot, bench, simSlotAccepts)}
          currentId={slots[backupSlot].backup?.id ?? null}
          week={game.week}
          onClose={() => setBackupSlot(null)}
          onPick={(backup) => {
            const starterId = slots[backupSlot].player!.id;
            setBackupSlot(null);
            void saveBackup(starterId, backup);
          }}
        />
      ) : null}
      {pickSlot != null ? (
        <SimSheet title={`Choose your ${labels[pickSlot]}`} onClose={() => setPickSlot(null)}>
          {candidates.length === 0 ? (
            <AppText style={common.small}>No one on your roster fits this slot.</AppText>
          ) : (
            candidates.map(({ player, from }) => (
              <SimRosterLine
                key={player.id}
                player={player}
                week={game.week}
                extra={from === 'slot' ? <SimToneBadge label="Starting elsewhere: swaps" tone="muted" /> : undefined}
                trailing={
                  <>
                    <Button
                      size="sm"
                      label="Start"
                      disabled={slots[pickSlot].player?.id === player.id}
                      onPress={() => {
                        const next = simAssignSlot({ slots, bench }, pickSlot, player);
                        setPickSlot(null);
                        void save(next.slots, next.bench);
                      }}
                    />
                  </>
                }
              />
            ))
          )}
          {slots[pickSlot].player ? (
            <Button
              variant="secondary"
              label="Move to bench"
              onPress={() => {
                const next = simAssignSlot({ slots, bench }, pickSlot, null);
                setPickSlot(null);
                void save(next.slots, next.bench);
              }}
            />
          ) : null}
        </SimSheet>
      ) : null}
    </View>
  );
}

/** "Your picks": the shared fold (closed on phones), one summary line, then your picks by year and round. */
export function SimYourPicks({ picks, draftYear }: { picks: SimPickAsset[]; draftYear?: number | null }) {
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const groups = simPickGroups(picks);
  return (
    <SimFold id="team.picks" glyph="league" title="Your picks" summary={<AppText style={common.muted}>{simPicksSummaryLine(picks)}</AppText>} testID="your-picks">
      {groups.length === 0 ? (
        <AppText style={common.muted}>You hold no draft picks. Trade for some on the Trades tab.</AppText>
      ) : (
        groups.map((group) => (
          <View key={group.season}>
            <AppText style={[common.small, { fontWeight: '700', paddingTop: spacing.xs }]}>{group.label}</AppText>
            {group.rounds
              .flatMap((r) => r.picks)
              .map((pick, i, all) => {
                const v = simPickRowView(pick, draftYear);
                return (
                  <PickTap key={pick.id} id={pick.id} label={v.label} detail={v.detail}>
                    <ListRow title={v.title} subtitle={v.subtitle} trailing={<SimToneBadge label={v.badge} tone="accent" />} chevron divider={i < all.length - 1} testID="pick-row" />
                  </PickTap>
                );
              })}
          </View>
        ))
      )}
    </SimFold>
  );
}

/** Add (with an optional drop and start slot) as a waiver claim. */
export function ClaimSheet({
  ctx,
  player,
  roster,
  onClose,
  onClaimed,
  onQueued,
  onFailed,
}: {
  ctx: SimCtx;
  player: SimGamePlayer;
  roster: SimGamePlayer[];
  onClose: () => void;
  onClaimed: (claims: SimWaiverClaim[]) => void;
  /** Optimistic: the claim is shown (and the sheet closes) before the server answers; `onFailed` takes it back. */
  onQueued?: (claim: SimWaiverClaim) => void;
  onFailed?: (addId: string) => void;
}) {
  const { game } = ctx;
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [dropId, setDropId] = useState('');
  const [slot, setSlot] = useState<SimSlot | ''>('');
  const [busy, setBusy] = useState(false);
  const mustDrop = simNeedsDrop(roster.length, game.settings.roster_limit);
  const eligibleSlots = Array.from(new Set(game.settings.slots)).filter((s) => simSlotAccepts(s, player.pos));
  const [bidText, setBidText] = useState('0');
  const bidding = ctx.caps?.waiver_kind === 'bidding';
  const bidMax = Math.max(0, ctx.caps.budget_left ?? 0);
  const bid = bidFrom(bidText, bidMax).value;
  const bidOk = !bidding || bid !== null;
  const base = simClaimPayload({ add: player, drop: roster.find((p) => p.id === dropId) ?? null, startSlot: (slot || null) as SimSlot | null });
  const payload = base && bidding && bid !== null ? { ...base, bid } : base;

  // A real NFL league with free pickups on: the player can join right now instead of waiting for Wednesday's run, in either waiver rule (nothing is
  // paid). Exactly what the server refuses stays hidden: a player whose game has started (locked) or who was released since the last run (on_waivers).
  const canPickup = Boolean(ctx.caps?.real && ctx.caps?.pickups && player.locked !== true && player.on_waivers !== true);
  async function pickup() {
    if (!base) return;
    setBusy(true);
    const body = await ctx.call(() => api.pickupSimPlayer(ctx.gameId, base));
    setBusy(false);
    if (body) {
      ctx.notify(`${player.name} is on your team.`, 'success');
      onClaimed(body.claims ?? []);
      void ctx.reloadGame();
      onClose();
    }
  }

  async function submit() {
    if (!payload) return;
    setBusy(true);
    onQueued?.(simOptimisticClaim(player, roster.find((p) => p.id === dropId) ?? null, (slot || null) as SimSlot | null));
    if (onQueued) onClose();
    const body = await ctx.call(() => api.claimSimWaiver(ctx.gameId, payload));
    setBusy(false);
    if (body) {
      ctx.notify(simClaimQueuedLine(ctx.caps, player.name), 'success');
      onClaimed(body.claims ?? []);
      void ctx.reloadGame();
      onClose();
    } else {
      onFailed?.(player.id);
    }
  }

  return (
    <SimSheet title={`Claim ${player.name}`} onClose={onClose}>
      <SimPlayerChip player={player} size={40} nonInteractive="Header of the claim sheet for this same player" />
      <AppText style={common.muted}>{simClaimsNote(ctx.caps)}</AppText>
      <View style={common.stack}>
        <AppText style={common.bodyStrong}>{mustDrop ? 'Drop (your roster is full)' : 'Drop (optional)'}</AppText>
        {!mustDrop ? (
          <Button size="sm" variant={dropId === '' ? 'primary' : 'secondary'} label="No drop" onPress={() => setDropId('')} style={{ alignSelf: 'flex-start' }} />
        ) : null}
        <ProgressiveRows
          items={roster}
          rowHeight={SIM_PLAYER_ROW_HEIGHT}
          renderItem={(p) => (
            <SimPlayerLine
              key={p.id}
              player={p}
              selected={dropId === p.id}
              trailing={
                <>
                  {ctx.caps?.real ? null : <SimStat label="Proj" value={simProjText(p)} />}
                  <Button size="sm" variant={dropId === p.id ? 'primary' : 'secondary'} label={dropId === p.id ? 'Dropping' : 'Drop'} onPress={() => setDropId(dropId === p.id ? '' : p.id)} />
                </>
              }
            />
          )}
        />
        {eligibleSlots.length > 0 ? (
          <View style={common.tight}>
            <AppText style={common.bodyStrong}>Start him if the claim wins (optional)</AppText>
            <SegmentedTabBar<string>
              scrollable
              options={[{ key: '', label: 'Bench' }, ...eligibleSlots.map((s) => ({ key: s as string, label: s }))]}
              active={slot}
              onChange={(key) => setSlot(key as SimSlot | '')}
            />
          </View>
        ) : null}
        {bidding ? <SimBidField value={bidText} max={bidMax} onChange={setBidText} /> : null}
        {canPickup ? <Button label="Add now" loading={busy} disabled={mustDrop && !dropId} onPress={pickup} /> : null}
        <Button label="Queue claim" variant={canPickup ? 'secondary' : 'primary'} loading={busy} disabled={(mustDrop && !dropId) || !bidOk} onPress={submit} />
      </View>
    </SimSheet>
  );
}

/** Search every player, or work the waiver wire. */
export function SimPlayersTab({
  ctx,
  claims,
  setClaims,
  onTradeFor,
}: {
  ctx: SimCtx;
  claims: SimWaiverClaim[];
  setClaims: (claims: SimWaiverClaim[]) => void;
  onTradeFor: (player: SimGamePlayer) => void;
}) {
  const { gameId, game, call } = ctx;
  const { colors } = useThemeMode();
  const common = useMemo(() => createSimStyles(colors), [colors]);
  const [mode, setModeState] = useState<'all' | 'waivers'>(() => lastSimPlayersMode);
  const setMode = (next: 'all' | 'waivers') => { lastSimPlayersMode = next; setModeState(next); };
  const [roster, setRoster] = useState<SimGamePlayer[]>([]);
  const [claiming, setClaiming] = useState<SimGamePlayer | null>(null);
  const teamId = game.you?.team_id;

  useEffect(() => {
    if (!teamId) return;
    let cancelled = false;
    api
      .getSimGameTeam(gameId, teamId)
      .then((body) => {
        if (!cancelled) setRoster(body.players ?? []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [gameId, teamId, ctx.tick]);

  async function cancel(claim: SimWaiverClaim) {
    const before = claims;
    setClaims(simWithout(claims, claim.id));
    const body = await call(() => api.cancelSimWaiver(gameId, claim.id));
    if (body) {
      setClaims(body.claims ?? []);
      void ctx.reloadGame();
    } else {
      setClaims(before);
    }
  }

  const queuedIds = new Set(claims.map((c) => c.add.id));
  const actions = (player: SimGamePlayer) => {
    if (player.owner?.type === 'free_agent') {
      return queuedIds.has(player.id) ? <SimToneBadge label="Claim queued" tone="accent" /> : <Button size="sm" variant="secondary" label={simAddLabel(ctx.caps, player)} onPress={() => setClaiming(player)} />;
    }
    if (player.owner?.type === 'ai' && game.can_trade) {
      return <Button size="sm" variant="secondary" label="Trade" onPress={() => onTradeFor(player)} />;
    }
    return null;
  };

  return (
    <View style={common.stack}>
      <SegmentedTabBar<'all' | 'waivers'>
        options={[
          { key: 'waivers', label: `Waivers${claims.length ? ` ${claims.length}` : ''}`, glyph: 'addDrop' },
          { key: 'all', label: 'All players', glyph: 'team' },
        ]}
        active={mode}
        onChange={setMode}
      />
      {mode === 'waivers' && claims.length > 0 ? (
        <View style={common.stack}>
          <SimSectionTitle glyph="waiver" title="Queued claims" caption={simClaimsShort(ctx.caps)} />
          {claims.map((claim) => (
            <AccentCard key={claim.id} accent={colors.success} compact>
              <View style={common.rowBetween}>
                <View style={[common.stack, common.grow]}>
                  <View style={common.row}>
                    <ReviewGlyphChip glyph="waiver" tone="success" size={24} />
                    <SimPlayerChip player={claim.add} />
                  </View>
                  {claim.drop ? (
                    <View style={common.row}>
                      <AppText style={[common.muted, { color: colors.textSecondary }]}>Drops</AppText>
                      <SimPlayerChip player={claim.drop} size={24} />
                    </View>
                  ) : null}
                  {claim.start_slot ? <AppText style={[common.muted, { color: colors.success }]}>Starts at {claim.start_slot}</AppText> : null}
                </View>
                <Button size="sm" variant="ghost" label="Cancel" onPress={() => cancel(claim)} />
              </View>
            </AccentCard>
          ))}
        </View>
      ) : null}
      {mode === 'waivers' && claims.length === 0 && (game.pending?.claims ?? 0) > 0 ? (
        <AppText style={common.muted}>
          {game.pending?.claims} claim{game.pending?.claims === 1 ? ' is' : 's are'} already queued for this week.
        </AppText>
      ) : null}
      <SimPlayerBrowser key={mode} gameId={gameId} fixedStatus={mode === 'waivers' ? 'available' : undefined} positions={simFilterPositionsFor(game.settings.slots)} week={game.week} blockEnabled={(game.settings.block_v ?? 0) >= 1} sorts={simSortOptionsFor(ctx.caps)} onOpen={ctx.openPlayer} actions={actions} refreshKey={ctx.tick} />
      {claiming ? (
        <ClaimSheet
          ctx={ctx}
          player={claiming}
          roster={roster}
          onClose={() => setClaiming(null)}
          onClaimed={setClaims}
          onQueued={(c) => setClaims([...claims.filter((x) => x.add.id !== c.add.id), c])}
          onFailed={(addId) => setClaims(claims.filter((x) => x.add.id !== addId))}
        />
      ) : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    kicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.8, color: colors.textTertiary },
    projection: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    right: { alignItems: 'flex-end' },
    emptySlot: { paddingVertical: spacing.sm },
    shop: { alignSelf: 'flex-start' },
  });
}

/**
 * One lineup row, one fixed layout for every row: slot badge (fixed width),
 * 32pt avatar, one-line name + subline, projection (fixed) and a 40pt
 * Change / Fill control. The player's own position shows only where the slot
 * does not already say it (FLEX, SUPERFLEX), as a small dot + label in the subline.
 */
function LineupRow({ slotLabel, slot, player, locked, week, onOpen, onPick, handleFor, slotInfo, autosub, onBackup }: { /** Autosub: this slot's `backup` / `sub` and the lineup's switch. Absent: the row is drawn as it always was. */ slotInfo?: SimLineupSlot; autosub?: SimAutosubState; onBackup?: () => void; slotLabel: string; slot: SimSlot; player: SimGamePlayer | null; locked?: boolean; week?: number | null; onOpen: (p: SimGamePlayer) => void; onPick: () => void; handleFor: (p: SimGamePlayer, o?: SimRowMoveOptions) => SimMoveHandle }) {
  const line = slotInfo ? slotAutosubLine(slotInfo, autosub) : null;
  if (player) {
    return (
      <SimRosterLine
        player={player}
        slot={{ slot, label: slotLabel }}
        week={week}
        note={line ? <SimSubLine line={line} starterName={player.name} /> : undefined}
        noteSpoken={line ? slotAutosubSpoken(player.name, line) : undefined}
        extra={slotInfo && onBackup && autosubActive(autosub) ? <SimBackupLine slot={slotInfo} starterName={player.name} locked={locked} onChange={onBackup} /> : undefined}
        onOpen={onOpen}
        move={handleFor(player, { changeSlot: slotLabel, lineupLocked: locked, onChangeSlot: onPick, noCut: true })}
      />
    );
  }
  return (
    <ListRow
      testID="lineup-row"
      avatar={<PositionBadge position={slot} label={slotLabel} />}
      title="Empty slot"
      subtitle={`${locked ? 'Lineup is locked' : 'Tap to choose a player'}${line?.kind === 'sub' ? `. ${line.text}` : ''}`}
      onPress={locked ? undefined : onPick}
      accessibilityLabel={`Fill ${slotLabel}`}
    />
  );
}
