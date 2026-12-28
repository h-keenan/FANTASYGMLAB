"""Where raw weekly stats come from: a small source interface plus a reader for
past seasons from nflverse.

Licence (docs/advanced-stats-licensing-2026-11.md): only nflverse datasets that
doc marks USED are read here: ``stats_player`` (CC BY 4.0). Team defense also
needs final scores, which come from nflverse's ``games.csv`` (nfldata), the
same file ``modules/nfl_schedule.py`` already uses. ``stats_team``, ``snap_counts``,
``ftn_charting`` and other releases are NOT used. Sleeper and ESPN stats are never
read: Sleeper's API is licensed for non-commercial use only.

Attribution wherever these figures are shown: ``ATTRIBUTION_TEXT``. The figures
are re-grouped and re-scored by us; that is a change to the data under CC BY.

A live provider later implements ``StatsSource.fetch_week`` and returns the same
``WeekSnapshot``. Corrections arrive as a new snapshot of the same week;
``modules.fantasy_rescore`` compares scores from two snapshots.
"""

from __future__ import annotations

import csv
import gzip
import hashlib
import io
import json
from dataclasses import dataclass
from typing import Any, Dict, Iterable, Mapping, Protocol

from modules import idp_scoring

SOURCE_NAME = "nflverse"
ATTRIBUTION_TEXT = "Stats: nflverse (nflverse.com), CC BY 4.0. Re-scored by FantasyDesk."
ATTRIBUTION_URL = "https://www.nflverse.com/"
STATS_PLAYER_URL = "https://github.com/nflverse/nflverse-data/releases/download/stats_player/stats_player_week_{season}.csv.gz"
GAMES_URL = "https://github.com/nflverse/nfldata/raw/master/data/games.csv"
MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024


@dataclass(frozen=True)
class PlayerWeekStats:
    player_id: str  # GSIS id, or "DEF:<TEAM>" for a team defense
    name: str
    position: str  # "DEF" for a team defense
    team: str
    opponent: str
    stats: Mapping[str, float]
    points_allowed: int | None = None


@dataclass(frozen=True)
class WeekSnapshot:
    season: int
    week: int
    source: str
    retrieved_at: str | None  # ISO time the provider data was captured
    lines: Mapping[str, PlayerWeekStats]

    @property
    def fingerprint(self) -> str:
        """Stable hash of the stats content: equal fingerprints mean no change."""

        payload = [
            [pid, ln.team, ln.position, ln.points_allowed, sorted((k, v) for k, v in ln.stats.items() if v)]
            for pid, ln in sorted(self.lines.items())
        ]
        return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()[:16]


class StatsSource(Protocol):
    """Anything that can produce a week of raw stats (past file or live feed)."""

    name: str

    def fetch_week(self, season: int, week: int) -> WeekSnapshot: ...


def _num(value: Any) -> float:
    if value is None:
        return 0.0
    text = str(value).strip()
    if text in ("", "NA", "NaN", "nan", "null"):
        return 0.0
    try:
        out = float(text)
    except ValueError:
        return 0.0
    return out if out == out else 0.0


