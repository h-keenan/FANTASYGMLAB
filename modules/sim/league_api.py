"""``/v1/sim/leagues*``: shared Fantasy Sim leagues (modules/sim/league_core.py holds the rules).

Mounted only when ``SIM_LEAGUES_ENABLED`` is on (default off). Same conventions as the lobby routes: 200 with ``{"ok", "reason"}``
for rules, 422 for malformed input, ``sim_storage_unavailable`` (and a plain message) when the league tables are not set up. Free
to join: nothing here is behind Pro. The member's team always comes from the membership row, never from the request.
"""

from __future__ import annotations

import functools
import secrets
from datetime import datetime, timezone
from typing import Any, Callable, Mapping

from fastapi import APIRouter, Body, Depends, HTTPException
from fastapi.responses import JSONResponse

from modules.sim import age_check
from modules.sim import friend_commissioner as commissioner
from modules.sim import friend_league
from modules.sim import friend_ai_trades_view as ai_trades_view
from modules.sim import friend_trades as trades
from modules.sim import friend_trades_view as trades_view
from modules.sim import card_styles, gauntlet_rules, gauntlet_views
from modules.sim import draft_config, live_draft, live_draft_view
from modules.sim import league_alerts, league_chat
from modules.sim import league_core as core
from modules.sim import league_final
from modules.sim import league_reactions
from modules.sim import league_results as results
from modules.sim import league_views as views
from modules.sim import league_game_view as gview
from modules.sim import real_locks, real_week
from modules.sim import friend_invites, friends, friends_views, social_chats
from modules.sim import usernames
from modules.sim.lobby import LobbyStore
from modules.sim.league_store import GONE, NOT_READY, LeagueStore, seat_in, together
from modules.sim.daily_api import raise_if_busy
from modules.sim.store import SimStoreError
from modules.sim.types import FLEX_SLOTS, GAME_POSITIONS


def _now() -> datetime:
    return datetime.now(timezone.utc)


