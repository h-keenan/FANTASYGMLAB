"""``/v1/sim/games*`` routes (the GM game), registered from ``api.build_router``.

Same rules as the rest of the sim API: server-side Pro gate with a free preview
(draft + weeks 1-3), 200 + ``reason`` for not-ready/rule states, 404 for unknown
or other users' games, 422 for bad input, 503 when the sim's own compute pool is
full. Every mutating call loads the game (checkpoint + event tail), runs the
command through the pure engine, then appends the resulting events in one
insert; a lost write race is a 409 the client retries.
"""

from __future__ import annotations

import functools
from collections import OrderedDict
import json
import logging
import os
import weakref
import secrets
import threading
import time
import uuid
from dataclasses import dataclass, replace
from datetime import datetime, timezone
from typing import Any, Callable, ContextManager, Literal, Mapping

from fastapi import APIRouter, Body, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from modules.sim import game_actions as act
from modules.sim import game_autosub as autosub
from modules.sim import game_dynasty as dyn
from modules.sim import game_dynasty_view as dview
from modules.sim import game_draft as draft
from modules.sim import game_block as blockmod
from modules.sim import game_history as hist
from modules.sim import game_story as story
from modules.sim import game_simto as simto
from modules.sim import age_check, crest_slots, friend_commissioner, friend_league, lobby
from modules.sim.league_store import GONE
from modules.sim import friend_settings
from modules.sim import game_funnel_events as funnel_events
from modules.sim import game_achievements as ach
from modules.sim import game_home as home
from modules.sim import game_notifications as notif
from modules.sim import game_view as view
from modules.sim.game_ai import TradeDesk
from modules.sim.game_rules import rules_info
from modules.sim.game_engine import advance, ensure_rank_movement, finish_draft, start_from_league
from modules.sim.game_eval import Evaluator
from modules.sim.game_lineup_plan import trade_lineup_change
from modules.sim.game_result import DECISIONS_VERSION, MAX_DECISIONS, _draft_from_state, all_decisions, build_result, result_fits_state
from modules.sim.game_wrapped import build_wrapped
from modules.sim.game_watch_report import build_watch_report
from modules.sim.game_review import build_review
from modules.sim.game_trade_roundup import build_trade_roundups, untracked
from modules.sim.game_scoring import default_model
from modules.sim.game_setup import (
    TEAM_NAMES, USER_TEAM_NAME_MAX, build_league_snapshot, build_snapshot, finalize_pool, league_settings,
    pick_random_team_name,
)
from modules.sim.game_state import Emitter, GameState
from modules.sim.game_store import GameConflict, GameLimitReached, GameStore, public_game_row, row_version
from modules.sim.game_mode import DEFAULT_ROOKIE_ROUNDS, DEFAULT_SEASONS, PICK_YEARS, ROOKIE_ROUNDS, SEASON_CHOICES, mode_options
from modules.sim.game_types import (
    DEFAULT_WATCH_TRADES,
    new_game_flags,
    DEFAULT_WATCH_WAIVERS,
    WATCH_TRADES,
    WATCH_WAIVERS,
    BENCH_RANGE,
    DEFAULT_BENCH,
    DEFAULT_FLEX_TYPE,
    FLEX_SLOT_FOR_TYPE,
    FLEX_TYPES,
    WR_SLOT_CHOICES,
    DEFAULT_WR_SLOTS,
    DEFAULT_SCORING,
    DEFAULT_TEAMS,
    DEFAULT_TIEBREAKER,
    DIFFICULTIES,
    DEFAULT_IR_SLOTS,
    DEFAULT_TAXI_SLOTS_DYNASTY,
    DEFAULT_TAXI_YEARS,
    DRAFT_SPARE_SPOTS,
    IR_SLOT_RANGE,
    START_FRESH,
    START_KINDS,
    START_LEAGUE,
    START_POINT_CURRENT,
    START_POINT_PRESEASON,
    START_POINTS,
    TE_PREMIUMS,
    TIEBREAKERS,
    headshot_id,
    GAME_ENGINE_VERSION,
    FREE_SEASONS,
    MAX_GAMES_FREE,
    MAX_GAMES_PRO,
    SCORING_NAMES,
    SCORING_PRESETS,
    TAXI_SLOT_RANGE,
    TEAM_COUNTS,
    GameError,
    GameSettings,
    GameSnapshot,
)
from modules.sim.personas import PERSONAS
from modules.sim.rng import WorldRng
from modules.sim.names import TEAM_NAME_TAKEN, clean_name, free_variant, name_key
from modules.sim.league_store import LeagueStore
from modules.sim.daily_api import raise_if_busy
from modules.sim.store import SimStoreError
from modules.sim.team_roles import PROJ_CEIL, week_one_roles
from modules.sim.team_roles import soft_ceiling as tr_soft_ceiling
from modules.sim.types import FLEX_SLOTS, GAME_POSITIONS, POSITIONS, SimInputsError

_log = logging.getLogger(__name__)

POOL_TTL_SECONDS = 1800
_POOL_CACHE: dict[str, tuple[float, Any]] = {}
_POOL_LOCK = threading.Lock()
_STRIPES = [threading.Lock() for _ in range(64)]

UPSELL_GAME = {
    "title": "Your free season is complete",
    "body": (
        "Fantasy Sim is free for 1 season: the draft, every week, the playoffs and your final grade. "
        "Pro unlocks more seasons, dynasty mode and starting from your league's current week."
    ),
}
def upsell_paused(state: GameState) -> dict[str, str]:
    """A Pro game whose plan lapsed: the true words (where it stopped, that nothing is lost, that Pro continues it), not the free-season line."""

    where = f"in the offseason after season {state.season_no}" if state.status == "offseason" else f"at season {state.season_no}, week {state.week}"
    return {
        "title": "This game needs Pro to continue",
        "body": f"It is paused {where}. Nothing is lost, and it continues as soon as you have Pro.",
    }


UPSELL_MORE_GAMES = {
    "title": "Run more than one game",
    "body": "Free accounts get 1 free season in one Fantasy Sim save. Pro unlocks up to three games at once.",
}
UPSELL_PRO_START = {
    "title": "That start is a Pro feature",
    "body": (
        "Your 1 free season covers a standard league from the preseason. Dynasty mode and starting from your "
        "league's current week are Pro."
    ),
}


# What a Free account cannot start (the ONE list: the options say it per mode and start point, and the create route refuses with it).
PRO_ONLY_MODES = ("dynasty",)
PRO_ONLY_START_POINTS = (START_POINT_CURRENT,)


def start_needs_pro(mode: str, start_point: str) -> bool:
    """Is this start (a mode, and where a league import begins) Pro? Free gets one standard season from the preseason."""

    return mode in PRO_ONLY_MODES or start_point in PRO_ONLY_START_POINTS


@dataclass
class GameApiCtx:
    require_user: Callable[..., dict[str, Any]]
    is_pro: Callable[[dict[str, Any]], bool]
    store_for: Callable[[dict[str, Any]], GameStore]
    inputs: Any
    compute: Callable[[], ContextManager[bool]]  # bounded pool: yields False when full
    sleeper_username: Callable[[dict[str, Any]], str] | None = None  # for "start from one of my leagues"
    on_event: Callable[..., Any] | None = None  # funnel emitter injected by the service (no analytics import here)
    on_daily_finish: Callable[[str, str, Any, Any], Any] | None = None  # (user_id, game_id, snap, state) when a Daily Season ends; never raises


class LineupSlotBody(BaseModel):
    slot: str
    player_id: str | None = None


class LineupBody(BaseModel):
    slots: list[LineupSlotBody] = Field(max_length=24)


class PickBody(BaseModel):
    player_id: str
    # The pick the client believes is on the clock (1-based). Optional so old
    # clients keep working; when sent, a stale value is a 409 `already_picked`
    # so a double tap can never draft two players.
    pick_no: int | None = None


class AutoBody(BaseModel):
    # "team": biggest roster need first, then best value (the default). "value": best value left, ignoring need.
    mode: Literal["team", "value"] = "team"
    # True: only the pick on the clock (AUTO DRAFT and an expired pick clock); False: the rest of the draft.
    once: bool = False
    # The pick the client believes is on the clock (1-based), as on PickBody: a stale timer is a 409 `already_picked`.
    pick_no: int | None = None


class AutoDraftBody(BaseModel):
    # The saved AUTO DRAFT choice: the switch and its mode (the values the clients use).
    on: bool
    mode: Literal["team", "value"] = "team"


class QueueBody(BaseModel):
    player_ids: list[str] = Field(max_length=60)


class WaiverBody(BaseModel):
    add: str
    drop: str | None = None
    start_slot: str | None = None


class CutBody(BaseModel):
    player_id: str


class TradeBody(BaseModel):
    partner: str
    give: list[str] = Field(max_length=12)
    get: list[str] = Field(max_length=12)


class MoveBody(BaseModel):
    player_id: str
    to: str
    make_room: str | None = None  # activating onto a full roster: the active player to cut or move in the same call
    make_room_to: str = "cut"  # cut | ir | taxi


class RespondBody(BaseModel):
    action: str
    make_room: str | None = None  # accepting an offer that would overfill the roster: the active player to cut or move in the same call
    make_room_to: str = "cut"  # cut | ir | taxi


class AdvanceBody(BaseModel):
    week: int | None = None


class SimToBody(BaseModel):
    target: str = "weeks"
    weeks: int = 1
    auto_set: bool = False
    force_first: bool = False
    stops: dict[str, bool] | None = None  # per-run stop toggles (game_simto.Stops); absent = all on


class AutoManageBody(BaseModel):
    on: bool


class BackupBody(BaseModel):
    starter: str
    backup: str | None = None


class UndoSimBody(BaseModel):
    from_seq: int


class BlockBody(BaseModel):
    asset_id: str
    on: bool = True
    looking_for: str | None = None


def seedof(row: Mapping[str, Any], state: GameState) -> int:
    """The RNG seed the game's current season plays under (season 1: the game's own seed)."""

    return dyn.season_seed(int(row["seed"]), state.view_no)


def default_start_year(today: Any = None) -> int:
    """The calendar label a fresh dynasty's season 1 plays under (the NFL season in
    progress or next up; Jan-Feb still belongs to the season just played)."""

    import datetime

    d = today or datetime.date.today()
    return d.year if d.month >= 3 else d.year - 1


def _fast_json(payload: Any) -> Any:
    """Serialize a plain-dict payload straight to JSON. Returning the dict would send it through
    FastAPI's recursive ``jsonable_encoder`` first, which is a quarter of the time of a 25 KB reply;
    the payloads here are already JSON types. Anything else still takes the framework's path."""

    if type(payload) is not dict:
        return payload
    try:
        return JSONResponse(content=payload)
    except (TypeError, ValueError):
        return payload


# Read views are pure functions of (frozen snapshot, folded state, query). The state cache hands out one shared, never
# mutated GameState per game version (a write publishes a NEW instance), so a view memoised against that instance can
# never go stale: it is dropped with the instance. Weak keys: nothing outlives the state cache's own eviction.
_VIEW_MEMO_ON = os.environ.get("SIM_VIEW_MEMO", "1").strip().lower() not in {"0", "false", "no", "off"}
_VIEW_MEMO: "weakref.WeakKeyDictionary[Any, dict[tuple, Any]]" = weakref.WeakKeyDictionary()
_VIEW_MEMO_LOCK = threading.Lock()
VIEW_MEMO_PER_STATE = 48


def _memo_view(state: Any, key: tuple, build: Callable[[], Any]) -> Any:
    if not _VIEW_MEMO_ON:
        return build()
    with _VIEW_MEMO_LOCK:
        bucket = _VIEW_MEMO.get(state)
        if bucket is None:
            bucket = _VIEW_MEMO[state] = {}
        hit = bucket.get(key)
    if hit is not None:
        return hit
    out = build()
    with _VIEW_MEMO_LOCK:
        if len(bucket) < VIEW_MEMO_PER_STATE:
            bucket[key] = out
    return out


def _gid(raw: str) -> str:
    try:
        return str(uuid.UUID(raw))
    except ValueError:
        raise HTTPException(status_code=404, detail="Game not found.") from None


def _lock_for(game_id: str) -> threading.Lock:
    return _STRIPES[hash(game_id) % len(_STRIPES)]


def _env(is_pro: bool, state: GameState | None, reason: str = "", **extra: Any) -> dict[str, Any]:
    return {
        "ok": True, "reason": reason, "is_premium": is_pro, "upsell": None,
        "preview": view.preview_block(is_pro, state), **extra,
    }


def _premium(state: GameState | None, upsell: dict[str, str] | None = None) -> dict[str, Any]:
    if upsell is None and state is not None and view.paused_by_plan(state):
        upsell = upsell_paused(state)
    return {
        "ok": True, "reason": "premium_required", "is_premium": False, "upsell": upsell or UPSELL_GAME,
        "preview": view.preview_block(False, state) or {
            "free_season": True, "weeks_left": 0, "paywall_week": view.DEFAULT_SEASON_WEEKS + 1, "paywalled": True},
    }


DAILY_REPLAY_TOOLS = "Undo, revert and the Realism update are off in a Daily Season: everyone plays the same one-way season."


def _no_replay(row: Mapping[str, Any]) -> None:
    """A Daily Season is compared with everyone else's: nobody gets to take a week back or change its rules."""

    if row.get("daily"):
        raise GameError("not_in_daily_season", DAILY_REPLAY_TOOLS)


def _daily_finished(ctx: "GameApiCtx", row: Mapping[str, Any], uid: str, gid: str, snap: Any, state: GameState) -> None:
    if ctx.on_daily_finish is not None and row.get("daily") and state.status == "complete":
        try:
            ctx.on_daily_finish(uid, gid, snap.view_for(state), state)
        except Exception:  # noqa: BLE001 - recording a finish never fails the week that was played
            _log.warning("daily finish hook failed", exc_info=True)


POOL_CACHE_MAX = 24
# Why "start of this season" rosters are not offered (see docs/fantasy-sim-api.md).
SEASON_START_UNAVAILABLE = "no_roster_history"


