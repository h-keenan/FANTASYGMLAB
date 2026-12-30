"""Ranks for ranked shared leagues: the points maths, finalising a finished league, the season fold, and the rank routes."""

from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone

import pytest

from modules.sim import game_api
from modules.sim import league_core as core
from modules.sim import league_ranks as ranks
from modules.sim import league_results as results
from modules.sim import name_flags
from modules.sim.league_store import RANK_TABLES, InMemoryLeagueBackend, LeagueStore, iso
from modules.sim.store import SimStoreError
from test_sim_leagues import (FORBIDDEN_KEYS, MONDAY, ROWS, START, cmd, hdr, keys_of, loader, make_client, new_league, night, started,
                              state_of)

DASH = chr(0x2014)
NOW = night(30)  # 2027-02-09: rank season 2
LIVE = night(5)  # 2027-01-15: still rank season 1


@pytest.fixture(autouse=True)
def _fresh():
    core.clear_caches()
    game_api.clear_pool_cache()
    yield
    core.clear_caches()
    game_api.clear_pool_cache()


def play(store, lid, active=("ann", "ben")):
    """Run the whole season: the people in ``active`` set their lineup every night, the others never show up."""

    seats = {"ann": "1", "ben": "2", "cat": "3"}
    for day in range(1, core.SEASON_DAYS + 1):
        state = state_of(store, lid)
        if state.status != "complete":
            for user in active:
                tid = seats[user]
                out = cmd(store, lid, user, "lineup", night(day) - timedelta(minutes=30), state.week, f"set-{user}-{day}-00",
                          slots=[list(r) for r in state.lineups[tid]])
                assert out["ok"], out
        got = core.run_pass(store, night(day), loader)
        assert got["errors"] == [], got


def finished(*people, seed=4242, backend=None, active=("ann", "ben")):
    store, lid = started(*people, seed=seed, backend=backend)
    play(store, lid, active)
    assert store.get(lid)["status"] == "complete"
    return store, lid


def put_result(store, user, *, points, season=0, finished_at="2027-02-01T01:00:00Z", source="L1", name=None, result="missed", draft_rank=6,
               kind="league", letter="C", league_name="Ranked Jan 4", tid="1", joined="2027-01-04T12:00:00Z"):
    assert store.add_result({
        "kind": kind, "source_key": source, "user_id": user, "tid": tid, "team_name": name or f"{user} FC", "league_name": league_name,
        "joined_at": joined, "season": season, "finished_at": finished_at, "wins": 7, "losses": 7, "ties": 0, "playoff_result": result,
        "draft_rank": draft_rank, "trades": 0, "nights": 17, "ai_nights": 0, "autopilot": False, "record_pts": 0, "playoff_pts": 0,
        "draft_pts": 0, "points": points, "letter": letter,
        "grade": {"letter": letter, "rows": [{"key": "record", "label": "Record", "letter": letter, "text": "x"}]}})
    results.ensure_profile(store, user, MONDAY)


# ------------------------------------------------------------------ the maths


@pytest.mark.parametrize("points,label,floor,ceiling", [
    (0, "Bronze III", 0, 100), (99, "Bronze III", 0, 100), (100, "Bronze II", 100, 200), (299, "Bronze I", 200, 300),
    (300, "Silver III", 300, 400), (399, "Silver III", 300, 400), (400, "Silver II", 400, 500), (500, "Silver I", 500, 600),
    (600, "Gold III", 600, 700), (899, "Gold I", 800, 900), (900, "Platinum III", 900, 1000), (1199, "Platinum I", 1100, 1200),
    (1200, "Diamond III", 1200, 1300), (1299, "Diamond III", 1200, 1300), (1300, "Diamond II", 1300, 1400),
    (1399, "Diamond II", 1300, 1400), (1400, "Diamond I", 1400, None), (99999, "Diamond I", 1400, None), (-50, "Bronze III", 0, 100),
])
def test_rank_steps_at_every_boundary(points, label, floor, ceiling):
    r = ranks.rank_of(points)
    assert (r["label"], r["step_floor"], r["step_ceiling"]) == (label, floor, ceiling)
    assert r["top_step"] is (ceiling is None) and (r["to_next"] is None) is (ceiling is None)


def test_the_ladder_lists_fifteen_steps_from_zero():
    lad = ranks.ladder()
    assert len(lad) == 15 and lad[0]["floor"] == 0 and lad[-1] == {"metal": "Diamond", "step": "I", "label": "Diamond I", "floor": 1400}


