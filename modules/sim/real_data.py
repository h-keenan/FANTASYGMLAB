"""Where a real league's schedule and weekly stats come from: a small source interface with a file reader (tests, backfills) and a
reader over the three tables of ``docs/supabase_real_leagues.sql``, plus the writers that fill those tables.

Only nflverse data is read (CC BY 4.0, see ``modules/fantasy_stats_source.py``). Player identity is the nflverse gsis id (a team defense is
``DEF:<TEAM>``). Nothing here touches the network: a file source reads files it is given, a
table source reads the league database. A stats row is insert-only and keyed by its fingerprint, so a later correction is a NEW row; a
week that already settled never reads it again (the settled week carries the fingerprint it used, see ``real_week``).
"""

from __future__ import annotations

from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any, Mapping, Protocol, Sequence

from modules import fantasy_stats_source as fss
from modules.fantasy_stats_source import PlayerWeekStats, WeekSnapshot
from modules.sim import real_clock
from modules.sim.league_store import NFL_GAMES, NFL_PLAYER_STATUS, NFL_ROSTERS, NFL_WEEK_STATS
from modules.sim.store import CONFLICT, SimStoreError

SOURCE_NAME = fss.SOURCE_NAME


class RealDataSource(Protocol):
    """What a real league's clock needs: the season's schedule rows and one week's frozen stats (None while there are none)."""

    def games(self, season: int) -> list[dict[str, Any]]: ...

    def week_snapshot(self, season: int, week: int) -> WeekSnapshot | None: ...


def _now_text() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


@dataclass(frozen=True)
class PublicInfo:
    """What is public today about the players: ``teams`` (gsis id to the NFL team on the newest roster row) and ``out`` (gsis id to "Out",
    "Doubtful" or "Reserve", for the week asked). ``ok`` is False when the rosters could not be read (the log's last known teams are used then)."""

    teams: Mapping[str, str]
    out: Mapping[str, str]
    ok: bool = True
    rows: Mapping[str, Mapping[str, Any]] = field(default_factory=dict)  # the roster rows of every active, reserve or inactive player (a team defense is never here)


TEAM_STATUSES = ("ACT", "RES", "INA", "DEV")  # roster rows that say which team a player is on
# roster rows that say the NFL let him go or he retired (RET): he has no team (his fantasy owner keeps him). No roster status list is in the repo or its fixtures,
# so only the nflverse codes that mean "no longer on a team" are here; any other status changes nothing.
NO_TEAM_STATUSES = ("CUT", "TRC", "WAI", "W", "RET")
POOL_STATUSES = ("ACT", "RES", "INA")  # a practice squad player is not in the pool
OUT_STATUSES = ("Out", "Doubtful")  # the injury report words an automatic lineup trusts; "Questionable" is a coin flip and is not used


def public_from_rows(rosters: Sequence[Mapping[str, Any]], status_rows: Sequence[Mapping[str, Any]]) -> PublicInfo:
    teams = {str(r["gsis_id"]): str(r["team"]) for r in rosters if r.get("team") and r.get("status") in TEAM_STATUSES}
    teams.update({str(r["gsis_id"]): "" for r in rosters if r.get("status") in NO_TEAM_STATUSES and str(r["gsis_id"]) not in teams})  # cut: no team
    out = {str(r["gsis_id"]): "Reserve" for r in rosters if r.get("status") == "RES"}
    out.update({str(r["gsis_id"]): str(r["status"]) for r in status_rows if r.get("status") in OUT_STATUSES})
    rows = {str(r["gsis_id"]): dict(r) for r in rosters if r.get("team") and r.get("status") in POOL_STATUSES and r.get("gsis_id")}
    return PublicInfo(teams, out, True, rows)


class FileSource:
    """nflverse files on disk: ``stats_player_week_<season>.csv(.gz)`` and ``games.csv`` (the paths are the caller's, nothing is downloaded)."""

    name = SOURCE_NAME

    def __init__(self, stats_path: str, games_path: str, *, retrieved_at: str | None = None, cancelled: Mapping[str, str] | None = None) -> None:
        with open(stats_path, "rb") as fh:
            player_rows = fss.read_csv_bytes(fh.read())
        with open(games_path, "rb") as fh:
            game_rows = fss.read_csv_bytes(fh.read())
        self.retrieved_at = retrieved_at
        self._source = fss.NflverseSource(player_rows, game_rows, retrieved_at=retrieved_at)
        self._games = real_clock.games_from_nflverse(game_rows, updated_at=retrieved_at, cancelled=cancelled)
        self._weeks = {(int(float(r.get("season") or 0)), int(float(r.get("week") or 0))) for r in player_rows if str(r.get("season_type") or "REG") == "REG"}

    def games(self, season: int) -> list[dict[str, Any]]:
        return [dict(g) for g in self._games if g["season"] == season]

    def week_snapshot(self, season: int, week: int) -> WeekSnapshot | None:
        if (season, week) not in self._weeks:
            return None
        return self._source.fetch_week(season, week)


# ------------------------------------------------------------------ tables


