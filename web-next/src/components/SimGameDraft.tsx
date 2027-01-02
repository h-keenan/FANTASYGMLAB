"use client";

import { useDraftAnnouncements } from "@/lib/draftAnnouncements";
import { SIM_NEGATIVE_TONE } from "@/lib/simTone";
import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";

import { AccentCard } from "@/components/AccentCard";
import { Button } from "@/components/Button";
import { DRAFT_TRADE_WORDS, SimDraftTrade } from "@/components/SimDraftTrade";
import { EmptyState } from "@/components/EmptyState";
import { PillRow } from "@/components/PillRow";
import { Toggle } from "@/components/Toggle";
import { useBottomPillContext } from "@/lib/useBottomPillContext";
import { SectionHeading } from "@/components/SectionHeading";
import { SimDraftBoard } from "@/components/SimDraftBoard";
import { SimDraftGrid } from "@/components/SimDraftGrid";
import { SimDraftGlyph } from "@/components/SimDraftGlyphs";
import { SimRosterStrip } from "@/components/SimRosterStrip";
import { SimDraftOverview, SimFullBoardSheet, SimRecentStrip, SimSurvivalLine } from "@/components/SimDraftOverview";
import { SimDraftHero } from "@/components/SimDraftHero";
import { SimIconButton, SimPlayerChip, SimPlayerLine, SimToneBadge, useSimWide, type SimCtx } from "@/components/SimGameParts";
import { SkeletonCard } from "@/components/Skeleton";
import { ToneBadge } from "@/components/ToneBadge";
import { PulseChip } from "@/components/Motion";
import { CompactModule } from "@/components/ui/CompactModule";
import { SimDraftBar } from "@/components/SimDraftBar";
import { SimPickBanner } from "@/components/SimMoments";
import { useSimCelebrations } from "@/lib/useSimCelebrations";
import { api } from "@/lib/api";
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
} from "@/lib/autoDraft";
import { simDraftBarModel, simDraftNeedPills, simDraftSummaryParts, simDraftSurvival, simRecentPickCards } from "@/lib/simDraft";
import { simGradeOf } from "@/lib/simGrade";
import { simBannerPush } from "@/lib/simMoments";
import { LetterGrade } from "@/components/ui/LetterGrade";
import {
  SIM_QUEUE_MAX,
  SIM_QUEUE_FULL_TEXT,
  simFmtPts,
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
} from "@/lib/simGame";
import { playerSurname, shortPlayerName } from "@/lib/playerNameDisplay";
import { createQueueSaver, type QueueSaveStatus, type QueueSaver } from "@/lib/draftQueueSaver";
import { RefreshFailedStrip } from "@/components/RefreshFailedStrip";
import { SIM_LOAD_ERROR } from "@/lib/simErrorCopy";

type Panel = "clock" | "board" | "queue" | "recap" | "trade";

/**
 * The draft room: ONE compact clock module (a dense status line with the pick action, expanding to needs, best
 * available and AUTO DRAFT), who has been drafted (recent picks + mini board), and ONE tab row on phones:
 * Clock, Best (search, one filter/sort row), your queue and the Recap (your roster by need and the pick log). At desktop
 * widths the same data becomes one live board: the rounds-by-teams grid beside best available, your queue and recent picks. The pick clock runs only while you are on the
 * turn; at zero, and while AUTO DRAFT is on, your queue goes first and then your chosen mode picks. A
 * pick resolves every AI pick up to your next turn in one call.
 */

