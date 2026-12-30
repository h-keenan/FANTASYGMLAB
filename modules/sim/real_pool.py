"""The player pool of a real league: real players, teams, positions, birth dates and ids from the nflverse files only.

Sources (all nflverse, CC BY 4.0, https://www.nflverse.com/): ``players.csv`` (id, birth date, draft pick, rookie season), the season's
``roster_<season>.csv`` (team, position, status), ``stats_player_week_<season>.csv`` for the seasons before the league's season, and
``games.csv`` (real byes). Player identity is the nflverse gsis id; a team defense is ``DEF:<TEAM>``. Nothing here reads the network, a
database, a ranking site or any other provider: a ``PoolData`` source hands over parsed rows and a test hands over a tiny fixture.

The expected-points number is ours alone (``mean`` is points in a week he plays, ``expected`` is points per scheduled week):

* A player with history: his points per game in the last three seasons under THIS league's scoring (the scoring engine), games weighted
  1.0 / 0.55 / 0.30 from the most recent season back, pulled toward the position's typical rostered player by ``PRIOR_GAMES`` games so one
  big game never makes a star. ``expected`` multiplies that by his availability (games played over 17, same weights, pulled toward 80%).
* A rookie, or anybody with no games in those seasons, is ranked by DRAFT POSITION only (nflverse's overall pick): the bucket of the pick
  (1-32, 33-64, 65-100, 101-150, 151+, undrafted) sets a share of the position's typical player, measured from the rookies of the three
  seasons before (all of them, including the ones who never played). Nothing about the player's college, size, team or hype is used.
* A team defense is last seasons' points per game for that defense, pulled hard toward the league average (defenses swing from year to year).

No season at or after the league's own season is ever read (``build_pool`` asks the source for earlier seasons only).
"""

from __future__ import annotations

import csv
import gzip
import io
import os
from datetime import date
from typing import Any, Mapping, Protocol, Sequence

from modules import fantasy_stats_source as fss
from modules.fantasy_rescore import score_week
from modules.sim import real_clock, real_data
from modules.sim.league_store import NFL_PLAYERS, NFL_ROSTERS
from modules.sim.store import SimStoreError

SOURCE_NAME = "nflverse"
ATTRIBUTION = "Player data: nflverse (https://www.nflverse.com/), CC BY 4.0."
POSITIONS = ("QB", "RB", "WR", "TE", "K")
ROSTER_STATUSES = ("ACT", "RES", "INA")  # active, injured reserve, inactive: a practice squad player is not in the pool
HISTORY = 3  # seasons of production read, newest first
WEIGHTS = (1.0, 0.55, 0.30)
PRIOR_GAMES = 4.0
DEF_PRIOR_GAMES = 10.0
# Kickers and defenses: the weighted, shrunk model ranked them no better than last season's points. Tested on 2023, 2024 and 2025, each ranked from
# earlier seasons only: the simple rule has the better rank correlation with the real points in 2024 and 2025 (2023 is a tie for defenses and a win
# for the model for kickers), so it is used (scripts/real_pool_quality.py prints the numbers). A player with no points last season is ranked by the model.
SIMPLE_POSITIONS = ("K", "DEF")
TYPICAL_AVAILABILITY = 0.80
AVAILABILITY_PRIOR = 0.5  # weight, in seasons, of the 80% prior
SEASON_GAMES = 17
BUCKETS = (("1-32", 1, 32), ("33-64", 33, 64), ("65-100", 65, 100), ("101-150", 101, 150), ("151+", 151, 999), ("undrafted", 0, 0))
MIN_GAMES_TYPICAL = 4
PER_POINT = {"QB": 4.0, "RB": 5.0, "WR": 5.5, "TE": 6.0, "K": 2.0, "DEF": 2.0}  # points per week -> 0..100 value, the same scale the AI trade logic expects
MIN_AVAIL = 0.25
SD_RATIO = {"QB": 0.40, "RB": 0.55, "WR": 0.62, "TE": 0.62, "K": 0.55, "DEF": 0.55}
# The columns we keep from each file. Every other column (other providers' ids included) is dropped on read and never looked at.
PLAYER_COLUMNS = ("gsis_id", "display_name", "birth_date", "position", "latest_team", "rookie_season", "draft_year", "draft_pick", "years_of_experience")
ROSTER_COLUMNS = ("gsis_id", "full_name", "position", "team", "status", "birth_date", "draft_number", "rookie_year", "years_exp")
LAST_SEASON_COLUMN = "last_season"


