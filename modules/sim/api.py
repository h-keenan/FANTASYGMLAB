"""``/v1/sim/*`` router, mounted only when ``SIM_ENABLED`` is on.

The router never imports the real service (no circular import, no reach into
real internals). The service hands it four callables through ``SimApiDeps``:
the auth dependency, a server-side Pro check, a Sleeper-username lookup and a
per-user storage backend factory. Pro gating follows the other Pro endpoints:
Free callers get HTTP 200 with ``reason: "premium_required"`` and an upsell,
and no sim work runs for them.
"""

from __future__ import annotations

import os
import secrets
import threading
import time
import uuid
from contextlib import contextmanager
from datetime import datetime, timezone
from dataclasses import dataclass
from typing import Any, Callable, Mapping

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel

from modules.sim.analysis import run_world
from modules.sim.forecast import build_forecast
from modules.sim import backend as sim_backend
from modules.sim import friend_league
from modules.sim import friends
from modules.sim import game_api
from modules.sim import real_league_api, real_week
from modules.sim import usernames
from modules.sim import league_alerts
from modules.sim import league_core
from modules.sim import daily_core
from modules.sim import daily_play
from modules.sim.daily_api import add_daily_routes
from modules.sim.daily_store import DailyStore, RoutedGameStore, ServiceRoleDailyBackend
from modules.sim.game_store import GameStore
from modules.sim import gauntlet_rules
from modules.sim.league_api import add_league_routes
from modules.sim.league_store import ServiceRoleLeagueBackend
from modules.sim.version import ENGINE_VERSION
from modules.sim.inputs import MODES, RealSimInputs, SimInputs
from modules.sim.personas import PERSONAS
from modules.sim.store import (
    MAX_WORLDS_PER_USER,
    SimBackend,
    SimStore,
    SimStoreError,
    public_world,
)
from modules.sim.types import POSTURES, SimInputsError, Strategy

ENV_FLAG = "SIM_ENABLED"
MAX_CONCURRENT_COMPUTE = 2
_COMPUTE = threading.BoundedSemaphore(MAX_CONCURRENT_COMPUTE)
_COMPUTE_WAIT_SECONDS = 3.0
FORECAST_TTL_SECONDS = 600.0
_FORECAST_CACHE_MAX = 64
_FORECAST_CACHE: dict[tuple[str, str, str], tuple[float, dict[str, Any]]] = {}
_FORECAST_LOCK = threading.Lock()

UPSELL = {
    "title": "See your season forecast",
    "body": (
        "Season Forecast is a Pro feature in your GM Plan: one tap shows your playoff odds, projected "
        "record and finish, title odds, and the moves and games that swing your season. "
        "Start your free trial to unlock it."
    ),
}


class _Flight:
    __slots__ = ("done", "result", "error")

    def __init__(self) -> None:
        self.done = threading.Event()
        self.result: Any = None
        self.error: BaseException | None = None


_FLIGHTS: dict[tuple[str, str, str], _Flight] = {}
FLIGHT_WAIT_SECONDS = 90.0


def _single_flight(key: tuple[str, str, str], compute: Callable[[], Any]) -> Any:
    """Cache + single-flight per key: concurrent callers (double tap, two tabs)
    share one computation instead of each burning the CPU. Only a successful
    forecast is cached; a busy or not-ready answer is shared with the callers
    that were waiting on it but retried fresh afterwards."""

    now = time.monotonic()
    with _FORECAST_LOCK:
        hit = _FORECAST_CACHE.get(key)
        if hit and now - hit[0] < FORECAST_TTL_SECONDS:
            return hit[1]
        flight = _FLIGHTS.get(key)
        leader = flight is None
        if leader:
            flight = _FLIGHTS[key] = _Flight()
    if not leader:
        if not flight.done.wait(FLIGHT_WAIT_SECONDS):
            return _busy()
        if flight.error is not None:
            raise flight.error
        return flight.result
    try:
        flight.result = compute()
        body = flight.result
        if isinstance(body, dict) and body.get("forecast"):
            with _FORECAST_LOCK:
                if len(_FORECAST_CACHE) >= _FORECAST_CACHE_MAX:
                    _FORECAST_CACHE.pop(min(_FORECAST_CACHE, key=lambda k: _FORECAST_CACHE[k][0]), None)
                _FORECAST_CACHE[key] = (time.monotonic(), body)
        return flight.result
    except BaseException as exc:
        flight.error = exc
        raise
    finally:
        with _FORECAST_LOCK:
            _FLIGHTS.pop(key, None)
        flight.done.set()