def add_league_routes(
    router: APIRouter, *, require_user: Callable[..., dict[str, Any]], backend_factory: Callable[[], Any] | None = None,
    now: Callable[[], datetime] = _now, friend_enabled: Callable[[], bool] | None = None, lobby_backend_factory: Callable[[], Any] | None = None,
    gauntlet_enabled: Callable[[], bool] | None = None, is_pro: Callable[[dict[str, Any]], bool] | None = None,
    ranked_enabled: Callable[[], bool] | None = None,
) -> None:
    friend_on = friend_enabled or friend_league.enabled
    gauntlet_on = gauntlet_enabled or gauntlet_rules.enabled
    ranked_on = ranked_enabled or core.leagues_enabled

    def only_ranked() -> None:
        """These routes are also mounted for friends leagues alone. What belongs to Ranked then does not exist, so no page offers it."""

        if not ranked_on():
            raise HTTPException(status_code=404, detail="Not Found")

    def store() -> LeagueStore:
        if backend_factory is None:
            raise SimStoreError(NOT_READY)
        return LeagueStore(backend_factory())

    def told_if_out(league_id: str, uid: str, out: dict[str, Any]) -> dict[str, Any]:
        """Somebody the commissioner removed, or whose seat went to an AI GM, is told so on every league screen, not "not found". Anybody else
        (a stranger, a member of other leagues) still gets the one answer a league that does not exist gets, so a private league is never revealed."""

        s = store()
        row = s.get(league_id)
        if row is None or row.get("variant") != "private":
            return out
        mine = next((m for m in s.members([league_id])[league_id] if str(m["user_id"]) == uid and m.get("status") in GONE), None)
        if mine is None:
            return out
        return commissioner.say_gone(mine.get("status"), row)

    def guarded(fn: Callable[..., Any]) -> Callable[..., Any]:
        @functools.wraps(fn)
        def wrapper(*args: Any, **kwargs: Any) -> Any:
            try:
                out = fn(*args, **kwargs)
                if isinstance(out, dict) and out.get("reason") in ("league_not_found", "not_member") and kwargs.get("league_id") and kwargs.get("user"):
                    return told_if_out(kwargs["league_id"], str(kwargs["user"].get("id") or ""), out)
                return out
            except SimStoreError as exc:
                raise_if_busy(exc)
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
        only_ranked()
        return core.reply(season_days=core.SEASON_DAYS, cadence_hours=core.CADENCE_HOURS, teams=core.TEAMS,
                          game_time_utc=f"{core.GAME_HOUR_UTC:02d}:00", commands_close_minutes=core.CUTOFF_MINUTES,
                          team_name_max=core.TEAM_NAME_MAX, report_reasons=list(core.REPORT_REASONS), free=True)

    @router.get("/leagues/mine")
    @guarded
    def my_leagues(user: dict[str, Any] = Depends(require_user)):
        uid, s = uid_of(user), store()
        league_alerts.maybe_catch_up(s, now())  # SIM_ALERTS_ENABLED: the spare timer, a no-op while the flag is off or the server timer runs
        rows = [r for r in s.by_ids([str(m["league_id"]) for m in s.memberships(uid)]) if r.get("variant") != "gauntlet"]  # a Gauntlet pool is reached from The Gauntlet
        mem = s.members([str(r["id"]) for r in rows])
        return core.reply(leagues=[views.summary(r, mem[str(r["id"])], uid) for r in rows])

    @router.get("/leagues")
    @guarded
    def open_leagues(user: dict[str, Any] = Depends(require_user)):
        if not ranked_on():
            return core.reply(leagues=[], ranked_open=False)  # the page then lists your leagues and promises no Monday sign-up
        uid, s = uid_of(user), store()
        rows = s.open_ranked()
        mem = s.members([str(r["id"]) for r in rows])
        return core.reply(leagues=[views.summary(r, mem[str(r["id"])], uid) for r in rows])

    @router.get("/leagues/rank")
    @guarded
    def my_rank(user: dict[str, Any] = Depends(require_user)):
        only_ranked()
        return core.reply(**results.my_rank(store(), uid_of(user), now()))

    # Card styles (modules/sim/card_styles.py): 404 unless SIM_CARD_STYLES_ENABLED. A missing table answers a plain "not available" (the
    # section hides); a failed read says so. Declared before ``/leagues/{league_id}`` so the path is never read as a league id.
    def card_call(call: Callable[[LeagueStore, results.Board], dict[str, Any]]) -> dict[str, Any]:
        if not card_styles.enabled():
            raise HTTPException(status_code=404, detail="Not Found")
        try:
            s = store()
            return call(s, results.Board(s, now()))
        except SimStoreError as exc:
            if card_styles.missing(exc):
                return card_styles.say("card_styles_unavailable", message=card_styles.UNAVAILABLE)
            return card_styles.say("card_styles_failed", message=card_styles.FAILED)

    @router.get("/leagues/card-styles")
    def card_styles_get(user: dict[str, Any] = Depends(require_user)):
        return card_call(lambda s, board: card_styles.owner_view(s, board, uid_of(user), card_styles.plan(is_pro, user), now()))

    @router.post("/leagues/card-styles")
    def card_styles_set(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return card_call(lambda s, board: card_styles.choose(s, board, uid_of(user), body.get("style_id"), card_styles.plan(is_pro, user), now()))

    @router.get("/leagues/leaderboard")
    @guarded
    def leaderboard(scope: str = "season", page: int = 1, page_size: int = 25, user: dict[str, Any] = Depends(require_user)):
        only_ranked()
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

    # ---------------------------------------------------------------- the live draft room
    # Friends leagues and real leagues whose commissioner chose a live draft (modules/sim/live_draft.py). A ranked league, or a friend league with an
    # automatic draft, answers ``league_not_found`` / ``draft_not_available``. Same answer shape as every route here: 200 with ``{ok, reason, message?}``,
    # 422 for a malformed body, 429 when a person is over the rate limit. Every pick takes a ``command_id``.
    clock_s = lambda: now().timestamp()  # noqa: E731 - the league clock, so a test's fake clock moves the window
    reads, writes = live_draft.Limiter(*live_draft.READ_LIMIT, clock=clock_s), live_draft.Limiter(*live_draft.WRITE_LIMIT, clock=clock_s)

    def draft_call(league_id: str, user: dict[str, Any], call: Callable[[LeagueStore], dict[str, Any]], *, write: bool = False):
        if not friend_on():
            return commissioner.say("friend_leagues_unavailable")
        uid = uid_of(user)
        if not (writes if write else reads).allow(uid):
            return JSONResponse(status_code=429, content=live_draft.say("rate_limited"))
        return call(store())  # live_draft.gate answers for a real league while real leagues are off (one read of the league, not two)

    @router.get("/leagues/draft/options")
    @guarded
    def draft_options(user: dict[str, Any] = Depends(require_user)):
        if not friend_on():
            return commissioner.say("friend_leagues_unavailable")
        return core.reply(**draft_config.options())

    @router.get("/leagues/{league_id}/draft")
    @guarded
    def draft_room(league_id: str, q: str = "", pos: str = "", page: int = 1, page_size: int = 25, only: str = "", user: dict[str, Any] = Depends(require_user)):
        return draft_call(league_id, user, lambda s: live_draft_view.room(s, league_id, uid_of(user), now(), q=q, pos=pos, page=page, page_size=page_size,
                                                                          players_only=only == "players"))

    @router.get("/leagues/{league_id}/draft/poll")
    @guarded
    def draft_poll(league_id: str, since: int | None = None, have: int | None = None, user: dict[str, Any] = Depends(require_user)):
        return draft_call(league_id, user, lambda s: live_draft_view.poll(s, league_id, uid_of(user), since, now(), have))

    @router.post("/leagues/{league_id}/draft/pick")
    @guarded
    def draft_pick(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return draft_call(league_id, user, lambda s: live_draft.pick(s, league_id, uid_of(user), body, now()), write=True)

    @router.post("/leagues/{league_id}/draft/queue")
    @guarded
    def draft_queue(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return draft_call(league_id, user, lambda s: live_draft.queue(s, league_id, uid_of(user), body, now()), write=True)

    @router.post("/leagues/{league_id}/draft/auto")
    @guarded
    def draft_auto(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return draft_call(league_id, user, lambda s: live_draft.set_auto(s, league_id, uid_of(user), body, now()), write=True)

    @router.post("/leagues/{league_id}/draft/settings")
    @guarded
    def draft_settings(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return draft_call(league_id, user, lambda s: live_draft.settings(s, league_id, uid_of(user), body, now()), write=True)

    @router.post("/leagues/{league_id}/draft/pause")
    @guarded
    def draft_pause(league_id: str, user: dict[str, Any] = Depends(require_user)):
        return draft_call(league_id, user, lambda s: live_draft.pause(s, league_id, uid_of(user), now()), write=True)

    @router.post("/leagues/{league_id}/draft/resume")
    @guarded
    def draft_resume(league_id: str, user: dict[str, Any] = Depends(require_user)):
        return draft_call(league_id, user, lambda s: live_draft.resume(s, league_id, uid_of(user), now()), write=True)

    @router.post("/leagues/{league_id}/draft/undo")
    @guarded
    def draft_undo(league_id: str, user: dict[str, Any] = Depends(require_user)):
        return draft_call(league_id, user, lambda s: live_draft.undo(s, league_id, uid_of(user), now()), write=True)

    @router.post("/leagues/{league_id}/draft/add-time")
    @guarded
    def draft_add_time(league_id: str, body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        return draft_call(league_id, user, lambda s: live_draft.add_time(s, league_id, uid_of(user), body or {}, now()), write=True)

    @router.post("/leagues/{league_id}/draft/start")
    @guarded
    def draft_start(league_id: str, body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        return draft_call(league_id, user, lambda s: live_draft.start_now(s, league_id, uid_of(user), now(), body or {}), write=True)

    @router.post("/leagues/{league_id}/draft/auto-all")
    @guarded
    def draft_auto_all(league_id: str, user: dict[str, Any] = Depends(require_user)):
        return draft_call(league_id, user, lambda s: live_draft.auto_all(s, league_id, uid_of(user), now()), write=True)

    @router.post("/leagues/{league_id}/join")
    @guarded
    def join(league_id: str, body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        uid, s = uid_of(user), store()
        already = any(str(m["user_id"]) == uid for m in s.members([league_id]).get(league_id, []))  # people already in are never sent away
        decision = age_check.gate(s.b, uid, body, now()) if not already else age_check.Decision(True)  # a public league puts you with other people: the one age gate
        if not decision.allowed:
            return {"ok": False, "reason": decision.reason, "message": decision.message, "league": None}
        out = core.join_league(s, league_id, uid, str((body or {}).get("team_name") or ""), now())
        row, members = loaded(s, league_id)
        private = row is not None and row.get("variant") in ("private", "gauntlet")  # a friend league or a Gauntlet pool shows nothing to someone who is not in it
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
        hidden = row is not None and row.get("variant") in ("private", "gauntlet")  # so is a Gauntlet pool
        if row is None or not inside and (row["status"] != "open" or hidden):
            out = next((m for m in members if str(m["user_id"]) == uid and m.get("status") in GONE), None) if private else None
            if out is not None:  # somebody the commissioner removed (or handed to an AI GM) is told so, not "not found"
                return commissioner.say_gone(out.get("status"), row)
            return core.reply("league_not_found")
        if row["status"] in ("open", "cancelled"):
            extras = {"friend": friend_league.league_extras(row, members, uid, s)} if private else {}
            if private and draft_config.is_live(row):  # a live draft room: where it is and when it starts (the room itself is /draft); other answers are unchanged
                extras["draft"] = {**draft_config.view(row), "room": f"/v1/sim/leagues/{league_id}/draft"}
            lobby = views.lobby(row, members, uid)
            usernames.attach_league(s, uid, members, lobby, teams=int(row["teams"]), friend=extras.get("friend"))  # only with USERNAMES_ENABLED
            return core.reply(league=views.summary(row, members, uid), lobby=lobby, **extras)
        snap = core.get_snapshot(s, league_id)
        counting = private and friend_on()
        state, reports, *counted = together(lambda: s.load_state(league_id, snap), lambda: s.reports(league_id, reporter_id=uid),
                                            *([lambda: trades_view.home_rows(s, row)] if counting else []))
        if private and row["status"] == "complete" and "final" in row and not row["final"]:
            league_final.fill(s, row, snap, state)  # a league that finished before the column existed: written once, here
        reported = {str(r["tid"]) for r in reports}
        extras = ({"friend": friend_league.league_extras(row, members, uid, s, snap=snap, state=state, now=now(),
                                                         names=views.team_names(snap, members, uid, reported))} if private else {})
        out = views.home(row, members, uid, snap, state, reported)
        if counting:  # additive, friend leagues only, and only once the trades table exists
            counters = trades_view.home_counters(s, row, members, uid, snap, state, counted[0])
            if counters is not None:
                out["trades"] = counters
        try:
            out["result"] = results.league_result(s, row, uid)
        except SimStoreError:  # the rank tables are not set up: the league page still works, it just has no result yet
            out["result"] = None
        league_reactions.attach(out, s, league_id, members, uid, snap, state)  # only with SIM_REACTIONS_ENABLED; otherwise the answer is untouched
        usernames.attach_league(s, uid, members, out, friend=extras.get("friend"))  # only with USERNAMES_ENABLED; otherwise the answer is untouched
        if league_chat.enabled():  # only with SIM_CHAT_ENABLED; no reads
            out["chat"] = league_chat.availability(row)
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
        state = s.load_state(league_id, snap)
        out = views.lineup(snap, state, str(member["tid"]))
        row = s.get(league_id)
        if real_locks.is_real(row):  # real leagues: each player's kickoff and whether he is locked now, from one read of the week's games
            real_locks.annotate(out, real_locks.load(s, row, state.week, now(), state=state, pids=state.rosters[str(member["tid"])]), snap)
            out.update(real_week.claims_note(s, row, state))  # when claims run next (there are no pickups before then)
            out["bye_warnings"] = real_week.bye_warnings(snap, state, str(member["tid"]))  # a starter on a bye: a warning, never a silent change
        return core.reply(**out)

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
        state = s.load_state(league_id, snap)
        out = views.free_agents(snap, state, str(member["tid"]), q=q, pos=pos, page=page, page_size=page_size)
        row = s.get(league_id)
        if real_locks.is_real(row):
            real_locks.annotate(out["roster"], real_locks.load(s, row, state.week, now(), state=state, pids=state.rosters[str(member["tid"])]), snap)
            out.update(real_week.claims_note(s, row, state))
        return core.reply(**out)

    @router.get("/leagues/{league_id}/transactions")
    @guarded
    def league_transactions(league_id: str, user: dict[str, Any] = Depends(require_user)):
        """The league's waiver adds (winning bids in a bidding league) and the viewer's own claim results. Members only, as every league read."""

        uid, s = uid_of(user), store()
        row, members = loaded(s, league_id)
        member = s.member(league_id, uid)
        if row is None or member is None:
            return core.reply("not_member" if row is not None and row.get("variant") != "private" else "league_not_found")
        if not member.get("tid"):
            return core.reply("league_not_playing")
        snap = core.get_snapshot(s, league_id)
        reported = {str(r["tid"]) for r in s.reports(league_id, reporter_id=uid)}
        names = views.team_names(snap, members, uid, reported)
        state = s.load_state(league_id, snap)
        out = views.transactions(snap, state, str(member["tid"]), names)
        if real_locks.is_real(row):
            out.update(real_week.claims_note(s, row, state))
        return core.reply(**out)

    # ------------------------------------------------- the solo game's screens, from one member's seat
    # Same payloads as /v1/sim/games/{id}/... (the builders are the solo ones, see league_game_view). Members only, read only: nothing here
    # advances the league or writes to it, and what another person queued for the coming week is never in an answer.

    def game_env(**extra: Any) -> dict[str, Any]:
        return {"ok": True, "reason": "", "is_premium": True, "upsell": None, "preview": None, **extra}

    def real_shape(got: Any, kind: str, out: dict[str, Any]) -> dict[str, Any]:
        """A real league's answer: the solo shape with the simulated numbers taken off and each player's real week put on (real_week.decorate)."""

        s, row, _, seen = got
        if not real_locks.is_real(row):
            return out
        shaped = real_week.decorate(out, kind=kind, seen=seen, ctx=real_week.context(s, row, seen.snap, seen.raw, seen.tid, now()))
        if kind == "home" and isinstance(shaped.get("checklist"), list):
            # the solo checklist counts the AI inbox; in a real league the offers are the people's, so it counts the ones waiting for this person
            mine = next((str(m["user_id"]) for m in _members if str(m.get("tid") or "") == seen.tid), "") if (_members := got[2]) else ""
            try:
                waiting = len(trades.rows_of(s, str(row["id"]), statuses=[trades.OPEN], to_user=mine)) if mine and trades.table_ready(s) else 0
            except SimStoreError:
                waiting = 0
            for item in shaped["checklist"]:
                if isinstance(item, dict) and item.get("id") == "offers":
                    item.update({"done": waiting == 0, "severity": "accent" if waiting else "ok",
                                 "detail": f"{waiting} offer{'s' if waiting != 1 else ''} waiting for you." if waiting else "No offers waiting."})
        return shaped

    def game_seen(league_id: str, user: dict[str, Any], have: Mapping[str, Any] | None = None, also: dict[str, Any] | None = None, *, former_ok: bool = False, drafting_ok: bool = False):
        """``(store, row, members, Seen)`` or the reply to send instead. ``have`` is what a page that already read this league gives (``ctx``,
        ``me``, ``state`` and ``reported``, as ``friend_trades_view.centre`` keeps them) so none of it is read twice. ``also`` is ``{"read": fn}``
        for one more read of a friends league that the same round can carry; its answer is left in ``also["out"]``.
        ``former_ok`` (the game, result, recap and wrapped reads only): somebody who left or was removed reads their own old team once the
        league has ENDED, read only. While it runs, and for every other read, they are out as before.
        ``drafting_ok`` (the game read, the trade inbox and the draft's trade assets): a league whose live draft lets people trade
        (``dtrade_v``) is read while it is still ``open``, so the draft room can show the same trade panel as a solo draft."""

        uid, s = uid_of(user), store()
        if have is not None:
            ctx = have["ctx"]
            row, members, member = ctx.league, ctx.members, have["me"]
        else:
            row, members = loaded(s, league_id)
            member = seat_in(members, uid) if row is not None else None  # what ``s.member`` reads, from the list just loaded
            if member is None and former_ok and row is not None and row.get("variant") == "private" and row["status"] == "complete":
                member = next((m for m in members if str(m["user_id"]) == uid and m.get("status") in GONE and m.get("tid")), None)
        if row is None or member is None:
            return core.reply("not_member" if row is not None and row.get("variant") != "private" else "league_not_found")
        if not member.get("tid"):
            return core.reply("league_not_playing")
        if not gview.is_supported(row):
            return core.reply("not_available", message="A league on real NFL players keeps its own pages.")
        if row["status"] not in ("playing", "complete") and not (drafting_ok and trades.draft_trades(row) and not real_locks.is_real(row)):
            return core.reply("league_not_playing")
        snap = core.get_snapshot(s, league_id)
        if have is not None:
            state, reported = have["state"], have["reported"]
        else:
            extra = [also["read"]] if also is not None and row.get("variant") == "private" else []
            state, reported, *rest = together(lambda: s.load_state(league_id, snap), lambda: {str(r["tid"]) for r in s.reports(league_id, reporter_id=uid)}, *extra)
            if rest:
                also["out"] = rest[0]
        names = views.team_names(snap, members, uid, reported)
        return s, row, members, gview.open_view(league_id, row, snap, state, str(member["tid"]), names)

    @router.get("/leagues/{league_id}/game")
    @guarded
    def league_game(league_id: str, user: dict[str, Any] = Depends(require_user)):
        also: dict[str, Any] = {"read": lambda: trades.waiting_players(store(), league_id)}
        got = game_seen(league_id, user, also=also, former_ok=True, drafting_ok=True)
        if isinstance(got, dict):
            return got
        _, row, _, seen = got
        private = row.get("variant") == "private"
        caps = gview.capabilities(row, seen, now(), people_trades=friend_on() and private,
                                  chat=league_chat.availability(row) if league_chat.enabled() else None,
                                  in_trade=also["out"] if private else None)
        if real_locks.is_real(row):
            caps = real_week.real_capabilities(caps, seen.raw)
        if seen.state.status == "drafting":  # the draft timer is not a game: no "next game", no closing time for moves
            caps = {**caps, "next_game_at": None, "commands_close_at": None, "closed": False}
        return real_shape(got, "game", game_env(game=gview.game(seen), capabilities=caps))

    @router.get("/leagues/{league_id}/game/home")
    @guarded
    def league_game_home(league_id: str, user: dict[str, Any] = Depends(require_user)):
        got = game_seen(league_id, user)
        if isinstance(got, dict):
            return got
        seen = got[3]
        if seen.state.status not in ("in_season", "playoffs"):
            return game_env(reason="wrong_phase", phase={"drafting": "draft", "offseason": "offseason"}.get(seen.state.status, "complete"))
        return real_shape(got, "home", {**game_env(), **gview.home_payload(seen), "achievements": {"items": [], "counts": {}}})

    @router.get("/leagues/{league_id}/game/lineup")
    @guarded
    def league_game_lineup(league_id: str, user: dict[str, Any] = Depends(require_user)):
        got = game_seen(league_id, user)
        if isinstance(got, dict):
            return got
        seen = got[3]
        if seen.state.status == "drafting":
            return game_env(reason="wrong_phase", phase="draft")
        return real_shape(got, "lineup", {**game_env(), **gview.lineup_payload(seen)})

    @router.post("/leagues/{league_id}/game/lineup/auto")
    @guarded
    def league_game_lineup_auto(league_id: str, user: dict[str, Any] = Depends(require_user)):
        """"Auto-set best lineup": the solo button, answered by the league's own ``lineup`` command (so it is refused after the cutoff, for a
        stale week and on a real league exactly like a hand-set lineup, and counts as being here)."""

        got = game_seen(league_id, user)
        if isinstance(got, dict):
            return got
        s, seen = got[0], got[3]
        if seen.state.status not in ("in_season", "playoffs"):
            return game_env(reason="wrong_phase")
        body = {"kind": "lineup", "slots": gview.best_lineup_slots(seen), "command_id": f"auto-{secrets.token_hex(8)}", "expected_week": seen.state.week}
        out = core.run_command(s, league_id, uid_of(user), body, now())
        return out if not out.get("ok") else {**game_env(), "duplicate": bool(out.get("duplicate"))}

    @router.get("/leagues/{league_id}/game/players")
    @guarded
    def league_game_players(league_id: str, q: str = "", pos: str = "", status: str = "", team: str = "", sort: str = "projection",
                            page: int = 1, page_size: int = 25, user: dict[str, Any] = Depends(require_user)):
        got = game_seen(league_id, user)
        if isinstance(got, dict):
            return got
        pos = pos.upper()
        if pos and pos not in GAME_POSITIONS and pos not in FLEX_SLOTS:
            raise ValueError("pos must be one of QB, RB, WR, TE, K, DEF, FLEX, WRRB_FLEX, REC_FLEX, SUPER_FLEX.")
        if status not in ("", "available", "rostered", "mine", "injured", "bye"):
            raise ValueError("status must be available, rostered, mine, injured or bye.")
        from modules.sim import game_view

        if sort not in game_view.SORTS:
            raise ValueError("sort must be one of: " + ", ".join(game_view.SORTS))
        return real_shape(got, "players", {**game_env(), **gview.players_payload(got[3], q=q, pos=pos, status=status, team=team, sort=sort, page=page, page_size=page_size)})

    @router.get("/leagues/{league_id}/game/players/{pid}")
    @guarded
    def league_game_player(league_id: str, pid: str, user: dict[str, Any] = Depends(require_user)):
        got = game_seen(league_id, user)
        if isinstance(got, dict):
            return got
        if pid not in got[3].snap.players:
            raise HTTPException(status_code=404, detail="Player not found.")
        return real_shape(got, "player", {**game_env(), **gview.player_payload(got[3], pid)})

    @router.get("/leagues/{league_id}/game/players/{pid}/history")
    @guarded
    def league_game_player_history(league_id: str, pid: str, user: dict[str, Any] = Depends(require_user)):
        got = game_seen(league_id, user)
        if isinstance(got, dict):
            return got
        s, seen = got[0], got[3]
        root = seen.snap.root
        if not any(pid in root.season_view(n).players for n in range(1, max(1, int(root.settings.seasons)) + 1)):
            raise HTTPException(status_code=404, detail="Player not found.")
        return real_shape(got, "history", {**game_env(), **gview.player_history(seen, lambda: s.load_events(league_id), pid), "achievements": []})

    @router.get("/leagues/{league_id}/game/teams/{team_id}")
    @guarded
    def league_game_team(league_id: str, team_id: str, user: dict[str, Any] = Depends(require_user)):
        got = game_seen(league_id, user)
        if isinstance(got, dict):
            return got
        if team_id not in got[3].snap.tids:
            raise HTTPException(status_code=404, detail="Team not found.")
        out = {**game_env(), **gview.team_payload(got[3], team_id)}
        # "Make an offer" goes to this league's own trades page, so it is open when people can trade here (not by the solo game's window).
        if isinstance(out.get("trade"), dict):
            people = friend_on() and got[1].get("variant") == "private"
            out["trade"] = {"open": bool(people), "reason": None if people else "people_trades_off"}
        return real_shape(got, "team", out)

    @router.get("/leagues/{league_id}/game/teams/{team_id}/history")
    @guarded
    def league_game_team_history(league_id: str, team_id: str, user: dict[str, Any] = Depends(require_user)):
        got = game_seen(league_id, user)
        if isinstance(got, dict):
            return got
        s, seen = got[0], got[3]
        if team_id not in seen.snap.tids:
            raise HTTPException(status_code=404, detail="Team not found.")
        return real_shape(got, "history", {**game_env(), **gview.team_history(seen, lambda: s.load_events(league_id), team_id)})

    @router.get("/leagues/{league_id}/game/league")
    @guarded
    def league_game_league(league_id: str, user: dict[str, Any] = Depends(require_user)):
        got = game_seen(league_id, user)
        if isinstance(got, dict):
            return got
        if got[3].state.status == "drafting":
            return game_env(reason="wrong_phase", phase="draft")
        return real_shape(got, "league", {**game_env(), **gview.league_payload(got[3])})

    @router.get("/leagues/{league_id}/game/league/rosters")
    @guarded
    def league_game_rosters(league_id: str, user: dict[str, Any] = Depends(require_user)):
        got = game_seen(league_id, user)
        if isinstance(got, dict):
            return got
        if got[3].state.status == "drafting":
            return game_env(reason="wrong_phase", phase="draft")
        return real_shape(got, "rosters", {**game_env(), **gview.rosters_payload(got[3])})

    @router.get("/leagues/{league_id}/game/draft/trade-assets")
    @guarded
    def league_game_draft_trade_assets(league_id: str, user: dict[str, Any] = Depends(require_user)):
        """What each team could put in a trade right now while the league's draft is on, and every team in the shape of the rosters page,
        read from this member's seat. Only a league whose draft lets people trade has it."""

        got = game_seen(league_id, user, drafting_ok=True)
        if isinstance(got, dict):
            return got
        seen = got[3]
        if seen.state.status != "drafting" or not seen.snap.settings.dtrade_v:
            return game_env(reason="not_available")
        return {**game_env(), **gview.draft_assets_payload(seen)}

    @router.get("/leagues/{league_id}/game/picks")
    @guarded
    def league_game_picks(league_id: str, user: dict[str, Any] = Depends(require_user)):
        got = game_seen(league_id, user)
        if isinstance(got, dict):
            return got
        if not got[3].snap.settings.dynasty:
            return game_env(reason="not_dynasty")
        return {**game_env(), **gview.picks_payload(got[3])}

    @router.get("/leagues/{league_id}/game/recap")
    @guarded
    def league_game_recap(league_id: str, week: int = 0, user: dict[str, Any] = Depends(require_user)):
        """The recap of a played week (the last one by default), as the solo game writes it for this member's team: their game, bench, moves
        and rival line included, never another person's queued moves. Nothing is played to answer it."""

        got = game_seen(league_id, user, former_ok=True)
        if isinstance(got, dict):
            return got
        s, seen = got[0], got[3]
        want = week or max((int(k) for k in seen.raw.recaps), default=0)
        recap = gview.recap_payload(seen, want, lambda: s.load_events(league_id))
        return real_shape(got, "recap", game_env(reason="" if recap else "no_recap", recap=recap, also_played=[]))

    @router.get("/leagues/{league_id}/game/result")
    @guarded
    def league_game_result(league_id: str, user: dict[str, Any] = Depends(require_user)):
        """The solo "season in review" for this member's team once the league is complete: grade, decisions that mattered (what their own
        team would have done), the season review and the final table. The league's own results page keeps the league's final standings."""

        got = game_seen(league_id, user, former_ok=True)
        if isinstance(got, dict):
            return got
        s, seen = got[0], got[3]
        if seen.state.status != "complete":
            return game_env(reason="not_complete", game=gview.game(seen))
        result = gview.result_payload(seen, lambda: s.load_events(league_id))
        return real_shape(got, "result", game_env(result=result, game=gview.game(seen, (result.get("grade") or {}).get("letter")), achievements={"items": [], "counts": {}}))

    @router.get("/leagues/{league_id}/game/wrapped")
    @guarded
    def league_game_wrapped(league_id: str, user: dict[str, Any] = Depends(require_user)):
        """Season Wrapped for this member's team: the whole season once the league is complete, "so far" while it plays."""

        got = game_seen(league_id, user, former_ok=True)
        if isinstance(got, dict):
            return got
        s, seen = got[0], got[3]
        if seen.state.status not in ("in_season", "playoffs", "complete"):
            return game_env(reason="wrong_phase")
        return real_shape(got, "wrapped", game_env(wrapped=gview.wrapped_payload(seen, lambda: s.load_events(league_id))))

    @router.post("/leagues/{league_id}/report-name")
    @guarded
    def report_name(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return core.report_name(store(), league_id, uid_of(user), str(body.get("team_id") or ""), str(body.get("reason") or ""), now())

    # Quick reactions (modules/sim/league_reactions.py): 404 unless SIM_REACTIONS_ENABLED, and a missing table only hides the feature.
    def reaction_call(call: Callable[[LeagueStore], dict[str, Any]]) -> dict[str, Any]:
        if not league_reactions.enabled():
            raise HTTPException(status_code=404, detail="Not Found")
        try:
            return call(store())
        except SimStoreError:
            return league_reactions.say("reactions_unavailable", message="Reactions are not available yet.")
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from None

    @router.get("/leagues/{league_id}/reactions")
    def league_reactions_get(league_id: str, user: dict[str, Any] = Depends(require_user)):
        return reaction_call(lambda s: league_reactions.current_block(s, league_id, uid_of(user)))

    @router.post("/leagues/{league_id}/reactions")
    def league_reactions_set(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return reaction_call(lambda s: league_reactions.react(s, league_id, uid_of(user), body.get("week"), body.get("reaction_id"), now()))

    @router.post("/leagues/reactions/mute")
    def league_reactions_mute(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        muted = body.get("muted")
        if not isinstance(muted, bool):
            raise HTTPException(status_code=422, detail="muted must be true or false.")
        return reaction_call(lambda s: league_reactions.mute(s, uid_of(user), muted, now()))

    # League chat (modules/sim/league_chat.py): 404 unless SIM_CHAT_ENABLED; a missing table only hides the feature. Strangers get ``league_not_found``.
    def chat_call(call: Callable[[LeagueStore], dict[str, Any]]) -> dict[str, Any]:
        if not league_chat.enabled():
            raise HTTPException(status_code=404, detail="Not Found")
        try:
            return call(store())
        except SimStoreError as exc:
            raise_if_busy(exc)  # a service that is busy for a moment is a retry, not chat being off
            return league_chat.say("chat_unavailable")
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from None

    @router.get("/chat/terms")
    def chat_terms(user: dict[str, Any] = Depends(require_user)):
        return chat_call(lambda s: league_chat.terms(s, uid_of(user)))

    @router.post("/chat/terms/accept")
    def chat_terms_accept(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return chat_call(lambda s: league_chat.accept_terms(s, uid_of(user), body, now()))

    @router.post("/chat/prefs")
    def chat_prefs(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return chat_call(lambda s: league_chat.set_off_everywhere(s, uid_of(user), body.get("off"), now()))

    @router.get("/chat/blocks")
    def chat_blocks(user: dict[str, Any] = Depends(require_user)):
        return chat_call(lambda s: league_chat.blocks(s, uid_of(user)))

    @router.post("/chat/blocks/{block_id}/remove")
    def chat_unblock(block_id: int, user: dict[str, Any] = Depends(require_user)):
        return chat_call(lambda s: league_chat.unblock(s, uid_of(user), block_id))

    @router.get("/leagues/{league_id}/chat")
    def chat_read(league_id: str, before: int | None = None, since: int | None = None, limit: int | None = None, user: dict[str, Any] = Depends(require_user)):
        return chat_call(lambda s: league_chat.read(s, league_id, uid_of(user), before=before, since=since, limit=limit))

    @router.post("/leagues/{league_id}/chat")
    def chat_send(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return chat_call(lambda s: league_chat.send(s, league_id, uid_of(user), body, now()))

    @router.post("/leagues/{league_id}/chat/read")
    def chat_mark_read(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return chat_call(lambda s: league_chat.mark_read(s, league_id, uid_of(user), body.get("up_to"), now()))

    @router.post("/leagues/{league_id}/chat/prefs")
    def chat_prefs_here(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return chat_call(lambda s: league_chat.set_off_here(s, league_id, uid_of(user), body.get("off"), now()))

    @router.post("/leagues/{league_id}/chat/mute")
    def chat_mute(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return chat_call(lambda s: league_chat.mute(s, league_id, uid_of(user), body, now()))

    @router.post("/leagues/{league_id}/chat/{message_id}/delete")
    def chat_delete(league_id: str, message_id: int, user: dict[str, Any] = Depends(require_user)):
        return chat_call(lambda s: league_chat.delete_message(s, league_id, uid_of(user), message_id, now()))

    @router.post("/leagues/{league_id}/chat/{message_id}/report")
    def chat_report(league_id: str, message_id: int, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return chat_call(lambda s: league_chat.report(s, league_id, uid_of(user), message_id, body.get("reason"), now()))

    @router.post("/leagues/{league_id}/chat/{message_id}/block")
    def chat_block(league_id: str, message_id: int, user: dict[str, Any] = Depends(require_user)):
        return chat_call(lambda s: league_chat.block(s, league_id, uid_of(user), message_id, now()))

    # The Gauntlet (modules/sim/gauntlet_views.py): 404 unless SIM_GAUNTLET_ENABLED; a missing table only hides the feature.
    def gauntlet_call(call: Callable[[LeagueStore], dict[str, Any]]) -> dict[str, Any]:
        if not gauntlet_on():
            raise HTTPException(status_code=404, detail="Not Found")
        try:
            return call(store())
        except SimStoreError:
            return gauntlet_views.say("gauntlet_unavailable", message="The Gauntlet is not available yet.")
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from None

    @router.get("/gauntlet")
    def gauntlet_state(user: dict[str, Any] = Depends(require_user)):
        return gauntlet_call(lambda s: gauntlet_views.state(s, uid_of(user), now()))

    @router.post("/gauntlet/enter")
    def gauntlet_enter(body: dict[str, Any] | None = Body(default=None), user: dict[str, Any] = Depends(require_user)):
        return gauntlet_call(lambda s: gauntlet_views.enter(s, uid_of(user), (body or {}).get("team_name"), now()))

    @router.post("/gauntlet/leave")
    def gauntlet_leave(user: dict[str, Any] = Depends(require_user)):
        return gauntlet_call(lambda s: gauntlet_views.leave(s, uid_of(user), now()))

    @router.get("/gauntlet/pool")
    def gauntlet_pool(user: dict[str, Any] = Depends(require_user)):
        return gauntlet_call(lambda s: gauntlet_views.pool(s, uid_of(user), now()))

    @router.get("/gauntlet/night/{night}")
    def gauntlet_night(night: int, page: int = 1, page_size: int = 25, user: dict[str, Any] = Depends(require_user)):
        return gauntlet_call(lambda s: gauntlet_views.board(s, uid_of(user), night, page, page_size, now()))

    @router.get("/gauntlet/results")
    def gauntlet_results(user: dict[str, Any] = Depends(require_user)):
        return gauntlet_call(lambda s: gauntlet_views.results(s, uid_of(user), now()))

    # Usernames (modules/sim/usernames.py): 404 unless USERNAMES_ENABLED; a missing table answers "unavailable" and nothing else changes.
    def username_call(call: Callable[[LeagueStore], dict[str, Any]]) -> dict[str, Any]:
        if not usernames.enabled():
            raise HTTPException(status_code=404, detail="Not Found")
        try:
            return call(store())
        except SimStoreError:
            return usernames.say("unavailable")
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from None

    def is_guest(user: dict[str, Any]) -> bool:
        """"Continue as guest": signed in, but without an account. A username belongs to an account."""

        return user.get("is_anonymous") is True

    @router.get("/usernames/me")
    def username_me(user: dict[str, Any] = Depends(require_user)):
        return username_call(lambda s: usernames.view_me(s, uid_of(user), now()))

    @router.get("/usernames/check")
    def username_check(name: str = "", user: dict[str, Any] = Depends(require_user)):
        return username_call(lambda s: usernames.say("account_required", available=False) if is_guest(user) else usernames.check(s, uid_of(user), name, now()))

    @router.get("/usernames/suggestions")
    def username_suggestions(user: dict[str, Any] = Depends(require_user)):
        return username_call(lambda s: usernames.say("account_required", suggestions=[]) if is_guest(user) else usernames.suggestions(s, uid_of(user), now()))

    @router.post("/usernames/me")
    def username_set(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return username_call(lambda s: usernames.say("account_required") if is_guest(user) else usernames.set_username(s, uid_of(user), body.get("username"), now()))

    @router.post("/usernames/report")
    def username_report(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return username_call(lambda s: usernames.report(s, uid_of(user), usernames.find_person(s, uid_of(user), body), str(body.get("reason") or ""), now()))

    # Friends (modules/sim/friends.py, friend_invites.py, friends_views.py): 404 unless FRIENDS_ENABLED (and USERNAMES_ENABLED); a missing table answers
    # "friends_unavailable" and hides the feature; storage that is busy for a moment is a 503 (retry). The friend link PAGE is /friends/add/<token>;
    # the API for it is /friends/link/<token>.
    def friend_call(call: Callable[[LeagueStore], dict[str, Any]]) -> dict[str, Any]:
        if not friends.enabled():
            raise HTTPException(status_code=404, detail="Not Found")
        try:
            return call(store())
        except SimStoreError as exc:
            raise_if_busy(exc)
            return friends.say("friends_unavailable")
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from None

    def lobby_store() -> LobbyStore | None:
        backend = lobbies()
        return LobbyStore(backend) if backend is not None else None

    @router.get("/friends")
    def friends_page(page: int = 1, page_size: int = friends_views.PAGE, user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends_views.page(s, lobby_store(), uid_of(user), now(), number=page, size=page_size))

    @router.get("/friends/count")
    def friends_count(user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends_views.count(s, lobby_store(), uid_of(user)))

    @router.get("/friends/person")
    def friends_person(username: str = "", user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends_views.person(s, lobby_store(), uid_of(user), username, now()))

    @router.post("/friends/report")
    def friends_report(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends_views.report_name(s, lobby_store(), uid_of(user), body, now()))

    @router.get("/friends/blocks")
    def friends_blocks(user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends_views.blocked_list(s, uid_of(user)))

    @router.post("/friends/blocks/remove")
    def friends_unblock(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends_views.unblock(s, uid_of(user), body))

    @router.get("/social/chats")
    def social_chats_read(user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: social_chats.chats(s, uid_of(user)))

    @router.get("/friends/find")
    def friends_find(username: str = "", user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends.find(s, uid_of(user), username, now()))

    @router.get("/friends/suggestions")
    def friends_suggestions(user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends_views.suggestions(s, uid_of(user), now()))

    @router.post("/friends/suggestions/hide")
    def friends_hide_suggestion(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends_views.hide_suggestion(s, uid_of(user), body, now()))

    @router.post("/friends/age")
    def friends_age(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends.set_age(s, uid_of(user), body, now()))

    @router.post("/friends/requests")
    def friends_send(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends.send_request(s, uid_of(user), body, now()))

    @router.post("/friends/requests/accept")
    def friends_accept(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends.accept_request(s, uid_of(user), body, now()))

    @router.post("/friends/requests/decline")
    def friends_decline(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends.decline_request(s, uid_of(user), body, now()))

    @router.post("/friends/requests/cancel")
    def friends_cancel(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends.cancel_request(s, uid_of(user), body, now()))

    @router.post("/friends/remove")
    def friends_remove(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends.remove_friend(s, uid_of(user), body, now()))

    @router.post("/friends/block")
    def friends_block(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends.block(s, uid_of(user), body, now()))

    @router.post("/friends/settings")
    def friends_settings(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends.set_allow_requests(s, uid_of(user), body.get("allow_requests"), now()))

    @router.post("/friends/link/reset")
    def friends_link_reset(user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends.reset_link(s, uid_of(user), now()))

    @router.get("/friends/link/{token}")
    def friends_link_open(token: str, user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends.open_link(s, uid_of(user), token, now()))

    @router.post("/friends/link/{token}/add")
    def friends_link_add(token: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends.add_by_link(s, uid_of(user), token, body, now()))

    @router.get("/friends/invite-sheet/{code}")
    def friends_invite_sheet(code: str, user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friends_views.invite_sheet(s, lobby_store(), uid_of(user), code, now()))

    @router.post("/friends/invites")
    def friends_invite(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friend_invites.invite(s, lobby_store(), uid_of(user), body, now()))

    @router.post("/friends/invites/decline")
    def friends_invite_decline(body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return friend_call(lambda s: friend_invites.decline(s, uid_of(user), lobby_store(), body))

    @router.post("/leagues/{league_id}/commands")
    @guarded
    def league_command(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return core.run_command(store(), league_id, uid_of(user), body, now())


    # ---------------------------------------------------------- commissioner tools
    # One route family for the host of a started friend league (modules/sim/friend_commissioner.py). Same answer shape as every route here:
    # 200 with ``{ok, reason, message?, ...}``; 422 for a malformed body. A person who is not in the league gets ``league_not_found``.

    def lobbies():
        try:
            return lobby_backend_factory() if lobby_backend_factory is not None else None
        except SimStoreError:
            return None  # the lobby's copy of the name is a courtesy; the league is the truth

    def tool(call: Callable[[LeagueStore], dict[str, Any]]) -> dict[str, Any]:
        if not friend_on():
            return commissioner.say("friend_leagues_unavailable")
        return call(store())

    @router.post("/leagues/{league_id}/commissioner/rename")
    @guarded
    def commissioner_rename(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return tool(lambda s: commissioner.rename(s, lobbies(), league_id, uid_of(user), body, now()))

    @router.post("/leagues/{league_id}/commissioner/rules")
    @guarded
    def commissioner_rules(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return tool(lambda s: commissioner.set_switches(s, lobbies(), league_id, uid_of(user), body, now()))

    @router.post("/leagues/{league_id}/commissioner/week-length")
    @guarded
    def commissioner_week_length(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return tool(lambda s: commissioner.week_length(s, league_id, uid_of(user), body, now()))

    @router.post("/leagues/{league_id}/commissioner/game-time")
    @guarded
    def commissioner_game_time(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return tool(lambda s: commissioner.game_time(s, league_id, uid_of(user), body, now()))

    @router.post("/leagues/{league_id}/commissioner/extend")
    @guarded
    def commissioner_extend(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return tool(lambda s: commissioner.extend(s, league_id, uid_of(user), body, now()))

    @router.post("/leagues/{league_id}/commissioner/pause")
    @guarded
    def commissioner_pause(league_id: str, user: dict[str, Any] = Depends(require_user)):
        return tool(lambda s: commissioner.pause(s, league_id, uid_of(user), now()))

    @router.post("/leagues/{league_id}/commissioner/resume")
    @guarded
    def commissioner_resume(league_id: str, user: dict[str, Any] = Depends(require_user)):
        return tool(lambda s: commissioner.resume(s, league_id, uid_of(user), now()))

    @router.post("/leagues/{league_id}/commissioner/teams/{team_id}/remove")
    @guarded
    def commissioner_remove(league_id: str, team_id: str, user: dict[str, Any] = Depends(require_user)):
        return tool(lambda s: commissioner.release_member(s, league_id, uid_of(user), team_id, now(), bar=True))

    @router.post("/leagues/{league_id}/commissioner/teams/{team_id}/hand-to-ai")
    @guarded
    def commissioner_hand_to_ai(league_id: str, team_id: str, user: dict[str, Any] = Depends(require_user)):
        return tool(lambda s: commissioner.release_member(s, league_id, uid_of(user), team_id, now(), bar=False))

    @router.post("/leagues/{league_id}/commissioner/teams/{team_id}/open")
    @guarded
    def commissioner_open_seat(league_id: str, team_id: str, user: dict[str, Any] = Depends(require_user)):
        return tool(lambda s: commissioner.open_seat(s, league_id, uid_of(user), team_id, now()))

    @router.post("/leagues/{league_id}/commissioner/teams/{team_id}/close")
    @guarded
    def commissioner_close_seat(league_id: str, team_id: str, user: dict[str, Any] = Depends(require_user)):
        return tool(lambda s: commissioner.close_seat(s, league_id, uid_of(user), team_id, now()))

    @router.post("/leagues/{league_id}/commissioner/teams/{team_id}/invite-back")
    @guarded
    def commissioner_invite_back(league_id: str, team_id: str, user: dict[str, Any] = Depends(require_user)):
        return tool(lambda s: commissioner.invite_back(s, league_id, uid_of(user), team_id, now()))

    @router.post("/leagues/{league_id}/commissioner/teams/{team_id}/make-commissioner")
    @guarded
    def commissioner_transfer(league_id: str, team_id: str, user: dict[str, Any] = Depends(require_user)):
        return tool(lambda s: commissioner.transfer(s, league_id, uid_of(user), team_id, now()))


    # ---------------------------------------------------------------- trades between people
    # Friends leagues only (modules/sim/friend_trades.py). Same answer shape as every route here: 200 with ``{ok, reason, message?, ...}``, 422 for a
    # malformed body. Every change takes a ``command_id`` (a double tap answers ``duplicate: true``); a league without the trades table answers
    # ``not_available`` and a ranked league ``people_trades_not_available``.

    def trade_call(call: Callable[[LeagueStore], dict[str, Any]]) -> dict[str, Any]:
        if not friend_on():
            return commissioner.say("friend_leagues_unavailable")
        return call(store())

    @router.get("/leagues/{league_id}/trades")
    @guarded
    def trade_centre(league_id: str, partner: str = "", user: dict[str, Any] = Depends(require_user)):
        kept: dict[str, Any] = {}
        out = trade_call(lambda s: trades_view.centre(s, league_id, uid_of(user), partner, now(), kept))
        if not out.get("ok"):
            return out
        got = game_seen(league_id, user, kept or None)  # a real NFL league's trade page reads the same real week as its other pages (no projection or grade of the model)
        return out if isinstance(got, dict) else real_shape(got, "trades", out)

    @router.post("/leagues/{league_id}/trades/offer")
    @guarded
    def trade_offer(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return trade_call(lambda s: trades.make_offer(s, league_id, uid_of(user), body, now()))

    @router.post("/leagues/{league_id}/trades/{trade_id}/accept")
    @guarded
    def trade_accept(league_id: str, trade_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return trade_call(lambda s: trades.accept(s, league_id, uid_of(user), trade_id, body, now()))

    @router.post("/leagues/{league_id}/trades/{trade_id}/decline")
    @guarded
    def trade_decline(league_id: str, trade_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return trade_call(lambda s: trades.decline(s, league_id, uid_of(user), trade_id, body, now()))

    @router.post("/leagues/{league_id}/trades/{trade_id}/cancel")
    @guarded
    def trade_cancel(league_id: str, trade_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return trade_call(lambda s: trades.cancel(s, league_id, uid_of(user), trade_id, body, now()))

    @router.post("/leagues/{league_id}/trades/{trade_id}/counter")
    @guarded
    def trade_counter(league_id: str, trade_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return trade_call(lambda s: trades.counter(s, league_id, uid_of(user), trade_id, body, now()))

    @router.post("/leagues/{league_id}/trades/{trade_id}/approve")
    @guarded
    def trade_approve(league_id: str, trade_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return trade_call(lambda s: trades.approve(s, league_id, uid_of(user), trade_id, body, now()))

    @router.post("/leagues/{league_id}/trades/{trade_id}/veto")
    @guarded
    def trade_veto(league_id: str, trade_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return trade_call(lambda s: trades.veto(s, league_id, uid_of(user), trade_id, body, now()))

    # ----------------------------------------- the solo trade screen's answers, for a league seat (trades with the AI teams)
    # Same shapes as /v1/sim/games/{id}/trades/preview, /inbox and /block (modules/sim/friend_ai_trades_view.py). An offer to an AI team goes through
    # ``POST /leagues/{id}/trades/offer`` as before and is answered later (``answer_by``); a real NFL league keeps to people (``ai_trades_not_available``).
    previews = live_draft.Limiter(*live_draft.READ_LIMIT, clock=clock_s)

    @router.post("/leagues/{league_id}/game/trades/preview")
    @guarded
    def league_trade_preview(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        if not friend_on():
            return commissioner.say("friend_leagues_unavailable")
        if not previews.allow(uid_of(user)):
            return JSONResponse(status_code=429, content=live_draft.say("rate_limited"))
        return {**game_env(), **ai_trades_view.preview(store(), league_id, uid_of(user), body, now())}

    @router.get("/leagues/{league_id}/game/inbox")
    @guarded
    def league_inbox(league_id: str, user: dict[str, Any] = Depends(require_user)):
        return trade_call(lambda s: {**game_env(), **ai_trades_view.inbox(s, league_id, uid_of(user), now())})

    @router.post("/leagues/{league_id}/game/inbox/{item_id}/respond")
    @guarded
    def league_inbox_respond(league_id: str, item_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return trade_call(lambda s: {**game_env(), **ai_trades_view.respond(s, league_id, uid_of(user), item_id, body, now())})

    @router.get("/leagues/{league_id}/game/block")
    @guarded
    def league_block(league_id: str, user: dict[str, Any] = Depends(require_user)):
        return trade_call(lambda s: {**game_env(), **ai_trades_view.block_view(s, league_id, uid_of(user), now())})

    @router.put("/leagues/{league_id}/game/block")
    @guarded
    def league_block_set(league_id: str, body: dict[str, Any] = Body(...), user: dict[str, Any] = Depends(require_user)):
        return trade_call(lambda s: {**game_env(), **ai_trades_view.set_block(s, league_id, uid_of(user), body, now())})
