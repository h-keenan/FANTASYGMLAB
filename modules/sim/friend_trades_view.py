"""What the trade centre tells a manager (``GET /v1/sim/leagues/{id}/trades``) and the counters on the league home.

Privacy, in one place: an open (or declined, cancelled, expired) offer is shown to its two people and nobody else. What the whole league sees
is a trade that was agreed (waiting for the commissioner, or done), the same facts the change log already says. Nothing here carries an account
id, a seed, a rating or a value: players come with a letter grade, a position, the NFL team, the bye week and the public projection, the same as
anywhere else in the Sim. The fairness read is a direction in three coarse steps (``friend_trades.fair_read``).
"""

from __future__ import annotations

from datetime import datetime
from typing import Any, Mapping

from modules.sim import draft_slots, friend_rules
from modules.sim import friend_trades as ft
from modules.sim import game_grades, league_views
from modules.sim.game_ai import AI_SEASON_TRADE_CAP, offer_message
from modules.sim.friend_ai_trades import ANSWER_TEXT, MAX_HOURS, MIN_HOURS
from modules.sim.game_eval import Evaluator
from modules.sim.game_state import GameState
from modules.sim.game_types import headshot_id
from modules.sim.game_view import pick_asset
from modules.sim.types import is_pick_id
from modules.sim.league_store import GONE, LeagueStore, together
from modules.sim.store import SimStoreError

CLOSED_TEXT = {
    "declined": "Declined.", "cancelled": "Cancelled by the manager who made it.", "countered": "Declined with a counter offer.",
    "vetoed": "The commissioner vetoed this trade.", "expired": "The offer ran out.", "seat_changed": ft.MESSAGES["seat_changed"],
    "players_moved": ft.MESSAGES["players_moved"], "untouchable": ft.MESSAGES["untouchable"], "trade_deadline_passed": ft.MESSAGES["trade_deadline_passed"],
    "trades_closed": ft.MESSAGES["trades_closed"],
}
RECENT = 15
LEAGUE_FEED = 20


def player_row(snap: Any, state: GameState, ev: Evaluator, pid: str) -> dict[str, Any]:
    """A tradeable player as the manager sees him anywhere in the Sim: position, NFL team, bye week, the public projection for the week, a grade."""

    p = snap.players[pid]
    week = max(state.week, 1)
    status = ev.status(pid, week)
    projection = ev.next_proj(pid, week) if ev.roles_on else ev.proj(pid, week)
    return {"id": pid, "headshot_id": headshot_id(pid), "name": p.name, "pos": p.pos, "team": p.nfl_team, "bye_week": snap.bye_of(pid) or None,
            "status": status, "out_weeks": state.out.get(pid, 0), "projection": round(0.0 if status != "healthy" else projection, 1),
            "next_projection": round(projection if ev.roles_on else ev.ros_mean(pid), 1), **game_grades.grade_fields(snap, pid, state.view_no)}


def roster_view(ctx: ft.Ctx, state: GameState, ev: Evaluator, tid: str) -> dict[str, Any]:
    snap = ctx.snap
    starting = {pid for _, pid in state.lineups[tid] if pid}
    out = []
    for squad, pids in (("roster", state.rosters[tid]), ("ir", state.ir.get(tid, [])), ("taxi", state.taxi.get(tid, []))):
        out += [{**player_row(snap, state, ev, p), "squad": squad, "starting": p in starting} for p in pids]
    out.sort(key=lambda r: (r["squad"] != "roster", -r["projection"], r["name"], r["id"]))
    extra = {}
    if snap.settings.dtrade_v and state.status == "drafting":  # the picks of the draft under way that can still move (the one on the clock cannot)
        extra = {"picks": [pick_asset(snap, state, ev, p) for p in draft_slots.picks_sorted(snap, state, tid) if draft_slots.movable(snap, state, p)]}
    return {"team_id": tid, "size": len(state.rosters[tid]), "limit": snap.settings.roster_limit, "players": out, **extra}