@pytest.mark.parametrize("points,expected", [(0, 0), (99, 0), (100, 0), (199, 0), (200, 100), (399, 100), (400, 200), (1234, 600), (1400, 700), (-4, 0)])
def test_soft_reset_halves_and_rounds_down_to_a_step(points, expected):
    assert ranks.reset_points(points) == expected


@pytest.mark.parametrize("rank,pts", [(1, 10), (2, 9), (3, 8), (4, 7), (5, 6), (6, 5), (7, 5), (8, 4), (9, 3), (10, 2), (11, 1), (12, 0)])
def test_draft_points_run_from_ten_to_zero(rank, pts):
    assert ranks.draft_points(rank, 12) == pts


def test_playoff_and_record_parts():
    f = lambda label, w=7, l=7: ranks.league_points(w, l, label, 12, 12, ai_nights=0, nights=17)  # noqa: E731
    assert [f(x)["playoffs"] for x in ("champion", "runner_up", "semifinal", "lost_round_1", "lost_round_2", "missed")] == [60, 40, 20, 10, 10, 0]
    assert f("missed", 10, 4)["record"] == 18 and f("missed", 4, 10)["record"] == -18 and f("missed", 7, 7)["record"] == 0
    full = ranks.league_points(10, 4, "champion", 1, 12, ai_nights=0, nights=17)
    assert (full["record"], full["playoffs"], full["draft"], full["total"], full["autopilot"], full["reason"]) == (18, 60, 10, 88, False, "")


def test_autopilot_zeroes_positive_parts_but_losses_still_count():
    just_half = ranks.league_points(10, 4, "champion", 1, 12, ai_nights=8, nights=17)  # 8 of 17 is not more than half
    assert not just_half["autopilot"] and just_half["total"] == 88
    over = ranks.league_points(10, 4, "champion", 1, 12, ai_nights=9, nights=17)
    assert over["autopilot"] and over["reason"] == "ai_gm_ran_seat" and (over["record"], over["playoffs"], over["draft"], over["total"]) == (0, 0, 0, 0)
    losing = ranks.league_points(3, 11, "missed", 12, 12, ai_nights=17, nights=17)
    assert losing["record"] == -24 and losing["total"] == -24 and losing["autopilot"]
    assert ranks.league_points(7, 7, "missed", 12, 12, ai_nights=0, nights=0)["autopilot"] is False


def test_seasons_are_three_mondays_fixed_by_the_date():
    mon = lambda d: datetime(2027, 1, 4, tzinfo=timezone.utc) + timedelta(days=d)  # noqa: E731
    assert [ranks.season_of(mon(d)) for d in (0, 7, 14, 21, 28, 35, 42, 63)] == [0, 0, 0, 1, 1, 1, 2, 3]
    assert ranks.season_of(mon(-7)) == 0
    start, end = ranks.season_window(1)
    assert (start.isoformat(), end.isoformat()) == ("2027-01-25", "2027-02-14")


def test_grade_rows_and_the_trades_row_only_when_trades_happened():
    g = ranks.season_grade(wins=12, losses=2, ties=0, standing_rank=1, playoff_result="champion", draft_rank=1, teams=12, trades=0)
    assert g["letter"] == "A+" and [r["key"] for r in g["rows"]] == ["record", "playoffs", "draft"]
    assert all(r["text"] and DASH not in r["text"] for r in g["rows"])
    t = ranks.season_grade(wins=2, losses=12, ties=0, standing_rank=12, playoff_result="missed", draft_rank=12, teams=12, trades=2)
    assert t["letter"] == "F" and [r["key"] for r in t["rows"]] == ["record", "playoffs", "draft", "trades"]
    assert t["rows"][3]["letter"] is None and "2 trades" in t["rows"][3]["text"]
    one = ranks.season_grade(wins=7, losses=7, ties=0, standing_rank=6, playoff_result="lost_round_1", draft_rank=6, teams=12, trades=1)
    assert "1 trade " in one["rows"][3]["text"] + " "
    assert {ranks.letter_for(x) for x in (100, 97, 96.9, 93, 59)} == {"A+", "A", "F"}


def _rows(*deltas):
    return [{"id": i + 1, "kind": "league", "source_key": f"L{i}", "season": s, "finished_at": f"2027-02-{i + 1:02d}T01:00:00Z", "points": p}
            for i, (s, p) in enumerate(deltas)]


