"""How a friends league ended (modules/sim/league_final.py): written once with the completion, filled lazily for older leagues, read by the lists,
and harmless before docs/supabase_sim_league_final.sql has been run."""

from __future__ import annotations

import json
from types import SimpleNamespace

import pytest

from modules.sim import league_core as core
from modules.sim import league_final
from modules.sim.game_engine import standing_rows
from modules.sim.league_store import InMemoryLeagueBackend
from modules.sim.store import SimStoreError
from tests.test_sim_friend_leagues import _fresh, hdr, make_app, next_due, run_pass, started, state_of, tid_of  # noqa: F401


def play_out(env, lid):
    for _ in range(env.store.get(lid)["season_days"]):
        assert run_pass(env, next_due(env, lid))["errors"] == []
    assert env.store.get(lid)["status"] == "complete"


def mine(env, user):
    rows = env.client.get("/v1/sim/leagues/mine", headers=hdr(user)).json()["leagues"]
    assert len(rows) == 1
    return rows[0]


def test_a_finished_league_keeps_its_final_from_the_season_reviews_table_and_the_list_carries_each_persons_place():
    env, _, lid = started(week_hours=72)
    assert "finish" not in mine(env, "ann")  # still playing: nothing
    play_out(env, lid)
    snap, state = core.get_snapshot(env.store, lid), state_of(env, lid)
    final = env.store.get(lid)["final"]
    table = standing_rows(snap, state)
    runner = final["runner_up"]["tid"]
    rest = [r["team_id"] for r in table if r["team_id"] not in (state.champion, runner)]  # the table's own order after the two finalists
    assert sorted(final["ranks"], key=final["ranks"].get) == [state.champion, runner, *rest]
    assert sorted(final["ranks"].values()) == list(range(1, 9)) and final["of"] == len(table) == 8
    assert final["champion"] == {"tid": state.champion, "name": snap.team(state.champion).name}
    assert not any(k in json.dumps(final) for k in ("user", "@"))
    for user in ("host", "ann", "ben"):
        row = mine(env, user)
        tid = tid_of(env, lid, user)
        won = tid == state.champion
        assert row["finish"] == {"place": 1 if won else final["ranks"][tid], "of": 8, "champion": snap.team(state.champion).name, "won": won}
        assert set(row["finish"]) == {"place", "of", "champion", "won"}  # nobody else's place, no ids


def test_before_the_sql_is_run_a_league_finishes_and_lists_as_before_and_picks_the_final_up_after():
    backend = InMemoryLeagueBackend(without=["final"])
    env, _, lid = started(env=make_app(league_backend=backend), week_hours=72)
    play_out(env, lid)  # no failed write, no error
    assert "final" not in env.store.get(lid) and "finish" not in mine(env, "ann")
    assert env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()["ok"]  # opening it writes nothing and fails nothing
    backend.without.clear()  # the SQL has now been run
    assert env.store.get(lid)["final"] is None
    calls = []
    real = backend.update
    backend.update = lambda table, **kw: (calls.append(kw["values"]), real(table, **kw))[1]
    assert env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()["ok"]
    assert env.store.get(lid)["final"]["of"] == 8 and mine(env, "ann")["finish"]["of"] == 8
    env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ben"))
    assert [v for v in calls if "final" in v] == [{"final": env.store.get(lid)["final"]}]  # written once


def test_a_failing_lazy_write_never_fails_the_page_and_is_not_retried():
    env, _, lid = started(week_hours=72)
    play_out(env, lid)
    env.store.set_league(lid, {"final": None})
    tries = []

    def boom():
        tries.append(1)
        return [], "Supabase update failed. (400)"

    real = env.league.update
    env.league.update = lambda table, **kw: boom() if "final" in kw["values"] else real(table, **kw)
    for _ in range(3):
        assert env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()["ok"]
    assert tries == [1]
    league_final._GAVE_UP.discard(lid)


def test_a_league_without_the_column_or_a_friends_league_is_never_given_one():
    env, _, lid = started(week_hours=72)
    play_out(env, lid)
    snap, state = core.get_snapshot(env.store, lid), state_of(env, lid)
    row = env.store.get(lid)
    assert league_final.completion_values({k: v for k, v in row.items() if k != "final"}, snap, state) == {}
    assert league_final.completion_values({**row, "final": None, "variant": None}, snap, state) == {}
    assert league_final.completion_values(row, snap, state) == {}  # already written


def test_a_real_nfl_league_writes_it_in_its_own_completion_write():
    from modules.sim import real_week  # noqa: F401
    from modules.sim.real_data import FileSource
    from tests.real_week_support import GAMES, RETRIEVED, START, STATS, Clock, GuardedSource, make_loader, new_real_league, settle_at, start

    inner = FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED)
    clock = Clock(START)
    source = GuardedSource(inner, clock)
    store, lid = new_real_league(inner)
    store.set_league(lid, {"variant": "private"})
    start(store, lid, inner)
    for week in range(1, 18):
        clock.now = settle_at(inner, week)
        assert core.run_pass(store, clock.now, make_loader(inner), real_on=True, real_source=source)["errors"] == []
    league, state = store.get(lid), store.load_state(lid, core.get_snapshot(store, lid))
    assert league["status"] == "complete" and league["final"]["champion"]["tid"] == state.champion and league["final"]["of"] == 12


def test_the_row_leaves_out_who_left_and_hides_a_reported_champion_name():
    final = {"champion": {"tid": "t1", "name": "Rude Name"}, "runner_up": None, "ranks": {"t1": 1, "t2": 2}, "of": 2}
    row = {"status": "complete", "final": final}
    members = [{"user_id": "a", "tid": "t1", "status": "active", "name_review": "hidden"}, {"user_id": "b", "tid": "t2", "status": "active"},
               {"user_id": "c", "tid": "t3", "status": "left"}]
    assert league_final.finish(row, members, "a")["finish"] == {"place": 1, "of": 2, "champion": "Rude Name", "won": True}
    assert league_final.finish(row, members, "b")["finish"] == {"place": 2, "of": 2, "champion": "Team t1", "won": False}
    assert league_final.finish(row, members, "c") == {} and league_final.finish(row, members, "z") == {}
    assert league_final.finish({**row, "status": "playing"}, members, "b") == {} and league_final.finish({"status": "complete"}, members, "b") == {}


def test_a_top_seed_that_lost_the_final_finished_second_not_first(monkeypatch):
    table = [{"team_id": t, "rank": i + 1} for i, t in enumerate(["t1", "t2", "t3", "t4"])]
    monkeypatch.setattr(league_final, "standing_rows", lambda snap, state: table)
    snap = SimpleNamespace(team=lambda tid: SimpleNamespace(name=f"Name {tid}"))
    state = SimpleNamespace(status="complete", champion="t3", playoff={"results": {"t1": "runner_up", "t3": "champion"}})
    assert league_final.compute(snap, state)["ranks"] == {"t3": 1, "t1": 2, "t2": 3, "t4": 4}
