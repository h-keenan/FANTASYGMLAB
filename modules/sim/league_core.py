"""Shared Fantasy Sim leagues: sign-up, the draft, member commands and the nightly tick.

One league is one game log that several people play into (``GameState.seats`` says who owns which team; every other team is
an AI GM). Time moves only here: ``run_pass`` starts leagues whose sign-up closed and plays one sim week for each league that is due,
so a person who is away never blocks anybody (their lineup is set for them at lock-in, and after two missed weeks an AI GM
runs the seat until they come back). Everything is deterministic from the stored seed, the snapshot and the event log; the wall clock
only decides *whether* something runs, never what it does.

Product shape (decided): one sim week a day, one game time a night, 17 days (14 regular weeks and 3 playoff rounds); a new public
ranked league opens for sign-up every Monday; AI GMs hold the empty seats so it always starts.
"""

from __future__ import annotations

import logging
import dataclasses
import hashlib
import os
import re
import secrets
import threading
import time
import uuid
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from typing import Any, Callable, Mapping

from modules.sim import game_actions as act
from modules.sim import crest_slots, friend_rules
from modules.sim import game_draft as draft
from modules.sim import league_final
from modules.sim import league_twists as twists
from modules.sim.game_ai import TradeDesk
from modules.sim.game_engine import finish_draft, run_week
from modules.sim.game_eval import Evaluator
from modules.sim.game_scoring import default_model
from modules.sim.game_setup import build_snapshot, pick_round
from modules.sim import game_autosub
from modules.sim.game_state import SEAT_CHOICES, SEAT_CHOICE_LEAGUE_SWITCH, Emitter, GameState, marks_of, seat_pref, seat_settings, switch_on, untouchable
from modules.sim.game_store import GameConflict
from modules.sim.game_types import GameError, GameSettings, GameSnapshot, new_game_flags
from modules.sim.league_store import EPOCH, GONE, LeagueStore, iso, parse_time
from modules.sim.names import clean_name
from modules.sim.store import SimStoreError

ENV_FLAG = "SIM_LEAGUES_ENABLED"
SEASON_DAYS = 17  # 14 regular weeks plus 3 playoff rounds, one sim week a day
CADENCE_HOURS = 24
TEAMS = 12
GAME_HOUR_UTC = 1  # the nightly game time (01:00 UTC is evening in the Americas)
SIGNUP_DAYS = 6  # sign-up opens Monday 00:00 UTC; the league drafts and starts the next Sunday at the game hour
SIGNUP_CUTOFF_MINUTES = 1
CUTOFF_MINUTES = 5  # commands stop this long before the tick
LEASE_SECONDS = 120
CLAIM_BATCH = 10  # leagues leased at a time: a pass never holds leases on leagues it has not reached
PASS_BUDGET_SECONDS = 50  # no new batch starts after this: the next pass (a timer, every minute) takes what is still due, oldest first
PASS_WORKERS = 8  # leagues played side by side in one pass: playing a week is mostly waiting for the database, and every league is its own lease and log
# How late a week may be played and still count as on time. Changes are closed from CUTOFF_MINUTES before the game until it is played, so a week that waits
# a few minutes behind many others takes nothing from anybody. Later than this the clock was down, and the week is pushed back instead.
LATE_GRACE_SECONDS = 15 * 60
SHIFT_STEP_MINUTES = 15
MAX_RETRIES = 3
TEAM_NAME_MAX = 40
MIN_START_HUMANS = 1
REPORT_REASONS = ("offensive", "sexual", "hate", "harassment", "impersonation", "spam", "other")
REPORTS_TO_HIDE = 3  # this many different people hide a name for everyone until a founder looks at it (league_moderation)
DISABLED_COMMANDS = ("advance", "sim_to", "undo", "revert", "realism_upgrade")
COMMANDS = ("check_in", "lineup", "claim", "cancel_claim", "cut", "trade_offer", "draft_queue", "pickup", "block", "my_settings", "untouchable", "backup")
COMMAND_ID = re.compile(r"[A-Za-z0-9_-]{8,64}")  # it goes into a storage filter: nothing that could change the query

PoolLoader = Callable[[GameSettings], Any]
_POOL_READ = threading.Lock()


def leagues_enabled(environ: Mapping[str, str] | None = None) -> bool:
    value = (environ if environ is not None else os.environ).get(ENV_FLAG, "")
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def reply(reason: str = "", **extra: Any) -> dict[str, Any]:
    return {"ok": not reason, "reason": reason, **extra}


# ------------------------------------------------------------------ caches


class _Lru:
    def __init__(self, size: int) -> None:
        self.size = size
        self.items: OrderedDict[Any, Any] = OrderedDict()
        self.lock = threading.Lock()

    def get(self, key: Any) -> Any:
        with self.lock:
            if key in self.items:
                self.items.move_to_end(key)
                return self.items[key]
        return None

    def put(self, key: Any, value: Any) -> None:
        with self.lock:
            self.items[key] = value
            self.items.move_to_end(key)
            while len(self.items) > self.size:
                self.items.popitem(last=False)

    def clear(self) -> None:
        with self.lock:
            self.items.clear()


# How many leagues one process keeps ready. Requests reach the processes at random, so each of them serves every league that is busy right now, and
# a league that is not kept costs a read of about 120 KB and 25 ms of work each time. About half a MB each, so 100 MB when full.
LEAGUES_IN_MEMORY = 200
_SNAPSHOTS = _Lru(LEAGUES_IN_MEMORY)
# league id -> (log length, its last event, GameState.packed()): the last state this process read of a league (LeagueStore.load_state), under
# 100 KB each. Only an accelerator: the events written since are always read, so what somebody else just did is there.
_STATES = _Lru(LEAGUES_IN_MEMORY)
_VIEWERS = _Lru(48)


def clear_caches() -> None:
    _SNAPSHOTS.clear()
    _STATES.clear()
    _VIEWERS.clear()
    from modules.sim import live_draft  # late: it reads this module

    live_draft.clear()


def get_snapshot(store: LeagueStore, league_id: str) -> GameSnapshot:
    snap = _SNAPSHOTS.get(league_id)
    if snap is None:
        snap = store.get_snapshot(league_id)
        if snap is None:
            raise SimStoreError("league snapshot is missing")
        _SNAPSHOTS.put(league_id, snap)
    return snap