@contextmanager
def _compute_slot():
    """The sim's own bounded compute pool as a context manager: yields False
    (caller answers 503 server_busy) when it stays full."""

    acquired = _COMPUTE.acquire(timeout=_COMPUTE_WAIT_SECONDS)
    try:
        yield acquired
    finally:
        if acquired:
            _COMPUTE.release()


def sim_enabled(environ: Mapping[str, str] | None = None) -> bool:
    value = (environ if environ is not None else os.environ).get(ENV_FLAG, "")
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


class PlanUnverified(Exception):
    """The caller's plan could not be read (a failed profile lookup). Never a
    verdict: it must neither show the Free paywall nor unlock Pro."""


PLAN_UNVERIFIED_MESSAGE = "We couldn't verify your plan just now. Your game is safe. Try again in a moment."


def plan_unverified_response() -> dict[str, Any]:
    return {"ok": True, "reason": "plan_unverified", "message": PLAN_UNVERIFIED_MESSAGE,
            "is_premium": None, "upsell": None, "preview": None}


@dataclass
class SimApiDeps:
    require_user: Callable[..., dict[str, Any]]
    is_pro: Callable[[dict[str, Any]], bool]
    sleeper_username: Callable[[dict[str, Any]], str]
    # Supabase project config (the service's own getter); used to build the
    # per-user sim_* backend unless ``backend_for`` overrides it (tests).
    supabase_config: Callable[[], dict] | None = None
    backend_for: Callable[[dict[str, Any]], SimBackend] | None = None
    inputs: SimInputs | None = None
    # The league's ONE shared playoff-odds row for a roster (the service's
    # function; Season Forecast shows exactly what GM Plan shows):
    # (league_id, roster_id, lens) -> row or None when odds are not ready.
    shared_odds: Callable[[str, str, str], dict[str, Any] | None] | None = None
    # Practice-season funnel emitter (user_id, game_id, action, week, once_key); the service injects it.
    on_event: Callable[..., Any] | None = None
    # The roster the rest of the app already resolved for this account in this
    # league ((user, league_id) -> roster_id or ""; never raises). Preferred over
    # re-matching the profile's global Sleeper username, which a second linked
    # username overwrites.
    resolve_roster_id: Callable[[dict[str, Any], str], str] | None = None
    # Exception ``is_pro`` raises when the plan could not be read (not a Free verdict).
    plan_unverified_exc: type[Exception] | None = None
    # Friend lobbies read other people's rows, so they use the service role: the service hands over {"url", "service_role_key"}
    # (never read here: this package imports no real config module). ``lobby_backend`` overrides it (tests).
    lobby_service_role: Callable[[], dict] | None = None
    lobby_backend: Callable[[], Any] | None = None
    # SIM_ALERTS_ENABLED: the service hands over a function that takes the alerts list's extra rows from the sim (it never imports the sim).
    register_alert_source: Callable[[Callable[..., Any]], None] | None = None
    # Shared leagues (SIM_LEAGUES_ENABLED, default off) use the same service role. ``league_backend`` overrides it (tests).
    league_backend: Callable[[], Any] | None = None
    leagues_enabled: Callable[[], bool] | None = None
    friend_shared_enabled: Callable[[], bool] | None = None  # SIM_FRIEND_SHARED_ENABLED (tests override it)
    league_now: Callable[[], Any] | None = None  # the clock the league routes read (tests)
    # The Daily Season (SIM_DAILY_ENABLED, default off) uses the same service role. ``daily_backend`` overrides it (tests).
    daily_backend: Callable[[], Any] | None = None
    daily_enabled: Callable[[], bool] | None = None
    daily_now: Callable[[], Any] | None = None  # the clock the daily routes read (tests)
    seed_source: Callable[[], int] | None = None  # the day's secret seed (tests pin it; production draws a random one)


class CreateWorldRequest(BaseModel):
    league_id: str
    mode: str = "remaining"
    roster_id: str = ""
    strategy: dict[str, Any] | None = None


