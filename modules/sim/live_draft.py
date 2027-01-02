"""The live draft room of a friend or real league: rules, the clock and every command (the views are in live_draft_view.py).

The room lives in the league's own event log (``draft_room.py`` folds it); nothing about it is stored anywhere else except each person's draft queue
(their membership row, as for the automatic draft) and a light "who is here" row that is not an event.

How it stays correct without any one process being in charge:

* Every write to the log is seq-gated (``GameConflict`` = somebody else wrote first: read again). A pick carries a stable ``command_id`` stored with the
  event, so a retry after a lost answer finds its own pick and answers ``duplicate`` instead of picking twice.
* The clock is judged by ``catch_up`` on EVERY read, EVERY command and by the league timer. It writes whatever was due, each event stamped with the
  moment it was due (never the moment it was written), so any of the three writes the same log, and a long gap is caught up in one go: the pick
  that ran out, the next one, and so on, each with its own due time.
* The league row stays ``open`` while the room is open. The timer keeps coming back every minute (``step``); when the last pick is in, the same write
  that holds it also holds week 1 (lineups, offers, ``draft_complete``), exactly as after the automatic draft, and ``finish_live`` starts the season.
"""

from __future__ import annotations

import hashlib
import logging
import threading
import time
from datetime import datetime, timedelta
from typing import Any, Callable, Mapping

from modules.sim import draft_config
from modules.sim import draft_room as room_rules
from modules.sim import friend_league as fl
from modules.sim import friend_rules
from modules.sim import game_draft as draft
from modules.sim import league_core as core
from modules.sim.game_engine import finish_draft
from modules.sim.game_setup import pick_round
from modules.sim.game_state import Emitter, GameState, fold
from modules.sim.game_store import GameConflict
from modules.sim.game_types import SINGLETON_POSITIONS, GameSnapshot
from modules.sim.league_store import DRAFT_PRESENCE, EPOCH, GONE, LeagueStore, iso, parse_time
from modules.sim.lobby import reply
from modules.sim.store import CONFLICT, SimStoreError

MAX_RETRIES = 6
QUEUE_MAX = 60
HERE_SECONDS = 45  # a person counts as here for this long after their last read
TOUCH_EVERY = 15  # and their "here" row is written at most this often per process
TIMER_SECONDS = 60
SCHEDULED_WAKE = 600
BIG = 10 ** 6
COMMAND_ID = core.COMMAND_ID

MESSAGES = {
    "league_not_found": "That league was not found.",
    "draft_not_available": "This league does not have a live draft.",
    "not_host": "Only the commissioner can do that.",
    "draft_not_open": "The draft room is opening. Try again in a minute.",
    "draft_not_live": "The draft has not started yet.",
    "draft_paused": "The draft is paused.",
    "draft_over": "The draft is over.",
    "not_your_turn": "It is not your turn to pick.",
    "time_ran_out": "Your time ran out, so a pick was made for you.",
    "player_taken": "That player was already drafted.",
    "unknown_player": "That player is not in this draft.",
    "already_started": "The draft already started.",
    "not_paused": "The draft is not paused.",
    "already_paused": "The draft is already paused.",
    "pause_for_time": "Pause the draft before changing the time per pick.",
    "pause_first": "Pause the draft before taking a pick back.",
    "nothing_to_undo": "There is no pick to take back.",
    "player_traded": "That player was traded after he was picked, so the pick cannot be taken back.",
    "time_already_added": "Time was already added to this pick.",
    "not_everyone_here": "Not everybody is in the room yet.",
    "rate_limited": "Too many tries. Wait a moment and try again.",
    **draft_config.MESSAGES,
}


def say(reason: str, **extra: Any) -> dict[str, Any]:
    return reply(reason, **({"message": MESSAGES[reason]} if reason in MESSAGES else {}), **extra)


# --------------------------------------------------------------------------- caches and limits

# league id -> a state that is never mutated (the log folded to some seq); only an accelerator, the log decides. As many as snapshots: a room that
# falls out is read from its first event again on every poll. About 25 KB each.
_ROOMS = core._Lru(core.LEAGUES_IN_MEMORY)
_SEEN: dict[tuple[str, str], int] = {}
_SEEN_LOCK = threading.Lock()


def clear() -> None:
    _ROOMS.clear()
    with _SEEN_LOCK:
        _SEEN.clear()


class Limiter:
    """Calls per person in a window (seconds). ``allow`` is False once the person is over it until the window moves on."""

    def __init__(self, limit: int, window: int, clock: Callable[[], float] = time.time) -> None:
        self.limit, self.window, self.clock = limit, window, clock
        self._hits: dict[str, list[float]] = {}
        self._lock = threading.Lock()

    def allow(self, key: str) -> bool:
        now = self.clock()
        with self._lock:
            live = [t for t in self._hits.get(key, []) if now - t < self.window]
            if len(live) >= self.limit:
                self._hits[key] = live
                return False
            live.append(now)
            self._hits[key] = live
            return True


READ_LIMIT = (120, 60)  # a room read or poll: 120 a minute per person (a poll every second or two is fine)
WRITE_LIMIT = (30, 10)  # a pick, queue change or toggle: 30 in 10 seconds


def epoch(now: datetime) -> int:
    return int(now.timestamp())


# --------------------------------------------------------------------------- reading the room


