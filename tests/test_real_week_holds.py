"""A real week waits when it is not complete, is frozen once settled, settles exactly once, and does nothing at all while the flag is off."""

from __future__ import annotations

import ast
import io
import json
import re
import subprocess
import sys
import threading
from datetime import timedelta
from pathlib import Path

import pytest

from modules.fantasy_rescore import rescore_week
from modules.fantasy_stats_source import PlayerWeekStats, WeekSnapshot
from modules.sim import league_core as core
from modules.sim import league_worker, real_clock, real_data, real_week
from modules.sim.league_store import NFL_GAMES, NFL_WEEK_STATS, InMemoryLeagueBackend
from tests.real_week_support import (GAMES, SEASON, START, STATS, Clock, GuardedSource, make_loader, new_real_league, replay, settle_at, start)

REPO = Path(__file__).resolve().parents[1]
RETRIEVED = "2026-01-10T00:00:00Z"


@pytest.fixture(autouse=True)
def _fresh():
    core.clear_caches()
    yield
    core.clear_caches()


class Overlay:
    """A data source with knobs: change what games say or what stats say for a week, while a test is running."""

    def __init__(self, inner) -> None:
        self.inner = inner
        self.games_hook = None
        self.stats_hook = None
        self.reads: dict[tuple[int, int], int] = {}

    def games(self, season):
        rows = self.inner.games(season)
        return self.games_hook(rows) if self.games_hook else rows

    def week_snapshot(self, season, week):
        self.reads[(season, week)] = self.reads.get((season, week), 0) + 1
        snap = self.inner.week_snapshot(season, week)
        return self.stats_hook(snap) if self.stats_hook and snap is not None else snap


def _without_team(snap: WeekSnapshot, teams) -> WeekSnapshot:
    lines = {pid: ln for pid, ln in snap.lines.items() if ln.team not in teams}
    return WeekSnapshot(snap.season, snap.week, snap.source, snap.retrieved_at, lines)


def _events(store, lid, kind):
    return [e for e in store.load_events(lid, 0) if e["type"] == kind]


def _run(store, source, clock, now):
    clock.now = now
    return core.run_pass(store, now, make_loader(source), real_on=True, real_source=source)


def _two_weeks():
    overlay_box = {}

    def factory(inner):
        overlay_box["o"] = Overlay(inner)
        return overlay_box["o"]

    store, lid, source, clock, _ = replay(factory, weeks=[1, 2])
    return store, lid, source, clock, overlay_box["o"]


# ------------------------------------------------------------------ waiting


def test_a_game_that_is_not_final_holds_the_week_and_a_later_final_releases_it():
    store, lid, source, clock, overlay = _two_weeks()
    gid = real_clock.week_calendar(overlay.inner.games(SEASON), SEASON, 3).games[0]["game_id"]
    overlay.games_hook = lambda rows: [{**g, "status": "scheduled", "home_score": None, "away_score": None} if g["game_id"] == gid else g for g in rows]
    at = settle_at(overlay.inner, 3)
    out = _run(store, source, clock, at)["ticked"][0]
    assert out["result"] == "waiting" and out["why"] == [f"game_not_final:{gid}"]
    league = store.get(lid)
    assert league["tick_no"] == 2 and league["next_due_at"] == real_week.iso(at + timedelta(minutes=real_clock.RETRY_MINUTES))
    assert league["real_phase"] == f"waiting:game_not_final:{gid}" and len(_events(store, lid, "week_scored")) == 2
    assert _run(store, source, clock, at + timedelta(minutes=5))["ticked"] == []  # not due again yet: nothing runs
    overlay.games_hook = None  # the game goes final
    later = at + timedelta(minutes=real_clock.RETRY_MINUTES)
    assert _run(store, source, clock, later)["ticked"][0]["result"] == "settled"
    assert len(_events(store, lid, "week_scored")) == 3 and _events(store, lid, "week_scored")[2]["payload"]["real"]["settled_at"] == real_week.iso(later)


