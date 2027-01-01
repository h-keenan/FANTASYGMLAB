"""Real NFL game clock from ESPN's public scoreboard JSON.

``https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard`` is a
free, unauthenticated, no-key endpoint (the same data espn.com renders). It
gives the real quarter, game clock, live score, final status and the current
down and distance for every game of the current NFL week. It is unofficial (no
published terms or SLA), the same risk class as the ESPN endpoint already read
by modules.public_roster_percentages; see docs/audits/2026-11-live-matchup-clock.md.

Server-side only: clients never call it. One payload is shared cluster-wide
(modules.sleeper_cache single-flight), cached 15-30s while games are live and
long (10 min) when none are. A generic User-Agent is sent, nothing personal.

It replaces two guesses on the Matchup screen: the 190-minute wall-clock
estimate of how much of a game is left, and the lagging nflverse "played" flag
for final. Best effort: any failure returns None and callers fall back to the
wall-clock estimate. Kill switch: ``DYNASTYGM_LIVE_REAL_CLOCK=0``.
"""

from __future__ import annotations

import logging
import os
import time
from typing import Any

from modules.nfl_teams import canonical_team

logger = logging.getLogger(__name__)

SCOREBOARD_URL = "https://site.api.espn.com/apis/site/v2/sports/football/nfl/scoreboard"
FLAG = "DYNASTYGM_LIVE_REAL_CLOCK"
USER_AGENT = "Mozilla/5.0 (compatible; scoreboard-reader)"
LIVE_TTL_SECONDS = 20.0
IDLE_TTL_SECONDS = 600.0
REGULATION_SECONDS = 3600.0
QUARTER_SECONDS = 900.0
# Overtime has no fixed length; a small positive share keeps the projection
# live (a started, unfinished game never reads as fully played).
OVERTIME_FRACTION_REMAINING = 0.03


_memo: dict[str, Any] = {"at": 0.0, "board": None}

# ESPN's season type: the part of the NFL year the scoreboard is showing.
PHASE_PRESEASON = "preseason"
PHASE_REGULAR = "regular"
PHASE_POSTSEASON = "postseason"
PHASE_OFFSEASON = "offseason"
_SEASON_TYPES = {1: PHASE_PRESEASON, 2: PHASE_REGULAR, 3: PHASE_POSTSEASON, 4: PHASE_OFFSEASON}
# Used only when the payload has no calendar of its own (``_calendar_label`` reads the real names). The final
# round is left out on purpose: ESPN has numbered it both 4 and 5.
_POSTSEASON_ROUNDS = {1: "Wild Card", 2: "Divisional Round", 3: "Conference Championships"}


def enabled() -> bool:
    return os.environ.get(FLAG, "1").strip().lower() not in {"0", "false", "off", "no"}


def fraction_remaining(period: int, clock_seconds: float, state: str, *, halftime: bool = False) -> float | None:
    """Regulation minutes left / 60, from the real quarter and clock."""

    if state == "post":
        return 0.0
    if state != "in":
        return None
    if halftime:
        return 0.5
    if period >= 5:
        return OVERTIME_FRACTION_REMAINING
    if period < 1:
        return None
    clock = max(0.0, min(QUARTER_SECONDS, float(clock_seconds)))
    left = (4 - period) * QUARTER_SECONDS + clock
    return round(max(0.0, min(1.0, left / REGULATION_SECONDS)), 4)


def clock_label(period: int, display_clock: str, state: str, *, halftime: bool = False) -> str | None:
    if state == "post":
        return "Final"
    if state != "in":
        return None
    if halftime:
        return "Half"
    if period >= 5:
        return f"OT {display_clock}".strip()
    return f"Q{period} {display_clock}".strip()


def _int(value: Any) -> int | None:
    try:
        return int(value)
    except (TypeError, ValueError):
        return None


def _season_type(payload: dict[str, Any]) -> str | None:
    """The scoreboard's part of the season from ESPN's season type (top level, else the first event's, else the
    league block's); None when the payload carries none we recognise."""

    candidates: list[Any] = [payload.get("season")]
    events = payload.get("events") or []
    if events and isinstance(events[0], dict):
        candidates.append(events[0].get("season"))
    for league in payload.get("leagues") or []:
        if isinstance(league, dict):
            candidates.append(league.get("season"))
    for season in candidates:
        raw = season.get("type") if isinstance(season, dict) else None
        if isinstance(raw, dict):
            raw = raw.get("type") or raw.get("id")
        number = _int(raw)
        if number in _SEASON_TYPES:
            return _SEASON_TYPES[number]
    return None


def _calendar_label(payload: dict[str, Any], week: Any) -> str | None:
    """ESPN's own name for the postseason week shown ("Wild Card", "Super Bowl"), from the calendar it sends with every board."""

    number = _int(week)
    for league in payload.get("leagues") or []:
        for part in (league.get("calendar") or []) if isinstance(league, dict) else []:
            if not isinstance(part, dict) or _int(part.get("value")) != 3:
                continue
            for entry in part.get("entries") or []:
                if isinstance(entry, dict) and number is not None and _int(entry.get("value")) == number:
                    return str(entry.get("label") or "").strip() or None
    return None


def board_phase(board: dict[str, Any] | None) -> str | None:
    """preseason | regular | postseason | offseason, or None when the board does not say."""

    phase = (board or {}).get("season_type")
    return phase if phase in _SEASON_TYPES.values() else None


