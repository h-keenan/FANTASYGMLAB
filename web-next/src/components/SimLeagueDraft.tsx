"use client";

import { plural } from "@/lib/displayFormat";
import { useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState, type ReactNode } from "react";

import { Button } from "@/components/Button";
import { SimLeagueReplaceWithStandings } from "@/components/SimLeagueReplace";
import { Surface } from "@/components/ui/kit";
import { EmptyState } from "@/components/EmptyState";
import { PillRow } from "@/components/PillRow";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SectionHeading } from "@/components/SectionHeading";
import { SimDraftBar } from "@/components/SimDraftBar";
import { SimDraftBoard } from "@/components/SimDraftBoard";
import { SimDraftGlyph } from "@/components/SimDraftGlyphs";
import { SimDraftGrid } from "@/components/SimDraftGrid";
import { SimDraftOverview, SimFullBoardSheet, SimRecentStrip } from "@/components/SimDraftOverview";
import { SimDraftRecapView } from "@/components/SimGameDraft";
import { DRAFT_TRADE_WORDS } from "@/components/SimDraftTrade";
import { SimLeagueScreens } from "@/components/SimLeagueGame";
import { SimIconButton, SimPlayerChip, SimPlayerLine, SimRealContext, SimSectionTitle, SimToneBadge } from "@/components/SimGameParts";
import { useDraftAnnouncements } from "@/lib/draftAnnouncements";
import { simShowsProjections } from "@/lib/simSource";
import { useLeagueToast } from "@/components/SimLeagueHooks";
import { RoomDraftCard } from "@/components/SimDraftCard";
import { SimLeagueDraftCommissioner, SimLeagueDraftTeams, SimLeagueScheduled } from "@/components/SimLeagueDraftParts";
import { useDeskWide, useDraftRoom, useTicker } from "@/components/SimLeagueDraftHooks";
import { SimRosterStrip } from "@/components/SimRosterStrip";
import { SkeletonCard } from "@/components/Skeleton";
import { Toggle } from "@/components/Toggle";
import { LetterGrade } from "@/components/ui/LetterGrade";
import { CompactModule } from "@/components/ui/CompactModule";
import { DeskColumns } from "@/components/ui/DeskColumns";
import { Sheet } from "@/components/ui/Sheet";
import { api } from "@/lib/api";
import { clockText } from "@/lib/autoDraft";
import { useBottomPillContext } from "@/lib/useBottomPillContext";
import { createQueueSaver, type QueueSaveStatus, type QueueSaver } from "@/lib/draftQueueSaver";
import { playerSurname, shortPlayerName } from "@/lib/playerNameDisplay";
import { simDraftBarModel, simDraftNeedPills, simDraftSummaryParts, simRecentPickCards } from "@/lib/simDraft";
import { SIM_QUEUE_FULL_TEXT, SIM_QUEUE_MAX, simPositionsFor, simQueueReducer, simRosterNeeds, simValueOverAdpLabel, simValueOverAdpTone, type SimGamePlayer } from "@/lib/simGame";
import { simGradeOf } from "@/lib/simGrade";
import { friendLeaguePath } from "@/lib/simFriendLeague";
import { simErrorText } from "@/lib/simErrorText";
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
} from "@/lib/simLeagueDraft";
import { useRouter } from "@/lib/useAppRouter";

/**
 * The live draft room of a friend or real league. It is the SOLO draft's screens (grid, pinned bar, recent strip, board, queue, roster, recap)
 * fed from the room by ONE adapter (lib/simLeagueDraft.ts roomToDraftState), plus what only a room with other people has: the server clock,
 * who is here, AI GM and autopick labels, and the commissioner's controls. Mobile twin: mobile/src/components/SimLeagueDraft.tsx.
 */
type Panel = "clock" | "board" | "queue" | "team" | "trade";

const muted = { color: "var(--color-text-secondary)" } as const;

function Shell({ children }: { children: ReactNode }) {
  return <main className="page-shell page-shell-desk flex flex-col gap-4">{children}</main>;
}

