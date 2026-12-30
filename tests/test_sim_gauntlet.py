"""The Gauntlet (server): sign-up, the draw, 14 pool nights, three knockout nights, the cuts, crash safety, scale and isolation."""

from __future__ import annotations

import copy
import functools
import json
import random
import threading
from datetime import datetime, timedelta, timezone

import pytest
from test_sim_leagues import _fresh, hdr, loader, make_client  # noqa: F401

from modules.sim import gauntlet, gauntlet_rules as rules, gauntlet_views as views
from modules.sim import league_core as core
from modules.sim import league_results, league_worker
from modules.sim.gauntlet_store import GauntletStore
from modules.sim.league_store import (GAUNTLET_CUTS, GAUNTLET_RESULTS, GAUNTLET_SCORES, GAUNTLET_TABLES, GAUNTLETS, MEMBERS, InMemoryLeagueBackend,
                                      LeagueStore, iso)

UTC = timezone.utc
OPEN = datetime(2027, 1, 4, 0, 30, tzinfo=UTC)
CLOSES = datetime(2027, 1, 6, 23, 0, tzinfo=UTC)
STARTS = datetime(2027, 1, 7, 1, 0, tzinfo=UTC)
SEED = 777


def at(tick: int) -> datetime:
    return STARTS + timedelta(days=tick)


def user(i: int) -> str:
    return f"user-{i:04d}"


@pytest.fixture(autouse=True)
def _on(monkeypatch):
    monkeypatch.setenv(rules.ENV_FLAG, "1")


class Rig:
    def __init__(self, backend=None):
        self.backend = backend or InMemoryLeagueBackend()
        self.store = LeagueStore(self.backend)
        self.gs = GauntletStore(self.store)

    def go(self, now, *, strict=True):
        out = core.run_pass(self.store, now, loader, open_weekly=False, gauntlet_on=True)
        if strict:
            assert out["errors"] == [], out
        return out

    def g(self):
        return self.gs.latest()

    def play(self, to_tick, *, from_tick=0):
        """Draw and start (when not done), then one pass per night up to ``to_tick``."""

        if from_tick == 0:
            self.go(CLOSES)
            self.go(STARTS)
            from_tick = 1
        for n in range(from_tick, to_tick + 1):
            self.go(at(n))

    def tables(self):
        return copy.deepcopy(self.backend.tables)

    def fork(self, backend_cls=InMemoryLeagueBackend, **kw):
        backend = backend_cls(**kw)
        backend.tables = copy.deepcopy(self.backend.tables)
        backend._ids = dict(self.backend._ids)
        return Rig(backend)

    def pool_ids(self):
        return [rules.pool_league_id(self.g()["id"], p) for p in range(1, int(self.g()["pools_n"]) + 1)]


def new_rig(people=20, seed=SEED, backend=None):
    rig = Rig(backend)
    rig.go(OPEN)
    rig.gs.set(rig.g()["id"], {"seed": seed})
    for i in range(people):
        out = views.enter(rig.store, user(i), f"Team {i}", OPEN + timedelta(minutes=i))
        assert out["ok"], out
    return rig


def canon(rig):
    """Everything the Gauntlet stored, without wall-clock stamps: two runs that did the same must hold the same."""

    t = rig.backend.tables
    strip = {"created_at", "claimed_at", "gauntlet_id"}

    def rows(name, key):
        return sorted(({k: v for k, v in r.items() if k not in strip} for r in t.get(name, [])), key=key)

    g = rig.g()
    return {"scores": rows(GAUNTLET_SCORES, lambda r: (r["night"], r["pool_no"], r["tid"])), "cuts": rows(GAUNTLET_CUTS, lambda r: r["night"]),
            "results": rows(GAUNTLET_RESULTS, lambda r: r["user_id"]),
            "g": {k: g[k] for k in ("status", "cut_done", "champion", "counts", "steps", "pools_n", "teams_n", "entered_n")}}


@functools.lru_cache(maxsize=1)
def _base13():
    rig = new_rig(20)
    rig.play(13)
    return rig.tables(), dict(rig.backend._ids)


def from_13(backend_cls=InMemoryLeagueBackend, **kw):
    tables, ids = _base13()
    backend = backend_cls(**kw)
    backend.tables, backend._ids = copy.deepcopy(tables), dict(ids)
    return Rig(backend)


@functools.lru_cache(maxsize=1)
def _finished():
    rig = from_13()
    rig.play(17, from_tick=14)
    return rig


# ============================================================ the rules (pure)


def test_the_ladder_at_a_thousand_is_200_50_10_1_and_small_fields_keep_a_floor():
    assert rules.ladder_steps(100) == [200, 50, 10, 1]
    assert rules.ladder_steps(4) == [8, 3, 2, 1]
    assert rules.ladder_steps(2) == [4, 3, 2, 1]
    assert rules.ladder_steps(25) == [50, 13, 3, 1]  # ceil(50 / 4) = 13, ceil(13 / 5) = 3
    assert rules.ladder_steps(105) == [210, 53, 11, 1]  # a field that does not divide evenly rounds up
    for pools in range(2, 700):
        f0, k1, k2, k3 = rules.ladder_steps(pools)
        assert f0 == 2 * pools and f0 > k1 > k2 > k3 == 1 and k1 >= 3 and k2 >= 2  # every night cuts, none ends early, none leaves nobody


def test_pools_for_people_and_even_spread():
    assert [rules.pools_for(n) for n in (1, 10, 11, 20, 21, 1000, 1001)] == [1, 1, 2, 2, 3, 100, 101]
    for n in (20, 23, 37, 101, 1000, 1234):
        users = [user(i) for i in range(n)]
        plan = rules.plan_pools(users, SEED)
        sizes = {}
        for item in plan:
            sizes[item["pool_no"]] = sizes.get(item["pool_no"], 0) + 1
        assert len(sizes) == rules.pools_for(n) and max(sizes.values()) - min(sizes.values()) <= 1 and sum(sizes.values()) == n
        assert max(sizes.values()) <= rules.POOL_SIZE
        assert plan == rules.plan_pools(list(reversed(users)), SEED)  # the draw does not depend on the order people signed up in
        assert len({(p["pool_no"], p["seat"]) for p in plan}) == n  # every person has their own seat
    assert rules.plan_pools([user(i) for i in range(40)], 1) != rules.plan_pools([user(i) for i in range(40)], 2)


def test_ties_are_broken_by_fixed_rules_never_by_the_order_they_arrive_in():
    base = [[1, "3", 80.0, 2, 900.0, "a"], [2, "4", 80.0, 1, 850.0, "b"], [3, "5", 80.0, 1, 850.0, "c"], [4, "6", 80.0, 1, 900.0, "d"], [5, "7", 95.5, 2, 10.0, "e"],
            [6, "8", 80.004, 2, 1.0, "f"]]  # the last one rounds to 80.0 too
    want = None
    for trial in range(30):
        shuffled = base[:]
        random.Random(trial).shuffle(shuffled)
        ranked = rules.rank_field(SEED, 2, shuffled)
        want = want or ranked
        assert ranked == want
    names = [e[5] for e in want]
    # the higher score (80.004 and 80.0 are the same to 2 decimals), then the better finish in the pool, then more points across the pool, then the fixed hash
    assert names[0] == "e" and names[1] == "d" and set(names[2:4]) == {"b", "c"} and names[4:] == ["a", "f"]


