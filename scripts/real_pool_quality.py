"""How good is the real pool's ranking? Rank a season using only earlier seasons, then compare with what the players actually scored.

    python scripts/real_pool_quality.py FOLDER SEASON

FOLDER holds nflverse files downloaded by hand (``players.csv``, ``roster_<season>.csv``, ``stats_player_week_<year>.csv.gz`` for the season and
the three before it, ``games.csv``). Prints, for each position: the rank correlation (Spearman) between our expected points and the season's real
points, and how many of the real top 24 are in our top 24, 36 and 48. The same is printed for the plain rule "last season's total points".
No network, no database. The ranking is built only from seasons before SEASON.
"""

from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from modules.fantasy_scoring_engine import HALF_PPR, KICKER_AND_DEFENSE  # noqa: E402
from modules.sim import real_pool as rp  # noqa: E402

POSITIONS = ("QB", "RB", "WR", "TE", "K", "DEF")


def ranks(values: list[float]) -> list[float]:
    order = sorted(range(len(values)), key=lambda i: values[i])
    out = [0.0] * len(values)
    i = 0
    while i < len(values):
        j = i
        while j + 1 < len(values) and values[order[j + 1]] == values[order[i]]:
            j += 1
        for k in range(i, j + 1):
            out[order[k]] = (i + j) / 2 + 1
        i = j + 1
    return out


def spearman(a: list[float], b: list[float]) -> float:
    ra, rb = ranks(a), ranks(b)
    n = len(a)
    ma, mb = sum(ra) / n, sum(rb) / n
    num = sum((x - ma) * (y - mb) for x, y in zip(ra, rb))
    den = (sum((x - ma) ** 2 for x in ra) * sum((y - mb) ** 2 for y in rb)) ** 0.5
    return num / den if den else float("nan")


def report(folder: str, season: int, universe: str) -> None:
    scoring = {**HALF_PPR, **KICKER_AND_DEFENSE}
    data = rp.FilePoolData(folder)
    pool = rp.build_pool(data, season, scoring, universe=universe)
    assert f"stats:{season}" not in data.reads  # the season being checked was not read to build the ranking
    actual = rp.Season(season, data.snapshots(season), scoring)
    last = rp.Season(season - 1, data.snapshots(season - 1), scoring)
    order = rp.rank_by_position(pool)
    print(f"pool universe '{universe}': {len(pool.rows)} players; basis {{'history': {sum(r['extra']['basis'] == 'history' for r in pool.rows)}, 'draft': {sum(r['extra']['basis'] == 'draft' for r in pool.rows)}}}")
    for pos in POSITIONS:
        ids = order[pos]
        got = [actual.pts.get(i, 0.0) for i in ids]
        top = {p for p, _ in sorted(((p, s) for p, s in actual.pts.items() if actual.meta[p][1] == pos), key=lambda t: -t[1])[:24]}
        naive = sorted(ids, key=lambda i: (-last.pts.get(i, 0.0), i))
        exp = [next(r for r in pool.rows if r["pid"] == i)["extra"]["expected"] for i in ids]
        print(f"{pos:3} n={len(ids):3} spearman ours {spearman(exp, got):.3f} vs last-season-points {spearman([last.pts.get(i, 0.0) for i in ids], got):.3f}; "
              f"real top 24 not in pool {len(top - set(ids))}; in our top 24/36/48: {len(top & set(ids[:24]))}/{len(top & set(ids[:36]))}/{len(top & set(ids[:48]))} "
              f"(last-season rule {len(top & set(naive[:24]))}/{len(top & set(naive[:36]))}/{len(top & set(naive[:48]))})")


if __name__ == "__main__":
    for kind in ("history", "roster"):
        report(sys.argv[1], int(sys.argv[2]), kind)