def _pool_for(inputs: Any, scoring: Mapping[str, float]):
    """The player pool is read once per scoring format per half hour; every new
    game freezes its own copy, so this cache never affects a saved game."""

    key = json.dumps(sorted((str(k), float(v)) for k, v in scoring.items()))
    now = time.monotonic()
    with _POOL_LOCK:
        hit = _POOL_CACHE.get(key)
        if hit and now - hit[0] < POOL_TTL_SECONDS:
            return hit[1]
    if not hasattr(inputs, "player_pool"):
        raise SimInputsError("players_unavailable")
    pool = inputs.player_pool(dict(scoring))
    with _POOL_LOCK:
        _POOL_CACHE[key] = (now, pool)
        while len(_POOL_CACHE) > POOL_CACHE_MAX:
            _POOL_CACHE.pop(min(_POOL_CACHE, key=lambda k: _POOL_CACHE[k][0]))
    return pool


def clear_pool_cache() -> None:
    with _POOL_LOCK:
        _POOL_CACHE.clear()


def add_routes(router: APIRouter, ctx: GameApiCtx) -> Callable[..., dict[str, Any]]:
    require_user = ctx.require_user

    def unavailable(exc: SimStoreError | None = None) -> dict[str, Any]:
        out: dict[str, Any] = {"ok": True, "reason": "sim_storage_unavailable", "is_premium": True, "upsell": None, "preview": None}
        if exc is not None:
            out["detail"] = exc.code  # coarse code only; the full message is in the logs
            _log.warning("sim storage unavailable (%s): %s", exc.code, exc)
        return out

    def busy() -> JSONResponse:
        return JSONResponse(
            status_code=503,
            content={"ok": False, "code": "server_busy", "reason": "sim_busy",
                     "error": "The simulator is busy. Try again in a moment."},
            headers={"Retry-After": "5"},
        )

    def guarded(fn: Callable[..., Any]) -> Callable[..., Any]:
        """Translate store/conflict/rule errors into the API's response shapes."""

        @functools.wraps(fn)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            started = time.perf_counter()
            try:
                out = _fast_json(fn(*args, **kwargs))
                if isinstance(out, JSONResponse):  # visible in the browser network panel and in access logs
                    out.headers["Server-Timing"] = f"sim;dur={(time.perf_counter() - started) * 1000:.1f}"
                return out
            except SimStoreError as exc:
                return unavailable(exc)
            except GameConflict:
                return JSONResponse(status_code=409, content={
                    "ok": False, "reason": "conflict", "error": "The game changed in another request. Reload and retry."})
            except GameError as exc:
                user = kwargs.get("user") or {}
                pro = bool(ctx.is_pro(user)) if user else True
                return {"ok": True, "reason": exc.code, "message": str(exc), "is_premium": pro,
                        "upsell": None, "preview": None, **exc.detail}
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from None

        return wrapper

    # ------------------------------------------------------------- helpers

    history_cache: "OrderedDict[tuple, dict[str, Any]]" = OrderedDict()
    history_lock = threading.Lock()

    def _history(store, uid: str, gid: str, row, kind: str, key: str, fold) -> dict[str, Any]:
        """A history fold is a pure function of the event log, and the row version (event count + save stamp, the same
        proof the state cache trusts) names exactly one log: reuse the result instead of re-reading and re-folding the
        whole log (a dynasty log is thousands of events). Bounded LRU; undo/redo changes the stamp so it misses."""

        ck = (uid, gid, row_version(row), kind, key)
        with history_lock:
            hit = history_cache.get(ck)
            if hit is not None:
                history_cache.move_to_end(ck)
                return hit
        out = fold(store.load_events(uid, gid))
        with history_lock:
            history_cache[ck] = out
            while len(history_cache) > 64:
                history_cache.popitem(last=False)
        return out

    # Achievements (presentation derived at view time; nothing stored). Finished seasons' ledgers and the open season's
    # user moves are kept per game so a view folds only the events it has not seen; undo/redo drops the entry.
    ach_cache: "OrderedDict[tuple, dict[str, Any]]" = OrderedDict()
    ach_lock = threading.Lock()

    def _ach_ledgers(store, uid: str, gid: str, snap, state, new_events=None, read_log: bool = False) -> list[dict[str, Any]]:
        root = snap.root
        n_past = max(0, int(state.season_no) - 1)
        akey = repr([(a.get("season_no"), (a.get("you") or {}).get("wins"), (a.get("you") or {}).get("pf"),
                      (a.get("champion") or {}).get("team_id")) for a in state.seasons[:n_past]])
        ck = (uid, gid)
        with ach_lock:
            entry = ach_cache.get(ck)
        if entry is not None and (entry["n_past"] != n_past or entry["akey"] != akey or entry["seq"] > int(state.seq)):
            entry = None
        if entry is not None and entry["seq"] < int(state.seq):
            user = root.user_team.tid
            if new_events and int(new_events[0]["seq"]) == entry["seq"] and int(new_events[-1]["seq"]) + 1 == int(state.seq):
                fresh = list(new_events)
            elif read_log:
                fresh = store.load_events(uid, gid, entry["seq"])
            else:
                # A plain view never reads the log (a warm read is the version check and nothing else): the moves the state
                # still remembers are merged in, and the next advance catches the cache up exactly.
                seen = {json.dumps(m, sort_keys=True) for m in entry["moves"]}
                extra = [m for m in ach._moves_from_transactions(state, user) if json.dumps(m, sort_keys=True) not in seen]
                return [*entry["past"], ach.ledger_from_state(root, state, entry["moves"] + extra)]
            entry = {**entry, "moves": entry["moves"] + [m for m in (ach.event_move(e, user) for e in fresh) if m], "seq": int(state.seq)}
        if entry is None:
            ledgers, moves = ach.fold_ledgers(root, store.load_events(uid, gid, 0))
            entry = {"n_past": n_past, "akey": akey, "seq": int(state.seq), "moves": moves, "past": ledgers[:-1] if len(ledgers) == n_past + 1 else []}
            if len(ledgers) != n_past + 1:
                return ledgers  # the log and the state disagree (should not happen): serve the fold, do not cache it
        with ach_lock:
            ach_cache[ck] = entry
            ach_cache.move_to_end(ck)
            while len(ach_cache) > 16:
                ach_cache.popitem(last=False)
        return [*entry["past"], ach.ledger_from_state(root, state, entry["moves"])]

    def _ach(store, uid: str, gid: str, snap, state, *, new_events=None, read_log: bool = False, weeks: tuple[int, int] | None = None) -> dict[str, Any]:
        """``{"items", "counts"}`` plus, with ``weeks``, ``new`` / ``milestones`` for those weeks of the season. Never raises."""

        try:
            ledgers = _ach_ledgers(store, uid, gid, snap, state, new_events, read_log)
            out = ach.build(snap.root, ledgers)
            if weeks is not None:
                out = {**out, **ach.week_view(ledgers, out["items"], weeks[0], weeks[1])}
            return out
        except Exception:  # noqa: BLE001 - a view never breaks for a badge
            _log.warning("sim achievements failed game=%s", gid, exc_info=True)
            return {"items": [], "counts": {}}

    def _ach_drop(uid: str, gid: str) -> None:
        with ach_lock:
            ach_cache.pop((uid, gid), None)

    def load(user: dict[str, Any], game_id: str, *, write: bool = False):
        """Row (the version check), frozen snapshot and folded state. The state is a shared read-only
        instance from the in-process cache; a caller that will change it passes ``write=True`` and gets
        its own copy (published back by ``commit`` once the events are written)."""

        uid = str(user.get("id") or "")
        store = ctx.store_for(user)
        row = store.get_game(uid, game_id)
        if row is None:
            raise HTTPException(status_code=404, detail="Game not found.")
        snap, state = store.load_game(uid, game_id, row)
        if snap is None or state is None:
            raise HTTPException(status_code=404, detail="Game not found.")
        if write:
            state = state.clone()
        return store, uid, row, snap.view_for(state), state

    def commit(store: GameStore, uid: str, game_id: str, snap: GameSnapshot, state: GameState,
               em: Emitter, *, checkpoint: bool = False, defer: bool = False):
        """Persist ``em.events``. With ``defer`` the bookkeeping writes overlap the caller's response
        building and the caller must call ``.finish()`` on the returned handle before replying."""

        week = (state.season_no - 1) * 100 + state.week if checkpoint else None  # weeks restart each dynasty season
        pending = store.commit(
            uid, game_id, state, em.events, checkpoint_week=week,
            prev_checkpoint_week=store.cached_checkpoint_week(uid, game_id),
        )
        if defer:
            return pending
        pending.finish()
        return None

    def game_json(row, snap, state, pro):
        return view.game_view(row, snap, state, is_pro=pro)

    def heal_draft(store, uid, game_id, snap, state, seed, daily: bool = False) -> GameState:
        """A draft left with an AI team on the clock (a create interrupted after
        the game row was written) resumes on the next read. Returns the state to use: the
        given (shared, read-only) one when nothing needed doing, else a healed copy."""

        if state.status != "drafting":
            return state
        if snap.start_rosters:  # an imported league never drafts: finish its interrupted start
            state = state.clone()
            em = Emitter(state, snap)
            start_from_league(em, snap, state, seed)
            commit(store, uid, game_id, snap, state, em, checkpoint=True)
            return state
        dctx = draft.DraftContext(snap, state)
        if dctx.on_clock() is not None and dctx.on_clock() != snap.user_team.tid:
            state = state.clone()
            dctx = draft.DraftContext(snap, state)
            em = Emitter(state, snap)
            draft.run_ai_picks(dctx, em, seed)
            if state.pick_index >= dctx.total:
                finish_draft(em, snap, state, seed)
            else:
                if not daily:  # a Daily draft has no pick clock
                    draft.stamp_clock(dctx, em, time.time())  # the user's turn just began (this heals an interrupted create)
            commit(store, uid, game_id, snap, state, em, checkpoint=state.status != "drafting")
        return state

    # --------------------------------------------------------------- options

    def free_season_used(user: dict[str, Any]) -> bool:
        """Has this Free account already spent its one free season? Storage trouble reads as "not yet"."""

        try:
            return ctx.store_for(user).free_season_claim(str(user.get("id") or "")) is not None
        except SimStoreError as exc:
            _log.warning("free season claim lookup failed (%s): %s", exc.code, exc)
            return False

    @router.get("/games/options")
    def game_options(user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        s = GameSettings()
        return {
            **_env(pro, None), "engine_version": GAME_ENGINE_VERSION,
            "max_games": MAX_GAMES_PRO if pro else MAX_GAMES_FREE,
            "free_season_used": False if pro else free_season_used(user),
            # Quick start = every default below; everything else is "Advanced options".
            "options": {
                "mode": {"values": [m["id"] for m in mode_options() if m["available"]], "default": "redraft",
                         "modes": [{**m, "requires_pro": m["id"] in PRO_ONLY_MODES} for m in mode_options()]},
                "teams": {"values": list(TEAM_COUNTS), "default": DEFAULT_TEAMS},
                "scoring": {"values": list(SCORING_NAMES), "default": DEFAULT_SCORING},
                "te_premium": {"values": list(TE_PREMIUMS), "default": 0.0},
                "superflex": {"default": False},
                # Flex eligibility: "flex" = RB/WR/TE (default), "rb_wr" = RB/WR only (no TE).
                "flex_type": {"values": list(FLEX_TYPES), "default": DEFAULT_FLEX_TYPE, "slots": dict(FLEX_SLOT_FOR_TYPE)},
                # Starting wide receivers: 2 (default) or 3.
                "wr_slots": {"values": list(WR_SLOT_CHOICES), "default": DEFAULT_WR_SLOTS},
                "include_k": {"default": True},
                "include_def": {"default": False},
                "bench": {"min": BENCH_RANGE[0], "max": BENCH_RANGE[1], "default": DEFAULT_BENCH},
                "difficulty": {"values": list(DIFFICULTIES), "default": "normal"},
                "user_slot": {"min": 1, "max": max(TEAM_COUNTS), "default": None},
                "auto_lineup": {"default": True},
                # Draft & Watch: a mock draft, then the season plays itself on these sliders (lineups are always auto-set).
                "watch": {"default": False, "waivers": {"values": list(WATCH_WAIVERS), "default": DEFAULT_WATCH_WAIVERS},
                          "trades": {"values": list(WATCH_TRADES), "default": DEFAULT_WATCH_TRADES}},
                "team_names": {"values": list(TEAM_NAMES), "max_length": USER_TEAM_NAME_MAX},
                "tiebreaker": {"values": list(TIEBREAKERS), "default": DEFAULT_TIEBREAKER},
                # IR and taxi squads (taxi defaults to 4 in dynasty, 0 in redraft; a league import reads its own).
                "ir_slots": {"min": IR_SLOT_RANGE[0], "max": IR_SLOT_RANGE[1], "default": DEFAULT_IR_SLOTS},
                "taxi_slots": {"min": TAXI_SLOT_RANGE[0], "max": TAXI_SLOT_RANGE[1], "default": 0,
                               "default_dynasty": DEFAULT_TAXI_SLOTS_DYNASTY},
                "taxi_years": {"values": [1, 2, 3, 4], "default": DEFAULT_TAXI_YEARS},
                # Dynasty only.
                "seasons": {"values": list(SEASON_CHOICES), "default": DEFAULT_SEASONS},
                "rookie_rounds": {"values": list(ROOKIE_ROUNDS), "default": DEFAULT_ROOKIE_ROUNDS},
                # "Use my league as a starting point" only: where the game begins. "current" picks up at the real league's
                # current week (real record, lineups and played weeks); it falls back to the preseason when there is none.
                "start_point": {"values": list(START_POINTS), "default": START_POINT_PRESEASON},
            },
            # What Free includes, so a screen can say it before anyone starts (the numbers are the enforced limits).
            "free_plan": {"seasons": FREE_SEASONS, "games": MAX_GAMES_FREE, "pro_games": MAX_GAMES_PRO, "pro_start_points": list(PRO_ONLY_START_POINTS)},
            "dynasty": {"pick_years": PICK_YEARS, "max_seasons": max(SEASON_CHOICES), "start_year": default_start_year()},
            # Draft rounds are derived: roster size minus the spots left for the wire.
            "layout": {"base_slots": ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"], "draft_spare_spots": DRAFT_SPARE_SPOTS},
            "start_modes": [
                {"id": START_FRESH, "available": True},
                {"id": START_LEAGUE, "available": hasattr(ctx.inputs, "league_import") and ctx.sleeper_username is not None},
                {"id": "season_start", "available": False, "reason": SEASON_START_UNAVAILABLE},
            ],
            "season": {
                "regular_weeks": s.regular_weeks, "playoff_weeks": s.playoff_weeks, "playoff_teams": s.playoff_teams,
                "trade_deadline_week": s.trade_deadline_week, "roster_limit": s.roster_limit,
                "draft_rounds": s.rounds, "slots": list(s.slots),
            },
            "personas": [
                {"id": p.pid, "label": p.label, "blurb": s.policy.blurbs.get(p.pid, p.blurb)}
                for p in PERSONAS.values()
            ],
        }

    # The real league's teams for the setup picker. Read-only, Sleeper only, and
    # declared before ``/games/{game_id}`` so the literal path wins.
    @router.get("/games/league-teams")
    @guarded
    def league_teams(league_id: str = "", user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        lid = str(league_id or "").strip()
        if not lid or len(lid) > 64:
            raise ValueError("league_id is required.")
        if not (hasattr(ctx.inputs, "league_teams") and ctx.sleeper_username is not None):
            return _env(pro, None, "league_unavailable")
        with ctx.compute() as ok:
            if not ok:
                return busy()
            try:
                found = ctx.inputs.league_teams(lid, username=ctx.sleeper_username(user))
            except SimInputsError as exc:
                return _env(pro, None, exc.code)
        return {
            **_env(pro, None), "league_id": found.league_id, "league_name": found.league_name, "season": found.season,
            "you_roster_id": found.you_roster_id or None,
            "teams": [{
                "roster_id": t.roster_id, "team_name": t.team_name, "owner_name": t.owner_name,
                "wins": t.wins, "losses": t.losses, "ties": t.ties, "points_for": t.points_for,
                "rank": t.rank, "is_you": t.is_you, "avatar_id": t.avatar_id, "avatar_url": t.avatar_url,
            } for t in found.teams],
        }

    # ----------------------------------------------------------- create/list

    @router.post("/games")
    @guarded
    def create_game(body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        uid = str(user.get("id") or "")
        raw = dict(body or {})
        # Auto-manage my lineup is ON for a new game unless the client says otherwise; saved games keep their stored setting.
        raw.setdefault("auto_lineup", True)
        team_name = " ".join(str(raw.pop("team_name", "") or "").split())
        random_name = raw.pop("random_team_name", False) is True
        if len(team_name) > USER_TEAM_NAME_MAX:
            raise ValueError("team_name must be at most 40 characters.")
        start = raw.pop("start", START_FRESH) or START_FRESH
        if start not in START_KINDS:
            raise ValueError("start must be one of: " + ", ".join(START_KINDS))
        league_id = str(raw.pop("league_id", "") or "").strip()
        roster_id = str(raw.pop("roster_id", "") or "").strip()
        start_point = raw.pop("start_point", START_POINT_PRESEASON) or START_POINT_PRESEASON
        if start_point not in START_POINTS:
            raise ValueError("start_point must be one of: " + ", ".join(START_POINTS))
        if start_point != START_POINT_PRESEASON and start != START_LEAGUE:
            raise ValueError("start_point only applies when starting from your own league.")
        current = start_point == START_POINT_CURRENT
        seed = secrets.randbits(62)
        if start == START_LEAGUE:
            if not league_id or len(league_id) > 64:
                raise ValueError("league_id is required.")
            # Size, scoring and lineup come from the league; only these two are the player's choice.
            picked = GameSettings.parse({k: raw[k] for k in (
                "difficulty", "auto_lineup", "tiebreaker", "mode", "seasons", "rookie_rounds", "taxi_years",
            ) if k in raw})
            league_dynasty = picked.mode == "dynasty"
            ir_pick, taxi_pick = raw.get("ir_slots"), raw.get("taxi_slots")
            GameSettings.parse({k: v for k, v in (("ir_slots", ir_pick), ("taxi_slots", taxi_pick)) if v is not None})
        else:
            if raw.get("user_slot") is None:
                teams = raw.get("teams", DEFAULT_TEAMS)
                n = teams if isinstance(teams, int) and not isinstance(teams, bool) and teams in TEAM_COUNTS else DEFAULT_TEAMS
                raw["user_slot"] = int(WorldRng(seed).stream(0, "gsetup", 7).integers(1, n + 1))
            if raw.get("mode") == "dynasty" and not raw.get("start_year"):
                raw["start_year"] = default_start_year()
            settings = GameSettings.parse({**raw, **new_game_flags()})  # a new one-season game: its AI drafts ignore age; a new game has autosub and the newest fair-play rules
        if not pro and start_needs_pro(picked.mode if start == START_LEAGUE else settings.mode, START_POINT_CURRENT if current else START_POINT_PRESEASON):
            return _premium(None, UPSELL_PRO_START)  # Free's one season is a standard league from the preseason
        store = ctx.store_for(user)
        limit = MAX_GAMES_PRO if pro else MAX_GAMES_FREE
        limit_reached = {**_env(pro, None, "game_limit_reached", max_games=limit), "upsell": None if pro else UPSELL_MORE_GAMES}
        if store.count_games(uid) >= limit:  # cheap early out; the authoritative cap is the slot taken in create_game
            return limit_reached
        if not pro and store.free_season_claim(uid) is not None:
            return _premium(None)  # the free season was already started (its game may be deleted): per account
        if start == START_LEAGUE and not (hasattr(ctx.inputs, "league_import") and ctx.sleeper_username is not None):
            return _env(pro, None, "league_unavailable")
        with ctx.compute() as ok:
            if not ok:
                return busy()
            try:
                if start == START_LEAGUE:
                    extra_kw = {**({"dynasty": True} if league_dynasty else {}), **({"current": True} if current else {})}
                    imported = ctx.inputs.league_import(
                        league_id, username=ctx.sleeper_username(user), roster_id=roster_id, **extra_kw)
                    settings = league_settings(
                        imported, difficulty=picked.difficulty, auto_lineup=picked.auto_lineup, tiebreaker=picked.tiebreaker,
                        dynasty=league_dynasty, seasons=picked.seasons, ir_slots=ir_pick, taxi_slots=taxi_pick, current=current,
                    )
                    if league_dynasty and picked.rookie_rounds and not imported.rookie_rounds:
                        settings = replace(settings, rookie_rounds=picked.rookie_rounds)
                    pool = _pool_for(ctx.inputs, settings.scoring_settings)
                    snap = build_league_snapshot(
                        pool.rows, pool.bye_weeks, imported, settings, seed, user_team_name=team_name,
                        scoring_model=default_model().model_id, notes=pool.notes,
                    )
                else:
                    pool = _pool_for(ctx.inputs, settings.scoring_settings)
                    if random_name and not team_name:
                        team_name = pick_random_team_name(seed)
                    snap = build_snapshot(
                        pool.rows, pool.bye_weeks, settings, seed, user_team_name=team_name or "Your Team",
                        scoring_model=default_model().model_id, notes=pool.notes,
                    )
            except SimInputsError as exc:
                return _env(pro, None, exc.code)
        try:
            row = store.create_game(uid, snapshot=snap, seed=seed, max_games=limit)
        except GameLimitReached:
            return limit_reached
        if not pro and not store.claim_free_season(uid, row["id"]):
            store.delete_game(uid, row["id"])  # lost a race with another create: one free season per account
            return _premium(None)
        state = GameState(snap)
        em = Emitter(state, snap)
        if start == START_LEAGUE:
            start_from_league(em, snap, state, seed)
            commit(store, uid, row["id"], snap, state, em, checkpoint=True)
            funnel_events.game_started(ctx.on_event, uid, row["id"])
            row = {**row, "status": state.status}
            return {**_env(pro, state), "game": game_json(row, snap, state, pro)}
        dctx = draft.DraftContext(snap, state)
        draft.run_ai_picks(dctx, em, seed)
        now = time.time()
        draft.stamp_clock(dctx, em, now)
        commit(store, uid, row["id"], snap, state, em)
        funnel_events.game_started(ctx.on_event, uid, row["id"])
        row = {**row, "status": state.status}
        return {**_env(pro, state), "game": game_json(row, snap, state, pro),
                **view.draft_view(snap, state, dctx, seed, now=now)}

    def new_lobby_game(user: dict[str, Any], *, seed: int, teams: int, user_slot: int, team_name: str,
                       claim_free_season: bool) -> dict[str, Any]:
        """One member's own save of a started lobby's league: the lobby's shared seed and team count, a standard
        preseason league, the member in seat ``user_slot``, every other seat AI. Returns ``{"game_id"}`` or a lobby
        reason (``premium_required``, ``game_limit_reached``, ``sim_busy``). Raises SimStoreError on storage trouble."""

        pro = ctx.is_pro(user)
        uid = str(user.get("id") or "")
        settings = GameSettings.parse({"teams": teams, "user_slot": user_slot, "auto_lineup": True})
        store = ctx.store_for(user)
        limit = MAX_GAMES_PRO if pro else MAX_GAMES_FREE
        if claim_free_season and not pro and store.free_season_claim(uid) is not None:
            return {"reason": "premium_required"}
        if store.count_games(uid) >= limit:
            return {"reason": "game_limit_reached"}
        with ctx.compute() as ok:
            if not ok:
                return {"reason": "sim_busy"}
            try:
                pool = _pool_for(ctx.inputs, settings.scoring_settings)
                snap = build_snapshot(pool.rows, pool.bye_weeks, settings, seed, user_team_name=team_name or "Your Team",
                                      scoring_model=default_model().model_id, notes=pool.notes)
            except SimInputsError:
                return {"reason": "sim_busy"}
        try:
            row = store.create_game(uid, snapshot=snap, seed=seed, max_games=limit)
        except GameLimitReached:
            return {"reason": "game_limit_reached"}
        if claim_free_season and not pro and not store.claim_free_season(uid, row["id"]):
            store.delete_game(uid, row["id"])
            return {"reason": "premium_required"}
        state = GameState(snap)
        em = Emitter(state, snap)
        dctx = draft.DraftContext(snap, state)
        draft.run_ai_picks(dctx, em, seed)
        draft.stamp_clock(dctx, em, time.time())
        commit(store, uid, row["id"], snap, state, em)
        funnel_events.game_started(ctx.on_event, uid, row["id"])
        return {"game_id": row["id"]}

    @router.get("/games")
    @guarded
    def list_games(user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        rows = ctx.store_for(user).list_games(str(user.get("id") or ""))
        return {**_env(pro, None), "games": [public_game_row(r) for r in rows],
                "max_games": MAX_GAMES_PRO if pro else MAX_GAMES_FREE}

    @router.get("/games/{game_id}")
    @guarded
    def get_game(game_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        store, uid, row, snap, state = load(user, gid)
        state = heal_draft(store, uid, gid, snap, state, seedof(row, state), bool(row.get("daily")))
        return {**_env(pro, state), "game": game_json(row, snap, state, pro)}

    @router.delete("/games/{game_id}")
    @guarded
    def delete_game(game_id: str, user: dict[str, Any] = Depends(require_user)):
        gid = _gid(game_id)
        ctx.store_for(user).delete_game(str(user.get("id") or ""), gid)
        return _env(ctx.is_pro(user), None)

    # ----------------------------------------------------------------- draft

    @router.get("/games/{game_id}/draft")
    @guarded
    def get_draft(
        game_id: str, page: int = 1, page_size: int = 40, pos: str = "", q: str = "",
        user: dict[str, Any] = Depends(require_user),
    ):
        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        store, uid, row, snap, state = load(user, gid)
        seed = seedof(row, state)
        state = heal_draft(store, uid, gid, snap, state, seed, bool(row.get("daily")))
        dctx = draft.DraftContext(snap, state)
        return {**_env(pro, state), **view.draft_view(snap, state, dctx, seed, page=page, page_size=page_size,
                                                      pos=pos.upper(), q=q, now=None if row.get("daily") else time.time())}

    @router.get("/games/{game_id}/draft/trade-assets")
    @guarded
    def get_draft_trade_assets(game_id: str, user: dict[str, Any] = Depends(require_user)):
        """What each team could put in a trade right now during a draft (picks that can move and players already drafted)."""

        pro = ctx.is_pro(user)
        _, _, row, snap, state = load(user, _gid(game_id))
        if not snap.settings.dtrade_v:
            return _env(pro, state, "not_available")
        return {**_env(pro, state), **view.draft_assets(snap, state), "roster_teams": home.league_rosters(snap, state, seedof(row, state))["teams"]}

    def _finish_response(pro, row, snap, state, dctx, em, made, completed, recap, seed):
        owners = state.owner_map()
        ev = Evaluator(snap, state)
        return {
            **_env(pro, state),
            "picks": [view.pick_row(snap, state, ev, owners, p) for p in made],
            "draft": view.draft_view(snap, state, dctx, seed, full=False, page_size=1, now=None if row.get("daily") else time.time())["draft"],
            "completed": completed, "recap": recap, "game": game_json(row, snap, state, pro),
        }

    def _already_picked(state):
        return JSONResponse(status_code=409, content={
            "ok": False, "reason": "already_picked", "pick_no": min(state.pick_index + 1, 10_000),
            "error": "That pick was already made. Your draft board has been refreshed."})

    def _run_draft_command(user, game_id, command, expect_pick_no=None):
        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        with _lock_for(gid):
            store, uid, row, snap, state = load(user, gid, write=True)
            if expect_pick_no is not None and state.status == "drafting" and expect_pick_no != state.pick_index + 1:
                return _already_picked(state)
            seed = seedof(row, state)
            state = heal_draft(store, uid, gid, snap, state, seed, bool(row.get("daily")))
            dctx = draft.DraftContext(snap, state)
            em = Emitter(state, snap)
            with ctx.compute() as ok:
                if not ok:
                    return busy()
                made = command(dctx, em, seed)
                recap = None
                if state.pick_index >= dctx.total and state.status == "drafting":
                    recap = finish_draft(em, snap, state, seed)
                elif not row.get("daily"):  # a Daily draft has no pick clock
                    draft.stamp_clock(dctx, em, time.time())  # the next pick of the user's is on the clock from now
            pending = commit(store, uid, gid, snap, state, em, checkpoint=recap is not None, defer=True)
            row = {**row, "status": state.status}
            out = _finish_response(pro, row, snap, state, dctx, em, made, recap is not None, recap, seed)
            pending.finish()
            return out

    @router.post("/games/{game_id}/draft/pick")
    @guarded
    def draft_pick(game_id: str, body: PickBody, user: dict[str, Any] = Depends(require_user)):
        return _run_draft_command(
            user, game_id, lambda dctx, em, seed: draft.user_pick(dctx, em, str(body.player_id), seed),
            expect_pick_no=body.pick_no,
        )

    @router.post("/games/{game_id}/draft/auto")
    @guarded
    def draft_auto(game_id: str, body: AutoBody | None = None, user: dict[str, Any] = Depends(require_user)):
        body = body or AutoBody()
        return _run_draft_command(user, game_id, lambda dctx, em, seed: draft.auto_for_user(dctx, em, seed, body.mode, body.once),
                                  expect_pick_no=body.pick_no)

    @router.put("/games/{game_id}/draft/auto-draft")
    @guarded
    def draft_auto_setting(game_id: str, body: AutoDraftBody, user: dict[str, Any] = Depends(require_user)):
        """Save the Auto draft switch (on/off and its mode) with the game; the same value twice changes nothing."""

        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        with _lock_for(gid):
            store, uid, row, snap, state = load(user, gid, write=True)
            em = Emitter(state, snap)
            draft.set_auto_draft(draft.DraftContext(snap, state), em, body.on, body.mode)
            if em.events:
                commit(store, uid, gid, snap, state, em)
            return {**_env(pro, state), "auto_draft": draft.auto_draft_view(state)}

    @router.put("/games/{game_id}/draft/queue")
    @guarded
    def draft_queue(game_id: str, body: QueueBody, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        with _lock_for(gid):
            store, uid, row, snap, state = load(user, gid, write=True)
            if state.status != "drafting":
                raise GameError("wrong_phase", "The draft is over.", phase=state.status)
            em = Emitter(state, snap)
            draft.set_queue(draft.DraftContext(snap, state), em, body.player_ids)
            commit(store, uid, gid, snap, state, em)
            return {**_env(pro, state), "queue": list(state.queue)}

    # --------------------------------------------------------------- players

    @router.get("/games/{game_id}/players")
    @guarded
    def get_players(
        game_id: str, q: str = "", pos: str = "", status: str = "", team: str = "", sort: str = "projection",
        page: int = 1, page_size: int = 25, user: dict[str, Any] = Depends(require_user),
    ):
        pro = ctx.is_pro(user)
        _, _, row, snap, state = load(user, _gid(game_id))
        pos = pos.upper()
        if pos and pos not in GAME_POSITIONS and pos not in FLEX_SLOTS:
            raise ValueError("pos must be one of QB, RB, WR, TE, K, DEF, FLEX, WRRB_FLEX, REC_FLEX, SUPER_FLEX.")
        if status not in ("", "available", "rostered", "mine", "injured", "bye", "block"):
            raise ValueError("status must be available, rostered, mine, injured, bye or block.")
        if sort not in view.SORTS:
            raise ValueError("sort must be one of: " + ", ".join(view.SORTS))
        body = _memo_view(state, ("players", q, pos, status, team, sort, page, page_size), lambda: view.players_page(
            snap, state, q=q, pos=pos, status=status, team=team, sort=sort, page=page, page_size=page_size, seed=seedof(row, state)))
        # Additive: the waiver claims queued this week (the same rows POST/DELETE /waivers answer with), so a client that was
        # closed and reopened still shows them. Read live, never from the memoised page; an older server simply lacks the key.
        return {**_env(pro, state), **body, "queued_claims": view.pending_claims(snap, state)}

    @router.get("/games/{game_id}/players/{pid}")
    @guarded
    def get_player(game_id: str, pid: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        _, _, row, snap, state = load(user, _gid(game_id))
        if pid not in snap.players:
            raise HTTPException(status_code=404, detail="Player not found.")
        return {**_env(pro, state), **_memo_view(state, ("player", pid), lambda: view.player_detail(snap, state, pid, seed=seedof(row, state)))}

    @router.get("/games/{game_id}/players/{pid}/history")
    @guarded
    def get_player_history(game_id: str, pid: str, user: dict[str, Any] = Depends(require_user)):
        """Where a player came from and every move since, folded from the event log (fetched when the History tab opens)."""
        pro = ctx.is_pro(user)
        store, uid, row, snap, state = load(user, _gid(game_id))
        root = snap.root
        if not any(pid in root.season_view(n).players for n in range(1, max(1, int(root.settings.seasons)) + 1)):
            raise HTTPException(status_code=404, detail="Player not found.")
        mine = [i for i in _ach(store, uid, _gid(game_id), snap, state).get("items", []) if i["unlocked"] and (i.get("player") or {}).get("id") == pid]
        return {**_env(pro, state), **_history(store, uid, _gid(game_id), row, "p", pid, lambda ev: story.player_view(root, ev, pid)), "achievements": mine}

    @router.get("/games/{game_id}/teams/{team_id}/history")
    @guarded
    def get_team_history(game_id: str, team_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        store, uid, row, snap, state = load(user, _gid(game_id))
        if team_id not in snap.tids:
            raise HTTPException(status_code=404, detail="Team not found.")
        extra = {}
        if team_id == snap.user_team.tid:
            extra["achievements"] = _ach(store, uid, _gid(game_id), snap, state)
        return {**_env(pro, state), **_history(store, uid, _gid(game_id), row, "t", team_id, lambda ev: hist.team_history(snap.root, ev, team_id)), **extra}

    @router.get("/games/{game_id}/teams/{team_id}")
    @guarded
    def get_team(game_id: str, team_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        _, _, row, snap, state = load(user, _gid(game_id))
        if team_id not in snap.tids:
            raise HTTPException(status_code=404, detail="Team not found.")
        return {**_env(pro, state), **_memo_view(state, ("team", team_id), lambda: home.team_detail(snap, state, team_id, seedof(row, state)))}

    # ------------------------------------------------------------------ home

    @router.get("/games/{game_id}/home")
    @guarded
    def get_home(game_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        store, uid, row, snap, state = load(user, _gid(game_id))
        if state.status not in ("in_season", "playoffs"):
            return {**_env(pro, state, "wrong_phase"),
                    "phase": {"drafting": "draft", "offseason": "offseason"}.get(state.status, "complete")}
        return {**_env(pro, state), **_memo_view(state, ("home",), lambda: home.home_view(snap, state, seedof(row, state))),
                "achievements": _ach(store, uid, _gid(game_id), snap, state)}

    # ---------------------------------------------------------------- lineup

    @router.get("/games/{game_id}/lineup")
    @guarded
    def get_lineup(game_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        _, _, row, snap, state = load(user, _gid(game_id))
        if state.status == "drafting":
            return {**_env(pro, state, "wrong_phase"), "phase": "draft"}
        return {**_env(pro, state), **_memo_view(state, ("lineup",), lambda: view.lineup_view(snap, state, seedof(row, state)))}

    def _mutate(user, game_id, action, *, checkpoint=False, respond=None, lineup=False):
        """Load, gate, run ``action(em, snap, state, row, seed)``, persist, reply. ``lineup``: the reply is the lineup page as it now stands."""

        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        with _lock_for(gid):
            store, uid, row, snap, state = load(user, gid, write=True)
            if view.paywalled(pro, state):
                return _premium(state)
            em = Emitter(state, snap)
            extra = action(em, snap, state, row, seedof(row, state))
            snap = em.snap  # a command that changed the game's rules hands back the updated snapshot
            pending = commit(store, uid, gid, snap, state, em, checkpoint=checkpoint, defer=True)
            shown = view.lineup_view(snap, state, seedof(row, state)) if lineup else respond(snap, state) if respond else {}
            out = {**_env(pro, state), **shown, **(extra or {}),
                   "delta": view.game_delta(snap, state)}
            pending.finish()
            return out

    @router.put("/games/{game_id}/lineup")
    @guarded
    def put_lineup(game_id: str, body: LineupBody, user: dict[str, Any] = Depends(require_user)):
        slots = [[s.slot, s.player_id] for s in body.slots]
        return _mutate(user, game_id, lambda em, *_: act.set_lineup(em, slots), lineup=True)

    @router.post("/games/{game_id}/lineup/auto")
    @guarded
    def auto_lineup(game_id: str, user: dict[str, Any] = Depends(require_user)):
        return _mutate(user, game_id, lambda em, *_: act.auto_lineup(em), lineup=True)

    @router.put("/games/{game_id}/auto-manage")
    @guarded
    def put_auto_manage(game_id: str, body: AutoManageBody, user: dict[str, Any] = Depends(require_user)):
        """The "Auto-manage my lineup" switch. It only changes the game's own state; a real league lineup is never touched."""

        return _mutate(user, game_id, lambda em, *_: act.set_auto_manage(em, body.on), lineup=True)

    @router.put("/games/{game_id}/backup")
    @guarded
    def put_backup(game_id: str, body: BackupBody, user: dict[str, Any] = Depends(require_user)):
        """Pick (or clear, with a null ``backup``) the bench player who fills in for one starter if he does not play. Autosub games only."""

        def run(em, snap, state, row, seed):
            for pid in (body.starter, body.backup):
                if pid and pid not in snap.players:
                    raise ValueError("Unknown player.")
            return autosub.set_backup(em, snap.user_team.tid, body.starter, body.backup or None)

        return _mutate(user, game_id, run, lineup=True)

    @router.put("/games/{game_id}/autosub")
    @guarded
    def put_autosub(game_id: str, body: AutoManageBody, user: dict[str, Any] = Depends(require_user)):
        """The "Autosub" switch of a solo game that has it (from its creation, or the Realism update). It counts from the next week that is played."""

        return _mutate(user, game_id, lambda em, *_: autosub.set_solo_switch(em, body.on), lineup=True)

    # ------------------------------------------------------ waivers and cuts

    @router.post("/games/{game_id}/waivers")
    @guarded
    def post_waiver(game_id: str, body: WaiverBody, user: dict[str, Any] = Depends(require_user)):
        def run(em, snap, state, row, seed):
            claim = act.queue_claim(em, body.add, body.drop, body.start_slot)
            return {"claim_id": claim["id"]}

        def resp(snap, state):
            return {"claims": view.pending_claims(snap, state)}

        out = _mutate(user, game_id, run, respond=resp)
        if isinstance(out, dict) and out.get("reason") == "":
            out["claim"] = next((c for c in out["claims"] if c["id"] == out["claim_id"]), None)
        return out

    @router.delete("/games/{game_id}/waivers/{claim_id}")
    @guarded
    def delete_waiver(game_id: str, claim_id: str, user: dict[str, Any] = Depends(require_user)):
        return _mutate(user, game_id, lambda em, *_: act.cancel_claim(em, claim_id),
                       respond=lambda snap, state: {"claims": view.pending_claims(snap, state)})

    @router.post("/games/{game_id}/cut")
    @guarded
    def post_cut(game_id: str, body: CutBody, user: dict[str, Any] = Depends(require_user)):
        def resp(snap, state):
            return {"roster": view.team_roster(snap, state, snap.user_team.tid)["players"]}

        return _mutate(user, game_id, lambda em, *_: act.cut_player(em, body.player_id), respond=resp)

    # ---------------------------------------------------------------- trades

    @router.post("/games/{game_id}/trades/preview")
    @guarded
    def trade_preview(game_id: str, body: TradeBody, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        _, _, row, snap, state = load(user, _gid(game_id))
        if view.paywalled(pro, state):
            return _premium(state)  # same gate as every other write: no free what-if engine after the free season
        desk = TradeDesk(Evaluator(snap, state), seedof(row, state))
        verdict = act.preview_trade(desk, body.partner, body.give, body.get)
        return {**_env(pro, state), "verdict": _verdict_json(snap, state, verdict, _your_lineup(snap, state, desk.ev, verdict, body)), "executed": False, "trade": None}

    def _your_lineup(snap, state, ev, verdict, body, offer_change=None):
        """What the offer (and a counter) does to YOUR weekly lineup: your side only, in points a week. An accepted trade has already moved
        the roster by the time the answer is built, so the send route passes the change it took before sending."""

        change = trade_lineup_change(snap, state, ev, body.give, body.get) if offer_change is None else offer_change
        out = {"offer": {"change": change}}
        if verdict.counter:
            out["counter"] = {"change": trade_lineup_change(snap, state, ev, verdict.counter["give"], verdict.counter["get"])}
        return out

    def _verdict_json(snap, state, verdict, your_lineup=None):
        out = verdict.to_dict()
        if verdict.counter:
            out["counter"] = {
                "give": view.players_for(snap, state, verdict.counter["give"]),
                "get": view.players_for(snap, state, verdict.counter["get"]),
            }
        if your_lineup:  # additive: an old client ignores it
            out["your_lineup"] = your_lineup["offer"]
            out["counter_lineup"] = your_lineup.get("counter")
        return out

    @router.post("/games/{game_id}/trades")
    @guarded
    def trade_send(game_id: str, body: TradeBody, user: dict[str, Any] = Depends(require_user)):
        holder: dict[str, Any] = {}

        def run(em, snap, state, row, seed):
            desk = TradeDesk(Evaluator(snap, state), seed)
            offer_change = trade_lineup_change(snap, state, desk.ev, body.give, body.get)  # taken on the roster you had when you sent it
            verdict, trade = act.send_trade(em, desk, body.partner, body.give, body.get)
            holder["verdict"], holder["trade"] = verdict, trade
            holder["lineup"] = _your_lineup(snap, state, desk.ev, verdict, body, offer_change)
            if trade is not None:
                _resume_rookie_draft(em, state, seed)
            return None

        def resp(snap, state):
            verdict, trade = holder["verdict"], holder["trade"]
            return {
                "verdict": _verdict_json(snap, state, verdict, holder["lineup"]), "executed": trade is not None, "trade": trade,
                "roster": view.team_roster(snap, state, snap.user_team.tid)["players"],
                "pending": {"roster_size": len(state.rosters[snap.user_team.tid]),
                            "roster_limit": snap.settings.roster_limit,
                            "cuts_needed": max(0, len(state.rosters[snap.user_team.tid]) - snap.settings.roster_limit),
                            "limit_blocks": not snap.settings.soft_limit},
            }

        return _mutate(user, game_id, run, respond=resp)

    def _resume_rookie_draft(em, state, seed) -> None:
        """Picks change hands mid-draft: the order follows ownership, so if the pick on
        the clock is now an AI team's, it (and any AI picks after it) resolve now."""

        off = state.offseason
        if state.status == "offseason" and off and off.get("stage") == "rookie_draft":
            dyn.run_ai_rookie_picks(em, seed)

    # ----------------------------------------------------------------- inbox

    @router.get("/games/{game_id}/inbox")
    @guarded
    def get_inbox(game_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        _, _, _, snap, state = load(user, _gid(game_id))
        return {**_env(pro, state), "items": view.inbox_view(snap, state)}

    @router.get("/games/{game_id}/notifications")
    @guarded
    def get_notifications(game_id: str, since: int = 0, user: dict[str, Any] = Depends(require_user)):
        """The bell: items derived from the recent event log (see game_notifications), newest first, capped."""

        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        store, uid, _, snap, state = load(user, gid)
        events = store.load_events(uid, gid, max(0, int(state.seq) - notif.EVENT_WINDOW))
        items = _ach(store, uid, gid, snap, state).get("items")
        stamps = store.event_stamps(uid, gid, max(0, int(state.seq) - notif.EVENT_WINDOW))
        return {**_env(pro, state), **notif.derive(snap, state, events, max(0, int(since)), achievements=items, stamps=stamps)}

    @router.post("/games/{game_id}/inbox/{item_id}/respond")
    @guarded
    def respond_inbox(game_id: str, item_id: str, body: RespondBody, user: dict[str, Any] = Depends(require_user)):
        holder: dict[str, Any] = {}

        def run(em, snap, state, row, seed):
            holder["trade"] = act.respond_offer(em, TradeDesk(Evaluator(snap, state), seed), item_id, body.action, body.make_room, body.make_room_to)
            if holder["trade"] is not None:
                _resume_rookie_draft(em, state, seed)

        def resp(snap, state):
            return {"executed": holder["trade"] is not None, "trade": holder["trade"],
                    "items": view.inbox_view(snap, state)}

        return _mutate(user, game_id, run, respond=resp)

    # ------------------------------------------------------- advance / revert

    @router.post("/games/{game_id}/advance")
    @guarded
    def post_advance(game_id: str, body: AdvanceBody | None = Body(default=None),
                     user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        want = body.week if body else None
        with _lock_for(gid):
            store, uid, row, snap, state = load(user, gid)
            if want is not None and want < state.week and str(want) in state.recaps:
                return {**_env(pro, state), "recap": ensure_rank_movement(state.recaps[str(want)], state), "also_played": [],
                        "replayed": True, "game": game_json(row, snap, state, pro),
                        "achievements": _ach(store, uid, gid, snap, state, weeks=(int(want), int(want)))}
            if want is not None and want < state.week and snap.settings.mid_season and str(want) not in state.recaps:
                raise GameError("week_mismatch", "That week was played in the real league before this game began.", current_week=state.week)
            if want is not None and want > state.week:
                raise GameError("week_mismatch", "That week has not started.", current_week=state.week)
            if view.paywalled(pro, state):
                return _premium(state)
            status_before, season_before = state.status, int(state.season_no)
            state = state.clone()
            em = Emitter(state, snap)
            with ctx.compute() as ok:
                if not ok:
                    return busy()
                recaps = advance(em, snap, state, seedof(row, state))
            pending = commit(store, uid, gid, snap, state, em, checkpoint=True, defer=True)
            funnel_events.weeks_played(ctx.on_event, uid, gid, int(recaps[-1]["week"]), status_before, state.status, season_before)
            _daily_finished(ctx, row, uid, gid, snap, state)
            snap = snap.view_for(state)  # the season may have ended into the offseason
            out = {**_env(pro, state), "recap": recaps[0], "also_played": recaps[1:], "replayed": False,
                   "game": game_json({**row, "status": state.status}, snap, state, pro),
                   "achievements": _ach(store, uid, gid, snap, state, new_events=em.events, read_log=True, weeks=(int(recaps[0]["week"]), int(recaps[-1]["week"])))}
            pending.finish()
            return out

    @router.get("/games/{game_id}/sim-to/options")
    @guarded
    def sim_to_options(game_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        _, _, _, snap, state = load(user, _gid(game_id))
        return {**_env(pro, state), "options": simto.options_for(snap, state)}

    @router.post("/games/{game_id}/sim-to")
    @guarded
    def post_sim_to(game_id: str, body: SimToBody, user: dict[str, Any] = Depends(require_user)):
        if body.target not in simto.TARGETS:
            raise ValueError("target must be one of: " + ", ".join(simto.TARGETS) + ".")
        if not 1 <= body.weeks <= simto.MAX_WEEKS:
            raise ValueError(f"weeks must be between 1 and {simto.MAX_WEEKS}.")
        stops = simto.Stops.parse(body.stops)
        """Play weeks in one request (see game_simto): the same Advance repeated, so the events are what that many
        Advances would write, one commit, one response. Stops early with a reason when you have something to decide."""
        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        with _lock_for(gid):
            store, uid, row, snap, state = load(user, gid)
            if view.paywalled(pro, state):
                return _premium(state)
            first_week = int(state.week)
            status_before, season_before = state.status, int(state.season_no)
            state = state.clone()
            em = Emitter(state, snap)
            with ctx.compute() as ok:
                if not ok:
                    return busy()
                result = simto.run(em, snap, state, seedof(row, state), target=body.target, weeks=body.weeks, auto_set=body.auto_set,
                                   force_first=body.force_first, stops=stops, pro=pro, paywalled_fn=lambda s: view.paywalled(pro, s))
            if result["weeks_played"] == 0 and not em.events:
                return {**_env(pro, state), **{k: result[k] for k in ("target", "weeks_played", "stopped", "from_seq", "to_seq")},
                        "summary": None, "recap": None, "game": game_json(row, snap, state, pro)}
            pending = commit(store, uid, gid, snap, state, em, checkpoint=True, defer=True)
            funnel_events.weeks_played(ctx.on_event, uid, gid, max(first_week, int(state.week) - 1), status_before, state.status, season_before)
            _daily_finished(ctx, row, uid, gid, snap, state)
            snap = snap.view_for(state)
            out = {**_env(pro, state), **result, "game": game_json({**row, "status": state.status}, snap, state, pro),
                   "achievements": _ach(store, uid, gid, snap, state, new_events=em.events, read_log=True, weeks=(first_week, max(first_week, int(state.week) - 1)))}
            pending.finish()
            return out

    @router.post("/games/{game_id}/undo-sim")
    @guarded
    def undo_sim(game_id: str, body: UndoSimBody, user: dict[str, Any] = Depends(require_user)):
        """Take back a 'Sim to...' (or any run of weeks): delete the events from ``from_seq``, which must be the start of an
        Advance (an ``advance`` event) the game has already played, and replay the rest. Same mechanism as revert-week,
        just back to an earlier week boundary."""
        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        with _lock_for(gid):
            store, uid, row, snap, state = load(user, gid)
            _no_replay(row)
            if view.paywalled(pro, state):
                return _premium(state)  # undo rewrites the log like any other write, so it is gated the same way
            if state.status == "drafting":
                raise GameError("wrong_phase", "Nothing to undo right now.", phase=state.status)
            if not 0 < body.from_seq <= state.seq:
                raise GameError("bad_seq", "That point is not in this game's history.")
            first = store.load_events(uid, gid, body.from_seq)[:1]
            if not first or first[0]["type"] not in ("advance", "lineup_set") or int(first[0]["seq"]) != body.from_seq:
                raise GameError("bad_seq", "You can only go back to the start of a week you simulated.")
            store.delete_checkpoints_after(uid, gid, body.from_seq)
            store.delete_events_from(uid, gid, body.from_seq)
            _ach_drop(uid, gid)
            state = store.load_state(uid, gid, snap)
            store.touch(uid, gid, status=state.status, week=state.week, event_count=state.seq)
            snap = snap.view_for(state)
            return {**_env(pro, state), "undone": True, "game": game_json({**row, "status": state.status}, snap, state, pro)}

    @router.get("/games/{game_id}/block")
    @guarded
    def get_block(game_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        _, _, row, snap, state = load(user, _gid(game_id))
        if state.status == "drafting" and snap.settings.block:
            return {**_env(pro, state, "wrong_phase"), "phase": "draft"}
        return {**_env(pro, state), **home.block_view(snap, state, seedof(row, state))}

    @router.put("/games/{game_id}/block")
    @guarded
    def put_block(game_id: str, body: BlockBody, user: dict[str, Any] = Depends(require_user)):
        """Put an asset on (or take it off) your trade block, optionally with the position you are looking for."""

        def run(em, snap, state, row, seed):
            blockmod.set_block(em, body.asset_id, body.on, body.looking_for)
            return home.block_view(snap, state, seed)

        return _mutate(user, game_id, run)

    @router.post("/games/{game_id}/realism-upgrade")
    @guarded
    def post_realism_upgrade(game_id: str, user: dict[str, Any] = Depends(require_user)):
        """The Realism update for a save made before newer rules: appends one ``realism_upgrade`` event that switches on every
        rule the game lacks, each from its boundary (see game_rules). Idempotent: a current game appends nothing."""

        def run(em, snap, state, row, seed):
            _no_replay(row)
            flags = act.upgrade_realism(em)
            info = rules_info(em.snap.unruled.settings, em.snap.settings, state.rules, state.status, state.view_no)
            return {"upgraded": bool(flags), "flags": sorted(flags), "settings": em.snap.settings.to_dict(), "rules": info}

        return _mutate(user, game_id, run)

    @router.post("/games/{game_id}/revert-week")
    @guarded
    def revert_week(game_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        with _lock_for(gid):
            store, uid, row, snap, state = load(user, gid)
            _no_replay(row)
            if state.status in ("drafting", "complete", "offseason"):
                raise GameError("wrong_phase", "Nothing to revert right now.", phase=state.status)
            if view.paywalled(pro, state):
                return _premium(state)
            reverted = state.seq - state.boundary_seq
            if reverted > 0:
                # A checkpoint past the boundary (a sim-to that stopped at once still writes a marker event and a checkpoint)
                # would describe events that are about to be deleted: drop it first, as undo-sim does.
                store.delete_checkpoints_after(uid, gid, state.boundary_seq)
                store.delete_events_from(uid, gid, state.boundary_seq)
                _ach_drop(uid, gid)
                state = store.load_state(uid, gid, snap)
                store.touch(uid, gid, status=state.status, week=state.week, event_count=state.seq)
                snap = snap.view_for(state)  # the rules in force are the ones the log has now (a reverted Realism update is gone)
            return {**_env(pro, state), "reverted": max(0, reverted), "game": game_json(row, snap, state, pro)}

    # ---------------------------------------------------- IR / taxi / picks

    @router.post("/games/{game_id}/roster/move")
    @guarded
    def roster_move(game_id: str, body: MoveBody, user: dict[str, Any] = Depends(require_user)):
        return _mutate(user, game_id, lambda em, *_: {"move": act.move_player(em, body.player_id, body.to, body.make_room, body.make_room_to)}, lineup=True)

    @router.get("/games/{game_id}/picks")
    @guarded
    def get_picks(game_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        _, _, _, snap, state = load(user, _gid(game_id))
        if not snap.settings.dynasty:
            return _env(pro, state, "not_dynasty")
        return {**_env(pro, state), **dview.picks_view(snap, state)}

    # --------------------------------------------------- dynasty offseason

    def _offseason_resp(pro, snap, state, row, **extra):
        snap = snap.view_for(state)
        return {**_env(pro, state), "game": game_json(row, snap, state, pro), "offseason": dview.offseason_view(snap, state), **extra}

    def _require_offseason(state):
        if state.status != "offseason":
            raise GameError("wrong_phase", "The offseason has not started.", phase=state.status)

    @router.get("/games/{game_id}/offseason")
    @guarded
    def get_offseason(game_id: str, pos: str = "", user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        _, _, row, snap, state = load(user, _gid(game_id))
        if not snap.settings.dynasty:
            return _env(pro, state, "not_dynasty")
        _require_offseason(state)
        return {**_env(pro, state), "game": game_json(row, snap, state, pro),
                "offseason": dview.offseason_view(snap, state, pos=pos.upper())}

    def _offseason_command(user, game_id, command):
        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        with _lock_for(gid):
            store, uid, row, snap, state = load(user, gid, write=True)
            _require_offseason(state)
            if view.paywalled(pro, state):
                return _premium(state)  # the offseason is Pro: same gate as every other write
            em = Emitter(state, snap)
            with ctx.compute() as ok:
                if not ok:
                    return busy()
                made = command(em, snap, state, seedof(row, state))
            commit(store, uid, gid, snap, state, em, checkpoint=True)
            row = {**row, "status": state.status}
            return _offseason_resp(pro, snap, state, row, made=made or [])

    @router.post("/games/{game_id}/offseason/rookie-draft/start")
    @guarded
    def rookie_draft_start(game_id: str, user: dict[str, Any] = Depends(require_user)):
        def run(em, snap, state, seed):
            dyn.start_rookie_draft(em)
            return dyn.run_ai_rookie_picks(em, seed)

        return _offseason_command(user, game_id, run)

    @router.post("/games/{game_id}/offseason/rookie-draft/pick")
    @guarded
    def rookie_draft_pick(game_id: str, body: PickBody, user: dict[str, Any] = Depends(require_user)):
        return _offseason_command(user, game_id, lambda em, snap, state, seed: dyn.user_rookie_pick(em, str(body.player_id), seed))

    @router.post("/games/{game_id}/offseason/rookie-draft/auto")
    @guarded
    def rookie_draft_auto(game_id: str, user: dict[str, Any] = Depends(require_user)):
        return _offseason_command(user, game_id, lambda em, snap, state, seed: dyn.auto_rookie_draft(em, seed))

    @router.post("/games/{game_id}/offseason/start-season")
    @guarded
    def offseason_start_season(game_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        with _lock_for(gid):
            store, uid, row, snap, state = load(user, gid, write=True)
            _require_offseason(state)
            if view.paywalled(pro, state):
                return _premium(state)
            em = Emitter(state, snap)
            with ctx.compute() as ok:
                if not ok:
                    return busy()
                dyn.start_next_season(em, seedof(row, state))
            commit(store, uid, gid, snap, state, em, checkpoint=True)
            return {**_env(pro, state), "game": game_json({**row, "status": state.status}, snap, state, pro)}

    @router.get("/games/{game_id}/dynasty")
    @guarded
    def get_dynasty(game_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        store, uid, row, snap, state = load(user, _gid(game_id))
        if not snap.settings.dynasty:
            return _env(pro, state, "not_dynasty")
        return {**_env(pro, state), "dynasty": dview.summary_view(snap, state), "game": game_json(row, snap, state, pro),
                "achievements": _ach(store, uid, _gid(game_id), snap, state)}

    # --------------------------------------------------------- league / result

    @router.get("/games/{game_id}/league")
    @guarded
    def get_league(game_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        _, _, _, snap, state = load(user, _gid(game_id))
        if state.status == "drafting":
            return {**_env(pro, state, "wrong_phase"), "phase": "draft"}
        return {**_env(pro, state), **_memo_view(state, ("league",), lambda: view.league_view(snap, state))}

    @router.get("/games/{game_id}/wrapped")
    @guarded
    def get_wrapped(game_id: str, user: dict[str, Any] = Depends(require_user)):
        """Season Wrapped: the card deck (complete season) or the "so far" deck (in progress). Pro cards are locked server-side."""
        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        store, uid, row, snap, state = load(user, gid)
        if state.status == "drafting" or snap.settings.dynasty:
            return {**_env(pro, state, "wrong_phase")}
        result = store.get_result(uid, gid) if state.status == "complete" else None
        if result is not None and not result_fits_state(result, snap, state):
            result = None
        events = store.load_events(uid, gid, 0)
        return {**_env(pro, state), "wrapped": build_wrapped(snap, state, events, result, is_pro=pro)}

    @router.get("/games/{game_id}/watch-report")
    @guarded
    def get_watch_report(game_id: str, user: dict[str, Any] = Depends(require_user)):
        """The Draft & Watch report card (draft then vs now, best pick, bust and why, standing, three what-ifs) for a finished watch game."""
        pro = ctx.is_pro(user)
        store, uid, row, snap, state = load(user, _gid(game_id))
        if not snap.settings.watch_v:
            return {**_env(pro, state, "not_watch")}
        if state.status != "complete":
            return {**_env(pro, state, "not_complete")}
        events = store.load_events(uid, _gid(game_id), 0)
        return {**_env(pro, state), "report": build_watch_report(snap, state, events)}

    @router.get("/games/{game_id}/league/rosters")
    @guarded
    def get_league_rosters(game_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        _, _, row, snap, state = load(user, _gid(game_id))
        if state.status == "drafting":
            return {**_env(pro, state, "wrong_phase"), "phase": "draft"}
        return {**_env(pro, state), **_memo_view(state, ("league_rosters",), lambda: home.league_rosters(snap, state, seedof(row, state)))}

    @router.get("/games/{game_id}/result")
    @guarded
    def get_result(game_id: str, user: dict[str, Any] = Depends(require_user)):
        pro = ctx.is_pro(user)
        gid = _gid(game_id)
        with _lock_for(gid):
            store, uid, row, snap, state = load(user, gid)
            if state.status != "complete":
                return {**_env(pro, state, "not_complete"), "game": game_json(row, snap, state, pro)}
            if snap.settings.dynasty:
                summary = dview.summary_view(snap, state)
                last = state.seasons[-1] if state.seasons else None
                result = {
                    "engine_version": GAME_ENGINE_VERSION, "seed": int(row["seed"]), "mode": "dynasty", "dynasty": summary,
                    "champion": last["champion"] if last else None, "final_standings": last["standings"] if last else [],
                    "grade": None, "decisions_that_mattered": [], "review": None, "weeks": [],
                }
                _attach_trade_roundups(store, uid, gid, snap, state, summary)
                return {**_env(pro, state), "result": result, "game": game_json(row, snap, state, pro),
                        "achievements": _ach(store, uid, gid, snap, state)}
            result = store.get_result(uid, gid)
            if result is not None and not result_fits_state(result, snap, state):
                result = None  # left from a season that was undone and played again: build it from the log as it is now
            if result is None:
                with ctx.compute() as ok:
                    if not ok:
                        return busy()
                    events = store.load_events(uid, gid, 0)
                    try:
                        result = build_result(snap, seedof(row, state), events, state)
                        if row.get("daily"):
                            result = {**result, "seed": None}  # a Daily Season's seed is shared and secret
                        json.dumps(result, allow_nan=False)  # fail here, not inside the storage call
                    except (SimStoreError, GameConflict):
                        raise
                    except Exception:  # noqa: BLE001 - reported with a specific reason below
                        _log.exception("sim result build failed game=%s", gid)
                        return {**_env(pro, state, "result_build_failed"),
                                "message": "We could not grade this season. Your game is saved; try again shortly.",
                                "game": game_json(row, snap, state, pro)}
                try:
                    store.save_result(uid, gid, result, (result.get("grade") or {}).get("letter"))
                except SimStoreError:
                    # The grade is computed; serve it now and recompute next time rather than fail.
                    _log.warning("sim result could not be saved game=%s", gid, exc_info=True)
            if "review" not in result:
                # Stored before the Season in Review existed: add it now (read-only, no replays).
                try:
                    events = store.load_events(uid, gid, 0)
                    result = {**result, "review": build_review(snap, events, state, _draft_for_review(snap, events, state))}
                    store.save_result(uid, gid, result, (result.get("grade") or {}).get("letter"))
                except Exception:  # noqa: BLE001 - the grade still ships without it
                    _log.warning("sim review backfill failed game=%s", gid, exc_info=True)
            if "decisions_version" not in result:
                # Stored when "decisions that mattered" replayed the whole league (other teams' luck was credited to the move): measure
                # them again as what your own team would have done. Cheap (no replay). The stored grade letter and score stay exactly
                # as they were; anything that fails serves the stored result.
                try:
                    events = store.load_events(uid, gid, 0)
                    fresh = {**result, "decisions_that_mattered": all_decisions(snap, events, state)[:MAX_DECISIONS],
                             "decisions_version": DECISIONS_VERSION}
                    json.dumps(fresh, allow_nan=False)
                    store.save_result(uid, gid, fresh, (fresh.get("grade") or {}).get("letter"))
                    result = fresh
                except Exception:  # noqa: BLE001 - the stored decisions still ship
                    _log.warning("sim decisions backfill failed game=%s", gid, exc_info=True)
            letter = (result.get("grade") or {}).get("letter")
            return {**_env(pro, state), "result": result, "game": game_json(
                {**row, "grade_letter": letter}, snap, state, pro), "achievements": _ach(store, uid, gid, snap, state)}

    return new_lobby_game


def _role_json(players, role) -> dict[str, Any] | None:
    if role is None or role.kind == "exempt":
        return None
    covering = players[role.covering].name if role.covering else None
    label = {"fill_in": f"Starting while {covering} is out", "backup": "Backup"}.get(role.kind)
    return {"kind": role.kind, "label": label, "covering": role.covering or None, "covering_name": covering}


def add_preview_route(router: APIRouter, ctx: GameApiCtx) -> None:
    """Signed-out browse: projections only, no state, no storage."""

    @router.get("/preview/players")
    def preview_players(
        q: str = "", pos: str = "", sort: str = "projection", page: int = 1, page_size: int = 25,
        scoring: str = "ppr", ids: str = "",
    ):
        if scoring not in SCORING_NAMES:
            raise HTTPException(status_code=422, detail="scoring must be one of: " + ", ".join(SCORING_NAMES))
        pos = pos.upper()
        if pos and pos not in POSITIONS:
            raise HTTPException(status_code=422, detail="pos must be one of QB, RB, WR, TE, K.")
        if sort not in ("projection", "value", "adp", "age", "name"):  # "value" is accepted for old clients and now means projection
            raise HTTPException(status_code=422, detail="sort must be projection, value, adp, age or name.")
        with ctx.compute() as ok:
            if not ok:
                return JSONResponse(
                    status_code=503, headers={"Retry-After": "5"},
                    content={"ok": False, "code": "server_busy", "reason": "sim_busy", "error": "The simulator is busy."})
            try:
                pool = _pool_for(ctx.inputs, SCORING_PRESETS[scoring])
                players = finalize_pool(pool.rows, GameSettings.parse({"scoring": scoring}))
            except SimInputsError as exc:
                return {"ok": True, "reason": exc.code, "players": [], "total": 0, "page": 1, "page_size": 0, "scoring": scoring}
        needle = q.strip().lower()
        wanted = {i for i in ids.split(",") if i.strip()}  # a few known players by id (a saved draft list), at most 60
        if len(wanted) > 60:
            raise HTTPException(status_code=422, detail="ids must name at most 60 players.")
        rows = [p for p in players.values() if (not pos or p.pos == pos) and (not needle or needle in p.name.lower()) and (not wanted or p.pid in wanted)]
        # Team roles (what new games use): one fill-in per injured starter, other backups at their baseline.
        roles = week_one_roles(players, scheme=default_model().role_scheme)
        shown = {
            pid: round(tr_soft_ceiling(p.mean * (r.mult if (r := roles.get(pid)) else 1.0) + (r.add if r else 0.0), PROJ_CEIL.get(p.pos)), 1)
            for pid, p in players.items()
        }
        keys = {
            "projection": lambda p: (-shown[p.pid], p.pid), "value": lambda p: (-shown[p.pid], p.pid),
            "adp": lambda p: (p.adp, p.pid), "age": lambda p: (p.age, p.pid), "name": lambda p: (p.name.lower(), p.pid),
        }
        rows.sort(key=keys[sort])
        page_size = max(1, min(view.PAGE_MAX, page_size))
        page = max(1, page)
        chunk = rows[(page - 1) * page_size: page * page_size]
        return {
            "ok": True, "reason": "", "scoring": scoring, "total": len(rows), "page": page, "page_size": page_size,
            "players": [{
                "id": p.pid, "headshot_id": headshot_id(p.pid), "name": p.name, "pos": p.pos, "team": p.nfl_team,
                "age": p.age, "projection": shown[p.pid], "if_starts": p.mean,
                "role": _role_json(players, roles.get(p.pid)), "floor": round(max(0.0, p.mean - 0.8 * p.sd), 1),
                "ceiling": round(p.mean + 0.8 * p.sd, 1), "adp": p.adp,
                "bye_week": pool.bye_weeks.get(p.nfl_team) or None,
            } for p in chunk],
        }


__all__ = ["GameApiCtx", "add_routes", "add_preview_route", "clear_pool_cache", "UPSELL_GAME"]


def _attach_trade_roundups(store, uid, gid, snap, state, summary) -> None:
    """Dynasty year-by-year: each season gets its trade round-up, read from the stored event log (nothing new is stored).
    A failure leaves the summary as it was."""

    try:
        years = summary.get("by_year") or []
        if not years:
            return
        events = store.load_events(uid, gid, 0)
        blocks = build_trade_roundups(
            snap, events, [o["id"] for o in state.offers], current_season=state.season_no,
            season_over=state.status in ("complete", "offseason"), known_seasons=[y["season_no"] for y in years])
        for y in years:
            y["trade_roundup"] = blocks.get(int(y["season_no"])) or untracked(int(y["season_no"]))
    except Exception:  # noqa: BLE001 - the dynasty summary ships without it
        _log.warning("sim trade round-up failed game=%s", gid, exc_info=True)


def _draft_for_review(snap, events, state):
    """The draft recap the grade used (event payload when present, else rebuilt from state)."""

    found = next((e["payload"]["recap"] for e in events if e["type"] in ("draft_complete", "league_start", "midseason_start")), None)
    return found if found is not None else _draft_from_state(snap, state)


def age_refusal(backend: Any, uid: str, body: Mapping[str, Any] | None) -> dict[str, Any] | None:
    """The refusal reply from the one age gate (``age_check.gate``), or None when the person may go on."""

    decision = age_check.gate(backend, uid, body)
    return None if decision.allowed else lobby.reply(decision.reason, message=decision.message)


def add_lobby_routes(
    router: APIRouter, *, require_user: Callable[..., dict[str, Any]], is_pro: Callable[[dict[str, Any]], bool],
    free_season_used: Callable[[dict[str, Any]], bool], backend_factory: Callable[[], lobby.LobbyBackend] | None = None,
    new_game: Callable[..., dict[str, Any]] | None = None, friend_enabled: Callable[[], bool] | None = None,
    league_backend_factory: Callable[[], Any] | None = None, game_store: Callable[[dict[str, Any]], Any] | None = None,
    now: Callable[[], datetime] | None = None,
) -> None:
    """``/v1/sim/lobbies*`` (modules/sim/lobby.py holds the rules and storage). Without a ``backend_factory`` (no service role
    configured) every endpoint answers ``sim_storage_unavailable``. With ``friend_enabled`` (SIM_FRIEND_SHARED_ENABLED) a started
    lobby becomes one shared league (modules/sim/friend_league.py); without it nothing here changes."""

    friend_on = friend_enabled or friend_league.enabled
    clock = now or (lambda: datetime.now(timezone.utc))

    def leagues() -> LeagueStore:
        if league_backend_factory is None:
            raise SimStoreError("Supabase tables are not set up yet.")
        return LeagueStore(league_backend_factory())

    def hosting_leagues() -> LeagueStore | None:
        """The league store when started leagues can be told from finished ones (the shared engine is on), else None."""

        return leagues() if friend_on() and league_backend_factory is not None else None

    def hosting_left(s: lobby.LobbyStore, uid: str, pro: bool) -> int:
        try:
            return s.hosting_left(uid, pro, hosting_leagues())
        except SimStoreError:  # the league tables are down: count every started lobby, the answer before this rule
            return s.hosting_left(uid, pro, None)

    def lost_race(s: lobby.LobbyStore, lobby_id: str, uid: str, pro: bool) -> bool:
        try:
            return s.lost_hosting_race(lobby_id, uid, pro, hosting_leagues())
        except SimStoreError:
            return s.lost_hosting_race(lobby_id, uid, pro, None)

    def view_of(row: dict[str, Any], members: list[dict[str, Any]], uid: str, loaded: dict[str, Any] | None = None) -> dict[str, Any]:
        out = lobby.lobby_view(row, members, uid)
        if not friend_on():
            return out
        return friend_league.decorate(out, row, members, uid, leagues() if league_backend_factory is not None else None, loaded)

    def store() -> lobby.LobbyStore:
        if backend_factory is None:
            raise SimStoreError("Supabase tables are not set up yet.")
        return lobby.LobbyStore(backend_factory())

    def guarded(fn: Callable[..., Any]) -> Callable[..., Any]:
        import functools

        @functools.wraps(fn)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            try:
                return fn(*args, **kwargs)
            except SimStoreError as exc:
                raise_if_busy(exc)
                return lobby.reply("sim_storage_unavailable")
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from None

        return wrapper

    def one(s: lobby.LobbyStore, code: str, uid: str) -> dict[str, Any] | None:
        row = s.by_code(code)
        return None if row is None else view_of(row, s.members([str(row["id"])])[str(row["id"])], uid)

    @router.get("/lobbies/options")
    @guarded
    def lobby_options(user: dict[str, Any] = Depends(require_user)):
        pro = bool(is_pro(user))
        used = False if pro else bool(free_season_used(user))
        uid = str(user.get("id") or "")
        try:
            left = hosting_left(store(), uid, pro)  # a person at the limit is told here, before they fill in a form
        except SimStoreError:
            left = 1  # the options never needed the lobby tables: a create that cannot be counted is not refused here (the create itself says so)
        return {"ok": True, "reason": "", "is_premium": pro, "free_season_used": used,
                "can_create": (pro or not used) and left > 0, "upsell": None if pro or not used else lobby.UPSELL_HOST,
                **({"why_not": "lobby_limit_reached", "message": lobby.limit_message(pro)} if (pro or not used) and left <= 0 else {}),
                "week_hours": [{"hours": h, "label": lobby.WEEK_LABELS[h], "season_days": lobby.season_days(h)} for h in lobby.WEEK_HOURS],
                "default_week_hours": lobby.DEFAULT_WEEK_HOURS, "team_counts": list(TEAM_COUNTS), "default_teams": lobby.DEFAULT_TEAMS,
                "name_max": lobby.NAME_MAX, "team_name_max": lobby.TEAM_NAME_MAX,
                **({"friend_settings": friend_settings.options()} if friend_on() else {})}

    @router.get("/lobbies/mine")
    @guarded
    def my_lobbies(user: dict[str, Any] = Depends(require_user)):
        uid, s = str(user.get("id") or ""), store()
        ids = [str(m["lobby_id"]) for m in s.memberships(uid)]
        if friend_on() and league_backend_factory is not None:
            try:  # somebody who took over an open seat of a started friend league is in the league, not in its lobby
                ids += [str(m["league_id"]) for m in leagues().memberships(uid) if str(m["league_id"]) not in ids]
            except SimStoreError:
                pass
        rows = [r for r in s.by_ids(ids) if r.get("real_season") is None]  # a real NFL league is listed by its own routes (real_league_api.py), under its own code
        mem = s.members([str(r["id"]) for r in rows])
        loaded = None
        if friend_on() and league_backend_factory is not None:
            try:  # two reads for every started league together, so the page costs the same for one league as for eight
                loaded = friend_league.preload(leagues(), rows)
            except SimStoreError:
                loaded = None
        views = [view_of(r, mem[str(r["id"])], uid, loaded) for r in rows]
        return lobby.reply(lobbies=[v for v in views if not v.get("left")])  # a started shared league you left is no longer yours

    @router.get("/lobbies")
    @guarded
    def public_lobbies(week_hours: int = 0, user: dict[str, Any] = Depends(require_user)):
        if week_hours and week_hours not in lobby.WEEK_HOURS:
            raise ValueError("week_hours must be 24, 48 or 72.")
        uid, s = str(user.get("id") or ""), store()
        rows = s.public_open(week_hours or None)
        # A public league the caller already sits in stays listed after it starts (the list is also where they find it).
        listed = {str(r["id"]) for r in rows}
        rows += [
            r for r in s.by_ids([str(m["lobby_id"]) for m in s.memberships(uid)])
            if r["visibility"] == "public" and str(r["id"]) not in listed and (not week_hours or int(r["week_hours"]) == week_hours)
        ]
        mem = s.members([str(r["id"]) for r in rows])
        views = [view_of(r, mem[str(r["id"])], uid) for r in rows]
        return lobby.reply(lobbies=[v for v in views if (v["seats_open"] > 0 and not v["started"]) or v["is_member"]])

    @router.post("/lobbies")
    @guarded
    def create_lobby(body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        raw = dict(body or {})
        uid = str(user.get("id") or "")
        if (refused := age_refusal(store().b, uid, raw)) is not None:  # before anything about the lobby is read or stored
            return refused
        name = clean_name(raw.get("name"), lobby.NAME_MAX)
        if not name:
            raise ValueError("name is required.")
        visibility = raw.get("visibility", "invite")
        if visibility not in lobby.VISIBILITIES:
            raise ValueError("visibility must be invite or public.")
        hours = raw.get("week_hours", lobby.DEFAULT_WEEK_HOURS)
        if isinstance(hours, bool) or hours not in lobby.WEEK_HOURS:
            raise ValueError("week_hours must be 24, 48 or 72.")
        teams = raw.get("teams", lobby.DEFAULT_TEAMS)
        if isinstance(teams, bool) or teams not in TEAM_COUNTS:
            raise ValueError("teams must be one of: " + ", ".join(str(t) for t in TEAM_COUNTS))
        team_name = clean_name(raw.get("team_name"), lobby.TEAM_NAME_MAX, default="Your Team", field="team_name")
        host_settings = start_rules = None
        if friend_on():  # the host's league settings, checked by the same GameSettings.parse a solo season uses
            try:
                host_settings = friend_league.parse_create(raw, teams)
            except friend_settings.SettingNotAvailable as exc:
                return lobby.reply("setting_not_available", message=exc.reason, fields=exc.fields)
            start_rules = friend_league.parse_create_draft(raw, teams, host_settings, clock())  # the draft choice, in the same call
        elif "draft" in raw:
            return lobby.reply("setting_not_available", message="Draft choices are not available yet.", fields=["draft"])
        if friend_on() and (ignored := friend_league.unhandled_create_keys(raw)):  # rules are set after the league is made: say so, never answer ok and drop them
            return lobby.reply("setting_not_available", message="Set those rules after you create the league, in its settings.", fields=ignored)
        pro = bool(is_pro(user))
        if not pro and free_season_used(user):
            return lobby.reply("premium_required", is_premium=False, upsell=lobby.UPSELL_HOST)
        s = store()
        if hosting_left(s, uid, pro) <= 0:
            return lobby.reply("lobby_limit_reached", is_premium=pro, upsell=None if pro else lobby.UPSELL_HOST, message=lobby.limit_message(pro))
        row = s.create(uid, name=name, visibility=visibility, week_hours=hours, teams=teams, team_name=team_name, settings=host_settings, rules=start_rules)
        if friend_on():
            crest_slots.settle(s, str(row["id"]))  # the commissioner's own crest slot is decided now and kept
        if lost_race(s, str(row["id"]), uid, pro):  # two creates at once both passed the count: the later one gives way
            s.delete_lobby(str(row["id"]))
            return lobby.reply("lobby_limit_reached", is_premium=pro, upsell=None if pro else lobby.UPSELL_HOST, message=lobby.limit_message(pro))
        return lobby.reply(lobby=one(s, row["code"], uid), is_premium=pro)

    @router.get("/lobbies/{code}")
    @guarded
    def get_lobby(code: str, user: dict[str, Any] = Depends(require_user)):
        clean = lobby.normalize_code(code)
        found = one(store(), clean, str(user.get("id") or "")) if clean else None
        return lobby.reply(lobby=found) if found else lobby.reply("lobby_not_found")

    @router.get("/lobbies/preview/{code}")
    @guarded
    def preview_lobby(code: str):
        """The signed-out invite card: league name, the commissioner's team name, seats and timing, nothing private (lobby.invite_view).
        No sign-in, no writes, a few reads (the lobby, its seats, and the two lists of hidden names). The server rate limits it per address
        (services/mobile_api_service.py, scope ``invite``) so codes cannot be guessed at speed; a wrong code and a closed lobby answer alike."""

        clean = lobby.normalize_code(code)
        s = store()
        row = s.by_code(clean) if clean else None
        if row is None:
            return {"ok": False, "reason": "lobby_not_found", "invite": dict(lobby.INVITE_NOT_FOUND)}
        members = s.members([str(row["id"])])[str(row["id"])]
        hidden: set[tuple[str, str]] = set()
        if league_backend_factory is not None:
            try:
                from modules.sim.daily_store import DailyStore

                ls = leagues()
                hidden |= {(str(m["user_id"]), str(m["team_name"])) for m in ls.hidden_members()}
                hidden |= {(str(a["user_id"]), str(a["team_name"])) for a in DailyStore(ls.b).hidden_attempts()}
            except SimStoreError:
                pass  # storage for reports not set up: nothing is flagged
        open_now = 0 if friend_on() else None  # None: friends leagues are off, the card carries no seats or rules
        if open_now is not None and row.get("started_at") and friend_on() and friend_league.is_shared(row) and league_backend_factory is not None:
            try:
                open_now = friend_commissioner.open_seat_count(leagues(), row)
            except SimStoreError:
                pass  # the league tables are down: the card shows no open team rather than a wrong one
        invite = lobby.invite_view(row, members, frozenset(hidden), open_now)
        if invite["status"] == "not_found":
            return {"ok": False, "reason": "lobby_not_found", "invite": invite}
        return {"ok": True, "reason": "", "invite": invite}

    @router.post("/lobbies/{code}/join")
    @guarded
    def join_lobby(code: str, body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        uid, s = str(user.get("id") or ""), store()
        clean = lobby.normalize_code(code)
        row = s.by_code(clean) if clean else None
        if row is None:
            return lobby.reply("lobby_not_found")
        lid = str(row["id"])
        existing = s.members([lid])[lid]
        if row.get("started_at") and friend_on() and friend_league.is_shared(row):
            # A started friend league: the only way in is an open seat the commissioner made (friend_commissioner.take_open_seat).
            lg = leagues()
            if not any(str(m["user_id"]) == uid and m.get("status", "active") not in GONE for m in lg.members([lid])[lid]):  # people already in are never sent away
                if (refused := age_refusal(s.b, uid, body)) is not None:
                    return refused
                if friend_commissioner.lobby_removed(row, uid):  # removed before the start: an opened team is not theirs to take either
                    return {**friend_commissioner.say("removed_from_league"), "lobby": view_of(row, existing, uid)}
            taken = friend_commissioner.take_open_seat(lg, row, uid, body, clock())
            taken["lobby"] = view_of(s.by_code(clean) or row, s.members([lid])[lid], uid)
            return taken
        if any(str(m["user_id"]) == uid for m in existing):
            return lobby.reply("already_joined", lobby=view_of(row, existing, uid))
        if (refused := age_refusal(s.b, uid, body)) is not None:  # under 13 is always refused; no answer yet asks a client that can answer
            return refused
        if friend_commissioner.lobby_removed(row, uid):  # the commissioner removed this person: the same words a running league uses
            return {**friend_commissioner.say("removed_from_league"), "lobby": view_of(row, existing, uid)}
        if row.get("started_at"):
            return lobby.reply("lobby_started", lobby=view_of(row, existing, uid))
        if len(existing) >= int(row["teams"]):
            return lobby.reply("lobby_full", lobby=view_of(row, existing, uid))
        asked = clean_name((body or {}).get("team_name"), lobby.TEAM_NAME_MAX, field="team_name")
        used = {name_key(m["team_name"]) for m in existing}
        if asked and name_key(asked) in used:  # a name somebody in this lobby already has (capitals and extra spaces do not count)
            return lobby.reply("team_name_taken", message=TEAM_NAME_TAKEN, lobby=view_of(row, existing, uid))
        team_name = asked or free_variant("Your Team", used, lobby.TEAM_NAME_MAX)  # the default is never refused: the next free "Your Team 2" is
        try:
            s.add_member(lid, uid, team_name)
        except SimStoreError:
            fresh = s.by_code(clean)  # a shared lobby's seats freeze at the start: a join that lost that race is "started", not an outage
            now_in = s.members([lid])[lid]
            if any(str(m["user_id"]) == uid for m in now_in):  # a double tap: the other one got the seat
                return lobby.reply("already_joined", lobby=view_of(fresh or row, now_in, uid))
            if fresh is not None and fresh.get("started_at"):
                return lobby.reply("lobby_started", lobby=view_of(fresh, now_in, uid))
            if len(now_in) >= int(row["teams"]):  # the database's own seat rule: the last seat went to somebody else
                return lobby.reply("lobby_full", lobby=view_of(row, now_in, uid))
            raise
        after = s.members([lid])[lid]
        for _ in range(5):  # normally one look; more only when several people took the same name at the same moment
            kept = lobby.seated(after, int(row["teams"]))
            if not any(str(m["user_id"]) == uid for m in kept):  # lost a race for the last seat: give it back
                s.remove_member(lid, uid)
                return lobby.reply("lobby_full", lobby=view_of(row, kept, uid))
            name = lobby.name_for(kept, uid, "Your Team")
            if name == team_name:
                break
            if asked:  # two joins with one name at once: the earlier keeps it
                s.remove_member(lid, uid)
                return lobby.reply("team_name_taken", message=TEAM_NAME_TAKEN, lobby=view_of(row, [m for m in kept if str(m["user_id"]) != uid], uid))
            team_name = name
            s.set_member_name(lid, uid, team_name)
            after = s.members([lid])[lid]
        after = lobby.seated(after, int(row["teams"]))
        if friend_on():
            crest_slots.settle(s, lid)  # this person's crest slot is decided now and kept: nobody joining or leaving later moves it
        if league_backend_factory is not None:
            from modules.sim import league_alerts  # SIM_ALERTS_ENABLED: tell the commissioner (after the write, never raises)

            if league_alerts.enabled():
                try:
                    league_alerts.after_join(leagues(), row, uid, team_name, clock())
                except Exception:  # noqa: BLE001 - a seat is never undone by an alert
                    logging.getLogger(__name__).exception("join alert failed")
        return lobby.reply(lobby=view_of(row, after, uid))

    @router.post("/lobbies/{code}/leave")
    @guarded
    def leave_lobby(code: str, user: dict[str, Any] = Depends(require_user)):
        uid, s = str(user.get("id") or ""), store()
        clean = lobby.normalize_code(code)
        row = s.by_code(clean) if clean else None
        if row is None:
            return lobby.reply("lobby_not_found")
        if row.get("started_at") and friend_league.is_shared(row):  # after the start: an AI GM takes the seat, the league goes on
            return friend_league.leave_started(leagues(), str(row["id"]), uid, clock()) if friend_on() else lobby.reply("friend_leagues_unavailable")
        if str(row["host_user_id"]) == uid:
            return lobby.reply("host_cannot_leave")
        if row.get("started_at"):
            return lobby.reply("lobby_started")
        s.remove_member(str(row["id"]), uid)
        if friend_on() and (fresh := s.by_code(clean)) is not None and friend_league.is_shared(fresh) and fresh.get("started_at"):
            return friend_league.leave_started(leagues(), str(row["id"]), uid, clock())  # the start landed while this left: leave the league too
        return lobby.reply()

    @router.delete("/lobbies/{code}")
    @guarded
    def delete_lobby(code: str, user: dict[str, Any] = Depends(require_user)):
        uid, s = str(user.get("id") or ""), store()
        clean = lobby.normalize_code(code)
        row = s.by_code(clean) if clean else None
        if row is None:
            return lobby.reply("lobby_not_found")
        if str(row["host_user_id"]) != uid:
            return lobby.reply("not_host")
        if row.get("started_at") and friend_league.is_shared(row):
            return lobby.reply("lobby_started")  # the league is shared now: it is left, never deleted from under the others
        s.delete_lobby(str(row["id"]))
        return lobby.reply()

    _game_locks: dict[str, threading.Lock] = {}
    _game_locks_guard = threading.Lock()

    def _member_lock(key: str) -> threading.Lock:
        with _game_locks_guard:
            return _game_locks.setdefault(key, threading.Lock())

    def ensure_game(s: lobby.LobbyStore, row: dict[str, Any], user: dict[str, Any]) -> dict[str, Any]:
        """The caller's own save of the started league: reuse it when linked, else create and link it. The per-seat
        lock plus the re-read keeps a double tap from making two saves."""

        uid, lid = str(user.get("id") or ""), str(row["id"])
        with _member_lock(f"{lid}:{uid}"):
            members = s.members([lid])[lid]
            seat = next((i for i, m in enumerate(members) if str(m["user_id"]) == uid), None)
            if seat is None:
                return lobby.reply("not_member")
            if members[seat].get("game_id"):
                return lobby.reply(lobby=view_of(row, members, uid))
            if new_game is None:
                raise SimStoreError("Sim games are not available.")
            made = new_game(user, seed=int(row["seed"]), teams=int(row["teams"]), user_slot=seat + 1,
                            team_name=str(members[seat]["team_name"]),
                            claim_free_season=str(row["host_user_id"]) == uid)
            if made.get("reason"):
                return lobby.reply(made["reason"], is_premium=is_pro(user),
                                   upsell=lobby.UPSELL_HOST if made["reason"] == "premium_required" else None)
            s.set_member_game(lid, uid, made["game_id"])
            return lobby.reply(lobby=view_of(row, s.members([lid])[lid], uid))

    @router.post("/lobbies/{code}/start")
    @guarded
    def start_lobby(code: str, body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        """Host only. Locks the lobby, fixes its seed and builds the host's save (empty seats are AI GMs). Idempotent:
        a repeat call, or a retry after a failed first save, returns the started lobby without a second league."""

        uid, s = str(user.get("id") or ""), store()
        clean = lobby.normalize_code(code)
        row = s.by_code(clean) if clean else None
        if row is None:
            return lobby.reply("lobby_not_found")
        if str(row["host_user_id"]) != uid:
            return lobby.reply("not_host")
        lid = str(row["id"])
        members = s.members([lid])[lid]
        if friend_league.is_shared(row) and not friend_on():
            return lobby.reply("friend_leagues_unavailable")
        if friend_on() and (friend_league.is_shared(row) or not row.get("started_at")):
            if game_store is None:
                raise SimStoreError("Sim games are not available.")
            pro = bool(is_pro(user))
            out = friend_league.start(s, leagues(), row, uid, pro=pro, game_store=game_store(user), now=clock(), time_zone=body.get("time_zone") if isinstance(body, dict) else None)  # the commissioner's device zone (optional: an old build sends none)
            if out.get("reason"):
                extra = {k: out[k] for k in ("is_premium", "upsell") if k in out}
                return lobby.reply(out["reason"], lobby=view_of(row, members, uid), **extra)
            return lobby.reply(lobby=view_of(out["row"], s.members([lid])[lid], uid))
        if not row.get("started_at"):
            if len(members) < lobby.MIN_START_MEMBERS:
                return lobby.reply("not_enough_members", lobby=view_of(row, members, uid))
            if s.claim_start(lid, secrets.randbits(62)):
                row = s.by_code(clean) or row
            else:  # a parallel call won the flip: fall through as the repeat
                row = s.by_code(clean) or row
        return ensure_game(s, row, user)

    @router.post("/lobbies/{code}/enter")
    @guarded
    def enter_lobby(code: str, user: dict[str, Any] = Depends(require_user)):
        """A member of a started lobby gets (or re-opens) their own save of its league."""

        uid, s = str(user.get("id") or ""), store()
        clean = lobby.normalize_code(code)
        row = s.by_code(clean) if clean else None
        if row is None:
            return lobby.reply("lobby_not_found")
        if not row.get("started_at"):
            return lobby.reply("lobby_not_started")
        if friend_league.is_shared(row):  # one shared league: nothing to build, the lobby view carries its league id
            if not friend_on():
                return lobby.reply("friend_leagues_unavailable")
            members = s.members([str(row["id"])])[str(row["id"])]
            view = view_of(row, members, uid)
            return lobby.reply(lobby=view) if view["is_member"] else lobby.reply("not_member")
        return ensure_game(s, row, user)

    @router.post("/lobbies/{code}/settings")
    @guarded
    def edit_lobby_settings(code: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        """Host only, until the lobby starts. Body: any of ``settings`` (the host choices), ``teams``, ``week_hours``; only what is sent changes."""

        if not friend_on():
            return {"ok": False, "reason": "friend_leagues_unavailable"}
        uid, s = str(user.get("id") or ""), store()
        clean = lobby.normalize_code(code)
        row = s.by_code(clean) if clean else None
        if row is None:
            return lobby.reply("lobby_not_found")
        try:
            out = friend_league.edit_settings(s, leagues(), row, uid, body, clock())
        except friend_settings.SettingNotAvailable as exc:
            return lobby.reply("setting_not_available", message=exc.reason, fields=exc.fields)
        fresh = out.pop("row", None) or row
        return {**out, "lobby": view_of(fresh, s.members([str(fresh["id"])])[str(fresh["id"])], uid)}


    # ---- the commissioner's tools before the start (modules/sim/friend_commissioner.py owns every one of them; the page is the running league's own)

    def lobby_tool(code: str, user: dict[str, Any], call: Callable[[lobby.LobbyStore, LeagueStore, str, str], dict[str, Any]]) -> dict[str, Any]:
        if not friend_on():
            return friend_commissioner.say("friend_leagues_unavailable")
        uid, s = str(user.get("id") or ""), store()
        clean = lobby.normalize_code(code)
        row = s.by_code(clean) if clean else None
        if row is None:
            return friend_commissioner.say("lobby_not_found")
        return call(s, leagues(), str(row["id"]), uid)

    @router.get("/lobbies/{code}/commissioner")
    @guarded
    def lobby_commissioner_block(code: str, user: dict[str, Any] = Depends(require_user)):
        """The same ``commissioner`` block a running league sends (``stage`` is ``lobby``), for a member of a lobby that has not started."""

        if not friend_on():
            return friend_commissioner.say("friend_leagues_unavailable")
        uid, s = str(user.get("id") or ""), store()
        clean = lobby.normalize_code(code)
        row = s.by_code(clean) if clean else None
        members = s.members([str(row["id"])])[str(row["id"])] if row is not None else []
        if row is None or not any(str(m["user_id"]) == uid for m in members):
            return friend_commissioner.say("lobby_not_found")
        if row.get("started_at"):
            return friend_commissioner.say("lobby_started")
        return lobby.reply(commissioner=friend_commissioner.lobby_block(row, members, uid, clock()), name=str(row["name"]), code=str(row["code"]))

    @router.post("/lobbies/{code}/commissioner/rename")
    @guarded
    def lobby_commissioner_rename(code: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return lobby_tool(code, user, lambda s, lg, lid, uid: friend_commissioner.lobby_rename(s, lg, lid, uid, body, clock()))

    @router.post("/lobbies/{code}/commissioner/visibility")
    @guarded
    def lobby_commissioner_visibility(code: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return lobby_tool(code, user, lambda s, lg, lid, uid: friend_commissioner.lobby_visibility(s, lg, lid, uid, body, clock()))

    @router.post("/lobbies/{code}/commissioner/game-time")
    @guarded
    def lobby_commissioner_game_time(code: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return lobby_tool(code, user, lambda s, lg, lid, uid: friend_commissioner.lobby_game_time(s, lg, lid, uid, body, clock()))

    @router.post("/lobbies/{code}/commissioner/new-code")
    @guarded
    def lobby_commissioner_new_code(code: str, user: dict[str, Any] = Depends(require_user)):
        return lobby_tool(code, user, lambda s, lg, lid, uid: friend_commissioner.lobby_new_code(s, lg, lid, uid, clock()))

    @router.post("/lobbies/{code}/commissioner/teams/{team_id}/remove")
    @guarded
    def lobby_commissioner_remove(code: str, team_id: str, user: dict[str, Any] = Depends(require_user)):
        return lobby_tool(code, user, lambda s, lg, lid, uid: friend_commissioner.lobby_remove(s, lg, lid, uid, team_id, clock()))

    @router.post("/lobbies/{code}/commissioner/teams/{team_id}/invite-back")
    @guarded
    def lobby_commissioner_invite_back(code: str, team_id: str, user: dict[str, Any] = Depends(require_user)):
        return lobby_tool(code, user, lambda s, lg, lid, uid: friend_commissioner.lobby_invite_back(s, lg, lid, uid, team_id, clock()))

    @router.post("/lobbies/{code}/commissioner/teams/{team_id}/make-commissioner")
    @guarded
    def lobby_commissioner_transfer(code: str, team_id: str, user: dict[str, Any] = Depends(require_user)):
        return lobby_tool(code, user, lambda s, lg, lid, uid: friend_commissioner.lobby_transfer(s, lg, lid, uid, team_id, clock()))

    @router.post("/lobbies/{code}/team-name")
    @guarded
    def lobby_team_name(code: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        """Any person in a lobby that has not started changes their own team name."""

        return lobby_tool(code, user, lambda s, lg, lid, uid: friend_commissioner.lobby_team_name(s, lid, uid, body))

    @router.get("/lobbies/{code}/draft-queue")
    @guarded
    def read_lobby_draft_queue(code: str, user: dict[str, Any] = Depends(require_user)):
        """The caller's own saved queue (``pids``), so the page can show the list they saved. Members only."""

        if not friend_on():
            return {"ok": False, "reason": "friend_leagues_unavailable"}
        s = store()
        clean = lobby.normalize_code(code)
        row = s.by_code(clean) if clean else None
        if row is None:
            return lobby.reply("lobby_not_found")
        return friend_league.read_queue(s, row, str(user.get("id") or ""))

    @router.post("/lobbies/{code}/draft-queue")
    @guarded
    def lobby_draft_queue(code: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        """A member's saved draft queue for the shared draft (``pids``: up to 60 player ids). Before the start only."""

        if not friend_on():
            return {"ok": False, "reason": "friend_leagues_unavailable"}
        s = store()
        clean = lobby.normalize_code(code)
        row = s.by_code(clean) if clean else None
        if row is None:
            return lobby.reply("lobby_not_found")
        return friend_league.set_queue(s, row, str(user.get("id") or ""), body.get("pids"))
