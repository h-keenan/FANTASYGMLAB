"""Season Wrapped "playoff path" for a real (Sleeper) league: seed, every round, opponent, score, result and how it ended.

Same card id (``playoffs``) and data shape as the Fantasy Sim's ``playoff_card``::

    {"seed": int | None, "bye": bool, "outcome": str, "rounds": [{"week", "round", "result", "pts", "opp_pts", "opponent", "mvp",
     "left_on_bench"} ...]}

with optional extras the sim does not need (``kind``, ``weeks``, ``finish``, ``seed_note``, ``complete``). Built only from what Sleeper
publishes: the league's ``winners_bracket`` and ``losers_bracket`` and the weekly matchups the deck already read. Nothing is guessed:

* a round's score is the points of the two teams in the week(s) where Sleeper actually paired them (two-week rounds add both weeks);
  if no such week is found the round keeps its result and opponent and the score is ``None``;
* the seed is the regular-season order (wins, then points for) and is only shown when exactly the teams that are in the bracket are
  the top of that order; otherwise (divisions, custom tiebreaks) it is ``None`` with a ``seed_note``;
* a league with no playoffs, a bracket that is empty or could not be read, or a team that missed the field gets no card and a plain
  sentence from ``playoff_unavailable``.
"""

from __future__ import annotations

from typing import Any, Mapping, Sequence

from modules.coerce import float_finite_or_none

NO_PLAYOFFS = "This league has no playoffs, so there is no playoff path."
NOT_STARTED = "The playoffs have not started yet."
UNREADABLE = "We could not read this league's playoff bracket right now, so the playoff path is left out."
MISSED = "Your team did not make the playoffs."


def _rid(value: Any) -> int | None:
    return value if isinstance(value, int) and not isinstance(value, bool) else None


def _matches(raw: Any) -> list[dict[str, Any]]:
    if not isinstance(raw, list):
        return []
    return [m for m in raw if isinstance(m, dict) and _rid(m.get("r")) is not None]


def _ord(n: int) -> str:
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def _round_name(rnd: int, total: int) -> str:
    if rnd == total:
        return "Final"
    if rnd == total - 1 and total >= 2:
        return "Semifinal"
    if rnd == total - 2 and total >= 3:
        return "Quarterfinal"
    return f"Round {rnd}"


def _pair_weeks(weeks: Sequence[Sequence[Mapping[str, Any]]], a: int, b: int, cursor: int) -> list[int]:
    """The first run of consecutive weeks (1-based, from ``cursor``) in which Sleeper put rosters ``a`` and ``b`` in one matchup."""

    run: list[int] = []
    for wk in range(max(1, cursor), len(weeks) + 1):
        rows = weeks[wk - 1]
        ra = next((r for r in rows if r.get("roster_id") == a), None)
        rb = next((r for r in rows if r.get("roster_id") == b), None)
        shared = ra is not None and rb is not None and ra.get("matchup_id") is not None and ra.get("matchup_id") == rb.get("matchup_id")
        if shared and float_finite_or_none(ra.get("points")) is not None and float_finite_or_none(rb.get("points")) is not None:
            run.append(wk)
        elif run:
            break
    return run


def _points(weeks: Sequence[Sequence[Mapping[str, Any]]], wks: Sequence[int], rid: int) -> float:
    total = 0.0
    for wk in wks:
        row = next((r for r in weeks[wk - 1] if r.get("roster_id") == rid), None)
        total += float_finite_or_none((row or {}).get("points")) or 0.0
    return round(total, 1)


def regular_season_order(weeks: Sequence[Sequence[Mapping[str, Any]]], last_week: int) -> list[int]:
    wins: dict[int, float] = {}
    pf: dict[int, float] = {}
    for rows in weeks[: max(0, last_week)]:
        groups: dict[Any, list[Mapping[str, Any]]] = {}
        for r in rows:
            rid = _rid(r.get("roster_id"))
            if rid is None:
                continue
            pf[rid] = pf.get(rid, 0.0) + (float_finite_or_none(r.get("points")) or 0.0)
            wins.setdefault(rid, 0.0)
            if r.get("matchup_id") is not None:
                groups.setdefault(r.get("matchup_id"), []).append(r)
        for g in groups.values():
            if len(g) == 2:
                pa, pb = (float_finite_or_none(x.get("points")) or 0.0 for x in g)
                if pa == pb:
                    wins[g[0]["roster_id"]] += 0.5
                    wins[g[1]["roster_id"]] += 0.5
                else:
                    wins[g[0]["roster_id"] if pa > pb else g[1]["roster_id"]] += 1.0
    return sorted(wins, key=lambda k: (-wins[k], -pf.get(k, 0.0), k))


def playoff_unavailable(winners: Any, settings: Mapping[str, Any] | None, completed_weeks: int) -> str | None:
    """The plain reason there is no playoff path at all (None when a bracket is there to read)."""

    s = settings if isinstance(settings, Mapping) else {}
    try:
        teams = int(s.get("playoff_teams") or 0)
    except (TypeError, ValueError):
        teams = 0
    if s and "playoff_teams" in s and teams == 0:
        return NO_PLAYOFFS
    if winners is None:
        return UNREADABLE if completed_weeks >= _start(s) else NOT_STARTED
    if not _matches(winners):
        return NOT_STARTED if completed_weeks < _start(s) else NO_PLAYOFFS if not s else NOT_STARTED
    return None


def _start(settings: Mapping[str, Any]) -> int:
    try:
        return max(1, int(settings.get("playoff_week_start") or 15))
    except (TypeError, ValueError):
        return 15


