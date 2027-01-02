"""The solo trade screen's answers, from a friend league seat: a preview, the inbox, the block.

``POST /leagues/{id}/game/trades/preview``, ``GET /leagues/{id}/game/inbox``, ``POST /leagues/{id}/game/inbox/{item}/respond`` and
``GET`` / ``PUT /leagues/{id}/game/block`` answer in the shapes ``/games/{id}/trades/preview``, ``/inbox`` and ``/block`` answer in (same field
names, built by the same solo builders), so the solo trades screen can be pointed at a league. What differs is said in extra fields, never by
changing one: an offer to an AI team is answered later (``answer_by``), a partner says ``is_ai``, a block entry says whose it is.

Privacy: a preview against a PERSON's team gives the fairness read and the players' public grades, never that person's private data and never a
guess at what they will decide (``verdict`` is null). The AI's own verdict is what the solo game already shows: its reason, never a rating.
"""

from __future__ import annotations

import secrets
from datetime import datetime
from typing import Any, Mapping

from modules.sim import friend_ai_trades as fai
from modules.sim import friend_trades as ft
from modules.sim import game_view as view
from modules.sim import game_home as home
from modules.sim import league_core as core
from modules.sim import league_game_view as gview
from modules.sim import league_views, real_locks
from modules.sim.game_ai import offer_message
from modules.sim.game_eval import Evaluator
from modules.sim.game_need import position_report
from modules.sim.league_store import LeagueStore

HINTS_MAX = 8


def _seen(ctx: ft.Ctx, user_id: str, mine: str):
    """(the solo builders' stripped view of this seat, the real state, the names this person may see)."""

    reported = {str(r["tid"]) for r in ctx.leagues.reports(ctx.lid, reporter_id=user_id)}
    names = league_views.team_names(ctx.snap, ctx.members, user_id, reported)
    state = ctx.leagues.load_state(ctx.lid, ctx.snap)
    return gview.open_view(ctx.lid, ctx.league, ctx.snap, state, mine, names), state, names


def _gate(leagues: LeagueStore, league_id: str, user_id: str, now: datetime):
    ctx, me, err = ft.gate(leagues, league_id, user_id)
    if err:
        return None, None, err
    if not gview.is_supported(ctx.league) or real_locks.is_real(ctx.league):  # a real NFL league keeps its trades to people
        return None, None, ft.say("ai_trades_not_available")
    ft.settle(ctx, now, apply=False)
    return ctx, me, None


def _who(ctx: ft.Ctx, names: Mapping[str, str], tid: str) -> dict[str, Any]:
    ai = ctx.held_by(tid) is None
    return {"team_id": tid, "name": names.get(tid, f"Team {tid}"), "is_ai": ai, "persona_id": ctx.snap.team(tid).persona_id if ai else None}


def _needs(ctx: ft.Ctx, state: Any, mine: str, give: list[str], get: list[str]) -> dict[str, Any]:
    n = ft.needs(ctx.snap, state, mine, give, get)
    return {"team_id": mine, "drops_needed": n["required"], "over_by": n["over"], "must_drop_positions": sorted(n["surplus"])}


# ------------------------------------------------------------------------- preview


def verdict_json(seen: gview.Seen, verdict: Any) -> dict[str, Any]:
    """The solo route's own ``_verdict_json``: the verdict, its counter's players as rows."""

    out = verdict.to_dict()
    if verdict.counter:
        out["counter"] = {"give": view.players_for(seen.snap, seen.state, verdict.counter["give"]),
                          "get": view.players_for(seen.snap, seen.state, verdict.counter["get"])}
    return out