def test_fold_floors_at_zero_resets_between_seasons_and_is_the_same_every_time():
    f = ranks.fold_user(_rows((0, -30), (0, 250), (0, -400)), 0, set())
    assert [(e["before"], e["after"]) for e in f["rows"]] == [(0, 0), (0, 250), (250, 0)] and f["points"] == 0 and f["peak"] == 250
    rows = _rows((0, 500), (1, 40), (3, 10))  # season 1 starts from 250 -> 200 after the reset; the skipped season 2 halves again
    a = ranks.fold_user(rows, 3, set())
    assert [(e["before"], e["after"]) for e in a["rows"]] == [(0, 500), (200, 240), (0, 10)]
    assert ranks.fold_user(list(reversed(rows)), 3, set()) == a and ranks.fold_user(rows, 3, set()) == a
    assert a["seasons"][0]["points"] == 500 and a["seasons"][1]["points"] == 240


def test_a_closed_season_resets_the_current_total_once_and_a_running_one_does_not():
    rows = _rows((0, 700))
    assert ranks.fold_user(rows, 0, set())["points"] == 700  # still the season
    assert ranks.fold_user(rows, 1, {0})["points"] == 700  # a league of season 0 is still running
    assert ranks.fold_user(rows, 1, set())["points"] == 300  # over: 350 -> 300
    assert ranks.fold_user(rows, 1, set())["points"] == 300  # asking again changes nothing


# ------------------------------------------------------------- finalising


def test_a_finished_league_gets_one_result_per_person_with_grade_and_parts():
    store, lid = finished(("ann", "Ann FC"), ("ben", "Ben FC"))
    assert store.get(lid)["results_at"]
    rows = store.results_for("league", lid)
    assert sorted(r["user_id"] for r in rows) == ["ann", "ben"]  # people only: no row for any AI team
    for r in rows:
        assert r["kind"] == "league" and r["source_key"] == lid and r["season"] == 0 and not r["autopilot"]
        assert r["points"] == r["record_pts"] + r["playoff_pts"] + r["draft_pts"] and r["letter"] in ranks.LETTER_ORDER
        assert r["record_pts"] == 3 * (r["wins"] - r["losses"]) and r["nights"] == core.SEASON_DAYS
        assert [x["key"] for x in r["grade"]["rows"][:3]] == ["record", "playoffs", "draft"] and 1 <= r["draft_rank"] <= 12
    assert store.profile_of("ann")["public_id"] != store.profile_of("ben")["public_id"]
    assert {"ann", "ben"} & {store.profile_of(u)["public_id"] for u in ("ann", "ben")} == set()


def test_finalising_twice_or_in_two_workers_never_double_counts():
    backend = InMemoryLeagueBackend()
    store, lid = finished(("ann", "Ann FC"), ("ben", "Ben FC"), backend=backend)
    before = {u: results.my_rank(store, u, NOW)["points"] for u in ("ann", "ben")}
    other = LeagueStore(backend)  # a second worker holding the same database
    league = {**store.get(lid), "results_at": None}
    assert results.finalize_league(store, league, NOW) == "done" and results.finalize_league(other, league, NOW) == "done"
    assert len(store.results_for("league", lid)) == 2 and len(backend.tables["sim_rank_profiles"]) == 2
    assert core.run_pass(store, NOW, loader)["ranks"]["finalized"] == []
    assert {u: results.my_rank(store, u, NOW)["points"] for u in ("ann", "ben")} == before


def test_a_worker_that_dies_halfway_is_finished_by_the_next_pass(monkeypatch):
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    real = store.add_results

    def half_then_die(rows):
        store.add_result(rows[0])  # one row lands, then the worker is killed
        raise RuntimeError("killed")

    monkeypatch.setattr(store, "add_results", half_then_die)
    for day in range(1, core.SEASON_DAYS + 1):
        state = state_of(store, lid)
        if state.status != "complete":
            for user, tid in (("ann", "1"), ("ben", "2")):
                cmd(store, lid, user, "lineup", night(day) - timedelta(minutes=30), state.week, f"set-{user}-{day}-00", slots=[list(r) for r in state.lineups[tid]])
        got = core.run_pass(store, night(day), loader)
    assert got["errors"] == [{"league": lid, "error": "RuntimeError"}]
    assert len(store.results_for("league", lid)) == 1 and not store.get(lid).get("results_at")
    monkeypatch.setattr(store, "add_results", real)
    again = core.run_pass(store, night(17) + timedelta(minutes=1), loader)
    assert again["errors"] == [] and again["ranks"]["finalized"] == [lid]
    assert len(store.results_for("league", lid)) == 2 and store.get(lid)["results_at"]