def test_the_calendar_fits_inside_the_rank_season():
    from modules.sim import league_ranks as ranks

    for season in range(0, 6):
        cal = rules.calendar(season)
        first, last = ranks.season_window(season)
        assert cal["opens_at"].date() == first and cal["opens_at"].weekday() == 0
        assert cal["closes_at"] < cal["starts_at"] and ranks.season_of(cal["opens_at"]) == season
        final = rules.night_at(cal["starts_at"], rules.LAST_NIGHT)
        assert final.date() <= last and ranks.season_of(final) == season  # the last knockout night is still in the season


# ================================================================ sign-up


def test_sign_up_is_free_one_entry_per_person_repeat_safe_and_leaving_before_the_start_is_free():
    rig = new_rig(0)
    first = views.enter(rig.store, "ann", "Ann FC", OPEN)
    assert first["ok"] and first["entered"] and first["changed"] and first["entrants"] == 1
    again = views.enter(rig.store, "ann", "A different name", OPEN + timedelta(minutes=1))  # a double tap or a second device
    assert again["ok"] and again["changed"] is False and again["team_name"] == "Ann FC"
    assert len(rig.gs.entrants(rig.g()["id"])) == 1
    st = views.state(rig.store, "ann", OPEN)
    assert st["state"] == "signup" and st["you"]["entered"] and st["you"]["status"] == "entered" and st["free"] is True
    assert st["field"]["people"] == 1  # the count is kept at the tap, so every read is right (the worker's pass only confirms it)
    rig.go(OPEN + timedelta(minutes=5))
    assert views.state(rig.store, "ann", OPEN)["field"]["people"] == 1
    out = views.leave(rig.store, "ann", OPEN + timedelta(hours=1))
    assert out["ok"] and out["changed"] and rig.gs.entrant(rig.g()["id"], "ann") is None
    out = views.leave(rig.store, "ann", OPEN + timedelta(hours=2))  # leaving twice is fine
    assert out["ok"] and out["changed"] is False
    assert views.enter(rig.store, "ann", "Ann FC", OPEN + timedelta(hours=3))["changed"]  # and so is coming back
    with pytest.raises(ValueError):
        views.enter(rig.store, "ben", "https://example.com", OPEN)  # the same name checks as a ranked league


def test_sign_up_closes_a_minute_before_the_draw_and_the_entry_list_freezes():
    rig = new_rig(3)
    late = views.enter(rig.store, "late", "Late FC", CLOSES - timedelta(seconds=30))
    assert not late["ok"] and late["reason"] == "signup_closed" and late["message"]
    stuck = views.leave(rig.store, "user-0000", CLOSES - timedelta(seconds=30))
    assert not stuck["ok"] and stuck["reason"] == "starting_now" and "Try again" in stuck["message"]
    assert rig.gs.entrant(rig.g()["id"], "user-0000") is not None


def test_the_worker_counts_entrants_while_sign_up_is_open():
    rig = new_rig(7)
    rig.go(OPEN + timedelta(hours=1))
    st = views.state(rig.store, "user-0000", OPEN + timedelta(hours=1))
    assert st["state"] == "signup" and st["field"]["people"] == 7 and st["needs_more"] == rules.MIN_ENTRANTS - 7
    assert st["ladder"] == [] and st["field"]["projected"] is True and st["field"]["teams"] is None


def test_one_gauntlet_per_season_two_workers_open_one():
    rig = Rig()
    outs = []
    for _ in range(3):
        outs.append(rig.go(OPEN)["gauntlet"]["opened"])
    assert len([o for o in outs if o]) == 1 and len(rig.backend.tables[GAUNTLETS]) == 1
    assert rig.g()["season"] == 0 and rig.g()["opens_at"] == iso(datetime(2027, 1, 4, tzinfo=UTC))
    rig.go(datetime(2027, 1, 25, 0, 30, tzinfo=UTC))  # the next rank season opens its own
    assert sorted(r["season"] for r in rig.backend.tables[GAUNTLETS]) == [0, 1]
    before = Rig()
    assert before.go(datetime(2026, 12, 30, tzinfo=UTC))["gauntlet"]["opened"] is None  # nothing opens before the first rank season
    assert Rig().go(datetime(2027, 1, 6, 23, 30, tzinfo=UTC))["gauntlet"]["opened"] is None  # nor once the season's sign-up would already be over


# ================================================================ put off


def test_too_few_people_puts_it_off_cleanly_and_entrants_are_told_in_a_status_not_an_error():
    rig = new_rig(rules.MIN_ENTRANTS - 1)
    out = rig.go(CLOSES)
    assert out["gauntlet"]["drawn"][0]["result"] == "put_off" and out["errors"] == []
    g = rig.g()
    assert g["status"] == "put_off" and g["pools_n"] is None
    assert not [r for r in rig.backend.tables.get("sim_leagues", [])]  # no pool was made
    st = views.state(rig.store, user(0), CLOSES + timedelta(hours=3))
    assert st["ok"] and st["reason"] == "" and st["state"] == "put_off" and st["put_off"] == {"needed": rules.MIN_ENTRANTS, "entered": rules.MIN_ENTRANTS - 1}
    assert "put off" in st["message"] and st["you"]["status"] == "put_off"
    assert views.pool(rig.store, user(0), CLOSES)["reason"] == "no_pool"
    late = views.enter(rig.store, "newcomer", "New FC", CLOSES + timedelta(hours=1))
    assert not late["ok"] and late["reason"] == "gauntlet_put_off"
    assert views.leave(rig.store, user(0), CLOSES + timedelta(hours=1))["ok"]
    assert views.results(rig.store, user(0), CLOSES)["results"][0]["status"] == "put_off"
    again = rig.go(at(3))  # and the worker leaves it alone
    assert again["gauntlet"]["cuts"] == [] and rig.g()["status"] == "put_off"


def test_exactly_the_minimum_runs():
    rig = new_rig(rules.MIN_ENTRANTS)
    assert rig.go(CLOSES)["gauntlet"]["drawn"][0]["result"] == "drawn" and rig.g()["pools_n"] == 2 and rig.g()["steps"] == [4, 3, 2, 1]


# ================================================================== the draw


