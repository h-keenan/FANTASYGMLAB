"""The real-league ingest script: idempotent, quiet when nothing changed, nflverse only, generic user agent, and it never undoes a cancelled game."""

from __future__ import annotations

import csv
import importlib.util
import io
import urllib.error
from pathlib import Path

import pytest

from modules.sim import real_data, real_pool
from modules.sim.league_store import NFL_GAMES, NFL_PLAYER_STATUS, NFL_PLAYERS, NFL_ROSTERS, NFL_WEEK_STATS, InMemoryLeagueBackend

REPO = Path(__file__).resolve().parents[1]
POOL = REPO / "tests" / "fixtures" / "real_pool"
WEEK = REPO / "tests" / "fixtures" / "real_week"
spec = importlib.util.spec_from_file_location("ingest_real_leagues", REPO / "scripts" / "ingest_real_leagues.py")
ingest = importlib.util.module_from_spec(spec)
spec.loader.exec_module(ingest)
SEASON = 2025


class Files:
    """A fake download: the bytes for each url, and a count of how often each was asked for."""

    def __init__(self, **over: bytes) -> None:
        self.files = {
            ingest.URLS["games"]: (WEEK / "games_2024_2025_reg.csv").read_bytes(),
            ingest.URLS["players"]: (POOL / "players.csv").read_bytes(),
            ingest.URLS["roster"].format(season=SEASON): (POOL / "roster_2025.csv").read_bytes(),
            ingest.URLS["injuries"].format(season=SEASON): (POOL / "injuries_2025.csv").read_bytes(),
            ingest.URLS["stats"].format(season=SEASON): (WEEK / "stats_player_2025_trim.csv.gz").read_bytes(),
            ingest.URLS["stats"].format(season=SEASON - 1): (POOL / "stats_player_week_2024.csv.gz").read_bytes(),
        }
        self.files.update(over)
        self.asked: list[str] = []

    def __call__(self, name: str, url: str):
        self.asked.append(url)
        if url not in self.files:
            raise urllib.error.URLError("not found")
        return self.files[url]


class Counting(InMemoryLeagueBackend):
    def __init__(self) -> None:
        super().__init__()
        self.writes: list[tuple[str, str]] = []

    def insert_many(self, table, rows):
        self.writes.append(("insert", table))
        return super().insert_many(table, rows)

    def update(self, table, *, filters, values):
        self.writes.append(("update", table))
        return super().update(table, filters=filters, values=values)


def run(backend, files, **kw):
    lines: list[str] = []
    out = ingest.run(backend, files, season=SEASON, history=1, stamp="2026-01-01T00:00:00Z", log=lines.append, **kw)
    return out, lines


def test_the_first_run_fills_every_table_and_a_second_run_changes_nothing_and_writes_nothing():
    b, files = Counting(), Files()
    out, lines = run(b, files)
    assert out["errors"] == [] and out["changes"]
    assert len(b.tables[NFL_GAMES]) == 272 and len(b.tables[NFL_PLAYERS]) > 100 and len(b.tables[NFL_ROSTERS]) > 200
    assert {r["week"] for r in b.tables[NFL_WEEK_STATS] if r["season"] == SEASON} == set(range(1, 19))
    assert any(l.startswith("stats 2025 week 1:") for l in lines) and any(l.startswith("players:") for l in lines) and any(l.startswith("roster 2025:") for l in lines)
    b.writes.clear()
    out2, lines2 = run(b, files)
    assert out2 == {"changes": [], "errors": []} and lines2 == ["nothing changed"]
    assert {w[1] for w in b.writes} == {NFL_WEEK_STATS} and len(b.tables[NFL_WEEK_STATS]) == 36  # the same stats are refused as already stored, nothing else is written
    memo: dict = {}
    run(b, files, memo=memo)
    b.writes.clear()
    assert run(b, files, memo=memo)[1] == ["nothing changed"] and b.writes == []  # with the last run's memory not one request is made