def _team(names: Mapping[str, str], tid: str, ctx: ft.Ctx | None = None) -> dict[str, Any]:
    """A team as a page names it. With ``ctx``: also ``is_ai`` (nobody holds the seat) and, for an AI team only, its archetype (public in the solo game too)."""

    out = {"team_id": tid, "name": names.get(tid, f"Team {tid}")}
    if ctx is not None:
        ai = ctx.held_by(tid) is None
        out["is_ai"] = ai
        out["persona_id"] = ctx.snap.team(tid).persona_id if ai else None
    return out


def offer_view(ctx: ft.Ctx, state: GameState, ev: Evaluator, row: Mapping[str, Any], viewer: str, names: Mapping[str, str], now: datetime,
               *, closed_reason: str | None) -> dict[str, Any]:
    """One trade as the viewer reads it. ``can`` says what they may do with it right now (the server checks again when they do it)."""

    snap = ctx.snap
    status = str(row["status"])
    me_out, me_in = str(row.get("from_user") or "") == viewer, str(row.get("to_user") or "") == viewer
    a, b = str(row["from_tid"]), str(row["to_tid"])
    pr = lambda pids: [pick_asset(snap, state, ev, p) if is_pick_id(p) else player_row(snap, state, ev, p) for p in pids]  # noqa: E731
    read = row.get("fair") or {}
    favors = str(read["favors_tid"]) if read.get("favors_tid") else None
    out: dict[str, Any] = {
        "id": str(row["id"]), "status": status, "direction": "outgoing" if me_out else "incoming" if me_in else "league", "week": int(row["week"]),
        "from_team": _team(names, a, ctx), "to_team": _team(names, b, ctx), "give": pr(row["give"]), "get": pr(row["get"]),
        "from_drops": pr(row.get("from_drops") or []), "to_drops": pr(row.get("to_drops") or []), "counter_of": row.get("counter_of"),
        "countered_by": row.get("countered_by"), "created_at": row["created_at"], "closed_at": row.get("closed_at"),
        "fair": {"read": read.get("read", "even"), "favors_team_id": favors, "text": ft.fair_text(read, names)},
        "closed_reason": closed_reason, "closed_text": CLOSED_TEXT.get(closed_reason or "", "") if closed_reason else "",
    }
    if status == ft.OPEN and not ft.draft_trades(ctx.league):  # an offer made in a draft has no week to run out: it ends when a pick or player in it is gone
        out["expires_after_week"] = int(row["expires_week"]) - 1
        out["games_left"] = max(0, int(row["expires_week"]) - state.week)
    held = status in (ft.REVIEW, ft.APPLYING) and row.get("review_result") == "held"  # a real league: agreed, waiting for the week to settle
    if held:
        until, text = ft.held_text(ctx, state, [])
        out["held"] = {"until": until, "text": text}
    elif status in (ft.REVIEW, ft.APPLYING):
        out["review"] = {"waiting": True, "auto_at": ft.auto_at(ctx.league, row), "paused": bool(ctx.league.get("paused_at")),
                         "text": "Waiting for the commissioner. It goes through by itself if nobody answers in time."}
    if status == "accepted":
        out["review_result"] = row.get("review_result") or "none"
    side = ft.ai_side(row)
    if side:
        out["ai"] = ai_block(ctx, row, side, status)
        if side == "to":
            out["answer_by"] = out["ai"]["answer_by"]  # when an offer to an AI team is answered (null while paused, and once it is answered)
        if out["ai"].get("answer") and status == "declined" and closed_reason in ("declined", "countered"):
            out["closed_text"] = out["ai"]["answer"]["reason"] + (" They countered." if closed_reason == "countered" else "")
    deal_open = ft.phase_closed(snap, state, ctx.rules) is None and (ctx.league["status"] == "playing" or ft.draft_trades(ctx.league))
    host_may = bool(ctx.host == viewer and status == ft.REVIEW and not held and not me_out and not me_in)
    out["can"] = {"accept": bool(me_in and status == ft.OPEN and deal_open), "decline": bool(me_in and status == ft.OPEN),
                  "counter": bool(me_in and status == ft.OPEN and deal_open), "cancel": bool(me_out and status == ft.OPEN),
                  "approve": host_may and deal_open, "veto": host_may}
    if status == ft.OPEN and (me_in or me_out):
        yours = ft.needs(snap, state, b if me_in else a, sends(row, me_in), receives(row, me_in))
        out["needs"] = {"drops_needed": yours["required"], "over_by": yours["over"], "must_drop_positions": sorted(yours["surplus"]),
                        "team_id": b if me_in else a, "named_drops": len(row.get("from_drops") or []) if me_out else 0}
    return out