def load_room(store: LeagueStore, lid: str, snap: GameSnapshot) -> GameState:
    """The league's state, folded onward from the last one this process saw (one read of the log's tail) or from the log's start."""

    cached = _ROOMS.get(lid)
    state = None
    if cached is not None:
        events = store.load_events(lid, cached.seq)
        if not events or int(events[0]["seq"]) == cached.seq:
            state = cached.clone()
            fold(snap, events, state)
    if state is None:
        state = store.load_state(lid, snap)
    _ROOMS.put(lid, state.clone())
    return state


def _remember(lid: str, state: GameState) -> None:
    _ROOMS.put(lid, state.clone())


def league_of(store: LeagueStore, league_id: str) -> dict[str, Any] | None:
    row = store.get(league_id)
    if row is None or row.get("variant") != "private" or not draft_config.is_live(row):
        return None
    return row


def queues_of(store: LeagueStore, lid: str) -> Callable[[], dict[str, list[str]]]:
    memo: dict[str, list[str]] = {}

    def load() -> dict[str, list[str]]:
        if not memo:
            memo.update({str(m["tid"]): [str(p) for p in (m.get("draft_queue") or [])] for m in store.members([lid])[lid] if m.get("tid")})
            memo.setdefault("", [])
        return memo

    return load


# --------------------------------------------------------------------------- rules of a pick


def make_ctx(snap: GameSnapshot, state: GameState) -> draft.DraftContext:
    ctx = draft.DraftContext(snap, state)
    ctx.order = room_rules.snake(state.room["order"], int(snap.settings.rounds))
    if snap.settings.dtrade_v:
        from modules.sim import draft_slots

        ctx.order = draft_slots.effective_order(snap, state, ctx.order)
    return ctx


def why_not(ctx: draft.DraftContext, tid: str, n: int, pid: str) -> tuple[str, str] | None:
    """None when ``tid`` may take ``pid`` at pick ``n``, else (code, plain words). The rules are the draft's own (game_draft._candidates): a team can
    always still fill its starting lineup, and holds no more of a position than the cap."""

    snap, state = ctx.snap, ctx.state
    if pid not in snap.players:
        return "unknown_player", MESSAGES["unknown_player"]
    if pid in ctx.taken():
        return "player_taken", MESSAGES["player_taken"]
    legal = set(draft._candidates(ctx, tid, n, limit=BIG))
    if not legal or pid in legal:
        return None
    pos = snap.players[pid].pos
    s = snap.settings
    left = s.rounds - len(state.rosters[tid])
    if s.dtrade_v:
        from modules.sim import draft_slots

        left = len(draft_slots._picks_held(snap, state, tid))
    forced = draft._forced_positions(s.slots, ctx.counts(tid), left)
    if forced is not None and pos not in forced:
        return "lineup_needs", "Your team still needs " + " or ".join(sorted(forced)) + " to fill its starting lineup, so this pick has to be one."
    if pos in SINGLETON_POSITIONS:
        return "position_limit", "A kicker or a team defense can only be drafted in the last rounds, and a team keeps one."
    return "position_limit", f"Your team already has the most {pos}s it can hold."


def _pick_for(ctx: draft.DraftContext, tid: str, n: int, seed: int, room: Mapping[str, Any], queues: Callable[[], dict[str, list[str]]]) -> tuple[str, str]:
    state = ctx.state
    if tid not in state.seats:
        return draft.choose_pick(ctx, tid, n, seed), "ai"
    taken, legal = ctx.taken(), set(draft._candidates(ctx, tid, n, limit=BIG))
    pid = next((p for p in queues().get(tid, []) if p not in taken and (not legal or p in legal) and p in ctx.snap.players), None)
    if pid is None:
        pid = draft.choose_public(ctx, tid, n)
    return pid, ("auto" if tid in room["auto"] or state.seats[tid]["mode"] == "autopilot" else "clock")


def catch_up(em: Emitter, snap: GameSnapshot, league: Mapping[str, Any], now_s: float, queues: Callable[[], dict[str, list[str]]]) -> bool:
    """Write whatever the clock says is due by ``now_s`` onto ``em``: the start, a pause that ran out, every pick whose time ran out (each stamped
    with its own due time, so a long gap is caught up exactly as if somebody had been watching). Returns True when the draft finished."""

    state = em.state
    ctx = None
    seed = int(league["seed"])
    for _ in range(room_rules.total_picks(snap) + 20):
        room = state.room
        if room is None or state.status != "drafting":
            return False
        if room["state"] == "scheduled":
            if now_s < room["start_at"]:
                return False
            em.emit(0, "engine", "draft_go", at=int(room["start_at"]))
        elif room["state"] == "paused":
            ends = room_rules.pause_ends(room)
            if now_s < ends:
                return False
            em.emit(0, "engine", "draft_resume", at=ends)
        elif room["state"] == "live":
            due = room["due"]
            if due is None or now_s < due:
                return False
            ctx = ctx or make_ctx(snap, state)
            tid, n = room_rules.on_clock(state, snap), state.pick_index
            pid, via = _pick_for(ctx, tid, n, seed, room, queues)
            em.emit(0, tid, "draft_pick", n=n, round=pick_round(snap, n), team=tid, pid=pid, auto=True, at=int(due), via=via)
            if state.pick_index >= room_rules.total_picks(snap):
                finish_draft(em, snap, state, seed)
                return True
        else:
            return False
    return False


