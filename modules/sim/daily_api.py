"""``/v1/sim/daily*``: the Daily Season (modules/sim/daily_core.py holds the rules, daily_play.py the flow).

Mounted only when ``SIM_DAILY_ENABLED`` is on (default off: the routes do not exist, so they answer 404). Free for every signed-in
account: nothing here reads the plan, claims the free season or counts against the game cap. 200 with ``{"ok", "reason"}`` for rules,
422 for a refused team name, and ``sim_storage_unavailable`` with a plain message while the daily tables are not set up. The person
always comes from the signed-in account; the season seed, user ids, emails and usernames are in no response.

Playing the season itself uses the ordinary ``/v1/sim/games/{game_id}/...`` routes with the ``game_id`` returned here.
"""

from __future__ import annotations

import functools
from typing import Any, Callable

from fastapi import APIRouter, Body, Depends, HTTPException

from modules.sim import daily_play as play
from modules.sim.store import BUSY_CODES, BUSY_MESSAGE, SimStoreError


def raise_if_busy(exc: SimStoreError) -> None:
    """Storage that is down for a moment is not "not set up": answer 503 so a page says "try again" and reads again on its own.

    The pages read ``sim_storage_unavailable`` as "this feature is switched off" (they hide, or say it is not open yet, and stop
    reading), which is right for tables that are missing and wrong for a timeout or a 5xx that is gone a second later. The league,
    lobby and daily routers share this one."""

    if getattr(exc, "code", "") in BUSY_CODES:
        raise HTTPException(status_code=503, detail=BUSY_MESSAGE, headers={"Retry-After": "5"}) from None


def add_daily_routes(router: APIRouter, *, require_user: Callable[..., dict[str, Any]], ctx_factory: Callable[[], play.DailyCtx]) -> None:
    def guarded(fn: Callable[..., Any]) -> Callable[..., Any]:
        @functools.wraps(fn)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            try:
                return fn(*args, **kwargs)
            except SimStoreError as exc:
                raise_if_busy(exc)
                return play.unavailable()
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from None

        return wrapper

    def uid_of(user: dict[str, Any]) -> str:
        return str(user.get("id") or "")

    @router.get("/daily")
    @guarded
    def daily_today(user: dict[str, Any] = Depends(require_user)):
        ctx = ctx_factory()
        from modules.sim import daily_core as core

        return play.today_view(ctx, uid_of(user), core.day_key_for(ctx.now()), sync=True)

    @router.post("/daily/start")
    @guarded
    def daily_start(body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        return play.start_daily(ctx_factory(), uid_of(user), str((body or {}).get("team_name") or ""))

    @router.get("/daily/leaderboard")
    @guarded
    def daily_board(which: str = "today", page: int = 1, user: dict[str, Any] = Depends(require_user)):
        if which not in ("today", "yesterday"):
            raise ValueError("which must be today or yesterday.")
        return play.board_view(ctx_factory(), uid_of(user), which, page)

    @router.post("/daily/report-name")
    @guarded
    def daily_report_name(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return play.report_name(ctx_factory(), uid_of(user), str(body.get("day_key") or ""), str(body.get("public_id") or ""),
                                str(body.get("reason") or ""))