def ai_block(ctx: ft.Ctx, row: Mapping[str, Any], side: str, status: str) -> dict[str, Any]:
    """What a page needs for an offer with an AI team on one side. ``side`` is ``to`` (a person offered to an AI team: ``answer_by`` is when it
    answers; ``answer`` is what it said) or ``from`` (an AI team made the offer: ``note`` is its pitch, ``via_block`` the blocked players it asked for)."""

    from modules.sim import friend_ai_trades as fai  # late: it reads this module

    fair = row.get("fair") or {}
    out: dict[str, Any] = {"side": side, "team_id": str(row["to_tid"] if side == "to" else row["from_tid"])}
    if side == "to":
        at = fai.answer_at(ctx.league, row) if status == ft.OPEN else None
        out |= {"answer_by": ft.iso(at) if at else None, "waiting": status == ft.OPEN, "paused": bool(ctx.league.get("paused_at")) and status == ft.OPEN,
                "answer": fair.get("answer")}
    else:
        out |= {"note": fair.get("note") or offer_message(ctx.snap, str(row["from_tid"])), "via_block": fair.get("via_block")}
    return out


def receives(row: Mapping[str, Any], recipient: bool) -> list[str]:
    """What the viewer's side RECEIVES (the recipient receives ``give``, the offerer ``get``)."""

    return [str(p) for p in (row["give"] if recipient else row["get"])]


def sends(row: Mapping[str, Any], recipient: bool) -> list[str]:
    """What the viewer's side SENDS."""

    return [str(p) for p in (row["get"] if recipient else row["give"])]


def counters(rows: list[Mapping[str, Any]], league: Mapping[str, Any], viewer: str, host: str) -> dict[str, int]:
    """``{incoming, outgoing, waiting}`` for the league home: offers to answer, offers out, and trades waiting for the commissioner that this
    person is in (or, for the commissioner, has to decide)."""

    incoming = sum(1 for r in rows if r["status"] == ft.OPEN and str(r.get("to_user") or "") == viewer)
    outgoing = sum(1 for r in rows if r["status"] == ft.OPEN and str(r.get("from_user") or "") == viewer)
    waiting = 0
    for r in rows:
        if r["status"] in (ft.REVIEW, ft.APPLYING):
            party = viewer in (str(r.get("from_user") or ""), str(r.get("to_user") or ""))
            if party or (host == viewer and not party):
                waiting += 1
    return {"incoming": incoming, "outgoing": outgoing, "waiting": waiting}


def home_rows(leagues: LeagueStore, league: Mapping[str, Any]) -> list[dict[str, Any]] | None:
    """The live offers ``home_counters`` counts, or None when trades are not on (not a friend league, table missing). It needs no game state, so
    a page can ask for it with its other reads."""

    if league.get("variant") != "private" or "host_rev" not in league:
        return None
    try:
        return ft.rows_of(leagues, str(league["id"]), statuses=(ft.OPEN, ft.REVIEW, ft.APPLYING))
    except SimStoreError:
        return None


_ASK = object()