def player_row(raw: Mapping[str, Any]) -> dict[str, Any]:
    """A ``players.csv`` row as the pool and the ``nfl_players`` table hold it (our names, nothing else kept)."""

    return {"gsis_id": str(raw.get("gsis_id") or ""), "name": str(raw.get("display_name") or ""), "position": str(raw.get("position") or ""),
            "birth_date": str(raw.get("birth_date") or ""), "rookie_season": _int(raw.get("rookie_season")) or None, "draft_year": _int(raw.get("draft_year")) or None,
            "draft_pick": _int(raw.get("draft_pick")) or None, "years_exp": _int(raw.get("years_of_experience")), "latest_team": str(raw.get("latest_team") or "")}


def roster_row(raw: Mapping[str, Any], season: int) -> dict[str, Any]:
    """A ``roster_<season>.csv`` row as the pool and the ``nfl_rosters`` table hold it."""

    return {"season": season, "gsis_id": str(raw.get("gsis_id") or ""), "name": str(raw.get("full_name") or ""), "position": str(raw.get("position") or ""),
            "team": str(raw.get("team") or ""), "status": str(raw.get("status") or ""), "birth_date": str(raw.get("birth_date") or "")}


class PoolData(Protocol):
    """What the pool builder reads: players (``player_row`` shape), a season's roster (``roster_row``), a season's weekly stat snapshots and the
    season's schedule rows (``nfl_games`` shape)."""

    def players(self) -> list[dict[str, Any]]: ...
    def roster(self, season: int) -> list[dict[str, Any]]: ...
    def snapshots(self, season: int) -> list[fss.WeekSnapshot]: ...
    def games(self, season: int) -> list[dict[str, Any]]: ...


def _read(path: str) -> list[dict[str, str]]:
    with open(path, "rb") as fh:
        return fss.read_csv_bytes(fh.read())


class FilePoolData:
    """nflverse files in one folder: ``players.csv``, ``roster_<season>.csv``, ``stats_player_week_<season>.csv[.gz]``, ``games.csv``."""

    def __init__(self, folder: str) -> None:
        self.folder = folder
        self.reads: list[str] = []  # the files read, in order (a test can prove which seasons were touched)
        self._games: list[dict[str, str]] | None = None
        self._snaps: dict[int, list[fss.WeekSnapshot]] = {}

    def _path(self, *names: str) -> str:
        for name in names:
            path = os.path.join(self.folder, name)
            if os.path.exists(path):
                return path
        raise FileNotFoundError(names[0])

    def players(self) -> list[dict[str, Any]]:
        self.reads.append("players")
        return [player_row(r) for r in _read(self._path("players.csv")) if r.get("gsis_id")]

    def roster(self, season: int) -> list[dict[str, Any]]:
        self.reads.append(f"roster:{season}")
        return [roster_row(r, season) for r in _read(self._path(f"roster_{season}.csv")) if r.get("gsis_id")]

    def _game_rows(self) -> list[dict[str, str]]:
        if self._games is None:
            self.reads.append("games")
            self._games = _read(self._path("games.csv"))
        return self._games

    def games(self, season: int) -> list[dict[str, Any]]:
        return [g for g in real_clock.games_from_nflverse(self._game_rows()) if g["season"] == season]

    def snapshots(self, season: int) -> list[fss.WeekSnapshot]:
        if season in self._snaps:
            return self._snaps[season]
        self.reads.append(f"stats:{season}")
        rows = _read(self._path(f"stats_player_week_{season}.csv.gz", f"stats_player_week_{season}.csv"))
        source = fss.NflverseSource(rows, self._game_rows())
        weeks = sorted({_int(r.get("week")) for r in rows if _int(r.get("season")) == season and str(r.get("season_type") or "REG") == "REG"})
        self._snaps[season] = [source.fetch_week(season, w) for w in weeks]
        return self._snaps[season]


PAGE = 900  # rows per read: the table service answers at most 1000 at a time