def test_the_draw_makes_even_pools_that_are_leagues_but_never_ranked_and_ai_gms_fill_the_seats():
    rig = new_rig(23)
    rig.go(CLOSES)
    g = rig.g()
    assert g["status"] == "playing" and g["pools_n"] == 3 and g["teams_n"] == 30 and g["entered_n"] == 23 and g["steps"] == [6, 3, 2, 1]
    leagues = {r["id"]: r for r in rig.backend.tables["sim_leagues"]}
    assert len(leagues) == 3 and all(r["variant"] == "gauntlet" and r["ranked"] is False and r["teams"] == 10 and r["status"] == "open" for r in leagues.values())
    assert all(r["season_days"] == 17 and r["cadence_hours"] == 24 for r in leagues.values())
    counts = sorted(len(m) for m in rig.store.members(list(leagues)).values())
    assert counts == [7, 8, 8]
    assert {m["user_id"] for m in rig.backend.tables[MEMBERS]} == {user(i) for i in range(23)}
    rig.go(CLOSES)  # a rerun of the draw makes nothing twice
    assert len(rig.backend.tables["sim_leagues"]) == 3 and len(rig.backend.tables[MEMBERS]) == 23
    rig.go(STARTS)
    state = rig.store.load_state(rig.pool_ids()[0], core.get_snapshot(rig.store, rig.pool_ids()[0]))
    assert len(state.seats) in (7, 8) and len(state.rosters) == 10  # the rest are AI GMs
    st = views.state(rig.store, user(0), STARTS + timedelta(hours=1))
    assert st["state"] == "pool_stage" and st["field"] == {"people": 23, "ai_gms": 7, "teams": 30, "pools": 3, "projected": False, "people_entered": 23, "basis": "draw", "counted_at": None}
    assert [(s["key"], s["teams"], s["status"]) for s in st["ladder"]] == [("pools", 30, "current"), ("night_1", 6, "upcoming"), ("night_2", 3, "upcoming"),
                                                                           ("night_3", 2, "upcoming"), ("champion", 1, "upcoming")]
    assert st["ladder"][0]["people"] == 23 and st["ladder"][0]["ai_gms"] == 7


def test_the_draw_is_a_fixed_function_of_the_seed_and_the_entrants():
    def seats(seed):
        rig = new_rig(23, seed=seed)
        rig.go(CLOSES)
        return {m["user_id"]: (rules.parse_slot(next(r["slot_key"] for r in rig.backend.tables["sim_leagues"] if r["id"] == m["league_id"]))[1], m["joined_at"])
                for m in rig.backend.tables[MEMBERS]}

    assert seats(SEED) == seats(SEED) != seats(SEED + 1)


def test_waiting_state_before_the_pools_start_shows_my_pool_and_pool_drafts_are_spread_over_minutes():
    rig = new_rig(23)
    rig.go(CLOSES)
    st = views.state(rig.store, user(5), CLOSES + timedelta(minutes=1))
    assert st["state"] == "waiting" and st["you"]["pool"]["started"] is False and st["you"]["pool"]["page"] == "league_home"
    mine = views.pool(rig.store, user(5), CLOSES)["pool"]
    assert mine["league_id"] in rig.pool_ids() and mine["pool_no"] in (1, 2, 3) and mine["team_id"] is None
    due = sorted(r["next_due_at"] for r in rig.backend.tables["sim_leagues"])
    assert due[0] == iso(STARTS) and rules.start_due_offset_minutes(rules.STARTS_PER_MINUTE) == 0 and rules.start_due_offset_minutes(rules.STARTS_PER_MINUTE + 1) == 1
    assert all(r["starts_at"] == iso(STARTS) for r in rig.backend.tables["sim_leagues"])


# ============================================================ a whole Gauntlet


def test_small_field_runs_from_sign_up_to_a_champion_and_each_person_gets_one_finish():
    rig = _finished()
    g = rig.g()
    assert g["status"] == "complete" and g["cut_done"] == 3 and g["champion"] and g["finished_at"]
    cuts = {c["night"]: c for c in rig.backend.tables[GAUNTLET_CUTS]}
    assert sorted(cuts) == [0, 1, 2, 3]
    assert [(cuts[n]["field_in"], cuts[n]["keep"]) for n in range(4)] == [(20, 4), (4, 3), (3, 2), (2, 1)]
    assert len(cuts[0]["order"]) == 4 and len(cuts[1]["order"]) == 4 and len(cuts[2]["order"]) == 3 and len(cuts[3]["order"]) == 2
    results = rig.backend.tables[GAUNTLET_RESULTS]
    assert len(results) == 20 and len({r["user_id"] for r in results}) == 20  # everybody is entered, so everybody finished exactly once
    by = {}
    for r in results:
        by.setdefault(r["finish"], []).append(r)
    assert {k: len(v) for k, v in by.items()} == {"pool": 16, "night_1": 1, "night_2": 1, "final": 1, "champion": 1}
    champ = by["champion"][0]
    assert champ["label"] == "Champion" and champ["place"] == 1 and champ["of_n"] == 2 and by["final"][0]["label"] == "Final 2"
    assert by["night_1"][0]["label"] == "Knockout night 1" and by["pool"][0]["label"] == "Pool stage"
    assert all(r["people_entered"] == 20 and r["teams_total"] == 20 for r in results)
    assert g["champion"]["pool_no"] in (1, 2) and g["counts"][3]["people_keep"] + g["counts"][3]["ai_keep"] == 1
    for p in rig.pool_ids():  # a pool that was knocked out is closed; the last pool played its own bracket out and is closed too
        assert rig.store.get(p)["status"] == "complete" and rig.store.get(p)["next_due_at"] is None
    st = views.state(rig.store, champ["user_id"], at(18))
    assert st["state"] == "finished" and st["you"]["status"] == "champion" and st["you"]["finish"]["label"] == "Champion"
    assert st["champion"]["name"] == g["champion"]["name"]


def test_cut_scores_are_the_lineup_points_and_the_best_score_goes_on():
    rig = _finished()
    cuts = {c["night"]: c for c in rig.backend.tables[GAUNTLET_CUTS]}
    for night in (1, 2, 3):
        order = cuts[night]["order"]
        scores = [e[2] for e in order]
        assert all(scores[i] >= scores[i + 1] for i in range(len(scores) - 1)) and [round(x, 2) for x in scores] == scores
        assert cuts[night]["cut_score"] == order[cuts[night]["keep"] - 1][2]
    night3 = cuts[3]["order"]
    assert rig.g()["champion"]["tid"] == str(night3[0][1]) and rig.g()["champion"]["score"] == night3[0][2]
    # a knockout score is what the pool's own game wrote for that team and that week (the same sum the engine uses)
    some = next(e for e in cuts[1]["order"])
    pool = next(p for p in rig.pool_ids() if rules.pool_league_id(rig.g()["id"], some[0]) == p)
    week = rules.POOL_NIGHTS + 1
    lineups = {}
    for ev in rig.store.load_events(pool, 0):
        if ev["type"] == "lineup_set" and int(ev["week"]) <= week:
            lineups[ev["payload"]["team"]] = ev["payload"]["slots"]
        if ev["type"] == "week_scored" and int(ev["week"]) == week:
            pts = ev["payload"]["points"]
            break
    assert round(sum(pts.get(pid, 0.0) for _, pid in lineups[str(some[1])] if pid), 2) == some[2]


def test_the_same_seed_and_people_always_crown_the_same_champion():
    core.clear_caches()
    fresh = new_rig(20)  # its own Gauntlet (its own id), the same seed and the same people
    fresh.play(17)
    assert canon(fresh) == canon(_finished())
    other = new_rig(20, seed=SEED + 1)
    other.play(17)
    assert canon(other)["g"]["champion"] != canon(fresh)["g"]["champion"] or canon(other)["cuts"] != canon(fresh)["cuts"]


