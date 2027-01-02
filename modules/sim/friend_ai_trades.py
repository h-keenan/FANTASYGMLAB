"""Trading with the AI teams of a private friend league: the solo trade desk, with a delay.

A friend league is the solo game shared, so an AI team trades exactly as it does in the solo game: ``TradeDesk`` (its archetype, needs, posture,
untouchables, the singleton rules and the season trade cap) and ``generate_offers`` (the same search, the same rate, the same trade block). What
changes is the clock. An answer is not instant: it arrives 1 to 8 hours after the offer, at a time that is a fixed function of (league, trade id),
and never later than halfway from the offer to the next game, so every offer is answered before the next week is played (the timer answers whatever
is still waiting right before it plays one). Nothing is stored for it: the time is computed. A paused league has no next game, so its answers wait
(the pause time is added back after, as for the commissioner's review clock).

Where things live (no new column and no new table)
-------------------------------------------------
* A row of ``sim_league_trades`` with a null account on its AI side is an offer to or from an AI team. A null account alone can also mean a deleted
  one, so the row says it too: ``created_command`` starts with ``ai:`` (``friend_trades.ai_side``). The AI team's seat is "held by nobody": the moment a
  person takes it, the row ends as ``seat_changed``, and a person who leaves ends theirs the same way.
* The answer is one of three writes, each a conditional update from ``open`` so two timers (or a timer and a read) cannot both apply it:
  accept (the league's normal path, through the commissioner's review when it is on), decline (the row closes; the reason is kept in ``fair.answer``,
  the solo reason text), counter (a new linked offer FROM the AI team, ``counter_of`` set, exactly like a person's counter; the new row is
  inserted first under a fixed id, then the old one closes, so a crash between the two is healed by the next answer, which computes the same thing).
* The answer is judged on the state as it is AT answer time, deterministically (the desk's noise is per week and team, never per offer).
* AI teams send offers to people after a week is played (``offers_after_week``): the solo search from each person's seat, as normal incoming offers.
  Their ids are fixed, so a second timer pass writes nothing; a failure there never touches the week (the caller swallows it).
* A real NFL league keeps to people: its AI valuation would not be the real game's, so an offer to an AI team there is refused, said plainly.
"""

from __future__ import annotations

import hashlib
import uuid
from datetime import datetime, timedelta
from typing import Any, Mapping, Sequence

from modules.sim import friend_clock as clock
from modules.sim import friend_trades as ft
from modules.sim import league_core as core
from modules.sim.game_ai import AI_SEASON_TRADE_CAP, TradeDesk, Verdict, offer_message, validate_offer
from modules.sim.game_engine import generate_offers
from modules.sim.game_eval import Evaluator, team_params
from modules.sim.game_state import Emitter, GameState
from modules.sim.game_types import SINGLETON_POSITIONS, GameError, GameSnapshot
from modules.sim.league_store import TRADES, LeagueStore, iso, parse_time
from modules.sim.store import CONFLICT, SimStoreError
from modules.sim.types import is_pick_id

MIN_HOURS, MAX_HOURS = 1, 8  # an answer comes this long after the offer, unless the next game is nearer (then halfway)
ANSWER_COMMAND = "ai:answer"
DRAFT_ANSWER_SECONDS = 5
SEAT_STEP = 7919  # each person's offers are searched under their own seed, so the same AI teams do not offer the same week to everybody
ANSWER_TEXT = "The AI team answers within a day, and always before the next game. You will see the answer here."
DRAFT_ANSWER_TEXT = "The AI team answers in a few seconds. You will see the answer here."


# ------------------------------------------------------------------ the clock


def delay_seconds(league_id: str, trade_id: str) -> int:
    """1 to 8 hours, a fixed function of (league, trade id): the same offer is always answered at the same moment."""

    h = int(hashlib.sha256(f"{league_id}:{trade_id}:answer".encode()).hexdigest()[:12], 16)
    return MIN_HOURS * 3600 + h % ((MAX_HOURS - MIN_HOURS) * 3600 + 1)


