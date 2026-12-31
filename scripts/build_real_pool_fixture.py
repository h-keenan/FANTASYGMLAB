"""Rebuild tests/fixtures/real_pool/* from downloaded nflverse files (never run in tests, no network here).

Usage (files downloaded by hand to a scratch folder, never committed):
    python scripts/build_real_pool_fixture.py SOURCE_DIR OUT_DIR

SOURCE_DIR holds the nflverse ``players.csv``, ``roster_2025.csv``, ``stats_player_week_2022..2024.csv.gz`` and ``games.csv``. The output is a
small excerpt: the best players of each position in 2022 to 2024 and the draft classes around them, every defender row with a defensive stat
(so team defenses still add up), only the columns the pool reads, and the 2022 to 2025 schedule. Licence: nflverse, CC BY 4.0
(see tests/fixtures/real_pool/ATTRIBUTION.md). No other provider's data is read.
"""

from __future__ import annotations

import csv
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from modules import fantasy_stats_source as fss  # noqa: E402
from modules.sim import real_pool as rp  # noqa: E402

KEEP = {"QB": 20, "RB": 36, "WR": 48, "TE": 18, "K": 24}
GAME_COLUMNS = ["game_id", "season", "game_type", "week", "gameday", "gametime", "away_team", "away_score", "home_team", "home_score"]
STAT_COLUMNS = ["player_id", "player_display_name", "position", "team", "opponent_team", "season", "week", "season_type"]
DEF_COLUMNS = ["def_tds", "def_sacks", "def_interceptions", "def_fumbles_forced", "fumble_recovery_opp", "def_safeties", "def_tackles_solo"]


def main(src: str, out: str) -> None:
    folder, dest = Path(src), Path(out)
    dest.mkdir(parents=True, exist_ok=True)
    def read(*names: str) -> list[dict[str, str]]:
        path = next(folder / n for n in names if (folder / n).exists())
        return fss.read_csv_bytes(path.read_bytes())

    players = read("players.csv")
    by_id = {p["gsis_id"]: p for p in players}
    keep: set[str] = set()
    stat_rows: dict[int, list[dict[str, str]]] = {}
    for year in (2022, 2023, 2024):
        rows = [r for r in read(f"stats_player_week_{year}.csv.gz") if r.get("season_type", "REG") == "REG"]
        stat_rows[year] = rows
        total: dict[str, float] = {}
        pos: dict[str, str] = {}
        for r in rows:
            if r["position"] in KEEP:
                total[r["player_id"]] = total.get(r["player_id"], 0.0) + float(r.get("fantasy_points_ppr") or 0)
                pos[r["player_id"]] = r["position"]
        for p, n in KEEP.items():
            keep |= set(sorted((i for i in total if pos[i] == p), key=lambda i: (-total[i], i))[:n])
    for p in players:  # the draft classes whose first seasons calibrate the rookie buckets, and the 2025 class
        if p["position"] in KEEP and p["draft_year"] in ("2022", "2023", "2024", "2025") and p["draft_pick"] and int(float(p["draft_pick"])) <= 130:
            keep.add(p["gsis_id"])
    columns = sorted({c for cols in (*fss._OFFENSE_MAP.values(), *fss._IDP_MAP.values(), *fss._TEAM_DEFENSE_MAP.values()) for c in cols} | set(STAT_COLUMNS) | set(DEF_COLUMNS))
    for year, rows in stat_rows.items():
        kept = [r for r in rows if r["player_id"] in keep or (r["position"] not in KEEP and r["position"] != "QB" and any(float(r.get(c) or 0) for c in DEF_COLUMNS))]
        rp.write_gz(str(dest / f"stats_player_week_{year}.csv.gz"), kept, columns)
    rp_rows = [{c: p.get(c, "") for c in rp.PLAYER_COLUMNS} for p in players if p["gsis_id"] in keep]
    with open(dest / "players.csv", "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rp.PLAYER_COLUMNS), lineterminator="\n")
        w.writeheader()
        w.writerows(rp_rows)
    roster = [r for r in read("roster_2025.csv") if r["gsis_id"] in keep]
    with open(dest / "roster_2025.csv", "w", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=list(rp.ROSTER_COLUMNS), lineterminator="\n", extrasaction="ignore")
        w.writeheader()
        w.writerows(roster)
    games = [g for g in read("games.csv") if g["season"] in ("2022", "2023", "2024", "2025") and g["game_type"] == "REG"]
    with open(dest / "games.csv", "w", newline="") as fh:
        w = csv.writer(fh, lineterminator="\n")
        w.writerow(GAME_COLUMNS)
        for g in games:
            w.writerow([g.get(c, "") for c in GAME_COLUMNS])
    print(len(keep), "players kept;", sum(f.stat().st_size for f in dest.iterdir()), "bytes")


if __name__ == "__main__":
    main(*sys.argv[1:3])
