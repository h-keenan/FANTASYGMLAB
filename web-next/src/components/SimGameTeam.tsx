"use client";

import { SIM_NEGATIVE_TONE } from "@/lib/simTone";
import { useCallback, useEffect, useRef, useState } from "react";
import { createConfirmedValue, createLatestGate } from "@/lib/latestRequest";

import { createSingleFlight } from "@/lib/latestRequest";

import { AccentCard } from "@/components/AccentCard";
import { Button } from "@/components/Button";
import { ListRow } from "@/components/ui/kit";
import { PickTap } from "@/components/ui/PickTap";
import { simPickRowView } from "@/lib/simHomeView";
import { EmptyState } from "@/components/EmptyState";
import { Select } from "@/components/Input";
import { SimBidField } from "@/components/SimBidField";
import { PillRow } from "@/components/PillRow";
import { PositionBadge } from "@/components/PositionBadge";
import { SimGlyph } from "@/components/SimGlyph";
import { Toggle } from "@/components/Toggle";
import { SimPlayerBrowser } from "@/components/SimGamePlayers";
import { useSimPicks } from "@/components/SimGameDynastyParts";
import { SimReserveGroups, useSimRosterMoves, type SimRowMoveOptions } from "@/components/SimGameReserves";
import type { SimMoveHandle } from "@/components/SimMoveStrip";
import { SimFold, SimPlayerChip, SimPlayerNameTap, SimRosterLine, SimSectionTitle, SimSheet, SimToneBadge, type SimCtx } from "@/components/SimGameParts";
import { ReviewGlyphChip } from "@/components/ReviewGlyphChip";
import { CompactModule } from "@/components/ui/CompactModule";
import { SimTeamProfileHero } from "@/components/SimTeamProfileHero";
import { simBenchParts, simLineupParts } from "@/lib/simSummaries";
import { SkeletonCard } from "@/components/Skeleton";
import { api } from "@/lib/api";
import {
  simAssignSlot,
  simAutoManageNote,
  simBenchSwapTargets,
  simOptimisticClaim,
  simWithout,
  simProjText,
  simClaimPayload,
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
  simLimitBlocks,
  simOverLimitNote,
} from "@/lib/simGame";
import { SimBackupLine, SimBackupSheet, SimSubLine } from "@/components/SimAutosubParts";
import { AUTOSUB_LABEL, BACKUP_FAILED, autosubActive, autosubParts, autosubSwitchNote, backupChoices, slotAutosubLine, type SimAutosubState } from "@/lib/simAutosub";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SIM_LOAD_ERROR } from "@/lib/simErrorCopy";
import { bidFrom } from "@/lib/simFriendWaivers";
import { simAddLabel, simClaimQueuedLine, simClaimsNote, simClaimsShort, simShowsProjections } from "@/lib/simSource";

/** Lineup, bench and this week's matchup. Every change saves at once (PUT /lineup). */
/** Sim Players opens on the waiver wire (owner request); the last view picked is remembered for the rest of the session. */
let lastSimPlayersMode: "all" | "waivers" = "waivers";

