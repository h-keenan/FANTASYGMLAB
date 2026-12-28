"""``/v1/sim/friend-leagues*``, ``/v1/sim/age-check`` and ``/v1/sim/learn-progress`` (rules and storage: modules/sim/friends.py).

The whole feature sits behind ``FRIEND_LEAGUES_ENABLED`` (default off). Off, or before docs/supabase_friend_leagues.sql has
been run, every route answers ``{"ok": false, "reason": "friend_leagues_unavailable"}`` with a 200, never a 500. The
original ``/v1/sim/lobbies*`` routes never see friends leagues and never depend on the new tables.
"""

from __future__ import annotations

import functools
import secrets
import uuid
from datetime import datetime, timezone
from typing import Any, Callable

from fastapi import APIRouter, Body, Depends, HTTPException, Request
from fastapi.responses import JSONResponse

from modules.sim import friends as fr
from modules.sim import lobby
from modules.sim.game_types import TEAM_COUNTS
from modules.sim.store import SimStoreError

PREVIEW_LIMIT = (30, 60)  # requests, seconds, per client address
DEFAULT_TEAMS = 12


def add_friend_routes(
    router: APIRouter, *, require_user: Callable[..., dict[str, Any]], is_pro: Callable[[dict[str, Any]], bool],
    free_season_used: Callable[[dict[str, Any]], bool], backend_factory: Callable[[], lobby.LobbyBackend] | None,
    new_game: Callable[..., dict[str, Any]] | None = None, rate_hit: Callable[[str, int, int], tuple[bool, float]] | None = None,
    client_ip: Callable[[Request], str] | None = None,
) -> None:
    limiter = fr.InProcessLimiter()
    hit = rate_hit or limiter.hit

    def ip_of(request: Request) -> str:
        if client_ip is not None:
            return client_ip(request)
        return request.client.host if request.client else "unknown"

    def fstore() -> fr.FriendStore:
        if backend_factory is None:
            raise SimStoreError("Supabase tables are not set up yet.")
        return fr.FriendStore(lobby.LobbyStore(backend_factory()))

    def guarded(fn: Callable[..., Any]) -> Callable[..., Any]:
        @functools.wraps(fn)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            if not fr.enabled():
                return lobby.reply(fr.UNAVAILABLE)
            try:
                return fn(*args, **kwargs)
            except SimStoreError:
                return lobby.reply(fr.UNAVAILABLE)
            except fr.NameNotAllowed as exc:
                return lobby.reply("name_not_allowed", field=exc.field)
            except ValueError as exc:
                raise HTTPException(status_code=422, detail=str(exc)) from None

        return wrapper

    def uid_of(user: dict[str, Any]) -> str:
        return str(user.get("id") or "")

    def code_of(raw: str) -> str:
        return lobby.normalize_code(raw)

    def view(fs: fr.FriendStore, row: dict[str, Any], uid: str) -> dict[str, Any]:
        return fr.member_view(row, fs.members(str(row["id"])), uid, fs.blocked_by(uid))

    def age_block(fs: fr.FriendStore, uid: str) -> dict[str, Any] | None:
        result = fs.age(uid)
        if result is None:
            return lobby.reply("age_check_required")
        return lobby.reply("age_blocked") if result == "under_13" else None

    def gate(user: dict[str, Any], fs: fr.FriendStore) -> tuple[bool, dict[str, Any] | None]:
        """May this person create a friends league? Today's rule by default (Pro, or one free sim season to try it, and
        one hosted league on Free). ``FRIEND_LEAGUE_ONE_FREE`` swaps the free-season test for "one friends league"."""

        pro = bool(is_pro(user))
        if not pro and not fr.one_free_enabled() and free_season_used(user):
            return pro, lobby.reply("premium_required", is_premium=False, upsell=lobby.UPSELL_HOST)
        if fs.hosted(uid_of(user)) >= (lobby.MAX_HOSTED_PRO if pro else lobby.MAX_HOSTED_FREE):
            return pro, lobby.reply("lobby_limit_reached", is_premium=pro, upsell=None if pro else lobby.UPSELL_HOST)
        return pro, None

    def member_row(fs: fr.FriendStore, row: dict[str, Any], uid: str) -> dict[str, Any] | None:
        return next((m for m in fs.members(str(row["id"])) if str(m["user_id"]) == uid), None)

    def load(fs: fr.FriendStore, code: str, uid: str) -> tuple[dict[str, Any] | None, dict[str, Any] | None, dict[str, Any] | None]:
        """(league, your member row, error reply). Members only: a stranger learns nothing beyond ``not_member``."""

        clean = code_of(code)
        row = fs.by_code(clean) if clean else None
        if row is None:
            return None, None, lobby.reply("league_not_found")
        me = member_row(fs, row, uid)
        if me is None:
            return row, None, lobby.reply("not_member")
        return row, me, None

    # --------------------------------------------------------------- account
    @router.post("/age-check")
    @guarded
    def post_age_check(body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        raw = body or {}
        result = fr.age_result(raw.get("birth_month"), raw.get("birth_year"))
        return lobby.reply(age=fstore().record_age(uid_of(user), result))

    @router.get("/age-check")
    @guarded
    def get_age_check(user: dict[str, Any] = Depends(require_user)):
        return lobby.reply(age=fstore().age(uid_of(user)))

    @router.get("/learn-progress")
    @guarded
    def get_learn_progress(user: dict[str, Any] = Depends(require_user)):
        return lobby.reply(done=fstore().lessons_done(uid_of(user)), lessons=list(fr.LESSON_KEYS))

    @router.put("/learn-progress")
    @guarded
    def put_learn_progress(body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        key = (body or {}).get("lesson_key")
        if key not in fr.LESSON_KEYS:
            raise ValueError("lesson_key must be one of: " + ", ".join(fr.LESSON_KEYS))
        fs = fstore()
        fs.mark_lesson(uid_of(user), key)
        return lobby.reply(done=fs.lessons_done(uid_of(user)), lessons=list(fr.LESSON_KEYS))

    # --------------------------------------------------------------- leagues
    @router.get("/friend-leagues/options")
    @guarded
    def friend_options(user: dict[str, Any] = Depends(require_user)):
        fs = fstore()
        pro, blocked = gate(user, fs)
        return lobby.reply(
            is_premium=pro, can_create=blocked is None, why_not=blocked["reason"] if blocked else "",
            upsell=blocked.get("upsell") if blocked else None, age=fs.age(uid_of(user)),
            team_counts=list(TEAM_COUNTS), default_teams=DEFAULT_TEAMS, rules=list(fr.RULES), sports=list(fr.SPORTS),
            season=fr.SEASON, name_max=lobby.NAME_MAX, team_name_max=lobby.TEAM_NAME_MAX, min_age=fr.MIN_AGE,
            one_free_friends_league=fr.one_free_enabled())

    @router.get("/friend-leagues/preview/{code}")
    @guarded
    def preview(code: str, request: Request):
        """No login. Exactly four facts: league name, host first name, seats filled, seats total. Rate limited per address."""

        allowed, retry = hit(f"friend_preview|{ip_of(request)}", *PREVIEW_LIMIT)
        if not allowed:
            return JSONResponse(status_code=429, content={"ok": False, "reason": "rate_limited"},
                                headers={"Retry-After": str(int(retry) + 1)})
        fs = fstore()
        clean = code_of(code)
        row = fs.by_code(clean) if clean else None
        if row is None:
            return lobby.reply("league_not_found")
        return lobby.reply(**fr.preview_view(row, len(fs.members(str(row["id"])))))

    @router.get("/friend-leagues/mine")
    @guarded
    def my_leagues(user: dict[str, Any] = Depends(require_user)):
        fs, uid = fstore(), uid_of(user)
        return lobby.reply(leagues=[view(fs, r, uid) for r in fs.mine(uid)])

    @router.post("/friend-leagues")
    @guarded
    def create_league(body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        raw, fs, uid = dict(body or {}), fstore(), uid_of(user)
        name = fr.clean_name(raw.get("name"), lobby.NAME_MAX, "name")
        if not name:
            raise ValueError("name is required.")
        team_name = fr.clean_name(raw.get("team_name"), lobby.TEAM_NAME_MAX, "team_name")
        teams = raw.get("teams", DEFAULT_TEAMS)
        if isinstance(teams, bool) or teams not in TEAM_COUNTS:
            raise ValueError("teams must be one of: " + ", ".join(str(t) for t in TEAM_COUNTS))
        rules = raw.get("rules", "simple")
        if rules not in fr.RULES:
            raise ValueError("rules must be simple or custom.")
        if raw.get("sport", "football") not in fr.SPORTS:
            raise ValueError("sport must be football.")
        fav = fr.clean_fav_team(raw.get("fav_team"))
        blocked = age_block(fs, uid)
        if blocked:
            return blocked
        pro, no = gate(user, fs)
        if no:
            return no
        row = fs.create(uid, name=name, teams=teams, rules=rules, team_name=team_name, fav_team=fav,
                        host_first_name=fr.first_name(raw.get("display_name")), practice_seed=secrets.randbits(62))
        return lobby.reply(league=view(fs, row, uid), is_premium=pro)

    @router.get("/friend-leagues/{code}")
    @guarded
    def get_league(code: str, user: dict[str, Any] = Depends(require_user)):
        fs, uid = fstore(), uid_of(user)
        row, _me, err = load(fs, code, uid)
        return err or lobby.reply(league=view(fs, row, uid))

    @router.post("/friend-leagues/{code}/join")
    @guarded
    def join_league(code: str, body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        raw, fs, uid = dict(body or {}), fstore(), uid_of(user)
        clean = code_of(code)
        row = fs.by_code(clean) if clean else None
        if row is None:
            return lobby.reply("league_not_found")
        if member_row(fs, row, uid) is not None:
            return lobby.reply("already_joined", league=view(fs, row, uid))
        blocked = age_block(fs, uid)
        if blocked:
            return blocked
        if fs.is_removed(str(row["id"]), uid):
            return lobby.reply("removed_from_league")
        team_name = fr.clean_name(raw.get("team_name"), lobby.TEAM_NAME_MAX, "team_name")
        fav = fr.clean_fav_team(raw.get("fav_team"))
        status, _seat = fs.claim_seat(str(row["id"]), uid, team_name, fav, int(row["teams"]))
        if status == "full":
            return lobby.reply("league_full", league=None)
        if status == "team_name_taken":
            return lobby.reply("team_name_taken")
        return lobby.reply("already_joined" if status == "already" else "", league=view(fs, row, uid))

    @router.post("/friend-leagues/{code}/leave")
    @guarded
    def leave_league(code: str, user: dict[str, Any] = Depends(require_user)):
        fs, uid = fstore(), uid_of(user)
        row, _me, err = load(fs, code, uid)
        if err:
            return err
        if str(row["host_user_id"]) == uid:
            return lobby.reply("host_cannot_leave")
        fs.s.remove_member(str(row["id"]), uid)
        return lobby.reply()

    @router.delete("/friend-leagues/{code}/members/{seat}")
    @guarded
    def remove_member(code: str, seat: int, user: dict[str, Any] = Depends(require_user)):
        """Commissioner only. The person is removed and cannot rejoin this league."""

        fs, uid = fstore(), uid_of(user)
        row, _me, err = load(fs, code, uid)
        if err:
            return err
        if str(row["host_user_id"]) != uid:
            return lobby.reply("not_commissioner")
        target = next((m for m in fs.members(str(row["id"])) if int(m.get("seat") or 0) == seat), None)
        if target is None:
            return lobby.reply("seat_empty")
        if str(target["user_id"]) == uid:
            return lobby.reply("cannot_remove_self")
        fs.remove_banned(str(row["id"]), str(target["user_id"]))
        return lobby.reply(league=view(fs, row, uid))

    @router.put("/friend-leagues/{code}/favorite-team")
    @guarded
    def favorite_team(code: str, body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        fs, uid = fstore(), uid_of(user)
        row, _me, err = load(fs, code, uid)
        if err:
            return err
        fs.set_fav(str(row["id"]), uid, fr.clean_fav_team((body or {}).get("fav_team")))
        return lobby.reply(league=view(fs, row, uid))

    @router.post("/friend-leagues/{code}/practice")
    @guarded
    def practice(code: str, user: dict[str, Any] = Depends(require_user)):
        """Your own practice copy of the league (shared seed, your seat, the rest computer teams). Never locks the league
        and never touches ``/start``. Idempotent: a repeat call returns the same practice game."""

        fs, uid = fstore(), uid_of(user)
        row, me, err = load(fs, code, uid)
        if err:
            return err
        lid = str(row["id"])
        if me.get("practice_game_id"):
            return lobby.reply(league=view(fs, row, uid))
        if new_game is None:
            raise SimStoreError("Sim games are not available.")
        if not fs.claim_practice(lid, uid):
            if (member_row(fs, row, uid) or {}).get("practice_game_id"):
                return lobby.reply(league=view(fs, row, uid))
            return lobby.reply("practice_in_progress")
        try:
            made = new_game(user, seed=int(row["practice_seed"]), teams=int(row["teams"]), user_slot=int(me["seat"]),
                            team_name=str(me["team_name"]), claim_free_season=False)
        except BaseException:
            fs.finish_practice(lid, uid, None)
            raise
        if made.get("reason"):
            fs.finish_practice(lid, uid, None)
            return lobby.reply(made["reason"], is_premium=bool(is_pro(user)))
        fs.finish_practice(lid, uid, made["game_id"])
        return lobby.reply(league=view(fs, row, uid))

    # --------------------------------------------------------- report, block
    def target_member(fs: fr.FriendStore, row: dict[str, Any], uid: str, seat: Any) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
        if isinstance(seat, bool) or not isinstance(seat, int):
            raise ValueError("seat must be a whole number.")
        target = next((m for m in fs.members(str(row["id"])) if int(m.get("seat") or 0) == seat), None)
        if target is None:
            return None, lobby.reply("seat_empty")
        if str(target["user_id"]) == uid:
            return None, lobby.reply("cannot_target_self")
        return target, None

    @router.post("/friend-leagues/{code}/report")
    @guarded
    def report(code: str, body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        raw, fs, uid = dict(body or {}), fstore(), uid_of(user)
        kind, reason = raw.get("target_kind"), raw.get("reason")
        if kind not in fr.REPORT_TARGETS:
            raise ValueError("target_kind must be one of: " + ", ".join(fr.REPORT_TARGETS))
        if reason not in fr.REPORT_REASONS:
            raise ValueError("reason must be one of: " + ", ".join(fr.REPORT_REASONS))
        row, _me, err = load(fs, code, uid)
        if err:
            return err
        target_uid, text = None, str(row["name"])
        if kind != "league_name":
            target, err = target_member(fs, row, uid, raw.get("seat"))
            if err:
                return err
            target_uid, text = str(target["user_id"]), str(target["team_name"])
        if fs.recent_reports(uid) >= fr.REPORTS_PER_HOUR:
            return JSONResponse(status_code=429, content={"ok": False, "reason": "rate_limited"})
        fs.add_report({"id": str(uuid.uuid4()), "lobby_id": str(row["id"]), "reporter_id": uid, "target_kind": kind,
                       "target_user_id": target_uid, "target_text": text[:60], "reason": reason, "status": "open",
                       "created_at": datetime.now(timezone.utc).isoformat()})
        return lobby.reply()

    @router.post("/friend-leagues/{code}/blocks/{seat}")
    @guarded
    def block(code: str, seat: int, user: dict[str, Any] = Depends(require_user)):
        """Hide one member's team name from you. Only people in a league you are in can be blocked."""

        fs, uid = fstore(), uid_of(user)
        row, _me, err = load(fs, code, uid)
        if err:
            return err
        target, err = target_member(fs, row, uid, seat)
        if err:
            return err
        fs.block(uid, str(target["user_id"]))
        return lobby.reply(league=view(fs, row, uid))

    @router.delete("/friend-leagues/{code}/blocks/{seat}")
    @guarded
    def unblock(code: str, seat: int, user: dict[str, Any] = Depends(require_user)):
        fs, uid = fstore(), uid_of(user)
        row, _me, err = load(fs, code, uid)
        if err:
            return err
        target, err = target_member(fs, row, uid, seat)
        if err:
            return err
        fs.unblock(uid, str(target["user_id"]))
        return lobby.reply(league=view(fs, row, uid))