def test_missing_stats_hold_the_week_and_name_the_team():
    store, lid, source, clock, overlay = _two_weeks()
    overlay.stats_hook = lambda snap: _without_team(snap, {"KC"})
    at = settle_at(overlay.inner, 3)
    out = _run(store, source, clock, at)["ticked"][0]
    assert out["result"] == "waiting" and out["why"] == ["stats_missing:KC"]
    assert store.get(lid)["real_phase"] == "waiting:stats_missing:KC" and len(_events(store, lid, "week_scored")) == 2
    overlay.stats_hook = None
    assert _run(store, source, clock, at + timedelta(minutes=15))["ticked"][0]["result"] == "settled"


def test_stats_that_are_not_loaded_at_all_hold_the_week():
    store, lid, source, clock, overlay = _two_weeks()
    overlay.stats_hook = None
    real_snapshot = overlay.inner.week_snapshot
    overlay.inner = type("NoStats", (), {"games": overlay.inner.games, "week_snapshot": lambda self, s, w: None if w == 3 else real_snapshot(s, w)})()
    out = _run(store, source, clock, settle_at(overlay.inner, 3))["ticked"][0]
    assert out["result"] == "waiting" and out["why"] == ["stats_not_loaded"]


def test_a_cancelled_game_scores_zero_with_its_reason_and_does_not_hold_the_week():
    store, lid, source, clock, overlay = _two_weeks()
    snap = core.get_snapshot(store, lid)
    state = store.load_state(lid, snap)
    rostered_teams = {snap.players[p].nfl_team for p in state.owner_map()}
    game = next(g for g in real_clock.week_calendar(overlay.inner.games(SEASON), SEASON, 3).games
                if {g["away_team"], g["home_team"]} & rostered_teams)
    teams = {game["away_team"], game["home_team"]}
    overlay.games_hook = lambda rows: [{**g, "status": "cancelled", "home_score": None, "away_score": None, "reason": "weather"} if g["game_id"] == game["game_id"] else g for g in rows]
    overlay.stats_hook = lambda s: _without_team(s, teams)
    out = _run(store, source, clock, settle_at(overlay.inner, 3))["ticked"][0]
    assert out["result"] == "settled"
    payload = _events(store, lid, "week_scored")[2]["payload"]
    assert payload["real"]["cancelled"] == [{"game_id": game["game_id"], "reason": "weather"}]
    hit = [p for p, s in payload["real"]["players"].items() if snap.players[p].nfl_team in teams]
    assert hit and all(payload["real"]["players"][p] == "cancelled" and p not in payload["points"] for p in hit)


def test_nobody_can_settle_a_week_early_not_the_clock_row_not_a_command_not_the_function():
    store, lid, source, clock, overlay = _two_weeks()
    at = settle_at(overlay.inner, 3)
    early = at - timedelta(days=1)
    store.set_league(lid, {"next_due_at": real_week.iso(early - timedelta(hours=1))})  # what a commissioner's clock tools do: make the league look due
    before = len(store.load_events(lid, 0))
    out = _run(store, source, clock, early)["ticked"][0]
    assert out["result"] == "waiting" and out["why"][0].startswith("before_settle_time:") and len(store.load_events(lid, 0)) == before
    assert (3 not in [w for (_, w) in overlay.reads]) and store.get(lid)["next_due_at"] == real_week.iso(at)  # the stats were not even read
    for kind in ("advance", "sim_to", "undo", "revert"):
        assert core.run_command(store, lid, "ann", {"kind": kind, "command_id": "cmd-" + kind + "-001", "expected_week": 3}, early)["reason"] == "not_in_league"
    snap = core.get_snapshot(store, lid)
    state = store.load_state(lid, snap)
    full = overlay.inner.week_snapshot(SEASON, 3)
    cal = real_clock.week_calendar(overlay.inner.games(SEASON), SEASON, 3)
    with pytest.raises(real_week.RealWeekNotReady) as caught:
        real_week.settle_real_week(real_week.Emitter(state, snap), snap, state, 1, full, cal, early)
    assert caught.value.reasons[0].startswith("before_settle_time:")
    from modules.sim import friend_commissioner

    assert not [n for n in dir(friend_commissioner) if re.search(r"settle|advance|score", n)]


# ----------------------------------------------------------------- frozen