export function SimTeamTab({ ctx, onTrade }: { ctx: SimCtx; onTrade: () => void }) {
  const { gameId, game, call } = ctx;
  const [lineup, setLineup] = useState<SimLineupResponse | null>(null);
  // 'error' with a lineup already loaded is a failed refresh: the lineup stays with a Retry strip; only with none is it the error screen (lib/loadState.ts).
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [pickSlot, setPickSlot] = useState<number | null>(null);
  const [backupSlot, setBackupSlot] = useState<number | null>(null);
  const [saving, setSaving] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const picks = useSimPicks(ctx);
  // The last lineup the server confirmed: a failed save goes back to it, never to an earlier change that also failed.
  const [confirmed] = useState(() => createConfirmedValue<SimLineupResponse>());
  useEffect(() => {
    let cancelled = false;
    api
      .getSimLineup(gameId)
      .then((body) => {
        if (cancelled) return;
        if (body.reason) {
          setState("error");
          return;
        }
        confirmed.set(body);
        setLineup(body);
        setState("ready");
      })
      .catch(() => {
        if (!cancelled) setState("error");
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
  async function save(slots: NonNullable<SimLineupResponse["slots"]>, bench: SimGamePlayer[]) {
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

  // One auto-manage save at a time: overlapping taps would each roll back to a different "previous".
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

  // The solo Autosub switch: same single-flight and roll back as Auto-manage.
  const [autosubFlight] = useState(() => createSingleFlight());
  async function toggleAutosub(next: boolean) {
    await autosubFlight.run(async () => {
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
    });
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
      ctx.notify(`Cut ${player.name}. He is back in the free-agent pool.`, "success");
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
      ctx.notify(`${player.name} ${to === "ir" ? "is on IR" : to === "taxi" ? "is on the taxi squad" : "is back on your roster"}.`, "success");
      ctx.bump();
      void refreshGame();
    },
  });

  if (state === "loading") {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <SkeletonCard lines={3} />
        <SkeletonCard lines={6} />
      </div>
    );
  }
  if (!lineup?.slots) {
    return <EmptyState title={SIM_LOAD_ERROR.lineup} subtitle="Check your connection and try again." actionLabel="Try again" onAction={() => { setState("loading"); setAttempt((n) => n + 1); }} />;
  }
  const refreshFailed = state === "error";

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
    <div className="flex flex-col gap-3">
      <SimTeamProfileHero
        ctx={ctx}
        roster={[...slots.map((sl) => sl.player), ...bench].filter((p): p is SimGamePlayer => Boolean(p))}
        weekLine={simWeekLine(week, simShowsProjections(ctx.caps))}
      />

      {overLimit ? (
        <AccentCard accent="var(--color-warning)" compact as="div">
          <div className="flex items-start gap-2">
            <ReviewGlyphChip glyph="injury" tone="warning" size={24} />
            <p className={limitBlocks ? "text-sm font-bold flex-1 min-w-0" : "text-xs font-bold flex-1 min-w-0"} role={limitBlocks ? "alert" : "status"} data-testid="over-limit-note">
              {limitBlocks
                ? `Roster over the limit: cut ${game.pending?.cuts_needed} player${game.pending?.cuts_needed === 1 ? "" : "s"} from your bench before you advance.`
                : simOverLimitNote(game.pending?.cuts_needed ?? 0)}
            </p>
          </div>
        </AccentCard>
      ) : null}

      {refreshFailed ? <RefreshFailedStrip onRetry={() => { setState("ready"); setAttempt((n) => n + 1); }} /> : null}

      {warnings.length > 0 ? (
        <AccentCard accent="var(--color-warning)" compact as="div">
          <ul className="flex flex-col gap-1" aria-label="Lineup warnings">
            {warnings.map((w, i) => (
              <li key={i} className="flex flex-col gap-1">
                {w.player_id && playerById[w.player_id] ? <SimPlayerChip player={playerById[w.player_id]} /> : null}
                <span className="flex items-start gap-2 text-xs">
                  <ReviewGlyphChip glyph="lineup" tone="warning" size={20} />
                  <span className="flex-1 min-w-0" style={{ color: "var(--color-warning)" }}>{simWarningText(w, w.player_id ? playerById[w.player_id]?.name : undefined)}</span>
                </span>
              </li>
            ))}
          </ul>
        </AccentCard>
      ) : null}

      <div className="grid grid-cols-[minmax(0,1fr)] gap-2 lg:grid-cols-2 lg:items-start">
      <CompactModule
        id="sim.team.lineup"
        testId="sim-lineup-module"
        label="Lineup"
        title={<span className="inline-flex items-center gap-2"><SimGlyph name="team" size={14} />Lineup</span>}
        parts={[...simLineupParts({ slots, projected_total: lineup.projected_total, warnings }), ...autosubParts(slots, lineup.autosub)]}
        wrapSummary
        tone={warnings.length > 0 ? "warning" : "accent"}
        defaultOpen
        action={
          <Button size="sm" variant="secondary" loading={saving} disabled={lineup.locked} onClick={auto} className="rounded-full">
            <SimGlyph name="spark" size={14} />
            <span className="ml-1.5">Auto-set</span>
          </Button>
        }
      >
        <div className="flex min-w-0 flex-col gap-1">
        {ctx.caps.can_auto_manage ? (
          <ListRow
            title="Auto-manage my lineup"
            subtitle={simAutoManageNote(Boolean(lineup.auto_manage), Boolean(lineup.lineup_edited))}
            trailing={<Toggle checked={Boolean(lineup.auto_manage)} onChange={(next) => void toggleAutoManage(next)} disabled={lineup.locked} label="Auto-manage my lineup" />}
            testId="sim-auto-manage"
          />
        ) : null}
        {ctx.caps.can_auto_manage && lineup.autosub ? (
          <ListRow
            title={AUTOSUB_LABEL}
            subtitle={autosubSwitchNote(lineup.autosub.on)}
            trailing={<Toggle checked={lineup.autosub.on} onChange={(next) => void toggleAutosub(next)} disabled={lineup.locked} label={AUTOSUB_LABEL} />}
            testId="sim-autosub"
          />
        ) : null}
        {slots.map((slot, index) => (
          <LineupRow key={`${slot.slot}-${index}`} week={game.week} slotLabel={labels[index]} slot={slot.slot} player={slot.player} locked={lineup.locked} onOpen={ctx.openPlayer} onPick={() => setPickSlot(index)} handleFor={handleFor} slotInfo={slot} autosub={lineup.autosub} onBackup={() => setBackupSlot(index)} />
        ))}
        </div>
      </CompactModule>

      <CompactModule
        id="sim.team.bench"
        testId="sim-bench-module"
        label="Bench"
        title={<span className="inline-flex items-center gap-2"><SimGlyph name="bye" size={14} />Bench</span>}
        parts={simBenchParts(bench, lineup.roster_size, lineup.roster_limit)}
        wrapSummary
        tone={overLimit ? SIM_NEGATIVE_TONE : "muted"}
        defaultOpen
      >
        <div className="flex min-w-0 flex-col gap-1">
        {bench.length === 0 ? (
          <EmptyState title="Empty bench" subtitle="Add free agents from the Players tab." />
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
        {game.can_trade ? (
          <Button size="sm" variant="ghost" onClick={onTrade}>Shop a trade</Button>
        ) : null}
        {reservesOn ? (
          <SimReserveGroups ir={lineup.ir ?? []} taxi={lineup.taxi ?? []} state={reserveState} openPlayer={ctx.openPlayer} handleFor={handleFor} />
        ) : null}
        {game.settings.mode === "dynasty" && picks ? <SimYourPicks picks={myPicks} draftYear={picks.draft_year} /> : null}
        </div>
      </CompactModule>
      </div>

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
        <SimSheet title={`Choose a ${labels[pickSlot]}`} onClose={() => setPickSlot(null)}>
          <p className="text-lg font-extrabold pr-10">Choose your {labels[pickSlot]}</p>
          <div className="flex flex-col pt-2">
            {candidates.length === 0 ? (
              <p className="text-sm" style={{ color: "var(--color-text-muted)" }}>No one on your roster fits this slot.</p>
            ) : (
              candidates.map(({ player, from }) => (
                <SimRosterLine
                  key={player.id}
                  player={player}
                  week={game.week}
                  extra={from === "slot" ? <SimToneBadge label="Starting elsewhere: swaps" tone="muted" /> : undefined}
                  trailing={
                    <>
                      <Button
                        size="sm"
                        disabled={slots[pickSlot].player?.id === player.id}
                        onClick={() => {
                          const next = simAssignSlot({ slots, bench }, pickSlot, player);
                          setPickSlot(null);
                          void save(next.slots, next.bench);
                        }}
                      >
                        Start
                      </Button>
                    </>
                  }
                />
              ))
            )}
            {slots[pickSlot].player ? (
              <Button
                variant="secondary"
                className="mt-3"
                onClick={() => {
                  const next = simAssignSlot({ slots, bench }, pickSlot, null);
                  setPickSlot(null);
                  void save(next.slots, next.bench);
                }}
              >
                Move to bench
              </Button>
            ) : null}
          </div>
        </SimSheet>
      ) : null}
    </div>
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
  const [dropId, setDropId] = useState("");
  const [slot, setSlot] = useState<SimSlot | "">("");
  const [busy, setBusy] = useState(false);
  const mustDrop = simNeedsDrop(roster.length, game.settings.roster_limit);
  const eligibleSlots = Array.from(new Set(game.settings.slots)).filter((s) => simSlotAccepts(s, player.pos));
  const draft = { add: player, drop: roster.find((p) => p.id === dropId) ?? null, startSlot: (slot || null) as SimSlot | null };
  const [bidText, setBidText] = useState("0");
  const bidding = ctx.caps?.waiver_kind === "bidding";
  const bidMax = Math.max(0, ctx.caps.budget_left ?? 0);
  const bid = bidFrom(bidText, bidMax).value;
  const bidOk = !bidding || bid !== null;
  const base = simClaimPayload(draft);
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
      ctx.notify(`${player.name} is on your team.`, "success");
      onClaimed(body.claims ?? []);
      void ctx.reloadGame();
      onClose();
    }
  }

  async function submit() {
    if (!payload) return;
    setBusy(true);
    onQueued?.(simOptimisticClaim(draft.add, draft.drop, draft.startSlot));
    if (onQueued) onClose();
    const body = await ctx.call(() => api.claimSimWaiver(ctx.gameId, payload));
    setBusy(false);
    if (body) {
      ctx.notify(simClaimQueuedLine(ctx.caps, player.name), "success");
      onClaimed(body.claims ?? []);
      void ctx.reloadGame();
      onClose();
    } else {
      onFailed?.(player.id);
    }
  }

  return (
    <SimSheet title={`Claim ${player.name}`} onClose={onClose}>
      <p className="text-lg font-extrabold pr-10">Claim {player.name}</p>
      <SimPlayerChip player={player} size={40} />
      <p className="text-xs pb-2" style={{ color: "var(--color-text-muted)" }}>
        {simClaimsNote(ctx.caps)}
      </p>
      <div className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--color-text-muted)" }}>
          {mustDrop ? "Drop (your roster is full)" : "Drop (optional)"}
          <Select aria-label="Player to drop" value={dropId} onChange={(event) => setDropId(event.target.value)}>
            <option value="">{mustDrop ? "Choose a player to drop" : "No drop"}</option>
            {roster.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.pos}) {ctx.caps?.real ? "" : simProjText(p)}
              </option>
            ))}
          </Select>
          {roster.find((p) => p.id === dropId) ? (
            <span className="flex items-center gap-2 pt-1" data-testid="claim-drop-preview">
              <span className="shrink-0 text-xs font-bold" style={{ color: "var(--color-text-secondary)" }}>Dropping</span>
              <SimPlayerChip player={roster.find((p) => p.id === dropId)!} size={32} />
            </span>
          ) : null}
        </label>
        {eligibleSlots.length > 0 ? (
          <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--color-text-muted)" }}>
            Start him if the claim wins (optional)
            <Select aria-label="Start slot" value={slot} onChange={(event) => setSlot(event.target.value as SimSlot | "")}>
              <option value="">Bench</option>
              {eligibleSlots.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </label>
        ) : null}
        {bidding ? <SimBidField value={bidText} max={bidMax} onChange={setBidText} /> : null}
        {canPickup ? (
          <Button loading={busy} disabled={mustDrop && !dropId} onClick={pickup}>
            Add now
          </Button>
        ) : null}
        <Button variant={canPickup ? "secondary" : "primary"} loading={busy} disabled={(mustDrop && !dropId) || !bidOk} onClick={submit}>
          Queue claim
        </Button>
      </div>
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
  const [mode, setModeState] = useState<"all" | "waivers">(() => lastSimPlayersMode);
  const setMode = (next: "all" | "waivers") => { lastSimPlayersMode = next; setModeState(next); };
  const [claiming, setClaiming] = useState<{ player: SimGamePlayer; roster: SimGamePlayer[] } | null>(null);
  const [claimBusyId, setClaimBusyId] = useState<string | null>(null);
  const claimLoading = useRef(false);
  const teamId = game.you?.team_id;

  // Same guard as the home screen's Claim: the roster is read when Add is tapped, and a failed read is never an empty roster
  // (that would queue a claim on a full roster with nobody to drop): stop and let them tap Add again.
  async function startClaim(player: SimGamePlayer) {
    // One claim per player: a player already queued (the list is the server's) is not queued a second time.
    if (claimLoading.current || claims.some((c) => c.add.id === player.id)) return;
    let roster: SimGamePlayer[] = [];
    if (teamId) {
      claimLoading.current = true;
      setClaimBusyId(player.id);
      try {
        roster = (await api.getSimGameTeam(gameId, teamId)).players ?? [];
      } catch {
        ctx.notify("Your roster did not load, so the claim is on hold. Tap Add to try again.", SIM_NEGATIVE_TONE);
        return;
      } finally {
        claimLoading.current = false;
        setClaimBusyId(null);
      }
    }
    setClaiming({ player, roster });
  }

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
    if (player.owner?.type === "free_agent") {
      return queuedIds.has(player.id) ? (
        <SimToneBadge label="Claim queued" tone="accent" />
      ) : (
        <Button size="sm" variant="secondary" onClick={() => void startClaim(player)} disabled={claimBusyId !== null} aria-label={`${simAddLabel(ctx.caps, player)} ${player.name}`}>
          {simAddLabel(ctx.caps, player)}
        </Button>
      );
    }
    if (player.owner?.type === "ai" && game.can_trade) {
      return (
        <Button size="sm" variant="secondary" onClick={() => onTradeFor(player)} aria-label={`Trade for ${player.name}`}>
          Trade
        </Button>
      );
    }
    return null;
  };

  return (
    <div className="flex flex-col gap-3">
      <PillRow
        ariaLabel="Players view"
        variant="fill"
        options={[
          { label: `Waivers${claims.length ? ` ${claims.length}` : ""}`, value: "waivers", glyph: "addDrop" },
          { label: "All players", value: "all", glyph: "team" },
        ]}
        active={mode}
        onSelect={(value) => setMode(value as "all" | "waivers")}
      />
      {mode === "waivers" && claims.length > 0 ? (
        <section className="flex flex-col gap-2" aria-label="Queued claims">
          <SimSectionTitle glyph="waiver" tone="accent" note={simClaimsShort(ctx.caps)}>Queued claims</SimSectionTitle>
          {claims.map((claim) => (
            <AccentCard key={claim.id} accent="var(--color-success)" compact as="div">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 flex-col gap-1">
                  <div className="flex items-center gap-2 min-w-0">
                    <ReviewGlyphChip glyph="waiver" tone="success" size={24} />
                    <SimPlayerChip player={claim.add} />
                  </div>
                  {claim.drop ? <span className="text-xs font-semibold" style={{ color: "var(--color-text-secondary)" }}>Drops <SimPlayerNameTap player={claim.drop}>{claim.drop.name}</SimPlayerNameTap> ({claim.drop.pos})</span> : null}
                  {claim.start_slot ? <span className="text-xs font-semibold" style={{ color: "var(--color-success)" }}>Starts at {claim.start_slot}</span> : null}
                </div>
                <Button size="sm" variant="ghost" onClick={() => cancel(claim)}>Cancel</Button>
              </div>
            </AccentCard>
          ))}
        </section>
      ) : null}
      {mode === "waivers" && claims.length === 0 && (game.pending?.claims ?? 0) > 0 ? (
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {game.pending?.claims} claim{game.pending?.claims === 1 ? " is" : "s are"} already queued for this week.
        </p>
      ) : null}
      <SimPlayerBrowser
        key={mode}
        gameId={gameId}
        fixedStatus={mode === "waivers" ? "available" : undefined}
        positions={simFilterPositionsFor(game.settings.slots)}
        week={game.week}
        blockEnabled={(game.settings.block_v ?? 0) >= 1}
        sorts={simSortOptionsFor(ctx.caps)}
        onOpen={ctx.openPlayer}
        actions={actions}
        refreshKey={ctx.tick}
      />
      {claiming ? (
        <ClaimSheet
          ctx={ctx}
          player={claiming.player}
          roster={claiming.roster}
          onClose={() => setClaiming(null)}
          onClaimed={setClaims}
          onQueued={(c) => setClaims([...claims.filter((x) => x.add.id !== c.add.id), c])}
          onFailed={(addId) => setClaims(claims.filter((x) => x.add.id !== addId))}
        />
      ) : null}
    </div>
  );
}