def _paused_back(league: Mapping[str, Any], row: Mapping[str, Any]) -> int:
    """Seconds of pause since the offer was made (the answer clock does not run while paused, as the commissioner's review clock does not)."""

    return max(0, clock.pause_used(league) - int(row.get("pause_used_at_accept") or 0))


def answer_at(league: Mapping[str, Any], row: Mapping[str, Any]) -> datetime | None:
    """When the AI answers this offer, or None while the league is paused (it has no next game then). Never later than halfway from the offer to
    the next game (not counting time the league was paused), so it is always before that game."""

    if ft.draft_trades(league):  # a draft moves by the minute: an AI team answers within seconds (the answer is a fixed function of the offer, so it is the same whenever it is read)
        return parse_time(row["created_at"]) + timedelta(seconds=DRAFT_ANSWER_SECONDS)
    if league.get("paused_at") or not league.get("next_due_at"):
        return None
    made, due = parse_time(row["created_at"]), parse_time(league["next_due_at"])
    back = _paused_back(league, row)
    half = max(0.0, ((due - made).total_seconds() - back) / 2)
    at = made + timedelta(seconds=min(float(delay_seconds(str(row["league_id"]), str(row["id"]))), half) + back)
    return min(at, max(due, made))


def is_due(league: Mapping[str, Any], row: Mapping[str, Any], now: datetime) -> bool:
    at = answer_at(league, row)
    return at is not None and now >= at


def reply_extras(league: Mapping[str, Any], row: Mapping[str, Any]) -> dict[str, Any]:
    """What an offer to an AI team tells the person who made it: that an AI team answers it, and when to look."""

    at = answer_at(league, row)
    return {"to_ai": True, "answer_by": iso(at) if at else None, "paused": bool(league.get("paused_at")), "answer_text": DRAFT_ANSWER_TEXT if ft.draft_trades(league) else ANSWER_TEXT}


# --------------------------------------------------------------- views of the table


def seat_view(ctx: ft.Ctx, state: GameState, tid: str) -> GameSnapshot:
    """The snapshot with ``tid`` as "you": the solo desk judges a deal from the AI team's side against whoever is "you" (the person who offered)."""

    return core.viewer_snapshot(ctx.snap, ctx.lid, tid).view_for(state)


def desk_for(ctx: ft.Ctx, state: GameState, tid: str) -> TradeDesk:
    return TradeDesk(Evaluator(seat_view(ctx, state, tid), state), int(ctx.league["seed"]), state.week)


# ------------------------------------------------------------------ an AI team's drops


def ai_drops(snap: GameSnapshot, state: GameState, tid: str, leaving: Sequence[str], arriving: Sequence[str]) -> list[str]:
    """Who an AI team drops so a trade fits its roster: the players it values least (never a starter, never its only kicker or defense) from the
    roster as it would be, exactly as many as ``friend_trades.needs`` says it must. A person names their own drops; an AI team never leaves it open."""

    need = ft.needs(snap, state, tid, leaving, arriving)
    if need["required"] <= 0:
        return []
    ev = Evaluator(snap, state)
    params = team_params(snap, tid, state)
    pool = list(need["after"])
    starters = {pid for _, pid in ev.best_lineup(pool, max(state.week, 1))[0] if pid}

    def cheap(p: str) -> tuple[float, str]:
        return (ev.worth(params, p), p)

    out: list[str] = []
    for pos, n in sorted(need["surplus"].items()):
        out += sorted((p for p in pool if snap.players[p].pos == pos), key=cheap)[:n]
    for allow_starters in (False, True):
        left = need["required"] - len(out)
        if left <= 0:
            break
        held = {pos: sum(1 for p in pool if snap.players[p].pos == pos) for pos in SINGLETON_POSITIONS}
        spare = sorted((p for p in pool if p not in out and (allow_starters or p not in starters)
                        and not (snap.players[p].pos in held and held[snap.players[p].pos] <= 1)), key=cheap)
        out += spare[:left]
    return out


# ------------------------------------------------------------ before an offer is stored