def test_a_correction_after_a_week_settled_changes_nothing():
    baseline_store, baseline_lid, _, _, _ = replay()
    baseline = baseline_store.load_state(baseline_lid, core.get_snapshot(baseline_store, baseline_lid))
    baseline_events = [(e["type"], e["week"], e["payload"]) for e in baseline_store.load_events(baseline_lid, 0)]
    core.clear_caches()
    box = {}

    def factory(inner):
        box["o"] = Overlay(inner)
        return box["o"]

    def correct_after(store, lid, week, clock):
        if week == 3:  # from now on the provider says week 3 was different: a big extra touchdown pass for every quarterback
            def bigger(snap):
                if snap.week != 3:
                    return snap
                lines = {pid: PlayerWeekStats(ln.player_id, ln.name, ln.position, ln.team, ln.opponent, {**ln.stats, "pass_td": ln.stats.get("pass_td", 0) + 5}, ln.points_allowed)
                         if ln.position == "QB" else ln for pid, ln in snap.lines.items()}
                return WeekSnapshot(snap.season, snap.week, snap.source, "2026-02-01T00:00:00Z", lines)
            box["o"].stats_hook = bigger
            corrected = box["o"].inner.week_snapshot(SEASON, 3)
            box["fix"] = bigger(corrected)
            assert box["fix"].fingerprint != corrected.fingerprint

    store, lid, source, clock, _ = replay(factory, after_week=correct_after)
    state = store.load_state(lid, core.get_snapshot(store, lid))
    assert state.digest() == baseline.digest()
    assert [(e["type"], e["week"], e["payload"]) for e in store.load_events(lid, 0)] == baseline_events
    assert box["o"].reads[(SEASON, 3)] == 1  # the settled week was never read again
    week3 = _events(store, lid, "week_scored")[2]["payload"]
    assert week3["real"]["fingerprint"] != box["fix"].fingerprint and week3["real"]["retrieved_at"] == RETRIEVED
    report = rescore_week({"pass_td": 4}, __import__("modules.fantasy_rescore", fromlist=["score_week"]).score_week({"pass_td": 4}, box["o"].inner.week_snapshot(SEASON, 3)), box["fix"])
    assert not report.unchanged_data and report.changes  # the provider's correction is visible, and only visible
    with pytest.raises(ValueError):  # and a settled week cannot be settled again with it
        snap = core.get_snapshot(store, lid)
        st = store.load_state(lid, snap)
        real_week.settle_real_week(real_week.Emitter(st, snap), snap, st, 1, box["fix"], real_clock.week_calendar(source.games(SEASON), SEASON, 3), clock.now)


# ------------------------------------------------------------- two workers