def test_a_mid_size_field_with_ai_gms_in_the_field_counts_people_and_ai_honestly():
    rig = new_rig(43, seed=99)
    rig.play(17)
    g = rig.g()
    assert g["status"] == "complete" and g["pools_n"] == 5 and g["teams_n"] == 50 and g["steps"] == [10, 3, 2, 1]
    counts = {c["night"]: c for c in g["counts"]}
    assert counts[0]["field_in"] == 50 and counts[0]["people_in"] == 43 and counts[0]["ai_in"] == 7 and counts[0]["keep"] == 10
    for n, c in counts.items():
        assert c["people_in"] + c["ai_in"] == c["field_in"] and c["people_keep"] + c["ai_keep"] == c["keep"] and c["people_keep"] <= c["people_in"]
    st = views.state(rig.store, user(0), at(20))
    ladder = {s["key"]: s for s in st["ladder"]}
    assert ladder["pools"]["people"] == 43 and ladder["pools"]["ai_gms"] == 7 and ladder["night_1"]["teams"] == 10
    assert ladder["night_1"]["people"] + ladder["night_1"]["ai_gms"] == 10 and ladder["champion"]["people"] + ladder["champion"]["ai_gms"] == 1
    assert all(s["status"] == "done" for s in st["ladder"])
    results = rig.backend.tables[GAUNTLET_RESULTS]
    assert len(results) == 43 and sum(1 for r in results if r["finish"] == "champion") == counts[3]["people_keep"]
    assert counts[1]["field_in"] == 10 and counts[3]["field_in"] == 2


# ======================================================== crash safety, resumed


KILLS = [
    ("pool night rows written before the pool row moves on", lambda t, op, v: t == GAUNTLET_SCORES and op == "insert_many", 14),
    ("the cut row", lambda t, op, v: t == GAUNTLET_CUTS and op == "insert", 14),
    ("the results of the cut", lambda t, op, v: t == GAUNTLET_RESULTS and op == "insert_many", 14),
    ("the last write of the cut", lambda t, op, v: t == GAUNTLETS and op == "update" and "cut_done" in v, 14),
    ("a knockout night's rows", lambda t, op, v: t == GAUNTLET_SCORES and op == "insert_many", 16),
    ("the knockout cut row", lambda t, op, v: t == GAUNTLET_CUTS and op == "insert", 16),
    ("the final cut's last write", lambda t, op, v: t == GAUNTLETS and op == "update" and "cut_done" in v, 17),
]


class KillOnce(InMemoryLeagueBackend):
    """Dies once, at the first write that matches ``kill`` (a runner killed in the middle of a pass)."""

    kill = None
    fired = False

    def _maybe(self, table, op, payload):
        if self.kill and not self.fired and self.kill(table, op, payload if isinstance(payload, dict) else {}):
            self.fired = True
            raise RuntimeError("killed")

    def insert(self, table, row):
        self._maybe(table, "insert", row)
        return super().insert(table, row)

    def insert_many(self, table, rows):
        self._maybe(table, "insert_many", rows[0] if rows else {})
        return super().insert_many(table, rows)

    def update(self, table, *, filters, values):
        self._maybe(table, "update", dict(values))
        return super().update(table, filters=filters, values=values)


@pytest.mark.parametrize("name,kill,tick", KILLS, ids=[k[0] for k in KILLS])
def test_a_pass_killed_at_each_stage_resumes_to_the_same_champion_with_no_double_rows(name, kill, tick):
    rig = from_13(KillOnce)
    rig.play(tick - 1, from_tick=14)
    rig.backend.kill = kill
    out = rig.go(at(tick), strict=False)
    assert rig.backend.fired and out["errors"], "the kill never happened"
    for extra in (1, 3):  # the timer comes round again; the dead pass's lease (two minutes) has lapsed by the second: it finishes what was left
        rig.go(at(tick) + timedelta(minutes=extra))
    rig.play(17, from_tick=tick + 1)
    assert canon(rig) == canon(_finished())


def test_nothing_can_change_what_a_night_scored_between_a_crash_and_the_rerun():
    rig = from_13(KillOnce)
    rig.play(14, from_tick=14)
    rig.play(15, from_tick=15)  # the first knockout night is done and cut
    rig.backend.kill = lambda t, op, v: t == GAUNTLET_SCORES and op == "insert_many"
    assert rig.go(at(16), strict=False)["errors"]  # night 16 (knockout night 2) was played, but its rows were not written
    cut1 = rig.gs.cut(rig.g()["id"], 1)
    pool = next(p for p in rig.pool_ids() if rig.store.get(p)["tick_no"] == 15 and rig.store.get(p)["status"] == "playing")  # the pool whose night did not finish
    survivor = next(e for e in cut1["order"][:cut1["keep"]] if rules.pool_league_id(rig.g()["id"], e[0]) == pool)
    member = next(m for m in rig.store.members([pool])[pool] if str(m.get("tid")) == str(survivor[1]) and m["status"] == "active")
    state = rig.store.load_state(pool, core.get_snapshot(rig.store, pool))
    empty = [[slot, None] for slot, _ in state.lineups[str(survivor[1])]]
    out = core.run_command(rig.store, pool, member["user_id"], {"kind": "lineup", "command_id": "after-crash-1", "expected_week": state.week, "slots": empty},
                           at(16) + timedelta(minutes=1))
    assert out["reason"] == "week_locked"  # the league row still says the night is due, so a lineup change cannot land before the rerun
    rig.go(at(16) + timedelta(minutes=3))
    rig.play(17, from_tick=17)
    assert canon(rig) == canon(_finished())


def test_a_killed_draw_is_finished_by_the_next_pass_with_the_same_pools():
    base = new_rig(23)
    base.go(CLOSES)
    want = sorted((m["user_id"], m["joined_at"]) for m in base.backend.tables[MEMBERS])
    rig = new_rig(23, backend=KillOnce())
    rig.backend.kill = lambda t, op, v: t == MEMBERS and op == "insert_many"
    assert rig.go(CLOSES, strict=False)["errors"]
    assert rig.g()["status"] == "open"  # not marked drawn: the leagues exist, the seats are not all dealt
    rig.go(CLOSES + timedelta(minutes=1))
    assert rig.g()["status"] == "playing" and len(rig.backend.tables["sim_leagues"]) == 3
    assert sorted((m["user_id"], m["joined_at"]) for m in rig.backend.tables[MEMBERS]) == want


