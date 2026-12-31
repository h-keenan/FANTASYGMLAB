"""Which season a player's Schedule tab shows, in words, and whose games it lists.

The tab used to show the old season's results as if they were the schedule until
kickoff, attached the player's CURRENT team to every old week, and never said which
season it was. This picks the season from what exists:

* the coming season when its schedule is published (a team has an unplayed game);
* otherwise the season just finished, headed "(finished)" with a plain line that the
  next schedule is not out yet (never old games presented as the schedule);
* a player who changed teams shows, for each played week, the team he was on that
  week (nflverse weekly rows carry it), never the new team's old games.

Pure: the season clock, schedule lookup and per-week team history are passed in.
"""

from __future__ import annotations

from typing import Any, Callable, Mapping, Sequence

Row = dict[str, Any]


def _unplayed(rows: Sequence[Mapping[str, Any]]) -> bool:
    return any(not r.get("played") and not r.get("bye") for r in rows)


def _own_team_rows(
    team: str,
    season: int,
    rows: list[Row],
    team_by_week: Mapping[int, str] | None,
    schedule_for: Callable[[str, int], list[Row]],
) -> tuple[list[Row], bool]:
    """Replace each played week with the game of the team he was on that week."""

    if not team_by_week:
        return rows, False
    known = sorted(team_by_week)
    changed = False
    out: list[Row] = []
    cache: dict[str, dict[int, Row]] = {}
    for row in rows:
        week = int(row["week"])
        if row.get("bye") or not row.get("played"):
            out.append(row)
            continue
        earlier = [w for w in known if w <= week]
        week_team = team_by_week.get(week) or team_by_week[earlier[-1] if earlier else known[0]]
        if not week_team or str(week_team).upper() == str(team).upper():
            out.append(row)
            continue
        if week_team not in cache:
            cache[week_team] = {int(r["week"]): r for r in schedule_for(week_team, season)}
        other = cache[week_team].get(week)
        if other is None:
            # He played a week his earlier team had a bye: show nothing we cannot back up.
            continue
        out.append(dict(other))
        changed = True
    return out, changed


def build_player_schedule(
    *,
    team: str,
    clock_season: int,
    regular_season_now: bool,
    schedule_for: Callable[[str, int], list[Row]],
    team_by_week: Callable[[int], Mapping[int, str] | None],
) -> dict[str, Any]:
    """``{season, season_state, heading, notice, weeks}`` for one player's team."""

    candidates = [clock_season] if regular_season_now else [clock_season + 1, clock_season]
    for season in candidates:
        rows = schedule_for(team, season)
        if _unplayed(rows):
            return {
                "season": season,
                "season_state": "current",
                "heading": f"{season} season",
                "notice": "",
                "weeks": rows,
            }
    for season in candidates:
        rows = schedule_for(team, season)
        if not rows:
            continue
        rows, changed = _own_team_rows(team, season, rows, team_by_week(season), schedule_for)
        notice = f"The {season + 1} schedule is not out yet."
        if changed:
            notice += " Weeks show the team he played for that week."
        return {
            "season": season,
            "season_state": "finished",
            "heading": f"{season} season (finished)",
            "notice": notice,
            "weeks": rows,
        }
    coming = candidates[0]
    return {
        "season": coming,
        "season_state": "not_published",
        "heading": f"{coming} season",
        "notice": f"The {coming} schedule is not out yet.",
        "weeks": [],
    }