def test_one_league_failing_to_finalise_does_not_stop_the_others(monkeypatch):
    backend = InMemoryLeagueBackend()
    store, lid = finished(("ann", "Ann FC"), ("ben", "Ben FC"), backend=backend)
    second = {**store.get(lid), "id": "00000000-0000-4000-8000-0000000000aa", "results_at": None}
    backend.tables["sim_leagues"].append(second)
    store.set_league(lid, {"results_at": None})
    real = results.finalize_league

    def picky(s, league, now):
        if str(league["id"]) == second["id"]:
            raise ValueError("broken league")
        return real(s, league, now)

    monkeypatch.setattr(results, "finalize_league", picky)
    out = results.finalize_pass(store, NOW)
    assert out["finalized"] == [lid] and out["errors"] == [{"league": second["id"], "error": "ValueError"}]


def test_older_finished_leagues_are_backfilled_by_a_normal_pass():
    store, lid = finished(("ann", "Ann FC"), ("ben", "Ben FC"))
    backend = store.b
    backend.tables["sim_rank_results"] = []
    backend.tables["sim_rank_profiles"] = []
    store.set_league(lid, {"results_at": None})
    out = core.run_pass(store, NOW, loader)
    assert out["ranks"]["finalized"] == [lid] and out["errors"] == [] and len(store.results_for("league", lid)) == 2
    assert results.my_rank(store, "ann", NOW)["has_rank"]


def test_an_ai_gm_that_ran_most_nights_earns_no_positive_points_and_says_why():
    store, lid = finished(("ann", "Ann FC"), ("ben", "Ben FC"), active=("ann",))
    ben = next(r for r in store.results_for("league", lid) if r["user_id"] == "ben")
    ann = next(r for r in store.results_for("league", lid) if r["user_id"] == "ann")
    assert ben["autopilot"] and ben["ai_nights"] * 2 > ben["nights"] and ben["points"] <= 0
    assert ben["record_pts"] <= 0 and ben["playoff_pts"] == 0 and ben["draft_pts"] == 0
    assert not ann["autopilot"]
    view = results.league_result(store, store.get(lid), "ben")
    assert view["points"]["autopilot"] and view["points"]["reason"] == "ai_gm_ran_seat"
    assert "AI GM" in view["grade"]["rows"][0]["text"]


def test_the_result_of_a_league_shows_grade_parts_and_the_new_rank():
    store, lid = finished(("ann", "Ann FC"), ("ben", "Ben FC"))
    view = results.league_result(store, store.get(lid), "ann")
    assert view["ready"] and view["grade"]["letter"] in ranks.LETTER_ORDER
    p = view["points"]
    assert p["total"] == p["record"] + p["playoffs"] + p["draft"] and view["rank"]["before"]["points"] == 0
    assert view["rank"]["after"]["points"] == max(0, p["total"]) and view["rank"]["points_change"] == max(0, p["total"])
    assert results.league_result(store, {**store.get(lid), "ranked": False}, "ann") is None
    assert results.league_result(store, store.get(lid), "nobody") == {"ready": False}


# --------------------------------------------------- seasons, badges, boards


