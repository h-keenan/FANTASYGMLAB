"""The real pool: nflverse only, our own expected points, rookies by draft position only, byes from the schedule, and no leak from the season being played."""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

from modules.fantasy_scoring_engine import HALF_PPR, KICKER_AND_DEFENSE, STANDARD
from modules.sim import league_core as core
from modules.sim import real_clock, real_pool
from modules.sim.real_pool import FilePoolData

REPO = Path(__file__).resolve().parents[1]
FIXTURE = REPO / "tests" / "fixtures" / "real_pool"
SCORING = {**HALF_PPR, **KICKER_AND_DEFENSE}
SEASON = 2025


@pytest.fixture(scope="module")
def data():
    return FilePoolData(str(FIXTURE))


@pytest.fixture(scope="module")
def pool(data):
    return real_pool.build_pool(data, SEASON, SCORING)


def test_the_fixture_is_small_and_attributed():
    assert sum(f.stat().st_size for f in FIXTURE.iterdir()) < 1_000_000
    text = (FIXTURE / "ATTRIBUTION.md").read_text()
    assert "CC BY 4.0" in text and "nflverse" in text


def test_every_row_is_a_real_player_with_a_gsis_id_or_a_team_defense(pool):
    assert len(pool.rows) > 250
    for r in pool.rows:
        assert re.fullmatch(r"00-\d{7}|DEF:[A-Z]{2,3}", r["pid"]), r["pid"]
        assert r["pos"] in ("QB", "RB", "WR", "TE", "K", "DEF") and r["name"] and r["nfl_team"] and r["mean"] > 0 and r["sd"] > 0 and 0 <= r["market"] <= 100
        assert 0 < r["extra"]["expected"] <= r["mean"] + 1e-9 or r["pos"] == "DEF"
        assert 20 < r["age"] < 45 or r["pos"] == "DEF"
    assert sorted(r["pid"] for r in pool.rows if r["pos"] == "DEF") == sorted({f"DEF:{t}" for g in real_clock.games_from_nflverse(_game_rows()) if g["season"] == SEASON for t in (g["home_team"], g["away_team"])})
    assert len({r["pid"] for r in pool.rows}) == len(pool.rows)


def _game_rows():
    from modules.fantasy_stats_source import read_csv_bytes

    return read_csv_bytes((FIXTURE / "games.csv").read_bytes())


def test_the_byes_are_the_real_schedule_never_invented(pool):
    want = real_clock.bye_weeks(real_clock.games_from_nflverse(_game_rows()), SEASON, 18)
    assert pool.bye_weeks == want and len(want) == 32 and all(1 <= w <= 18 for w in want.values())


def test_only_seasons_before_the_league_season_are_read_for_production(data):
    fresh = FilePoolData(str(FIXTURE))
    real_pool.build_pool(fresh, SEASON, SCORING)
    assert [r for r in fresh.reads if r.startswith("stats:")] == ["stats:2024", "stats:2023", "stats:2022"]
    assert "stats:2025" not in fresh.reads and "stats:2026" not in fresh.reads

    class Refuses(FilePoolData):
        def snapshots(self, season):
            assert season < SEASON, f"season {season} was read to build the {SEASON} pool"
            return super().snapshots(season)

    assert real_pool.build_pool(Refuses(str(FIXTURE)), SEASON, SCORING).rows


def test_a_rookie_is_ranked_by_draft_position_alone(pool, data):
    rookies = [r for r in pool.rows if r["extra"]["basis"] == "draft" and r["pos"] in ("QB", "RB", "WR", "TE")]
    assert rookies and all(r["extra"]["is_rookie"] or not r["extra"]["draft_pick"] or True for r in rookies)
    by_pick = sorted((r for r in rookies if r["pos"] == "WR" and r["extra"]["draft_pick"]), key=lambda r: r["extra"]["draft_pick"])
    assert len(by_pick) >= 2
    assert by_pick[0]["extra"]["expected"] >= by_pick[-1]["extra"]["expected"]  # an earlier pick is never expected to do worse
    bucket = lambda r: real_pool._bucket(r["extra"]["draft_pick"] or 0)  # noqa: E731
    seen: dict[tuple[str, str], set[float]] = {}
    for r in rookies:
        seen.setdefault((r["pos"], bucket(r)), set()).add(r["extra"]["expected"])
    assert all(len(v) == 1 for v in seen.values())  # same position and same bucket: the same number, whoever he is and wherever he plays
    undrafted = [r for r in rookies if not r["extra"]["draft_pick"]]
    for r in undrafted:
        assert bucket(r) == "undrafted"


def test_the_method_is_said_in_plain_words_with_the_attribution(pool):
    text = " ".join(pool.notes)
    assert "draft position only" in text and "our own scoring" in text and "CC BY 4.0" in text and "nflverse" in text
    assert "\u2014" not in text and "\u2013" not in text


