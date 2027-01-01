"""``/v1/sim/real-leagues*``: create a real NFL league, join it with a link, start it, and the age check and blocks that go with it.

Every route answers 404 (the same body as a path that does not exist) while ``REAL_LEAGUES_ENABLED`` is off, before the caller is even
identified, so a switched-off server looks exactly as it did before these routes. The rules are in ``real_league.py``; this file only reads the
request, picks the caller and turns a rule's answer into the response. Nothing here names an account in a response.
"""

from __future__ import annotations

import functools
from datetime import datetime, timezone
from typing import Any, Callable

from fastapi import APIRouter, Body, Depends, HTTPException
from fastapi.responses import JSONResponse

from modules.sim import age_check, draft_config, friend_league, friend_settings, lobby, real_league, real_week
from modules.sim.real_league import MESSAGES, RealLeagues
from modules.sim.store import SimStoreError


def add_real_league_routes(
    router: APIRouter, *, require_user: Callable[..., dict[str, Any]], is_pro: Callable[[dict[str, Any]], bool],
    free_season_used: Callable[[dict[str, Any]], bool], backend_factory: Callable[[], Any] | None = None,
    league_backend_factory: Callable[[], Any] | None = None, game_store: Callable[[dict[str, Any]], Any] | None = None,
    now: Callable[[], datetime] | None = None, enabled: Callable[[], bool] | None = None, seasons: tuple[int, ...] | None = None,
    limiter: real_league.MissLimiter | None = None,
) -> None:
    on = enabled or real_week.real_enabled
    clock = now or (lambda: datetime.now(timezone.utc))
    misses = limiter or real_league.MissLimiter()
    seasons = tuple(seasons or real_league.SEASONS)  # read when the routes are made, so a test can point them at a fixture season

    def gate() -> None:
        if not on():
            raise HTTPException(status_code=404, detail="Not Found")

    sub = APIRouter(dependencies=[Depends(gate)])

    def service() -> RealLeagues:
        if backend_factory is None or league_backend_factory is None:
            raise SimStoreError("Supabase tables are not set up yet.")
        return RealLeagues(backend_factory(), league_backend_factory(), seasons=seasons)

    def guarded(fn: Callable[..., Any]) -> Callable[..., Any]:
        @functools.wraps(fn)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            try:
                return fn(*args, **kwargs)
            except SimStoreError:
                return lobby.reply("sim_storage_unavailable")
            except friend_settings.SettingNotAvailable as exc:
                return lobby.reply("setting_not_available", message=exc.reason, fields=exc.fields)
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from None

        return wrapper

    def uid_of(user: dict[str, Any]) -> str:
        return str(user.get("id") or "")

    def too_many() -> JSONResponse:
        return JSONResponse(status_code=429, content=real_league.say("rate_limited"))

    def found(svc: RealLeagues, code: str, uid: str, *, member_only: bool = True) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
        """(row, None) for a league this person may open, else (None, the one neutral answer). Every miss counts toward the guess limit."""

        row = svc.row_by_code(code)
        roster = svc.roster(row) if row is not None else None
        if roster is not None and not roster.has(uid) and roster.host != uid and svc.blocks.between(roster.host, uid):  # a block never locks a member out
            row = None
        if row is not None and member_only and not roster.has(uid):
            row = None
        if row is None:
            misses.miss(uid)
            return None, real_league.link_fails()
        return row, None

    def shown(svc: RealLeagues, row: dict[str, Any], uid: str, **extra: Any) -> dict[str, Any]:
        fresh = svc.lobbies.by_id(str(row["id"])) or row
        return lobby.reply(real_league=svc.view(fresh, uid, clock()), **extra)

    # ----------------------------------------------------------------- age
    @sub.get("/real-leagues/age-check")
    @guarded
    def get_age(user: dict[str, Any] = Depends(require_user)):
        have = age_check.stored(service().lb, uid_of(user))
        return lobby.reply(known=have is not None, over_13=have == age_check.OK, min_age=age_check.MIN_AGE,
                           **({"message": age_check.MESSAGES[age_check.UNDER_REASON]} if have == age_check.UNDER else {}))

    @sub.post("/real-leagues/age-check")
    @guarded
    def post_age(body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        d = age_check.decide(service().lb, uid_of(user), *age_check.from_body(body), clock())
        return lobby.reply("" if d.allowed else d.reason, **({"message": d.message} if d.message else {}), known=d.stored is not None,
                           over_13=d.stored == age_check.OK, min_age=age_check.MIN_AGE)

    # ------------------------------------------------------------- options
    @sub.get("/real-leagues/options")
    @guarded
    def get_options(user: dict[str, Any] = Depends(require_user)):
        svc = service()
        pro = bool(is_pro(user))
        used = False if pro else bool(free_season_used(user))
        season = seasons[-1]
        sched = svc.schedule(season, clock(), rosters=True)
        have = age_check.stored(svc.lb, uid_of(user))
        reason = "" if sched.open else (real_league.NOT_PUBLISHED if sched.status == real_league.NOT_PUBLISHED else real_league.SEASON_STARTED)
        try:
            left = svc.hosting_left(uid_of(user), pro)
        except SimStoreError:
            left = 1  # the options never needed the lobby tables: a create that cannot be counted is not refused here
        # at the limit, the create page says so before anybody fills in a form
        at_limit = sched.open and (pro or not used) and left <= 0
        return lobby.reply(
            season=season, seasons=list(seasons), open=sched.open, why_not=reason or ("lobby_limit_reached" if at_limit else ""),
            message=MESSAGES.get(reason, "") or (lobby.limit_message(pro) if at_limit else ""), is_premium=pro,
            free_season_used=used, can_create=sched.open and (pro or not used) and left > 0, upsell=None if pro or not used else lobby.UPSELL_HOST,
            first_kickoff_at=sched.first_kickoff.strftime("%Y-%m-%dT%H:%M:%SZ") if sched.first_kickoff else None,
            age_known=have is not None, min_age=age_check.MIN_AGE, name_max=lobby.NAME_MAX, team_name_max=lobby.TEAM_NAME_MAX,
            default_teams=lobby.DEFAULT_TEAMS, **real_league.options())

    @sub.get("/real-leagues/draft-options")
    @guarded
    def draft_options(user: dict[str, Any] = Depends(require_user)):
        """What a commissioner can choose for the draft, and the first kickoff a live draft has to finish before."""

        sched = service().schedule(seasons[-1], clock(), rosters=True)
        return lobby.reply(first_kickoff_at=sched.first_kickoff.strftime("%Y-%m-%dT%H:%M:%SZ") if sched.first_kickoff else None, **draft_config.options())

    # --------------------------------------------------------------- create
    @sub.post("/real-leagues")
    @guarded
    def create(body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        svc, uid = service(), uid_of(user)
        pro = bool(is_pro(user))
        out = svc.create(uid, body, pro=pro, free_used=False if pro else bool(free_season_used(user)), now=clock())
        row = out.pop("row", None)
        if row is None:
            return out
        return shown(svc, row, uid, is_premium=out.get("is_premium", pro))

    @sub.get("/real-leagues/mine")
    @guarded
    def mine(user: dict[str, Any] = Depends(require_user)):
        return lobby.reply(leagues=service().mine(uid_of(user), clock()))

    # ----------------------------------------------------------------- one
    @sub.get("/real-leagues/{code}")
    @guarded
    def get_league(code: str, user: dict[str, Any] = Depends(require_user)):
        svc, uid = service(), uid_of(user)
        if misses.blocked(uid):
            return too_many()
        row, miss = found(svc, code, uid, member_only=False)
        if miss:
            return miss
        return shown(svc, row, uid)

    @sub.post("/real-leagues/{code}/join")
    @guarded
    def join(code: str, body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        svc, uid = service(), uid_of(user)
        if misses.blocked(uid):
            return too_many()
        out = svc.join(code, uid, body, now=clock())
        if out.get("reason") == real_league.LINK_FAILS:
            misses.miss(uid)
            return out
        row = out.pop("row", None)
        if row is None:
            return out
        return {**shown(svc, row, uid), **{k: v for k, v in out.items() if k != "ok"}, "ok": out["ok"]}

    @sub.post("/real-leagues/{code}/start")
    @guarded
    def start(code: str, user: dict[str, Any] = Depends(require_user)):
        svc, uid = service(), uid_of(user)
        if misses.blocked(uid):
            return too_many()
        row, miss = found(svc, code, uid)
        if miss:
            return miss
        if game_store is None:
            raise SimStoreError("Sim games are not available.")
        out = svc.start(row, uid, pro=bool(is_pro(user)), game_store=game_store(user), now=clock())
        fresh = out.pop("row", None) or row
        if out.get("reason"):
            return {**out, "real_league": svc.view(svc.lobbies.by_id(str(row["id"])) or row, uid, clock())}
        return shown(svc, fresh, uid)

    @sub.post("/real-leagues/{code}/settings")
    @guarded
    def edit_settings(code: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        svc, uid = service(), uid_of(user)
        if misses.blocked(uid):
            return too_many()
        row, miss = found(svc, code, uid)
        if miss:
            return miss
        out = svc.edit_settings(row, uid, body, clock())
        fresh = out.pop("row", None) or row
        return {**out, "real_league": svc.view(svc.lobbies.by_id(str(fresh["id"])) or fresh, uid, clock())}

    @sub.post("/real-leagues/{code}/leave")
    @guarded
    def leave(code: str, user: dict[str, Any] = Depends(require_user)):
        svc, uid = service(), uid_of(user)
        row, miss = found(svc, code, uid)
        return miss or svc.leave(row, uid, clock())

    @sub.delete("/real-leagues/{code}")
    @guarded
    def delete(code: str, user: dict[str, Any] = Depends(require_user)):
        svc, uid = service(), uid_of(user)
        row, miss = found(svc, code, uid)
        return miss or svc.delete(row, uid)

    @sub.post("/real-leagues/{code}/remove")
    @guarded
    def remove(code: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        svc, uid = service(), uid_of(user)
        row, miss = found(svc, code, uid)
        return miss or svc.remove(row, uid, body.get("ref"), clock())

    @sub.post("/real-leagues/{code}/invite-back")
    @guarded
    def invite_back(code: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        svc, uid = service(), uid_of(user)
        row, miss = found(svc, code, uid)
        return miss or svc.invite_back(row, uid, body.get("ref"))

    @sub.post("/real-leagues/{code}/blocks")
    @guarded
    def block(code: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        svc, uid = service(), uid_of(user)
        row, miss = found(svc, code, uid)
        return miss or svc.block(row, uid, body.get("ref"), clock())

    @sub.delete("/real-leagues/{code}/blocks/{ref}")
    @guarded
    def unblock(code: str, ref: str, user: dict[str, Any] = Depends(require_user)):
        svc, uid = service(), uid_of(user)
        row, miss = found(svc, code, uid)
        return miss or svc.block(row, uid, ref, clock(), undo=True)

    @sub.get("/real-leagues/{code}/draft-queue")
    @guarded
    def read_queue(code: str, user: dict[str, Any] = Depends(require_user)):
        svc, uid = service(), uid_of(user)
        row, miss = found(svc, code, uid)
        return miss or friend_league.read_queue(svc.lobbies, row, uid)

    @sub.post("/real-leagues/{code}/draft-queue")
    @guarded
    def set_queue(code: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        svc, uid = service(), uid_of(user)
        row, miss = found(svc, code, uid)
        return miss or friend_league.set_queue(svc.lobbies, row, uid, body.get("pids"))

    router.include_router(sub)


__all__ = ["add_real_league_routes"]