# canonical stat key -> nflverse columns that are summed
_OFFENSE_MAP: Dict[str, tuple[str, ...]] = {
    "pass_att": ("attempts",), "pass_cmp": ("completions",), "pass_yd": ("passing_yards",),
    "pass_td": ("passing_tds",), "pass_int": ("passing_interceptions",), "pass_2pt": ("passing_2pt_conversions",),
    "pass_sack": ("sacks_suffered",), "pass_fd": ("passing_first_downs",),
    "rush_att": ("carries",), "rush_yd": ("rushing_yards",), "rush_td": ("rushing_tds",),
    "rush_2pt": ("rushing_2pt_conversions",), "rush_fd": ("rushing_first_downs",),
    "rec": ("receptions",), "rec_tgt": ("targets",), "rec_yd": ("receiving_yards",), "rec_td": ("receiving_tds",),
    "rec_2pt": ("receiving_2pt_conversions",), "rec_fd": ("receiving_first_downs",),
    "fum": ("rushing_fumbles", "receiving_fumbles", "sack_fumbles"),
    "fum_lost": ("rushing_fumbles_lost", "receiving_fumbles_lost", "sack_fumbles_lost"),
    "fum_rec_td": ("fumble_recovery_tds",), "st_td": ("special_teams_tds",),
    "fgm_0_19": ("fg_made_0_19",), "fgm_20_29": ("fg_made_20_29",), "fgm_30_39": ("fg_made_30_39",),
    "fgm_40_49": ("fg_made_40_49",), "fgm_50_59": ("fg_made_50_59",), "fgm_60p": ("fg_made_60_",),
    "fgmiss_0_19": ("fg_missed_0_19",), "fgmiss_20_29": ("fg_missed_20_29",), "fgmiss_30_39": ("fg_missed_30_39",),
    "fgmiss_40_49": ("fg_missed_40_49",), "fgmiss_50_59": ("fg_missed_50_59",), "fgmiss_60p": ("fg_missed_60_",),
    "xpm": ("pat_made",), "xpmiss": ("pat_missed",),
}
# idp row field -> nflverse columns summed (field names shared with idp_scoring)
_IDP_MAP: Dict[str, tuple[str, ...]] = {
    "idp_tkl_solo": ("def_tackles_solo",), "idp_tkl_ast": ("def_tackle_assists",),
    "idp_tkl": ("def_tackles_solo", "def_tackle_assists"), "idp_tkl_loss": ("def_tackles_for_loss",),
    "idp_sack": ("def_sacks",), "idp_qb_hit": ("def_qb_hits",), "idp_int": ("def_interceptions",),
    "idp_pass_def": ("def_pass_defended",), "idp_ff": ("def_fumbles_forced",),
    "idp_fum_rec": ("fumble_recovery_opp",), "idp_def_td": ("def_tds",), "idp_safe": ("def_safeties",),
    "idp_blk_kick": ("def_punt_blocks", "def_pat_blocks", "def_fg_blocks"),
    "idp_sack_yd": ("def_sack_yards",), "idp_int_ret_yd": ("def_interception_yards",),
    "idp_fum_ret_yd": ("fumble_recovery_yards_opp",),
}
assert set(_IDP_MAP) <= set(idp_scoring.SCORED_ROW_FIELDS)

# team-defense stat -> nflverse columns summed over the team's players that week
_TEAM_DEFENSE_MAP: Dict[str, tuple[str, ...]] = {
    "int": ("def_interceptions",), "ff": ("def_fumbles_forced",),
    "fum_rec": ("fumble_recovery_opp",), "def_st_td": ("special_teams_tds",),
    "safe": ("def_safeties",), "blk_kick": ("def_punt_blocks", "def_pat_blocks", "def_fg_blocks"),
    "def_2pt": ("def_2pt_made",),
}

DEFENDER_POSITIONS = frozenset({"DL", "DE", "DT", "NT", "LB", "ILB", "OLB", "MLB", "CB", "DB", "S", "SAF", "FS", "SS"})

NFLVERSE_POSITION_ALIASES = {"SAF": "S", "DB": "DB"}


def _sum(row: Mapping[str, Any], columns: Iterable[str]) -> float:
    return sum(_num(row.get(c)) for c in columns)


def read_csv_bytes(raw: bytes) -> list[dict[str, str]]:
    """CSV rows from plain or gzip bytes."""

    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    return list(csv.DictReader(io.StringIO(raw.decode("utf-8"))))


