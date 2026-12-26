"""``/v1/basketball/*``: this week's picks, pick changes, and the hand-picked squad.

Off unless BASKETBALL_ENABLED is on (default off). When off every route answers the
repo's usual "not available" body and touches no storage. The service hands in the
auth dependency and a per-user repo factory (``BasketballDeps``); this module never
imports the service. v1 is a personal weekly score: no opponents, no projections.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable, Mapping, Optional

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field

from modules.nba import picks as pk
from modules.nba.repo import RepoError
from modules.nba.scoring import SCORING_VERSIONS, get_config, week_score
from modules.nba.squad import SquadError, resolve_settings, validate_squad
from modules.nba.types import AVAILABLE, LOCKED, OPEN, SCHEDULED, SETTLED, Pick

ENV_FLAG = "BASKETBALL_ENABLED"
MAX_SQUAD_IDS = 200  # request-size guard only; the real bound is the squad_size setting


def basketball_enabled(environ: Optional[Mapping[str, str]] = None) -> bool:
    value = (environ if environ is not None else os.environ).get(ENV_FLAG, "")
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def not_available() -> dict:
    return {"ok": False, "reason": "not_available"}


@dataclass
class BasketballDeps:
    require_user: Callable[..., dict]
    repo_for: Callable[[dict], Any]
    now: Callable[[], datetime] = lambda: datetime.now(timezone.utc)
    environ: Optional[Mapping[str, str]] = None


class PickBody(BaseModel):
    player_id: str = Field(min_length=1, max_length=64)
    game_id: Optional[str] = Field(default=None, max_length=64)
    action: str = "change"  # "change" or "keep"


class SquadBody(BaseModel):
    player_ids: list[str] = Field(max_length=MAX_SQUAD_IDS)


def _iso(d: Optional[datetime]) -> Optional[str]:
    return d.astimezone(timezone.utc).isoformat() if d else None


def _game_view(g, team_id: str, now: datetime) -> dict:
    return {"game_id": g.game_id, "tip_utc": _iso(g.tip_utc), "status": g.status,
            "home_team_id": g.home_team_id, "away_team_id": g.away_team_id,
            "opponent_team_id": g.away_team_id if g.home_team_id == team_id else g.home_team_id,
            "is_home": g.home_team_id == team_id,
            "can_pick": g.status == SCHEDULED and not pk.has_tipped(g, now)}


def _pick_view(player, pick: Optional[Pick], games_by_id: dict, team_games: list, avail: str, now: datetime) -> dict:
    game = games_by_id.get(pick.game_id) if pick and pick.game_id else None
    state = pick.state if pick else ("no_pick" if team_games else "no_game")
    can_change = bool(team_games) and (pick is None or (
        pick.state not in (LOCKED, SETTLED) and not (game and game.status == SCHEDULED and pk.has_tipped(game, now))))
    return {
        "player_id": player.player_id, "name": player.name, "team_id": player.team_id, "pos": player.pos,
        "availability": avail, "state": state, "can_change": can_change,
        "game": _game_view(game, player.team_id, now) if game else None,
        "lock_utc": _iso(game.tip_utc) if game else None,
        "locks_in_seconds": max(0, int((game.tip_utc - now).total_seconds())) if game and state == OPEN else None,
        "source": pick.source if pick else None, "confirmed": bool(pick and pick.confirmed),
        "reason_code": pick.reason_code if pick else "", "reason_text": pick.reason_text if pick else "",
        "void_reason": pick.void_reason if pick else "", "reopened": bool(pick and pick.reopened),
        "points": pick.points if pick else None,
        "options": [_game_view(g, player.team_id, now) for g in team_games],
    }


def build_router(deps: BasketballDeps) -> APIRouter:
    router = APIRouter(prefix="/v1/basketball", tags=["basketball"])

    def on() -> bool:
        return basketball_enabled(deps.environ)

    def storage_down() -> JSONResponse:
        return JSONResponse(status_code=503, headers={"Retry-After": "5"}, content={
            "ok": False, "code": "storage_unavailable", "reason": "storage_unavailable",
            "error": "Basketball is busy. Try again in a moment."})

    def refuse(status: int, code: str, message: str) -> JSONResponse:
        return JSONResponse(status_code=status, content={"ok": False, "code": code, "reason": code, "error": message})

    def context(repo, user_id: str, now: datetime):
        found = repo.current_period(now)
        if not found:
            return None
        season, period = found
        rec = repo.get_squad(user_id, season)
        settings = resolve_settings(rec.settings if rec else None, deps.environ)
        return season, period, settings, list(rec.player_ids) if rec else []

    def week_state(repo, user_id: str, period, squad_ids, settings, now: datetime):
        games = repo.games_for_period(period.period_id)
        games_by_id = {g.game_id: g for g in games}
        players = repo.players(squad_ids)
        avail = repo.availability(squad_ids)
        cfg = get_config(settings["scoring_version"]) if settings["scoring_version"] in SCORING_VERSIONS else None
        picks = {p.player_id: pk.reconcile(p, games_by_id.get(p.game_id), now, avail.get(p.player_id, AVAILABLE), None, cfg)
                 for p in repo.live_picks(user_id, period.period_id)}
        return games, games_by_id, players, avail, picks

    @router.get("/week")
    def get_week(user: dict = Depends(deps.require_user)):
        if not on():
            return not_available()
        uid, now = str(user.get("id") or ""), deps.now()
        try:
            repo = deps.repo_for(user)
            ctx = context(repo, uid, now)
            if ctx is None:
                return {"ok": True, "reason": "no_season", "picks": []}
            season, period, settings, squad_ids = ctx
            games, by_id, players, avail, picks = week_state(repo, uid, period, squad_ids, settings, now)
        except RepoError:
            return storage_down()
        rows = []
        for pid in squad_ids:
            if pid not in players:
                continue
            p = players[pid]
            team_games = [g for g in games if p.team_id in (g.home_team_id, g.away_team_id)
                          and g.status != "cancelled"] if period.kind == "week" else []
            rows.append(_pick_view(p, picks.get(pid), by_id, team_games, avail.get(pid, AVAILABLE), now))
        live = [picks[i] for i in squad_ids if i in picks]
        return {"ok": True, "reason": "", "season": season, "mode": settings["mode"], "now_utc": _iso(now),
                "squad_size": settings["squad_size"], "scoring_version": settings["scoring_version"],
                "period": {"period_id": period.period_id, "label": period.label, "kind": period.kind,
                           "start_utc": _iso(period.start_utc), "end_utc": _iso(period.end_utc)},
                "week_score": week_score(live), "picks": rows}

    @router.post("/pick")
    def post_pick(body: PickBody, user: dict = Depends(deps.require_user)):
        if not on():
            return not_available()
        if body.action not in ("change", "keep"):
            raise HTTPException(status_code=422, detail="action must be change or keep.")
        if body.action == "change" and not body.game_id:
            raise HTTPException(status_code=422, detail="game_id is required to change a pick.")
        uid, now = str(user.get("id") or ""), deps.now()
        try:
            repo = deps.repo_for(user)
            ctx = context(repo, uid, now)
            if ctx is None:
                return refuse(409, "no_season", "There is no week to pick for yet.")
            season, period, settings, squad_ids = ctx
            if body.player_id not in squad_ids:
                return refuse(404, "not_in_squad", "That player is not on your squad.")
            games, by_id, players, avail, picks = week_state(repo, uid, period, squad_ids, settings, now)
            player, cur = players.get(body.player_id), picks.get(body.player_id)
            if player is None or period.kind != "week":
                return refuse(409, "no_game", "No games to pick from this week.")
            out = _apply(repo, uid, body, player, cur, by_id, period, now)
            if isinstance(out, JSONResponse):
                return out
            fresh = week_state(repo, uid, period, squad_ids, settings, now)
            team_games = [g for g in fresh[0] if player.team_id in (g.home_team_id, g.away_team_id)
                          and g.status != "cancelled"]
            return {"ok": True, "reason": "", "action": body.action,
                    "pick": _pick_view(player, fresh[4].get(player.player_id), fresh[1], team_games,
                                       fresh[3].get(player.player_id, AVAILABLE), now)}
        except RepoError:
            return storage_down()

    def _apply(repo, uid, body, player, cur, by_id, period, now):
        locked = refuse(409, "pick_locked", "That game has already started, so this pick is locked.")
        if cur is not None and (cur.state in (LOCKED, SETTLED)
                                or (cur.game_id in by_id and by_id[cur.game_id].status == SCHEDULED
                                    and pk.has_tipped(by_id[cur.game_id], now))):
            return locked
        if body.action == "keep":
            if cur is None or cur.source != "auto" or cur.state != OPEN:
                return refuse(409, "nothing_to_keep", "There is no automatic pick to keep.")
            return repo.confirm_pick(uid, cur)
        game = by_id.get(body.game_id)
        if game is None or game.game_id not in period.game_ids or player.team_id not in (game.home_team_id, game.away_team_id):
            return refuse(422, "bad_game", "That game is not one of this player's games this week.")
        if game.status != SCHEDULED or pk.has_tipped(game, now):
            return locked
        if cur is None:
            new = Pick(uid, period.period_id, player.player_id, game.game_id, "user", "user_choice", "Your choice")
            return repo.replace_pick(uid, None, new)
        try:
            old, new = pk.change_pick(cur, by_id.get(cur.game_id), game, now)
        except pk.PickError:
            return locked
        return repo.replace_pick(uid, old, new)

    def squad_view(settings, season, ids, players, avail) -> dict:
        return {"ok": True, "reason": "", "season": season, "mode": settings["mode"],
                "squad_size": settings["squad_size"], "max_per_team": settings["max_per_team"],
                "player_ids": ids,
                "players": [{"player_id": i, "name": players[i].name, "team_id": players[i].team_id,
                             "pos": players[i].pos, "availability": avail.get(i, AVAILABLE)}
                            for i in ids if i in players]}

    @router.get("/squad")
    def get_squad(user: dict = Depends(deps.require_user)):
        if not on():
            return not_available()
        uid = str(user.get("id") or "")
        try:
            repo = deps.repo_for(user)
            ctx = context(repo, uid, deps.now())
            if ctx is None:
                return {"ok": True, "reason": "no_season", "player_ids": [], "players": []}
            season, _period, settings, ids = ctx
            return squad_view(settings, season, ids, repo.players(ids), repo.availability(ids))
        except RepoError:
            return storage_down()

    @router.put("/squad")
    def put_squad(body: SquadBody, user: dict = Depends(deps.require_user)):
        if not on():
            return not_available()
        uid, now = str(user.get("id") or ""), deps.now()
        try:
            repo = deps.repo_for(user)
            ctx = context(repo, uid, now)
            if ctx is None:
                return refuse(409, "no_season", "There is no season to build a squad for yet.")
            season, _period, settings, _old = ctx
            try:
                ids = validate_squad(body.player_ids, repo.players([i.strip() for i in body.player_ids]), settings)
            except SquadError as exc:
                return refuse(409 if exc.code == "squad_not_configured" else 422, exc.code, str(exc))
            repo.save_squad(uid, season, settings, ids, now)
            return squad_view(settings, season, ids, repo.players(ids), repo.availability(ids))
        except RepoError:
            return storage_down()

    return router


def mount(app: Any, deps: BasketballDeps) -> None:
    """Always include the router; each route checks the flag per request, so off means
    the standard not-available body and no storage access."""
    # Plain routes (not include_router) so app.routes keeps the flat path list other code reads.
    app.router.routes.extend(build_router(deps).routes)
