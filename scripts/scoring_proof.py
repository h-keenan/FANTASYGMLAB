"""Replay a completed NFL regular season through the scoring engine and check it
against bases that do not share our code or our mapping.

Usage (files downloaded by hand to a scratch folder, never committed):
    python scripts/scoring_proof.py <season> <stats_player.csv.gz> <games.csv>

Checks
  1. Every player-week vs nflverse's own ``fantasy_points`` (standard) and
     ``fantasy_points_ppr``. Kickers and punters are excluded (nflverse publishes none).
     Run twice: with our preset as is, and with ``fum_rec_td`` set to 0, which is the
     basis's own definition (it does not score fumble-recovery TDs).
  2. Tight end premium: a TE's points = PPR + premium x receptions (algebraic wiring check).
  3. Kickers: our distance-bucket columns vs an independent bucketing of nflverse's
     per-kick distance lists.
  4. Team defense inputs: team sacks / interceptions vs the OPPONENT's offensive
     columns (sacks suffered, interceptions thrown), and a rebuild of every final
     score from touchdowns, field goals, extra points, two-point plays and safeties.
Read-only. Prints a report.
"""

from __future__ import annotations

import csv
import gzip
import sys
from collections import Counter, defaultdict
from decimal import Decimal
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from modules import fantasy_scoring_engine as eng
from modules.fantasy_rescore import score_week
from modules.fantasy_stats_source import NflverseSource

D = Decimal
DEFENDERS = ("DL", "DE", "DT", "NT", "LB", "ILB", "OLB", "MLB", "CB", "DB", "S", "SAF", "FS", "SS")


def _f(row, key) -> float:
    v = row.get(key, "")
    return 0.0 if v in ("", "NA") else float(v)


def compare_to_nflverse(source, raw, weeks, season, settings_by_label, show=40):
    total, bad, detail, cats = Counter(), Counter(), [], Counter()
    for week in weeks:
        snap = source.fetch_week(season, week)
        for label, (settings, col) in settings_by_label.items():
            scores = score_week(settings, snap).scores
            for (pid, w), row in raw.items():
                if w != week or row[col] in ("", "NA") or row["position"] in ("K", "P"):
                    continue
                theirs, res = eng.round_points(D(row[col])), scores[pid]
                total[label] += 1
                if res.total != theirs:
                    diff = res.total - theirs
                    hit = [k for k, c in res.categories.items() if c.points == diff]
                    cats[(label, ",".join(hit) or "UNEXPLAINED")] += 1
                    bad[label] += 1
                    detail.append((label, week, row["player_display_name"], row["position"], str(theirs), str(res.total)))
    for label in settings_by_label:
        print(f"  {label}: compared {total[label]}, mismatches {bad[label]}")
    for (label, cat), n in sorted(cats.items()):
        print(f"    {label} mismatch category {cat}: {n}")
    for d in detail[:show]:
        print("   ", d)
    return total, bad


def kicker_check(raw):
    def bucket(d, made):
        edges = [(0, 19), (20, 29), (30, 39), (40, 49), (50, 59)]
        for lo, hi in edges:
            if lo <= d <= hi:
                return f"{'fgm' if made else 'fgmiss'}_{lo}_{hi}"
        return "fgm_60p" if made else "fgmiss_60p"
    n = bad = 0
    for (pid, w), row in raw.items():
        if row["position"] != "K":
            continue
        indep = Counter()
        for col, made in (("fg_made_list", True), ("fg_missed_list", False)):
            for d in (row[col] or "").split(";"):
                if d.strip() not in ("", "NA"):
                    indep[bucket(int(float(d)), made)] += 1
        stats = {k: _f(row, c) for k, c in (
            ("fgm_0_19", "fg_made_0_19"), ("fgm_20_29", "fg_made_20_29"), ("fgm_30_39", "fg_made_30_39"),
            ("fgm_40_49", "fg_made_40_49"), ("fgm_50_59", "fg_made_50_59"), ("fgm_60p", "fg_made_60_"),
            ("fgmiss_0_19", "fg_missed_0_19"), ("fgmiss_20_29", "fg_missed_20_29"), ("fgmiss_30_39", "fg_missed_30_39"),
            ("fgmiss_40_49", "fg_missed_40_49"), ("fgmiss_50_59", "fg_missed_50_59"), ("fgmiss_60p", "fg_missed_60_"))}
        full = {**dict.fromkeys(stats, 0), **indep}
        settings = {**eng.KICKER_AND_DEFENSE, "fgmiss_40_49": -1, "fgmiss_50_59": -1, "fgmiss_60p": -1}
        mine = eng.score_stats(stats, settings).total
        theirs = eng.score_stats(full, settings).total
        n += 1
        if mine != theirs:
            bad += 1
            print("   kicker mismatch", row["player_display_name"], w, mine, theirs)
    print(f"  kicker-weeks compared {n}, mismatches {bad}")