class TablePoolData:
    """The same data from the league database (``nfl_players``, ``nfl_rosters``, ``nfl_week_stats``, ``nfl_games``), filled by ``scripts/ingest_real_leagues.py``."""

    def __init__(self, backend: Any) -> None:
        self.b = backend

    def _all(self, table: str, key: str, filters: Mapping[str, str]) -> list[dict[str, Any]]:
        out: list[dict[str, Any]] = []
        cursor = ""
        while True:
            rows, err = self.b.select(table, filters={**filters, **({key: f"gt.{cursor}"} if cursor else {})}, order=f"{key}.asc", limit=PAGE)
            if err:
                raise SimStoreError(err)
            out.extend(rows)
            if len(rows) < PAGE:
                return out
            cursor = str(rows[-1][key])

    def players(self) -> list[dict[str, Any]]:
        return [{**r, "gsis_id": str(r["gsis_id"])} for r in self._all(NFL_PLAYERS, "gsis_id", {})]

    def roster(self, season: int) -> list[dict[str, Any]]:
        return self._all(NFL_ROSTERS, "gsis_id", {"season": str(season)})

    def snapshots(self, season: int) -> list[fss.WeekSnapshot]:
        rows, err = self.b.select(real_data.NFL_WEEK_STATS, filters={"season": str(season), "final": "true"}, order="week.asc,retrieved_at.desc")
        if err:
            raise SimStoreError(err)
        out: dict[int, fss.WeekSnapshot] = {}
        for row in rows:  # newest first within a week: the first readable one is the week's
            snap = real_data.row_to_snapshot(row) if int(row["week"]) not in out else None
            if snap is not None:
                out[int(row["week"])] = snap
        return [out[w] for w in sorted(out)]

    def games(self, season: int) -> list[dict[str, Any]]:
        return real_data.TableSource(self.b).games(season)


def write_gz(path: str, rows: Sequence[Mapping[str, Any]], columns: Sequence[str]) -> None:
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(columns)
    for r in rows:
        w.writerow([r.get(c, "") for c in columns])
    with gzip.GzipFile(path, "wb", mtime=0) as fh:
        fh.write(buf.getvalue().encode())


# ---------------------------------------------------------------- history


def _num(value: Any) -> float:
    try:
        x = float(value)
    except (TypeError, ValueError):
        return 0.0
    return x if x == x else 0.0


class Season:
    """One past season's weekly points under the league's scoring: ``pts`` and ``games`` per player, ``meta`` (name, position, team)."""

    def __init__(self, year: int, snapshots: Sequence[fss.WeekSnapshot], scoring: Mapping[str, Any]) -> None:
        self.year = year
        self.pts: dict[str, float] = {}
        self.games: dict[str, int] = {}
        self.meta: dict[str, tuple[str, str, str]] = {}
        for snap in snapshots:
            if snap.season != year:
                raise ValueError("a snapshot of another season")
            for pid, sc in score_week(scoring, snap).scores.items():
                self.pts[pid] = self.pts.get(pid, 0.0) + float(sc.total)
                self.games[pid] = self.games.get(pid, 0) + 1
                ln = snap.lines[pid]
                self.meta[pid] = (ln.name, ln.position, ln.team)


def _bucket(pick: int) -> str:
    for name, low, high in BUCKETS:
        if low and low <= pick <= high:
            return name
    return "undrafted"


def _int(value: Any) -> int:
    try:
        return int(float(value))
    except (TypeError, ValueError):
        return 0


