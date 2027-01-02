"""Which bench players should have started a week, and for whom: the swaps behind "N points sat on your bench".

Read from a stored week (the recap's ``your_game``: every starter's and bench player's real points), no replay. The best lineup the slots allow
is picked with the same ``pick_lineup`` that gave the week its ``optimal_pts``; whoever is in it but sat comes in, whoever started but is not in
it goes out. Each one in is paired with one out he could really replace, so a receiver is never shown against a kicker, and the gains of the
pairs add up to exactly the points left on the bench."""

from __future__ import annotations

from typing import Any, Mapping, Sequence

from modules.sim.lineup import SlotPlan, pick_lineup
from modules.sim.types import FLEX_SLOTS


def _can_fill(pos: str, slot: str | None) -> bool:
    return slot == pos or pos in FLEX_SLOTS.get(slot or "", ())


def missed_swaps(slots: Sequence[str], game: Mapping[str, Any]) -> list[dict[str, Any]]:
    """``[{"in": row, "out": row | None, "gain": points}]``, biggest gain first. ``out`` is None for a slot that was left empty.

    Empty when the week has nothing to show, or when the stored rows cannot explain the points left (a recap lists ten bench players at most):
    a swap that does not add up is not shown."""

    if "optimal_pts" not in game or "your_pts" not in game:
        return []
    starters = list(game.get("starters") or ())
    rows = {r["player"]["id"]: r for r in [*starters, *(game.get("bench") or ())] if r.get("player")}
    started = [r["player"]["id"] for r in starters if r.get("player")]
    best = {pid for _, pid in pick_lineup(SlotPlan(slots), [(float(r["pts"]), pid, r["player"]["pos"]) for pid, r in rows.items()])[0] if pid}
    ins = sorted((rows[p] for p in best if p not in started), key=lambda r: (-r["pts"], r["player"]["id"]))
    outs: list[Mapping[str, Any]] = [r for r in starters if not r.get("player") or r["player"]["id"] not in best]
    pairs: list[tuple[Mapping[str, Any], Mapping[str, Any] | None]] = []
    # Like for like first, then anyone whose slot he fits, then the rest: those two trade places through a flex spot.
    for fits in (
        lambda i, o: bool(o.get("player")) and o["player"]["pos"] == i["player"]["pos"],
        lambda i, o: _can_fill(i["player"]["pos"], o.get("slot")),
        lambda i, o: True,
    ):
        for i in list(ins):
            hit = min((o for o in outs if fits(i, o)), key=lambda o: o["pts"], default=None)
            if hit is not None:
                ins.remove(i)
                outs.remove(hit)
                pairs.append((i, hit if hit.get("player") else None))
    if ins:
        return []
    swaps = [{"in": i, "out": o, "gain": round(float(i["pts"]) - (float(o["pts"]) if o else 0.0), 2)} for i, o in pairs]
    left = float(game["optimal_pts"]) - float(game["your_pts"])
    if not swaps or abs(sum(s["gain"] for s in swaps) - left) > 0.06:
        return []
    return sorted(swaps, key=lambda s: (-s["gain"], s["in"]["player"]["id"]))
