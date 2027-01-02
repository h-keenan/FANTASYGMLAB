"""AI teams' offers to the user while a draft is under way (``dtrade_v`` 1). Pure: events in, events out; nothing is read but the snapshot and state.

An offer is only made when the user goes on the clock (a solo draft resolves every AI pick at once, so that is the one quiet moment), with a
chance well under one, at most one offer waiting, and at most ``MAX_DRAFT_OFFERS`` in a whole draft, so it is never every pick. The deal itself is
the season engine's own search (``TradeDesk.find_deal`` with the user as partner): a deal the AI team wants AND the user is not robbed in, judged by the
same valuation, consensus floor and trade limits as any other AI offer, with the draft's roster rule added. A deal must move at least one pick, or
it is not a draft offer. AI teams never trade among themselves while a draft is under way (only this module and the user's own offers write a trade).
"""

from __future__ import annotations

from typing import Any

from modules.sim import draft_slots
from modules.sim.game_ai import MAX_OFFERS_PER_WEEK, TradeDesk, offer_message
from modules.sim.game_eval import Evaluator, team_params
from modules.sim.game_state import Emitter, GameState
from modules.sim.game_types import GameSnapshot
from modules.sim.rng import WorldRng
from modules.sim.types import is_pick_id

OFFER_ODDS = 0.3  # of the user's turns (one in three or four)
MAX_DRAFT_OFFERS = MAX_OFFERS_PER_WEEK  # in a whole draft, the existing "offers per window" limit
MIN_PICKS_IN = 2  # none before the user has seen the room


def _overall(snap: GameSnapshot, state: GameState, pid: str) -> float | None:
    if not is_pick_id(pid):
        return None
    n = draft_slots.overall_of(snap, state, pid)
    if n is not None:
        return float(n)
    return None


def kind_of(snap: GameSnapshot, state: GameState, give: list[str], get: list[str]) -> str:
    """From the user's side: ``up`` (the user is offered an earlier pick than the one they send), ``down`` (a later one), else ``swap``."""

    sent = [x for x in (_overall(snap, state, p) for p in give) if x is not None]
    got = [x for x in (_overall(snap, state, p) for p in get) if x is not None]
    if sent and got:
        return "up" if min(got) < min(sent) else "down" if min(got) > min(sent) else "swap"
    return "swap"


def message(snap: GameSnapshot, state: GameState, tid: str, ai_gives: list[str], ai_gets: list[str]) -> str:
    """From the AI team's side (``ai_gives`` goes to the user). The AI moving up is the user's ``down``."""

    name = snap.team(tid).name
    k = kind_of(snap, state, ai_gets, ai_gives)  # the user's side
    if k == "down":
        return f"{name} want to move up to your pick."
    if k == "up":
        return f"{name} want to move down and give you an earlier pick."
    return offer_message(snap, tid)


def maybe_offer(em: Emitter, snap: GameSnapshot, state: GameState, seed: int) -> bool:
    """Write at most one ``inbox_offer`` for the user now. True when one was written. Safe to call any number of times at the same moment: the
    chance is keyed to the pick number, and an offer already waiting ends the search."""

    if not snap.settings.dtrade_v or state.seats:
        return False
    ph = draft_slots.phase(state)
    if ph is None:
        return False
    if state.offers or state.draft_offers >= MAX_DRAFT_OFFERS:
        return False
    index = state.pick_index if ph == "startup" else int(state.offseason["pick_index"])
    if index < MIN_PICKS_IN:
        return False
    rng = WorldRng(seed)
    if float(rng.stream(index, "gdtoffer", 0).random()) > OFFER_ODDS:
        return False
    user = snap.user_team.tid
    ev = Evaluator(snap, state)
    desk = TradeDesk(ev, seed, 0)
    order = rng.stream(index, "gdtoffer", 1).permutation(len(snap.tids))
    for ti in order:
        tid = snap.tids[int(ti)]
        if tid == user:
            continue
        params = team_params(snap, tid, state)
        if params.activity <= 0 or state.trades_made[tid] >= params.max_trades:
            continue
        deal = desk.find_deal(tid, [user], to_user=True)
        if deal is None:
            continue
        _, give, get, _, _ = deal
        if not any(is_pick_id(p) for p in [*give, *get]):
            continue
        em.emit(state.week, "engine", "inbox_offer", id=f"o{state.seq}", team=tid, give=list(give), get=list(get), expires_week=state.week,
                message=message(snap, state, tid, list(give), list(get)), draft=True, kind=kind_of(snap, state, list(get), list(give)))
        return True
    return False


def offer_state(snap: GameSnapshot, state: GameState, offer: dict[str, Any]) -> tuple[bool, str]:
    """(still open, why not): an offer ends the moment an asset is gone (a pick used, a player moved)."""

    user = snap.user_team.tid
    ai = offer["team"]

    def has(tid: str, pid: str) -> bool:
        return state.pick_owner.get(pid) == tid if is_pick_id(pid) else state.where(tid, pid) is not None

    for pid in offer["give"]:
        if not has(ai, pid):
            return False, "pick_used" if is_pick_id(pid) and draft_slots.is_slot_id(snap, pid) else "moved"
    for pid in offer["get"]:
        if not has(user, pid):
            return False, "pick_used" if is_pick_id(pid) and draft_slots.is_slot_id(snap, pid) else "moved"
    for pid in [*offer["give"], *offer["get"]]:
        if draft_slots.refusal(snap, state, pid):
            return False, "on_clock"
    return True, ""