export function SimLeagueDraft({ id }: { id: string }) {
  const { room, offsetMs, status, feed } = useDraftRoom(id);
  // A league with no live draft open or coming has no draft room to show (and no entry to one): open the standings, replacing this page so Back is not trapped.
  if (status.phase === "gone") return <SimLeagueReplaceWithStandings id={id} />;
  if (!room) {
    if (status.phase === "error") {
      return (
        <Shell>
          <EmptyState title={DRAFT_LOAD_ERROR} subtitle="Check your connection and try again." actionLabel="Try again" onAction={() => feed.current?.refresh({ room: true })} />
        </Shell>
      );
    }
    return (
      <Shell>
        <div className="flex flex-col gap-3" aria-busy="true">
          <SkeletonCard lines={3} />
          <SkeletonCard lines={5} />
        </div>
      </Shell>
    );
  }
  return (
    <Shell>
      {/* The room's own capabilities decide it: a real NFL league has no projection, grade or ADP value, so no row, bar or sheet draws one. */}
      <SimRealContext.Provider value={room.caps?.real === true}>
        <DraftRoomView id={id} room={room} offsetMs={offsetMs} behind={status.problem ? status.message : ""} onRefresh={(roomToo) => feed.current?.refresh({ room: roomToo })} />
      </SimRealContext.Provider>
    </Shell>
  );
}

