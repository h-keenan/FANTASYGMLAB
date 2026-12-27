"""The Desk's per-league extras for GET /v1/leagues-glance.

Additive to modules.league_glance: this week's matchup (points, projections,
opponent, status, next kickoff), the lineup problem if there is one, and which
of the caller's starters play today. It reuses the reads the Dashboard and
Matchup endpoints already make (Sleeper matchups through its live-aware cache,
the cached valued-players frame, the cached NFL schedule) and the Dashboard's
own lineup rule (modules.this_week), so a number here is the number the
league's own page shows. No engine runs that the glance did not already run,
no per-player stats are read here: projections come in through a callable the
service owns (it shares one context per request).

Pure over its inputs apart from those cached reads. Every field is optional:
a league out of season, a bye week, a missing schedule or a missing roster
leaves that slot out, never a guess.
"""

from __future__ import annotations

from datetime import datetime, timezone
from typing import Any, Callable, Mapping
from zoneinfo import ZoneInfo

import pandas as pd

from modules import league_calendar, league_value_settings, nfl_schedule, sleeper, sleeper_leagues, this_week
from modules.player_names import short_player_name

_LOCAL_TZ = ZoneInfo("America/New_York")  # the schedule's own "gameday" timezone

ProjectFn = Callable[[str, Mapping[str, Any] | None, int], float | None]


def _text(value: object) -> str:
    if value is None:
        return ""
    try:
        if pd.isna(value):
            return ""
    except (TypeError, ValueError):
        pass
    return str(value).strip()


def _points(value: object) -> float | None:
    try:
        if value is None or isinstance(value, bool):
            return None
        number = float(value)  # type: ignore[arg-type]
        return None if number != number else round(number, 2)
    except (TypeError, ValueError):
        return None


def _game_for(team: str, week: int, season: int, games: pd.DataFrame | None) -> dict[str, Any] | None:
    if games is None or not team:
        return None
    try:
        return nfl_schedule.team_matchup_for_week(team, week, season, games=games)
    except Exception:
        return None


def _phase(game: dict[str, Any] | None, now: datetime) -> str | None:
    try:
        return nfl_schedule.game_phase(game, now=now)
    except Exception:
        return None


def game_state(phases: list[str | None]) -> str | None:
    """"live" | "final" | "pregame" | "between_games", None when no game status is known.

    Same rule as the Matchup endpoint's `game_state` (every starter's own NFL game)."""

    known = [p for p in phases if p]
    if not known:
        return None
    if "in_progress" in known:
        return "live"
    if all(p == "final" for p in known):
        return "final"
    if all(p == "scheduled" for p in known):
        return "pregame"
    return "between_games"


def _side(
    entry: Mapping[str, Any],
    team_by_id: Mapping[str, str],
    week: int,
    season: int,
    games: pd.DataFrame | None,
    now: datetime,
    scoring_settings: Mapping[str, Any] | None,
    project: ProjectFn | None,
) -> dict[str, Any]:
    """One side's points, projected total, game phases and next kickoff."""

    starters = [str(pid or "") for pid in (entry.get("starters") or [])]
    starters = [pid for pid in starters if pid and pid != "0"]
    starter_points = entry.get("starters_points") or []
    raw = [str(pid or "") for pid in (entry.get("starters") or [])]
    phases: list[str | None] = []
    kickoffs: list[datetime] = []
    projected_total = 0.0
    projection_complete = bool(starters) and project is not None
    for index, pid in enumerate(raw):
        if not pid or pid == "0":
            continue
        team = team_by_id.get(pid, "")
        game = _game_for(team, week, season, games)
        phase = _phase(game, now)
        phases.append(phase)
        actual = _points(starter_points[index]) if index < len(starter_points) else None
        if phase == "scheduled" and game and game.get("kickoff_at"):
            try:
                kickoffs.append(datetime.fromisoformat(game["kickoff_at"]))
            except ValueError:
                pass
        if not projection_complete:
            continue
        if phase in ("in_progress", "final") or (phase is None and actual):
            projected_total += actual or 0.0
        else:
            estimate = project(pid, scoring_settings, week) if project is not None else None
            if estimate is None:
                projection_complete = False
            else:
                projected_total += estimate
    return {
        "points": _points(entry.get("points")),
        "projected": round(projected_total, 1) if projection_complete else None,
        "phases": phases,
        "next_kickoff": min(kickoffs) if kickoffs else None,
    }


