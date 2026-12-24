"""The Season Wrapped "rival" card: the opponent a manager's season was most tied up with, from head-to-head results alone.

Shared by the real-league deck (``modules.wrapped_real``) and the Fantasy Sim deck (``game_wrapped``) so both pick the same way. The Fantasy Sim keeps its own
copy of the function (``game_rival.py`` in the sim package) because that package may not import real-league modules and
real-league code may not import it; ``tests/test_sim_game_rival.py`` fails if the two ever pick differently.
Nothing here is invented: it only groups the games already played by opponent.

Pick: the opponent met most often; ties go to the smallest total margin (the tightest series), then the name. With no repeat
meetings that is simply the opponent of the closest single game, so ``meetings`` is 1 and the client says "Closest matchup".
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence


def rival_data(games: Sequence[Mapping[str, Any]]) -> dict[str, Any] | None:
    """``games``: dicts with ``week``, ``pts``, ``opp_pts``, ``opponent`` (a name). Games with no opponent score are ignored."""

    by_opp: dict[str, list[Mapping[str, Any]]] = {}
    for g in games:
        name = g.get("opponent")
        if not name or g.get("opp_pts") is None or g.get("pts") is None:
            continue
        by_opp.setdefault(str(name), []).append(g)
    if not by_opp:
        return None

    def margin(rows: Sequence[Mapping[str, Any]]) -> float:
        return sum(abs(float(r["pts"]) - float(r["opp_pts"])) for r in rows)

    name, rows = min(by_opp.items(), key=lambda kv: (-len(kv[1]), margin(kv[1]), kv[0]))
    wins = sum(1 for r in rows if r["pts"] > r["opp_pts"])
    losses = sum(1 for r in rows if r["pts"] < r["opp_pts"])
    ties = len(rows) - wins - losses
    won = [r for r in rows if r["pts"] > r["opp_pts"]]
    lost = [r for r in rows if r["pts"] < r["opp_pts"]]
    closest_win = min(won, key=lambda r: (r["pts"] - r["opp_pts"], r["week"]), default=None)
    closest_loss = min(lost, key=lambda r: (r["opp_pts"] - r["pts"], r["week"]), default=None)
    return {
        "opponent": name,
        "meetings": len(rows),
        "wins": wins,
        "losses": losses,
        "ties": ties,
        "my_pts": round(sum(float(r["pts"]) for r in rows), 1),
        "their_pts": round(sum(float(r["opp_pts"]) for r in rows), 1),
        "closest_win": None if closest_win is None else {"week": closest_win["week"], "margin": round(float(closest_win["pts"]) - float(closest_win["opp_pts"]), 1)},
        "closest_loss": None if closest_loss is None else {"week": closest_loss["week"], "margin": round(float(closest_loss["opp_pts"]) - float(closest_loss["pts"]), 1)},
    }


__all__ = ["rival_data"]
