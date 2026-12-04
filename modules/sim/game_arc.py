"""The season arc: rank by week, the playoff picture and the path ahead, read off what the game already stored.

Sources (nothing is estimated except the odds, which are the engine's own ``playoff_odds`` and labelled as such):

* ``state.recaps[week]["standings"]``: the table after every played week of the current season (the rank history).
* ``state.history`` / the recaps' ``your_game``: your results, for the form line and the longest runs.
* ``snap.schedule``: who you play next.
* ``state.awards`` and ``state.h2h_user``: the weekly awards and your head-to-head record, recorded going forward (``since``).

A week whose standings were never stored (a mid-season start, a save from before recaps carried them) is listed in
``missing_weeks``: the chart starts where the data does and says so.
"""

from __future__ import annotations

from typing import Any

from modules.sim.game_engine import standing_rows
from modules.sim.game_posture import playoff_odds
from modules.sim.game_state import GameState
from modules.sim.game_types import GameSnapshot

RECENT_AWARD_WEEKS = 6


def _byes(playoff_teams: int) -> int:
    size = 1
    while size < max(2, playoff_teams):
        size *= 2
    return size - playoff_teams


def _wins(r: Any) -> float:
    return r["wins"] + 0.5 * r["ties"]


def _games_left(snap: GameSnapshot, state: GameState, tid: str) -> int:
    start = max(state.week, 1)
    return sum(1 for wk in range(start, snap.settings.regular_weeks + 1) if wk - 1 < len(snap.schedule) and any(tid in pair for pair in snap.schedule[wk - 1]))


def _runs(results: list[str]) -> dict[str, int]:
    best = {"w": 0, "l": 0}
    run, last = 0, ""
    for r in results:
        run = run + 1 if r == last else 1
        last = r
        if r in best:
            best[r] = max(best[r], run)
    return best


def arc_view(snap: GameSnapshot, state: GameState) -> dict[str, Any]:
    S = snap.settings
    user = snap.user_team.tid
    spots = S.playoff_teams
    rows = standing_rows(snap, state)
    byes = _byes(spots)
    regular_in_progress = state.status == "in_season"

    # --- rank history (regular season weeks that have a stored table)
    weeks = []
    for key in sorted(state.recaps, key=int):
        rc = state.recaps[key]
        if rc.get("kind") != "regular" or not rc.get("standings"):
            continue
        weeks.append({"week": int(rc["week"]), "ranks": {r["team_id"]: r["rank"] for r in rc["standings"]},
                      "wins": {r["team_id"]: r["wins"] for r in rc["standings"]}})
    played = [int(h["week"]) for h in state.history if h["kind"] == "regular"]
    have = {w["week"] for w in weeks}
    missing = [w for w in played if w not in have]

    # --- the picture: margin to the cut, clinch / elimination that is certain whatever happens, the engine's odds
    odds = playoff_odds(snap, state)
    left = {r["team_id"]: _games_left(snap, state, r["team_id"]) for r in rows}
    ordered = sorted(rows, key=lambda r: r["rank"])
    picture = []
    for r in ordered:
        w = _wins(r)
        if len(ordered) > spots:
            margin = w - _wins(ordered[spots]) if r["rank"] <= spots else w - _wins(ordered[spots - 1])
        else:
            margin = None
        others = [o for o in ordered if o["team_id"] != r["team_id"]]
        clinch = None
        if regular_in_progress:
            catching = sum(1 for o in others if _wins(o) + left[o["team_id"]] >= w)  # could still finish level or ahead
            beating = sum(1 for o in others if _wins(o) > w + left[r["team_id"]])  # already past anything he can reach
            if catching < spots:
                clinch = "clinched"
            elif beating >= spots:
                clinch = "eliminated"
        picture.append({
            "rank": r["rank"], "team_id": r["team_id"], "name": r["name"], "persona_id": r.get("persona_id"), "is_you": r["is_you"],
            "wins": r["wins"], "losses": r["losses"], "ties": r["ties"], "pf": r["pf"], "seed": r["seed"],
            "playoff_status": r["playoff_status"], "cut_margin": margin, "clinch": clinch, "odds": odds.get(r["team_id"]),
            "bye": bool(byes and r["rank"] <= byes and r["rank"] <= spots), "games_left": left[r["team_id"]],
        })

    # --- the path: your remaining regular-season games, each opponent's rank and record now
    by_id = {p["team_id"]: p for p in picture}
    path = []
    if regular_in_progress:
        for wk in range(max(state.week, 1), S.regular_weeks + 1):
            if wk - 1 >= len(snap.schedule):
                break
            pair = next((p for p in snap.schedule[wk - 1] if user in p), None)
            if pair is None:
                path.append({"week": wk, "bye": True})
                continue
            opp = by_id.get(pair[1] if pair[0] == user else pair[0])
            if opp:
                path.append({"week": wk, "bye": False, "team_id": opp["team_id"], "name": opp["name"], "persona_id": opp["persona_id"],
                             "rank": opp["rank"], "wins": opp["wins"], "losses": opp["losses"], "ties": opp["ties"]})

    # --- your results: form, streak and the longest W and L runs
    results = []
    for key in sorted(state.recaps, key=int):
        rc = state.recaps[key]
        g = rc.get("your_game")
        if rc.get("kind") == "regular" and g and g.get("result") in ("win", "loss", "tie"):
            results.append({"week": int(rc["week"]), "result": g["result"][0], "pts": g["your_pts"], "opp_pts": g["opp_pts"], "opponent_name": g["opponent_name"]})
    runs = _runs([r["result"] for r in results])

    # --- delight history
    awards = [
        {"season_no": a["season_no"], "week": a["week"], "items": a["items"]}
        for a in reversed(state.awards[-RECENT_AWARD_WEEKS:])
    ]
    first_award = state.awards[0] if state.awards else None
    rivals = []
    for tid, rec in state.h2h_user.items():
        games = rec["w"] + rec["l"] + rec["t"]
        row = by_id.get(tid)
        rivals.append({"team_id": tid, "name": snap.team(tid).name, "persona_id": row["persona_id"] if row else None, "w": rec["w"], "l": rec["l"], "t": rec["t"],
                       "games": games, "closest": rec["closest"], "last": rec["last"], "rank": row["rank"] if row else None})
    rivals.sort(key=lambda r: (-r["games"], r["team_id"]))

    return {
        "season_no": state.season_no, "week": state.week, "regular_weeks": S.regular_weeks, "playoff_spots": spots, "bye_spots": byes,
        "weeks": weeks, "missing_weeks": missing, "history_from": weeks[0]["week"] if weeks else None,
        "picture": picture, "path": path,
        "form": results[-6:], "runs": {"longest_w": runs["w"], "longest_l": runs["l"], "current": state.streak.get(user, "")},
        "awards": awards, "awards_since": {"season_no": first_award["season_no"], "week": first_award["week"]} if first_award else None,
        "rivals": rivals, "rivals_since": state.h2h_since,
        "odds_note": "The engine's own playoff-odds estimate (a normal approximation from record, roster strength and games left), not a simulation.",
    }