class NflverseSource:
    """Past-season reader over nflverse ``stats_player`` rows and ``games.csv`` rows.

    Rows are passed in (parsed CSV dicts) so the module does no I/O on import
    and tests use tiny fixtures; ``from_files`` and ``download`` do the I/O.
    """

    name = SOURCE_NAME

    def __init__(
        self,
        player_rows: Iterable[Mapping[str, Any]],
        game_rows: Iterable[Mapping[str, Any]],
        *,
        retrieved_at: str | None = None,
    ) -> None:
        self._rows = [r for r in player_rows if str(r.get("season_type") or "REG") == "REG"]
        self._games = [g for g in game_rows if str(g.get("game_type") or "REG") == "REG"]
        self.retrieved_at = retrieved_at

    @classmethod
    def from_files(cls, player_stats_path: str, games_path: str, *, retrieved_at: str | None = None) -> "NflverseSource":
        with open(player_stats_path, "rb") as fh:
            players = read_csv_bytes(fh.read())
        with open(games_path, "rb") as fh:
            games = read_csv_bytes(fh.read())
        return cls(players, games, retrieved_at=retrieved_at)

    @staticmethod
    def download(url: str, dest_path: str, *, timeout: float = 60.0) -> None:
        """Size-capped download of one permitted nflverse file (used by the proof script only)."""

        import urllib.request

        if not url.startswith("https://github.com/nflverse/"):
            raise ValueError("only nflverse release URLs are permitted")
        with urllib.request.urlopen(url, timeout=timeout) as resp, open(dest_path, "wb") as out:  # noqa: S310
            size = 0
            while chunk := resp.read(1 << 20):
                size += len(chunk)
                if size > MAX_DOWNLOAD_BYTES:
                    raise ValueError("download larger than the expected file")
                out.write(chunk)

    def _points_allowed(self, season: int, week: int) -> Dict[str, tuple[int, str]]:
        """team -> (points the opponent scored, opponent), from final scores."""

        out: Dict[str, tuple[int, str]] = {}
        for g in self._games:
            if int(_num(g.get("season"))) != season or int(_num(g.get("week"))) != week:
                continue
            if str(g.get("home_score") or "").strip() in ("", "NA"):
                continue  # unplayed: never treated as a shutout
            home, away = g["home_team"], g["away_team"]
            out[home] = (int(_num(g["away_score"])), away)
            out[away] = (int(_num(g["home_score"])), home)
        return out

    def fetch_week(self, season: int, week: int) -> WeekSnapshot:
        lines: Dict[str, PlayerWeekStats] = {}
        team_rows: Dict[str, list[Mapping[str, Any]]] = {}
        for row in self._rows:
            if int(_num(row.get("season"))) != season or int(_num(row.get("week"))) != week:
                continue
            pid = str(row.get("player_id") or "").strip()
            if not pid:
                continue
            team = str(row.get("team") or "")
            stats: Dict[str, float] = {}
            for key, cols in {**_OFFENSE_MAP, **_IDP_MAP}.items():
                value = _sum(row, cols)
                if value:
                    stats[key] = value
            position = str(row.get("position") or "").upper()
            lines[pid] = PlayerWeekStats(
                pid, str(row.get("player_display_name") or row.get("player_name") or pid),
                NFLVERSE_POSITION_ALIASES.get(position, position), team, str(row.get("opponent_team") or ""), stats,
            )
            team_rows.setdefault(team, []).append(row)
        allowed = self._points_allowed(season, week)
        for team, rows in sorted(team_rows.items()):
            stats = {}
            for key, cols in _TEAM_DEFENSE_MAP.items():
                value = sum(_sum(r, cols) for r in rows)
                if value:
                    stats[key] = value
            # Defensive TDs: ``def_tds`` is interception-return TDs and some fumble returns;
            # a defender's ``fumble_recovery_tds`` can hold the rest. Per defender take the
            # larger of the two (never the sum: one row can carry the same play in both).
            # Offensive players recovering their own fumble in the end zone are NOT defensive
            # TDs. Reconstructing 2025 final scores from TD counts supports this rule (see
            # tests/test_fantasy_scoring_proof.py), with a small residual stated there.
            td = sum(
                max(_num(r.get("def_tds")), _num(r.get("fumble_recovery_tds")))
                if str(r.get("position") or "").upper() in DEFENDER_POSITIONS else _num(r.get("def_tds"))
                for r in rows
            )
            if td:
                stats["def_td"] = td
            # Team sacks = sacks the OPPONENT's offence suffered. Summing defenders' credits
            # misses a sack in about 2% of games where nflverse credits no defender.
            opp_rows = team_rows.get(allowed.get(team, (None, ""))[1])
            sacks = (sum(_num(r.get("sacks_suffered")) for r in opp_rows) if opp_rows is not None
                     else sum(_num(r.get("def_sacks")) for r in rows))
            if sacks:
                stats["sack"] = sacks
            pts, opp = allowed.get(team, (None, ""))
            lines[f"DEF:{team}"] = PlayerWeekStats(f"DEF:{team}", f"{team} defense", "DEF", team, opp, stats, pts)
        return WeekSnapshot(season, week, SOURCE_NAME, self.retrieved_at, lines)
