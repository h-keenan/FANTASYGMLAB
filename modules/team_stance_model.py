"""The automatic team stance: current-season state, win-now strength and long-term profile, weighted by the calendar.

``team_eval.refine_team_directions`` used to choose a team's stance from three roster-only strengths (starter rank,
bench, youth, picks). It never looked at the season, so an 8-5 team with a 100% playoff chance and a thin starter
group could read "rebuild" in week 14 (the baseline record blend in ``_classify_team_strategy`` was then overridden by
the roster-only refine step). This module is the missing third input and the one place the weighting lives.

Three factors, each 0 (worst) to 1 (best in the league):

* ``state``  : current-season competitive state: chance of making the playoffs (standings, games left), win-percentage
               rank and points-for rank.
* ``roster`` : win-now strength: the starter-weighted lineup strength vs the league (supplied by the caller).
* ``future`` : long-term profile: age/value curve, picks, depth (supplied by the caller).

The calendar decides how much the season counts (``calendar_weight``): none in the offseason (the long-term profile
leads, exactly as before), a ramp over the first games (a record is noise until ~4 games are banked), and most of the
say late in the season and in the playoffs. ``now = w * state + (1 - w) * roster`` is what the stance bands read in
place of the roster-only "current" strength.

Two guard rails express the same idea as hard limits: a team inside the playoff picture in season never reads
"rebuild" or "tank" (``in_season_floor``), and a top-third roster is never below "retool" however the season has gone
(``roster_floor``). The thin-future downgrade of a contender is itself scaled by the calendar: it applies only while
the season counts for less than half (a 12-1 team is not marked down for its picks in week 14). Pure functions, no I/O; imports nothing from the engine.
"""

from __future__ import annotations

import math
from typing import Any, Mapping, Sequence

from modules import coerce

# Games banked before a record counts in full (a record of 1-0 or 0-1 is noise).
FULL_SAMPLE_GAMES = 4
# Share of the calendar weight: floor (early, small sample) and the late-season ceiling; playoffs use the ceiling.
CALENDAR_WEIGHT_EARLY = 0.30
CALENDAR_WEIGHT_LATE = 0.85
# How the competitive state is built.
STATE_WEIGHT_REACH = 0.5
STATE_WEIGHT_RECORD = 0.2
STATE_WEIGHT_POINTS = 0.3
# A team at or above this chance of making the playoffs (after FULL_SAMPLE_GAMES) never reads rebuild/tank in season.
IN_PICTURE_REACH = 0.67
# A roster at or above this win-now strength (a top-third lineup) is never below retool.
ELITE_ROSTER_STRENGTH = 0.65

PHASE_OFFSEASON = "offseason"
PHASE_REGULAR = "regular_season"
PHASE_PLAYOFFS = "playoffs"


def _val(value: Any, default: float = 0.0) -> float:
    return coerce.float_nan_to_default(value, default)


