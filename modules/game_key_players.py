"""Key players of ONE NFL game, for the app's game page.

During and after a game: the best performers of both teams by what they did in
this game (Sleeper's own PPR points from the shared league-wide week line, see
``modules.live_stat_lines``), whatever their ranking. Anyone who scored a
touchdown is always included. Before kickoff: the best-known players of each
team (Sleeper's interest rank, no numbers shown). Pure functions; the route
supplies the board, the stat payload and the players map, so a request adds no
upstream call.
"""

from __future__ import annotations

import re
from typing import Any, Mapping

from modules import fantasy_scoring_engine
from modules.nfl_teams import canonical_team

PER_TEAM_TOP = 4
WATCH_PER_TEAM = 3
SKILL_POSITIONS = ("QB", "RB", "WR", "TE")
SCORING_POSITIONS = ("QB", "RB", "WR", "TE", "K", "DEF")
UNAVAILABLE_INJURY = {"out", "ir", "doubtful", "pup", "sus", "suspended", "nfi", "cov"}
_GAME_ID = re.compile(r"^(\d{4})_(\d{2})_([A-Z]{2,4})_([A-Z]{2,4})$")


def parse_game_id(game_id: str) -> tuple[int, int, str, str] | None:
    """``(season, week, away, home)`` from ``2026_08_WAS_JAX``, or None when malformed."""

    match = _GAME_ID.match(str(game_id or "").strip().upper())
    if not match:
        return None
    season, week, away, home = int(match[1]), int(match[2]), canonical_team(match[3]), canonical_team(match[4])
    if week < 1 or week > 25 or not away or not home or away == home:
        return None
    return season, week, away, home


def _num(value: Any) -> float:
    try:
        number = float(value)
    except (TypeError, ValueError):
        return 0.0
    return number if number == number else 0.0


def td_count(row: Mapping[str, Any]) -> int:
    """Touchdowns that are the player's own to show (rushing, receiving, defense, return, fumble recovery)."""

    return int(round(sum(_num(row.get(k)) for k in ("rush_td", "rec_td", "def_td", "fum_rec_td")) + max(_num(row.get("st_td")), _num(row.get("def_st_td")))))


def points_ppr(row: Mapping[str, Any]) -> float | None:
    """Sleeper's own PPR points for the line; the shared scoring engine's PPR when Sleeper has not stamped them yet."""

    raw = row.get("pts_ppr")
    if isinstance(raw, (int, float)) and raw == raw:
        return round(float(raw), 1)
    stats = {k: v for k, v in row.items() if isinstance(v, (int, float))}
    if not stats:
        return None
    try:
        return round(float(fantasy_scoring_engine.score_stats(stats, fantasy_scoring_engine.PPR).total), 1)
    except Exception:  # noqa: BLE001 - never invent a number
        return None


def _n(value: float) -> str:
    return str(int(round(value)))


def _count(value: float, one: str, many: str) -> str:
    return f"{_n(value)} {one if int(round(value)) == 1 else many}"


def stat_line_text(row: Mapping[str, Any], position: str | None) -> str:
    """A short plain stat line such as ``6 catches, 84 yards, 1 TD``."""

    pos = (position or "").upper()
    g = lambda k: _num(row.get(k))  # noqa: E731
    parts: list[str] = []
    if pos == "DEF":
        for key, one, many in (("sack", "sack", "sacks"), ("int", "interception", "interceptions"), ("fum_rec", "fumble recovery", "fumble recoveries"), ("safe", "safety", "safeties"), ("blk_kick", "blocked kick", "blocked kicks")):
            if g(key) >= 0.5:
                parts.append(_count(g(key), one, many))
    elif pos == "K":
        if g("fgm") >= 0.5:
            parts.append(_count(g("fgm"), "field goal", "field goals"))
        if g("xpm") >= 0.5:
            parts.append(_count(g("xpm"), "extra point", "extra points"))
    elif pos == "QB":
        if g("pass_att") >= 1:
            parts.append(f"{_n(g('pass_cmp'))} of {_n(g('pass_att'))} passing")
        if g("pass_yd") >= 1:
            parts.append(_count(g("pass_yd"), "yard", "yards"))
        if g("pass_td") >= 0.5:
            parts.append(_count(g("pass_td"), "passing TD", "passing TDs"))
        if g("pass_int") >= 0.5:
            parts.append(_count(g("pass_int"), "interception", "interceptions"))
        if g("rush_yd") >= 10 or g("rush_td") >= 0.5:
            parts.append(f"{_n(g('rush_yd'))} rushing yards")
    else:
        if g("rush_att") >= 1:
            parts.append(f"{_count(g('rush_att'), 'carry', 'carries')} for {_n(g('rush_yd'))} yards")
        if g("rec") >= 1:
            parts.append(f"{_count(g('rec'), 'catch', 'catches')} for {_n(g('rec_yd'))} yards")
    tds = td_count(row) if pos not in ("QB",) else int(round(g("rush_td") + g("rec_td")))
    if tds and pos != "K":
        parts.append(f"{tds} TD" if tds == 1 else f"{tds} TDs")
    if g("fum_lost") >= 0.5 and pos not in ("K", "DEF"):
        parts.append(_count(g("fum_lost"), "fumble lost", "fumbles lost"))
    return ", ".join(parts)