def home_counters(leagues: LeagueStore, league: Mapping[str, Any], members: list[dict[str, Any]], viewer: str, snap: Any, state: GameState,
                  rows: Any = _ASK) -> dict[str, Any] | None:
    """The league home's ``trades`` block, or None when trades are not on (table missing, not a friend league). Reads only: an offer that has
    stopped being possible (it ran out, a seat changed) is not counted, and is closed by the next trade route or timer pass. ``rows`` is what
    ``home_rows`` answered, when the page already asked."""

    if rows is _ASK:
        rows = home_rows(leagues, league)
    if rows is None:
        return None
    active = [m for m in members if m.get("status", "active") not in GONE]
    ctx = ft.Ctx(leagues, league, list(members), snap, ft.rules_of(league), {str(m["user_id"]): m for m in active},
                 {str(m["tid"]): m for m in active if m.get("tid")})
    alive = [r for r in rows if r["status"] != ft.OPEN or ft.invalid_reason(ctx, r, state, expiry=True) is None]
    return {**counters(alive, league, viewer, ctx.host), "deadline": friend_text(ctx.rules), "review": ctx.rules["trade_review"]}


def friend_text(rules: Mapping[str, Any]) -> str:
    return friend_rules.say("trade_deadline", rules["trade_deadline"])


def _soft(read: Any) -> Any:
    """A read that hands back its failure instead of raising it, so the page raises it only where it would have read it."""

    def run() -> Any:
        try:
            return read()
        except Exception as exc:  # noqa: BLE001
            return exc

    return run


def _got(value: Any) -> Any:
    if isinstance(value, Exception):
        raise value
    return value