def refuse(ctx: ft.Ctx, state: GameState, mine: str, partner: str, give: Sequence[str], get: Sequence[str], user_id: str, *,
           repeat: bool = True) -> dict[str, Any] | None:
    """The solo rules for an offer to an AI team, checked before the row is stored: the shape and ownership (``validate_offer``), the season trade
    cap, and one offer per team and week (``repeat`` False: a preview, which may look at a deal made before). Raises ``ValueError`` for a client mistake (HTTP 422), as the solo route does."""

    try:
        validate_offer(seat_view(ctx, state, mine), state, partner, give, get)
    except GameError as err:
        return ft.reply(err.code, message=str(err), **err.detail)
    if state.trades_made[partner] >= AI_SEASON_TRADE_CAP:
        return ft.say("partner_trade_limit")
    if not repeat:
        return None
    key = (partner, tuple(sorted(give)), tuple(sorted(get)))
    for r in ft.rows_of(ctx.leagues, ctx.lid, user=user_id):
        if ft.ai_side(r) == "to" and int(r["week"]) == state.week and (str(r["to_tid"]), tuple(sorted(r["give"])), tuple(sorted(r["get"]))) == key:
            return ft.say("duplicate_offer")
    return None


# ---------------------------------------------------------------------- the answer


def _answer_json(verdict: Verdict | None, code: str, reason: str, chips: Sequence[str] = ()) -> dict[str, Any]:
    return {"decision": verdict.decision if verdict else "decline", "code": code, "reason": reason, "chips": list(chips),
            "counter_note": verdict.counter_note if verdict else None}


def _decline(ctx: ft.Ctx, row: Mapping[str, Any], now: datetime, answer: dict[str, Any]) -> bool:
    fair = {**(row.get("fair") or {}), "answer": answer}
    return ft._set(ctx.leagues, str(row["id"]), {"status": ft.OPEN},
                   {"status": "declined", "closed_reason": "declined", "closed_at": iso(now), "closed_command": ANSWER_COMMAND, "fair": fair})


def _counter(ctx: ft.Ctx, state: GameState, row: Mapping[str, Any], verdict: Verdict, now: datetime) -> bool | None:
    """The AI team's counter: a new open offer FROM it to the person, linked to theirs. None when the counter is not a deal that can be written."""

    new_id = str(uuid.uuid5(uuid.NAMESPACE_URL, f"{ctx.lid}:ai-counter:{row['id']}"))
    new = {"id": new_id, "league_id": ctx.lid, "from_tid": str(row["to_tid"]), "to_tid": str(row["from_tid"]), "from_user": None, "to_user": row["from_user"],
           "give": [str(p) for p in verdict.counter["get"]], "get": [str(p) for p in verdict.counter["give"]], "from_drops": [], "to_drops": [],
           "status": ft.OPEN, "week": state.week, "expires_week": state.week + ft.EXPIRES_AFTER_GAMES, "counter_of": str(row["id"]),
           "created_at": iso(now), "created_command": f"{ft.AI_MARK}counter:{row['id']}"}
    if not new["give"] or not new["get"] or (not ctx.snap.settings.dtrade_v and any(is_pick_id(p) for p in (*new["give"], *new["get"]))) or not ft.players_ok(state, new):
        return None
    new["fair"] = {**ft.fair_read(ctx.snap, state, new), "note": verdict.counter_note}
    ok, err = ctx.leagues.b.insert(TRADES, new)  # first: a crash after this leaves the old offer open, and the next answer finds the same row
    if not ok and err != CONFLICT:
        raise SimStoreError(err)
    fair = {**(row.get("fair") or {}), "answer": _answer_json(verdict, verdict.reason_code, verdict.reason, verdict.chips)}
    return ft._set(ctx.leagues, str(row["id"]), {"status": ft.OPEN},
                   {"status": "declined", "closed_reason": "countered", "closed_at": iso(now), "closed_command": ANSWER_COMMAND, "countered_by": new_id, "fair": fair})