def test_the_season_ends_once_with_one_badge_and_a_single_soft_reset():
    store = LeagueStore(InMemoryLeagueBackend())
    put_result(store, "ann", points=700, season=0, source="L1", finished_at="2027-01-30T01:00:00Z", result="champion", draft_rank=1)
    results.ensure_profile(store, "ann", MONDAY)
    in_season = results.my_rank(store, "ann", datetime(2027, 1, 20, tzinfo=timezone.utc))
    assert in_season["points"] == 700 and in_season["season"]["number"] == 1 and not in_season["season"]["closed"]
    pid = store.profile_of("ann")["public_id"]
    assert not [b for b in results.public_profile(store, "zed", pid, datetime(2027, 1, 20, tzinfo=timezone.utc))["badges"] if b["kind"] == "season_end"]
    after = datetime(2027, 2, 3, tzinfo=timezone.utc)
    runs = [results.my_rank(store, "ann", after) for _ in range(3)]
    assert all(r["points"] == 300 and r["rank"]["label"] == "Silver III" for r in runs)  # 350 -> 300, however often it is asked
    badges = results.public_profile(store, "zed", pid, after)["badges"]
    ends = [b for b in badges if b["kind"] == "season_end"]
    assert len(ends) == 1 and ends[0]["rank"] == "Gold II" and ends[0]["season"] == 1  # the badge keeps the rank before the reset
    assert [b["kind"] for b in badges].count("champion") == 1 and [b["kind"] for b in badges].count("best_draft") == 1
    assert [b["kind"] for b in badges].count("first_league") == 1 and [b["kind"] for b in badges].count("top_rank") == 1
    put_result(store, "ann", points=60, season=1, source="L2", finished_at="2027-02-25T01:00:00Z")
    nxt = results.my_rank(store, "ann", datetime(2027, 2, 10, tzinfo=timezone.utc))
    assert nxt["points"] == 360 and nxt["last_result"]["rank"]["before"]["points"] == 300


def test_a_season_with_a_league_still_running_does_not_end_or_reset():
    backend = InMemoryLeagueBackend()
    store = LeagueStore(backend)
    put_result(store, "ann", points=700, season=0)
    backend.tables.setdefault("sim_leagues", []).append({"id": "x", "ranked": True, "status": "playing", "opens_at": "2027-01-18T00:00:00Z"})
    late = datetime(2027, 2, 20, tzinfo=timezone.utc)
    assert results.my_rank(store, "ann", late)["points"] == 700 and not results.my_rank(store, "ann", late)["season"]["closed"]


def test_leaderboard_orders_by_points_then_titles_then_who_got_there_first_and_pages():
    store = LeagueStore(InMemoryLeagueBackend())
    put_result(store, "u1", points=500, finished_at="2027-02-03T01:00:00Z", source="A")
    put_result(store, "u2", points=500, finished_at="2027-02-02T01:00:00Z", source="B")  # same points, earlier
    put_result(store, "u3", points=500, finished_at="2027-02-04T01:00:00Z", source="C", result="champion")  # same points, a title: ahead
    put_result(store, "u4", points=900, finished_at="2027-02-05T01:00:00Z", source="D")
    for i in range(5, 12):
        put_result(store, f"u{i}", points=100 + i, source=f"E{i}")
    board = results.leaderboard(store, "u1", "season", 1, 5, NOW)
    assert [e["place"] for e in board["entries"]] == [1, 2, 3, 4, 5] and board["total"] == 11 and board["pages"] == 3
    order = [e["team_name"] for e in board["entries"]]
    assert order[:4] == ["u4 FC", "u3 FC", "u2 FC", "u1 FC"]
    p2 = results.leaderboard(store, "u1", "season", 2, 5, NOW)
    assert [e["place"] for e in p2["entries"]] == [6, 7, 8, 9, 10] and p2["page"] == 2
    assert results.leaderboard(store, "u1", "season", 99, 5, NOW)["page"] == 3
    assert board["you"]["place"] == 4 and board["you"]["is_you"] and [e["is_you"] for e in board["entries"]].count(True) == 1
    assert results.leaderboard(store, "u1", "season", 1, 500, NOW)["page_size"] == results.PAGE_MAX
    with pytest.raises(ValueError):
        results.leaderboard(store, "u1", "forever", 1, 5, NOW)


def test_leaderboard_is_capped_at_a_hundred_but_shows_you_wherever_you_are():
    store = LeagueStore(InMemoryLeagueBackend())
    for i in range(130):
        put_result(store, f"p{i:03d}", points=1000 - i, source=f"S{i}")
    board = results.leaderboard(store, "p125", "season", 2, 50, NOW)
    assert board["total"] == 100 and len(board["entries"]) == 50 and board["entries"][-1]["place"] == 100
    assert board["you"]["place"] == 126 and board["you"]["points"] == 875
    last = results.leaderboard(store, "p125", "season", 3, 50, NOW)
    assert last["page"] == 2