def _write(store: LeagueStore, lid: str, em: Emitter, *, command_id: str | None = None) -> bool:
    """Append what ``em`` holds. False when somebody else's write landed first (read again); the state is remembered only once it is in the log."""

    try:
        store.append_events(lid, em.events, command_id=command_id)
    except GameConflict:
        return False
    _remember(lid, em.state)
    return True


def evaluate(store: LeagueStore, league: Mapping[str, Any], snap: GameSnapshot, now: datetime) -> GameState:
    """The room's state as of ``now``, after writing everything the clock says was due. Safe from any process, at any time, any number of times."""

    lid = str(league["id"])
    now_s = now.timestamp()
    for _ in range(MAX_RETRIES):
        state = load_room(store, lid, snap)
        if state.room is None or state.status != "drafting":
            if state.status != "drafting" and league.get("status") == "open":
                finish_live(store, league, state, now)
            return state
        em = Emitter(state, snap)
        done = catch_up(em, snap, league, now_s, queues_of(store, lid))
        if not em.events:
            return state
        if not _write(store, lid, em):
            continue
        if done:
            finish_live(store, league, state, now)
        _alert_draft(store, league, snap, state, now)
        _draft_trades_tick(store, league, now)
        return state
    return load_room(store, lid, snap)


def _draft_trades_tick(store: LeagueStore, league: Mapping[str, Any], now: datetime) -> None:
    """After a pick: answer due offers to AI teams, end offers whose assets are gone, and let an AI team offer (friend_ai_trades.draft_tick). Never raises."""

    if not (league.get("settings") or {}).get("dtrade_v"):
        return
    try:
        from modules.sim import friend_ai_trades  # late: it reads friend_trades

        friend_ai_trades.draft_tick(store, league, now)
    except Exception:  # noqa: BLE001 - a pick is never held up by a trade
        logging.getLogger(__name__).exception("draft trades tick failed league=%s", league.get("id"))


def _alert_draft(store: LeagueStore, league: Mapping[str, Any], snap: GameSnapshot, state: GameState, now: datetime) -> None:
    """"Your draft is about to start" and "You are on the clock" (SIM_ALERTS_ENABLED; after the write, never raises)."""

    from modules.sim import league_alerts  # late: it reads this module

    league_alerts.on_draft_change(store, league, snap, state, now)


def finish_live(store: LeagueStore, league: Mapping[str, Any], state: GameState, now: datetime) -> None:
    """The last pick is in the log: start the season exactly as after the automatic draft. Conditional on the league still being open, so a
    late second caller can never reset a season that is already playing."""

    lid = str(league["id"])
    store.save_checkpoint(lid, state, state.week)
    if league.get("real_season") is not None:
        first_due = parse_time(league["starts_at"]) + timedelta(hours=int(league["cadence_hours"]))  # the real calendar decides when week 1 settles
    else:
        first_due = now + timedelta(hours=int(league["cadence_hours"]))  # a friend league plays its first week a week length after the draft
    from modules.sim import friend_clock  # late: it reads league_core

    if league.get("real_season") is None:
        first_due = friend_clock.snap_first_game(league, first_due)  # a game time picked in the lobby: the first game runs at it
    settings = None if league.get("real_season") is not None else friend_clock.with_first_game(league, first_due)  # the commissioner's zone keeps this time of day
    store.set_league(lid, {"status": "playing", "started_at": iso(now), "tick_no": 0, "current_week": state.week, "next_due_at": iso(first_due),
                           "locked_until": EPOCH, **({"settings": settings} if settings else {})}, where={"status": "open"})


# --------------------------------------------------------------------------- opening, and the timer


def _lot(seed: Any, tid: str) -> str:
    return hashlib.sha256(f"{seed}:draftorder:{tid}".encode()).hexdigest()


def initial_order(league: Mapping[str, Any], people: int, teams: int, seated: list[str] | None = None) -> list[str]:
    """Round one's order: drawn by lot over every team, or the people in the order the commissioner set (the seats were dealt in that order)
    followed by the AI GMs by lot. A fixed function of the league's seed, so a rerun after a crash draws the same order."""

    tids = [str(i + 1) for i in range(teams)]
    if friend_rules.stored(league)["draft_order"]["mode"] == "set":
        first = list(seated) if seated is not None else tids[:people]  # the people in the order the commissioner set (their team ids are their crest slots)
        return first + sorted((t for t in tids if t not in first), key=lambda t: _lot(league["seed"], t))
    return sorted(tids, key=lambda t: _lot(league["seed"], t))