def _accept(ctx: ft.Ctx, state: GameState, row: dict[str, Any], now: datetime) -> dict[str, Any]:
    """The AI team takes the deal: the league's normal path, as a person's accept (the commissioner's review when it is on and neither manager
    is the commissioner), the AI's own drops named from the roster as it is now."""

    drops = ai_drops(ctx.snap, state, str(row["to_tid"]), row["get"], row["give"])
    if state.status == "drafting":  # no review during a draft (friend_trades.accept)
        return ft.apply_row(ctx, row, from_status=ft.OPEN, how="draft" if ctx.rules["trade_review"] == "commissioner" else "none", now=now, actor_tid=None, actor_user=None,
                            to_drops=drops, command=ANSWER_COMMAND)
    if ctx.rules["trade_review"] == "commissioner" and ctx.host not in (str(row["from_user"] or ""), str(row["to_user"] or "")):
        return ft._agree_for_review(ctx, row, state, drops, ANSWER_COMMAND, now, None)
    how = "commissioner_own" if ctx.rules["trade_review"] == "commissioner" else "none"
    return ft.apply_row(ctx, row, from_status=ft.OPEN, how=how, now=now, actor_tid=None, actor_user=None, to_drops=drops, command=ANSWER_COMMAND)


def answer(ctx: ft.Ctx, row: Mapping[str, Any], now: datetime, *, force: bool = False) -> bool:
    """Answer one open offer to an AI team if its answer is due (or ``force``: the timer, right before a week). True when this call changed the row.
    Safe to call twice and from two processes at once: every write is a conditional update from ``open``."""

    if row["status"] != ft.OPEN or ft.ai_side(row) != "to":
        return False
    if not force and not is_due(ctx.league, row, now):
        return False
    fresh = ft.row_of(ctx.leagues, ctx.lid, str(row["id"]))
    if fresh is None or fresh["status"] != ft.OPEN:
        return False
    row = fresh
    state = ctx.leagues.load_state(ctx.lid, ctx.snap)
    bad = ft.invalid_reason(ctx, row, state, expiry=True)
    if bad:
        return ft._close(ctx, row, ft.OPEN, bad[0], bad[1], now)
    ai = str(row["to_tid"])
    if state.trades_made[ai] >= AI_SEASON_TRADE_CAP:
        return _decline(ctx, row, now, _answer_json(None, "partner_trade_limit", ft.MESSAGES["partner_trade_limit"]))
    desk = desk_for(ctx, state, str(row["from_tid"]))
    verdict = desk.verdict(ai, [str(p) for p in row["give"]], [str(p) for p in row["get"]])
    if verdict.decision == "counter" and verdict.counter:
        done = _counter(ctx, state, row, verdict, now)
        if done is not None:
            return bool(done)
        verdict = Verdict("decline", verdict.reason_code, verdict.reason, chips=verdict.chips)  # a counter that cannot be written is a no
    if verdict.decision != "accept":
        return _decline(ctx, row, now, _answer_json(verdict, verdict.reason_code, verdict.reason, verdict.chips))
    out = _accept(ctx, state, dict(row), now)
    if out.get("ok", True) and out.get("status") in ("accepted", ft.REVIEW, ft.APPLYING):
        return True
    reason = str(out.get("reason") or "")
    if reason in ("busy", "week_mismatch", "offer_closed", ""):  # somebody else answered it, or the log is busy: look again next time
        return False
    return ft._close(ctx, row, ft.OPEN, "void", reason, now)  # the deal cannot fit (a roster, a deadline): the person is told why


def _ready(store: LeagueStore, league: Mapping[str, Any]) -> bool:
    return (league.get("variant") == "private" and league.get("real_season") is None and league.get("status") == "playing"
            and clock.available(league) and ft.table_ready(store))


def answer_before_week(store: LeagueStore, league: Mapping[str, Any], now: datetime) -> int:
    """The timer, right before it plays a week: every offer to an AI team that is still waiting is answered now, due or not. Returns how many."""

    if not _ready(store, league):
        return 0
    ctx = ft.load_ctx(store, league)
    n = 0
    for row in ft.rows_of(store, ctx.lid, statuses=(ft.OPEN,)):
        if ft.ai_side(row) == "to" and answer(ctx, row, now, force=True):
            n += 1
    return n