export function SimGameDraft({ ctx, onComplete }: { ctx: SimCtx; onComplete: (recap: SimDraftRecap | null) => void }) {
  const { gameId, game, call } = ctx;
  const wide = useSimWide();
  const [draft, setDraft] = useState<SimDraftState | null>(null);
  const [hint, setHint] = useState<SimDraftHint | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "ready" | "error">("loading");
  const [queue, dispatchQueue] = useReducer(simQueueReducer, { ids: [] });
  const [players, setPlayers] = useState<Record<string, SimGamePlayer>>({});
  const [panel, setPanel] = useState<Panel>("clock");
  // The trade panel stays mounted once opened, so an offer being built survives a trip to the pick.
  const [tradeSeen, setTradeSeen] = useState(false);
  const [busy, setBusy] = useState<"pick" | "auto" | null>(null);
  // Optimistic pick: the player the user just tapped, shown as drafted until the server answers.
  const [optimistic, setOptimistic] = useState<SimGamePlayer | null>(null);
  const pickInFlight = useRef(false);
  // The pick number an auto pick already fired for, so a clock that is still at zero cannot fire twice for one turn.
  const autoFiredFor = useRef<number | null>(null);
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
  const [freshPickNos, setFreshPickNos] = useState<number[]>([]);
  // The players that just landed on YOUR roster (kept until the next pick), and whether the sim picked them.
  const [landed, setLanded] = useState<{ ids: string[]; auto: boolean }>({ ids: [], auto: false });
  const [attempt, setAttempt] = useState(0);
  const [fullBoard, setFullBoard] = useState(false);
  const queueLoaded = useRef(false);
  // Saves the queue one request at a time, newest last, a few tries, then "not saved" with Retry (lib/draftQueueSaver.ts).
  // The saver is created before the load effect below, so the first read can hand it the server's queue.
  const [queueStatus, setQueueStatus] = useState<QueueSaveStatus>("saved");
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
      // Saved only once the server says so, so auto-pick never drafts from an older queue than the one shown without it being said.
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
      .getSimDraft(gameId, "page=1&page_size=1")
      .then((body) => {
        if (cancelled) return;
        if (body.reason) {
          ctx.notify(body.message ?? "Could not load the draft.", SIM_NEGATIVE_TONE);
          setLoadState("error");
          return;
        }
        setDraft(body.draft ?? null);
        setHint(body.hint ?? null);
        const serverQueue = body.draft?.queue ?? [];
        // A refetch must not overwrite edits not yet saved.
        const unsaved = queueLoaded.current && Boolean(saver.current?.hasUnsaved());
        if (!unsaved) {
          saver.current?.markSaved(serverQueue);
          dispatchQueue({ type: "set", ids: serverQueue });
        }
        queueLoaded.current = true;
        const savedAuto = body.draft?.auto_draft;
        if (savedAuto && !autoSync.current.saving && !autoSync.current.want) {
          autoSync.current.saved = savedAuto;
          setAutoOn(savedAuto.on);
          setAutoMode(savedAuto.mode);
        }
        if (body.draft) rememberPlayers(body.draft.your_roster, body.draft.picks);
        setLoadState("ready");
      })
      .catch(() => {
        if (!cancelled) setLoadState("error");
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

  // Best player still on the board by ADP: the bar's avatar line when the server has no pick suggestion for you.
  const [topAvailable, setTopAvailable] = useState<SimGamePlayer | null>(null);
  const madePicks = draft?.picks?.length ?? 0;
  useEffect(() => {
    if (hint || loadState !== "ready") return;
    let cancelled = false;
    Promise.resolve(api.getSimGamePlayers(gameId, "status=available&sort=adp&page=1&page_size=1"))
      .then((body) => {
        if (!cancelled) setTopAvailable(body?.items?.[0] ?? null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [gameId, hint, loadState, madePicks, ctx.tick]);

  // Persist the queue shortly after it changes (auto-pick reads it server-side).
  useEffect(() => {
    if (!queueLoaded.current) return;
    saver.current?.request(queue.ids);
  }, [queue.ids]);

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
      if (made.length) dispatchQueue({ type: "prune", taken: made.map((m) => m.player.id) });
      if (body.game) ctx.setGame(body.game);
      ctx.bump();
      if (body.completed) onComplete(body.recap ?? null);
    },
    [ctx, onComplete],
  );

  async function pick(player: SimGamePlayer) {
    // A ref, not state: two taps in the same frame must still submit once.
    if (busy || pickInFlight.current) return;
    pickInFlight.current = true;
    setBusy("pick");
    setOptimistic(player);
    const body = await call(() => api.simDraftPick(gameId, player.id, draft?.pick_no));
    setBusy(null);
    pickInFlight.current = false;
    if (body) {
      applyResult(body);
      // The pick moment (Celebrations on): a top banner shows your pick, already revealed. Not on the draft's last pick: the recap follows.
      const youId = ctx.game.you?.team_id;
      const mine = youId && !body.completed ? (body.picks ?? []).find((m) => m.team_id === youId) : undefined;
      if (celebrate && mine) setBanner((b) => ({ queue: simBannerPush(b.queue, mine), board: [...(draft?.picks ?? []), ...(body.picks ?? [])].filter((m) => m.team_id === youId) }));
      setOptimistic(null);
      // Refresh the hint for the next turn.
      api
        .getSimDraft(gameId, "page=1&page_size=1")
        .then((next) => setHint(next.hint ?? null))
        .catch(() => {});
    } else {
      // Rejected (player_taken / already_picked / conflict): roll the row back and reload a fresh board.
      setOptimistic(null);
      // The call already said the real reason (someone else took him, the clock, no connection) in its own notice; a second generic red one would replace it.
      setAttempt((n) => n + 1);
      ctx.bump();
    }
  }

  /** One auto pick for the turn on the clock (the clock ran out, or AUTO DRAFT is on). Never the whole draft. */
  const autoPickOnce = useCallback(async () => {
    if (pickInFlight.current || autoFiredFor.current === draft?.pick_no) return;
    autoFiredFor.current = draft?.pick_no ?? null;
    pickInFlight.current = true;
    setBusy("auto");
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

  const turnNow = Boolean(draft?.on_the_clock?.is_you) && draft?.status === "in_progress";
  const completeNow = draft?.status === "complete";
  // The clock ticks once a second while the draft runs, and every turn of yours starts a fresh one (derived from the pick number).
  useEffect(() => {
    if (completeNow) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    // Coming back to the tab: the clock kept counting, but the player gets a fair short grace before the auto pick.
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      const t = Date.now();
      setTurnStart((prev) => (prev.pickNo < 0 ? prev : { ...prev, at: clockStartAfterReturn(prev.at, t) }));
      setNow(t);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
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
    const id = window.setTimeout(() => void autoPickOnce(), 0);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [secondsLeft, turnNow, completeNow, busyNow]);
  // AUTO DRAFT on: every turn of yours is picked for you after a short pause. Switching it off hands control straight back.
  useEffect(() => {
    if (!shouldAutoDraftNow({ enabled: autoOn, onClock: turnNow, complete: completeNow, busy: busyNow })) return;
    const id = window.setTimeout(() => void autoPickOnce(), AUTO_DRAFT_STEP_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoOn, turnNow, completeNow, busyNow, draft?.pick_no]);

  const teamNames = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of draft?.teams ?? []) map[t.team_id] = t.is_you ? `${t.name} (you)` : t.name;
    return map;
  }, [draft?.teams]);
  // Spoken through the shared announcer: your turn, each pick once, 30 and 10 seconds on your own clock. The ticking clock is not read out.
  useDraftAnnouncements({
    ready: draft !== null,
    picks: draft?.picks ?? [],
    teamName: (teamId) => teamNames[teamId] ?? "Team",
    onClock: turnNow,
    secondsLeft: game.daily ? null : secondsLeft,
  });

  // Phones (concept A): the draft room's panel tabs live in the bottom pill: Clock, Best, Queue, Recap. On the clock the chip is
  // "Draft T. Okafor" (the pick the bar suggests); otherwise it is Auto draft.
  const onClockNow = Boolean(draft?.on_the_clock?.is_you) && draft?.status === "in_progress";
  // The first tab is the pick itself; a Daily draft has no pick clock, so it is not called one.
  const clockTab = game.daily ? { label: "Draft", glyph: "picks" as const } : { label: "Clock", glyph: "history" as const };
  const hintName = hint?.player.name?.trim() ?? "";
  const hintShort = hintName ? shortPlayerName(hintName) : "";
  const draftChip = onClockNow && hint && hintShort ? { key: "draft", label: `Draft ${hintShort}`, busy: busy === "pick", onPress: () => void pick(hint.player) } : null;
  const tradeOpen = Boolean(draft?.trade?.open);
  const tradeOffers = draft?.trade?.offers?.filter((o) => o.draft?.open !== false).length ?? 0;
  function openPanel(next: Panel) {
    if (next === "trade") setTradeSeen(true);
    setPanel(next);
  }
  const pillOwnsTabs = useBottomPillContext(
    loadState === "ready" && draft
      ? {
          id: "sim-draft",
          label: "Draft panels",
          tabs: [
            { key: "clock", ...clockTab },
            { key: "board", label: "Best", glyph: "players" },
            { key: "queue", label: queue.ids.length ? `Queue ${queue.ids.length}` : "Queue", glyph: "queue" },
            { key: "recap", label: "Recap", glyph: "recaps" },
            ...(tradeOpen ? [{ key: "trade", label: tradeOffers ? `Trade ${tradeOffers}` : DRAFT_TRADE_WORDS.title, glyph: "trades" as const }] : []),
          ],
          activeKey: panel,
          onSelect: (key) => openPanel(key as Panel),
          primary: draftChip ?? { key: "auto-pick", label: autoOn ? "Auto draft on" : "Auto draft", glyph: "recommended", disabled: draft.status === "complete" || busy === "pick", onPress: () => void saveAuto({ on: !autoOn, mode: autoMode }) },
        }
      : null,
  );

  if (loadState === "loading") {
    return (
      <div className="flex flex-col gap-3" aria-busy="true">
        <SkeletonCard lines={3} />
        <SkeletonCard lines={5} />
      </div>
    );
  }
  if (loadState === "error" || !draft) {
    return <EmptyState title={SIM_LOAD_ERROR.draft} subtitle="Check your connection and try again." actionLabel="Try again" onAction={() => { setLoadState("loading"); setAttempt((n) => n + 1); }} />;
  }

  const onClock = Boolean(draft.on_the_clock?.is_you) && draft.status === "in_progress";
  const queued = queue.ids.map((id) => players[id]).filter(Boolean);
  const picks = draft.picks ?? [];
  const recent = [...picks].reverse().slice(0, 40);
  const needs = simRosterNeeds(draft.your_roster, game.settings.slots);

  /** ONE trailing action: Draft while you are on the clock. The Queue toggle is a small chip at the end of the chips line. */
  const boardActions = (player: SimGamePlayer) =>
    onClock ? (
      <SimIconButton label={`Draft ${player.name}`} primary filled={queue.ids[0] === player.id} busy={busy === "pick"} onClick={() => pick(player)}>
        <SimDraftGlyph name="draft" />
      </SimIconButton>
    ) : null;
  const boardChipsExtra = (player: SimGamePlayer) => {
    const inQueue = queue.ids.includes(player.id);
    const full = !inQueue && queue.ids.length >= SIM_QUEUE_MAX;
    return (
      <button
        type="button"
        aria-pressed={inQueue}
        aria-label={`Queue ${player.name}`}
        className="relative inline-flex items-center gap-1 rounded-full px-2 text-caption font-bold after:absolute after:inset-x-0 after:-inset-y-[10px] after:content-['']"
        style={{ minHeight: 24, color: inQueue ? "var(--color-accent)" : "var(--color-text-secondary)", background: inQueue ? "var(--color-accent-soft)" : "var(--glass-input-bg)" }}
        onClick={() => {
          if (full) {
            ctx.notify(SIM_QUEUE_FULL_TEXT, "warning");
            return;
          }
          setPlayers((prev) => ({ ...prev, [player.id]: player }));
          dispatchQueue({ type: inQueue ? "remove" : "add", id: player.id });
        }}
      >
        <SimDraftGlyph name={inQueue ? "queued" : "queue"} />
        {inQueue ? "Queued" : full ? "Queue full" : "Queue"}
      </button>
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

  const side = (which: "queue" | "recap") => {
    if (which === "queue") {
      return (
        <section className="flex flex-col gap-2" aria-label="Your queue">
          <SectionHeading note={`Auto-pick drafts from the top of your queue first. ${queue.ids.length}/${SIM_QUEUE_MAX}`}>Queue</SectionHeading>
          {queued.length === 0 ? (
            <EmptyState title="Nothing queued" subtitle="Tap Queue on any player to line up your picks." />
          ) : (
            queued.map((player, index) => (
              <SimPlayerLine
                key={player.id}
                player={player}
                onOpen={ctx.openPlayer}
                trailing={
                  onClock ? (
                    <Button size="sm" variant={index === 0 ? "primary" : "secondary"} loading={busy === "pick"} onClick={() => pick(player)} aria-label={`Draft ${player.name}`}>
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
    }
    const rosterSection = (
      <section className="flex flex-col gap-2" aria-label="Your roster">
        <SectionHeading note={`Starters: ${game.settings.slots.join(", ")}.`}>Your roster</SectionHeading>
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
        {draft.your_roster.length === 0 ? (
          <EmptyState title="No picks yet" subtitle="Tap a player to draft them." />
        ) : (
          draft.your_roster.map((player) => {
            const justLanded = landed.ids.includes(player.id);
            return (
              <div key={player.id} className={justLanded ? "enter-pop" : undefined} data-landed={justLanded ? "true" : undefined}>
                <SimPlayerLine player={player} onOpen={ctx.openPlayer} trailing={justLanded && landed.auto ? <PulseChip label="Auto-picked" /> : undefined} />
              </div>
            );
          })
        )}
      </section>
    );
    return (
      <div className="flex flex-col gap-4" data-testid="draft-recap-panel">
      {rosterSection}
      <section className="flex flex-col gap-2" aria-label="Pick log">
        <SectionHeading note="Newest first. Steal and reach compare a pick to its ADP.">Pick log</SectionHeading>
        {recent.length === 0 ? (
          <EmptyState title="No picks yet" subtitle="Picks show up here as the draft moves." />
        ) : (
          recent.map((pk) => (
            <div key={pk.pick_no} className={freshPickNos.includes(pk.pick_no) ? "enter-rise" : undefined}>
              <SimPlayerLine
                player={pk.player}
                onOpen={ctx.openPlayer}
                extra={
                  <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>
                    #{pk.pick_no} · {teamNames[pk.team_id] ?? "Team"}
                  </span>
                }
                trailing={
                  pk.value_over_adp != null && simValueOverAdpLabel(pk.value_over_adp) ? (
                    <SimToneBadge label={simValueOverAdpLabel(pk.value_over_adp)} tone={simValueOverAdpTone(pk.value_over_adp)} />
                  ) : null
                }
              />
            </div>
          ))
        )}
      </section>
      </div>
    );
  };

  const need = simDraftNeedPills(draft.your_roster, game.settings.slots);
  const draftLast = hint ? playerSurname(hint.player.name) : "";
  // The pinned bar's second line: the server's pick for you, else the top ADP player still on the board.
  const barPlayer = hint?.player ?? topAvailable;
  const recentCards = simRecentPickCards(draft, 6);
  // Who survives to your pick: your queue first, then the best-ADP players the board has loaded that are still available (public ADP only).
  const takenIds = new Set(picks.map((pk) => pk.player.id));
  const survivalTargets = [...queued, ...Object.values(players).filter((pl) => pl.adp != null)].filter((pl) => !takenIds.has(pl.id) && !draft.your_roster.some((r) => r.id === pl.id));
  const survival = simDraftSurvival(draft, survivalTargets, need);
  const queueStrip =
    queueStatus === "failed" ? (
      <RefreshFailedStrip testId="queue-not-saved" text="Queue not saved. Auto-pick may use an older queue until it saves." onRetry={() => saver.current?.retry()} />
    ) : null;
  const header = (
    <CompactModule
      id="draft.clock"
      title={draft.status === "complete" ? "Draft" : game.daily ? "Draft day" : "Draft clock"}
      testId="draft-clock-module"
      tone="accent"
      glow={onClock}
      persist={false}
      parts={simDraftSummaryParts(draft, game.settings.teams, need, { picking: Boolean(optimistic) })}
      preview={
        (
          <div className="flex flex-col gap-2" data-testid="draft-pinned">
            {draft.status !== "complete" && barPlayer ? <SimDraftBar model={simDraftBarModel(barPlayer, need)} onOpen={() => ctx.openPlayer(barPlayer)} grade={simGradeOf(barPlayer)} action={onClock && hint ? <Button size="sm" loading={busy === "pick"} onClick={() => pick(hint.player)}>Draft {draftLast}</Button> : null} /> : null}
            {draft.status !== "complete" ? (
              <div className="flex items-center justify-between gap-2" data-testid="auto-draft-bar">
                {onClock ? (
                  <span className="text-sm font-bold" data-testid="pick-clock" style={{ color: !game.daily && secondsLeft <= 10 ? "var(--color-warning)" : "var(--color-accent)" }}>
                    {game.daily ? "Your pick" : `On the clock ${clockText(secondsLeft)}`}
                  </span>
                ) : (
                  <span className="text-sm font-bold">{AUTO_DRAFT_COPY.title}</span>
                )}
                <Toggle checked={autoOn} onChange={(on) => void saveAuto({ on, mode: autoMode })} label="Auto draft" stateLabel={onClock ? `${AUTO_DRAFT_COPY.title} ${autoOn ? "on" : "off"}` : autoOn ? "On" : "Off"} />
              </div>
            ) : null}
            <SimRecentStrip
              cards={recentCards}
              onOpenPlayer={(card) => { const found = players[card.player.id]; if (found) ctx.openPlayer(found); }}
              onFullBoard={() => setFullBoard(true)}
            />
            <SimSurvivalLine survival={survival} />
            <SimRosterStrip roster={draft.your_roster} slots={game.settings.slots} rosterLimit={game.settings.roster_limit} bench={game.settings.bench} onOpen={ctx.openPlayer} />
          </div>
        )
      }
    >
      {onClock && hint ? (
        <div className="flex flex-col gap-1 enter-rise" data-testid="draft-hint">
          <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>{hint.why}</p>
          <SimPlayerChip player={hint.player} extra={hint.player.grade ? <LetterGrade grade={simGradeOf(hint.player)} size="sm" /> : undefined} />
        </div>
      ) : null}
      <SimDraftHero gameId={gameId} draft={draft} teams={game.settings.teams} slots={game.settings.slots} positions={simPositionsFor(game.settings.slots)} tick={ctx.tick} onOpen={ctx.openPlayer} />
      <section className="flex flex-col gap-2" aria-label="Auto draft mode" data-testid="auto-draft">
        <PillRow ariaLabel="Auto draft mode" options={AUTO_DRAFT_MODES.map((m) => ({ label: m.label, value: m.value }))} active={autoMode} onSelect={(value) => void saveAuto({ on: autoOn, mode: value as AutoDraftMode })} />
        <p className="text-xs" style={{ color: "var(--color-text-muted)" }}>
          {autoOn ? AUTO_DRAFT_COPY.on : AUTO_DRAFT_COPY.off} {AUTO_DRAFT_COPY.order}
        </p>
      </section>
    </CompactModule>
  );

  const tabs = [
    { value: "clock", ...clockTab },
    { label: "Best", value: "board", glyph: "players" as const },
    { label: `Queue${queue.ids.length ? ` ${queue.ids.length}` : ""}`, value: "queue", glyph: "queue" as const },
    { label: "Recap", value: "recap", glyph: "recaps" as const },
    ...(tradeOpen ? [{ label: tradeOffers ? `Trade ${tradeOffers}` : DRAFT_TRADE_WORDS.title, value: "trade", glyph: "trades" as const }] : []),
  ];
  const tradeClock = game.daily ? "" : draft.on_the_clock?.is_you ? `You are on the clock ${clockText(secondsLeft)}` : `On the clock: ${draft.on_the_clock?.name ?? "a team"}. You pick in ${draft.picks_until_you} ${draft.picks_until_you === 1 ? "pick" : "picks"}.`;
  const tradePanel = tradeOpen && (tradeSeen || panel === "trade" || wide) ? (
    <div hidden={!wide && panel !== "trade"}>
      <SimDraftTrade ctx={ctx} onClock={Boolean(draft.on_the_clock?.is_you) && draft.status === "in_progress"} rules={draft.trade?.rules} clockLine={wide ? null : tradeClock} onGoToPick={() => setPanel("clock")} />
    </div>
  ) : null;

  // Desktop widths: one live board. The pick clock and AUTO DRAFT sit in the header module, the rounds-by-teams grid on the
  // left, best available, your queue and the latest picks on the right (the same Best and Queue logic as the phone tabs).
  if (wide) {
    return (
      <div className="flex flex-col gap-3" data-testid="draft-desktop-board">
        {queueStrip}
        {header}
        <SimFullBoardSheet open={fullBoard} onClose={() => setFullBoard(false)} draft={draft} teams={game.settings.teams} onOpen={ctx.openPlayer} />
        <div className="grid gap-4 items-start" style={{ gridTemplateColumns: "minmax(0, 3fr) minmax(0, 2fr)" }}>
          <section className="flex flex-col gap-2" aria-label="Draft board">
            <SectionHeading note="Rounds by team. Your column is outlined." action={tradeOffers ? <a href="#draft-trade" className="inline-flex min-h-[44px] items-center text-sm font-bold" style={{ color: "var(--color-accent)" }}>{tradeOffers === 1 ? "1 trade offer" : `${tradeOffers} trade offers`}</a> : undefined}>Draft board</SectionHeading>
            <SimDraftGrid draft={draft} teams={game.settings.teams} onOpen={ctx.openPlayer} />
            {/* Under the board, not under the long player list: an offer has to be reachable while the clock runs. */}
            {tradePanel ? <section id="draft-trade" className="flex scroll-mt-20 flex-col gap-2 pt-2" aria-label="Trade"><SectionHeading>Trade</SectionHeading>{tradePanel}</section> : null}
          </section>
          <div className="flex flex-col gap-4">
            <section className="flex flex-col gap-2" aria-label="Best available">
              <SectionHeading>Best available</SectionHeading>
              {board}
            </section>
            {side("queue")}
            <SimRecentStrip
              cards={recentCards}
              onOpenPlayer={(card) => { const found = players[card.player.id]; if (found) ctx.openPlayer(found); }}
            />
            {/* What the phone's Recap tab has: your roster, then the full pick log with steal / reach and the Auto-picked marker. */}
            {side("recap")}
          </div>
        </div>
        {banner.queue.length ? <SimPickBanner queue={banner.queue} board={banner.board} onQueue={(queue) => setBanner((b) => ({ ...b, queue }))} /> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {queueStrip}
      {panel === "clock" ? header : null}
      {panel === "clock" ? <SimDraftOverview draft={draft} teams={game.settings.teams} onFullBoard={() => setFullBoard(true)} /> : null}
      <SimFullBoardSheet open={fullBoard} onClose={() => setFullBoard(false)} draft={draft} teams={game.settings.teams} onOpen={ctx.openPlayer} />
      {pillOwnsTabs ? null : <PillRow ariaLabel="Draft panels" variant="fill" options={tabs} active={panel} onSelect={(value) => openPanel(value as Panel)} />}
      {tradePanel}
      {panel === "board" ? board : panel === "queue" || panel === "recap" ? side(panel) : null}
      {banner.queue.length ? <SimPickBanner queue={banner.queue} board={banner.board} onQueue={(queue) => setBanner((b) => ({ ...b, queue }))} /> : null}
    </div>
  );
}

/** The draft recap: team grades with your best/worst pick, then "Start the season". */
export function SimDraftRecapView({
  recap,
  ctx,
  onStart,
  youTeamId,
  startLabel = "Start the season",
  heading = "Your team is set for Week 1.",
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
  const teams = [...(recap?.teams ?? [])].sort((a, b) => b.starter_projection - a.starter_projection);
  const mine = recap?.your_team ?? teams.find((t) => t.is_you) ?? null;
  const nameOf = (pick: unknown) => (pick as { player?: SimGamePlayer } | null | undefined)?.player;
  return (
    <div className="flex flex-col gap-3 enter-rise" data-testid="draft-recap">
      <AccentCard accent="var(--color-success)" as="section">
        <p className="text-xs  font-extrabold" style={{ color: "var(--color-text-muted)", letterSpacing: "var(--letter-spacing-badge)" }}>Draft complete</p>
        <p className="text-lg font-extrabold">{heading}</p>
        {mine ? (
          <div className="flex items-center gap-3">
            <ToneBadge label={`Draft grade ${mine.grade}`} color="var(--color-success)" />
            <span className="text-sm">Starters project {simFmtPts(mine.starter_projection)} a week.</span>
          </div>
        ) : null}
        {nameOf(mine?.best_pick) ? (
          <div className="flex flex-col gap-1">
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>Best pick</span>
            <SimPlayerChip player={nameOf(mine?.best_pick)!} />
          </div>
        ) : null}
        {nameOf(mine?.worst_pick) ? (
          <div className="flex flex-col gap-1">
            <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>Biggest reach</span>
            <SimPlayerChip player={nameOf(mine?.worst_pick)!} />
          </div>
        ) : null}
        <Button onClick={onStart}>{startLabel}</Button>
      </AccentCard>
      {teams.length > 0 ? (
        <section className="flex flex-col gap-2" aria-label="Team draft grades">
          <SectionHeading note="Graded on how strong each team's starting lineup projects.">How every team drafted</SectionHeading>
          {teams.map((team, index) => (
            <AccentCard key={team.team_id} accent={team.is_you || team.team_id === youId ? "var(--color-accent)" : "var(--color-border-strong)"} compact as="div">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-bold break-words min-w-0">{index + 1}. {team.name}</span>
                <span className="flex items-center gap-2 shrink-0">
                  <span className="text-xs" style={{ color: "var(--color-text-muted)" }}>{simFmtPts(team.starter_projection)}</span>
                  <ToneBadge label={team.grade} color="var(--color-accent)" size="xs" />
                </span>
              </div>
            </AccentCard>
          ))}
        </section>
      ) : null}
    </div>
  );
}