def viewer_snapshot(snap: GameSnapshot, league_id: str, tid: str, league: Mapping[str, Any] | None = None) -> GameSnapshot:
    """The league's snapshot as one member sees it: only their team is "yours". Every existing command (lineup, claim, trade)
    reads "the user" from the snapshot, so this is how a member's team id reaches them without changing single-player code.
    Given the league row, a private league's view also carries the commissioner's trade deadline (``with_trade_rule``)."""

    key = (league_id, tid)
    hit = _VIEWERS.get(key)
    if hit is None or len(hit.pids) != len(snap.pids):  # players who signed after the pool froze: the view is made again so it lists them
        hit = dataclasses.replace(snap, teams=tuple(dataclasses.replace(t, is_user=t.tid == tid) for t in snap.teams))
        _VIEWERS.put(key, hit)
    return with_trade_rule(hit, league)


def with_trade_rule(snap: GameSnapshot, league: Mapping[str, Any] | None) -> GameSnapshot:
    """The snapshot as a screen or a member command reads it: in a private league the trade deadline is the commissioner's rule, read from the
    league row every time, so a league already running (whose frozen snapshot holds the engine's default week) answers like a new one. Only
    reads go through this: the log is replayed from the stored snapshot, so what a replay produces never changes."""

    if league is None or league.get("variant") != "private":
        return snap
    week = friend_rules.trade_deadline_week(league, snap.settings.regular_weeks)
    if week == snap.settings.trade_deadline_week:
        return snap
    return dataclasses.replace(snap, settings=dataclasses.replace(snap.settings, trade_deadline_week=week))


# ------------------------------------------------------------- the calendar


def week_start(now: datetime) -> datetime:
    day = now.astimezone(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0)
    return day - timedelta(days=day.weekday())


def slot_key_for(opens_at: datetime) -> str:
    return "public-ranked-" + opens_at.strftime("%Y-%m-%d")


def ensure_weekly_league(store: LeagueStore, now: datetime) -> dict[str, Any] | None:
    """Open this week's public ranked league (Monday 00:00 UTC) when it does not exist yet. Idempotent: the slot key is unique,
    so two runners (or a rerun) never make two. Returns the row when this call made it."""

    opens = week_start(now)
    starts = opens + timedelta(days=SIGNUP_DAYS, hours=GAME_HOUR_UTC)
    if now >= starts:
        return None
    key = slot_key_for(opens)
    if store.with_slot(key) is not None:
        return None
    row = {
        "id": str(uuid.uuid4()), "slot_key": key, "name": "Ranked " + opens.strftime("%b %d").replace(" 0", " "), "variant": "public",
        "ranked": True, "status": "open", "cadence_hours": CADENCE_HOURS, "teams": TEAMS, "season_days": SEASON_DAYS,
        "opens_at": iso(opens), "starts_at": iso(starts), "next_due_at": iso(starts), "locked_until": EPOCH,
        "tick_no": 0, "current_week": 0, "seed": secrets.randbits(62), "created_at": iso(now),
        "settings": new_game_flags(shared=True),  # a NEW ranked league's AI drafts ignore age; rows made before replay as they did
    }
    rules = twists.row_rules(opens)  # None with SIM_TWISTS_ENABLED off and in a Classic season: the row is then exactly what it always was
    if rules is not None and store.has_rules_column():  # a failed write below raises and the next pass tries again: never a league without the twist the others got
        row["rules"] = rules
    return row if store.create_league(row) else None


# --------------------------------------------------------------- membership