def _team_of(pid: str, info: Mapping[str, Any] | None) -> tuple[str | None, str | None]:
    row = info if isinstance(info, Mapping) else {}
    position = str(row.get("position") or "").upper() or None
    if position == "DEF" or (not row and pid.isalpha()):
        return canonical_team(row.get("team") or pid), "DEF"
    team = canonical_team(row.get("team")) if row.get("team") else None
    return team, position


def _name(pid: str, info: Mapping[str, Any] | None, position: str | None, team: str | None) -> str | None:
    if position == "DEF":
        return f"{team} defense" if team else None
    row = info if isinstance(info, Mapping) else {}
    full = row.get("full_name") or " ".join(str(row.get(k) or "") for k in ("first_name", "last_name")).strip()
    return str(full).strip() or None


def top_performers(
    payload: Mapping[str, Any], players: Mapping[str, Any], teams: tuple[str, str]
) -> list[dict[str, Any]]:
    """Both teams' best performers, best first. Per team: the top few by points plus every touchdown scorer."""

    by_team: dict[str, list[dict[str, Any]]] = {teams[0]: [], teams[1]: []}
    for pid, raw in payload.items():
        if not isinstance(raw, dict):
            continue
        team, position = _team_of(str(pid), players.get(str(pid)))
        if team not in by_team or not position:
            continue
        tds = td_count(raw)
        # Defenders and linemen have no fantasy line of their own, but a touchdown by one of them still belongs in the story of the game.
        if position not in SCORING_POSITIONS and not tds:
            continue
        pts = points_ppr(raw)
        if pts is None or (pts <= 0 and not tds):
            continue
        name = _name(str(pid), players.get(str(pid)), position, team)
        if not name:
            continue
        text = stat_line_text(raw, position)
        if not text:
            continue
        by_team[team].append({"player_id": str(pid), "name": name, "position": position, "team": team, "points": pts, "stat_line": text, "touchdowns": tds})
    out: list[dict[str, Any]] = []
    for rows in by_team.values():
        rows.sort(key=lambda r: (-r["points"], r["name"]))
        keep = rows[:PER_TEAM_TOP]
        keep += [r for r in rows[PER_TEAM_TOP:] if r["touchdowns"]]
        out.extend(keep)
    out.sort(key=lambda r: (-r["points"], r["name"]))
    return out


def players_to_watch(players: Mapping[str, Any], teams: tuple[str, str]) -> list[dict[str, Any]]:
    """Before kickoff: each team's best-known healthy skill players (Sleeper interest rank). No numbers are shown."""

    picked: dict[str, list[tuple[float, dict[str, Any]]]] = {teams[0]: [], teams[1]: []}
    for pid, info in players.items():
        if not isinstance(info, dict) or str(info.get("status") or "").lower() != "active":
            continue
        team = canonical_team(info.get("team")) if info.get("team") else None
        position = str(info.get("position") or "").upper()
        rank = info.get("search_rank")
        if team not in picked or position not in SKILL_POSITIONS or not isinstance(rank, (int, float)) or rank <= 0 or rank >= 9999999:
            continue
        if str(info.get("injury_status") or "").lower() in UNAVAILABLE_INJURY:
            continue
        name = _name(str(pid), info, position, team)
        if name:
            picked[team].append((float(rank), {"player_id": str(pid), "name": name, "position": position, "team": team, "points": None, "stat_line": "", "touchdowns": 0}))
    out: list[dict[str, Any]] = []
    for rows in picked.values():
        rows.sort(key=lambda r: r[0])
        out.extend(r[1] for r in rows[:WATCH_PER_TEAM])
    return out


def build(
    game_id: str,
    *,
    board: Mapping[str, Any] | None,
    payload: Mapping[str, Any] | None,
    players: Mapping[str, Any] | None,
    stored_final: Mapping[str, Any] | None = None,
) -> dict[str, Any] | None:
    """The key-players answer for a game, or None when ``game_id`` is malformed.

    ``mode``: ``performers`` (real numbers from this game), ``watch`` (pre-kickoff names), ``none`` (nothing reliable;
    ``reason`` says why in plain words). The scoreboard decides the game's state, and only a board for the same
    season and week is trusted; otherwise the state is unknown and no numbers are shown as live."""

    from modules import league_glance_desk

    parsed = parse_game_id(game_id)
    if not parsed:
        return None
    season, week, away, home = parsed
    base: dict[str, Any] = {"ok": True, "game_id": f"{season}_{week:02d}_{away}_{home}", "state": None, "mode": "none", "players": [], "reason": None}
    trusted = league_glance_desk._board_for(board, week, season)
    info = (trusted.get("teams") or {}).get(home) if trusted else None
    if not isinstance(info, dict) or canonical_team(info.get("opponent")) != away:
        base["reason"] = "unknown_game"
        return base
    state = league_glance_desk.board_game_state(info)
    base["state"] = state
    roster = players or {}
    if state == "before":
        watch = players_to_watch(roster, (away, home))
        if watch:
            base.update(mode="watch", players=watch)
        else:
            base["reason"] = "nothing_to_show"
        return base
    source = payload if payload else (stored_final if state == "final" and stored_final else None)
    if not source:
        base["reason"] = "stats_unavailable"
        return base
    rows = top_performers(source, roster, (away, home))
    base.update(mode="performers" if rows else "none", players=rows)
    if not rows:
        base["reason"] = "nobody_yet"
    return base