function DraftRoomView({ id, room, offsetMs, behind, onRefresh }: { id: string; room: DraftRoom; offsetMs: number; behind: string; onRefresh: (room?: boolean) => void }) {
  const router = useRouter();
  const toast = useLeagueToast();
  const desk = useDeskWide();
  const now = useTicker(500, room.state !== "complete");
  const [panel, setPanel] = useState<Panel>("clock");
  // The trade panel stays mounted once opened, so an offer being built survives a trip to the pick.
  const [tradeSeen, setTradeSeen] = useState(false);
  const [fullBoard, setFullBoard] = useState(false);
  const [sheet, setSheet] = useState<RoomRowPlayer | null>(null);
  const [queue, dispatchQueue] = useReducer(simQueueReducer, { ids: [] });
  const [added, setPlayers] = useState<Record<string, RoomRowPlayer>>({});
  const [queueStatus, setQueueStatus] = useState<QueueSaveStatus>("saved");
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
    dispatchQueue({ type: "set", ids: serverQueue });
    queueLoaded.current = true;
  }, [serverQueue]);
  useEffect(() => {
    if (queueLoaded.current) saver.current?.request(queue.ids);
  }, [queue.ids]);
  useEffect(() => {
    if (taken.size) dispatchQueue({ type: "prune", taken: [...taken] });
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
      if (out.kind === "ignored") return;
      if (out.kind === "picked") {
        toast.say(`Drafted ${player.name}`, "success");
        setSheet(null);
      } else {
        setOptimistic(null);
        if (out.kind === "unsent" || out.kind === "limited") setUnsent({ player, message: out.message });
        else toast.say(out.message, "error");
      }
      onRefresh(true);
    },
    [gate, onRefresh, toast],
  );

  const setAuto = useCallback(
    async (on: boolean) => {
      if (autoBusy) return;
      setAutoBusy(true);
      try {
        const out = await api.leagueDraftAuto(id, on);
        if (!out.ok) toast.say(draftReasonMessage(out.reason, out.message), "error");
      } catch (error) {
        toast.say(simErrorText(error, "Could not change autopick. Try again."), "error");
      } finally {
        setAutoBusy(false);
        onRefresh(true);
      }
    },
    [autoBusy, id, onRefresh, toast],
  );

  const runCommand = useCallback(
    async (key: CommissionerKey) => {
      if (command) return;
      setCommand(key);
      try {
        const { route, body } = commissionerRoute(key);
        const out = await api.leagueDraftCommand(id, route, body);
        if (key === "start" && out.reason === "not_everyone_here" && out.waiting_for?.length) setMissing(out.waiting_for); // ask first, naming them
        else if (!out.ok) toast.say(draftReasonMessage(out.reason, out.message), "error");
        else setMissing(null);
      } catch (error) {
        toast.say(simErrorText(error, "Could not do that. Try again."), "error");
      } finally {
        setCommand(null);
        onRefresh(true);
      }
    },
    [command, id, onRefresh, toast],
  );

  /** The commissioner's new time per pick, while the draft is paused. */
  const setPickTime = useCallback(
    async (seconds: number) => {
      if (command || seconds === room.draft.seconds) return;
      try {
        const out = await api.leagueDraftCommand(id, "settings", { seconds });
        if (!out.ok) toast.say(draftReasonMessage(out.reason, out.message), "error");
      } catch (error) {
        toast.say(simErrorText(error, "Could not change the time per pick. Try again."), "error");
      } finally {
        onRefresh(true);
      }
    },
    [command, id, onRefresh, toast, room.draft.seconds],
  );

  const toggleQueue = useCallback(
    (player: RoomRowPlayer) => {
      const inQueue = queue.ids.includes(player.id);
      if (!inQueue && queue.ids.length >= SIM_QUEUE_MAX) {
        toast.say(SIM_QUEUE_FULL_TEXT, "info");
        return;
      }
      setPlayers((prev) => ({ ...prev, [player.id]: player }));
      dispatchQueue({ type: inQueue ? "remove" : "add", id: player.id });
    },
    [queue.ids, toast],
  );

  const need = simDraftNeedPills(draft.your_roster, slots);
  const needs = simRosterNeeds(draft.your_roster, slots);
  const queued = queue.ids.map((pid) => players[pid]).filter(Boolean);
  const names = useMemo(() => Object.fromEntries((room.teams ?? []).map((t) => [t.team_id, t])), [room.teams]);
  const holder = room.clock ? names[room.clock.team_id] : undefined;
  useDraftAnnouncements({
    ready: true,
    picks: draft.picks ?? [],
    teamName: (teamId) => teamLabel(names[teamId]),
    onClock,
    secondsLeft: room.state === "live" ? secondsLeft : null,
  });
  const autoOn = Boolean(you?.auto);

  // The player the bar offers: the head of your queue, else the best player your team can take.
  const suggestion: { player: RoomRowPlayer; kicker: string } | null = (() => {
    const fromQueue = queued.find((p) => !taken.has(p.id));
    if (fromQueue) return { player: fromQueue, kicker: "Next in your queue" };
    const best = (room.best?.items ?? []).find((p) => p.fits !== false) ?? room.best?.items?.[0];
    return best ? { player: roomPlayer(best), kicker: "Best available" } : null;
  })();
  // The panel tabs live in the phone's bottom bar, as in the solo draft; on the clock its button drafts the suggested player.
  const short = suggestion ? shortPlayerName(suggestion.player.name) : "";
  const inRoom = room.state === "live" || room.state === "paused";
  const tabs = [
    { label: "Clock", value: "clock", glyph: "history" as const },
    { label: "Best", value: "board", glyph: "players" as const },
    { label: `Queue${queue.ids.length ? ` ${queue.ids.length}` : ""}`, value: "queue", glyph: "queue" as const },
    { label: "Team", value: "team", glyph: "recaps" as const },
    ...(room.trade?.open ? [{ label: DRAFT_TRADE_WORDS.title, value: "trade", glyph: "trades" as const }] : []),
  ];
  function openPanel(next: Panel) {
    if (next === "trade") setTradeSeen(true);
    setPanel(next);
  }
  const pillOwnsTabs = useBottomPillContext(
    inRoom && !desk
      ? {
          id: "league-draft",
          label: "Draft panels",
          tabs: tabs.map(({ value, ...tab }) => ({ key: value, ...tab })),
          activeKey: panel,
          onSelect: (key) => openPanel(key as Panel),
          primary: onClock && suggestion
            ? { key: "draft", label: `Draft ${short}`, busy: Boolean(pickBusy), onPress: () => void pick(suggestion.player) }
            : { key: "autopick", label: autoOn ? "Autopick on" : "Autopick", glyph: "recommended", disabled: autoBusy, onPress: () => void setAuto(!autoOn) },
        }
      : null,
  );

  // The solo draft's trade panel on this league's own routes (SimLeagueScreens, screen "draft"): the same offers, builder and buttons.
  const tradeClock = room.state === "live" ? (onClock ? `You are on the clock ${clockText(secondsLeft ?? 0)}` : `On the clock ${clockText(secondsLeft ?? 0)}`) : "The draft is paused.";
  const tradePanel = room.trade?.open && (tradeSeen || panel === "trade" || desk) ? (
    <div hidden={!desk && panel !== "trade"}>
      <SimLeagueScreens id={id} screen="draft" fallback={null} draftTrade={{ onClock, clockLine: desk ? null : tradeClock, onGoToPick: () => setPanel("clock") }} />
    </div>
  ) : null;

  const loadBest = useCallback(
    async (query: string, signal: AbortSignal) => {
      const q = new URLSearchParams(query);
      const params = new URLSearchParams({ page: q.get("page") ?? "1", page_size: q.get("page_size") ?? "25", only: "players" });
      if (q.get("q")) params.set("q", q.get("q") as string);
      if (q.get("pos")) params.set("pos", q.get("pos") as string);
      const body = await api.getLeagueDraft(id, params.toString(), signal);
      if (!body.ok || !body.best) throw new Error(body.message ?? DRAFT_LOAD_ERROR);
      return { items: body.best.items.map(roomPlayer), total: body.best.total };
    },
    [id],
  );
  // The board re-reads when the number of picks changes, at most every few seconds, so a busy draft does not eat the read limit.
  const boardKey = useThrottledKey(room.picks_made ?? 0, 6000);
  if (room.state === "complete") {
    return (
      <>
        {toast.node}
        {room.caps?.real ? (
          // No projection exists in a real league, so no team is graded and no pick is a steal or a reach: the board and the way on are all it shows.
          <Surface>
            <h2 className="text-base font-bold">Your team is set.</h2>
            <div className="mt-3"><Button fullWidth onClick={() => router.push(friendLeaguePath(id))}>{DRAFT_GO_TO_LEAGUE}</Button></div>
          </Surface>
        ) : (
          <SimDraftRecapView recap={roomRecap(room)} youTeamId={you?.team_id} onStart={() => router.push(friendLeaguePath(id))} startLabel={DRAFT_GO_TO_LEAGUE} heading="Your team is set." />
        )}
        <SimDraftGrid draft={draft} teams={teamCount} onOpen={(p) => setSheet(p as RoomRowPlayer)} />
        <LeaguePlayerSheet player={sheet} onClose={() => setSheet(null)} />
      </>
    );
  }

  const rowActions = (player: SimGamePlayer) => {
    const row = player as RoomRowPlayer;
    return onClock ? (
      <SimIconButton label={`Draft ${player.name}`} primary filled={queue.ids[0] === player.id} busy={pickBusy === player.id} disabled={row.fits === false || Boolean(pickBusy)} onClick={() => void pick(row)}>
        <SimDraftGlyph name="draft" />
      </SimIconButton>
    ) : (
      <SimIconButton label={queue.ids.includes(player.id) ? `Remove ${player.name} from queue` : `Queue ${player.name}`} pressed={queue.ids.includes(player.id)} onClick={() => toggleQueue(row)}>
        <SimDraftGlyph name={queue.ids.includes(player.id) ? "queued" : "queue"} />
      </SimIconButton>
    );
  };
  const rowChips = (player: SimGamePlayer) => {
    const row = player as RoomRowPlayer;
    const inQueue = queue.ids.includes(player.id);
    const full = !inQueue && queue.ids.length >= SIM_QUEUE_MAX;
    return (
      <>
        <button
          type="button"
          aria-pressed={inQueue}
          aria-label={`Queue ${player.name}`}
          className="relative inline-flex items-center gap-1 rounded-full px-2 text-caption font-bold after:absolute after:inset-x-0 after:-inset-y-[10px] after:content-['']"
          style={{ minHeight: 24, color: inQueue ? "var(--color-accent)" : "var(--color-text-secondary)", background: inQueue ? "var(--color-accent-soft)" : "var(--glass-input-bg)" }}
          onClick={() => toggleQueue(row)}
        >
          <SimDraftGlyph name={inQueue ? "queued" : "queue"} />
          {inQueue ? "Queued" : full ? "Queue full" : "Queue"}
        </button>
        {row.fits === false ? <span className="text-caption" style={muted}>Does not fit your lineup right now</span> : null}
      </>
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
    <section className="flex flex-col gap-2" aria-label="Your queue">
      <SimSectionTitle glyph="checklist" note={`${DRAFT_AUTO_NOTE} ${queue.ids.length}/${SIM_QUEUE_MAX}`}>Queue</SimSectionTitle>
      {queued.length === 0 ? (
        <EmptyState title="Nothing queued" subtitle="Tap Queue on any player to line up your picks." />
      ) : (
        queued.map((player, index) => (
          <SimPlayerLine
            key={player.id}
            player={player}
            onOpen={(p) => setSheet(p as RoomRowPlayer)}
            trailing={
              onClock ? (
                <Button size="sm" variant={index === 0 ? "primary" : "secondary"} loading={pickBusy === player.id} disabled={Boolean(pickBusy)} onClick={() => void pick(player)} aria-label={`Draft ${player.name}`}>
                  <SimDraftGlyph name="draft" />
                  <span className="ml-1">Draft</span>
                </Button>
              ) : undefined
            }
            expandedExtra={
              <div className="flex items-center gap-1" data-testid="queue-controls">
                <Button size="sm" variant="ghost" aria-label={`Move ${player.name} up`} disabled={index === 0} onClick={() => dispatchQueue({ type: "move", id: player.id, delta: -1 })}>
                  <SimDraftGlyph name="up" />
                </Button>
                <Button size="sm" variant="ghost" aria-label={`Move ${player.name} down`} disabled={index === queued.length - 1} onClick={() => dispatchQueue({ type: "move", id: player.id, delta: 1 })}>
                  <SimDraftGlyph name="down" />
                </Button>
                <Button size="sm" variant="ghost" aria-label={`Remove ${player.name}`} onClick={() => dispatchQueue({ type: "remove", id: player.id })}>
                  <SimDraftGlyph name="remove" />
                </Button>
              </div>
            }
          />
        ))
      )}
    </section>
  );

  const recent = [...(draft.picks ?? [])].reverse().slice(0, 40);
  const teamPanel = (
    <div className="flex flex-col gap-4" data-testid="draft-team-panel">
      <section className="flex flex-col gap-2" aria-label="Your roster">
        <SectionHeading note={`Starters: ${slots.join(", ")}.`}>Your roster</SectionHeading>
        {needs.length ? (
          <ul className="grid gap-2" style={{ gridTemplateColumns: `repeat(${needs.length}, minmax(0, 1fr))` }} aria-label="Roster needs">
            {needs.map((n) => (
              <li key={n.pos} className="glass-surface p-2 text-center">
                <p className="text-xs font-bold">{n.pos}</p>
                <p className="text-sm font-extrabold" style={{ color: n.have >= n.starters ? "var(--color-success)" : "var(--color-warning)" }}>
                  {n.have}/{n.starters}
                </p>
              </li>
            ))}
          </ul>
        ) : null}
        {draft.your_roster.length === 0 ? (
          <EmptyState title="No picks yet" subtitle="Tap a player to draft them." />
        ) : (
          draft.your_roster.map((player) => <SimPlayerLine key={player.id} player={player} onOpen={(p) => setSheet(p as RoomRowPlayer)} />)
        )}
      </section>
      <section className="flex flex-col gap-2" aria-label="Pick log">
        <SectionHeading note={simShowsProjections(room.caps) ? "Newest first. Steal and reach compare a pick to its ADP." : "Newest first."}>Pick log</SectionHeading>
        {recent.length === 0 ? (
          <EmptyState title="No picks yet" subtitle="Picks show up here as the draft moves." />
        ) : (
          recent.map((pk) => {
            const owner = names[pk.team_id];
            const tag = pk.auto ? "Autopick" : null;
            return (
              <SimPlayerLine
                key={pk.pick_no}
                player={pk.player}
                onOpen={(p) => setSheet(p as RoomRowPlayer)}
                extra={
                  <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                    #{pk.pick_no} · {teamLabel(owner)}
                    {owner?.is_ai ? " · AI GM" : tag ? ` · ${tag}` : ""}
                  </span>
                }
                trailing={pk.value_over_adp != null && simValueOverAdpLabel(pk.value_over_adp) ? <SimToneBadge label={simValueOverAdpLabel(pk.value_over_adp)} tone={simValueOverAdpTone(pk.value_over_adp)} /> : null}
              />
            );
          })
        )}
      </section>
    </div>
  );

  const recentCards = simRecentPickCards(draft, 6);
  const openCard = (card: { player: { id: string } }) => {
    const found = players[card.player.id];
    if (found) setSheet(found);
  };
  const barPlayer = suggestion?.player ?? null;
  const last = barPlayer ? playerSurname(barPlayer.name) : "";
  const clockLine = (
    <div className="flex flex-col gap-1" data-testid="draft-status">
      {room.state === "paused" ? (
        <>
          <p className="text-base font-extrabold" role="status" style={{ color: "var(--color-warning)" }}>{DRAFT_PAUSED}</p>
          <p className="text-sm" style={muted}>{DRAFT_PAUSED_NOTE}</p>
        </>
      ) : null}
      <div className="flex items-center justify-between gap-3">
        {onClock ? (
          <span className="text-title font-extrabold" style={{ color: "var(--color-accent)" }} data-testid="on-the-clock">{DRAFT_ON_CLOCK}</span>
        ) : (
          <span className="min-w-0 break-words text-sm font-bold" data-testid="who-is-up">
            {holder ? `${teamLabel(holder)}${teamTag(holder) ? ` (${teamTag(holder)})` : ""} is picking` : "Waiting for the next pick"}
          </span>
        )}
        {secondsLeft !== null ? (
          <span className="shrink-0 text-title font-extrabold tabular-nums" data-testid="pick-clock" style={{ color: secondsLeft <= 10 && room.state === "live" ? "var(--color-warning)" : onClock ? "var(--color-accent)" : "var(--color-text-primary)" }}>
            {clockText(secondsLeft)}
          </span>
        ) : null}
      </div>
      {room.clock?.time_added ? <p className="text-caption" style={muted}>Time was added to this pick.</p> : null}
    </div>
  );
  const header = (
    <CompactModule
      id="league.draft.clock"
      title="Draft clock"
      testId="draft-clock-module"
      tone="accent"
      glow={onClock}
      persist={false}
      parts={simDraftSummaryParts(draft, teamCount, need, { picking: Boolean(pickBusy) })}
      preview={
        <div className="flex flex-col gap-2" data-testid="draft-pinned">
          {clockLine}
          {barPlayer ? (
            <SimDraftBar
              model={simDraftBarModel(barPlayer, need)}
              kicker={suggestion?.kicker}
              onOpen={() => setSheet(barPlayer)}
              grade={simGradeOf(barPlayer)}
              action={onClock ? <Button size="sm" loading={pickBusy === barPlayer.id} disabled={Boolean(pickBusy)} onClick={() => void pick(barPlayer)}>Draft {last}</Button> : null}
            />
          ) : null}
          {unsent ? (
            <div role="alert" className="flex flex-col gap-1" data-testid="pick-unsent">
              <p className="m-0 text-sm" style={{ color: "var(--color-warning)" }}>{unsent.message}</p>
              <Button size="sm" variant="secondary" loading={pickBusy === unsent.player.id} onClick={() => void pick(unsent.player)}>{`Try again: ${unsent.player.name}`}</Button>
            </div>
          ) : null}
          <div className="flex items-center justify-between gap-2" data-testid="auto-draft-bar">
            <span className="text-sm font-bold">Autopick</span>
            <Toggle checked={autoOn} disabled={autoBusy} onChange={(on) => void setAuto(on)} label="Autopick" stateLabel={autoOn ? "On" : "Off"} />
          </div>
          {autoOn && (you?.missed_in_a_row ?? 0) >= 2 ? <p className="text-caption" style={muted}>{DRAFT_AUTO_MISSED}</p> : null}
          <SimRecentStrip cards={recentCards} onOpenPlayer={openCard} onFullBoard={() => setFullBoard(true)} />
          <SimRosterStrip roster={draft.your_roster} slots={slots} rosterLimit={room.draft.roster_limit ?? slots.length} bench={room.draft.bench} onOpen={(p) => setSheet(p as RoomRowPlayer)} />
        </div>
      }
    >
      <p className="text-xs" style={muted}>{autoOn ? "Autopick is on. It takes your queue first, then the best player that fits." : DRAFT_AUTO_NOTE}</p>
    </CompactModule>
  );

  const failedStrip = queueStatus === "failed" ? <RefreshFailedStrip testId="queue-not-saved" text={DRAFT_QUEUE_NOT_SAVED} onRetry={() => saver.current?.retry()} /> : null;
  const behindStrip = behind ? (
    <p role="status" className="m-0 text-sm" style={muted} data-testid="draft-behind">{behind}</p>
  ) : null;
  const tools = (
    <>
      <SimLeagueDraftCommissioner room={room} busy={command} onRun={(key) => void runCommand(key)} missing={missing} onCancelStart={() => setMissing(null)} onPickTime={(s) => void setPickTime(s)} />
      <SimLeagueDraftTeams room={room} />
    </>
  );

  if (room.state === "scheduled") {
    return (
      <>
        {toast.node}
        {behindStrip}
        <SimLeagueScheduled
          room={room}
          offsetMs={offsetMs}
          now={now}
          autopick={
            <Surface testId="draft-autopick-early">
              <div className="flex flex-col gap-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-title-sm font-semibold">Autopick</span>
                  <Toggle checked={autoOn} disabled={autoBusy} onChange={(on) => void setAuto(on)} label="Autopick" stateLabel={autoOn ? "On" : "Off"} />
                </div>
                <p className="m-0 text-sm" style={muted}>{autoOn ? DRAFT_AUTO_EARLY_ON : DRAFT_AUTO_EARLY_OFF}</p>
              </div>
            </Surface>
          }
          commissioner={
            <>
              <RoomDraftCard room={room} leagueId={id} onSaved={() => onRefresh(true)} />
              <SimLeagueDraftCommissioner room={room} busy={command} onRun={(key) => void runCommand(key)} missing={missing} onCancelStart={() => setMissing(null)} onPickTime={(s) => void setPickTime(s)} />
            </>
          }
          queue={
            <>
              {failedStrip}
              {queuePanel}
              <section className="flex flex-col gap-2" aria-label="Players">
                <SimSectionTitle glyph="people" note="Tap Queue to line up your first picks.">Players</SimSectionTitle>
                {board}
              </section>
            </>
          }
        />
        <LeaguePlayerSheet player={sheet} onClose={() => setSheet(null)} queued={sheet ? queue.ids.includes(sheet.id) : false} onToggleQueue={toggleQueue} />
      </>
    );
  }

  if (desk) {
    return (
      <>
        {toast.node}
        {behindStrip}
        {failedStrip}
        <DeskColumns
          sideSize="wide"
          testId="draft-desktop-board"
          main={
            <>
              {header}
              {tools}
              <SimFullBoardSheet open={fullBoard} onClose={() => setFullBoard(false)} draft={draft} teams={teamCount} onOpen={(p) => setSheet(p as RoomRowPlayer)} />
              <section className="flex flex-col gap-2 desk-wide" aria-label="Draft board">
                <SectionHeading note="Rounds by team. Your column is outlined.">Draft board</SectionHeading>
                <SimDraftGrid draft={draft} teams={teamCount} onOpen={(p) => setSheet(p as RoomRowPlayer)} />
              </section>
              {/* Under the board, not under the long player list: an offer has to be reachable while the clock runs. */}
              {tradePanel ? <section id="draft-trade" className="flex scroll-mt-20 flex-col gap-2 pt-2" aria-label="Trade"><SectionHeading>Trade</SectionHeading>{tradePanel}</section> : null}
            </>
          }
          side={
            <>
              <section className="flex flex-col gap-2" aria-label="Best available">
                <SectionHeading>Best available</SectionHeading>
                {board}
              </section>
              {queuePanel}
              {teamPanel}
            </>
          }
        />
        <LeaguePlayerSheet player={sheet} onClose={() => setSheet(null)} onClock={onClock} busy={Boolean(pickBusy)} onDraft={(p) => void pick(p)} queued={sheet ? queue.ids.includes(sheet.id) : false} onToggleQueue={toggleQueue} />
      </>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {toast.node}
      {behindStrip}
      {failedStrip}
      {pillOwnsTabs ? null : <PillRow ariaLabel="Draft panels" variant="fill" options={tabs} active={panel} onSelect={(value) => openPanel(value as Panel)} />}
      {panel === "clock" ? header : null}
      {panel === "clock" ? tools : null}
      {panel === "clock" ? <SimDraftOverview draft={draft} teams={teamCount} onFullBoard={() => setFullBoard(true)} /> : null}
      <SimFullBoardSheet open={fullBoard} onClose={() => setFullBoard(false)} draft={draft} teams={teamCount} onOpen={(p) => setSheet(p as RoomRowPlayer)} />
      {tradePanel}
      {panel === "board" ? board : panel === "queue" ? queuePanel : panel === "team" ? teamPanel : null}
      <LeaguePlayerSheet player={sheet} onClose={() => setSheet(null)} onClock={onClock} busy={Boolean(pickBusy)} onDraft={(p) => void pick(p)} queued={sheet ? queue.ids.includes(sheet.id) : false} onToggleQueue={toggleQueue} />
    </div>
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
    const timer = window.setTimeout(() => {
      last.current = Date.now();
      setKey((k) => k + 1);
    }, wait);
    return () => window.clearTimeout(timer);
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
  const grade = player ? simGradeOf(player) : null;
  const real = useContext(SimRealContext);
  const rank = (player as (RoomRowPlayer & { overall_rank?: number | null }) | null)?.overall_rank;
  return (
    <Sheet open={Boolean(player)} onClose={onClose} title={player?.name ?? "Player"} size="sm" testId="league-draft-player">
      {player ? (
        <div className="flex flex-col gap-3">
          <SimPlayerChip player={player} size={48} nonInteractive="This is the player's own sheet" extra={grade?.grade ? <LetterGrade grade={grade} size="md" /> : undefined} />
          <dl className="m-0 grid grid-cols-2 gap-2 text-sm" aria-label="Player facts">
            {[
              ["Team", player.team ?? "Free agent"],
              ...(real && player.age == null ? [] : [["Age", player.age != null ? String(Math.floor(player.age)) : "Not listed"]]),
              ...(real && player.bye_week == null ? [] : [["Bye week", player.bye_week != null ? `Week ${player.bye_week}` : "Not listed"]]),
              ...(real ? (rank ? [["Overall rank", `#${rank}`]] : []) : [["Projection", player.projection ? `${player.projection.toFixed(1)} a game` : "Not listed"]]),
              ["Status", player.status === "out" ? (player.out_weeks > 0 ? `Out ${plural(player.out_weeks, "week")}` : "Out") : "Healthy"],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col">
                <dt className="text-label font-semibold" style={muted}>{label}</dt>
                <dd className="m-0">{value}</dd>
              </div>
            ))}
          </dl>
          {player.fits === false ? <p className="m-0 text-sm" style={muted}>This player does not fit your team right now. You still have starting spots to fill.</p> : null}
          {onClock && onDraft ? (
            <Button fullWidth loading={busy} disabled={player.fits === false} onClick={() => onDraft(player)}>{`Draft ${player.name}`}</Button>
          ) : null}
          {onToggleQueue ? (
            <Button fullWidth variant="secondary" onClick={() => onToggleQueue(player)}>{queued ? "Remove from queue" : "Add to queue"}</Button>
          ) : null}
        </div>
      ) : null}
    </Sheet>
  );
}