def signup_order(members: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return sorted(members, key=lambda m: (str(m["joined_at"]), str(m["user_id"])))


def signup_closed(row: Mapping[str, Any], now: datetime) -> bool:
    """Sign-up and draft queues stop a little before the start, so nobody is still joining while the seats are dealt."""

    return row["status"] != "open" or now >= parse_time(row["starts_at"]) - timedelta(minutes=SIGNUP_CUTOFF_MINUTES)


def join_league(store: LeagueStore, league_id: str, user_id: str, team_name: str, now: datetime) -> dict[str, Any]:
    row = store.get(league_id)
    if row is None or row.get("variant") != "public":
        return reply("league_not_found")
    existing = store.members([league_id])[league_id]
    if any(str(m["user_id"]) == user_id for m in existing):
        return reply("already_joined", league=row)
    if signup_closed(row, now):
        return reply("league_started", league=row)
    if len(existing) >= int(row["teams"]):
        return reply("league_full", league=row)
    name = clean_name(team_name, TEAM_NAME_MAX, default="Your Team", field="team_name")
    added = store.add_member({"league_id": league_id, "user_id": user_id, "team_name": name, "tid": None, "status": "active",
                              "draft_queue": [], "name_review": "none", "joined_at": iso(now)})
    if not added:
        return reply("already_joined", league=row)
    seated = signup_order(store.members([league_id])[league_id])[:int(row["teams"])]
    if all(str(m["user_id"]) != user_id for m in seated):  # lost a race for the last seat: give it back
        store.remove_member(league_id, user_id)
        return reply("league_full", league=row)
    return reply(league=row)


def leave_league(store: LeagueStore, league_id: str, user_id: str, now: datetime) -> dict[str, Any]:
    row = store.get(league_id)
    if row is None:
        return reply("league_not_found")
    if row.get("variant") == "private":  # a friend league is left from its lobby (friend_league.leave_started)
        return reply("league_not_found") if store.member(league_id, user_id) is None else reply("leave_from_lobby")
    if row.get("variant") == "gauntlet":  # a Gauntlet pool is left from The Gauntlet (gauntlet_views.leave)
        return reply("league_not_found") if store.member(league_id, user_id) is None else reply("leave_from_gauntlet", message="Leave from The Gauntlet page.")
    if store.member(league_id, user_id) is None:
        return reply("not_member")
    if signup_closed(row, now):
        return reply("league_started")
    store.remove_member(league_id, user_id)
    return reply()


def report_name(store: LeagueStore, league_id: str, user_id: str, tid: str, reason: str, now: datetime, *, members_only: bool = True) -> dict[str, Any]:
    """Report another person's team name. The reporter stops seeing it at once; ``REPORTS_TO_HIDE`` different people hide it for everyone.
    ``members_only`` is off only for names shown publicly (leaderboard and profile), which anybody signed in can see."""

    if reason not in REPORT_REASONS:
        raise ValueError("Pick a reason.")
    found = store.get(league_id)
    if found is None:
        return reply("league_not_found")
    members = store.members([league_id])[league_id]
    if members_only and not any(str(m["user_id"]) == user_id and m.get("status") not in GONE for m in members):
        return reply("league_not_found" if found.get("variant") == "private" else "not_member")
    target = next((m for m in members if m.get("tid") and str(m["tid"]) == tid), None)
    if target is None or str(target["user_id"]) == user_id:
        return reply("not_reportable")  # an AI GM's name comes from us, and your own is yours
    store.add_report({"league_id": league_id, "reporter_id": user_id, "tid": tid, "reason": reason, "team_name": target["team_name"],
                      "created_at": iso(now)})
    if target.get("name_review") == "none" and len(store.reports(league_id, tid=tid)) >= REPORTS_TO_HIDE:
        store.set_member(league_id, str(target["user_id"]), {"name_review": "hidden"})
    return reply()


# ------------------------------------------------------------ start + draft


def seat_order(league: Mapping[str, Any], members: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Who sits where. A ranked league deals the seats in sign-up order. A friend league draws them by lot (a fixed function of its
    seed and the account, so a rerun after a crash deals the same seats), because there the host would otherwise always pick first."""

    seated = signup_order([m for m in members if m.get("status", "active") not in GONE])[:int(league["teams"])]
    if league.get("variant") != "private":
        return seated
    lot = lambda m: hashlib.sha256(f"{league['seed']}:{m['user_id']}".encode()).hexdigest()  # noqa: E731
    order = friend_rules.stored(league)["draft_order"]
    if order["mode"] != "set":
        return sorted(seated, key=lot)
    # The commissioner set the order before the start: the people listed go first in that order (first pick first); anybody the list
    # does not know, who joined after it was set, is placed by lot behind them. Still a fixed function of the row, so a rerun deals the same seats.
    place = {ref: i for i, ref in enumerate(order["order"])}
    return sorted(seated, key=lambda m: (place.get(friend_rules.member_ref(str(league["id"]), str(m["user_id"])), len(place)), lot(m)))


def member_tids(league: Mapping[str, Any], members: list[dict[str, Any]]) -> list[str]:
    """The team id of each seated person, in the order ``seat_order`` gave. A friends league that was born with crest slots (modules/sim/crest_slots.py)
    numbers a person's team by their slot, so the colour they had in the lobby is the one they keep; every other league deals team ids in order,
    as it always did (a league already running has its ids in the log and never asks)."""

    slots = crest_slots.league_slots(league, members) if league.get("variant") == "private" else None
    if slots is None:
        return [str(i + 1) for i in range(len(members))]
    return [str(slots[str(m["user_id"])]) for m in members]


def seat_teams(snap: GameSnapshot, members: list[dict[str, Any]], tids: list[str]) -> GameSnapshot:
    """Put each person's name on their team and deal the draft slots: the people take the first slots in seat order (the lot), the AI teams the rest."""

    by_tid = {t.tid: t for t in snap.teams}
    teams = dict(by_tid)
    for m, tid in zip(members, tids):
        teams[tid] = dataclasses.replace(teams[tid], name=str(m["team_name"])[:TEAM_NAME_MAX], owner="Manager")
    slot = {tid: i + 1 for i, tid in enumerate(tids)}
    rest = sorted((t for t in by_tid if t not in slot), key=int)
    slot.update({tid: len(tids) + 1 + i for i, tid in enumerate(rest)})
    return dataclasses.replace(snap, teams=tuple(dataclasses.replace(teams[t.tid], draft_slot=slot[t.tid]) for t in snap.teams))


def league_snapshot(league: Mapping[str, Any], members: list[dict[str, Any]], pool_loader: PoolLoader) -> GameSnapshot:
    """The frozen players, schedule and teams: the people in sign-up order, then the AI GMs."""

    if league.get("real_season") is not None:  # a real NFL league: real players and byes, no simulated models (real_week.py)
        from modules.sim import real_week

        return real_week.real_league_snapshot(league, members, pool_loader)
    # A friend league carries its host's choices on the row; a ranked league has none and plays the defaults, as it always did.
    # A ranked league also carries the season twist frozen into its row when it was created (league_twists), whatever the list says today.
    settings = GameSettings.parse({**(league.get("settings") or {}), **twists.settings_of(league), "teams": int(league["teams"]), "user_slot": int(member_tids(league, members)[0]),
                                   "auto_lineup": False})
    if league.get("variant") == "private" and (league.get("rules") or {}).get("playoff_teams"):  # the commissioner's playoff field, fixed before the draft
        settings = dataclasses.replace(settings, playoff_teams=friend_rules.stored(league)["playoff_teams"])
    waiver = friend_rules.waiver_of(league) if league.get("variant") == "private" else {"mode": "worst", "budget": None}
    if waiver["mode"] != "worst":  # the commissioner's waiver rule, frozen with the snapshot like the playoff field
        settings = dataclasses.replace(settings, waiver_mode=waiver["mode"], waiver_budget=int(waiver["budget"] or 0))
    pool = pool_loader(settings)
    snap = build_snapshot(pool.rows, pool.bye_weeks, settings, int(league["seed"]), user_team_name=str(members[0]["team_name"]),
                          scoring_model=default_model().model_id, notes=pool.notes)
    return seat_teams(snap, members, member_tids(league, members))


def open_season(snap: GameSnapshot, members: list[dict[str, Any]], seed: int, league: Mapping[str, Any] | None = None):
    """The opening state and its events: the seats, then the whole draft (each person's saved queue, the best public pick when it is
    empty or gone, AI GMs on their own taste), then week-1 lineups. Same inputs, same game, every time."""

    state = GameState(snap)
    em = Emitter(state, snap)
    queues: dict[str, list[str]] = {}
    for tid, m in zip(member_tids(league or {}, members), members):
        em.emit(0, "engine", "seat_join", tid=tid)
        queues[tid] = [str(p) for p in (m.get("draft_queue") or [])]
    friend_rules.emit_switches(em, league)  # the commissioner's switches that are off (none for a league that kept the defaults)
    ctx = draft.DraftContext(snap, state)
    while state.pick_index < ctx.total:
        n = state.pick_index
        tid = ctx.order[n]
        auto = False
        if tid in state.seats:
            taken, legal = ctx.taken(), set(draft._candidates(ctx, tid, n))
            pid = next((p for p in queues[tid] if p not in taken and p in legal), None)
            if pid is None:
                pid, auto = draft.choose_public(ctx, tid, n), True
        else:
            pid = draft.choose_pick(ctx, tid, n, seed)
        em.emit(0, tid, "draft_pick", n=n, round=pick_round(snap, n), team=tid, pid=pid, auto=auto)
    finish_draft(em, snap, state, seed)
    return state, em.events


def _finish_start(store: LeagueStore, league: Mapping[str, Any], state: GameState, now: datetime) -> None:
    store.save_checkpoint(league["id"], state, state.week)
    first_due = parse_time(league["starts_at"]) + timedelta(hours=int(league["cadence_hours"]))
    from modules.sim import friend_clock  # late: it reads this module

    first_due = friend_clock.snap_first_game(league, first_due)  # a game time picked in the lobby: the first game runs at it
    settings = friend_clock.with_first_game(league, first_due)  # a friends league with the commissioner's zone keeps this time of day from here on
    store.set_league(league["id"], {"status": "playing", "started_at": iso(now), "tick_no": 0, "current_week": state.week,
                                    "next_due_at": iso(first_due), "locked_until": EPOCH, **({"settings": settings} if settings else {})})


def start_league(store: LeagueStore, league: Mapping[str, Any], now: datetime, pool_loader: PoolLoader, real_pool_loader: Callable[[int, GameSettings], Any] | None = None) -> str:
    """Sign-up closed: seat the people, draft, open week 1. Idempotent and crash safe (a rerun finds the log it already wrote).
    A real league takes its players from ``real_pool_loader(season, settings)`` (nflverse only, real_pool.py) when one is given."""

    lid = str(league["id"])
    if league.get("variant") == "private" and (league.get("rules") or {}).get("draft"):  # a live draft room: opened here, played in modules/sim/live_draft.py
        from modules.sim import draft_config, live_draft  # late: they read this module

        if draft_config.is_live(league):
            return live_draft.step(store, league, now, pool_loader, real_pool_loader)
    if real_pool_loader is not None and league.get("real_season") is not None:
        season = int(league["real_season"])
        pool_loader = lambda settings: real_pool_loader(season, settings)  # noqa: E731
    members = seat_order(league, store.members([lid])[lid])
    if len(members) < MIN_START_HUMANS:
        store.set_league(lid, {"status": "cancelled", "next_due_at": None, "locked_until": EPOCH})
        return "cancelled"
    if store.load_events(lid, 0):
        snap = get_snapshot(store, lid)
        state = store.load_state(lid, snap)
        _finish_start(store, league, state, now)
        return "started"
    if store.get_snapshot(lid) is None:
        store.put_snapshot(lid, league_snapshot(league, members, pool_loader))
    snap = get_snapshot(store, lid)  # the stored one, always: a rerun after a crash must draft from the players it froze, not today's
    _, events = open_season(snap, members, int(league["seed"]), league)
    for tid, m in zip(member_tids(league, members), members):
        store.set_member(lid, str(m["user_id"]), {"tid": tid})
    try:
        store.append_events(lid, events)
    except GameConflict:  # another runner wrote the same opening between our check and our write
        pass
    _finish_start(store, league, store.load_state(lid, snap), now)
    return "started"


# --------------------------------------------------------------- the tick


def lock_in(em: Emitter, state: GameState) -> None:
    """Settle who is away for the week about to be played: a person who did anything this week (any command) is here, and a second
    week in a row with nothing hands the seat to an AI GM. ``run_week`` then sets the lineups, after waivers have settled."""

    people = [tid for tid, seat in sorted(state.seats.items()) if seat["mode"] == "human"]
    kept = [tid for tid in people if state.seats[tid]["active_week"] == state.week]
    em.emit(state.week, "engine", "lock_in", week=state.week, kept=kept, missed=[tid for tid in people if tid not in kept])


def _bookkeep(store: LeagueStore, league: Mapping[str, Any], state: GameState, scheduled: datetime, now: datetime, tick_no: int,
              events_from: int, late_minutes: int) -> None:
    lid = str(league["id"])
    store.save_checkpoint(lid, state, state.week)
    store.add_tick({"league_id": lid, "tick_no": tick_no, "scheduled_for": iso(scheduled), "ran_at": iso(now), "week": tick_no,
                    "digest": state.digest(), "events_from": events_from, "events_to": state.seq, "late_minutes": late_minutes})
    if league.get("variant") == "gauntlet":  # a Gauntlet pool writes its night's rows BEFORE its league row moves on (gauntlet.after_tick)
        from modules.sim import gauntlet

        gauntlet.after_tick(store, league, get_snapshot(store, lid), state, tick_no)
    done = state.status == "complete"
    values = {"tick_no": tick_no, "current_week": state.week, "status": "complete" if done else "playing", "locked_until": EPOCH}
    if done:
        values.update(league_final.completion_values(league, get_snapshot(store, lid), state))  # how it ended, in the same write that ends it
    if league.get("variant") == "private" and not done:
        from modules.sim import friend_clock  # late: it reads this module

        friend_clock.after_tick(store, league, values, scheduled, now)  # the commissioner may have changed the clock while this tick ran
        return
    store.set_league(lid, {**values, "next_due_at": None if done else iso(scheduled + timedelta(hours=int(league["cadence_hours"])))})


def _ai_trade_step(name: str, store: LeagueStore, league: Mapping[str, Any], now: datetime) -> None:
    """One step of AI trading (modules/sim/friend_ai_trades.py) around a week. It can never stop or repeat the week: whatever goes wrong here is
    left for the next timer pass (every step is idempotent), and a league without the trades table does nothing."""

    try:
        from modules.sim import friend_ai_trades  # late: it reads this module

        getattr(friend_ai_trades, name)(store, league, now)
    except Exception:  # noqa: BLE001 - the week matters more than an offer
        logging.getLogger(__name__).exception("AI trade step %s failed league=%s", name, league.get("id"))


def run_tick(store: LeagueStore, league: Mapping[str, Any], now: datetime) -> str:
    """Play one sim week for a league that is due (the caller holds its lease). At most one week per call. Returns what happened:
    ``ran``, ``shifted`` (the runner was late: the week is extended instead of played), ``reconciled`` (a crashed tick had already
    written its log: only the bookkeeping is finished) or ``complete``."""

    lid = str(league["id"])
    snap = get_snapshot(store, lid)
    scheduled = parse_time(league["next_due_at"])
    late = now - scheduled
    if league.get("variant") == "private":
        _ai_trade_step("answer_before_week", store, league, now)  # every offer to an AI team is answered before the week it was made in is played
    for _ in range(MAX_RETRIES):
        state = store.load_state(lid, snap)
        played = state.week - 1  # weeks in the log
        tick_no = int(league["tick_no"])
        if state.status == "complete" and played <= tick_no:
            store.set_league(lid, {"status": "complete", "next_due_at": None, "locked_until": EPOCH, **league_final.completion_values(league, snap, state)})
            return "complete"
        if played > tick_no:  # the log has ticks the league row never heard about (a runner died between the two writes)
            _bookkeep(store, league, state, scheduled, now, played, state.seq, 0)
            if league.get("variant") == "private":
                _ai_trade_step("offers_after_week", store, league, now)
            return "reconciled"
        if late > timedelta(seconds=LATE_GRACE_SECONDS):
            minutes = -(-int(late.total_seconds()) // 60)
            shift = -(-minutes // SHIFT_STEP_MINUTES) * SHIFT_STEP_MINUTES
            em = Emitter(state, snap)
            em.emit(state.week, "engine", "clock_shift", minutes=shift, reason="platform")
            try:
                store.append_events(lid, em.events)
            except GameConflict:
                continue
            where = {"host_rev": str(int(league.get("host_rev") or 0))} if league.get("variant") == "private" else {}  # a commissioner change owns the clock
            if not store.set_league(lid, {"next_due_at": iso(scheduled + timedelta(minutes=shift)), "locked_until": EPOCH}, where=where):
                return "busy"
            return "shifted"
        em = Emitter(state, snap)
        start_seq = state.seq
        trades: list[dict[str, Any]] = []
        healed: list[str] = []
        if league.get("variant") == "private":
            from modules.sim import friend_clock, friend_trades  # late: they read this module

            healed = friend_clock.heal_seats(store, lid, em, state)  # a seat nobody holds any more plays on autopilot before this week
            trades = friend_trades.before_week(store, league, em, state, now)  # trades waiting for the commissioner go through in this week's own write
        elif league.get("variant") == "gauntlet":
            from modules.sim import friend_clock

            friend_clock.heal_seats(store, lid, em, state)  # somebody who left The Gauntlet (or deleted their account): an AI GM plays the seat from this night
        lock_in(em, state)
        run_week(em, snap, state, int(league["seed"]))
        try:
            store.append_events(lid, em.events)
        except GameConflict:  # a member's command landed first: replay the tick from the fresh log
            continue
        if healed:
            friend_clock.open_untouched(store, lid, state, healed)  # "AI GM takes over" is off: those teams are open for a new manager
        if trades:
            friend_trades.after_week(store, league, trades, state, now)
        _bookkeep(store, league, state, scheduled, now, tick_no + 1, start_seq, 0)
        if league.get("variant") == "private":
            _ai_trade_step("offers_after_week", store, league, now)  # AI teams send their offers for the week that just opened
        return "ran"
    return "busy"


def _leased_in_batches(store: LeagueStore, now: datetime, moment: Callable[[], datetime], batch: int, budget: float, handled: set[str], out: dict[str, Any]):
    """Yield due leagues a small batch at a time, each with a lease taken just before it is played (and renewed if its turn comes late), so a slow
    pass cannot let a lease lapse on a league it has not reached and two overlapping passes never both play one. A league moves at most one
    step per pass. When the pass has used its budget it stops claiming: what is still due waits, unleased, for the next pass."""

    while True:
        if (moment() - now).total_seconds() >= budget:
            out["deferred"] = True
            return
        rows = store.claim_due(now, LEASE_SECONDS, limit=batch, lease_at=moment(), skip=handled)
        if not rows:
            return
        for league in rows:
            lid = str(league["id"])
            handled.add(lid)
            held = league.get("locked_until")
            if held and parse_time(held) - moment() < timedelta(seconds=LEASE_SECONDS / 2):  # its turn came late in the batch: keep the lease
                until = moment() + timedelta(seconds=LEASE_SECONDS)
                if not store.renew_lease(lid, str(held), until):
                    continue  # another runner holds it now: it is theirs
                league = {**league, "locked_until": iso(until)}
            yield league


def _one_at_a_time(loader: PoolLoader) -> PoolLoader:
    """Leagues that start side by side share one read of the player pool instead of each making their own."""

    def load(settings: GameSettings) -> Any:
        with _POOL_READ:
            return loader(settings)

    return load


def _side_by_side(play: Callable[[Mapping[str, Any]], Any], leagues: Any, workers: int) -> list[Any]:
    """``play`` for every league, at most ``workers`` at a time, answers in the order the leagues came. The next league is only taken (its lease checked,
    the budget looked at) when somebody is free to play it, so no lease runs down in a queue."""

    if workers <= 1:
        return [play(league) for league in leagues]
    free = threading.Semaphore(workers)

    def one(league: Mapping[str, Any]) -> Any:
        try:
            return play(league)
        finally:
            free.release()

    jobs = []
    with ThreadPoolExecutor(max_workers=workers, thread_name_prefix="league") as pool:
        free.acquire()
        for league in leagues:
            jobs.append(pool.submit(one, league))
            free.acquire()
    return [job.result() for job in jobs]


def _play_due(store: LeagueStore, league: Mapping[str, Any], now: datetime, pool_loader: PoolLoader, *, gauntlet_on: bool, real_on: bool,
              real_source: Any, real_pool_loader: Callable[[int, GameSettings], Any] | None) -> tuple[str, dict[str, Any]]:
    """Move one leased league one step. Never raises: ``("started" | "ticked" | "errors", what to report)``."""

    lid = str(league["id"])
    try:
        if league.get("real_season") is not None:  # a real NFL league: held while REAL_LEAGUES_ENABLED is off, otherwise on the NFL's calendar
            if not (real_on and real_source is not None):
                return "ticked", {"league": lid, "result": "held"}
            if league["status"] == "open":
                return "started", {"league": lid, "result": start_league(store, league, now, pool_loader, real_pool_loader)}
            from modules.sim import real_week  # late: it reads this module

            return "ticked", {"league": lid, **real_week.run_real_tick(store, league, now, real_source)}
        if league.get("variant") == "gauntlet":  # a Gauntlet pool: held while the feature is off, and held between nights until the cut it needs
            held = _gauntlet_hold(store, league, gauntlet_on)
            if held:
                return "ticked", {"league": lid, "result": held}
        if league["status"] == "open":
            return "started", {"league": lid, "result": start_league(store, league, now, pool_loader)}
        return "ticked", {"league": lid, "result": run_tick(store, league, now)}
    except Exception as exc:  # noqa: BLE001 - the lease lapses by itself and the next pass retries
        return "errors", {"league": lid, "error": type(exc).__name__}


def run_pass(store: LeagueStore, now: datetime, pool_loader: PoolLoader, *, open_weekly: bool = True, gauntlet_on: bool = False,
             real_on: bool = False, real_source: Any = None, real_pool_loader: Callable[[int, GameSettings], Any] | None = None,
             clock: Callable[[], datetime] | None = None, batch: int = CLAIM_BATCH, budget_seconds: float = PASS_BUDGET_SECONDS, workers: int = PASS_WORKERS) -> dict[str, Any]:
    """One timer pass (the server runs it every minute): open the week's league, then for every league that is due and not leased
    start it or play one week, ``workers`` leagues side by side. A league moves at most one step per pass and a failure in one never
    stops the others."""

    out: dict[str, Any] = {"opened": None, "started": [], "ticked": [], "errors": []}
    made = ensure_weekly_league(store, now) if open_weekly else None  # off when only friend leagues are switched on
    if made:
        out["opened"] = made["id"]
    if real_on and real_source is not None:  # real leagues: the automatic lineup's look before each kickoff (real_locks.py), whether or not a league is due
        from modules.sim import real_locks

        try:
            out["real_checks"] = real_locks.recheck_pass(store, now, real_source)
            out["errors"].extend(out["real_checks"]["errors"])
        except SimStoreError:
            out["real_checks"] = {"changed": {}, "errors": []}
    t0 = time.monotonic()
    moment = clock or (lambda: now + timedelta(seconds=time.monotonic() - t0))  # the real time now: leases run from it, "due" stays judged at ``now``
    handled: set[str] = set()
    due = _leased_in_batches(store, now, moment, batch, budget_seconds, handled, out)
    play = lambda league: _play_due(store, league, now, _one_at_a_time(pool_loader), gauntlet_on=gauntlet_on, real_on=real_on, real_source=real_source, real_pool_loader=real_pool_loader)  # noqa: E731
    for kind, entry in _side_by_side(play, due, workers):
        out[kind].append(entry)
    from modules.sim import league_alerts  # late: it reads this module

    if league_alerts.enabled():  # SIM_ALERTS_ENABLED: right after the nights were written, tell people their game was played (never stops a pass)
        out["alerts"] = league_alerts.after_pass(store, now)
    if gauntlet_on:
        from modules.sim import gauntlet

        out["gauntlet"] = gauntlet.run_pass(store, now)
        out["errors"].extend(out["gauntlet"]["errors"])
    from modules.sim import league_results  # late: it reads this module

    swept = league_results.finalize_pass(store, now)  # ranks: results of every finished ranked league, backfilling older ones
    out["ranks"] = {"finalized": swept["finalized"], "ready": swept["ready"]}
    from modules.sim import daily_core, daily_play  # late, like league_results

    if daily_core.daily_enabled():  # Daily Seasons that counted but whose rank row was missed (a crash, tables set up late)
        from modules.sim.daily_store import DailyStore

        out["daily_ledger"] = daily_play.sweep_ledger(DailyStore(store.b), now)
    out["errors"].extend(swept["errors"])
    return out


def _gauntlet_hold(store: LeagueStore, league: Mapping[str, Any], on: bool) -> str:
    """Why a Gauntlet pool is not played this pass, or "" when it is."""

    if not on:
        return "held"
    if league["status"] != "playing":
        return ""
    from modules.sim import gauntlet  # late: it reads this module

    gate = gauntlet.tick_gate(store, league)
    if gate == "done":
        store.set_league(str(league["id"]), {"status": "complete", "next_due_at": None, "locked_until": EPOCH})
        return "complete"
    return "waiting_for_cut" if gate == "wait" else ""


# ----------------------------------------------------------------- commands


def _cmd_lineup(em: Emitter, snap: GameSnapshot, state: GameState, tid: str, seed: int, args: Mapping[str, Any]) -> dict[str, Any]:
    slots = args.get("slots")
    if not isinstance(slots, list):
        raise ValueError("slots must be a list of [slot, player] pairs.")
    act.set_lineup(em, [list(r) for r in slots if isinstance(r, (list, tuple)) and len(r) == 2])
    return {}


def _cmd_claim(em, snap, state, tid, seed, args):
    add = str(args.get("add") or "")
    drop = str(args["drop"]) if args.get("drop") else None
    slot = str(args["start_slot"]) if args.get("start_slot") else None
    claim = act.queue_claim(em, add, drop, slot, args.get("bid"))
    return {"claim_id": claim["id"]}


def _cmd_pickup(em, snap, state, tid, seed, args):
    add = str(args.get("add") or "")
    drop = str(args["drop"]) if args.get("drop") else None
    slot = str(args["start_slot"]) if args.get("start_slot") else None
    return act.pickup_player(em, add, drop, slot)


def _cmd_cancel_claim(em, snap, state, tid, seed, args):
    cid = str(args.get("id") or "")
    if not any(c["id"] == cid and c.get("team") == tid for c in state.claims):
        raise ValueError("That claim is no longer waiting. It was canceled, or waivers already ran. Check your roster for the result.")
    act.cancel_claim(em, cid)
    return {}


def _cmd_check_in(em, snap, state, tid, seed, args):
    """"I'm here": nothing to change, but the week does not count as missed (and an AI GM hands the seat back)."""

    return {}


def _cmd_cut(em, snap, state, tid, seed, args):
    act.cut_player(em, str(args.get("player") or ""))
    return {}


def _cmd_trade_offer(em, snap, state, tid, seed, args):
    partner = str(args.get("partner") or "")
    if partner not in snap.tids or partner == tid:
        raise ValueError("Pick another team to trade with.")
    if partner in state.seats:
        raise GameError("people_trades_not_available", "Trades between people are not open yet. Offer a deal to an AI GM.")
    give, get = args.get("give"), args.get("get")
    if not isinstance(give, list) or not isinstance(get, list) or not give or not get or len(give) > 6 or len(get) > 6:
        raise ValueError("give and get must be short lists of players.")
    desk = TradeDesk(Evaluator(snap, state), seed, state.week)
    verdict, trade = act.send_trade(em, desk, partner, [str(p) for p in give], [str(p) for p in get])
    return {"decision": verdict.decision, "verdict_code": verdict.reason_code, "verdict_text": verdict.reason,
            "counter": verdict.counter, "traded": trade is not None}


def _cmd_block(em, snap, state, tid, seed, args):
    """Put one of your players on the trade block, or take him off (a friend league's block is public: the league log carries it)."""

    from modules.sim import game_block as blockmod  # late: keeps this module's imports as they were

    looking = args.get("looking_for")
    blockmod.set_block(em, str(args.get("asset_id") or ""), bool(args.get("on")), str(looking) if looking else None)
    return {}


def _cmd_my_settings(em, snap, state, tid, seed, args):
    """"My team settings": only the keys sent change (booleans). A choice the Commissioner turned off for everyone cannot be changed. Nothing is written
    for a value that is already so, and any change counts from the next game that runs."""

    asked = {k: args[k] for k in SEAT_CHOICES if k in args}
    if not asked:
        raise ValueError("Send at least one of: " + ", ".join(SEAT_CHOICES) + ".")
    if not all(isinstance(v, bool) for v in asked.values()):
        raise ValueError("Each setting must be true or false.")
    for key in asked:
        if key in SEAT_CHOICE_LEAGUE_SWITCH and not switch_on(state, SEAT_CHOICE_LEAGUE_SWITCH[key], snap):
            raise GameError("commissioner_off", "The Commissioner turned this off for the whole league, so it cannot be changed here.")
    change = {k: v for k, v in asked.items() if seat_pref(state, tid, k) != v}
    if change:
        em.emit(state.week, tid, "seat_prefs", tid=tid, set=change)
    return {"settings": seat_settings(state, tid, snap, autosub=game_autosub.available(snap, state) and not game_autosub.is_real_league(state)), "changed": sorted(change)}


def _cmd_backup(em, snap, state, tid, seed, args):
    """Pick (or clear) the bench player who fills in for one of your starters if he does not play. ``starter`` is the player, ``backup`` the bench player or null."""

    starter = str(args.get("starter") or "")
    backup = args.get("backup")
    if not starter:
        raise ValueError("starter is required.")
    if backup is not None and not isinstance(backup, str):
        raise ValueError("backup must be a player id or null.")
    if starter not in snap.players or (backup and backup not in snap.players):
        raise ValueError("Unknown player.")
    return game_autosub.set_backup(em, tid, starter, backup or None)


def _cmd_untouchable(em, snap, state, tid, seed, args):
    """Mark one of your own players Untouchable (``on``) or take it off. Marking takes him off the trade block. A player not on your roster cannot be marked."""

    pid = str(args.get("player") or "")
    on = args.get("on")
    if not isinstance(on, bool):
        raise ValueError("on must be true or false.")
    if pid not in snap.players:
        raise ValueError("Unknown player.")
    if on and state.where(tid, pid) is None:
        raise GameError("not_your_player", "You can only mark players on your own roster.")
    if untouchable(state, tid, pid) == on:
        return {"untouchable": list(marks_of(state, tid)), "changed": False}
    em.emit(state.week, tid, "seat_prefs", tid=tid, untouchable={"add": [pid] if on else [], "remove": [] if on else [pid]})
    return {"untouchable": list(marks_of(state, tid)), "changed": True}


_COMMAND_FNS = {"backup": _cmd_backup, "untouchable": _cmd_untouchable, "my_settings": _cmd_my_settings, "block": _cmd_block, "check_in": _cmd_check_in, "cut": _cmd_cut, "lineup": _cmd_lineup, "claim": _cmd_claim, "pickup": _cmd_pickup, "cancel_claim": _cmd_cancel_claim, "trade_offer": _cmd_trade_offer}


REMOVING_COMMANDS = ("cut", "claim", "pickup", "trade_offer")  # the commands that can take a player off the sender's roster


def in_agreed_trade(store: LeagueStore, league_id: str, kind: str, body: Mapping[str, Any]) -> list[str]:
    """The players this command would take off the sender's roster who are in a trade two people already agreed (it goes through when the
    commissioner answers or the week settles, and only the commissioner can still veto it). Empty for any other command."""

    if kind == "cut":
        out = [body.get("player")]
    elif kind in ("claim", "pickup"):
        out = [body.get("drop")]
    elif kind == "trade_offer":
        out = list(body.get("give") or []) if isinstance(body.get("give"), list) else []
    else:
        return []
    mine = [str(p) for p in out if isinstance(p, str) and p]
    if not mine:
        return []
    from modules.sim import friend_trades  # late: it reads this module

    waiting = friend_trades.waiting_players(store, league_id)
    return [p for p in mine if p in waiting]


def run_command(store: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """One member's command. The team is the one the membership row says (never read from the client); a command is refused in
    the 5 minutes before the tick, for a stale ``expected_week``, and answers a repeated ``command_id`` without running twice.
    Raises ValueError for malformed input (HTTP 422)."""

    kind = str(body.get("kind") or "")
    if kind in DISABLED_COMMANDS:
        return reply("not_in_league", message="Time in a shared league moves only on the nightly clock.")
    if kind not in COMMANDS:
        raise ValueError("Unknown command.")
    league = store.get(league_id)
    if league is None:
        return reply("league_not_found")
    member = store.member(league_id, user_id)
    if member is None:
        return reply("league_not_found" if league.get("variant") == "private" else "not_member")  # a friend league answers a stranger as if it did not exist
    if kind == "block" and (league.get("real_season") is not None or league.get("variant") != "private"):  # the block is a friend league's: real leagues and ranked ones have none
        return reply("not_available", message="The trade block is only in friend leagues.")
    if kind == "pickup" and league.get("real_season") is None:  # free pickups are a real NFL league's: a simulated league's waivers run as they always did
        return reply("not_available", message="Free pickups are only in real NFL leagues. Put in a claim instead.")
    if kind == "backup" and (league.get("variant") != "private" or league.get("real_season") is not None):  # backups are a friend league's (not real NFL, not ranked or Gauntlet)
        return reply("not_available", message="Backups are only in friend leagues that play simulated weeks.")
    if kind == "my_settings" and "autosub" in body and league.get("real_season") is not None:
        return reply("not_available", message="Real NFL leagues never put a substitute in.")
    if kind in ("my_settings", "untouchable") and league.get("variant") != "private":  # a friend league's (real NFL friend leagues too); ranked, Gauntlet and solo games have none
        return reply("not_available", message="Team settings are only in friend leagues.")
    if kind in ("my_settings", "untouchable") and league.get("status") == "complete":
        return reply("season_over", message="The season is over, so these settings can no longer change.")
    if kind == "draft_queue":
        if signup_closed(league, now):
            return reply("league_started")
        pids = body.get("pids")
        if not isinstance(pids, list) or len(pids) > 60 or not all(isinstance(p, str) and 0 < len(p) <= 40 for p in pids):
            raise ValueError("pids must be a list of up to 60 player ids.")
        store.set_member(league_id, user_id, {"draft_queue": list(dict.fromkeys(pids))})
        return reply(queued=len(set(pids)))
    command_id = body.get("command_id")
    if not isinstance(command_id, str) or not COMMAND_ID.fullmatch(command_id):
        raise ValueError("command_id is required (8 to 64 letters, digits, - or _).")
    week = body.get("expected_week")
    if isinstance(week, bool) or not isinstance(week, int):
        raise ValueError("expected_week is required.")
    if not member.get("tid"):
        return reply("league_not_playing")
    stored_id = f"{member['tid']}:{command_id}"  # the seat, not the account: the log never names anyone
    if store.find_command(league_id, stored_id) is not None:
        return reply(duplicate=True)
    if league["status"] != "playing":
        if league["status"] == "complete" and league.get("real_season") is not None:  # a finished real season: nothing moves any more, and the answer says why
            return reply("season_over", message="The season is over, so claims, lineups and trades are closed.")
        return reply("league_not_playing")
    # A real league has no nightly game time: its next_due_at is its settle moment, so this is the settle cutoff and nothing else (per-player locks are below).
    if league.get("next_due_at") and now >= parse_time(league["next_due_at"]) - timedelta(minutes=CUTOFF_MINUTES):  # a paused friend league has no next game
        return reply("week_locked", next_due_at=league["next_due_at"])
    tid = str(member["tid"])
    snap = get_snapshot(store, league_id)
    view = viewer_snapshot(snap, league_id, tid, league)
    locks = None
    for _ in range(MAX_RETRIES):
        state = store.load_state(league_id, snap)
        if week != state.week:
            return reply("week_mismatch", week=state.week)
        if league.get("real_season") is not None and kind in ("lineup", "cut", "trade_offer", "pickup"):  # per-player locks, judged now from the schedule table
            from modules.sim import real_locks  # late: it reads this module

            try:
                locks = real_locks.load(store, league, state.week, now, state=state, pids=real_locks.command_pids(kind, state, tid, body))
                real_locks.check_command(kind, locks, view, state, tid, body)
            except GameError as err:
                return reply(err.code, message=str(err), **err.detail)
            except SimStoreError:
                return reply("schedule_unavailable", message=real_locks.SCHEDULE_DOWN)
        if league.get("real_season") is not None:
            view = viewer_snapshot(snap, league_id, tid, league)  # players who signed since the pool froze (state.real_added) are in the view now
        if league.get("variant") == "private" and kind in REMOVING_COMMANDS:  # a player in a trade two people agreed cannot leave the roster by any other road
            held = in_agreed_trade(store, league_id, kind, body)
            if held:
                name = view.players[held[0]].name if held[0] in view.players else "That player"
                return reply("player_in_trade", message=f"{name} is in a trade that was already agreed, so he cannot be dropped or traded until it goes through.")
        seat = state.seats.get(tid)
        if seat is None:
            return reply("not_member")
        em = Emitter(state, view)
        if seat["mode"] == "autopilot" or seat["active_week"] != week:  # any command counts as being here, and takes the seat back from the AI GM
            em.emit(state.week, tid, "seat_set", tid=tid, mode="human")
        try:
            result = _COMMAND_FNS[kind](em, view, state, tid, int(league["seed"]), body)
        except GameError as err:
            return reply(err.code, message=str(err), **err.detail)
        for ev in em.events:
            ev["actor"] = tid
        try:
            store.append_events(league_id, em.events, command_id=stored_id)
        except GameConflict:
            if store.find_command(league_id, stored_id) is not None:
                return reply(duplicate=True)
            continue  # another command won the seq gate: validate again against the fresh log
        if league.get("real_season") is not None and kind in ("claim", "cancel_claim"):  # when claims run next, from the server, in words (real_week.claims_note)
            from modules.sim import real_week  # late: it reads this module

            result = {**result, **real_week.claims_note(store, league, state)}
        if league.get("real_season") is not None and kind == "lineup":  # a starter on a bye is a warning in the answer, never a change
            from modules.sim import real_week  # late: it reads this module

            result = {**result, "bye_warnings": real_week.bye_warnings(view, state, tid)}
        return reply(week=state.week, duplicate=False, **result)
    return reply("busy")