def fantasy_week(board: dict[str, Any] | None, *, clock_week: int | None = None) -> int:
    """The fantasy (regular-season) week a scoreboard stands for; 0 when it is not a regular-season board.

    The ONE place an ESPN week becomes a fantasy week. ESPN restarts its week number in the preseason and the
    postseason, so a postseason "week 1" is the Wild Card round, never Week 1 of the fantasy season. A board that
    does not say which part of the season it is falls back to the season clock's own dates (``clock_week``, else
    ``season_clock.nfl_week()``), never to ESPN's number."""

    if not board:
        return 0
    phase = board_phase(board)
    if phase == PHASE_REGULAR:
        try:
            return max(0, int(board.get("week") or 0))
        except (TypeError, ValueError):
            return 0
    if phase is not None:
        return 0
    if clock_week is not None:
        return max(0, int(clock_week))
    from modules import season_clock

    return int(season_clock.nfl_week())


def round_label(board: dict[str, Any] | None) -> str | None:
    """The playoff round in words ("Divisional round"), only for a postseason board."""

    if board_phase(board) != PHASE_POSTSEASON:
        return None
    text = str(board.get("week_text") or "").strip()
    if text:
        return text
    return _POSTSEASON_ROUNDS.get(_int(board.get("week")) or 0)


def parse_scoreboard(payload: Any) -> dict[str, Any] | None:
    """``{"week": int|None, "teams": {TEAM: info}}`` from the raw ESPN payload."""

    if not isinstance(payload, dict):
        return None
    week_block = payload.get("week") or {}
    week = week_block.get("number")
    teams: dict[str, Any] = {}
    for event in payload.get("events") or []:
        try:
            comp = (event.get("competitions") or [None])[0] or {}
            status = event.get("status") or comp.get("status") or {}
            stype = status.get("type") or {}
            state = str(stype.get("state") or "")
            name = str(stype.get("name") or "")
            halftime = name == "STATUS_HALFTIME"
            period = int(status.get("period") or 0)
            clock = float(status.get("clock") or 0.0)
            display = str(status.get("displayClock") or "")
            kickoff_at = str(event.get("date") or comp.get("date") or "") or None
            competitors = {str(c.get("homeAway")): c for c in comp.get("competitors") or []}
            home, away = competitors.get("home"), competitors.get("away")
            if not home or not away:
                continue
            situation = comp.get("situation") or {}
            frac = fraction_remaining(period, clock, state, halftime=halftime)
            label = clock_label(period, display, state, halftime=halftime)
            for side, other, is_home in ((home, away, True), (away, home, False)):
                code = canonical_team((side.get("team") or {}).get("abbreviation"))
                opp = canonical_team((other.get("team") or {}).get("abbreviation"))
                if not code:
                    continue
                poss_id = str(situation.get("possession") or "")
                teams[code] = {
                    "state": state,  # pre | in | post
                    "status_name": name,
                    "delayed": "DELAY" in name or "SUSPEND" in name,
                    "fraction_remaining": frac,
                    "label": label,
                    "period": period,
                    "is_home": is_home,
                    "opponent": opp,
                    "team_score": _int(side.get("score")),
                    "opponent_score": _int(other.get("score")),
                    "situation": (
                        (str(situation.get("downDistanceText") or "") or None) if state == "in" and not halftime else None
                    ),
                    "kickoff_at": kickoff_at,
                    "has_ball": bool(poss_id) and poss_id == str((side.get("team") or {}).get("id") or ""),
                }
        except Exception:  # noqa: BLE001 - one bad event never drops the board
            logger.debug("scoreboard event skipped", exc_info=True)
    year = (payload.get("season") or {}).get("year")
    return {
        "week": int(week) if isinstance(week, (int, float)) else None,
        "week_text": _calendar_label(payload, week) or (str(week_block.get("text") or "").strip() or None),
        "season": int(year) if isinstance(year, (int, float)) else None,
        "season_type": _season_type(payload),
        "teams": teams,
    }


def _fetch() -> Any:
    import requests

    response = requests.get(SCOREBOARD_URL, timeout=5, headers={"User-Agent": USER_AGENT})
    response.raise_for_status()
    return response.json()


def current_board() -> dict[str, Any] | None:
    """Parsed scoreboard cached for the live TTL, or None when disabled or unavailable."""

    if not enabled():
        return None
    now = time.monotonic()
    if _memo["board"] is not None and now - _memo["at"] < 3.0:
        return _memo["board"]  # one request reads many starters
    board = _current_board_uncached()
    _memo.update(at=now, board=board)
    return board


def _current_board_uncached() -> dict[str, Any] | None:
    try:
        from modules import live_policy, sleeper_cache

        live = live_policy.is_live()
        ttl = LIVE_TTL_SECONDS if live else IDLE_TTL_SECONDS
        payload = sleeper_cache.shared_json(
            SCOREBOARD_URL,
            ttl=ttl,
            fetch=_fetch,
            store_ttl=max(ttl * 4, 300.0),
            max_age_on_error=max(ttl * 3, 90.0),
        )
        return parse_scoreboard(payload)
    except Exception:  # noqa: BLE001 - best effort; wall-clock fallback
        logger.debug("scoreboard unavailable", exc_info=True)
        return None


def team_info(board: dict[str, Any] | None, team: Any, week: int | None, season: int | None = None) -> dict[str, Any] | None:
    """This team's game on the board, only when the board is for ``week`` (and ``season`` when both are known)."""

    if not board or not team:
        return None
    if board.get("season") is not None and season is not None and int(board["season"]) != int(season):
        return None
    if week is not None and fantasy_week(board) != int(week):
        return None
    return (board.get("teams") or {}).get(canonical_team(team))