def defense_checks(raw, games, season):
    team = defaultdict(Counter)
    for (pid, w), r in raw.items():
        t = team[(r["team"], w)]
        for k in ("def_sacks", "sacks_suffered", "def_interceptions", "passing_interceptions", "rushing_tds",
                  "receiving_tds", "special_teams_tds", "fg_made", "pat_made", "passing_2pt_conversions",
                  "rushing_2pt_conversions", "def_safeties", "def_2pt_made"):
            t[k] += _f(r, k)
        if r["position"] not in DEFENDERS:
            t["off_fum_rec_td"] += _f(r, "fumble_recovery_tds")
        t["def_td"] += max(_f(r, "def_tds"), _f(r, "fumble_recovery_tds")) if r["position"] in DEFENDERS else _f(r, "def_tds")
    sacks = ints = scores = n = 0
    resid = Counter()
    for g in games:
        if g["season"] != str(season) or g["game_type"] != "REG":
            continue
        w = int(g["week"])
        for tm, opp, sc in ((g["home_team"], g["away_team"], g["home_score"]), (g["away_team"], g["home_team"], g["away_score"])):
            a, o = team[(tm, w)], team[(opp, w)]
            n += 1
            sacks += a["def_sacks"] == o["sacks_suffered"]
            ints += a["def_interceptions"] == o["passing_interceptions"]
            rebuilt = (6 * (a["rushing_tds"] + a["receiving_tds"] + a["special_teams_tds"] + a["def_td"] + a["off_fum_rec_td"])
                       + 3 * a["fg_made"] + a["pat_made"] + 2 * (a["passing_2pt_conversions"] + a["rushing_2pt_conversions"])
                       + 2 * (a["def_safeties"] + a["def_2pt_made"]))
            resid[int(sc) - int(rebuilt)] += 1
    print(f"  team-games {n}: sacks equal opponent sacks-suffered {sacks}; interceptions equal opponent INTs thrown {ints}")
    print(f"  final score rebuilt from TD/FG/XP/2pt/safety counts exactly: {resid[0]} of {n}; residual (actual minus rebuilt) {dict(sorted(resid.items()))}")


def main(season: int, stats_path: str, games_path: str, show: int = 40) -> int:
    source = NflverseSource.from_files(stats_path, games_path)
    with gzip.open(stats_path, "rt") as fh:
        raw = {(r["player_id"], int(r["week"])): r for r in csv.DictReader(fh) if r["season_type"] == "REG"}
    with open(games_path) as fh:
        games = list(csv.DictReader(fh))
    weeks = sorted({w for _, w in raw})
    print(f"season {season}: regular-season weeks {weeks[0]}-{weeks[-1]}, {len(raw)} player-week rows")
    print("1a. vs nflverse fantasy points, preset as shipped (fum_rec_td = 6)")
    compare_to_nflverse(source, raw, weeks, season, {"STD": (eng.STANDARD, "fantasy_points"), "PPR": (eng.PPR, "fantasy_points_ppr")}, show)
    print("1b. same, with fum_rec_td = 0 (the basis's own definition)")
    nofr = lambda s: {**s, "fum_rec_td": 0}  # noqa: E731
    compare_to_nflverse(source, raw, weeks, season, {"STD": (nofr(eng.STANDARD), "fantasy_points"), "PPR": (nofr(eng.PPR), "fantasy_points_ppr")}, show)
    print("2. tight end premium wiring")
    n = bad = 0
    for w in weeks:
        snap = source.fetch_week(season, w)
        a, b = score_week(eng.PPR, snap).scores, score_week(eng.TE_PREMIUM_PPR, snap).scores
        for pid, line in snap.lines.items():
            if line.position == "TE":
                n += 1
                bad += b[pid].total != eng.round_points(a[pid].exact_total + D("0.5") * D(str(line.stats.get("rec", 0))))
    print(f"  tight-end weeks {n}, mismatches {bad}")
    print("3. kickers (our buckets vs independent bucketing of per-kick distances)")
    kicker_check(raw)
    print("4. team defense inputs")
    defense_checks(raw, games, season)
    return 0


if __name__ == "__main__":
    sys.exit(main(int(sys.argv[1]), sys.argv[2], sys.argv[3], int(sys.argv[4]) if len(sys.argv) > 4 else 40))