def snapshot_to_row(snapshot: WeekSnapshot, *, final: bool = True) -> dict[str, Any]:
    """The ``nfl_week_stats`` row for a snapshot (lines as plain JSON)."""

    lines = {pid: {"name": ln.name, "position": ln.position, "team": ln.team, "opponent": ln.opponent,
                   "stats": {k: v for k, v in sorted(ln.stats.items()) if v}, "points_allowed": ln.points_allowed}
             for pid, ln in sorted(snapshot.lines.items())}
    return {"season": snapshot.season, "week": snapshot.week, "fingerprint": snapshot.fingerprint, "source": snapshot.source,
            "retrieved_at": snapshot.retrieved_at or _now_text(), "final": bool(final), "lines": lines}


def row_to_snapshot(row: Mapping[str, Any]) -> WeekSnapshot | None:
    """A snapshot from a stored row, or None when the row does not hash to its own fingerprint (a damaged row is never scored)."""

    lines = {str(pid): PlayerWeekStats(str(pid), str(v.get("name") or pid), str(v.get("position") or ""), str(v.get("team") or ""),
                                       str(v.get("opponent") or ""), {str(k): float(x) for k, x in (v.get("stats") or {}).items()},
                                       None if v.get("points_allowed") is None else int(v["points_allowed"]))
             for pid, v in (row.get("lines") or {}).items()}
    snap = WeekSnapshot(int(row["season"]), int(row["week"]), str(row.get("source") or SOURCE_NAME), str(row.get("retrieved_at") or "") or None, lines)
    return snap if snap.fingerprint == str(row["fingerprint"]) else None


class TableSource:
    """The league database's ``nfl_games`` and ``nfl_week_stats`` (a backend with ``select`` / ``insert_many``, as ``LeagueStore`` uses)."""

    name = SOURCE_NAME

    def __init__(self, backend: Any) -> None:
        self.b = backend

    def _select(self, table: str, **kw: Any) -> list[dict[str, Any]]:
        rows, err = self.b.select(table, **kw)
        if err:
            raise SimStoreError(err)
        return rows

    def games(self, season: int) -> list[dict[str, Any]]:
        return sorted(self._select(NFL_GAMES, filters={"season": str(season)}), key=lambda g: (int(g["week"]), str(g.get("kickoff_at")), str(g["game_id"])))

    def _all(self, table: str, key: str, filters: Mapping[str, str]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        cursor = ""
        while True:
            rows = self._select(table, filters={**filters, **({key: f"gt.{cursor}"} if cursor else {})}, order=f"{key}.asc", limit=900)
            out.extend(rows)
            if len(rows) < 900:
                return out
            cursor = str(rows[-1][key])

    def public_info(self, season: int, week: int) -> PublicInfo:
        """Today's teams and the injury list for ``week``: two reads, however many leagues or players there are."""

        return public_from_rows(self._all(NFL_ROSTERS, "gsis_id", {"season": str(season)}),
                                self._all(NFL_PLAYER_STATUS, "gsis_id", {"season": str(season), "week": str(week)}))

    def week_snapshot(self, season: int, week: int) -> WeekSnapshot | None:
        rows = self._select(NFL_WEEK_STATS, filters={"season": str(season), "week": str(week), "final": "true"}, order="retrieved_at.desc,fingerprint.asc", limit=1)
        return row_to_snapshot(rows[0]) if rows else None


def save_games(backend: Any, games: Sequence[Mapping[str, Any]]) -> int:
    """Insert the schedule rows that are new and update the ones whose kickoff, status or score moved. Returns how many rows were written."""

    have = {str(g["game_id"]): g for g in TableSource(backend)._select(NFL_GAMES)}
    wrote = 0
    for g in games:
        row = {k: g.get(k) for k in ("game_id", "season", "week", "away_team", "home_team", "kickoff_at", "status", "away_score", "home_score", "reason", "updated_at")}
        old = have.get(str(row["game_id"]))
        if old is None:
            ok, err = backend.insert_many(NFL_GAMES, [row])
            if not ok and err != CONFLICT:
                raise SimStoreError(err)
        elif any(old.get(k) != row[k] for k in row if k != "updated_at"):
            _, err = backend.update(NFL_GAMES, filters={"game_id": str(row["game_id"])}, values=row)
            if err:
                raise SimStoreError(err)
        else:
            continue
        wrote += 1
    return wrote


def save_week_stats(backend: Any, snapshot: WeekSnapshot, *, final: bool = True) -> bool:
    """Insert one week's stats (insert-only: the same fingerprint twice is a no-op, a corrected week is a new row)."""

    ok, err = backend.insert_many(NFL_WEEK_STATS, [snapshot_to_row(snapshot, final=final)])
    if ok:
        return True
    if err == CONFLICT:
        return False
    raise SimStoreError(err)


def ingest(backend: Any, source: RealDataSource, season: int, weeks: Sequence[int]) -> dict[str, int]:
    """Copy a season's schedule and the given weeks' stats from any source into the tables (what the hourly ingest job will call)."""

    wrote = save_games(backend, source.games(season))
    stored = 0
    for week in weeks:
        snap = source.week_snapshot(season, week)
        if snap is not None and save_week_stats(backend, snap):
            stored += 1
    return {"games": wrote, "weeks": stored}


__all__ = ["RealDataSource", "FileSource", "TableSource", "snapshot_to_row", "row_to_snapshot", "save_games", "save_week_stats", "ingest", "SOURCE_NAME"]