def _phi(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def _clamp(x: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return max(lo, min(hi, x))


def season_phase(league: Mapping[str, Any] | None, *, games_played: int) -> str:
    """offseason (no games or the season is not live), regular_season or playoffs, from the league's own fields."""

    league = league if isinstance(league, Mapping) else {}
    settings = league.get("settings") if isinstance(league.get("settings"), Mapping) else {}
    status = str(league.get("status") or "").strip().lower()
    leg = int(_val(settings.get("leg"), 0))
    start = int(_val(settings.get("playoff_week_start"), 0)) or 15
    if status in {"pre_draft", "drafting", "complete"} or leg <= 0 or games_played <= 0:
        return PHASE_OFFSEASON
    return PHASE_PLAYOFFS if leg >= start else PHASE_REGULAR


def calendar_weight(phase: str, games_played: float, games_left: float) -> float:
    """How much the current season counts toward the stance (0 offseason .. ~0.85 late season and playoffs)."""

    if phase == PHASE_OFFSEASON:
        return 0.0
    ramp = _clamp(games_played / FULL_SAMPLE_GAMES)
    if phase == PHASE_PLAYOFFS:
        return round(CALENDAR_WEIGHT_LATE * ramp, 4)
    total = max(1.0, games_played + max(0.0, games_left))
    progress = _clamp(games_played / total)
    return round(ramp * (CALENDAR_WEIGHT_EARLY + (CALENDAR_WEIGHT_LATE - CALENDAR_WEIGHT_EARLY) * progress), 4)


def _games(rec: Mapping[str, Any]) -> tuple[float, float]:
    wins = _val(rec.get("wins")) + 0.5 * _val(rec.get("ties"))
    games = _val(rec.get("wins")) + _val(rec.get("losses")) + _val(rec.get("ties"))
    return wins, games


def _pct_rank(values: Sequence[float], mine: float) -> float:
    """1.0 = best, 0.0 = worst, ties share the midpoint."""

    n = len(values)
    if n <= 1:
        return 0.5
    below = sum(1 for v in values if v < mine)
    equal = sum(1 for v in values if v == mine) - 1
    return (below + 0.5 * equal) / (n - 1)


def playoff_reach(
    wins: float, points: float, others: Sequence[tuple[float, float]], *, playoff_teams: int, games_left: float
) -> float:
    """Chance of finishing inside the playoff line from standings alone (wins, points-for tiebreak, games left).

    Compared with the team on the other side of the line: the first team out when this team is in, the last team in
    when it is out. The wins gap over the remaining games is a difference of two binomials, approximated normally
    (variance 0.5 per game left); the points tiebreak is worth a third of a win."""

    if playoff_teams <= 0 or not others:
        return 0.5
    field = sorted([(wins, points)] + list(others), key=lambda t: (-t[0], -t[1]))
    me = field.index((wins, points))
    if playoff_teams >= len(field):
        return 1.0
    ref = field[playoff_teams] if me < playoff_teams else field[playoff_teams - 1]
    gap = wins - ref[0] + (0.34 if points > ref[1] else -0.34 if points < ref[1] else 0.0)
    spread = math.sqrt(0.5 * max(0.0, games_left))
    if spread < 1e-9:
        return 1.0 if gap > 0 else 0.0 if gap < 0 else 0.5
    return _clamp(_phi(gap / spread))


def competitive_states(
    records: Mapping[str, Mapping[str, Any]], *, playoff_teams: int, games_left: float
) -> dict[str, dict[str, Any]]:
    """Per roster id: reach, win-pct rank, points-for rank, the combined ``state`` and display facts."""

    rows = {}
    for rid, rec in records.items():
        wins, games = _games(rec)
        rows[str(rid)] = (wins, games, _val(rec.get("fpts")) + _val(rec.get("fpts_decimal")) / 100.0)
    pcts = [(w / g if g else 0.0) for w, g, _ in rows.values()]
    pfs = [p for _, _, p in rows.values()]
    out: dict[str, dict[str, Any]] = {}
    for rid, (wins, games, pf) in rows.items():
        others = [(w, p) for k, (w, _, p) in rows.items() if k != rid]
        reach = playoff_reach(wins, pf, others, playoff_teams=playoff_teams, games_left=games_left)
        pct = wins / games if games else 0.0
        rec_rank = _pct_rank(pcts, pct)
        pf_rank = _pct_rank(pfs, pf)
        out[rid] = {
            "reach": round(reach, 4),
            "record_pct": round(rec_rank, 4),
            "points_pct": round(pf_rank, 4),
            "points_rank": 1 + sum(1 for p in pfs if p > pf),
            "state": round(STATE_WEIGHT_REACH * reach + STATE_WEIGHT_RECORD * rec_rank + STATE_WEIGHT_POINTS * pf_rank, 4),
            "games": games,
            "wins": wins,
        }
    return out


def now_strength(state: float, roster: float, weight: float) -> float:
    """The win-now reading of a team: this season's state and the lineup strength, weighted by the calendar."""

    return weight * state + (1.0 - weight) * roster


def in_season_floor(phase: str, games_played: float, reach: float) -> int:
    """Lowest stance index (tank 0, rebuild 1, retool 2, fringe 3, contender 4) the season allows."""

    if phase != PHASE_OFFSEASON and games_played >= FULL_SAMPLE_GAMES and reach >= IN_PICTURE_REACH:
        return 2
    return 0


def roster_floor(roster: float) -> int:
    return 2 if roster >= ELITE_ROSTER_STRENGTH else 0


def _ordinal(n: int) -> str:
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def explain(
    *,
    phase: str,
    record: str,
    points_rank: int,
    reach: float,
    lineup_rank: int,
    league_size: int,
    future: float,
    weight: float,
    one_season: bool = False,
) -> str:
    """One line with the factors behind the label: season state, lineup, long-term profile.
    ``one_season`` (a redraft league) leaves the long-term profile (age, picks) out."""

    lineup = f"lineup {_ordinal(lineup_rank)} of {league_size}" if lineup_rank and league_size else "lineup strength n/a"
    long_term = "young core and picks" if future >= 0.6 else "thin future (age, picks)" if future <= 0.35 else "average age and picks"
    if phase == PHASE_OFFSEASON or weight <= 0:
        return f"Offseason: {lineup}" if one_season else f"Offseason: {lineup}; {long_term}"
    odds = f"{round(reach * 100):d}% to make the playoffs" if 0.01 < reach < 0.99 else (
        "in the playoff field" if reach >= 0.99 else "out of the playoff race"
    )
    if one_season:
        return f"{record}, {_ordinal(points_rank)} in points, {odds}; {lineup}"
    return f"{record}, {_ordinal(points_rank)} in points, {odds}; {lineup}; {long_term}"