/**
 * One lineup row, one fixed grid for every row: slot badge (fixed width),
 * photo, name + one-line subline (fitted by the PlayerMetaLine ladder, never ellipsized), projection (fixed)
 * and a 40px Change / Fill control. The player's own position shows only
 * where the slot does not already say it (FLEX, SUPERFLEX), as a small dot
 * inside the subline, so rows keep identical height at 390px.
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
        extra={slotInfo && onBackup && autosubActive(autosub) ? <SimBackupLine slot={slotInfo} starterName={player.name} locked={locked} onChange={onBackup} /> : undefined}
        onOpen={onOpen}
        move={handleFor(player, { changeSlot: slotLabel, lineupLocked: locked, onChangeSlot: onPick, noCut: true })}
      />
    );
  }
  return (
    <ListRow
      testId="lineup-row"
      avatar={<PositionBadge position={slot} label={slotLabel} />}
      title="Empty slot"
      subtitle={`${locked ? "Lineup is locked" : "Tap to choose a player"}${line?.kind === "sub" ? `. ${line.text}` : ""}`}
      onPress={locked ? undefined : onPick}
      ariaLabel={`Fill ${slotLabel}`}
    />
  );
}

/** "Your picks": the shared fold (closed on phones), one summary line, then your picks by year and round. */
export function SimYourPicks({ picks, draftYear }: { picks: SimPickAsset[]; draftYear?: number | null }) {
  const groups = simPickGroups(picks);
  return (
    <SimFold id="team.picks" glyph="league" title="Your picks" summary={<span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{simPicksSummaryLine(picks)}</span>} testId="your-picks">
      {groups.length === 0 ? (
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>You hold no draft picks. Trade for some on the Trades tab.</p>
      ) : (
        groups.map((group) => (
          <div key={group.season} className="flex flex-col">
            <p className="pt-1 text-xs font-bold" style={{ color: "var(--color-text-secondary)" }}>{group.label}</p>
              <ul className="flex flex-col" aria-label={group.label}>
                {group.rounds.flatMap((r) => r.picks).map((pick, i, all) => {
                  const v = simPickRowView(pick, draftYear);
                  return (
                    <li key={pick.id} data-testid="pick-row" style={i < all.length - 1 ? { borderBottom: "var(--border-width-default) solid var(--color-border)" } : undefined}>
                      <PickTap id={pick.id} label={v.label} detail={v.detail}>
                        <ListRow title={v.title} subtitle={v.subtitle} trailing={<SimToneBadge label={v.badge} tone="accent" />} chevron divider={false} />
                      </PickTap>
                    </li>
                  );
                })}
              </ul>
          </div>
        ))
      )}
    </SimFold>
  );
}
