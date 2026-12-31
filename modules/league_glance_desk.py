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

from modules import league_calendar, league_value_settings, live_scoreboard, nfl_schedule, sleeper, sleeper_leagues, this_week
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
    starter_points: Mapping[str, float] | None = None,
) -> list[dict[str, Any]]:
    """The caller's starters whose own game is live or kicks off later today (Eastern).

    `starter_points` (player id -> this week's points so far, from the matchups rows already fetched) adds an optional
    `points` to a live starter; absent when we have none."""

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
        item: dict[str, Any] = {
            "player_id": pid,
            "name": short_player_name(row.get("name")),
            "position": _text(row.get("position")),
            "team": team,
            "status": status,
            "kickoff_at": kickoff or None,
        }
        points = (starter_points or {}).get(pid) if status == "live" else None
        if points is not None:
            item["points"] = points
        out.append(item)
    # Live first, then by kickoff.
    out.sort(key=lambda item: (item["status"] != "live", item["kickoff_at"] or ""))
    return out


def _starter_points(entry: Mapping[str, Any]) -> dict[str, float]:
    """Player id -> points so far, from the matchups row the caller already fetched (Sleeper lists them by starter slot)."""

    starters = entry.get("starters") or []
    points = entry.get("starters_points") or []
    out: dict[str, float] = {}
    for index, pid in enumerate(starters):
        value = _points(points[index]) if index < len(points) else None
        if pid and str(pid) != "0" and value is not None:
            out[str(pid)] = value
    return out


def nfl_games(board: Mapping[str, Any] | None, teams: set[str], *, limit: int = 8) -> list[dict[str, Any]]:
    """The NFL games the caller cares about (a team of one of his players playing today), one entry per game.

    Straight from modules.live_scoreboard's cached board (about 20 s while live, 10 min idle): score, clock label and
    state (pre | in | post). Empty when the board is off, for another week, or none of his players' teams has a game."""

    if not board or not teams:
        return []
    out: list[dict[str, Any]] = []
    seen: set[frozenset[str]] = set()
    for code, info in sorted((board.get("teams") or {}).items()):
        if code not in teams or not isinstance(info, dict):
            continue
        opponent = _text(info.get("opponent")).upper()
        key = frozenset((code, opponent))
        if not opponent or key in seen:
            continue
        seen.add(key)
        home, away = (code, opponent) if info.get("is_home") else (opponent, code)
        mine, theirs = info.get("team_score"), info.get("opponent_score")
        home_score, away_score = (mine, theirs) if info.get("is_home") else (theirs, mine)
        started = info.get("state") in ("in", "post")
        out.append(
            {
                "away": away,
                "home": home,
                "away_score": away_score if started else None,
                "home_score": home_score if started else None,
                "state": _text(info.get("state")),
                "label": _text(info.get("label")) or None,
            }
        )
        if len(out) >= limit:
            break
    return out


GAME_STATES = ("before", "live", "halftime", "delayed", "final")


def board_game_state(info: Mapping[str, Any]) -> str:
    """The Desk's game state from one scoreboard team entry: before | live | halftime | delayed | final."""

    raw = _text(info.get("state"))
    if raw == "post":
        return "final"
    if info.get("delayed"):
        return "delayed"
    if raw == "in":
        return "halftime" if _text(info.get("status_name")) == "STATUS_HALFTIME" else "live"
    return "before"


def _board_for(board: Mapping[str, Any] | None, week: int, season: int) -> Mapping[str, Any] | None:
    """The scoreboard only when it is this week's (and this season's) board."""

    if not board or not board.get("teams"):
        return None
    if board.get("season") is not None and int(board["season"]) != int(season):
        return None
    if live_scoreboard.fantasy_week(board) != int(week):
        return None
    return board


