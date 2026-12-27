"""Weekly awards, derived once from a regular-season week's own results and stored going forward.

The engine calls ``week_awards`` while it plays a week (it has every team's score, lineup and points then) and puts the
result on the ``week_advanced`` event; the fold appends it to ``state.awards`` so the history accumulates. Nothing here is
estimated: each award names a fact of that week (a score, a lineup efficiency, a rank gap before the week).

Awards (a week may have fewer than four; an award that needs data the week did not have is simply absent):

* ``player_of_week``: the best score of any player in any team's starting lineup.
* ``best_manager``: the highest lineup efficiency (score / best possible score from the same roster).
* ``upset``: a win over a team ranked at least ``MIN_UPSET_GAP`` places higher going into the week.
* ``hard_luck``: the most points scored in a loss, when that was above the league average.
"""

from __future__ import annotations

from typing import Any, Callable, Mapping, Sequence

MIN_UPSET_GAP = 3
MAX_AWARD_WEEKS = 42  # kept in state (three 14-week seasons): older weeks drop off, so a long dynasty's state stays bounded
PLAYER_KEYS = ("id", "name", "pos", "team", "headshot_id")  # an award names a player; it does not carry his whole card


def slim_player(brief: Mapping[str, Any] | None) -> dict[str, Any] | None:
    return {k: brief[k] for k in PLAYER_KEYS if k in brief} if brief else None


def week_awards(
    *,
    games: Sequence[Mapping[str, Any]],
    scores: Mapping[str, float],
    lineups: Mapping[str, Sequence[Sequence[Any]]],
    pts: Mapping[str, float],
    ranks_before: Mapping[str, int] | None,
    optimal_of: Callable[[str], float],
    brief: Callable[[str], Any],
    name_of: Callable[[str], str],
) -> list[dict[str, Any]]:
    items: list[dict[str, Any]] = []

    best: tuple[float, str, str] | None = None
    for tid, slots in lineups.items():
        for _slot, pid in slots:
            if pid and pid in pts:
                cand = (pts[pid], pid, tid)
                if best is None or (cand[0], cand[1]) > (best[0], best[1]):
                    best = cand
    if best is not None and best[0] > 0:
        items.append({"key": "player_of_week", "team_id": best[2], "team_name": name_of(best[2]), "pts": round(best[0], 1), "player": slim_player(brief(best[1]))})

    eff: tuple[float, str, float, float] | None = None
    for tid in sorted(lineups):
        top = optimal_of(tid)
        if top and top > 0:
            e = scores[tid] / top
            if eff is None or e > eff[0] + 1e-12:
                eff = (e, tid, scores[tid], top)
    if eff is not None:
        items.append({"key": "best_manager", "team_id": eff[1], "team_name": name_of(eff[1]), "efficiency": round(min(eff[0], 1.0), 4), "pts": round(eff[2], 1), "optimal_pts": round(eff[3], 1)})

    if ranks_before:
        upset: tuple[int, float, Mapping[str, Any], str, str] | None = None
        for g in games:
            hs, aws = float(g["home_pts"]), float(g["away_pts"])
            if abs(hs - aws) < 1e-9:
                continue
            win, lose = (g["home"], g["away"]) if hs > aws else (g["away"], g["home"])
            rw, rl = ranks_before.get(win), ranks_before.get(lose)
            if rw is None or rl is None or rw - rl < MIN_UPSET_GAP:
                continue
            gap = rw - rl
            margin = abs(hs - aws)
            if upset is None or (gap, -margin) > (upset[0], -upset[1]):
                upset = (gap, margin, g, win, lose)
        if upset is not None:
            gap, margin, _g, win, lose = upset
            items.append({"key": "upset", "team_id": win, "team_name": name_of(win), "opponent_id": lose, "opponent_name": name_of(lose),
                          "rank_gap": gap, "margin": round(margin, 1), "pts": round(scores[win], 1)})

    avg = sum(scores.values()) / len(scores) if scores else 0.0
    luck: tuple[float, str, str, float] | None = None
    for g in games:
        hs, aws = float(g["home_pts"]), float(g["away_pts"])
        if abs(hs - aws) < 1e-9:
            continue
        lose, win = (g["home"], g["away"]) if hs < aws else (g["away"], g["home"])
        if scores[lose] > avg and (luck is None or scores[lose] > luck[0]):
            luck = (scores[lose], lose, win, scores[win])
    if luck is not None:
        items.append({"key": "hard_luck", "team_id": luck[1], "team_name": name_of(luck[1]), "opponent_id": luck[2], "opponent_name": name_of(luck[2]), "pts": round(luck[0], 1), "opp_pts": round(luck[3], 1)})
    return items


AWARD_KEYS = ("player_of_week", "best_manager", "upset", "hard_luck")
MAX_TALLY_HOLDERS = 3  # the screen shows the top holders of each award, not a full table


def season_award_tally(
    weeks: Sequence[Mapping[str, Any]], *, season_no: int, regular_weeks: int, user_tid: str | None = None,
) -> dict[str, Any] | None:
    """Add one season's stored weekly awards up: who held each award how many times.

    ``weeks`` is ``state.awards`` (``{"season_no", "week", "items"}`` per played week). Only what was stored is counted: a
    week with no stored awards (a save from before awards were recorded, or a mid-season start) simply adds nothing, and
    ``weeks_counted`` against ``weeks_total`` says so. Returns ``None`` when this season has no stored awards at all.
    Counts are plain tallies of the stored items; nothing is estimated.
    """

    mine = [w for w in weeks if int(w.get("season_no", -1)) == int(season_no)]
    if not mine:
        return None
    holders: dict[str, dict[str, dict[str, Any]]] = {k: {} for k in AWARD_KEYS}
    counted: set[int] = set()
    for w in mine:
        for item in w.get("items") or []:
            key = item.get("key")
            if key not in holders:
                continue
            player = item.get("player") if key == "player_of_week" else None
            hid = str(player["id"]) if player and player.get("id") is not None else str(item.get("team_id", ""))
            if not hid:
                continue
            row = holders[key].setdefault(hid, {"id": hid, "team_id": str(item.get("team_id", "")), "team_name": item.get("team_name", ""),
                                                 "player": player, "count": 0, "weeks": [], "is_you": str(item.get("team_id", "")) == str(user_tid)})
            row["count"] += 1
            row["weeks"].append(int(w["week"]))
            counted.add(int(w["week"]))
    awards = []
    for key in AWARD_KEYS:
        rows = sorted(holders[key].values(), key=lambda r: (-r["count"], r["weeks"][0], r["id"]))
        if rows:
            awards.append({"key": key, "total": sum(r["count"] for r in rows), "holders": rows[:MAX_TALLY_HOLDERS]})
    if not awards:
        return None
    return {"season_no": int(season_no), "weeks_counted": len(counted), "weeks_total": int(regular_weeks), "awards": awards}