def open_room(store: LeagueStore, league: Mapping[str, Any], now: datetime, pool_loader: core.PoolLoader,
              real_pool_loader: Callable[[int, Any], Any] | None = None) -> str:
    """Seat the people, freeze the players and write the room's first events (state ``scheduled``). Idempotent and crash safe."""

    lid = str(league["id"])
    if real_pool_loader is not None and league.get("real_season") is not None:
        season = int(league["real_season"])
        pool_loader = lambda settings: real_pool_loader(season, settings)  # noqa: E731
    members = core.seat_order(league, store.members([lid])[lid])
    if len(members) < core.MIN_START_HUMANS:
        store.set_league(lid, {"status": "cancelled", "next_due_at": None, "locked_until": EPOCH})
        return "cancelled"
    if store.load_events(lid, 0):
        return "open"
    if store.get_snapshot(lid) is None:
        store.put_snapshot(lid, core.league_snapshot(league, members, pool_loader))
    snap = core.get_snapshot(store, lid)
    cfg = draft_config.stored_of(league)
    state = GameState(snap)
    em = Emitter(state, snap)
    tids = core.member_tids(league, members)
    for tid in tids:
        em.emit(0, "engine", "seat_join", tid=tid)
    friend_rules.emit_switches(em, league)
    kickoff = first_kickoff(store, league)  # a real league: the draft is over when the season's first game starts, whatever was paused or added
    stop = {} if kickoff is None else {"finish_by": epoch(kickoff)}
    if cfg.get("manual"):  # the commissioner starts it; the league's start_at is only when it starts by itself
        stop["manual"] = True
    em.emit(0, "engine", "draft_open", **stop, seconds=cfg["seconds"], start_at=draft_config.epoch(cfg["start_at"]), ai_pause=room_rules.AI_PAUSE,
            order=initial_order(league, len(members), len(snap.tids), tids))
    for tid, m in zip(tids, members):
        store.set_member(lid, str(m["user_id"]), {"tid": tid})
    try:
        store.append_events(lid, em.events)
    except GameConflict:  # another runner wrote the same opening between our check and our write
        pass
    return "open"


def step(store: LeagueStore, league: Mapping[str, Any], now: datetime, pool_loader: core.PoolLoader,
         real_pool_loader: Callable[[int, Any], Any] | None = None) -> str:
    """One pass of the league timer for a league with a live draft that has not finished (the caller holds its lease): open the room when it is not
    open, do what the clock says is due, and come back in a minute. Returns ``cancelled``, ``drafting`` or ``started``."""

    lid = str(league["id"])
    if open_room(store, league, now, pool_loader, real_pool_loader) == "cancelled":
        return "cancelled"
    snap = core.get_snapshot(store, lid)
    state = evaluate(store, league, snap, now)
    if state.status != "drafting":
        finish_live(store, league, state, now)
        return "started"
    room = state.room
    if room["state"] == "scheduled":
        _alert_draft(store, league, snap, state, now)  # a minute after minute inside the last quarter hour: the claim makes it one message
    nxt = now + timedelta(seconds=TIMER_SECONDS)
    if room["state"] == "scheduled":
        nxt = min(datetime.fromtimestamp(room["start_at"], now.tzinfo), now + timedelta(seconds=SCHEDULED_WAKE))
    elif room["state"] == "live" and room["due"] is not None:
        nxt = min(datetime.fromtimestamp(room["due"], now.tzinfo), nxt)
    store.set_league(lid, {"next_due_at": iso(max(nxt, now + timedelta(seconds=1))), "locked_until": EPOCH})
    return "drafting"


# --------------------------------------------------------------------------- who is here (not an event)


def touch(store: LeagueStore, lid: str, user_id: str, now: datetime) -> None:
    """Note that this person is in the room. At most one write per person per ``TOUCH_EVERY`` seconds in this process; a missing table only hides it."""

    at = epoch(now)
    with _SEEN_LOCK:
        if at - _SEEN.get((lid, user_id), -10 ** 12) < TOUCH_EVERY:
            return
        _SEEN[(lid, user_id)] = at
    keys, seen = {"league_id": lid, "user_id": user_id}, {"seen_at": iso(now)}
    rows, err = store.b.update(DRAFT_PRESENCE, filters=keys, values=seen)  # the row is there on every visit but the first
    if not rows and not err:
        store.b.insert(DRAFT_PRESENCE, {**keys, **seen})  # a conflict means another process just wrote it: they are here either way


def here_now(store: LeagueStore, lid: str, now: datetime) -> set[str] | None:
    """The user ids seen in the last ``HERE_SECONDS`` seconds, or None when the table is not there."""

    try:
        rows = store._rows(DRAFT_PRESENCE, filters={"league_id": lid})
    except SimStoreError:
        return None
    return {str(r["user_id"]) for r in rows if (now - parse_time(r["seen_at"])).total_seconds() <= HERE_SECONDS}


# --------------------------------------------------------------------------- who may do what


def _member(store: LeagueStore, league: Mapping[str, Any], user_id: str) -> Mapping[str, Any] | None:
    m = store.member(str(league["id"]), user_id)
    return m if m is not None and m.get("status", "active") not in GONE else None


def gate(store: LeagueStore, league_id: str, user_id: str, *, host: bool = False):
    """(league, member, None) or (None, None, the reply). A stranger gets the one ``league_not_found`` a league that does not exist gets."""

    from modules.sim import real_week  # late: it builds on this package's league core

    row = store.get(league_id)
    if row is None or row.get("variant") != "private" or (row.get("real_season") is not None and not real_week.real_enabled()):
        return None, None, say("league_not_found")
    me = _member(store, row, user_id)
    if me is None:
        return None, None, say("league_not_found")
    if not draft_config.is_live(row):
        return None, None, say("draft_not_available")
    if host and str(row.get("host_user_id") or "") != user_id:
        return None, None, say("not_host")
    return row, me, None


