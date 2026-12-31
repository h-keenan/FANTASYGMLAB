"""A league on real NFL players has no projection, grade, ADP value or steal / reach anywhere: the draft room, hot and cold, the injury report."""

from __future__ import annotations

import json

from modules.sim import live_draft_view, real_week
from tests import test_sim_live_draft as live
from tests.test_sim_real_league_game_view import _fresh, get, real_env, tid  # noqa: F401 (the autouse fixture: the flag and the season)

MODEL_KEYS = {"projection", "grade", "grade_range", "grade_uncertain", "adp", "value_over_adp", "floor", "ceiling", "ros_mean"}


def keys(node):
    if isinstance(node, dict):
        for k, v in node.items():
            yield k, v
            yield from keys(v)
    elif isinstance(node, list):
        for v in node:
            yield from keys(v)


def test_a_real_draft_room_sends_no_model_number_and_says_so_once(monkeypatch):
    env, lid, users = live.draft_league(people=8, teams=8)
    live.at(env, live.GO)
    plain = live.get(env, "host", lid)
    assert "caps" not in plain and any(k in MODEL_KEYS for k, _ in keys(plain))  # a simulated friends league is untouched
    for p in plain["picks"]:
        assert "value_over_adp" in p
    monkeypatch.setattr(live_draft_view, "is_real", lambda league: True)
    for _ in range(3):
        live.human_pick(env, lid, users, _ + 1)
    room = live.get(env, "host", lid)
    assert room["caps"] == {"real": True, "projections": False, "grades": False}
    assert not {k for k, _ in keys(room)} & MODEL_KEYS, {k for k, _ in keys(room)} & MODEL_KEYS
    assert room["picks"] and all("value_over_adp" not in p for p in room["picks"])
    assert all(isinstance(i["overall_rank"], int) for i in room["best"]["items"])
    assert [i["overall_rank"] for i in room["best"]["items"]] == sorted(i["overall_rank"] for i in room["best"]["items"])
    poll = live.get(env, "host", lid, "/poll")
    assert not {k for k, _ in keys(poll)} & MODEL_KEYS


def test_the_home_injury_report_is_the_lineups_own_list(monkeypatch):
    env, _, lid = real_env()
    mine = tid(env, lid, "ann")
    snap = real_week.core.get_snapshot(env.store, lid)
    state = env.store.load_state(lid, snap)
    target = state.lineups[mine][0][1]
    real = real_week._nfl_status
    monkeypatch.setattr(real_week, "_nfl_status", lambda s, pid: "Doubtful" if pid == target else real(s, pid))
    home = get(env, lid, "ann", "/home")
    lineup = get(env, lid, "ann", "/lineup")
    listed = [(i["player"]["id"], i["player"]["nfl_status"], i["starting"]) for i in home["injuries"]]
    assert listed == [(target, "Doubtful", True)]
    shown = [s["player"] for s in lineup["slots"] if s["player"] and s["player"]["id"] == target]
    assert shown and shown[0]["nfl_status"] == "Doubtful"
    assert "projection" not in json.dumps(home["injuries"]) or home["injuries"][0]["note"] == "Listed doubtful this week."


def test_hot_and_cold_compare_a_player_with_his_own_season_average():
    class Raw:
        def __init__(self, games):
            self.g = games

        def games_played(self, pid):
            return self.g[pid]

        def last_points(self, pid):
            return self.g[pid][-1]

    raw = Raw({"a": [10.0, 10.0, 20.0], "b": [10.0, 10.0, 2.0], "c": [30.0], "d": [10.0, 11.0, 12.0]})
    mine = [{"player": {"id": p}} for p in "abcd"]
    got = real_week.season_trends({"wire": []}, raw, mine)
    assert [t["player"]["id"] for t in got["hot"]] == ["a"] and got["hot"][0]["delta"] == 10.0 and got["hot"][0]["avg"] == 10.0
    assert [t["player"]["id"] for t in got["cold"]] == ["b"] and got["cold"][0]["delta"] == -8.0
    assert all(t["basis"] == "season_average" for t in got["hot"] + got["cold"])  # c has one game: no average yet, so he is left out


def test_the_season_review_and_wrapped_have_no_steal_reach_boom_bust_or_projection_line():
    from tests.test_sim_real_league_game_view import settle

    env, _, lid = real_env()
    for week in range(1, 18):
        if env.store.get(lid)["status"] == "complete":
            break
        settle(env, lid, week)
    result = get(env, lid, "ann", "/result")["result"]
    assert not {a["key"] for a in result["review"]["awards"]} & {"best_pick", "worst_pick", "boom", "bust"}
    assert "best_pick" not in result["draft"] and "worst_pick" not in result["draft"]
    cards = get(env, lid, "ann", "/wrapped")["wrapped"]["cards"]
    assert "consistency" not in {c["id"] for c in cards}
    assert not [c for c in cards if "projection" in str(c.get("sub") or "")]


def test_a_real_leagues_settings_in_words_have_no_week_length():
    from modules.sim import friend_league
    from modules.sim.league_store import InMemoryLeagueBackend, LeagueStore

    base = {"id": "L1", "cadence_hours": 24, "host_user_id": "h", "status": "playing", "settings": {}, "rules": {}, "variant": "private", "teams": 8}
    store = LeagueStore(InMemoryLeagueBackend())
    plain = friend_league.league_extras(base, [], "h", store)["settings"]
    real = friend_league.league_extras({**base, "real_season": 2025}, [], "h", store)["settings"]
    assert "24-hour weeks" in plain["headline"]
    assert "hour" not in real["headline"] and "NFL weeks" in real["headline"]
    assert "week_hours" not in {i["key"] for i in real["items"]} and "week_hours" not in real["current"]


def test_home_to_do_counts_the_offers_waiting_for_this_person():
    from datetime import timedelta

    from modules.sim import league_core as core
    from modules.sim.league_store import InMemoryLeagueBackend
    from tests.test_real_league_create import hdr
    from tests.test_sim_real_league_game_view import week_cal

    env, _, lid = real_env(backend=InMemoryLeagueBackend(trades=True))
    cal = week_cal(env, 1)
    snap = core.get_snapshot(env.store, lid)
    state = env.store.load_state(lid, snap)
    ann, ben = tid(env, lid, "ann"), tid(env, lid, "ben")
    late = lambda t: max((p for p in state.rosters[t] if snap.players[p].pos not in ("K", "DEF") and snap.players[p].nfl_team in cal.kickoffs), key=lambda p: cal.kickoffs[snap.players[p].nfl_team])
    env.clock[0] = cal.first_kickoff - timedelta(days=1)
    made = env.client.post(f"/v1/sim/leagues/{lid}/trades/offer", json={"command_id": "offer-0001", "expected_week": 1, "partner": ben, "give": [late(ann)], "get": [late(ben)]}, headers=hdr("ann")).json()
    assert made["ok"], made
    offers = lambda user: next(c for c in get(env, lid, user, "/home")["checklist"] if c["id"] == "offers")
    assert offers("ben")["done"] is False and offers("ben")["detail"] == "1 offer waiting for you."
    assert offers("ann")["done"] is True  # the one who made it has nothing to answer
