"""Ranks for ranked shared leagues: the maths only (no storage, no clock, no network).

Everything here is a pure function of the stored result rows, so a rank can be rebuilt at any time and a retry or a second worker
can never count a league twice: points are never added to a running total, they are folded from the rows (``fold_user``).

* Metals Bronze, Silver, Gold, Platinum, Diamond; steps III, II, I; 100 points a step. Diamond starts at 1200 and its top step
  (Diamond I, 1400 and up) is open ended. Points never drop below 0.
* A finished league pays three parts: Record, Playoffs, Draft (``league_points``).
* A rank season is 3 consecutive Monday league starts (21 days from ``ANCHOR``). A league belongs to the season of the Monday its
  sign-up opened. When a season closes, the next one starts from ``reset_points`` (half, rounded down to a step boundary).
"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any, Mapping, Sequence

from modules.sim.analysis import CURVE_BASE, CURVE_SLOPE, LETTERS

METALS = ("Bronze", "Silver", "Gold", "Platinum", "Diamond")
STEPS = ("III", "II", "I")
STEP_POINTS = 100
TOP_INDEX = 14  # Diamond I: 1400 and up
HIDDEN_NAME = "Hidden name"

SEASON_LEAGUES = 3  # consecutive Monday league starts
SEASON_DAYS = 7 * SEASON_LEAGUES
ANCHOR = date(2027, 1, 4)  # a Monday: the first day of rank season 1

PLAYOFF_POINTS = {"champion": 60, "runner_up": 40, "semifinal": 20}
PLAYOFF_ROUND_POINTS = 10  # any other playoff team
# A Daily Season that counts pays only a playoff part, by how far it got (daily_core.FINISHES keys). Late and abandoned seasons pay nothing.
DAILY_POINTS = {"champion": 10, "final": 6, "semifinal": 3, "playoffs": 1, "missed": -3}
DRAFT_MAX_POINTS = 10
RECORD_POINTS_PER_GAME = 3
AUTOPILOT_REASON = "ai_gm_ran_seat"
PLAYOFF_LABELS = {"champion": "Champion", "runner_up": "Runner-up", "semifinal": "Semifinalist"}

LETTER_SCALE = [(97, "A+")] + [(floor, letter) for floor, letter in LETTERS]
LETTER_ORDER = ("A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "F")
PLAYOFF_SCORE = {"champion": 100, "runner_up": 82, "semifinal": 68, "lost_round_3": 60, "lost_round_2": 55, "lost_round_1": 48, "missed": 0}
GRADE_WEIGHTS = (45, 35, 20)  # record, playoffs, draft (out of 100)


def rank_of(points: int) -> dict[str, Any]:
    """The metal and step a points total sits on, with where the step starts and ends (``ceiling`` is None on the open top step)."""

    pts = max(0, int(points))
    idx = min(TOP_INDEX, pts // STEP_POINTS)
    metal, step = METALS[idx // 3], STEPS[idx % 3]
    floor = idx * STEP_POINTS
    top = idx == TOP_INDEX
    ceiling = None if top else floor + STEP_POINTS
    nxt = None if top else f"{METALS[(idx + 1) // 3]} {STEPS[(idx + 1) % 3]}"
    return {"metal": metal, "step": step, "label": f"{metal} {step}", "points": pts, "step_floor": floor, "step_ceiling": ceiling,
            "to_next": None if ceiling is None else ceiling - pts, "next_label": nxt, "top_step": top}


def ladder() -> list[dict[str, Any]]:
    return [{"metal": METALS[i // 3], "step": STEPS[i % 3], "label": f"{METALS[i // 3]} {STEPS[i % 3]}", "floor": i * STEP_POINTS}
            for i in range(TOP_INDEX + 1)]


def reset_points(points: int) -> int:
    """The soft reset at a season's end: half the points, rounded down to a step boundary."""

    return (max(0, int(points)) // 2) // STEP_POINTS * STEP_POINTS


# ------------------------------------------------------------------ seasons


def season_of(opens: datetime | date) -> int:
    """The 0-based rank season of a league, from the Monday its sign-up opened. Fixed by the date alone."""

    day = opens.date() if isinstance(opens, datetime) else opens
    return max(0, (day - ANCHOR).days // SEASON_DAYS)


def season_window(season: int) -> tuple[date, date]:
    start = ANCHOR + timedelta(days=SEASON_DAYS * season)
    return start, start + timedelta(days=SEASON_DAYS - 1)


# ------------------------------------------------------------ points + grade


def draft_points(rank: int, teams: int) -> int:
    """+10 for the best draft in the league scaling down to 0 for the worst (rank 1 is best; ties share the better rank)."""

    if teams <= 1:
        return DRAFT_MAX_POINTS
    return (2 * DRAFT_MAX_POINTS * (teams - rank) + (teams - 1)) // (2 * (teams - 1))


def playoff_points(label: str) -> int:
    if label in PLAYOFF_POINTS:
        return PLAYOFF_POINTS[label]
    return PLAYOFF_ROUND_POINTS if str(label).startswith("lost_round") else 0


def league_points(wins: int, losses: int, playoff_result: str, draft_rank: int, teams: int, *, ai_nights: int, nights: int) -> dict[str, Any]:
    """The three parts of one finished league. When an AI GM ran the seat for more than half the nights, positive parts count as 0
    and losses still count; ``reason`` says so."""

    parts = {"record": RECORD_POINTS_PER_GAME * (wins - losses), "playoffs": playoff_points(playoff_result),
             "draft": draft_points(draft_rank, teams)}
    autopilot = nights > 0 and 2 * ai_nights > nights
    if autopilot:
        parts = {k: min(0, v) for k, v in parts.items()}
    return {**parts, "total": sum(parts.values()), "autopilot": autopilot, "reason": AUTOPILOT_REASON if autopilot else ""}


def daily_points(finish: str) -> int:
    return DAILY_POINTS[finish]


def letter_for(score: float) -> str:
    for floor, letter in LETTER_SCALE:
        if score >= floor:
            return letter
    return "F"


def _pct(rank: int, teams: int) -> int:
    return 100 * (teams - rank) // max(1, teams - 1)


def _playoff_score(label: str) -> int:
    if label in PLAYOFF_SCORE:
        return PLAYOFF_SCORE[label]
    return PLAYOFF_SCORE["lost_round_1"] if str(label).startswith("lost_round") else 0


def _ordinal(n: int) -> str:
    suffix = "th" if 10 <= n % 100 <= 20 else {1: "st", 2: "nd", 3: "rd"}.get(n % 10, "th")
    return f"{n}{suffix}"


def season_grade(*, wins: int, losses: int, ties: int, standing_rank: int, playoff_result: str, draft_rank: int, teams: int,
                 trades: int, autopilot: bool = False) -> dict[str, Any]:
    """The letter grade and one plain sentence per row, all from the finished league. ``Trades`` is left out when none were made
    (a trade is never scored: the row only says what happened)."""

    scores = {"record": _pct(standing_rank, teams), "playoffs": _playoff_score(playoff_result),
              "draft": _pct(draft_rank, teams)}
    overall = sum(w * scores[k] for w, k in zip(GRADE_WEIGHTS, ("record", "playoffs", "draft"))) / 100
    curved = min(100, CURVE_BASE + CURVE_SLOPE * overall)
    tie_part = f"-{ties}" if ties else ""
    if playoff_result == "champion":
        playoff_text = "Won the title."
    elif playoff_result == "runner_up":
        playoff_text = "Lost in the final."
    elif playoff_result == "semifinal":
        playoff_text = "Lost in the semifinal."
    elif str(playoff_result).startswith("lost_round"):
        playoff_text = "Made the playoffs and went out early."
    else:
        playoff_text = "Missed the playoffs."
    rows = [
        {"key": "record", "label": "Record", "letter": letter_for(CURVE_BASE + CURVE_SLOPE * scores["record"]),
         "text": f"Finished {wins}-{losses}{tie_part}, {_ordinal(standing_rank)} of {teams} in the regular season."},
        {"key": "playoffs", "label": "Playoffs", "letter": letter_for(CURVE_BASE + CURVE_SLOPE * scores["playoffs"]), "text": playoff_text},
        {"key": "draft", "label": "Draft", "letter": letter_for(CURVE_BASE + CURVE_SLOPE * scores["draft"]),
         "text": f"The draft ranked {_ordinal(draft_rank)} of {teams} teams."},
    ]
    if trades > 0:
        rows.append({"key": "trades", "label": "Trades", "letter": None, "text": f"Made {trades} trade{'s' if trades != 1 else ''} with AI GMs."})
    if autopilot:
        rows[0]["text"] += " An AI GM ran this seat most nights."
    return {"letter": letter_for(curved), "rows": rows}


def better_letter(a: str | None, b: str | None) -> str | None:
    known = [x for x in (a, b) if x in LETTER_ORDER]
    return min(known, key=LETTER_ORDER.index) if known else None


# ------------------------------------------------------------------- the fold


def row_key(row: Mapping[str, Any]) -> tuple[int, str, int]:
    return int(row.get("season") or 0), str(row.get("finished_at") or ""), int(row.get("id") or 0)


def fold_user(rows: Sequence[Mapping[str, Any]], calendar_season: int, active_seasons: set[int]) -> dict[str, Any]:
    """One person's points from their result rows, whatever kind they are, in season then finish order.

    Entering a later season resets once per season boundary (so a missed season still decays). The current total also applies the
    reset for every season that is over (calendar past it, none of its leagues still running) with no later result yet.
    Returns ``rows`` (each with ``before``/``after``), ``points``, ``peak`` (the best total ever and the row that first reached it),
    ``seasons`` (the final total of each season they played) and ``last_season``."""

    pts, last, peak, peak_row = 0, None, 0, None
    timeline: list[dict[str, Any]] = []
    ends: dict[int, dict[str, Any]] = {}
    for row in sorted(rows, key=row_key):
        season = int(row.get("season") or 0)
        if last is not None:
            for _ in range(max(0, season - last)):
                pts = reset_points(pts)
        before = pts
        pts = max(0, pts + int(row.get("points") or 0))
        timeline.append({"row": row, "before": before, "after": pts, "season": season})
        ends[season] = {"points": pts, "row": row, "moved_row": row if pts != before else (ends.get(season) or {}).get("moved_row", row)}
        if peak_row is None or pts > peak:
            peak, peak_row = pts, row
        last = season
    current = pts
    if last is not None:
        for s in range(last, calendar_season):
            if s in active_seasons:
                break
            current = reset_points(current)
    return {"rows": timeline, "points": current, "peak": peak, "peak_row": peak_row, "seasons": ends, "last_season": last}