def preview(leagues: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """What a deal looks like before it is sent: for an AI team the solo verdict (what it would say on the state as it is now; the real answer
    comes later and is judged then), for a person's team the fairness read only. Writes nothing."""

    partner = body.get("partner")
    if not isinstance(partner, str) or not partner or len(partner) > 6:
        raise ValueError("partner must be a team id.")
    give, get = ft._pids(body, "give", low=1, high=99), ft._pids(body, "get", low=1, high=99)
    ctx, me, err = _gate(leagues, league_id, user_id, now)
    if err:
        return err
    mine = str(me["tid"])
    if partner == mine:
        return ft.say("same_team")
    if partner not in ctx.snap.tids:
        return ft.say("partner_not_found")
    if len(give) > ft.MAX_ASSETS or len(get) > ft.MAX_ASSETS:
        return ft.say("too_many_assets")
    ft._check_players(ctx.snap, [*give, *get])
    seen, state, names = _seen(ctx, user_id, mine)
    closed = ft.phase_closed(ctx.snap, state, ctx.rules)
    if closed:
        return ft.say(closed)
    other = ctx.held_by(partner)
    if other is None:  # an AI team: the solo rules first (the shape, whose players they are, the season cap), as when the offer is made
        refused = fai.refuse(ctx, state, mine, partner, give, get, user_id, repeat=False)
        if refused:
            return refused
    row = {"from_tid": mine, "to_tid": partner, "give": give, "get": get, "from_drops": []}
    if not ft.players_ok(state, row):
        return ft.say("players_moved")
    read = ft.fair_read(ctx.snap, state, row)
    out: dict[str, Any] = {
        "partner": _who(ctx, names, partner), "executed": False, "trade": None, "verdict": None,
        "fair": {"read": read["read"], "favors_team_id": read["favors_tid"], "text": ft.fair_text(read, names)},
        "give": view.players_for(seen.snap, seen.state, give), "get": view.players_for(seen.snap, seen.state, get),
        "needs": _needs(ctx, state, mine, give, get),
    }
    if other is not None:
        return ft.reply(**out)  # a person: the read of the deal and the players, and nothing about what they would do
    verdict = fai.desk_for(ctx, state, mine).verdict(partner, give, get)
    out["verdict"] = verdict_json(seen, verdict)
    out["answer"] = {"expected_hours": {"min": fai.MIN_HOURS, "max": fai.MAX_HOURS}, "text": fai.ANSWER_TEXT}
    return ft.reply(**out)


# -------------------------------------------------------------------------- inbox


def _items(ctx: ft.Ctx, user_id: str, mine: str, seen: gview.Seen, state: Any, names: Mapping[str, str]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """(offers to answer, offers out) as the solo inbox reads them, from the table (an expired or impossible one is not shown)."""

    rows = [r for r in ft.rows_of(ctx.leagues, ctx.lid, statuses=(ft.OPEN,))
            if user_id in (str(r.get("from_user") or ""), str(r.get("to_user") or "")) and ft.invalid_reason(ctx, r, state, expiry=True) is None]
    players = lambda pids: view.players_for(seen.snap, seen.state, pids)  # noqa: E731
    incoming, outgoing = [], []
    for r in rows:
        side = ft.ai_side(r)
        if str(r.get("to_user") or "") == user_id:
            fair = r.get("fair") or {}
            frm = _who(ctx, names, str(r["from_tid"]))
            message = (fair.get("note") or offer_message(ctx.snap, str(r["from_tid"]))) if side else f"{frm['name']} sent you an offer."
            item = {"id": str(r["id"]), "type": "trade_offer", "kind": "counter" if r.get("counter_of") else "offer",
                    "from": frm, "you_give": players(r["get"]), "you_get": players(r["give"]), "message": message,
                    "expires_week": int(r["expires_week"]) - 1, "needs": _needs(ctx, state, mine, [str(p) for p in r["get"]], [str(p) for p in r["give"]])}
            if fair.get("via_block"):
                item["via_block"] = True
            if ft.draft_trades(ctx.league):
                item.update(view.open_draft_offer_fields())
            incoming.append(item)
        else:
            at = fai.answer_at(ctx.league, r) if side == "to" else None
            outgoing.append({"id": str(r["id"]), "type": "trade_offer_out", "to": _who(ctx, names, str(r["to_tid"])), "you_give": players(r["give"]),
                             "you_get": players(r["get"]), "expires_week": int(r["expires_week"]) - 1, "to_ai": side == "to",
                             "answer_by": ft.iso(at) if at else None, "paused": bool(ctx.league.get("paused_at")) and side == "to"})
            if ft.draft_trades(ctx.league):
                outgoing[-1].update(view.open_draft_offer_fields())
    return incoming, outgoing


def inbox(leagues: LeagueStore, league_id: str, user_id: str, now: datetime) -> dict[str, Any]:
    ctx, me, err = _gate(leagues, league_id, user_id, now)
    if err:
        return err
    mine = str(me["tid"])
    seen, state, names = _seen(ctx, user_id, mine)
    incoming, outgoing = _items(ctx, user_id, mine, seen, state, names)
    return ft.reply(items=incoming, outgoing=outgoing)


def respond(leagues: LeagueStore, league_id: str, user_id: str, item_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Accept or decline an offer from the inbox. ``make_room`` is a player of yours to cut if the roster would go over the limit (a league has
    one way to make room: a cut). Same answer as the solo route plus ``status`` (an accepted deal may wait for the commissioner)."""

    action = body.get("action")
    if action not in ("accept", "decline"):
        raise ValueError("action must be 'accept' or 'decline'.")
    ctx, me, err = _gate(leagues, league_id, user_id, now)
    if err:
        return err
    state = leagues.load_state(ctx.lid, ctx.snap)
    command = body.get("command_id") if isinstance(body.get("command_id"), str) else f"inbox-{item_id}-{action}"
    week = body.get("expected_week") if isinstance(body.get("expected_week"), int) and not isinstance(body.get("expected_week"), bool) else state.week
    room = body.get("make_room")
    asked = {"command_id": command, "expected_week": week, **({"drops": [str(room)]} if action == "accept" and room else {})}
    out = (ft.accept if action == "accept" else ft.decline)(leagues, league_id, user_id, item_id, asked, now)
    if not out.get("ok"):
        return out
    seen, state, names = _seen(ctx, user_id, str(me["tid"]))
    incoming, outgoing = _items(ctx, user_id, str(me["tid"]), seen, state, names)
    row = ft.row_of(leagues, ctx.lid, item_id)
    done = out.get("status") == "accepted"
    trade = ({"team_a": str(row["from_tid"]), "team_b": str(row["to_tid"]), "give": [str(p) for p in row["give"]], "get": [str(p) for p in row["get"]],
              "source": "people" if not ft.ai_side(row) else "ai_offer"} if done and row else None)
    return ft.reply(executed=done, trade=trade, status=out.get("status"), duplicate=bool(out.get("duplicate")), auto_at=out.get("auto_at"),
                    items=incoming, outgoing=outgoing)


# --------------------------------------------------------------------------- block


def _mine_offers_from_block(ctx: ft.Ctx, user_id: str) -> int:
    return sum(1 for r in ft.rows_of(ctx.leagues, ctx.lid, statuses=(ft.OPEN,), to_user=user_id) if (r.get("fair") or {}).get("via_block"))


def block_view(leagues: LeagueStore, league_id: str, user_id: str, now: datetime) -> dict[str, Any]:
    """The solo block answer for this seat: ``mine``, and ``league``: every team shopping, the AI teams' derived blocks (``is_ai`` true) and the
    players people put on theirs (``is_ai`` false, ``stance`` null). A block is public in a league, so every seat reads the same."""

    ctx, me, err = _gate(leagues, league_id, user_id, now)
    if err:
        return err
    mine = str(me["tid"])
    seen, state, names = _seen(ctx, user_id, mine)
    if state.status == "drafting" and seen.snap.settings.block:
        return ft.reply("wrong_phase", message=ft.MESSAGES["wrong_phase"], phase="draft")
    people = set(ctx.by_tid)
    out = home.block_view(seen.snap, seen.state, seen.seed, skip=people)
    if not out.get("enabled"):
        return ft.reply(**out)
    for entry in out["league"]:
        entry["is_ai"] = True
    ev = Evaluator(seen.snap, seen.state)
    owners = state.owner_map()
    report = position_report(seen.snap, ev)
    week = max(state.week, 1)
    for tid in sorted(people - {mine}, key=lambda t: (len(t), t)):
        held = set(state.holdings(tid))
        on = [(pid, v) for pid, v in sorted(state.block.items(), key=lambda kv: (int(kv[1].get("week") or 0), kv[0])) if pid in held]
        if not on:
            continue
        hints = {v.get("looking_for") for _, v in on}
        out["league"].append({
            "team_id": tid, "name": names.get(tid, f"Team {tid}"), "is_ai": False, "stance": None, "looking_for": next(iter(hints)) if len(hints) == 1 else None,
            "needs": [p["pos"] for p in report[tid] if p["level"] == "need"],
            "items": [{"asset": view.player_row(seen.snap, seen.state, ev, pid, owners, week=week), "why": "On the block", "looking_for": v.get("looking_for")} for pid, v in on]})
    out["offers_from_block"] = _mine_offers_from_block(ctx, user_id)
    return ft.reply(**out)


def set_block(leagues: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Put a player on your block or take him off: the league's own ``block`` command (refused in the five minutes before a game, like every
    command), so the log carries it and every seat sees it. Answers the new block, as the solo route does."""

    ctx, me, err = _gate(leagues, league_id, user_id, now)
    if err:
        return err
    state = leagues.load_state(ctx.lid, ctx.snap)
    command = body.get("command_id") if isinstance(body.get("command_id"), str) else f"block-{secrets.token_hex(8)}"
    week = body.get("expected_week") if isinstance(body.get("expected_week"), int) and not isinstance(body.get("expected_week"), bool) else state.week
    out = core.run_command(leagues, league_id, user_id,
                           {"kind": "block", "asset_id": body.get("asset_id"), "on": bool(body.get("on")), "looking_for": body.get("looking_for") or None,
                            "command_id": command, "expected_week": week}, now)
    return out if not out.get("ok") else block_view(leagues, league_id, user_id, now)


__all__ = ["preview", "inbox", "respond", "block_view", "set_block", "verdict_json"]
