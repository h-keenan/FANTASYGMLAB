"""``/v1/sim/leagues*``: shared Fantasy Sim leagues (modules/sim/league_core.py holds the rules).

Mounted only when ``SIM_LEAGUES_ENABLED`` is on (default off). Same conventions as the lobby routes: 200 with ``{"ok", "reason"}``
for rules, 422 for malformed input, ``sim_storage_unavailable`` (and a plain message) when the league tables are not set up. Free
to join: nothing here is behind Pro. The member's team always comes from the membership row, never from the request.
"""

from __future__ import annotations

import functools
from datetime import datetime, timezone
from typing import Any, Callable

from fastapi import APIRouter, Body, Depends, HTTPException

from modules.sim import friend_league
from modules.sim import league_core as core
from modules.sim import league_results as results
from modules.sim import league_views as views
from modules.sim.league_store import GONE, NOT_READY, LeagueStore
from modules.sim.store import SimStoreError


def _now() -> datetime:
    return datetime.now(timezone.utc)


def add_league_routes(
    router: APIRouter, *, require_user: Callable[..., dict[str, Any]], backend_factory: Callable[[], Any] | None = None,
    now: Callable[[], datetime] = _now,
) -> None:
    def store() -> LeagueStore:
        if backend_factory is None:
            raise SimStoreError(NOT_READY)
        return LeagueStore(backend_factory())

    def guarded(fn: Callable[..., Any]) -> Callable[..., Any]:
        @functools.wraps(fn)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            try:
                return fn(*args, **kwargs)
            except SimStoreError:
                return core.reply("sim_storage_unavailable", message=NOT_READY)
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from None

        return wrapper

    def uid_of(user: dict[str, Any]) -> str:
        return str(user.get("id") or "")

    def loaded(s: LeagueStore, league_id: str):
        row = s.get(league_id)
        return (row, s.members([league_id])[league_id]) if row is not None else (None, [])

    @router.get("/leagues/options")
    @guarded
    def league_options(user: dict[str, Any] = Depends(require_user)):
        return core.reply(season_days=core.SEASON_DAYS, cadence_hours=core.CADENCE_HOURS, teams=core.TEAMS,
                          game_time_utc=f"{core.GAME_HOUR_UTC:02d}:00", commands_close_minutes=core.CUTOFF_MINUTES,
                          team_name_max=core.TEAM_NAME_MAX, report_reasons=list(core.REPORT_REASONS), free=True)

    @router.get("/leagues/mine")
    @guarded
    def my_leagues(user: dict[str, Any] = Depends(require_user)):
        uid, s = uid_of(user), store()
        rows = s.by_ids([str(m["league_id"]) for m in s.memberships(uid)])
        mem = s.members([str(r["id"]) for r in rows])
        return core.reply(leagues=[views.summary(r, mem[str(r["id"])], uid) for r in rows])

    @router.get("/leagues")
    @guarded
    def open_leagues(user: dict[str, Any] = Depends(require_user)):
        uid, s = uid_of(user), store()
        rows = s.open_ranked()
        mem = s.members([str(r["id"]) for r in rows])
        return core.reply(leagues=[views.summary(r, mem[str(r["id"])], uid) for r in rows])

    @router.get("/leagues/rank")
    @guarded
    def my_rank(user: dict[str, Any] = Depends(require_user)):
        return core.reply(**results.my_rank(store(), uid_of(user), now()))

    @router.get("/leagues/leaderboard")
    @guarded
    def leaderboard(scope: str = "season", page: int = 1, page_size: int = 25, user: dict[str, Any] = Depends(require_user)):
        return core.reply(**results.leaderboard(store(), uid_of(user), scope, page, page_size, now()))

    @router.get("/leagues/profile/{public_id}")
    @guarded
    def public_profile(public_id: str, user: dict[str, Any] = Depends(require_user)):
        found = results.public_profile(store(), uid_of(user), public_id, now())
        return core.reply("profile_not_found") if found is None else core.reply(profile=found)

    @router.post("/leagues/profile/{public_id}/report-name")
    @guarded
    def report_profile_name(public_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return results.report_profile_name(store(), uid_of(user), public_id, str(body.get("reason") or ""), now())

    @router.post("/leagues/{league_id}/join")
    @guarded
    def join(league_id: str, body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        uid, s = uid_of(user), store()
        out = core.join_league(s, league_id, uid, str((body or {}).get("team_name") or ""), now())
        row, members = loaded(s, league_id)
        private = row is not None and row.get("variant") == "private"  # a friend league shows nothing to someone who is not in it
        inside = any(str(m["user_id"]) == uid and m.get("status") not in GONE for m in members)
        out["league"] = views.summary(row, members, uid) if row is not None and (inside or not private) else None
        return out

    @router.post("/leagues/{league_id}/leave")
    @guarded
    def leave(league_id: str, user: dict[str, Any] = Depends(require_user)):
        return core.leave_league(store(), league_id, uid_of(user), now())

    @router.get("/leagues/{league_id}")
    @guarded
    def league_home(league_id: str, user: dict[str, Any] = Depends(require_user)):
        uid, s = uid_of(user), store()
        row, members = loaded(s, league_id)
        inside = any(str(m["user_id"]) == uid and m.get("status") not in GONE for m in members)
        private = row is not None and row.get("variant") == "private"  # a friend league is only ever shown to its members, one answer otherwise
        if row is None or not inside and (row["status"] != "open" or private):
            return core.reply("league_not_found")
        extras = {"friend": friend_league.league_extras(row, members, uid, s)} if private else {}
        if row["status"] in ("open", "cancelled"):
            return core.reply(league=views.summary(row, members, uid), lobby=views.lobby(row, members, uid), **extras)
        snap = core.get_snapshot(s, league_id)
        reported = {str(r["tid"]) for r in s.reports(league_id, reporter_id=uid)}
        out = views.home(row, members, uid, snap, s.load_state(league_id, snap), reported)
        try:
            out["result"] = results.league_result(s, row, uid)
        except SimStoreError:  # the rank tables are not set up: the league page still works, it just has no result yet
            out["result"] = None
        return core.reply(**out, **extras)

    @router.get("/leagues/{league_id}/lineup")
    @guarded
    def league_lineup(league_id: str, user: dict[str, Any] = Depends(require_user)):
        uid, s = uid_of(user), store()
        member = s.member(league_id, uid)
        if member is None:
            return core.reply("not_member")
        if not member.get("tid"):
            return core.reply("league_not_playing")
        snap = core.get_snapshot(s, league_id)
        return core.reply(**views.lineup(snap, s.load_state(league_id, snap), str(member["tid"])))

    @router.get("/leagues/{league_id}/free-agents")
    @guarded
    def league_free_agents(league_id: str, q: str = "", pos: str = "", page: int = 1, page_size: int = 25,
                           user: dict[str, Any] = Depends(require_user)):
        uid, s = uid_of(user), store()
        member = s.member(league_id, uid)
        if member is None:
            return core.reply("not_member")
        if not member.get("tid"):
            return core.reply("league_not_playing")
        snap = core.get_snapshot(s, league_id)
        return core.reply(**views.free_agents(snap, s.load_state(league_id, snap), str(member["tid"]), q=q, pos=pos, page=page, page_size=page_size))

    @router.post("/leagues/{league_id}/report-name")
    @guarded
    def report_name(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return core.report_name(store(), league_id, uid_of(user), str(body.get("team_id") or ""), str(body.get("reason") or ""), now())

    @router.post("/leagues/{league_id}/commands")
    @guarded
    def league_command(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return core.run_command(store(), league_id, uid_of(user), body, now())
