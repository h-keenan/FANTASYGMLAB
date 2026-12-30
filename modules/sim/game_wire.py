"""Waiver rules other than "worst record first" (friend leagues only): a rolling order and a season budget with hidden bids.

``GameSettings.waiver_mode`` is ``worst`` (what every game has always played, and the only mode this module never touches), ``rolling`` or
``bidding``. The league's running state, the order and the money left, is ``GameState.wire``. It is not stored anywhere else: it starts
from the draft order and the budget size in the settings, and the only things that change it are the payloads of ``waiver_result`` events
(``rolled`` moves a team to the back, ``paid`` takes money off its budget). So a resumed league, a replayed log and a league that went
through a checkpoint all hold the same numbers, and ``wire`` is empty (and out of the digest) for a league that plays the default.

Rolling: the start order is the reverse of the draft order. Claims settle one at a time, always for the first team in the order that still has
one waiting; a team whose claim goes through moves to the back, and the next claim is settled with the new order. A claim that fails costs
nothing.

Bidding: every team has the same season budget (100 or 200). A claim carries a hidden whole-number bid, 0 allowed. Each team's claims settle in
the order it queued them; of the claims every team has next in line, the highest bid is settled first, a bid that is more than the money left
is refused as ``over_budget`` (money is checked again at every claim), and a claim for a player somebody already got fails as ``taken`` as
always. Equal bids go to the team that is worse in the standings (``game_engine.waiver_order``, which ends in the team's fixed coin), then
to the claim queued first. The winner pays its own bid.
"""

from __future__ import annotations

from typing import Any, Mapping

from modules.sim.game_setup import draft_order
from modules.sim.game_types import GameSnapshot
from modules.sim.rng import WorldRng

MODES = ("worst", "rolling", "bidding")
BUDGETS = (100, 200)
DEFAULT_BUDGET = 100
MAX_BID = 1000  # a sanity bound on what a request may carry; the money left is the real limit


def mode(snap: GameSnapshot) -> str:
    return snap.settings.waiver_mode


def initial(snap: GameSnapshot) -> dict[str, Any]:
    """What a league holds before its first claim settles."""

    m = mode(snap)
    if m == "rolling":
        return {"order": list(reversed(draft_order(snap)[: snap.settings.teams]))}
    if m == "bidding":
        return {"budget": {t.tid: snap.settings.waiver_budget for t in snap.teams}}
    return {}


def read(snap: GameSnapshot, state: Any) -> dict[str, Any]:
    """The running state without changing anything (the initial one before the first event)."""

    return state.wire or initial(snap)


def ensure(snap: GameSnapshot, state: Any) -> dict[str, Any]:
    if not state.wire:
        state.wire = initial(snap)
    return state.wire


def order(snap: GameSnapshot, state: Any) -> list[str]:
    return list(read(snap, state).get("order") or [])


def left(snap: GameSnapshot, state: Any, tid: str) -> int:
    return int((read(snap, state).get("budget") or {}).get(tid, 0))


def apply(state: Any, snap: GameSnapshot, p: Mapping[str, Any]) -> None:
    """Fold one settled claim into the running state (called by the ``waiver_result`` handler, so replay and resume share it)."""

    if not p.get("ok"):
        return
    wire = ensure(snap, state)
    tid = p["team"]
    if p.get("rolled") and tid in wire.get("order", ()):
        wire["order"] = [t for t in wire["order"] if t != tid] + [tid]
    if p.get("paid"):
        wire["budget"][tid] = int(wire["budget"][tid]) - int(p["paid"])


def ai_bid(snap: GameSnapshot, state: Any, tid: str, claim: Mapping[str, Any], week: int, seed: int) -> int:
    """What an AI GM bids for one claim. From its own claim's value (``gain``, the same number its waiver planner ranks by) and its own
    money alone: never from any person's claims or bids. It spends along the season (about one weekly share of what is left, more for an
    emergency or a big gain, nothing for routine depth), with a small deterministic wobble drawn from the league seed, and never more
    than a third of what it has left."""

    have = left(snap, state, tid)
    why = str(claim.get("why") or "upgrade")
    if have <= 0 or why == "depth":
        return 0
    weeks_left = max(1, snap.settings.total_weeks - week + 1)
    urgency = 1.5 if why == "upgrade" else 3.0
    size = min(2.0, max(0.0, claim.get("gain") or 0.0) / 20.0)
    idx = [t.tid for t in snap.teams].index(tid)
    wobble = 0.8 + 0.4 * WorldRng(seed).stream(week, "gbid", idx).random()
    bid = round(have / weeks_left * urgency * (0.5 + size / 2.0) * wobble)
    return max(0, min(bid, have, max(1, have // 3)))


__all__ = ["MODES", "BUDGETS", "DEFAULT_BUDGET", "MAX_BID", "mode", "initial", "read", "ensure", "order", "left", "apply", "ai_bid"]