def playoff_path(
    weeks: Sequence[Sequence[Mapping[str, Any]]], my_roster_id: int, winners: Any, losers: Any,
    settings: Mapping[str, Any] | None, profiles: Mapping[str, Mapping[str, Any]],
) -> dict[str, Any] | None:
    """The card data, or None when this roster has no playoff or consolation game to show (see ``playoff_unavailable``)."""

    s = settings if isinstance(settings, Mapping) else {}
    start = _start(s)
    win_m, lose_m = _matches(winners), _matches(losers)
    if not win_m:
        return None
    total = max(int(m["r"]) for m in win_m)
    field = {rid for m in win_m for rid in (_rid(m.get("t1")), _rid(m.get("t2"))) if rid is not None}
    name = lambda rid: (profiles.get(str(rid)) or {}).get("team_name") or "Opponent"  # noqa: E731
    rounds: list[dict[str, Any]] = []

    def build(matches: Sequence[Mapping[str, Any]], kind_default: str) -> None:
        cursor = start
        for rnd in sorted({int(m["r"]) for m in matches}):
            mine = next((m for m in matches if int(m["r"]) == rnd and my_roster_id in (_rid(m.get("t1")), _rid(m.get("t2")))), None)
            ends = [cursor]
            for m in (x for x in matches if int(x["r"]) == rnd):
                a, b = _rid(m.get("t1")), _rid(m.get("t2"))
                if a is not None and b is not None:
                    run = _pair_weeks(weeks, a, b, cursor)
                    if run:
                        ends.append(run[-1] + 1)
            if mine is not None:
                a, b = _rid(mine.get("t1")), _rid(mine.get("t2"))
                opp = b if a == my_roster_id else a
                run = _pair_weeks(weeks, my_roster_id, opp, cursor) if opp is not None else []
                place = mine.get("p")
                kind = kind_default if kind_default == "consolation" else ("playoff" if place in (None, 1) else "placement")
                label = (_round_name(rnd, total) if kind == "playoff" else f"Game for {_ord(int(place))} place" if kind == "placement"
                         else f"Consolation round {rnd}")
                winner = _rid(mine.get("w"))
                result = "pending" if winner is None else "win" if winner == my_roster_id else "loss"
                rounds.append({
                    "week": run[0] if run else None, "round": label, "kind": kind, "result": result,
                    "pts": _points(weeks, run, my_roster_id) if run else None,
                    "opp_pts": _points(weeks, run, opp) if run and opp is not None else None,
                    "opponent": name(opp) if opp is not None else None, "mvp": None, "left_on_bench": None,
                    "weeks": run, "place": place if isinstance(place, int) else None, "_r": rnd,
                })
            cursor = max(ends)

    build(win_m, "playoff")
    in_winners = my_roster_id in field
    first = min(int(m["r"]) for m in win_m)
    if in_winners and not any(my_roster_id in (_rid(m.get("t1")), _rid(m.get("t2"))) for m in win_m if int(m["r"]) == first):
        rounds.insert(0, {"week": start, "round": _round_name(first, total), "kind": "playoff", "result": "bye", "pts": None,
                          "opp_pts": None, "opponent": None, "mvp": None, "left_on_bench": None, "weeks": [], "place": None, "_r": first})
    if lose_m and my_roster_id in {rid for m in lose_m for rid in (_rid(m.get("t1")), _rid(m.get("t2"))) if rid is not None}:
        build(lose_m, "consolation")
    if not rounds:
        return None
    rounds.sort(key=lambda r: (r["kind"] == "consolation", r["_r"], r["place"] or 0))
    for r in rounds:
        del r["_r"]
    played = [r for r in rounds if r["result"] in ("win", "loss")]
    title = [r for r in rounds if r["kind"] == "playoff" and r["result"] != "bye"]
    placed = next((r for r in reversed(rounds) if r["kind"] in ("placement", "playoff") and r["result"] in ("win", "loss") and r["place"]), None)
    finish = None
    if placed:
        finish = placed["place"] if placed["result"] == "win" else placed["place"] + 1
    margin = lambda r: "" if r["pts"] is None or r["opp_pts"] is None else f" by {abs(r['pts'] - r['opp_pts']):.1f}"  # noqa: E731
    if not in_winners:
        outcome = "Missed the playoffs"
    elif title and title[-1]["result"] == "win" and title[-1]["round"] == "Final":
        outcome = "Won the title"
    elif any(r["result"] == "loss" for r in title):
        lost = next(r for r in title if r["result"] == "loss")
        outcome = f"Lost in the {lost['round'].lower()}{margin(lost)}"
        if finish:
            outcome += f" and finished {_ord(finish)}"
    else:
        outcome = "Still alive"
    # seed: only when the teams in the bracket are exactly the top of the regular-season order
    seed, note = None, None
    if in_winners:
        order = regular_season_order(weeks, start - 1)
        if order and set(order[: len(field)]) == field and len(order) >= len(field):
            seed = order.index(my_roster_id) + 1
        else:
            note = "The seed is left out because this league seeds its playoff teams by rules we cannot see."
    data: dict[str, Any] = {
        "seed": seed, "bye": any(r["result"] == "bye" for r in rounds), "outcome": outcome, "rounds": rounds,
        "complete": not any(r["result"] == "pending" for r in rounds),
    }
    if finish:
        data["finish"] = finish
    if note:
        data["seed_note"] = note
    if len(played) < len([r for r in rounds if r["result"] != "bye"]):
        data["complete"] = False
    return data


__all__ = ["playoff_path", "playoff_unavailable", "regular_season_order", "MISSED"]