def _schedule_games(games: pd.DataFrame | None, week: int, season: int, now: datetime) -> dict[frozenset[str], dict[str, Any]]:
    """This week's games from the cached nflverse schedule (kickoff time always, a state and score only as that file knows them)."""

    out: dict[frozenset[str], dict[str, Any]] = {}
    if games is None or getattr(games, "empty", True) or "home_team" not in games.columns:
        return out
    try:
        rows = games[(games["season"] == season) & (games["week"] == week)]
        if "game_type" in rows.columns:
            rows = rows[rows["game_type"] == "REG"]
        home_teams = sorted({_text(t).upper() for t in rows["home_team"]})
    except Exception:
        return out
    for home in home_teams:
        row = _game_for(home, week, season, games)
        if not row or not row.get("is_home"):
            continue
        away = _text(row.get("opponent")).upper()
        phase = _phase(row, now)
        state = {"in_progress": "live", "final": "final"}.get(phase or "", "before")
        played = bool(row.get("played"))
        out[frozenset((home, away))] = {
            "home": home,
            "away": away,
            "kickoff_at": _text(row.get("kickoff_at")) or None,
            "state": state,
            "home_score": row.get("team_score") if played else None,
            "away_score": row.get("opponent_score") if played else None,
        }
    return out


def week_games(
    board: Mapping[str, Any] | None,
    *,
    week: int,
    season: int,
    games: pd.DataFrame | None = None,
    starters_by_team: Mapping[str, list[Mapping[str, Any]]] | None = None,
    now: datetime | None = None,
) -> list[dict[str, Any]]:
    """Every NFL game this week, one entry per game, flagged with which of the caller's starters are in it.

    Scores, clock label and state come from the shared scoreboard board (the same one `nfl_games` reads); kickoff time
    from the board, else the cached nflverse schedule. When the board is off (or for another week) the schedule alone
    gives kickoff, a coarse state and no live score, and `scores_available` says so. `starters_by_team` maps a team
    code to `{"player_id", "name", "position", "team", "leagues": [{"league_id", "league_name"}]}` rows. A game with none
    of the caller's starters is still listed, with `has_your_starters` false."""

    when = now or datetime.now(timezone.utc)
    schedule = _schedule_games(games, week, season, when)
    live_board = _board_for(board, week, season)
    mine = starters_by_team or {}
    entries: dict[frozenset[str], dict[str, Any]] = {}
    if live_board:
        for code, info in sorted((live_board.get("teams") or {}).items()):
            if not isinstance(info, dict):
                continue
            opponent = _text(info.get("opponent")).upper()
            key = frozenset((code, opponent))
            if not opponent or key in entries:
                continue
            home, away = (code, opponent) if info.get("is_home") else (opponent, code)
            mine_score, theirs = info.get("team_score"), info.get("opponent_score")
            home_score, away_score = (mine_score, theirs) if info.get("is_home") else (theirs, mine_score)
            state = board_game_state(info)
            started = state != "before"
            entries[key] = {
                "home": home,
                "away": away,
                "kickoff_at": _text(info.get("kickoff_at")) or (schedule.get(key) or {}).get("kickoff_at"),
                "state": state,
                "label": _text(info.get("label")) or None,
                "home_score": home_score if started else None,
                "away_score": away_score if started else None,
                "scores_available": True,
            }
    for key, item in schedule.items():
        if key in entries:
            continue
        entries[key] = {
            "home": item["home"],
            "away": item["away"],
            "kickoff_at": item["kickoff_at"],
            "state": item["state"],
            "label": "Final" if item["state"] == "final" else None,
            "home_score": item["home_score"],
            "away_score": item["away_score"],
            "scores_available": item["home_score"] is not None,
        }
    out: list[dict[str, Any]] = []
    for item in entries.values():
        rows = [dict(r) for team in (item["away"], item["home"]) for r in mine.get(team, [])]
        out.append(
            {
                "game_id": f"{season}_{week:02d}_{item['away']}_{item['home']}",
                **item,
                "your_starters": rows,
                "has_your_starters": bool(rows),
            }
        )
    out.sort(key=lambda g: (g["kickoff_at"] or "9999", g["game_id"]))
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
            roster_rows=roster_rows,
            starter_ids=starters,
            games=games,
            week=week,
            season=season,
            now=now,
            starter_points=_starter_points(my_entry),
        ),
    }
