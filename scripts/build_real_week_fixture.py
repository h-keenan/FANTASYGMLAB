"""Rebuild tests/fixtures/real_week/* from two downloaded nflverse files (never run in tests, no network here).

Usage (files downloaded by hand to a scratch folder, never committed):
    python scripts/build_real_week_fixture.py STATS_2025.csv.gz STATS_2024.csv.gz GAMES.csv OUT_DIR

Writes a trimmed 2025 regular-season stat file, the 2025 schedule with finals, and a small player pool whose projection
(``mean``) comes ONLY from the 2024 season, so nothing in the pool knows how 2025 went. Licence: nflverse, CC BY 4.0
(see tests/fixtures/real_week/ATTRIBUTION.md). Sleeper and ESPN data are never read.
"""

from __future__ import annotations

import csv
import gzip
import io
import sys
from collections import Counter
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from modules import fantasy_stats_source as fss  # noqa: E402
from modules.fantasy_rescore import score_week  # noqa: E402
from modules.fantasy_scoring_engine import HALF_PPR, KICKER_AND_DEFENSE  # noqa: E402

COLUMNS = ["player_id", "player_display_name", "position", "team", "opponent_team", "season", "week", "season_type", "def_tds",
           "def_sacks", "sacks_suffered", "def_2pt_made"]
GAME_COLUMNS = ["game_id", "season", "game_type", "week", "gameday", "gametime", "away_team", "away_score", "home_team", "home_score"]
KEEP = {"QB": 36, "RB": 70, "WR": 90, "TE": 36, "K": 32}
PER_POINT = {"QB": 4.0, "RB": 5.0, "WR": 5.5, "TE": 6.0, "K": 2.0, "DEF": 2.0}
MIN_GAMES = 8


def _read(path: str) -> list[dict[str, str]]:
    with open(path, "rb") as fh:
        return fss.read_csv_bytes(fh.read())


def main(stats25: str, stats24: str, games_path: str, out: str) -> None:
    out_dir = Path(out)
    out_dir.mkdir(parents=True, exist_ok=True)
    rows25 = [r for r in _read(stats25) if r.get("season_type", "REG") == "REG"]
    rows24 = _read(stats24)
    games = _read(games_path)
    columns = sorted({c for cols in (*fss._OFFENSE_MAP.values(), *fss._IDP_MAP.values(), *fss._TEAM_DEFENSE_MAP.values()) for c in cols} | set(COLUMNS))
    buf = io.StringIO()
    w = csv.writer(buf, lineterminator="\n")
    w.writerow(columns)
    for r in rows25:
        w.writerow([r.get(c, "") for c in columns])
    with gzip.GzipFile(out_dir / "stats_player_2025_trim.csv.gz", "wb", mtime=0) as fh:
        fh.write(buf.getvalue().encode())
    keep_games = [g for g in games if g["season"] in ("2024", "2025") and g["game_type"] == "REG"]
    with open(out_dir / "games_2024_2025_reg.csv", "w", newline="") as fh:
        gw = csv.writer(fh, lineterminator="\n")
        gw.writerow(GAME_COLUMNS)
        for g in keep_games:
            gw.writerow([g.get(c, "") for c in GAME_COLUMNS])
    source = fss.NflverseSource(rows24, keep_games)
    totals: dict[str, list[float]] = {}
    meta: dict[str, tuple[str, str, str]] = {}
    for week in range(1, 19):
        snap = source.fetch_week(2024, week)
        scores = score_week({**HALF_PPR, **KICKER_AND_DEFENSE}, snap).scores
        for pid, ln in snap.lines.items():
            if ln.position in KEEP or ln.position == "DEF":
                totals.setdefault(pid, []).append(float(scores[pid].total))
                meta[pid] = (ln.name, ln.position, ln.team)
    first25: dict[str, str] = {}
    for r in sorted(rows25, key=lambda r: int(r["week"])):
        first25.setdefault(r["player_id"], r["team"])
    pool = []
    by_pos: dict[str, list[tuple[float, str]]] = {}
    for pid, pts in totals.items():
        pos = meta[pid][1]
        if pos == "DEF":
            by_pos.setdefault(pos, []).append((sum(pts) / len(pts), pid))
        elif len(pts) >= MIN_GAMES and pid in first25:
            by_pos.setdefault(pos, []).append((sum(pts) / len(pts), pid))
    for pos, items in by_pos.items():
        items.sort(key=lambda t: (-t[0], t[1]))
        for mean, pid in items[: KEEP.get(pos, 32)]:
            name, _, team24 = meta[pid]
            team = pid.split(":")[1] if pos == "DEF" else first25[pid]
            pool.append((pid, name, pos, team, round(mean, 2), round(min(100.0, mean * PER_POINT[pos]), 1)))
    pool.sort(key=lambda t: (t[2], -t[4], t[0]))
    with open(out_dir / "pool_2025_preseason.csv", "w", newline="") as fh:
        pw = csv.writer(fh, lineterminator="\n")
        pw.writerow(["pid", "name", "pos", "team", "mean", "market"])
        pw.writerows(pool)
    print(Counter(p[2] for p in pool), len(rows25), "stat rows")


if __name__ == "__main__":
    main(*sys.argv[1:5])