# ----------------------------------------------------------- offers from AI teams


def _scratch(state: GameState) -> GameState:
    """A throwaway copy of the state for the search: the solo search emits its offers as events, and these must change nothing real."""

    new = GameState.__new__(GameState)
    new.__dict__.update(state.__dict__)
    new._marks = {t: list(seat["untouchable"]) for t, seat in state.seats.items() if seat.get("untouchable")}  # the search still sees who is Untouchable
    new.seats = {}  # the solo search offers to "the user" only when the game has no seats
    new.offers = []
    return new


def offers_after_week(store: LeagueStore, league: Mapping[str, Any], now: datetime) -> int:
    """After a week is played: AI teams send offers to the people of the league, as the solo game does (same search, same rate, same trade block),
    from each person's seat. Never to a seat an AI GM runs, never from a team a person holds. Idempotent: the ids are fixed, so a second pass writes
    nothing. Returns the offers written. The caller treats any failure as nothing to do: a week is never held up by this."""

    if not _ready(store, league):
        return 0
    ctx = ft.load_ctx(store, league)
    state = store.load_state(ctx.lid, ctx.snap)
    if state.status != "in_season" or ft.phase_closed(ctx.snap, state, ctx.rules):
        return 0
    week, seed = state.week, int(league["seed"])
    held = set(ctx.by_tid)
    live = ft.rows_of(store, ctx.lid, statuses=ft.LIVE)
    locked = ft._others_locked(live, "")
    pairs = [(r["from_tid"], r["to_tid"]) for r in live if r["status"] == ft.OPEN]
    used: set[str] = set()  # an AI team makes one offer a week, to one person
    made = 0
    for tid in sorted(held, key=lambda t: (len(t), t)):
        if (state.seats.get(tid) or {}).get("mode") != "human":
            continue
        snap = seat_view(ctx, state, tid)
        scratch = _scratch(state)
        em = Emitter(scratch, snap)
        generate_offers(em, snap, scratch, seed + SEAT_STEP * int(tid), week, skip=held | used)
        for ev in em.events:
            if ev["type"] != "inbox_offer":
                continue
            p = ev["payload"]
            ai, give, get = str(p["team"]), [str(x) for x in p["give"]], [str(x) for x in p["get"]]
            row = {"id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{ctx.lid}:ai-offer:{week}:{ai}:{tid}")), "league_id": ctx.lid, "from_tid": ai, "to_tid": tid,
                   "from_user": None, "to_user": str(ctx.by_tid[tid]["user_id"]), "give": give, "get": get, "from_drops": [], "to_drops": [],
                   "status": ft.OPEN, "week": week, "expires_week": week + 1, "counter_of": None, "created_at": iso(now),
                   "created_command": f"{ft.AI_MARK}offer:{week}"}
            if (any(is_pick_id(x) for x in (*give, *get)) or any(x in locked for x in (*give, *get)) or not ft.players_ok(state, row)
                    or state.trades_made[ai] >= AI_SEASON_TRADE_CAP or sum(1 for pr in pairs if set(pr) == {ai, tid}) >= ft.MAX_OPEN_PER_PAIR):
                continue
            row["fair"] = {**ft.fair_read(ctx.snap, state, row), "note": str(p.get("message") or offer_message(snap, ai)), "via_block": list(p.get("via_block") or []) or None}
            ok, err = store.b.insert(TRADES, row)
            if ok:
                made += 1
                used.add(ai)
                pairs.append((ai, tid))
                ft._alert_offer(ctx, row)
            elif err != CONFLICT:
                raise SimStoreError(err)
            else:
                used.add(ai)  # written by an earlier pass: still this team's offer of the week
    return made


DRAFT_OFFERS_PER_PERSON = 3  # in a whole draft: the same limit as a solo draft (game_draft_trade.MAX_DRAFT_OFFERS)