def test_two_workers_at_once_cut_once_and_get_the_same_result():
    want = canon(_finished())
    rig = from_13()
    for n in range(14, 18):
        errors = []

        def work():
            out = core.run_pass(rig.store, at(n), loader, open_weekly=False, gauntlet_on=True)
            errors.extend(out["errors"])

        threads = [threading.Thread(target=work) for _ in range(2)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        assert errors == [], (n, errors)
        rig.go(at(n) + timedelta(minutes=1))  # a third pass finishes anything the two left half way
    assert canon(rig) == want
    assert len({(c["gauntlet_id"], c["night"]) for c in rig.backend.tables[GAUNTLET_CUTS]}) == 4


def test_one_pool_lagging_a_night_holds_every_cut_until_it_has_played():
    rig = from_13()
    slow = rig.pool_ids()[1]
    rig.store.set_league(slow, {"locked_until": iso(at(15))})  # its runner is stuck
    out = rig.go(at(14))
    assert out["gauntlet"]["cuts"] == [{"gauntlet": rig.g()["id"], "night": 0, "result": "waiting"}]
    assert rig.store.get(rig.pool_ids()[0])["tick_no"] == 14 and rig.store.get(slow)["tick_no"] == 13
    assert rig.gs.cut(rig.g()["id"], 0) is None and rig.g()["cut_done"] == -1
    out = rig.go(at(14) + timedelta(hours=2))
    held = [t for t in out["ticked"] if t["league"] == rig.pool_ids()[0]]
    assert not held or held[0]["result"] == "waiting_for_cut"  # the fast pool does not start knockout night 1 either
    assert rig.store.get(rig.pool_ids()[0])["tick_no"] == 14
    st = views.state(rig.store, user(0), at(14) + timedelta(hours=2))
    assert st["state"] == "pool_stage" and st["next_night"]["night"] == 0
    rig.store.set_league(slow, {"locked_until": "1970-01-01T00:00:00Z"})  # the runner is back: it plays the night (late, so the clock shifts first)
    for minutes in range(0, 10):  # the timer comes every minute: the first pass shifts the late night, the next plays it
        rig.go(at(14) + timedelta(hours=3, minutes=minutes))
        if rig.gs.cut(rig.g()["id"], 0):
            break
    assert rig.gs.cut(rig.g()["id"], 0) is not None and rig.store.get(slow)["tick_no"] == 14
    assert len(rig.backend.tables[GAUNTLET_CUTS]) == 1


# ================================================================ leaving


def test_leaving_before_the_draw_means_no_seat_and_leaving_after_it_hands_the_team_to_an_ai_gm_with_no_finish():
    rig = new_rig(24)
    assert views.leave(rig.store, user(3), OPEN + timedelta(hours=1))["changed"]
    rig.play(2)
    assert rig.g()["entered_n"] == 23 and user(3) not in {m["user_id"] for m in rig.backend.tables[MEMBERS]}
    leaver = user(7)
    pool = views.pool(rig.store, leaver, at(2))["pool"]
    out = views.leave(rig.store, leaver, at(2) + timedelta(hours=1))
    assert out["ok"] and out["changed"] and "AI GM" in out["message"]
    assert views.leave(rig.store, leaver, at(2) + timedelta(hours=1))["changed"] is False
    assert views.pool(rig.store, leaver, at(2))["reason"] == "no_pool"
    assert views.state(rig.store, leaver, at(3))["you"]["status"] == "left"
    rig.go(at(3))
    state = rig.store.load_state(pool["league_id"], core.get_snapshot(rig.store, pool["league_id"]))
    assert state.seats[pool["team_id"]]["mode"] == "autopilot"
    assert core.run_command(rig.store, pool["league_id"], leaver, {"kind": "check_in", "command_id": "back-again-1", "expected_week": state.week}, at(3) + timedelta(hours=1))[
        "reason"] == "not_member"
    rig.play(17, from_tick=4)
    assert rig.gs.result(rig.g()["id"], leaver) is None and len(rig.backend.tables[GAUNTLET_RESULTS]) <= 23 - 1
    cuts = {c["night"]: c for c in rig.backend.tables[GAUNTLET_CUTS]}
    assert cuts[0]["people_in"] == 22 and cuts[0]["ai_in"] == 30 - 22  # the seat counts as an AI GM, not a person
    assert views.leave(rig.store, user(0), at(40))["reason"] == "gauntlet_finished"


def test_leaving_between_the_draw_and_the_start_gives_the_seat_to_an_ai_gm_from_night_one():
    rig = new_rig(23)
    rig.go(CLOSES)
    pool = views.pool(rig.store, user(2), CLOSES)["pool"]
    assert views.leave(rig.store, user(2), CLOSES + timedelta(minutes=10))["changed"]
    rig.go(STARTS)
    state = rig.store.load_state(pool["league_id"], core.get_snapshot(rig.store, pool["league_id"]))
    held = {m["tid"] for m in rig.store.members([pool["league_id"]])[pool["league_id"]] if m["status"] == "active"}
    assert pool["team_id"] is None and len(state.seats) == len(held) and user(2) not in {m["user_id"] for m in rig.backend.tables[MEMBERS] if m["status"] == "active"}
    assert views.state(rig.store, user(2), STARTS)["you"]["status"] == "left"


def test_a_deleted_account_leaves_its_seat_to_an_ai_gm_and_nothing_breaks():
    rig = new_rig(20)
    rig.play(3)
    victim = user(4)
    pool = views.pool(rig.store, victim, at(3))["pool"]
    for table in (MEMBERS, "sim_gauntlet_entrants", GAUNTLET_RESULTS):  # the cascade of the foreign keys
        rig.backend.tables[table] = [r for r in rig.backend.tables.get(table, []) if r.get("user_id") != victim]
    rig.play(17, from_tick=4)
    state = rig.store.load_state(pool["league_id"], core.get_snapshot(rig.store, pool["league_id"]))
    assert rig.g()["status"] == "complete" and all(r["user_id"] != victim for r in rig.backend.tables[GAUNTLET_RESULTS])
    assert state.seats[pool["team_id"]]["mode"] == "autopilot" or rig.store.get(pool["league_id"])["status"] == "complete"


# ============================================================ names, leaks


def test_hidden_and_reported_names_read_as_team_n_on_the_board_and_reports_work_in_a_pool():
    rig = _finished()
    rig = rig.fork()
    cuts = {c["night"]: c for c in rig.backend.tables[GAUNTLET_CUTS]}
    entry = next(e for e in cuts[1]["order"])
    pool = rules.pool_league_id(rig.g()["id"], entry[0])
    members = [m for m in rig.store.members([pool])[pool] if m.get("tid")]
    owner = next(m for m in members if str(m["tid"]) == str(entry[1]))
    others = [m for m in members if m["user_id"] != owner["user_id"]]
    assert len(others) >= 4
    me = others[0]["user_id"]
    before = views.board(rig.store, me, 1, 1, 50, at(18))
    row = next(r for r in before["items"] if r["pool_no"] == entry[0] and r["team_id"] == str(entry[1]))
    assert row["name"] == owner["team_name"] and row["is_person"] is True
    assert core.report_name(rig.store, pool, me, str(entry[1]), "spam", at(18))["ok"]  # the reporter stops seeing it at once
    after = views.board(rig.store, me, 1, 1, 50, at(18))
    assert next(r for r in after["items"] if r["pool_no"] == entry[0] and r["team_id"] == str(entry[1]))["name"] == f"Team {entry[1]}"
    stranger = views.board(rig.store, "nobody", 1, 1, 50, at(18))
    assert next(r for r in stranger["items"] if r["pool_no"] == entry[0] and r["team_id"] == str(entry[1]))["name"] == owner["team_name"]
    for m in others[1:3]:
        assert core.report_name(rig.store, pool, m["user_id"], str(entry[1]), "hate", at(18))["ok"]
    hidden = views.board(rig.store, "nobody", 1, 1, 50, at(18))  # three different people: hidden for everybody
    assert next(r for r in hidden["items"] if r["pool_no"] == entry[0] and r["team_id"] == str(entry[1]))["name"] == f"Team {entry[1]}"
    own = views.board(rig.store, owner["user_id"], 1, 1, 50, at(18))
    assert next(r for r in own["items"] if r["pool_no"] == entry[0] and r["team_id"] == str(entry[1]))["name"] == owner["team_name"]


def test_pools_never_count_for_ranks_or_show_in_any_ranked_or_friend_list():
    rig = _finished()
    rig = rig.fork()
    assert rig.store.open_ranked() == [] and rig.store.active_ranked() == [] and rig.store.unfinalised() == []
    swept = league_results.finalize_pass(rig.store, at(30))
    assert swept["finalized"] == [] and not rig.backend.tables.get("sim_rank_results")
    now = [at(30)]
    client = make_client(rig.backend, now)
    me = user(0)
    assert client.get("/v1/sim/leagues/mine", headers=hdr(me)).json()["leagues"] == []
    assert client.get("/v1/sim/leagues", headers=hdr(me)).json()["leagues"] == []
    lb = client.get("/v1/sim/leagues/leaderboard", headers=hdr(me)).json()
    assert lb["ok"] and not lb.get("rows") and not lb.get("items")
    assert client.get("/v1/sim/leagues/rank", headers=hdr(me)).json()["points"] == 0
    pool = views.pool(rig.store, me, at(30))["pool"]["league_id"]
    home = client.get(f"/v1/sim/leagues/{pool}", headers=hdr(me)).json()
    assert home["ok"] and home["league"]["ranked"] is False and home["league"]["kind"] == "gauntlet" and home["league"]["champion"] is None
    assert all(r["playoff_seed"] is None for r in home["standings"])
    assert client.get(f"/v1/sim/leagues/{pool}", headers=hdr("stranger")).json()["reason"] == "league_not_found"
    assert core.join_league(rig.store, pool, "stranger", "X", at(1))["reason"] == "league_not_found"
    assert core.leave_league(rig.store, pool, me, at(1))["reason"] == "leave_from_gauntlet"
    assert client.post(f"/v1/sim/leagues/{pool}/join", json={"team_name": "x"}, headers=hdr("stranger")).json()["league"] is None
    mine = client.post(f"/v1/sim/leagues/{pool}/leave", headers=hdr(me)).json()
    assert mine["reason"] == "leave_from_gauntlet"
    assert rig.store.member(pool, me) is not None


def test_a_person_can_be_in_a_ranked_league_and_the_gauntlet_at_once():
    rig = new_rig(20)
    row = core.ensure_weekly_league(rig.store, OPEN)
    assert core.join_league(rig.store, row["id"], user(0), "Ranked FC", OPEN)["ok"]
    rig.play(2)
    now = [at(3)]
    client = make_client(rig.backend, now)
    mine = client.get("/v1/sim/leagues/mine", headers=hdr(user(0))).json()["leagues"]
    assert [m["id"] for m in mine] == [row["id"]]
    assert views.pool(rig.store, user(0), at(3))["pool"]["league_id"] != row["id"]
    assert views.state(rig.store, user(0), at(3))["you"]["pool"]["pool_no"] in (1, 2)


def test_no_answer_holds_an_account_id_a_seed_or_someone_elses_lineup():
    rig = _finished()
    me = user(0)
    answers = [views.state(rig.store, me, at(20)), views.pool(rig.store, me, at(20)), views.results(rig.store, me, at(20)),
               views.board(rig.store, me, 1, 1, 50, at(20)), views.board(rig.store, me, 3, 1, 50, at(20)), views.enter(rig.store, "x", "X FC", at(20)),
               views.leave(rig.store, me, at(20))]
    text = json.dumps(answers)
    assert not any(user(i) in text for i in range(20)) and '"seed"' not in text and "user_id" not in text and "draft_queue" not in text


# =================================================================== reading


def test_the_board_pages_the_field_marks_my_place_and_the_cut_line():
    rig = _finished()
    ever = next(e for c in rig.backend.tables[GAUNTLET_CUTS] if c["night"] == 1 for e in c["order"])
    owner = next(m for m in rig.backend.tables[MEMBERS] if m["league_id"] == rules.pool_league_id(rig.g()["id"], ever[0]) and str(m.get("tid")) == str(ever[1]))
    page = views.board(rig.store, owner["user_id"], 1, 1, 2, at(20))
    assert page["ok"] and page["final"] is True and page["field"] == 4 and page["total"] == 4 and page["keep"] == 3 and len(page["items"]) == 2
    assert page["cut_line"]["after_rank"] == 3 and page["cut_line"]["score"] is not None
    assert page["me"]["is_you"] and page["me"]["name"] == owner["team_name"]
    second = views.board(rig.store, owner["user_id"], 1, 2, 2, at(20))
    assert [r["rank"] for r in page["items"] + second["items"]] == [1, 2, 3, 4]
    assert [r["advanced"] for r in page["items"] + second["items"]] == [True, True, True, False]
    assert views.board(rig.store, "nobody", 1, 1, 2, at(20))["me"] is None
    assert views.board(rig.store, "nobody", 4, 1, 2, at(20))["reason"] == "night_not_found"
    assert views.board(rig.store, "nobody", 1, 1, 999, at(20))["page_size"] == rules.PAGE_MAX


def test_the_board_before_a_night_lists_who_goes_through_and_while_it_plays_it_is_provisional():
    rig = from_13()
    rig.play(14, from_tick=14)
    pre = views.board(rig.store, "nobody", 1, 1, 50, at(14) + timedelta(hours=1))
    assert pre["ok"] and pre["final"] is False and pre["played"] == 0 and pre["total"] == 4 and all(r["score"] is None for r in pre["items"])
    assert views.board(rig.store, "nobody", 2, 1, 50, at(14))["reason"] == "night_not_ready"
    rig.store.set_league(rig.pool_ids()[1], {"locked_until": iso(at(30))})
    rig.go(at(15))
    mid = views.board(rig.store, "nobody", 1, 1, 50, at(15) + timedelta(minutes=5))
    assert mid["final"] is False and 0 < mid["played"] < 4 and [r["score"] is None for r in mid["items"]].count(True) == 4 - mid["played"]
    scored = [r["score"] for r in mid["items"] if r["score"] is not None]
    assert scored == sorted(scored, reverse=True) and mid["cut_line"]["after_rank"] == 3 and mid["cut_line"]["score"] is None


def test_state_walks_through_every_stage_and_the_past_results_read_back():
    rig = new_rig(20)
    seen = [views.state(rig.store, user(0), OPEN)["state"]]
    rig.go(CLOSES)
    seen.append(views.state(rig.store, user(0), CLOSES + timedelta(minutes=5))["state"])
    rig.go(STARTS)
    seen.append(views.state(rig.store, user(0), STARTS + timedelta(hours=1))["state"])
    rig.play(14, from_tick=1)
    st = views.state(rig.store, user(0), at(14) + timedelta(hours=1))
    seen.append(st["state"])
    assert st["state"] == "knockout" and st["you"]["pool_result"]["rank"] >= 1 and st["next_night"] == {"night": 1, "label": "Knockout night 1", "at": iso(at(15))}
    assert st["times"]["knockout_at"] == [iso(at(15)), iso(at(16)), iso(at(17))] and st["times"]["ends_at"] == iso(at(17)) and st["times"]["starts_at"] == iso(STARTS)
    rig.play(17, from_tick=15)
    seen.append(views.state(rig.store, user(0), at(18))["state"])
    assert seen == ["signup", "waiting", "pool_stage", "knockout", "finished"]
    res = views.results(rig.store, user(0), at(18))
    assert res["ok"] and len(res["results"]) == 1 and res["results"][0]["status"] == "complete" and res["results"][0]["you"]["label"]
    assert res["results"][0]["champion"]["name"] and res["results"][0]["people_entered"] == 20 and res["results"][0]["steps"] == [4, 3, 2, 1]
    assert views.state(rig.store, "bystander", at(18))["you"]["status"] == "not_entered"


def test_a_finished_result_is_readable_exactly_once():
    rig = _finished().fork()
    champ = rig.g()["champion"]
    uid = next(r["user_id"] for r in rig.backend.tables[GAUNTLET_RESULTS] if r["finish"] == "champion")
    first = gauntlet.yield_finished_result(rig.store, uid, at(20))
    assert first and first["finish"] == "champion" and first["claimed_at"]
    assert gauntlet.yield_finished_result(rig.store, uid, at(21)) is None and gauntlet.yield_finished_result(rig.store, uid, at(22)) is None
    assert gauntlet.yield_finished_result(rig.store, "nobody", at(21)) is None
    assert views.results(rig.store, uid, at(30))["results"][0]["you"]["label"] == "Champion"  # still readable on the results page
    got = []

    def race(u):
        got.append(gauntlet.yield_finished_result(rig.store, u, at(25)))

    other = next(r["user_id"] for r in rig.backend.tables[GAUNTLET_RESULTS] if r["user_id"] != uid)
    threads = [threading.Thread(target=race, args=(other,)) for _ in range(4)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len([r for r in got if r]) == 1 and champ


# ================================================================== scale


def _fabricate_thousand(pools_people=1000, seed=4):
    """A drawn Gauntlet of 1,000 people in 100 pools whose pools have played, with invented scores: the cuts are real, the games are not."""

    rig = new_rig(0, seed=seed)
    rng = random.Random(seed)
    for i in range(pools_people):
        assert rig.gs.add_entrant({"gauntlet_id": rig.g()["id"], "user_id": user(i), "team_name": f"Team {i}", "status": "entered", "joined_at": iso(OPEN), "left_at": None})
    rig.go(CLOSES)
    g = rig.g()
    gid = g["id"]
    store = rig.store
    for p in range(1, int(g["pools_n"]) + 1):
        lid = rules.pool_league_id(gid, p)
        for m in store.members([lid])[lid]:
            store.set_member(lid, m["user_id"], {"tid": str(1 + int(m["joined_at"][-3:-1]) % 10)})
        store.set_league(lid, {"status": "playing", "tick_no": 14})
    rows = []
    for p in range(1, int(g["pools_n"]) + 1):
        ranks = list(range(1, 11))
        rng.shuffle(ranks)
        for tid in range(1, 11):
            pf = round(900 + rng.random() * 300, 2)
            rows.append({"gauntlet_id": gid, "night": 0, "pool_no": p, "tid": str(tid), "name": f"P{p} T{tid}", "score": pf, "pf": pf, "wins": 14 - ranks[tid - 1], "losses": ranks[tid - 1],
                         "ties": 0, "pool_rank": ranks[tid - 1]})
    assert rig.gs.add_scores(rows)
    return rig, rng


def _fabricate_cut(rig, rng, night):
    """Play the next night of a fabricated Gauntlet: every pool that is still in has 'played' (its league row moved on), each surviving team has an invented
    score, then the worker makes the cut."""

    g = rig.g()
    if night:
        prev = rig.gs.cut(g["id"], night - 1)
        for lid in {rules.pool_league_id(g["id"], int(e[0])) for e in prev["order"][:prev["keep"]]}:
            rig.store.set_league(lid, {"tick_no": 14 + night})
        rows = [{"gauntlet_id": g["id"], "night": night, "pool_no": int(e[0]), "tid": str(e[1]), "name": e[5], "score": round(rng.random() * 150, 2), "pf": e[4], "wins": None,
                 "losses": None, "ties": None, "pool_rank": e[3]} for e in prev["order"][:prev["keep"]]]
        assert rig.gs.add_scores(rows)
    out = rig.go(at(14 + night))
    assert out["gauntlet"]["cuts"][0]["result"] == "cut", out["gauntlet"]
    return rig.gs.cut(g["id"], night)


def test_the_cut_numbers_at_a_thousand_entrants_are_200_50_10_1_and_the_rows_are_bounded():
    rig, rng = _fabricate_thousand()
    g = rig.g()
    assert g["pools_n"] == 100 and g["steps"] == [200, 50, 10, 1] and g["status"] == "playing"
    seen = []
    for night in range(0, 4):
        cut = _fabricate_cut(rig, rng, night)
        seen.append((cut["field_in"], cut["keep"], len(cut["order"])))
        assert rig.g()["cut_done"] == night
    assert seen == [(1000, 200, 200), (200, 50, 200), (50, 10, 50), (10, 1, 10)]
    assert rig.g()["status"] == "complete" and rig.g()["champion"]
    assert len(rig.backend.tables[GAUNTLET_RESULTS]) == 1000  # everybody who sat in a seat got a finish, once
    finishes = {}
    for r in rig.backend.tables[GAUNTLET_RESULTS]:
        finishes[r["finish"]] = finishes.get(r["finish"], 0) + 1
    assert finishes == {"pool": 800, "night_1": 150, "night_2": 40, "final": 9, "champion": 1}
    assert {c["night"]: (c["people_in"], c["ai_in"]) for c in rig.backend.tables[GAUNTLET_CUTS]}[0] == (1000, 0)
    # the cut is a pure function of the stored rows: rebuilding it gives the very same row
    for night in range(4):
        built = gauntlet.build_cut(rig.gs, rig.g(), night)
        stored = rig.gs.cut(g["id"], night)
        assert {k: v for k, v in built.items() if k != "created_at"} == {k: v for k, v in stored.items() if k != "created_at"}


class CountingBackend(InMemoryLeagueBackend):
    reads = 0

    def select(self, table, *, filters=None, order="", limit=0):
        type(self).reads += 1
        return super().select(table, filters=filters, order=order, limit=limit)


def test_a_page_reads_a_bounded_number_of_rows_however_many_pools_there_are():
    small = _finished().fork(CountingBackend)
    big, rng = _fabricate_thousand()
    for night in (0, 1):  # 1,000 people, knockout night 1 is being played: the first two cuts are made
        _fabricate_cut(big, rng, night)
    big = big.fork(CountingBackend)
    cut1 = big.gs.cut(big.g()["id"], 1)
    entry = cut1["order"][7]
    who = next(m["user_id"] for m in big.backend.tables[MEMBERS] if m["league_id"] == rules.pool_league_id(big.g()["id"], entry[0]) and str(m.get("tid")) == str(entry[1]))
    cases = {20: (small, next(r["user_id"] for r in small.backend.tables[GAUNTLET_RESULTS])), 1000: (big, who)}
    counts = {}
    for people, (rig, uid) in cases.items():
        counts[people] = {}
        for label, call in (("state", lambda: views.state(rig.store, uid, at(18))), ("pool", lambda: views.pool(rig.store, uid, at(18))),
                            ("results", lambda: views.results(rig.store, uid, at(18))), ("night", lambda: views.board(rig.store, uid, 1, 1, 25, at(18)))):
            CountingBackend.reads = 0
            out = call()
            assert out["ok"], out
            counts[people][label] = CountingBackend.reads
    print("reads per page", counts)
    assert views.board(big.store, who, 1, 1, 25, at(18))["me"]["rank"] == 8
    for label in ("state", "pool", "results", "night"):
        assert counts[1000][label] <= 12 and counts[1000][label] <= counts[20][label] + 3, (label, counts)


# ============================================================ flag, tables


def test_flag_off_routes_404_and_the_worker_does_nothing_extra(monkeypatch):
    monkeypatch.delenv(rules.ENV_FLAG)
    rig = Rig()
    client = make_client(rig.backend, [OPEN])
    for method, path in (("get", "/v1/sim/gauntlet"), ("post", "/v1/sim/gauntlet/enter"), ("post", "/v1/sim/gauntlet/leave"), ("get", "/v1/sim/gauntlet/pool"),
                         ("get", "/v1/sim/gauntlet/night/1"), ("get", "/v1/sim/gauntlet/results")):
        assert getattr(client, method)(path, headers=hdr("ann")).status_code == 404, path
    out = core.run_pass(rig.store, OPEN, loader, open_weekly=False)
    assert "gauntlet" not in out and set(out) == {"opened", "started", "ticked", "errors", "ranks"} | ({"daily_ledger"} & set(out))
    assert not rig.backend.tables.get(GAUNTLETS)
    printed = __import__("io").StringIO()
    assert league_worker.main(environ={}, store=rig.store, out=printed) == 0 and json.loads(printed.getvalue()) == {"enabled": False}
    printed = __import__("io").StringIO()
    league_worker.main(environ={"SIM_LEAGUES_ENABLED": "1"}, store=rig.store, pool_loader=loader, now=lambda: OPEN, out=printed)
    assert "gauntlet" not in json.loads(printed.getvalue()) and not rig.backend.tables.get(GAUNTLETS)


def test_flag_on_serves_the_routes_and_turning_it_off_holds_the_pools_where_they_are():
    rig = new_rig(20)
    rig.play(2)
    client = make_client(rig.backend, [at(2)])
    got = client.get("/v1/sim/gauntlet", headers=hdr(user(0)))
    assert got.status_code == 200 and got.json()["state"] == "pool_stage"
    assert client.get("/v1/sim/gauntlet", headers=hdr(user(0))).json()["ok"] and client.get("/v1/sim/gauntlet").status_code == 401
    early = Rig()
    early.go(OPEN)
    assert make_client(early.backend, [OPEN]).post("/v1/sim/gauntlet/enter", json={"team_name": "https://spam.example"}, headers=hdr("zed")).status_code == 422
    assert client.post("/v1/sim/gauntlet/enter", json={"team_name": "Zed FC"}, headers=hdr("zed")).json()["reason"] == "signup_closed"
    assert client.get("/v1/sim/gauntlet/night/9", headers=hdr("zed")).json()["reason"] == "night_not_found"
    before = rig.store.get(rig.pool_ids()[0])["tick_no"]
    out = core.run_pass(rig.store, at(3), loader, open_weekly=False)  # the flag is off for the worker: pools wait
    assert [t["result"] for t in out["ticked"]] == ["held", "held"] and rig.store.get(rig.pool_ids()[0])["tick_no"] == before
    for minute in range(3, 25):  # and carry on when it is back on (a few minutes late, so the clock shifts a step first)
        rig.go(at(3) + timedelta(minutes=minute))
    assert rig.store.get(rig.pool_ids()[0])["tick_no"] == before + 1


def test_missing_gauntlet_tables_hide_the_feature_and_never_stop_a_ranked_league(monkeypatch):
    backend = InMemoryLeagueBackend(missing=GAUNTLET_TABLES)
    rig = Rig(backend)
    row = core.ensure_weekly_league(rig.store, OPEN)
    assert core.join_league(rig.store, row["id"], "ann", "Ann FC", OPEN)["ok"]
    starts = datetime(2027, 1, 10, 1, 0, tzinfo=UTC)
    out = core.run_pass(rig.store, starts, loader, gauntlet_on=True)
    assert out["errors"] == [] and out["started"][0]["result"] == "started" and out["gauntlet"] == {"available": False, "opened": None, "drawn": [], "cuts": [], "errors": []}
    printed = __import__("io").StringIO()
    assert league_worker.main(environ={"SIM_GAUNTLET_ENABLED": "1"}, store=rig.store, pool_loader=loader, now=lambda: starts + timedelta(days=1), out=printed) == 0
    assert json.loads(printed.getvalue())["gauntlet"]["available"] is False
    client = make_client(backend, [OPEN])
    got = client.get("/v1/sim/gauntlet", headers=hdr("ann"))
    assert got.status_code == 200 and got.json()["reason"] == "gauntlet_unavailable" and got.json()["ok"] is False
    assert client.post("/v1/sim/gauntlet/enter", json={"team_name": "A"}, headers=hdr("ann")).json()["reason"] == "gauntlet_unavailable"
    assert client.get("/v1/sim/leagues/mine", headers=hdr("ann")).json()["ok"]  # the ranked routes are untouched


def test_the_sql_file_is_marked_not_run_is_rerunnable_and_closed_to_clients():
    from pathlib import Path

    sql = (Path(__file__).resolve().parents[1] / "docs" / "supabase_sim_gauntlet.sql").read_text()
    low = sql.lower()
    assert "NOT RUN" in sql and "supabase_sim_leagues.sql" in sql
    for table in GAUNTLET_TABLES:
        assert f"create table if not exists public.{table}" in low
        assert f"alter table public.{table} enable row level security" in low
        assert f"revoke all on public.{table} from anon, authenticated" in low
    assert "create policy" not in low and "drop table" not in low
    assert "sim_leagues_variant_check" in low and "'gauntlet'" in low
    assert "on delete cascade" in low and "account deletion" in low