class Model:
    """The expected-points model for one league season, fitted on earlier seasons only."""

    def __init__(self, seasons: Sequence[Season], players: Mapping[str, Mapping[str, str]], season: int) -> None:
        self.seasons = list(seasons)  # newest first
        self.players = players
        self.season = season
        last = self.seasons[0] if self.seasons else None
        self.prior: dict[str, float] = {}
        for pos in (*POSITIONS, "DEF"):
            vals = [last.pts[p] / last.games[p] for p in (last.pts if last else {}) if last.meta[p][1] == pos and last.games[p] >= MIN_GAMES_TYPICAL]
            self.prior[pos] = sum(vals) / len(vals) if vals else 0.0
        self.ratio, self.share = self._rookie_buckets()

    def _rookie_buckets(self) -> tuple[dict[str, float], dict[str, float]]:
        """For each draft bucket: how much of the position's typical points per game a rookie of that bucket produced per scheduled week, and how
        many of his weeks he played, from the rookie classes of the seasons read (a rookie who never played counts as zero)."""

        sums: dict[str, list[float]] = {b[0]: [] for b in BUCKETS}
        plays: dict[str, list[float]] = {b[0]: [] for b in BUCKETS}
        for s in self.seasons:
            for pid, p in self.players.items():
                if _int(p.get("rookie_season")) != s.year or p.get("position") not in POSITIONS or not self.prior.get(p["position"]):
                    continue
                bucket = _bucket(_int(p.get("draft_pick")))
                sums[bucket].append((s.pts.get(pid, 0.0) / SEASON_GAMES) / self.prior[p["position"]])
                plays[bucket].append(min(1.0, s.games.get(pid, 0) / SEASON_GAMES))
        ratio = {b: (sum(v) / len(v) if v else 0.0) for b, v in sums.items()}
        share = {b: max(MIN_AVAIL, sum(v) / len(v)) if v else MIN_AVAIL for b, v in plays.items()}
        return ratio, share

    def history(self, pid: str) -> tuple[float, float, float]:
        """(weighted points, weighted games, weighted season share) over the seasons read."""

        pts = games = share = wsum = 0.0
        for w, s in zip(WEIGHTS, self.seasons):
            pts += w * s.pts.get(pid, 0.0)
            games += w * s.games.get(pid, 0)
            share += w * min(1.0, s.games.get(pid, 0) / SEASON_GAMES)
            wsum += w
        return pts, games, share / wsum if wsum else 0.0

    def veteran(self, pid: str, pos: str) -> tuple[float, float] | None:
        pts, games, share = self.history(pid)
        if games <= 0:
            return None
        if pos in SIMPLE_POSITIONS and self.seasons and self.seasons[0].pts.get(pid) and self.seasons[0].games.get(pid):
            last = self.seasons[0]  # kickers and defenses: last season's points, as they are (see SIMPLE_POSITIONS)
            return last.pts[pid] / last.games[pid], last.pts[pid] / SEASON_GAMES
        k = DEF_PRIOR_GAMES if pos == "DEF" else PRIOR_GAMES
        mean = (pts + k * self.prior[pos]) / (games + k)
        wsum = sum(WEIGHTS[: len(self.seasons)])
        avail = (share * wsum + AVAILABILITY_PRIOR * TYPICAL_AVAILABILITY) / (wsum + AVAILABILITY_PRIOR)
        return mean, mean * avail

    def rookie(self, pos: str, pick: int) -> tuple[float, float]:
        bucket = _bucket(pick)
        expected = self.prior[pos] * self.ratio[bucket]
        return expected / self.share[bucket], expected

    def weekly_sd(self, pos: str, mean: float) -> float:
        return round(max(1.5, mean * SD_RATIO[pos]), 2)


# ------------------------------------------------------------------ the pool


class RealPool:
    """The same shape the sim's pool loaders return (``rows``, ``bye_weeks``, ``notes``), made from nflverse files only."""

    def __init__(self, rows: list[dict[str, Any]], bye_weeks: Mapping[str, int], notes: tuple[str, ...] = ()) -> None:
        self.rows = rows
        self.bye_weeks = dict(bye_weeks)
        self.notes = notes


METHOD_NOTES = (
    "Expected points come from our own scoring of past seasons of nflverse stats.",
    "Rookies and players with no games in the last three seasons are ranked by draft position only: the bucket of the overall pick sets a share of the "
    "position's typical player, measured from the three rookie classes before. Undrafted players get the undrafted bucket.",
    "Kickers and defenses are ranked by last season's points: in tests on 2023, 2024 and 2025 that matched or beat the weighted model in most seasons.",
    ATTRIBUTION,
)


def _age(birth: str, season: int) -> float:
    try:
        born = date.fromisoformat(birth[:10])
    except ValueError:
        return 26.0
    return round((date(season, 9, 1) - born).days / 365.25, 1)