def offers_during_draft(store: LeagueStore, league: Mapping[str, Any], now: datetime) -> int:
    """While a live draft is on: AI teams may offer a person a deal (the solo draft's own search, ``game_draft_trade.find_offer``, from each person's
    seat). The chance is per pick and per person, a fraction of the solo chance so it comes to about the same number over a draft; a person has at
    most one such offer waiting and ``DRAFT_OFFERS_PER_PERSON`` in the whole draft. Never to a seat an AI GM runs, never from a team a person holds,
    and AI teams do not trade with each other. Idempotent (fixed row ids). Returns the offers written; the caller treats a failure as nothing to do."""

    from modules.sim import game_draft_trade

    if not (ft.draft_trades(league) and league.get("real_season") is None and league.get("variant") == "private" and clock.available(league) and ft.table_ready(store)):
        return 0
    ctx = ft.load_ctx(store, league)
    state = store.load_state(ctx.lid, ctx.snap)
    if state.status != "drafting" or state.room is None or state.room["state"] != "live":
        return 0
    held = set(ctx.by_tid)
    live = ft.rows_of(store, ctx.lid, statuses=ft.LIVE)
    locked = ft._others_locked(live, "")
    every = ft.rows_of(store, ctx.lid)
    used: set[str] = set()
    made = 0
    teams = max(1, len(ctx.snap.tids))
    for tid in sorted(held, key=lambda t: (len(t), t)):
        if (state.seats.get(tid) or {}).get("mode") != "human":
            continue
        user = str(ctx.by_tid[tid]["user_id"])
        mine = [r for r in every if str(r.get("to_user") or "") == user and str(r.get("created_command") or "").startswith(f"{ft.AI_MARK}draft:")]
        if len(mine) >= DRAFT_OFFERS_PER_PERSON or any(r["status"] == ft.OPEN for r in mine):
            continue
        snap = seat_view(ctx, state, tid)
        found = game_draft_trade.find_offer(snap, state, int(league["seed"]) + SEAT_STEP * int(tid), odds=game_draft_trade.OFFER_ODDS / teams, skip=frozenset(held | used))
        if found is None:
            continue
        ai, give, get = found
        row = {"id": str(uuid.uuid5(uuid.NAMESPACE_URL, f"{ctx.lid}:ai-draft-offer:{state.pick_index}:{ai}:{tid}")), "league_id": ctx.lid, "from_tid": ai, "to_tid": tid,
               "from_user": None, "to_user": user, "give": give, "get": get, "from_drops": [], "to_drops": [], "status": ft.OPEN, "week": state.week,
               "expires_week": state.week + ft.EXPIRES_AFTER_GAMES, "counter_of": None, "created_at": iso(now), "created_command": f"{ft.AI_MARK}draft:{state.pick_index}"}
        if (any(x in locked for x in (*give, *get)) or not ft.players_ok(state, row) or state.trades_made[ai] >= AI_SEASON_TRADE_CAP):
            continue
        row["fair"] = {**ft.fair_read(ctx.snap, state, row), "note": game_draft_trade.message(snap, state, ai, give, get), "via_block": None}
        ok, err = store.b.insert(TRADES, row)
        if ok:
            made += 1
            used.add(ai)
            ft._alert_offer(ctx, row)
        elif err != CONFLICT:
            raise SimStoreError(err)
        else:
            used.add(ai)
    return made


def draft_tick(store: LeagueStore, league: Mapping[str, Any], now: datetime) -> None:
    """After a pick of a live draft: answer the offers to AI teams that are due, end what stopped being true, and let an AI team make an offer.
    Best effort: a pick is never held up by this (the caller swallows a failure)."""

    if not (ft.draft_trades(league) and ft.table_ready(store)):
        return
    ft.settle(ft.load_ctx(store, league), now, apply=True)
    offers_during_draft(store, league, now)


__all__ = ["draft_tick", "offers_during_draft", "answer", "answer_at", "answer_before_week", "ai_drops", "delay_seconds", "is_due", "offers_after_week", "refuse", "reply_extras", "desk_for", "seat_view"]