def test_all_time_uses_the_best_points_ever_reached_and_this_season_the_current_total():
    store = LeagueStore(InMemoryLeagueBackend())
    put_result(store, "u1", points=800, season=0, source="A", finished_at="2027-01-30T01:00:00Z")
    put_result(store, "u1", points=-300, season=1, source="B", finished_at="2027-02-22T01:00:00Z")  # 400 after the reset, then down to 100
    put_result(store, "u2", points=450, season=1, source="C", finished_at="2027-02-23T01:00:00Z")
    now = datetime(2027, 3, 1, tzinfo=timezone.utc)
    season = {e["team_name"]: e["points"] for e in results.leaderboard(store, "u1", "season", 1, 25, now)["entries"]}
    allt = {e["team_name"]: e["points"] for e in results.leaderboard(store, "u1", "all_time", 1, 25, now)["entries"]}
    assert season == {"u2 FC": 450, "u1 FC": 100} and allt == {"u1 FC": 800, "u2 FC": 450}
    assert results.leaderboard(store, "u1", "season", 1, 25, now)["season"]["number"] == 2


def test_another_kind_of_source_adds_to_the_total_but_not_to_league_counts_or_badges():
    store = LeagueStore(InMemoryLeagueBackend())
    put_result(store, "u1", points=120, source="L1", result="champion", draft_rank=1)
    put_result(store, "u1", points=30, source="2027-02-02", kind="daily", finished_at="2027-02-02T05:00:00Z", result="champion", draft_rank=1, league_name="Daily")
    assert store.add_result({"kind": "league", "source_key": "L1", "user_id": "u1", "season": 0, "finished_at": "x", "points": 5}) is False  # same source, same person
    mine = results.my_rank(store, "u1", LIVE)
    assert mine["points"] == 150 and mine["leagues_finished"] == 1 and mine["titles"] == 1
    prof = results.public_profile(store, "z", store.profile_of("u1")["public_id"], LIVE)
    assert prof["leagues_finished"] == 1 and prof["titles"] == 1
    assert [b["kind"] for b in prof["badges"]].count("champion") == 1 and all(b["league"] != "Daily" for b in prof["badges"] if b["kind"] in ("champion", "best_draft", "first_league"))


# ---------------------------------------------------------------- profile


def test_the_public_profile_has_the_listed_fields_and_nothing_that_identifies_the_account():
    store = LeagueStore(InMemoryLeagueBackend())
    put_result(store, "user-secret-1", points=250, result="semifinal", letter="B+", name="Neon Owls", draft_rank=1)
    put_result(store, "user-secret-1", points=100, source="L2", finished_at="2027-02-08T01:00:00Z", letter="A-", name="Neon Owls", result="champion")
    pid = store.profile_of("user-secret-1")["public_id"]
    prof = results.public_profile(store, "someone", pid, LIVE)
    assert prof["team_name"] == "Neon Owls" and prof["member_since"] == "2027-01" and prof["leagues_finished"] == 2 and prof["titles"] == 1
    assert prof["best_finish"] == {"result": "champion", "label": "Champion"} and prof["best_grade"] == "A-"
    assert prof["rank"]["points"] == 350 and prof["rank"]["label"] == "Silver III"
    assert {b["kind"] for b in prof["badges"]} >= {"first_league", "champion", "best_draft"}
    text = json.dumps(prof)
    assert "user-secret-1" not in text and not (set(keys_of(prof)) & FORBIDDEN_KEYS)
    assert results.public_profile(store, "someone", "not-a-real-id-1", LIVE) is None and results.public_profile(store, "someone", "x'; drop", LIVE) is None


