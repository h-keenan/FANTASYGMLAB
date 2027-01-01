"""Season totals for the positions the player table has no columns for: kickers, defenders and team defenses.

Inputs are the weekly rows ``modules.sleeper`` already keeps (``WEEKLY_BOX_SCORE_FIELD_MAP``,
``WEEKLY_IDP_FIELD_MAP`` and ``WEEKLY_TEAM_DEFENSE_FIELD_MAP``),
so this adds no provider call. Sleeper leaves zero-valued stats out of a week, so a missing stat in a game the player
appeared in is a real 0, while a season with no such games has no totals at all (never a made up row of zeros).
"""

from __future__ import annotations

from typing import Any, Iterable, Mapping

from modules import idp_scoring
from modules.player_quick_view import SeasonStatView, StatItem

# label, weekly field, note, always shown (a real 0 still tells you something); the others only appear once there is one.
_DEFENDER_STATS = (
    ("Tackles", "idp_tkl", "Solo and assisted tackles.", True),
    ("Solo Tackles", "idp_tkl_solo", "Tackles made alone.", False),
    ("Sacks", "idp_sack", "Half sacks count as 0.5.", True),
    ("Tackles For Loss", "idp_tkl_loss", "Tackles behind the line of scrimmage.", False),
    ("QB Hits", "idp_qb_hit", "Hits on the quarterback.", False),
    ("Interceptions", "idp_int", "Passes intercepted.", True),
    ("Passes Defended", "idp_pass_def", "Passes knocked down or broken up.", False),
    ("Forced Fumbles", "idp_ff", "Fumbles forced.", False),
    ("Fumbles Recovered", "idp_fum_rec", "Opponent fumbles recovered.", False),
    ("Touchdowns", "idp_def_td", "Defensive touchdowns.", False),
)


def _number(value: float) -> str:
    return str(int(value)) if float(value).is_integer() else f"{value:.1f}"


def _games(player_stats: Mapping[str, Any] | None) -> list[Mapping[str, Any]]:
    weekly = player_stats.get("weekly") if isinstance(player_stats, Mapping) else None
    return [row for row in (weekly or ()) if isinstance(row, Mapping) and float(row.get("games_played") or 0) > 0]


def _total(rows: Iterable[Mapping[str, Any]], field: str) -> float:
    return sum(float(row.get(field) or 0) for row in rows)


def _item(label: str, value: str, note: str) -> StatItem:
    return StatItem(label=label, value=value, note=note, tone="power")


def kicking_items(player_stats: Mapping[str, Any] | None) -> tuple[StatItem, ...]:
    """Field goals and extra points made out of tried. Empty when he has tried none."""

    rows = _games(player_stats)
    made, tried = _total(rows, "field_goals_made"), _total(rows, "field_goals_attempted")
    extra_made, extra_tried = _total(rows, "extra_points_made"), _total(rows, "extra_points_attempted")
    items: list[StatItem] = []
    if tried > 0:
        items.append(_item("Field Goals", f"{_number(made)}/{_number(tried)}", "Made out of tried."))
        items.append(_item("Field Goal %", f"{round(100 * made / tried)}%", "Share of field goals made."))
    if extra_tried > 0:
        items.append(_item("Extra Points", f"{_number(extra_made)}/{_number(extra_tried)}", "Made out of tried."))
    return tuple(items)


def defender_season(player_stats: Mapping[str, Any] | None, season: int | None) -> SeasonStatView | None:
    """A defender's season, or None when no kept week has defensive data. No fantasy points: leagues score defenders
    too differently for one number to be true."""

    rows = _games(player_stats)
    if not any("defensive_snaps" in row or any(field in row for field in idp_scoring.SCORED_ROW_FIELDS) for row in rows):
        return None
    items = [_item("Games", str(len(rows)), "Season games played.")]
    for label, field, note, always in _DEFENDER_STATS:
        total = _total(rows, field)
        if always or total > 0:
            items.append(_item(label, _number(total), note))
    team_snaps = [row for row in rows if float(row.get("team_defensive_snaps") or 0) > 0]
    usage: tuple[StatItem, ...] = ()
    if team_snaps:
        share = _total(team_snaps, "defensive_snaps") / _total(team_snaps, "team_defensive_snaps")
        usage = (_item("Snap Share", f"{round(100 * min(1.0, share))}%", "Share of his team's defensive plays, in games he played."),)
    return SeasonStatView(
        season=season, season_type="Regular Season", games=len(rows), complete=None,
        key_stats=tuple(items), fantasy=(), usage=usage,
    )


def team_defense_season(player_stats: Mapping[str, Any] | None, season: int | None) -> SeasonStatView | None:
    """A team defense's season, or None when no kept week has one. Points and yards allowed are per game."""

    rows = [row for row in _games(player_stats) if "team_def_points_allowed" in row]
    if not rows:
        return None
    touchdowns = _total(rows, "team_def_touchdowns") + _total(rows, "team_def_special_teams_touchdowns")
    takeaways = _total(rows, "team_def_interceptions") + _total(rows, "team_def_fumbles_recovered")
    items = [
        _item("Games", str(len(rows)), "Season games played."),
        _item("Points Allowed/Gm", f"{_total(rows, 'team_def_points_allowed') / len(rows):.1f}", "Points given up per game."),
    ]
    with_yards = [row for row in rows if "team_def_yards_allowed" in row]
    if with_yards:
        per_game = _total(with_yards, "team_def_yards_allowed") / len(with_yards)
        items.append(_item("Yards Allowed/Gm", str(round(per_game)), "Yards given up per game."))
    items += [
        _item("Sacks", _number(_total(rows, "team_def_sacks")), "Season sacks."),
        _item("Takeaways", _number(takeaways), "Interceptions and fumbles recovered."),
        _item("Interceptions", _number(_total(rows, "team_def_interceptions")), "Passes intercepted."),
        _item("Touchdowns", _number(touchdowns), "Scored by the defense and special teams."),
    ]
    for label, field, note in (
        ("Safeties", "team_def_safeties", "Two point safeties."),
        ("Blocked Kicks", "team_def_blocked_kicks", "Kicks and punts blocked."),
    ):
        total = _total(rows, field)
        if total > 0:
            items.append(_item(label, _number(total), note))
    return SeasonStatView(
        season=season, season_type="Regular Season", games=len(rows), complete=None,
        key_stats=tuple(items), fantasy=(), usage=(),
    )