def test_two_workers_at_once_settle_a_week_exactly_once():
    inner = real_data.FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED)
    clock = Clock(settle_at(inner, 1))
    source = GuardedSource(inner, clock)
    store, lid = new_real_league(inner)
    start(store, lid, inner)
    results: list = []
    gate = threading.Barrier(2)

    def worker():
        gate.wait()
        results.append(core.run_pass(store, clock.now, make_loader(inner), real_on=True, real_source=source))

    threads = [threading.Thread(target=worker) for _ in range(2)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    ran = [r["ticked"] for r in results if r["ticked"]]
    assert len(ran) == 1 and ran[0][0]["result"] == "settled"  # the lease gives the week to one worker
    assert len(_events(store, lid, "week_scored")) == 1 and store.get(lid)["tick_no"] == 1


def test_two_workers_past_the_lease_still_settle_a_week_exactly_once():
    inner = real_data.FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED)
    clock = Clock(settle_at(inner, 1))
    source = GuardedSource(inner, clock)
    store, lid = new_real_league(inner)
    start(store, lid, inner)
    row = store.get(lid)
    core.get_snapshot(store, lid)
    gate = threading.Barrier(2)
    real_append = store.append_events

    def slow_append(*a, **k):  # both workers have read the same log and both are about to write: only one write can win
        gate.wait(timeout=10)
        return real_append(*a, **k)

    store.append_events = slow_append
    results: list = []
    threads = [threading.Thread(target=lambda: results.append(real_week.run_real_tick(store, dict(row), clock.now, source))) for _ in range(2)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(r["result"] for r in results) == ["reconciled", "settled"]
    assert len(_events(store, lid, "week_scored")) == 1 and len(_events(store, lid, "week_advanced")) == 1
    state = store.load_state(lid, core.get_snapshot(store, lid))
    assert state.week == 2 and [t["tick_no"] for t in store.ticks(lid)] == [1]
    seqs = [e["seq"] for e in store.load_events(lid, 0)]
    assert seqs == list(range(len(seqs)))


# --------------------------------------------------------------- flag off


def test_with_the_flag_off_a_due_real_league_is_not_touched():
    inner = real_data.FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED)
    clock = Clock(settle_at(inner, 1))
    source = GuardedSource(inner, clock)
    store, lid = new_real_league(inner)
    start(store, lid, inner)
    events = store.load_events(lid, 0)
    out = core.run_pass(store, clock.now, make_loader(inner))  # no real_on: the default
    assert out["ticked"] == [{"league": lid, "result": "held"}] and out["errors"] == []
    assert store.load_events(lid, 0) == events and store.get(lid)["tick_no"] == 0 and source.reads == []
    assert real_week.real_enabled({}) is False and real_week.real_enabled({"REAL_LEAGUES_ENABLED": "0"}) is False
    assert all(real_week.real_enabled({"REAL_LEAGUES_ENABLED": v}) for v in ("1", "true", "on", "YES"))
    # the worker: no flag at all prints "disabled"; the ranked flag alone leaves the real league held
    box = io.StringIO()
    assert league_worker.main(environ={}, store=store, out=box) == 0 and json.loads(box.getvalue()) == {"enabled": False}
    box = io.StringIO()
    later = clock.now + timedelta(minutes=3)  # the first pass held the league under a lease; this one comes after it lapsed
    code = league_worker.main(environ={"SIM_LEAGUES_ENABLED": "1"}, store=store, pool_loader=make_loader(inner), now=lambda: later, out=box, real_source=source)
    assert code == 0 and json.loads(box.getvalue())["ticked"] == [{"league": lid, "result": "held"}]
    assert store.load_events(lid, 0) == events


def test_the_worker_runs_a_real_league_only_with_the_flag_on():
    inner = real_data.FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED)
    clock = Clock(START)
    source = GuardedSource(inner, clock)
    store, lid = new_real_league(inner)
    env = {"REAL_LEAGUES_ENABLED": "1"}
    box = io.StringIO()
    assert league_worker.main(environ=env, store=store, pool_loader=make_loader(inner), now=lambda: clock.now, out=box, real_source=source) == 0
    assert json.loads(box.getvalue())["started"] == [{"league": lid, "result": "started"}]
    clock.now = settle_at(inner, 1)
    box = io.StringIO()
    assert league_worker.main(environ=env, store=store, pool_loader=make_loader(inner), now=lambda: clock.now, out=box, real_source=source) == 0
    assert json.loads(box.getvalue())["ticked"] == [{"league": lid, "result": "settled", "week": 1}]
    assert "SIM_LEAGUES_ENABLED" not in env  # only the real flag was on; no weekly ranked league was opened
    assert [r["variant"] for r in store.b.tables["sim_leagues"]] == ["public"] and len(store.b.tables["sim_leagues"]) == 1


# ---------------------------------------------------------------- the data


def test_the_table_source_gives_the_same_season_as_the_files():
    base_store, base_lid, _, _, _ = replay()
    base = [(e["type"], e["week"], e["payload"]) for e in base_store.load_events(base_lid, 0)]
    core.clear_caches()
    backend = InMemoryLeagueBackend()
    inner = real_data.FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED)
    wrote = real_data.ingest(backend, inner, SEASON, range(1, 19))
    assert wrote["games"] == 272 and wrote["weeks"] == 18
    assert real_data.ingest(backend, inner, SEASON, range(1, 19)) == {"games": 0, "weeks": 0}  # idempotent
    store, lid, _, _, _ = replay(lambda i: real_data.TableSource(backend))
    assert [(e["type"], e["week"], e["payload"]) for e in store.load_events(lid, 0)] == base