def _not_open(store: LeagueStore, lid: str) -> bool:
    return not store.load_events(lid, 0)


# --------------------------------------------------------------------------- the pick


def pick(store: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """A person's pick. Only the seat on the clock, once: two at once, a pick that came after the clock ran out and a retry after a lost answer
    each end in exactly one pick. Raises ValueError for a malformed body."""

    command_id, pid = body.get("command_id"), body.get("pid")
    if not isinstance(command_id, str) or not COMMAND_ID.fullmatch(command_id):
        raise ValueError("command_id is required (8 to 64 letters, digits, - or _).")
    if not isinstance(pid, str) or not 0 < len(pid) <= 40:
        raise ValueError("pid is required.")
    league, me, miss = gate(store, league_id, user_id)
    if miss:
        return miss
    lid = str(league["id"])
    if not me.get("tid"):
        return say("draft_not_open")
    tid = str(me["tid"])
    stored_id = f"{tid}:{command_id}"
    for _ in range(MAX_RETRIES):
        found = store.find_command(lid, stored_id)
        if found is not None:
            return _duplicate(found)
        snap = core.get_snapshot(store, lid)
        state = evaluate(store, league, snap, now)
        room = state.room
        if room is None:
            return say("draft_not_open")
        if state.status != "drafting" or room["state"] == "complete":
            return say("draft_over")
        if room["state"] == "scheduled":
            return say("draft_not_live")
        if room["state"] == "paused":
            return say("draft_paused")
        if room_rules.on_clock(state, snap) != tid:
            if room["auto"].get(tid):  # they are here: autopick after missed picks ends (their own next action)
                _come_back(store, lid, snap, state, tid, now)
            mine = next((p for p in reversed(state.picks) if p["team"] == tid), None)
            late = mine is not None and mine["n"] == state.pick_index - 1 and room["meta"][-1]["via"] in ("clock", "auto")
            return say("time_ran_out" if late else "not_your_turn", on_the_clock=room_rules.on_clock(state, snap), seq=state.seq)
        n = state.pick_index
        ctx = make_ctx(snap, state)
        bad = why_not(ctx, tid, n, pid)
        if bad:
            return reply(bad[0], message=bad[1], seq=state.seq)
        em = Emitter(state, snap)
        at = max(epoch(now), int(room["from"] or 0))
        em.emit(0, tid, "draft_pick", n=n, round=pick_round(snap, n), team=tid, pid=pid, auto=False, at=at, via="user")
        if state.pick_index >= room_rules.total_picks(snap):
            finish_draft(em, snap, state, int(league["seed"]))
        try:
            store.append_events(lid, em.events, command_id=stored_id)
        except GameConflict:
            found = store.find_command(lid, stored_id)
            if found is not None:
                return _duplicate(found)
            continue  # another pick or the clock won the seq gate: judge again against the fresh log
        _remember(lid, state)
        if state.status != "drafting":
            finish_live(store, league, state, now)
        else:
            _alert_draft(store, league, snap, state, now)  # the next team is on the clock
            _draft_trades_tick(store, league, now)
        return reply(duplicate=False, n=n, pid=pid, seq=state.seq, done=state.status != "drafting")
    return say("busy")


def _duplicate(found: Mapping[str, Any]) -> dict[str, Any]:
    pay = found.get("payload") or {}
    return reply(duplicate=True, n=pay.get("n"), pid=pay.get("pid"))


def _come_back(store: LeagueStore, lid: str, snap: GameSnapshot, state: GameState, tid: str, now: datetime, why: str = "back") -> None:
    """A person the clock put on autopick did something: it ends. Autopick they turned on themselves stays (only the toggle ends it). Best effort,
    one try (the next action tries again)."""

    em = Emitter(state.clone(), snap)
    if em.state.room["auto"].get(tid) in (None, False, room_rules.KEPT):
        return
    em.emit(0, tid, "draft_auto", at=max(epoch(now), int(em.state.room["from"] or 0)), tid=tid, on=False, why=why)
    _write(store, lid, em)


# --------------------------------------------------------------------------- queue and autopick toggle


def queue(store: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Add, remove or reorder the caller's queue, before and during the draft. Send ``pids`` (the whole list, in order) or ``op``: ``add`` (pid, and
    optionally ``to``), ``remove`` (pid) or ``move`` (pid, ``to``). Players already taken drop out. Raises ValueError for a malformed body."""

    league, me, miss = gate(store, league_id, user_id)
    if miss:
        return miss
    lid = str(league["id"])
    current = [str(p) for p in (me.get("draft_queue") or [])]
    if "pids" in body:
        pids = body["pids"]
        if not isinstance(pids, list) or not all(isinstance(p, str) and 0 < len(p) <= 40 for p in pids):
            raise ValueError("pids must be a list of player ids.")
        new = list(dict.fromkeys(pids))
    else:
        op, pid = body.get("op"), body.get("pid")
        if op not in ("add", "remove", "move") or not isinstance(pid, str) or not 0 < len(pid) <= 40:
            raise ValueError("Send pids, or op (add, remove or move) with a pid.")
        to = body.get("to")
        if to is not None and (isinstance(to, bool) or not isinstance(to, int) or to < 0):
            raise ValueError("to must be a position, 0 or more.")
        new = [p for p in current if p != pid]
        if op == "add" or op == "move":
            if op == "move" and pid not in current:
                return reply("not_in_queue", message="That player is not in your queue.")
            new.insert(len(new) if to is None else min(to, len(new)), pid)
    if len(new) > QUEUE_MAX:
        raise ValueError(f"A queue holds up to {QUEUE_MAX} players.")
    snap = state = None
    if store.get_snapshot(lid) is not None and not _not_open(store, lid):
        snap = core.get_snapshot(store, lid)
        state = evaluate(store, league, snap, now)
        taken = {p["pid"] for p in state.picks}
        unknown = [p for p in new if p not in snap.players]
        if unknown and ("pids" not in body) and body.get("op") == "add":
            return say("unknown_player")
        new = [p for p in new if p in snap.players and p not in taken]
    store.set_member(lid, user_id, {"draft_queue": new})
    if state is not None and state.room is not None and state.room["auto"].get(str(me.get("tid") or "")):
        _come_back(store, lid, snap, state, str(me["tid"]), now)
    return reply(queued=len(new), pids=new)


def set_auto(store: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """The caller turns their own autopick on or off. Raises ValueError for a malformed body."""

    on = body.get("on")
    if not isinstance(on, bool):
        raise ValueError("on must be true or false.")
    league, me, miss = gate(store, league_id, user_id)
    if miss:
        return miss
    lid = str(league["id"])
    if not me.get("tid"):
        return say("draft_not_open")
    tid = str(me["tid"])
    for _ in range(MAX_RETRIES):
        snap = core.get_snapshot(store, lid)
        state = evaluate(store, league, snap, now)
        room = state.room
        if room is None:
            return say("draft_not_open")
        if state.status != "drafting":
            return say("draft_over")
        if bool(room["auto"].get(tid)) == on:
            return reply(auto=on, seq=state.seq)
        em = Emitter(state, snap)
        em.emit(0, tid, "draft_auto", at=max(epoch(now), int(room["from"] or room["start_at"])), tid=tid, on=on, why="toggle", **({"kept": True} if on else {}))
        if _write(store, lid, em):
            return reply(auto=on, seq=state.seq)
    return say("busy")


# --------------------------------------------------------------------------- the commissioner


def first_kickoff(store: LeagueStore, league: Mapping[str, Any]) -> datetime | None:
    if league.get("real_season") is None:
        return None
    from modules.sim import real_clock, real_data  # late: a friend league never needs them

    season = int(league["real_season"])
    cal = real_clock.week_calendar(real_data.TableSource(store.b).games(season), season, 1)
    return cal.first_kickoff if cal is not None else None


def _log(store: LeagueStore, lid: str, kind: str, user_id: str, summary: str, now: datetime, **payload: Any) -> None:
    try:
        fl.append_change(store, lid, kind, user_id, {"summary": summary, **payload}, now)
    except SimStoreError:
        pass  # the event stands; the log line is missing only when its table is


def _host_event(store: LeagueStore, league_id: str, user_id: str, now: datetime, build: Callable[[GameState, GameSnapshot, Emitter, int], dict[str, Any] | str]) -> dict[str, Any]:
    """The commissioner's one change to the room: judge it against the fresh log, write it, read again if somebody wrote first.
    ``build`` emits on the emitter and returns the answer (a reply dict) or a reason string to refuse with."""

    league, me, miss = gate(store, league_id, user_id, host=True)
    if miss:
        return miss
    lid = str(league["id"])
    if _not_open(store, lid):
        return say("draft_not_open")
    for _ in range(MAX_RETRIES):
        snap = core.get_snapshot(store, lid)
        state = evaluate(store, league, snap, now)
        if state.status != "drafting" or state.room is None:
            return say("draft_over")
        em = Emitter(state, snap)
        out = build(state, snap, em, epoch(now))
        if isinstance(out, str):
            return say(out, seq=state.seq)
        if _write(store, lid, em):
            return {**out, "seq": state.seq}
    return say("busy")


def pause(store: LeagueStore, league_id: str, user_id: str, now: datetime) -> dict[str, Any]:
    def build(state, snap, em, at):
        room = state.room
        if room["state"] == "paused":
            return "already_paused"
        if room["state"] != "live":
            return "draft_not_live"
        em.emit(0, "engine", "draft_pause", at=max(at, int(room["from"])))
        return reply(paused=True, remaining=state.room["left"])

    out = _host_event(store, league_id, user_id, now, build)
    if out.get("ok"):
        _log(store, league_id, "draft_paused", user_id, "The commissioner paused the draft.", now)
    return out


def resume(store: LeagueStore, league_id: str, user_id: str, now: datetime) -> dict[str, Any]:
    def build(state, snap, em, at):
        if state.room["state"] != "paused":
            return "not_paused"
        em.emit(0, "engine", "draft_resume", at=max(at, int(state.room["paused_at"])))
        return reply(paused=False)

    out = _host_event(store, league_id, user_id, now, build)
    if out.get("ok"):
        _log(store, league_id, "draft_resumed", user_id, "The commissioner resumed the draft.", now)
    return out


def undo(store: LeagueStore, league_id: str, user_id: str, now: datetime) -> dict[str, Any]:
    """Take back the last pick. Only while the draft is paused, so nobody is mid-pick when it happens."""

    taken: dict[str, Any] = {}

    def build(state, snap, em, at):
        room = state.room
        if room["state"] != "paused":
            return "pause_first"
        if not state.picks:
            return "nothing_to_undo"
        last = state.picks[-1]
        if snap.settings.dtrade_v and str(last["pid"]) not in state.rosters[str(last["team"])]:
            return "player_traded"  # he was traded after the pick: taking the pick back would leave the trade half undone
        taken.update(n=int(last["n"]), team=str(last["team"]), pid=str(last["pid"]), name=snap.players[last["pid"]].name)
        em.emit(0, "engine", "draft_undo", at=max(at, int(room["paused_at"])))
        return reply(undone=taken["n"] + 1)

    out = _host_event(store, league_id, user_id, now, build)
    if out.get("ok"):
        _log(store, league_id, "draft_undo", user_id, f"The commissioner took back pick {taken['n'] + 1}, {taken['name']}, from {{team}}.", now, tid=taken["team"])
    return out


def add_time(store: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Add 30 or 60 seconds to the pick on the clock. Once per pick. Raises ValueError for a bad amount."""

    seconds = body.get("seconds", room_rules.ADD_CHOICES[0])
    if isinstance(seconds, bool) or seconds not in room_rules.ADD_CHOICES:
        raise ValueError("seconds must be one of: " + ", ".join(str(s) for s in room_rules.ADD_CHOICES) + ".")
    who: dict[str, Any] = {}

    def build(state, snap, em, at):
        room = state.room
        if room["state"] not in ("live", "paused"):
            return "draft_not_live"
        if room["extra_n"] == state.pick_index:
            return "time_already_added"
        who["tid"] = room_rules.on_clock(state, snap)
        em.emit(0, "engine", "draft_extra", at=max(at, int(room["from"] or 0)), add=int(seconds))
        return reply(added=int(seconds))

    out = _host_event(store, league_id, user_id, now, build)
    if out.get("ok"):
        _log(store, league_id, "draft_time_added", user_id, f"The commissioner added {int(seconds)} seconds to the pick for {{team}}.", now, tid=who.get("tid"))
    return out


def _absent(store: LeagueStore, lid: str, user_id: str, now: datetime) -> list[Mapping[str, Any]]:
    """The people who are in the league but not in the room (seen in the last ``HERE_SECONDS`` seconds); the caller counts as there.
    Empty when presence cannot be read (the table is missing)."""

    members = [m for m in store.members([lid])[lid] if m.get("status", "active") not in GONE]
    seen = here_now(store, lid, now)
    if seen is None:
        return []
    seen = seen | {user_id}
    return [m for m in members if str(m["user_id"]) not in seen]


def _join_text(names: list[str]) -> str:
    return names[0] if len(names) == 1 else ", ".join(names[:-1]) + " and " + names[-1]


def start_now(store: LeagueStore, league_id: str, user_id: str, now: datetime, body: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """Start before the start time, when every person in the league is in the room (seen in the last ``HERE_SECONDS`` seconds). With
    ``anyway: true`` the commissioner starts without the people who are missing: their seats are on autopick (the existing miss rules) until
    they take part, and the answer says who. Without it a missing person still refuses with ``not_everyone_here``."""

    anyway = (body or {}).get("anyway", False)
    if not isinstance(anyway, bool):
        raise ValueError("anyway must be true or false.")
    league, me, miss = gate(store, league_id, user_id, host=True)
    if miss:
        return miss
    lid = str(league["id"])
    if _not_open(store, lid):
        return say("draft_not_open")
    away = _absent(store, lid, user_id, now)
    if away and not anyway:
        return say("not_everyone_here", waiting_for=[str(m["team_name"]) for m in away])
    gone = {str(m["tid"]) for m in away if m.get("tid")}
    names = [str(m["team_name"]) for m in away]

    def build(state, snap, em, at):
        if state.room["state"] != "scheduled":
            return "already_started"
        for tid in sorted(gone & set(state.seats)):  # the people who are not here: the computer picks for them until they take part
            em.emit(0, tid, "draft_auto", at=at, tid=tid, on=True, why="absent")
        em.emit(0, "engine", "draft_go", at=max(at, 0), early=True)
        return reply(started=True, without=names)

    out = _host_event(store, league_id, user_id, now, build)
    if out.get("ok"):
        _log(store, league_id, "draft_started", user_id, f"The commissioner started the draft early without {_join_text(names)}." if names else "The commissioner started the draft early.", now)
    return out


def auto_all(store: LeagueStore, league_id: str, user_id: str, now: datetime) -> dict[str, Any]:
    """Before the first pick the commissioner lets the computer draft for everyone: every seat goes on autopick (each person's saved queue first) and
    the draft starts now."""

    def build(state, snap, em, at):
        if state.room["state"] != "scheduled":
            return "already_started"
        for tid in sorted(state.seats):
            if not state.room["auto"].get(tid):
                em.emit(0, tid, "draft_auto", at=at, tid=tid, on=True, why="commissioner")
        em.emit(0, "engine", "draft_go", at=max(at, 0), early=True)
        return reply(started=True, auto_all=True)

    out = _host_event(store, league_id, user_id, now, build)
    if out.get("ok"):
        _log(store, league_id, "draft_auto_all", user_id, "The commissioner let the computer draft for everyone.", now)
    return out


def settings(store: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Until the draft starts the commissioner can still change the clock (``seconds``), the start time (``start_at`` or ``start_local``) and the
    order (``draft_order``, as in the lobby). While a live draft is paused they can change ``seconds`` only. Raises ValueError with a plain message for a bad choice."""

    league, me, miss = gate(store, league_id, user_id, host=True)
    if miss:
        return miss
    lid = str(league["id"])
    if _not_open(store, lid):
        return say("draft_not_open")
    for key in body:
        if key not in ("seconds", "when", "start_at", "start_local", "draft_order"):
            raise ValueError("You can change seconds, when, start_at, start_local and draft_order.")
    when = body.get("when")
    if when is not None and when not in draft_config.WHENS:
        raise ValueError("when must be manual or set.")
    snap = core.get_snapshot(store, lid)
    kickoff = first_kickoff(store, league)
    lines: list[str] = []
    change: dict[str, Any] = {}

    def build(state, snap, em, at):
        room = state.room
        seconds = body.get("seconds", room["seconds"])
        if isinstance(seconds, bool) or seconds not in draft_config.SECONDS_CHOICES:
            raise ValueError("seconds must be one of: " + ", ".join(str(s) for s in draft_config.SECONDS_CHOICES) + ".")
        if room["state"] != "scheduled":
            if set(body) != {"seconds"}:
                return "already_started"
            if room["state"] != "paused":
                return "pause_for_time"
            lines.clear()
            if int(seconds) != room["seconds"]:  # a real league's ``finish_by`` still ends the draft before kickoff, whatever the clock
                em.emit(0, "engine", "draft_config", seconds=int(seconds))
                lines.append(f"The commissioner changed the draft to {draft_config.pick_time(seconds)} a pick.")
            return reply(changed=list(lines))
        start = draft_config.parse_start(body)
        if when == "manual" and start is not None:
            raise ValueError("A draft you start yourself has no start time.")
        was_manual = bool(room.get("manual"))
        manual = when == "manual" or (when is None and start is None and was_manual)
        if when == "set" and start is None and was_manual:
            raise ValueError(draft_config.MESSAGES["draft_time_required"])
        if manual and not was_manual:  # the old set time must not start it: it gets a fresh day, like a league made with no time
            start_s = int(draft_config.concrete_start(now, teams=int(snap.settings.teams), rounds=int(snap.settings.rounds), seconds=int(seconds),
                                                      kickoff=kickoff).timestamp())
        else:
            start_s = int(start.timestamp()) if start is not None and not manual else int(room["start_at"])
        lines.clear()
        if int(seconds) != room["seconds"] or start_s != room["start_at"] or manual != was_manual:
            why = draft_config.check_start(datetime.fromtimestamp(start_s, now.tzinfo), now=now, teams=int(snap.settings.teams), rounds=int(snap.settings.rounds),
                                           seconds=int(seconds), kickoff=kickoff,
                                           lead=draft_config.MIN_LEAD_SECONDS if start is not None and not manual else 0)
            if why:
                raise ValueError(draft_config.MESSAGES[why])
            payload = {k: v for k, v in (("seconds", int(seconds)), ("start_at", start_s)) if v != room.get(k)}
            if manual != was_manual:
                payload["manual"] = manual
            em.emit(0, "engine", "draft_config", **payload)
            when_text = "to start when the commissioner starts it" if manual else f"to {draft_config.eastern_text(datetime.fromtimestamp(start_s, now.tzinfo))}"
            lines.append(f"The commissioner changed the draft {when_text}, {draft_config.pick_time(seconds)} a pick.")
        if "draft_order" in body:
            order = _order_from(store, lid, league, snap, body["draft_order"])
            if order != room["order"]:
                em.emit(0, "engine", "draft_order", order=order)
                lines.append("The commissioner set the draft order." if body["draft_order"].get("mode") == "set" else "The commissioner set the draft order to a random draw.")
        change["n"] = len(lines)
        return reply(changed=list(lines))

    out = _host_event(store, league_id, user_id, now, build)
    if out.get("ok"):
        for line in lines:
            _log(store, league_id, "draft_settings", user_id, line, now)
    return out


def _order_from(store: LeagueStore, lid: str, league: Mapping[str, Any], snap: GameSnapshot, raw: Any) -> list[str]:
    members = [m for m in store.members([lid])[lid] if m.get("status", "active") not in GONE and m.get("tid")]
    refs = [friend_rules.member_ref(lid, str(m["user_id"])) for m in members]
    parsed = friend_rules.parse_draft_order(raw, refs)
    teams = [str(i + 1) for i in range(len(snap.tids))]
    if parsed["mode"] == "lot":
        return sorted(teams, key=lambda t: _lot(league["seed"], t))
    by_ref = {r: str(m["tid"]) for r, m in zip(refs, members)}
    people = [by_ref[r] for r in parsed["order"]]
    return people + sorted([t for t in teams if t not in people], key=lambda t: _lot(league["seed"], t))


__all__ = ["pick", "queue", "set_auto", "pause", "resume", "undo", "add_time", "start_now", "auto_all", "settings", "step", "evaluate", "catch_up", "touch", "here_now",
           "Limiter", "READ_LIMIT", "WRITE_LIMIT", "clear", "say", "gate", "load_room", "finish_live", "open_room"]