def build_pool(data: PoolData, season: int, scoring: Mapping[str, Any], *, history: int = HISTORY, byes_through: int = 18,
               universe: str = "roster") -> RealPool:
    """The pool for ``season`` from nflverse rows. Only seasons before ``season`` are read for production. ``universe`` is who is in the pool:
    ``roster`` (the season's roster: active, injured reserve and inactive players of every team) or ``history`` (everybody who played in the
    newest season read plus the season's draft class: for checking the ranking from before a season began)."""

    player_rows = {r["gsis_id"]: r for r in data.players()}
    seasons = [Season(y, data.snapshots(y), scoring) for y in (season - i for i in range(1, history + 1))]
    model = Model(seasons, player_rows, season)
    game_rows = data.games(season)
    byes = real_clock.bye_weeks(game_rows, season, byes_through)
    cand: dict[str, dict[str, Any]] = {}

    def add(pid: str, name: str, pos: str, team: str, birth: str, rookie: bool) -> None:
        base = player_rows.get(pid, {})
        cand[pid] = {"name": name or base.get("name") or pid, "pos": pos, "team": team, "birth": birth or base.get("birth_date") or "",
                     "pick": base.get("draft_pick") or 0, "rookie": rookie, "exp": base.get("years_exp") or 0}

    if universe == "roster":
        for r in data.roster(season):
            if r["position"] in POSITIONS and r["status"] in ROSTER_STATUSES and r["team"]:
                add(r["gsis_id"], r["name"], r["position"], r["team"], r["birth_date"], _int(player_rows.get(r["gsis_id"], {}).get("rookie_season")) == season)
    else:
        for pid, (name, pos, team) in seasons[0].meta.items():
            if pos in POSITIONS and not pid.startswith("DEF:"):
                add(pid, name, pos, team, "", False)
        for pid, base in player_rows.items():
            if _int(base.get("draft_year")) == season and base["position"] in POSITIONS:
                add(pid, base["name"], base["position"], base["latest_team"], base["birth_date"], True)
    rows: list[dict[str, Any]] = []
    for pid, c in sorted(cand.items()):
        pos = c["pos"]
        got = model.veteran(pid, pos)
        basis = "history"
        if got is None:
            got = model.rookie(pos, _int(c["pick"]))
            basis = "draft"
        mean, expected = got
        rows.append({"pid": pid, "name": c["name"], "pos": pos, "nfl_team": c["team"], "age": _age(c["birth"], season),
                     "market": round(min(100.0, expected * PER_POINT[pos]), 1), "mean": round(mean, 3), "sd": model.weekly_sd(pos, mean), "injury_weeks": 0,
                     "extra": {"gsis_id": pid, "birth_date": c["birth"], "draft_pick": _int(c["pick"]) or None, "years_exp": _int(c["exp"]), "is_rookie": bool(c["rookie"]),
                               "expected": round(expected, 3), "basis": basis}})
    for team in sorted({str(t) for g in game_rows for t in (g["home_team"], g["away_team"])}):
        pid = f"DEF:{team}"
        got = model.veteran(pid, "DEF")
        mean = got[0] if got is not None else model.prior["DEF"]
        rows.append({"pid": pid, "name": f"{team} defense", "pos": "DEF", "nfl_team": team, "age": 26.0, "market": round(min(100.0, mean * PER_POINT["DEF"]), 1),
                     "mean": round(mean, 3), "sd": model.weekly_sd("DEF", mean), "injury_weeks": 0,
                     "extra": {"gsis_id": None, "birth_date": "", "draft_pick": None, "years_exp": 5, "is_rookie": False, "expected": round(mean, 3),
                               "basis": "history" if got else "league"}})
    rows.sort(key=lambda r: (r["pos"], -r["extra"]["expected"], r["pid"]))
    return RealPool(rows, byes, METHOD_NOTES)


def rank_by_position(pool: RealPool) -> dict[str, list[str]]:
    """Player ids best first within each position, by the ``expected`` number."""

    out: dict[str, list[str]] = {}
    for r in sorted(pool.rows, key=lambda r: (-r["extra"]["expected"], r["pid"])):
        out.setdefault(r["pos"], []).append(r["pid"])
    return out


def real_pool_loader(data: PoolData, scoring_of: Any) -> Any:
    cache: dict[tuple[int, str], RealPool] = {}

    def load(season: int, settings: Any) -> RealPool:
        scoring = scoring_of(settings)
        key = (season, repr(sorted(scoring.items(), key=lambda kv: str(kv[0]))))
        if key not in cache:
            cache[key] = build_pool(data, season, scoring)
        return cache[key]

    return load


__all__ = ["SOURCE_NAME", "ATTRIBUTION", "POSITIONS", "PoolData", "FilePoolData", "RealPool", "Model", "Season", "build_pool", "rank_by_position", "real_pool_loader",
           "TablePoolData", "write_gz", "METHOD_NOTES", "player_row", "roster_row", "PLAYER_COLUMNS", "ROSTER_COLUMNS", "LAST_SEASON_COLUMN"]