def centre(leagues: LeagueStore, league_id: str, viewer: str, partner: str, now: datetime, keep: dict[str, Any] | None = None) -> dict[str, Any]:
    """The whole trade centre for one manager: the rules, their roster, who they can trade with (and that team's roster when ``partner`` is
    given), their incoming, outgoing and waiting trades, the recent ones, and every trade the league agreed. ``keep``, when given, is filled with
    what the page loaded (``ctx``, ``me``, ``state``, ``reported``) so a caller that needs the same things does not read them again."""

    ctx, me, err = ft.gate(leagues, league_id, viewer, playing=False)
    if err:
        return err
    fresh = ft.settle(ctx, now, apply=False)  # the live rows it read, when it changed nothing; else None and they are read again
    snap = ctx.snap
    lid = ctx.lid
    reads = [lambda: leagues.load_state(lid, snap), lambda: leagues.reports(lid, reporter_id=viewer)]
    reads += [] if fresh is not None else [lambda: ft.rows_of(leagues, lid, statuses=ft.LIVE)]
    # the lists the page ends with do not depend on anything above: asked with the rest, and a failure is raised only where it was read before
    reads += [_soft(lambda: ft.rows_of(leagues, lid, statuses=ft.DONE, user=viewer, newest=RECENT)),
              _soft(lambda: ft.rows_of(leagues, lid, statuses=ft.DONE, to_user=viewer, newest=RECENT)),
              _soft(lambda: ft.rows_of(leagues, lid, statuses=("accepted",), newest=LEAGUE_FEED))]
    got = together(*reads)
    state, reports = got[0], got[1]
    live = fresh if fresh is not None else got[2]
    done_out, done_in, accepted = got[-3:]
    ev = Evaluator(snap, state)
    reported = {str(r["tid"]) for r in reports}
    names = league_views.team_names(snap, ctx.members, viewer, reported)
    mine = str(me["tid"]) if me.get("tid") else ""
    if keep is not None:
        keep.update(ctx=ctx, me=me, state=state, reported=reported)
    closed = ft.phase_closed(snap, state, ctx.rules) if (ctx.league["status"] == "playing" or ft.draft_trades(ctx.league)) else ("league_complete" if ctx.league["status"] == "complete" else "league_not_playing")
    out: dict[str, Any] = {
        "week": state.week, "open": closed is None, "closed": closed, "closed_text": ft.MESSAGES.get(closed or "", "") if closed else "",
        "rules": {"deadline": {"current": ctx.rules["trade_deadline"], "text": friend_text(ctx.rules), "locked": True},
                  "review": {"current": ctx.rules["trade_review"], "text": friend_rules.say("trade_review", ctx.rules["trade_review"]),
                             "auto_hours": ft.REVIEW_HOURS if ctx.rules["trade_review"] == "commissioner" else None, "locked": True}},
        "limits": {"open_per_person": ft.MAX_OPEN_PER_PERSON, "open_per_pair": ft.MAX_OPEN_PER_PAIR, "offers_per_week": ft.MAX_OFFERS_PER_WEEK,
                   "assets_per_side": ft.MAX_ASSETS, "drops_max": ft.MAX_DROPS, "expires_after_games": ft.EXPIRES_AFTER_GAMES},
        "paused": bool(ctx.league.get("paused_at")), "next_due_at": ctx.league.get("next_due_at"), "is_commissioner": ctx.host == viewer,
        "you": {"team_id": mine, "team_name": names.get(mine), "roster": roster_view(ctx, state, ev, mine) if mine else None},
        "partners": [], "partner": None,
    }
    ai_on = ctx.league.get("real_season") is None  # a real NFL league keeps to people
    for tid in sorted(snap.tids, key=lambda t: (len(t), t)):  # every other team, people and AI teams, each says which
        m = ctx.by_tid.get(tid)
        if tid != mine and (m is not None or ai_on):
            between = sum(1 for r in live if r["status"] == ft.OPEN and {r["from_tid"], r["to_tid"]} == {mine, tid})
            out["partners"].append({**_team(names, tid, ctx), "is_commissioner": bool(m) and str(m["user_id"]) == ctx.host, "open_between": between})
    out["ai_trades"] = {"enabled": ai_on, "answer_hours": {"min": MIN_HOURS, "max": MAX_HOURS}, "season_cap": AI_SEASON_TRADE_CAP, "text": ANSWER_TEXT if ai_on else ft.MESSAGES["ai_trades_not_available"]}
    if partner:
        if partner == mine:
            return ft.say("same_team")
        if partner not in snap.tids:
            return ft.say("partner_not_found")
        if partner not in ctx.by_tid and not ai_on:
            return ft.say("ai_trades_not_available")
        out["partner"] = {**_team(names, partner, ctx), "roster": roster_view(ctx, state, ev, partner)}

    def view(r: Mapping[str, Any]) -> dict[str, Any]:
        return offer_view(ctx, state, ev, r, viewer, names, now, closed_reason=r.get("closed_reason") if r["status"] in ft.DONE else None)

    mine_rows = [r for r in live if viewer in (str(r.get("from_user") or ""), str(r.get("to_user") or ""))]
    out["incoming"] = [view(r) for r in mine_rows if r["status"] == ft.OPEN and str(r.get("to_user") or "") == viewer]
    out["outgoing"] = [view(r) for r in mine_rows if r["status"] == ft.OPEN and str(r.get("from_user") or "") == viewer]
    waiting = [r for r in live if r["status"] in (ft.REVIEW, ft.APPLYING) and (r["id"] in {m["id"] for m in mine_rows} or ctx.host == viewer)]
    out["waiting"] = [view(r) for r in waiting]

    def newest_first(rows: list[dict[str, Any]]) -> list[dict[str, Any]]:
        return sorted(rows, key=lambda r: (str(r["created_at"]), str(r["id"])), reverse=True)

    done = [*_got(done_out), *_got(done_in)]
    out["recent"] = [view(r) for r in newest_first(done)[:RECENT]]
    agreed = [*(r for r in live if r["status"] in (ft.REVIEW, ft.APPLYING)), *_got(accepted)]
    out["league"] = [view(r) for r in newest_first(agreed)[:LEAGUE_FEED]]
    out["counters"] = counters(live, ctx.league, viewer, ctx.host)
    return ft.say(**out)


__all__ = ["centre", "home_counters", "home_rows", "counters", "offer_view", "roster_view", "player_row"]