def test_a_moved_kickoff_and_a_new_score_are_updates_and_a_cancelled_game_stays_cancelled():
    b, files = Counting(), Files()
    run(b, files)
    raw = (WEEK / "games_2024_2025_reg.csv").read_text().splitlines()
    rows = list(csv.DictReader(io.StringIO("\n".join(raw))))
    target = next(r for r in rows if r["season"] == "2025" and r["week"] == "6" and r["gametime"] == "13:00")
    target["gametime"] = "20:15"
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=list(rows[0]), lineterminator="\n")
    w.writeheader()
    w.writerows(rows)
    files.files[ingest.URLS["games"]] = buf.getvalue().encode()
    out, lines = run(b, files)
    gid = target["game_id"]
    assert [l for l in lines if l.startswith(f"game {gid}: changed kickoff_at")] and out["errors"] == []
    assert next(g for g in b.tables[NFL_GAMES] if g["game_id"] == gid)["kickoff_at"] == "2025-10-13T00:15:00Z"
    b.update(NFL_GAMES, filters={"game_id": gid}, values={"status": "cancelled", "reason": "weather", "away_score": None, "home_score": None})
    out, lines = run(b, files)
    row = next(g for g in b.tables[NFL_GAMES] if g["game_id"] == gid)
    assert row["status"] == "cancelled" and row["reason"] == "weather"  # nflverse has a score for it; the person's note wins


def test_a_week_that_was_not_over_is_stored_not_final_and_marked_final_when_the_games_end():
    b = InMemoryLeagueBackend()
    games = list(csv.DictReader(io.StringIO((WEEK / "games_2024_2025_reg.csv").read_text())))
    open_games = [dict(g, home_score="", away_score="") if g["season"] == "2025" and g["week"] == "18" else g for g in games]
    buf = io.StringIO()
    w = csv.DictWriter(buf, fieldnames=list(games[0]), lineterminator="\n")
    w.writeheader()
    w.writerows(open_games)
    files = Files(**{ingest.URLS["games"]: buf.getvalue().encode()})
    out, lines = run(b, files)
    wk18 = [r for r in b.tables[NFL_WEEK_STATS] if r["season"] == SEASON and r["week"] == 18]
    assert [r["final"] for r in wk18] == [False] and any("week 18: stored (not final yet)" in l for l in lines)
    assert real_data.TableSource(b).week_snapshot(SEASON, 18) is None  # a week that is not over is never read for settling
    files.files[ingest.URLS["games"]] = (WEEK / "games_2024_2025_reg.csv").read_bytes()
    out, lines = run(b, files)
    wk18 = [r for r in b.tables[NFL_WEEK_STATS] if r["season"] == SEASON and r["week"] == 18]
    assert sorted(r["final"] for r in wk18) == [False, True] and any("week 18: stored (final)" in l for l in lines)  # the defenses' points allowed moved with the scores: a new row
    assert real_data.TableSource(b).week_snapshot(SEASON, 18) is not None


def test_a_download_that_fails_is_reported_and_the_other_steps_still_run():
    b = InMemoryLeagueBackend()
    files = Files()
    del files.files[ingest.URLS["players"]]
    out, lines = run(b, files)
    assert any(e.startswith("players.csv download") for e in out["errors"]) and any(l.startswith("ERROR players.csv") for l in lines)
    assert b.tables[NFL_GAMES] and b.tables[NFL_WEEK_STATS] and not b.tables.get(NFL_PLAYERS)
    assert ingest.main(["--dry-run", "--season", str(SEASON), "--history", "1"], fetch=files, backend=b) == 1


def test_main_says_nothing_changed_and_exits_zero(capsys):
    b, files = InMemoryLeagueBackend(), Files()
    assert ingest.main(["--season", str(SEASON), "--history", "1"], fetch=files, backend=b) == 0
    capsys.readouterr()
    assert ingest.main(["--season", str(SEASON), "--history", "1"], fetch=files, backend=b) == 0
    assert capsys.readouterr().out.strip() == "nothing changed"


def test_the_downloader_asks_only_nflverse_with_a_generic_user_agent_and_skips_what_did_not_change(monkeypatch):
    seen = []

    class Resp:
        def __init__(self, body, etag):
            self.body, self.headers = body, {"ETag": etag}

        def read(self, n=-1):
            return self.body

        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

    def fake(request, timeout=0):
        seen.append(request)
        if request.get_header("If-none-match") == '"v1"':
            raise urllib.error.HTTPError(request.full_url, 304, "not modified", {}, None)
        return Resp(b"a,b\n1,2\n", '"v1"')

    monkeypatch.setattr(ingest.urllib.request, "urlopen", fake)
    state: dict = {}
    dl = ingest.Downloader(state)
    url = ingest.URLS["players"]
    assert dl("players.csv", url) == b"a,b\n1,2\n"
    assert dl("players.csv", url) is None  # the server says not modified
    with pytest.raises(ValueError):
        dl("x", "https://example.com/players.csv")
    first = seen[0]
    ua = first.get_header("User-agent")
    assert ua == ingest.USER_AGENT and "Mozilla" in ua and not any(w in ua.lower() for w in ("fantasy", "dynasty", "claude", "@"))
    assert not first.has_header("Authorization") and not first.has_header("Cookie")
    assert all(r.full_url.startswith("https://github.com/nflverse/") for r in seen)