class StrategyRequest(BaseModel):
    strategy: dict[str, Any]


def _reason(reason: str, **extra: Any) -> dict[str, Any]:
    return {"ok": True, "reason": reason, "is_premium": True, "upsell": None, **extra}


def _premium_required() -> dict[str, Any]:
    return {"ok": True, "reason": "premium_required", "is_premium": False, "upsell": UPSELL}


def _busy() -> JSONResponse:
    return JSONResponse(
        status_code=503,
        content={"ok": False, "code": "server_busy", "reason": "sim_busy",
                 "error": "The simulator is busy. Try again in a moment."},
        headers={"Retry-After": "5"},
    )


def _world_id(raw: str) -> str:
    try:
        return str(uuid.UUID(raw))
    except ValueError:
        raise HTTPException(status_code=404, detail="World not found.") from None


def _parse_strategy(raw: Mapping[str, Any] | None) -> Strategy:
    try:
        return Strategy.from_dict(raw)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from None


def build_router(deps: SimApiDeps) -> APIRouter:
    router = APIRouter(prefix="/v1/sim", tags=["sim"])
    inputs = deps.inputs or RealSimInputs()

    def store_for(user: dict[str, Any]) -> SimStore:
        if deps.backend_for is not None:
            return SimStore(deps.backend_for(user))
        config = deps.supabase_config() if deps.supabase_config else {}
        return SimStore(sim_backend.backend_for(config, str(user.get("_access_token") or "")))

    def unavailable() -> dict[str, Any]:
        return _reason("sim_storage_unavailable")

    daily_on = (deps.daily_enabled or daily_core.daily_enabled)()

    def daily_backend():
        if deps.daily_backend is not None:
            return deps.daily_backend()
        config = deps.lobby_service_role() if deps.lobby_service_role else {}
        if not config.get("url") or not config.get("service_role_key"):
            raise SimStoreError("Supabase tables are not set up yet.")
        return ServiceRoleDailyBackend(str(config["url"]), str(config["service_role_key"]))

    def game_store_for(user: dict[str, Any]) -> GameStore:
        if deps.backend_for is not None:
            primary = GameStore(deps.backend_for(user))
        else:
            config = deps.supabase_config() if deps.supabase_config else {}
            primary = GameStore(sim_backend.backend_for(config, str(user.get("_access_token") or "")))
        if not daily_on:
            return primary  # flag off: nothing about the games changes
        return RoutedGameStore(primary, lambda: DailyStore(daily_backend()).game_store())  # type: ignore[return-value]

    # The interactive GM game (/v1/sim/games*, /v1/sim/preview/players).
    game_ctx = game_api.GameApiCtx(
        require_user=deps.require_user, is_pro=deps.is_pro, store_for=game_store_for,
        inputs=inputs, compute=_compute_slot, sleeper_username=deps.sleeper_username,
        on_event=deps.on_event,
    )
    def daily_ctx() -> daily_play.DailyCtx:
        extra = {"seed_source": deps.seed_source} if deps.seed_source else {}
        return daily_play.DailyCtx(
            store=DailyStore(daily_backend()), pool_loader=lambda settings: game_api._pool_for(inputs, settings.scoring_settings),
            compute=_compute_slot, on_event=deps.on_event, **({"now": deps.daily_now} if deps.daily_now else {}), **extra)

    if daily_on:
        game_ctx.on_daily_finish = lambda uid, gid, snap, state: daily_play.finish_hook(daily_ctx())(uid, gid, snap, state)
    new_lobby_game = game_api.add_routes(router, game_ctx)
    if daily_on:
        add_daily_routes(router, require_user=deps.require_user, ctx_factory=daily_ctx)
    game_api.add_preview_route(router, game_ctx)

    def lobby_free_season_used(user: dict[str, Any]) -> bool:
        try:
            return game_store_for(user).free_season_claim(str(user.get("id") or "")) is not None
        except SimStoreError:
            return False  # storage trouble reads as "not yet", like the game options

    def lobby_backend():
        if deps.lobby_backend is not None:
            return deps.lobby_backend()
        config = deps.lobby_service_role() if deps.lobby_service_role else {}
        if not config.get("url") or not config.get("service_role_key"):
            raise SimStoreError("Supabase tables are not set up yet.")
        return sim_backend.ServiceRoleLobbyBackend(str(config["url"]), str(config["service_role_key"]))

    def league_backend():
        if deps.league_backend is not None:
            return deps.league_backend()
        config = deps.lobby_service_role() if deps.lobby_service_role else {}
        if not config.get("url") or not config.get("service_role_key"):
            raise SimStoreError("Supabase tables are not set up yet.")
        return ServiceRoleLeagueBackend(str(config["url"]), str(config["service_role_key"]))

    friend_on = deps.friend_shared_enabled or friend_league.enabled
    if deps.register_alert_source is not None and league_alerts.enabled():
        deps.register_alert_source(league_alerts.alert_source(league_backend, deps.league_now))
    game_api.add_lobby_routes(router, require_user=deps.require_user, is_pro=deps.is_pro,
                              free_season_used=lobby_free_season_used, backend_factory=lobby_backend,
                              new_game=new_lobby_game, friend_enabled=friend_on, league_backend_factory=league_backend,
                              game_store=game_store_for, inputs=inputs, **({"now": deps.league_now} if deps.league_now else {}))

    # Friends leagues are not on this server yet. The app and the website ask about every invite link (and for the options) and expect
    # this plain "not available" answer, not a bare 404 that reads as a lost connection. The real routes replace this one.
    @router.api_route("/friend-leagues", methods=["GET", "POST"])
    @router.api_route("/friend-leagues/{rest:path}", methods=["GET", "POST", "DELETE"])
    def friend_leagues_unavailable(rest: str = ""):
        return {"ok": False, "reason": "friend_leagues_unavailable"}

    # The league routes also serve friend leagues (SIM_FRIEND_SHARED_ENABLED): a friend league is only ever shown to its members.
    # Real NFL leagues (REAL_LEAGUES_ENABLED, modules/sim/real_league_api.py): every route answers 404 while the flag is off.
    real_league_api.add_real_league_routes(router, require_user=deps.require_user, is_pro=deps.is_pro, free_season_used=lobby_free_season_used,
                                           backend_factory=lobby_backend, league_backend_factory=league_backend, game_store=game_store_for,
                                           **({"now": deps.league_now} if deps.league_now else {}))
    real_on = real_week.real_enabled
    if (deps.leagues_enabled or league_core.leagues_enabled)() or friend_on() or gauntlet_rules.enabled() or friends.enabled() or usernames.enabled() or real_on():
        add_league_routes(router, ranked_enabled=deps.leagues_enabled or league_core.leagues_enabled, require_user=deps.require_user, backend_factory=league_backend, friend_enabled=lambda: friend_on() or real_on(),
                          lobby_backend_factory=lobby_backend, is_pro=deps.is_pro, **({"now": deps.league_now} if deps.league_now else {}))

    @router.get("/forecast")
    def get_forecast(league_id: str = "", roster_id: str = "", user: dict[str, Any] = Depends(deps.require_user)):
        """One-tap rest-of-season forecast for a real league: no strategy, no setup, no storage.

        Free callers get the standard ``premium_required`` envelope and no sim work runs."""

        if not deps.is_pro(user):
            return _premium_required()
        league_id = league_id.strip()
        if not league_id or len(league_id) > 64:
            raise HTTPException(status_code=422, detail="league_id is required.")
        cache_key = (str(user.get("id") or ""), league_id, roster_id)
        return _single_flight(cache_key, lambda: _compute_forecast(league_id, roster_id, user))

    def _compute_forecast(league_id: str, roster_id: str, user: dict[str, Any]):
        with _compute_slot() as acquired:
            if not acquired:
                return _busy()
            known_id = ""
            if not roster_id and deps.resolve_roster_id is not None:
                try:
                    known_id = str(deps.resolve_roster_id(user, league_id) or "")
                except Exception:  # the shared resolver is a preference, never a new way to fail
                    known_id = ""
            try:
                try:
                    snapshot = inputs.league_snapshot(
                        league_id, mode="remaining", username=deps.sleeper_username(user),
                        roster_id=roster_id or known_id,
                    )
                except SimInputsError as exc:
                    if not (known_id and exc.code == "team_not_found"):
                        raise
                    snapshot = inputs.league_snapshot(
                        league_id, mode="remaining", username=deps.sleeper_username(user), roster_id=""
                    )
            except SimInputsError as exc:
                return _reason(exc.code)
            shared = deps.shared_odds(league_id, snapshot.user_team.tid, "Dynasty") if deps.shared_odds else None
            if not shared:
                return _reason("odds_unavailable")
            forecast = build_forecast(snapshot, shared)
        return _reason(
            "", forecast=forecast, notes=list(snapshot.notes), mode=snapshot.mode,
            as_of=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        )

    @router.get("/status")
    def get_status(user: dict[str, Any] = Depends(deps.require_user)) -> dict[str, Any]:
        if not deps.is_pro(user):
            return _premium_required()
        # Probe storage so the client can tell "tables missing / Supabase down"
        # (sim_storage_unavailable) from a working sim, instead of opening the
        # setup page and failing on the first run.
        try:
            store_for(user).list_worlds(str(user.get("id") or ""))
        except SimStoreError:
            return {**unavailable(), "enabled": True}
        return {
            **_reason(""),
            "enabled": True,
            "engine_version": ENGINE_VERSION,
            "modes": list(MODES),
            "max_worlds": MAX_WORLDS_PER_USER,
            "strategy_options": {
                "posture": {"values": list(POSTURES), "default": "balanced"},
                "trade_aggressiveness": {"min": 0.0, "max": 1.0, "default": 0.5},
                "waiver_aggressiveness": {"min": 0.0, "max": 1.0, "default": 0.5},
                "lineup_auto_set": {"default": True},
                "protected_player_ids": {"max": 50, "default": []},
            },
            "personas": [
                {"id": p.pid, "label": p.label, "blurb": p.blurb} for p in PERSONAS.values()
            ],
        }

    @router.post("/worlds")
    def create_world(body: CreateWorldRequest, user: dict[str, Any] = Depends(deps.require_user)):
        if not deps.is_pro(user):
            return _premium_required()
        if body.mode not in MODES:
            raise HTTPException(status_code=422, detail="mode must be one of: " + ", ".join(MODES))
        league_id = body.league_id.strip()
        if not league_id or len(league_id) > 64:
            raise HTTPException(status_code=422, detail="league_id is required.")
        strategy = _parse_strategy(body.strategy)
        user_id = str(user.get("id") or "")
        store = store_for(user)
        try:
            if store.count_worlds(user_id) >= MAX_WORLDS_PER_USER:
                return _reason("world_limit_reached", max_worlds=MAX_WORLDS_PER_USER)
        except SimStoreError:
            return unavailable()
        if not _COMPUTE.acquire(timeout=_COMPUTE_WAIT_SECONDS):
            return _busy()
        try:
            try:
                snapshot = inputs.league_snapshot(
                    league_id, mode=body.mode, username=deps.sleeper_username(user), roster_id=body.roster_id
                )
            except SimInputsError as exc:
                return _reason(exc.code)
        finally:
            _COMPUTE.release()
        unknown = [p for p in strategy.protected_player_ids if p not in snapshot.user_team.roster]
        if unknown:
            raise HTTPException(status_code=422, detail="protected_player_ids must be on your roster.")
        try:
            world = store.create_world(
                user_id, league_id=league_id, snapshot=snapshot, strategy=strategy, seed=secrets.randbits(62)
            )
        except SimStoreError:
            return unavailable()
        return _reason(
            "", world=public_world(world), notes=list(snapshot.notes),
            team={"team_id": snapshot.user_team.tid, "name": snapshot.user_team.name},
        )

    @router.get("/worlds")
    def list_worlds(user: dict[str, Any] = Depends(deps.require_user)):
        if not deps.is_pro(user):
            return _premium_required()
        try:
            rows = store_for(user).list_worlds(str(user.get("id") or ""))
        except SimStoreError:
            return unavailable()
        return _reason("", worlds=[public_world(r) for r in rows], max_worlds=MAX_WORLDS_PER_USER)

    @router.get("/worlds/{world_id}")
    def get_world(world_id: str, user: dict[str, Any] = Depends(deps.require_user)):
        if not deps.is_pro(user):
            return _premium_required()
        wid = _world_id(world_id)
        try:
            row = store_for(user).get_world(str(user.get("id") or ""), wid)
        except SimStoreError:
            return unavailable()
        if row is None:
            raise HTTPException(status_code=404, detail="World not found.")
        return _reason("", world=public_world(row))

    @router.put("/worlds/{world_id}/strategy")
    def put_strategy(world_id: str, body: StrategyRequest, user: dict[str, Any] = Depends(deps.require_user)):
        if not deps.is_pro(user):
            return _premium_required()
        wid = _world_id(world_id)
        strategy = _parse_strategy(body.strategy)
        user_id = str(user.get("id") or "")
        store = store_for(user)
        try:
            if store.get_world(user_id, wid) is None:
                raise HTTPException(status_code=404, detail="World not found.")
            snapshot = store.get_snapshot(user_id, wid)
            if snapshot is not None:
                unknown = [p for p in strategy.protected_player_ids if p not in snapshot.user_team.roster]
                if unknown:
                    raise HTTPException(status_code=422, detail="protected_player_ids must be on your roster.")
            store.set_strategy(user_id, wid, strategy)
            row = store.get_world(user_id, wid)
        except SimStoreError:
            return unavailable()
        return _reason("", world=public_world(row or {}))

    @router.post("/worlds/{world_id}/run")
    def run(world_id: str, user: dict[str, Any] = Depends(deps.require_user)):
        if not deps.is_pro(user):
            return _premium_required()
        wid = _world_id(world_id)
        user_id = str(user.get("id") or "")
        store = store_for(user)
        try:
            row = store.get_world(user_id, wid)
            if row is None:
                raise HTTPException(status_code=404, detail="World not found.")
            if row.get("status") == "simulated":
                existing = store.get_result(user_id, wid)
                if existing is not None:
                    return _reason("", world=public_world(row), result=existing)
            snapshot = store.get_snapshot(user_id, wid)
        except SimStoreError:
            return unavailable()
        if snapshot is None:
            raise HTTPException(status_code=404, detail="World snapshot not found.")
        strategy = _parse_strategy(row.get("strategy"))
        if not _COMPUTE.acquire(timeout=_COMPUTE_WAIT_SECONDS):
            return _busy()
        try:
            result = run_world(snapshot, strategy, int(row["seed"]))
        finally:
            _COMPUTE.release()
        try:
            store.save_result(user_id, wid, result)
            row = store.get_world(user_id, wid) or row
        except SimStoreError:
            return unavailable()
        return _reason("", world=public_world(row), result=result)

    @router.get("/worlds/{world_id}/result")
    def get_result(world_id: str, user: dict[str, Any] = Depends(deps.require_user)):
        if not deps.is_pro(user):
            return _premium_required()
        wid = _world_id(world_id)
        user_id = str(user.get("id") or "")
        try:
            store = store_for(user)
            row = store.get_world(user_id, wid)
            if row is None:
                raise HTTPException(status_code=404, detail="World not found.")
            result = store.get_result(user_id, wid)
        except SimStoreError:
            return unavailable()
        if result is None:
            return _reason("not_simulated", world=public_world(row))
        return _reason("", world=public_world(row), result=result)

    @router.delete("/worlds/{world_id}")
    def delete_world(world_id: str, user: dict[str, Any] = Depends(deps.require_user)):
        if not deps.is_pro(user):
            return _premium_required()
        wid = _world_id(world_id)
        try:
            store_for(user).delete_world(str(user.get("id") or ""), wid)
        except SimStoreError:
            return unavailable()
        return _reason("")

    return router


def mount(app: Any, deps: SimApiDeps, environ: Mapping[str, str] | None = None) -> bool:
    """Include the sim router on ``app`` iff SIM_ENABLED is on. Returns whether it did."""

    if not sim_enabled(environ):
        return False
    app.include_router(build_router(deps))

    async def _plan_unverified_handler(_request: Any, _exc: Exception) -> JSONResponse:
        return JSONResponse(status_code=200, content=plan_unverified_response(), headers={"Retry-After": "2"})

    for exc_type in {PlanUnverified, deps.plan_unverified_exc} - {None}:
        app.add_exception_handler(exc_type, _plan_unverified_handler)
    return True