def test_a_damaged_stats_row_is_never_scored_and_a_correction_is_a_new_row():
    backend = InMemoryLeagueBackend()
    inner = real_data.FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED)
    snap = inner.week_snapshot(SEASON, 1)
    assert real_data.save_week_stats(backend, snap) and not real_data.save_week_stats(backend, snap)
    table = real_data.TableSource(backend)
    assert table.week_snapshot(SEASON, 1).fingerprint == snap.fingerprint
    backend.tables[NFL_WEEK_STATS][0]["lines"]["DEF:KC"]["stats"]["sack"] = 99.0
    assert table.week_snapshot(SEASON, 1) is None
    fixed = WeekSnapshot(SEASON, 1, "nflverse", "2026-02-01T00:00:00Z", {**snap.lines, "00-extra": PlayerWeekStats("00-extra", "Extra", "WR", "KC", "LAC", {"rec": 1.0})})
    assert real_data.save_week_stats(backend, fixed) and len(backend.tables[NFL_WEEK_STATS]) == 2
    assert table.week_snapshot(SEASON, 1).fingerprint == fixed.fingerprint  # newest first
    assert len(backend.tables.get(NFL_GAMES, [])) == 0


def test_a_missing_table_is_a_store_error_not_a_crash_of_every_league():
    from modules.sim.store import SimStoreError

    backend = InMemoryLeagueBackend(missing=[NFL_GAMES])
    with pytest.raises(SimStoreError):
        real_data.TableSource(backend).games(SEASON)


def test_the_sql_file_is_idempotent_sealed_and_has_every_table():
    sql = (REPO / "docs" / "supabase_real_leagues.sql").read_text()
    for table in ("nfl_games", "nfl_week_stats", "nfl_player_status"):
        assert f"create table if not exists public.{table}" in sql
        assert f"alter table public.{table} enable row level security" in sql
        assert f"revoke all on public.{table} from anon, authenticated" in sql
    assert "create policy" not in sql.lower() and "grant " not in sql.lower()  # service role only
    assert "add column if not exists real_season" in sql and "add column if not exists real_phase" in sql
    statements = [s for s in re.split(r";\s*\n", re.sub(r"--[^\n]*", "", sql)) if s.strip()]
    for s in statements:
        low = s.lower().strip()
        assert low.startswith(("create table if not exists", "create index if not exists", "alter table", "revoke")), low[:60]
        assert "drop " not in low


# ----------------------------------------------------- no Sleeper or ESPN


def test_the_real_modules_use_no_sleeper_or_espn_data_and_only_gsis_ids():
    files = sorted((REPO / "modules" / "sim").glob("real_*.py"))
    assert [f.name for f in files] == ["real_clock.py", "real_data.py", "real_league.py", "real_league_api.py", "real_locks.py", "real_pool.py", "real_week.py"]
    for f in files:
        text = f.read_text().lower()
        assert "sleeper" not in text and "espn" not in text, f.name
        for node in ast.walk(ast.parse(f.read_text())):
            names = [a.name for a in node.names] if isinstance(node, (ast.Import, ast.ImportFrom)) else []
            mod = getattr(node, "module", "") or ""
            assert not re.search(r"sleeper|espn|players_db|rankings|inputs", " ".join([mod, *names])), (f.name, mod, names)
    code = ("import sys; sys.path.insert(0, %r); import modules.sim.real_week, modules.sim.real_data, modules.sim.real_clock; "
            "print([m for m in sys.modules if 'sleeper' in m.lower() or 'espn' in m.lower()])") % str(REPO)
    got = subprocess.run([sys.executable, "-I", "-c", code], capture_output=True, text=True, cwd=str(REPO), check=True).stdout.strip()
    assert got == "[]"
    from tests.real_week_support import pool_rows

    assert all(re.fullmatch(r"00-\d{7}|DEF:[A-Z]{2,3}", r["pid"]) for r in pool_rows())  # nflverse gsis ids, team defenses as DEF:<TEAM>
    attribution = (REPO / "tests" / "fixtures" / "real_week" / "ATTRIBUTION.md").read_text()
    assert "CC BY 4.0" in attribution and "nflverse" in attribution
