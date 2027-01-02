"""Season Wrapped extras for the Fantasy Sim: the lineup-calls, playoff-path and best-move cards.

Pure and read-only, like ``game_wrapped``. Each builder returns the card's ``data`` or ``None`` when the season cannot back it, so the
deck simply omits the card (no bench loss, no playoff run, no move that gained points).
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence

from modules.sim.bench_swaps import missed_swaps
from modules.sim.game_state import GameState
from modules.sim.game_types import GameSnapshot


MIN_LEFT_PTS = 0.05  # same floor as modules/wrapped_bench.py (the real-league twin; the sim package may not import real modules)


def bench_card_data(weeks: Sequence[Mapping[str, Any]], miss: Mapping[str, Any] | None) -> dict[str, Any] | None:
    """Sim twin of ``modules.wrapped_bench.bench_card_data``; every input is a finite engine number, so no coercion is needed."""

    rows = [(int(w["week"]), float(w["pts"]), max(0.0, float(w["left"])), float(w["margin"])) for w in weeks]
    left_total = sum(r[2] for r in rows)
    if not rows or left_total < MIN_LEFT_PTS:
        return None
    scored = sum(r[1] for r in rows)
    cost = [r[0] for r in rows if r[3] < 0 and r[2] > -r[3]]
    return {
        "left_total": round(left_total, 1), "per_week": round(left_total / len(rows), 1), "weeks": len(rows),
        "started_pct": int(round(100.0 * scored / (scored + left_total))) if scored + left_total > 0 else None,
        "cost_wins": len(cost), "cost_weeks": cost,
        "miss": None if not miss else {"player": miss["player"], "week": int(miss["week"]), "pts": round(float(miss["pts"]), 1)},
    }


def bench_card(snap: GameSnapshot, state: GameState, games: Sequence[tuple[int, dict[str, Any]]]) -> dict[str, Any] | None:
    weeks = []
    for wk, g in games:
        if "optimal_pts" not in g:
            continue
        weeks.append({"week": wk, "pts": g["your_pts"], "left": float(g["optimal_pts"]) - float(g["your_pts"]), "margin": float(g["your_pts"]) - float(g["opp_pts"])})
    if not weeks:
        return None
    worst = max(weeks, key=lambda w: (w["left"], -w["week"]))
    miss = None
    if worst["left"] > 0:
        g = dict(games)[worst["week"]]
        swaps = missed_swaps(snap.settings.slots, g)  # the one he should have started, not just the top scorer on the bench
        if swaps:
            top = swaps[0]["in"]
            miss = {"player": top["player"], "week": worst["week"], "pts": top["pts"]}
    return bench_card_data(weeks, miss)


def round_name(rnd: int, total: int) -> str:
    if rnd == total:
        return "Final"
    if rnd == total - 1 and total >= 2:
        return "Semifinal"
    if rnd == total - 2 and total >= 3:
        return "Quarterfinal"
    return f"Round {rnd}"


def playoff_card(snap: GameSnapshot, state: GameState) -> dict[str, Any] | None:
    po = state.playoff
    user = snap.user_team.tid
    seeds = list((po or {}).get("seeds") or [])
    if user not in seeds:
        return None
    total = int(snap.settings.playoff_weeks)
    rounds: list[dict[str, Any]] = []
    for wk in state.history:
        if wk.get("kind") != "playoff":
            continue
        week, rnd = int(wk["week"]), int(wk.get("round") or 0)
        mine = next((g for g in wk["games"] if user in (g["home"], g["away"])), None)
        if mine is None:
            if not rounds and rnd == 1:
                rounds.append({"week": week, "round": round_name(rnd, total), "result": "bye", "pts": None, "opp_pts": None, "opponent": None, "mvp": None, "left_on_bench": None})
            continue
        home = mine["home"] == user
        pts, opp_pts = (mine["home_pts"], mine["away_pts"]) if home else (mine["away_pts"], mine["home_pts"])
        opp = mine["away"] if home else mine["home"]
        g = (state.recaps.get(str(week)) or {}).get("your_game") or {}
        left = round(float(g["optimal_pts"]) - float(g["your_pts"]), 1) if "optimal_pts" in g and "your_pts" in g else None
        rounds.append({
            "week": week, "round": round_name(rnd, total), "result": "win" if mine.get("winner") == user else "loss",
            "pts": round(float(pts), 1), "opp_pts": round(float(opp_pts), 1), "opponent": snap.team(opp).name,
            "mvp": g.get("mvp") or None, "left_on_bench": left if left is not None and left >= 0.5 else None,
        })
    played = [r for r in rounds if r["result"] != "bye"]
    if not played:
        return None
    last = played[-1]
    if last["result"] == "win" and (state.champion == user or last["round"] == "Final"):
        outcome = "Won the title"
    elif last["result"] == "loss":
        outcome = f"Lost in the {last['round'].lower()} by {abs(last['pts'] - last['opp_pts']):.1f}"
    else:
        outcome = "Still alive"
    return {"seed": seeds.index(user) + 1, "bye": rounds[0]["result"] == "bye", "outcome": outcome, "rounds": rounds}


def best_move_card(snap: GameSnapshot, trades: Sequence[Mapping[str, Any]], waivers: Sequence[Mapping[str, Any]], assets, letter) -> dict[str, Any] | None:
    """The single move that gained the most points: a trade (points net of what was sent) or a waiver pickup (net of the drop)."""

    cands = [{"type": "trade", "week": t["week"], "net": t["net"], "src": t} for t in trades] + [{"type": "pickup", "week": w["week"], "net": w["net"], "src": w} for w in waivers]
    cands = [c for c in cands if c["net"] > 0]
    if not cands:
        return None

    def pack(c: Mapping[str, Any]) -> dict[str, Any]:
        s = c["src"]
        if c["type"] == "trade":
            return {"type": "trade", "week": c["week"], "net": round(c["net"], 1), "grade": letter(c["net"]), "got": assets(snap, s["got"]), "sent": assets(snap, s["sent"])}
        add = assets(snap, [s["add"]])
        drop = assets(snap, [s["drop"]]) if s.get("drop") else []
        return {"type": "pickup", "week": c["week"], "net": round(c["net"], 1), "player": add[0] if add else None, "dropped": drop[0] if drop else None}

    best = max(cands, key=lambda c: (c["net"], -c["week"]))
    out = pack(best)
    if out["type"] == "pickup" and out["player"] is None:
        return None
    rest = [c for c in cands if c is not best]
    runner = pack(max(rest, key=lambda c: (c["net"], -c["week"]))) if rest else None
    out["runner_up"] = runner if runner and (runner["type"] != "pickup" or runner["player"]) else None
    return out


__all__ = ["bench_card", "playoff_card", "best_move_card", "round_name"]