def test_only_nflverse_urls_are_in_the_script_and_no_other_provider():
    import re

    text = (REPO / "scripts" / "ingest_real_leagues.py").read_text()
    urls = set(re.findall(r"https?://[^\s\"'),`]+", text))
    assert urls and all(u.startswith("https://github.com/nflverse") for u in urls)
    assert not re.search(r"sleeper|espn|fantasycalc|api\.", text, re.I)
    assert "\u2014" not in text and "\u2013" not in text


def test_the_sql_file_holds_every_table_the_script_writes():
    sql = (REPO / "docs" / "supabase_real_leagues.sql").read_text()
    for table in (NFL_GAMES, NFL_WEEK_STATS, NFL_PLAYERS, NFL_ROSTERS):
        assert f"create table if not exists public.{table}" in sql and f"alter table public.{table} enable row level security" in sql
        assert f"revoke all on public.{table} from anon, authenticated" in sql
    assert real_pool.PAGE < 1000


def test_the_same_stats_first_stored_as_not_final_are_marked_final_in_place():
    from modules.fantasy_stats_source import PlayerWeekStats, WeekSnapshot

    b = InMemoryLeagueBackend()
    snap = WeekSnapshot(SEASON, 3, "nflverse", "2026-01-01T00:00:00Z", {"00-1": PlayerWeekStats("00-1", "A B", "WR", "KC", "LV", {"rec": 3.0})})
    assert ingest.save_week(b, snap, False) == "new"
    assert ingest.save_week(b, snap, False) == "same"
    assert ingest.save_week(b, snap, True) == "final" and [r["final"] for r in b.tables[NFL_WEEK_STATS]] == [True]
    assert ingest.save_week(b, snap, True) == "same"


def test_the_injury_report_is_stored_once_cleared_when_a_player_drops_off_and_never_written_twice():
    backend = InMemoryLeagueBackend()
    files = Files()
    first, _ = run(backend, files)
    assert first["errors"] == [] and any(c.startswith("injuries 2025") for c in first["changes"])
    rows, _ = backend.select(NFL_PLAYER_STATUS, filters={"season": "2025"})
    assert {r["status"] for r in rows} == {"Out", "Doubtful", "Questionable"} and all(r["source"] == "nflverse" for r in rows)
    assert len(rows) == 89
    again, _ = run(backend, files)
    assert not any(c.startswith("injuries") for c in again["changes"])  # the same file again writes nothing
    lines = files.files[ingest.URLS["injuries"].format(season=SEASON)].decode().splitlines()
    gone = next(i for i, ln in enumerate(lines) if ",Out," in ln and i > 0)
    pid = lines[gone].split(",")[5]
    files.files[ingest.URLS["injuries"].format(season=SEASON)] = "\n".join(lines[:gone] + lines[gone + 1:]).encode()
    third, _ = run(backend, files)
    assert any(c.startswith("injuries 2025: 0 new, 1 changed") for c in third["changes"]), third
    week = int(lines[gone].split(",")[4])
    info = real_data.TableSource(backend).public_info(SEASON, week)
    assert pid not in info.out  # an old "Out" does not linger


def test_only_out_doubtful_and_reserve_count_as_out_and_questionable_does_not():
    rosters = [{"gsis_id": "a", "team": "KC", "status": "ACT"}, {"gsis_id": "b", "team": "KC", "status": "RES"}, {"gsis_id": "c", "team": "", "status": "CUT"}]
    status = [{"gsis_id": "a", "status": "Questionable"}, {"gsis_id": "d", "status": "Doubtful"}, {"gsis_id": "e", "status": "Out"}, {"gsis_id": "f", "status": ""}]
    info = real_data.public_from_rows(rosters, status)
    assert info.out == {"b": "Reserve", "d": "Doubtful", "e": "Out"} and info.teams == {"a": "KC", "b": "KC", "c": ""}  # a cut player is kept, with no team
