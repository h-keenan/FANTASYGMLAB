"""A real NFL league is manual: nothing acts for a person except the draft, unless the commissioner turns a switch on.

The two switches that act by themselves ("AI GM takes over for people who are away" and "Best lineup every week") start OFF in a real league and ON in a
Fantasy Sim friends league. The default lives in one place (friend_rules.switch_default), so the log, the rules text, the settings answers and the
banner read the same value.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from modules.sim import friend_rules, real_data, real_league
from modules.sim import league_core as core
from modules.sim.game_state import GameState, ai_runs, best_lineup_for, fold, switch_on
from tests.real_week_support import SEASON, make_loader, replay, settle_at
from tests.test_real_league_create import T0, full_lobby, get, make_app, post, run_timer, tool

UTC = timezone.utc
MONDAY_EARLY = datetime(2025, 10, 13, 23, 15, tzinfo=UTC)
ACTS = ("ai_takeover", "best_lineup", "ai_team_trades")


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    core.clear_caches()
    monkeypatch.setenv("REAL_LEAGUES_ENABLED", "1")
    monkeypatch.delenv("SIM_FRIEND_SHARED_ENABLED", raising=False)
    monkeypatch.setattr(real_league, "SEASONS", (SEASON,))
    yield
    core.clear_caches()


def test_the_default_of_a_switch_depends_on_the_kind_of_league_and_is_asked_in_one_place():
    real = {"real_season": 2025, "variant": "private", "teams": 8}
    friends = {"variant": "private", "teams": 8, "settings": {"autosub_v": 1}}
    for key in ACTS:
        assert friend_rules.switch_default(real, key) is False and friend_rules.switches_of(real)[key] is False
        assert friend_rules.switch_default(friends, key) is True and friend_rules.switches_of(friends)[key] is True
    assert friend_rules.switch_default(real, "free_pickups") is True  # it only lets people add a free agent: it acts for nobody
    assert friend_rules.switch_default(friends, "autosub") is True
    assert {k: v["default"] for k, v in friend_rules.options(8, real=True)["switches"].items()} == {"ai_takeover": False, "best_lineup": False, "ai_team_trades": False, "autosub": True, "free_pickups": True}
    assert all(v["default"] is True for v in friend_rules.options(8)["switches"].values())  # what a friends league's lobby has always offered
    assert "switches" not in {k for k in friend_rules.stored(real)} and not any(k in friend_rules.stored(real) for k in ACTS)  # the default stores nothing
    assert friend_rules.stored({**real, "rules": {"best_lineup": True}})["best_lineup"] is True  # only a switch the commissioner turned on is stored


def test_a_fresh_real_league_starts_with_nothing_automatic_in_its_log_its_page_and_its_rules_text():
    env = make_app()
    code = full_lobby(env)
    lobby_view = get(env, code)["real_league"]
    assert all(("AI GM runs" not in v and "sets itself" not in v) for v in lobby_view["rules"].values() if isinstance(v, str))
    for k in ACTS:
        assert lobby_view["rules"][k]["current"] is False and lobby_view["rules"][k]["text"] == friend_rules.switch_text(k, False)
    lid = post(env, code, "start")["real_league"]["league_id"]
    assert run_timer(env, T0)[0] == 0
    snap = core.get_snapshot(env.store, lid)
    state = env.store.load_state(lid, snap)
    assert [switch_on(state, k, snap) for k in (*ACTS, "free_pickups")] == [False, False, False, True]
    assert state.switches == {"ai_takeover": False, "best_lineup": False, "ai_team_trades": False}  # written by the opening itself: the log is the only truth
    assert fold(snap, env.store.load_events(lid, 0), GameState(snap)).digest() == state.digest()
    page = env.client.get(f"/v1/sim/leagues/{lid}", headers={"Authorization": "host"}).json()
    shown = _find(page, "switches")
    assert shown and [shown[k]["current"] for k in (*ACTS, "free_pickups")] == [False, False, False, True] and [shown[k]["text"] for k in ACTS] == [friend_rules.switch_text(k, False) for k in ACTS]
    rules = " ".join(r["text"] for r in real_league.season_layout(8, 4)["rules"])
    assert "replaced by an AI GM" not in rules and "Nothing is done for you except the draft" in rules


def test_the_commissioner_can_turn_a_switch_on_in_the_lobby_and_after_the_start_and_the_log_keeps_it():
    env = make_app()
    code = full_lobby(env)
    out = post(env, code, "settings", "host", best_lineup=True)
    assert out["ok"], out
    assert {"best_lineup"} <= {c["field"] for c in out.get("changed", [])}
    lid = post(env, code, "start")["real_league"]["league_id"]
    assert run_timer(env, T0)[0] == 0
    snap = core.get_snapshot(env.store, lid)
    state = env.store.load_state(lid, snap)
    assert switch_on(state, "best_lineup", snap) is True and switch_on(state, "ai_takeover", snap) is False
    assert tool(env, "host", lid, "rules", ai_takeover=True)["ok"]
    assert switch_on(env.store.load_state(lid, snap), "ai_takeover", snap) is True
    assert tool(env, "host", lid, "rules", ai_takeover=False, best_lineup=False)["ok"]
    state = env.store.load_state(lid, snap)
    assert not switch_on(state, "ai_takeover", snap) and not switch_on(state, "best_lineup", snap)
    assert fold(snap, env.store.load_events(lid, 0), GameState(snap)).digest() == state.digest()


def test_a_friends_league_keeps_both_switches_on_and_writes_nothing_for_them():
    from tests.test_sim_friend_leagues import make_app as friends_app, started as friends_started

    env = friends_app()
    env, code, lid = friends_started(("ann", "Ann FC"), ("ben", "Ben FC"), env=env)
    snap = core.get_snapshot(env.store, lid)
    state = env.store.load_state(lid, snap)
    assert state.switches == {}  # the log a friends league always wrote: no switch event at all
    assert switch_on(state, "ai_takeover", snap) and switch_on(state, "best_lineup", snap)


def _find(node, key):
    if isinstance(node, dict):
        if isinstance(node.get(key), dict):
            return node[key]
        for v in node.values():
            got = _find(v, key)
            if got:
                return got
    return None


def _events_for(store, lid, tid, after_seq):
    types = ("lineup_set", "waiver_claim", "waiver_result", "drop", "cut", "slot_move", "trade")
    return [e for e in store.load_events(lid, 0) if e["seq"] > after_seq and e["type"] in types and tid in (str((e.get("payload") or {}).get("team")), str((e.get("payload") or {}).get("tid")))]


def test_a_person_who_sets_nothing_for_four_weeks_is_never_replaced_and_nothing_is_set_for_them():
    store, lid, source, clock, _ = replay(weeks=range(1, 2))
    snap = core.get_snapshot(store, lid)
    mark = store.load_state(lid, snap).seq  # week 1 is open: everything after this is the season
    for week in range(2, 6):  # weeks 2 to 5 settle: week 6 is open
        clock.now = settle_at(source, week)
        out = core.run_pass(store, clock.now, make_loader(source), real_on=True, real_source=source)
        assert out["errors"] == []
    state = store.load_state(lid, snap)
    assert state.week >= 6
    for tid, seat in state.seats.items():
        assert not ai_runs(state, tid), (tid, seat)
        assert not _events_for(store, lid, tid, mark), (tid, _events_for(store, lid, tid, mark)[:3])  # not a lineup, claim, drop or move: the score is what was set
    assert not best_lineup_for(state, "1")


def test_an_empty_slot_stays_empty_through_the_pre_kickoff_check_and_the_next_week_unless_best_lineup_is_on():
    sunday = datetime(2025, 10, 12, 17, 0, tzinfo=UTC)

    def play(rules):
        store, lid, source, clock, _ = replay(weeks=range(1, 6), rules=rules)
        real_data.save_games(store.b, source.games(SEASON))
        snap = core.get_snapshot(store, lid)
        state = store.load_state(lid, snap)
        wr = next(p for p in state.rosters["1"] if snap.players[p].nfl_team == "JAX" and snap.players[p].pos == "WR")
        assert core.run_command(store, lid, "ann", {"kind": "cut", "command_id": "cut-wr-000001", "expected_week": 6, "player": wr}, sunday - timedelta(hours=5))["ok"]
        clock.now = sunday - timedelta(minutes=5)  # inside the ten minutes before the 1pm games
        assert core.run_pass(store, clock.now, make_loader(source), real_on=True, real_source=source)["errors"] == []
        return store, lid, snap, source, clock

    store, lid, snap, source, clock = play(None)
    assert None in [p for s, p in store.load_state(lid, snap).lineups["1"] if s == "WR"]  # off by default: the slot the person emptied stays empty
    clock.now = settle_at(source, 6)
    assert core.run_pass(store, clock.now, make_loader(source), real_on=True, real_source=source)["errors"] == []
    week7 = store.load_state(lid, snap)
    assert week7.week == 7 and None in [p for s, p in week7.lineups["1"] if s == "WR"]  # and the next week does not fill it either
    assert not [e for e in store.load_events(lid, 0) if e["type"] == "lineup_set" and e["week"] >= 6 and (e.get("payload") or {}).get("team") == "1"]

    store, lid, snap, source, clock = play({"best_lineup": True})
    assert None not in [p for s, p in store.load_state(lid, snap).lineups["1"] if s == "WR"]  # on: the commissioner asked for it


def test_a_lineup_set_by_hand_wins_over_best_lineup_even_when_it_is_on():
    store, lid, source, clock, _ = replay(weeks=range(1, 6), rules={"best_lineup": True})
    snap = core.get_snapshot(store, lid)
    state = store.load_state(lid, snap)
    slots = [list(r) for r in state.lineups["1"]]
    bench = [p for p in state.rosters["1"] if p not in {q for _, q in slots if q}]
    assert bench
    pos_of = lambda pid: snap.players[pid].pos  # noqa: E731
    swap = next(((i, b) for i, (s, q) in enumerate(slots) if q for b in bench if pos_of(b) == pos_of(q) and s not in ("FLEX", "SUPERFLEX")), None)
    assert swap is not None
    slots[swap[0]][1] = swap[1]
    done = core.run_command(store, lid, "ann", {"kind": "lineup", "command_id": "lineup-hand-01", "expected_week": 6, "slots": slots}, MONDAY_EARLY - timedelta(days=2))
    assert done["ok"], done
    clock.now = MONDAY_EARLY - timedelta(minutes=5)
    assert core.run_pass(store, clock.now, make_loader(source), real_on=True, real_source=source)["errors"] == []
    kept = {p for _, p in store.load_state(lid, snap).lineups["1"]}
    assert swap[1] in kept


def _real_ai_ai_trades(store, lid):
    return [e for e in store.load_events(lid, 0) if e["type"] == "trade" and (e.get("payload") or {}).get("source") == "ai_ai"]


def test_in_a_real_league_the_ai_teams_do_not_trade_each_other_unless_the_commissioner_turns_it_on_and_claims_go_on():
    store, lid, _, _, _ = replay(weeks=range(1, 9))
    snap = core.get_snapshot(store, lid)
    state = store.load_state(lid, snap)
    assert switch_on(state, "ai_team_trades", snap) is False and state.switches["ai_team_trades"] is False
    assert _real_ai_ai_trades(store, lid) == []
    assert [e for e in store.load_events(lid, 0) if e["type"] == "waiver_result" and e["payload"].get("ok")], "AI teams still make their own waiver claims"
    assert fold(snap, store.load_events(lid, 0), GameState(snap)).digest() == state.digest()
    store2, lid2, _, _, _ = replay(weeks=range(1, 9), rules={"ai_team_trades": True})
    state2 = store2.load_state(lid2, core.get_snapshot(store2, lid2))
    assert "ai_team_trades" not in state2.switches  # on is the log's meaning of an unwritten switch
    assert _real_ai_ai_trades(store2, lid2), "with the switch on, AI teams trade each other as in a simulated league"


def test_only_the_commissioner_changes_the_ai_trade_switch_of_a_real_league():
    env = make_app()
    code = full_lobby(env)
    lid = post(env, code, "start")["real_league"]["league_id"]
    assert run_timer(env, T0)[0] == 0
    assert tool(env, "ann", lid, "rules", ai_team_trades=True)["reason"] == "not_host"
    snap = core.get_snapshot(env.store, lid)
    assert switch_on(env.store.load_state(lid, snap), "ai_team_trades", snap) is False
    out = tool(env, "host", lid, "rules", ai_team_trades=True)
    assert out["ok"] and out["changed"] and out["switches"]["ai_team_trades"] is True
    state = env.store.load_state(lid, snap)
    assert switch_on(state, "ai_team_trades", snap) is True and fold(snap, env.store.load_events(lid, 0), GameState(snap)).digest() == state.digest()