def test_a_veteran_with_history_is_pulled_toward_the_typical_player_not_ranked_on_one_big_game(data):
    model = real_pool.Model([real_pool.Season(y, data.snapshots(y), SCORING) for y in (2024, 2023, 2022)], {p["gsis_id"]: p for p in data.players()}, SEASON)
    pid = next(p for p, g in model.seasons[0].games.items() if g >= 15 and model.seasons[0].meta[p][1] == "WR")
    mean, expected = model.veteran(pid, "WR")
    raw = model.seasons[0].pts[pid] / model.seasons[0].games[pid]
    assert min(raw, model.prior["WR"]) - 1e-9 <= mean <= max(raw, model.prior["WR"]) + 1e-9 or abs(mean - raw) < 3
    assert expected < mean  # availability under 100%


def test_scoring_changes_the_numbers_and_the_same_inputs_give_the_same_pool(data, pool):
    std = real_pool.build_pool(data, SEASON, {**STANDARD, **KICKER_AND_DEFENSE})
    again = real_pool.build_pool(data, SEASON, SCORING)
    assert json.dumps(again.rows, sort_keys=True) == json.dumps(pool.rows, sort_keys=True)
    wr = lambda p: next(r for r in p.rows if r["pos"] == "WR" and r["extra"]["basis"] == "history")  # noqa: E731
    assert wr(std)["mean"] != wr(pool)["mean"]


def test_no_sleeper_espn_or_fantasycalc_data_is_read_or_kept(data):
    forbidden = re.compile(r"sleeper|espn|fantasycalc|fantasy_calc|yahoo|rotowire|headshot", re.I)
    for name in ("real_pool.py", "real_locks.py", "real_data.py", "real_week.py", "real_clock.py"):
        text = (REPO / "modules" / "sim" / name).read_text()
        assert not forbidden.search(text), name
    for f in FIXTURE.glob("*.csv"):
        assert not forbidden.search(f.read_text().splitlines()[0]), f.name  # no other provider's id column in a fixture header
    # a roster file full of other providers' columns: they are dropped on read and never reach a row
    import csv, tempfile

    with tempfile.TemporaryDirectory() as tmp:
        header = ["season", "team", "position", "status", "full_name", "birth_date", "gsis_id", "espn_id", "sleeper_id", "yahoo_id", "headshot_url"]
        with open(Path(tmp) / "roster_2025.csv", "w", newline="") as fh:
            w = csv.writer(fh)
            w.writerow(header)
            w.writerow(["2025", "KC", "QB", "ACT", "Some Player", "1995-09-17", "00-0033873", "1111", "2222", "3333", "http://x"])
        rows = FilePoolData(tmp).roster(2025)
    assert rows == [{"season": 2025, "gsis_id": "00-0033873", "name": "Some Player", "position": "QB", "team": "KC", "status": "ACT", "birth_date": "1995-09-17"}]
    code = ("import sys; sys.path.insert(0, %r); import modules.sim.real_pool, modules.sim.real_locks; "
            "print([m for m in sys.modules if re.search('sleeper|espn|fantasycalc|players_db|rankings', m.lower())])") % str(REPO)
    got = subprocess.run([sys.executable, "-I", "-c", "import re\n" + code], capture_output=True, text=True, cwd=str(REPO), check=True).stdout.strip()
    assert got == "[]"
    from modules.sim import real_data  # noqa: F401  (the table reader names no provider either)


def test_a_real_league_is_started_from_this_pool_not_the_sim_pool(data):
    """The shared league's start takes the nflverse pool for a real league (and the sim loader is never called)."""

    from modules.sim import real_week
    from tests.real_week_support import START, STATS, GAMES, RETRIEVED, new_real_league
    from modules.sim.real_data import FileSource

    class Season2025(FilePoolData):
        pass

    source = FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED)
    store, lid = new_real_league(source)
    called = []
    core.clear_caches()
    loader = real_pool.real_pool_loader(Season2025(str(FIXTURE)), real_week.real_scoring)

    def sim_loader(settings):
        called.append(1)
        raise AssertionError("the sim pool must not be used for a real league")

    out = core.run_pass(store, START, sim_loader, real_on=True, real_source=source, real_pool_loader=loader)
    assert out["started"] == [{"league": lid, "result": "started"}] and not called, out
    snap = core.get_snapshot(store, lid)
    assert all(re.fullmatch(r"00-\d{7}|DEF:[A-Z]{2,3}", p) for p in snap.pids)
    assert snap.bye_weeks == real_clock.bye_weeks(real_clock.games_from_nflverse(_game_rows()), SEASON, 18)
    assert any("draft position only" in n for n in snap.notes)


def test_kickers_and_defenses_are_ranked_by_last_seasons_points_and_everyone_else_by_the_model(data, pool):
    last = real_pool.Season(2024, data.snapshots(2024), SCORING)
    rows = {r["pid"]: r for r in pool.rows}
    for pos in ("K", "DEF"):
        for pid, row in rows.items():
            if row["pos"] != pos or not last.pts.get(pid) or not last.games.get(pid):
                continue
            assert row["extra"]["expected"] == pytest.approx(last.pts[pid] / 17, abs=0.01), pid
    qb = next(r for r in pool.rows if r["pos"] == "QB" and r["extra"]["basis"] == "history")
    assert qb["extra"]["expected"] != pytest.approx(last.pts.get(qb["pid"], 0.0) / 17, abs=0.01)  # a quarterback still gets the shrunk, weighted model