def test_a_hidden_or_reported_name_shows_a_neutral_label_everywhere_but_to_its_owner():
    backend = InMemoryLeagueBackend()
    store, lid = new_league(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC"), backend=backend)
    for u in ("ann", "ben", "cat"):
        put_result(store, u, points=300 if u != "ben" else 200, source=lid, tid={"ann": "1", "ben": "2", "cat": "3"}[u], name=f"{u.title()} FC")
    core.run_pass(store, START, loader)  # starts it so the members have team ids
    pid = {u: store.profile_of(u)["public_id"] for u in ("ann", "ben", "cat")}
    store.set_member(lid, "ben", {"name_review": "hidden"})
    for scope in ("season", "all_time"):
        board = results.leaderboard(store, "ann", scope, 1, 25, NOW)
        names = {e["public_id"]: e["team_name"] for e in board["entries"]}
        assert names[pid["ben"]] == ranks.HIDDEN_NAME and names[pid["cat"]] == "Cat FC"
        own = results.leaderboard(store, "ben", scope, 1, 25, NOW)
        assert own["you"]["team_name"] == "Ben FC" and not own["you"]["name_hidden"]
    assert results.public_profile(store, "ann", pid["ben"], NOW)["team_name"] == ranks.HIDDEN_NAME
    assert results.public_profile(store, "ben", pid["ben"], NOW)["team_name"] == "Ben FC"
    # per-reporter hiding: only the person who reported sees the label
    assert core.report_name(store, lid, "ann", "3", "spam", START)["ok"]
    assert results.public_profile(store, "ann", pid["cat"], NOW)["team_name"] == ranks.HIDDEN_NAME
    assert results.public_profile(store, "ben", pid["cat"], NOW)["team_name"] == "Cat FC"
    assert [e["team_name"] for e in results.leaderboard(store, "ann", "season", 1, 25, NOW)["entries"]].count(ranks.HIDDEN_NAME) == 2


def test_a_name_that_no_longer_passes_the_filter_is_hidden_too(monkeypatch):
    store = LeagueStore(InMemoryLeagueBackend())
    put_result(store, "u1", points=100, name="Bad Name")
    put_result(store, "u2", points=90, name="Good Name", source="L2")
    monkeypatch.setattr(name_flags, "name_allowed", lambda n: n != "Bad Name")  # the filter moved into the shared name rule
    names = [e["team_name"] for e in results.leaderboard(store, "u2", "season", 1, 25, NOW)["entries"]]
    assert names == [ranks.HIDDEN_NAME, "Good Name"]


def test_anybody_who_sees_a_public_name_can_report_it_and_it_stays_hidden_for_them():
    backend = InMemoryLeagueBackend()
    store, lid = new_league(("ann", "Ann FC"), ("ben", "Ben FC"), backend=backend)
    core.run_pass(store, START, loader)
    put_result(store, "ben", points=100, source=lid, tid="2", name="Ben FC")
    pid = store.profile_of("ben")["public_id"]
    report = lambda who, reason="spam": results.report_profile_name(store, who, pid, reason, NOW)  # noqa: E731

    assert results.public_profile(store, "zed", pid, NOW)["report"] == {"already_reported": False}  # zed never shared a league with ben
    assert core.report_name(store, lid, "zed", "2", "spam", NOW)["reason"] == "not_member"  # the league itself stays members only
    assert report("zed")["ok"]
    seen = results.public_profile(store, "zed", pid, NOW)
    assert seen["team_name"] == ranks.HIDDEN_NAME and seen["report"]["already_reported"]
    assert results.public_profile(store, "ann", pid, NOW)["team_name"] == "Ben FC"

    # a later league under the same name is still hidden for the person who reported it
    put_result(store, "ben", points=10, source="LATER", tid="9", name="Ben FC", finished_at="2027-02-08T01:00:00Z")
    assert results.public_profile(store, "zed", pid, NOW)["team_name"] == ranks.HIDDEN_NAME

    assert report("ben")["reason"] in ("not_reportable", "league_not_found")  # your own name
    assert results.public_profile(store, "ben", pid, NOW)["report"] is None
    assert results.report_profile_name(store, "zed", "unknownunknown", "spam", NOW)["reason"] == "profile_not_found"
    with pytest.raises(ValueError):
        core.report_name(store, lid, "ann", "2", "nonsense", NOW)


def test_public_reports_by_enough_people_hide_the_name_for_everyone():
    store, lid = new_league(("ann", "Ann FC"), ("ben", "Ben FC"), backend=InMemoryLeagueBackend())
    core.run_pass(store, START, loader)
    put_result(store, "ben", points=100, source=lid, tid="2", name="Ben FC")
    pid = store.profile_of("ben")["public_id"]
    for who in ("p1", "p1", "p2"):  # the same person twice counts once
        assert results.report_profile_name(store, who, pid, "spam", NOW)["ok"]
    assert results.public_profile(store, "ann", pid, NOW)["team_name"] == "Ben FC"
    assert results.report_profile_name(store, "p3", pid, "spam", NOW)["ok"]
    assert results.public_profile(store, "ann", pid, NOW)["team_name"] == ranks.HIDDEN_NAME


# ------------------------------------------------------------------ routes


def test_routes_my_rank_leaderboard_profile_and_the_finished_league_home():
    backend = InMemoryLeagueBackend()
    store, lid = finished(("ann", "Ann FC"), ("ben", "Ben FC"), seed=918273645, backend=backend)
    clock = [NOW]
    client = make_client(backend, clock)
    mine = client.get("/v1/sim/leagues/rank", headers=hdr("ann")).json()
    assert mine["ok"] and mine["has_rank"] and mine["leagues_finished"] == 1 and len(mine["ladder"]) == 15
    assert mine["rank"]["label"] and mine["public_id"] and mine["place"]["all_time"] in (1, 2) and mine["last_result"]["grade"]["letter"]
    board = client.get("/v1/sim/leagues/leaderboard", params={"scope": "all_time", "page_size": 1}, headers=hdr("ben")).json()
    assert board["ok"] and board["total"] == 2 and len(board["entries"]) == 1 and board["you"]["is_you"] and board["pages"] == 2
    assert client.get("/v1/sim/leagues/leaderboard", params={"scope": "nope"}, headers=hdr("ben")).status_code == 422
    prof = client.get(f"/v1/sim/leagues/profile/{mine['public_id']}", headers=hdr("ben")).json()
    assert prof["ok"] and prof["profile"]["team_name"] == "Ann FC" and prof["profile"]["report"] == {"already_reported": False}
    assert client.post(f"/v1/sim/leagues/profile/{mine['public_id']}/report-name", json={"reason": "spam"}, headers=hdr("ben")).json()["ok"]
    assert client.post(f"/v1/sim/leagues/profile/{mine['public_id']}/report-name", json={"reason": "nope"}, headers=hdr("ben")).status_code == 422
    assert client.get("/v1/sim/leagues/profile/unknownunknown", headers=hdr("ben")).json()["reason"] == "profile_not_found"
    home = client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()
    assert home["result"]["ready"] and set(home["result"]) == {"ready", "grade", "points", "rank", "finish", "record"}
    assert set(home["result"]["points"]) == {"record", "playoffs", "draft", "total", "autopilot", "reason"}
    seen = {"mine": mine, "board": board, "prof": prof, "home": home["result"]}
    text = json.dumps(seen)
    assert not (set(keys_of(seen)) & FORBIDDEN_KEYS), set(keys_of(seen)) & FORBIDDEN_KEYS
    assert '"ann"' not in text and '"ben"' not in text and "918273645" not in text
    assert "user_id" not in text and "draft_rank" not in text and "starter_projection" not in text


def test_a_league_that_is_not_finalised_yet_has_no_result_not_an_error():
    backend = InMemoryLeagueBackend()
    store, lid = finished(("ann", "Ann FC"), ("ben", "Ben FC"), backend=backend)
    backend.tables["sim_rank_results"] = []
    client = make_client(backend, [NOW])
    assert client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()["result"] == {"ready": False}
    empty = client.get("/v1/sim/leagues/rank", headers=hdr("ann")).json()
    assert empty["ok"] and empty["has_rank"] is False and empty["rank"]["label"] == "Bronze III" and empty["place"] == {"season": None, "all_time": None}
    assert client.get("/v1/sim/leagues/leaderboard", headers=hdr("ann")).json()["entries"] == []


def test_missing_rank_tables_answer_plainly_and_the_league_page_and_worker_still_work():
    backend = InMemoryLeagueBackend(missing=RANK_TABLES)
    store, lid = finished(("ann", "Ann FC"), ("ben", "Ben FC"), backend=backend)
    assert store.get(lid)["status"] == "complete"  # the league played to the end without the rank tables
    client = make_client(backend, [NOW])
    for path in ("/v1/sim/leagues/rank", "/v1/sim/leagues/leaderboard", "/v1/sim/leagues/profile/abcdefghijkl"):
        out = client.get(path, headers=hdr("ann")).json()
        assert out["ok"] is False and out["reason"] == "sim_storage_unavailable" and "not available" in out["message"], (path, out)
    home = client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()
    assert home["ok"] and home["result"] is None
    swept = core.run_pass(store, NOW, loader)
    assert swept["ranks"]["ready"] is False and swept["errors"] == []


def test_rank_routes_are_not_mounted_with_the_flag_off():
    client = make_client(InMemoryLeagueBackend(), [NOW], enabled=False)
    for path in ("/v1/sim/leagues/rank", "/v1/sim/leagues/leaderboard", "/v1/sim/leagues/profile/abcdefghijkl"):
        assert client.get(path, headers=hdr("ann")).status_code == 404


def test_the_rank_files_have_no_em_dashes():
    from pathlib import Path

    for name in ("league_ranks.py", "league_results.py"):
        assert DASH not in (Path(results.__file__).parent / name).read_text()