def build_matchup(
    *,
    league: Mapping[str, Any],
    my_entry: Mapping[str, Any],
    opponent_entry: Mapping[str, Any] | None,
    opponent_name: str,
    team_by_id: Mapping[str, str],
    games: pd.DataFrame | None,
    week: int,
    season: int,
    project: ProjectFn | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """This week's matchup. `status` is "bye" when the team has no opponent."""

    now = now or datetime.now(timezone.utc)
    if opponent_entry is None:
        return {"week": week, "status": "bye", "opponent_name": "", "points": None, "opponent_points": None}
    scoring = league.get("scoring_settings") if isinstance(league.get("scoring_settings"), Mapping) else None
    mine = _side(my_entry, team_by_id, week, season, games, now, scoring, project)
    theirs = _side(opponent_entry, team_by_id, week, season, games, now, scoring, project)
    state = game_state(mine["phases"] + theirs["phases"])
    my_points, their_points = mine["points"], theirs["points"]
    result = None
    if state in ("live", "final", "between_games") and my_points is not None and their_points is not None:
        result = "winning" if my_points > their_points else "losing" if my_points < their_points else "tied"
    kickoffs = [k for k in (mine["next_kickoff"], theirs["next_kickoff"]) if k is not None]
    next_kickoff = min(kickoffs) if kickoffs else None
    started = state in ("live", "final", "between_games")
    return {
        "week": week,
        "status": state or "unknown",
        "result": result,
        "opponent_name": opponent_name,
        # A real 0.0 before any game has started is not a score: leave points out until a game has.
        "points": my_points if started else None,
        "opponent_points": their_points if started else None,
        "projected_points": mine["projected"],
        "opponent_projected_points": theirs["projected"],
        "next_kickoff_at": next_kickoff.isoformat(timespec="seconds") if next_kickoff else None,
    }


def playing_today(
    *,
    roster_rows: Mapping[str, Mapping[str, Any]],
    starter_ids: list[str],
    games: pd.DataFrame | None,
    week: int,
    season: int,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """The caller's starters whose own game is live or kicks off later today (Eastern)."""

    now = now or datetime.now(timezone.utc)
    today = now.astimezone(_LOCAL_TZ).date()
    out: list[dict[str, Any]] = []
    for pid in starter_ids:
        row = roster_rows.get(pid)
        if not pid or pid == "0" or row is None:
            continue
        team = _text(row.get("team")).upper()
        game = _game_for(team, week, season, games)
        phase = _phase(game, now)
        status = ""
        kickoff = _text((game or {}).get("kickoff_at"))
        if phase == "in_progress":
            status = "live"
        elif phase == "scheduled" and kickoff:
            try:
                if datetime.fromisoformat(kickoff).astimezone(_LOCAL_TZ).date() == today:
                    status = "upcoming"
            except ValueError:
                status = ""
        if not status:
            continue
        out.append(
            {
                "player_id": pid,
                "name": short_player_name(row.get("name")),
                "position": _text(row.get("position")),
                "team": team,
                "status": status,
                "kickoff_at": kickoff or None,
            }
        )
    # Live first, then by kickoff.
    out.sort(key=lambda item: (item["status"] != "live", item["kickoff_at"] or ""))
    return out


def pick_top_action(
    *,
    lineup_row: Mapping[str, Any] | None,
    waiver: Mapping[str, Any] | None,
    trade: Mapping[str, Any] | None,
) -> dict[str, Any] | None:
    """The single most important move: a lineup problem, else the top add, else the top trade idea.

    Wording and destinations are the Dashboard's own (modules.this_week rows)."""

    if lineup_row and lineup_row.get("tone") == "risk":
        return {
            "kind": "lineup",
            "headline": lineup_row["headline"],
            "why": lineup_row["why"],
            "route": lineup_row.get("route") or "matchup",
            "player_id": lineup_row.get("player_id") or "",
        }
    if waiver and waiver.get("name") and waiver.get("reason"):
        return {
            "kind": "waiver",
            "headline": f"Top add: {short_player_name(waiver['name'])}",
            "why": waiver["reason"],
            "route": "waivers",
            "player_id": waiver.get("player_id") or "",
        }
    if trade and trade.get("headline"):
        return {
            "kind": "trade",
            "headline": trade["headline"],
            "why": "",
            "route": "trade_hub",
            "player_id": "",
        }
    return None


def build_desk_extras(
    *,
    league_id: str,
    lens: str,
    sleeper_username: str,
    players_db_path: str,
    project: ProjectFn | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """`{"matchup", "lineup_row", "playing_today"}` for the caller's team, or {} out of season / when unreadable.

    Never raises for an everyday missing-data state; a genuine failure propagates so the caller drops only
    these extras and keeps the league's record row."""

    league = sleeper.get_league(league_id)
    if not league or not league_calendar.is_in_season(league):
        return {}
    week = league_calendar.current_league_week(league) or 0
    if week <= 0:
        return {}
    user_id = sleeper_leagues.resolve_sleeper_user_id(sleeper_username) if _text(sleeper_username) else None
    if not user_id:
        return {}
    rosters = sleeper.get_rosters(league_id)
    my_roster = next((r for r in rosters if str(r.get("owner_id") or "") == user_id), None)
    if my_roster is None:
        return {}
    roster_id = str(my_roster.get("roster_id") or "")
    matchups = sleeper.get_matchups(league_id, week) or []
    my_entry = next((m for m in matchups if str(m.get("roster_id") or "") == roster_id), None)
    if my_entry is None:
        return {}
    matchup_id = my_entry.get("matchup_id")
    opponent_entry = (
        next((m for m in matchups if m.get("matchup_id") == matchup_id and str(m.get("roster_id") or "") != roster_id), None)
        if matchup_id is not None
        else None
    )

    valued = league_value_settings.build_valued_players_frame_cached(
        league_id=league_id, lens=lens, players_db_path=players_db_path
    )
    if valued is None or valued.empty:
        return {}
    season = int(league.get("season") or 0) or sleeper.default_player_stats_season()
    try:
        games = nfl_schedule.load_games()
    except Exception:
        games = None

    wanted = {str(pid) for e in (my_entry, opponent_entry or {}) for pid in (e.get("starters") or []) if pid and str(pid) != "0"}
    wanted |= {str(pid) for pid in (my_roster.get("players") or [])}
    rows = valued[valued["player_id"].astype(str).isin(wanted)]
    roster_rows: dict[str, dict[str, Any]] = {}
    team_by_id: dict[str, str] = {}
    for _, row in rows.iterrows():
        pid = str(row.get("player_id") or "")
        roster_rows[pid] = {
            "name": row.get("name"),
            "position": row.get("position"),
            "status": row.get("status"),
            "injury_status": row.get("injury_status"),
            "team": row.get("team"),
        }
        team_by_id[pid] = _text(row.get("team")).upper()

    profiles = sleeper.get_league_roster_profiles(league_id) or {}
    opponent_name = ""
    if opponent_entry is not None:
        opponent_name = _text((profiles.get(str(opponent_entry.get("roster_id") or "")) or {}).get("team_name"))

    matchup = build_matchup(
        league=league,
        my_entry=my_entry,
        opponent_entry=opponent_entry,
        opponent_name=opponent_name,
        team_by_id=team_by_id,
        games=games,
        week=week,
        season=season,
        project=project,
        now=now,
    )

    when = now or datetime.now(timezone.utc)
    starters = [str(pid or "0") for pid in (my_entry.get("starters") or my_roster.get("starters") or [])]
    bye_ids: set[str] = set()
    locked_ids: set[str] = set()
    for pid in starters:
        team = team_by_id.get(pid, "")
        game = _game_for(team, week, season, games)
        if game is not None and game.get("bye"):
            bye_ids.add(pid)
        elif game is not None and _phase(game, when) in ("in_progress", "final"):
            locked_ids.add(pid)
    lineup_row = this_week._lineup_row(  # the Dashboard's own lineup rule, not a second copy
        league, {**my_roster, "starters": starters}, roster_rows, bye_ids, week, locked_ids
    )
    return {
        "matchup": matchup,
        "lineup_row": lineup_row,
        "playing_today": playing_today(
            roster_rows=roster_rows, starter_ids=starters, games=games, week=week, season=season, now=now
        ),
    }
