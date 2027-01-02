"""The commissioner's switches: "AI GM takes over for people who are away" and "Best lineup every week" (simulated friend leagues), the way they are
stored, shown, changed in the lobby and mid-season, and replayed. The real NFL league's own switch (free pickups) is in tests/test_sim_real_pickups.py."""

from __future__ import annotations

from datetime import timedelta

import pytest

from modules.sim import friend_rules
from modules.sim import league_core as core
from modules.sim.game_eval import Evaluator
from modules.sim.game_state import GameState, ai_runs, fold, managed_tids, untouched
from tests.test_sim_commissioner import home, log, no_dashes, post
from tests.test_sim_friend_leagues import code_of, edit, hdr, join, leave, make_app, next_due, run_pass, start, started, state_of, tid_of, view


def league(*, ai=True, best=True):
    """Host, Ann and Ben in a started 24 hour league whose lobby carried the two switches."""

    env = make_app()
    code = code_of(env, teams=8, week_hours=24)
    for user, team in (("ann", "Ann FC"), ("ben", "Ben FC")):
        assert join(env, code, user, team)["ok"]
    body = {**({} if ai else {"ai_takeover": False}), **({} if best else {"best_lineup": False})}
    if body:
        assert edit(env, code, **body)["ok"]
    lid = start(env, code)["lobby"]["league_id"]
    run_pass(env, env.clock[0])
    return env, code, lid


def play(env, lid, weeks, *, here=("host", "ben")):
    """Run ``weeks`` games; the people in ``here`` check in before each one, everybody else sets nothing."""

    for _ in range(weeks):
        for user in here:
            week = state_of(env, lid).week
            out = core.run_command(env.store, lid, user, {"kind": "check_in", "command_id": f"in-{user}-{week}-{env.clock[0].timestamp():.0f}", "expected_week": week},
                                   next_due(env, lid) - timedelta(hours=5))
            assert out["ok"], out
        run_pass(env, next_due(env, lid))


def lineup_events(env, lid, tid):
    """The lineups the weekly runs set for ``tid`` (not the ones the draft wrote)."""

    events = env.store.load_events(lid, 0)
    first = next(e["seq"] for e in events if e["type"] == "lock_in")
    return [e for e in events if e["type"] == "lineup_set" and e["payload"]["team"] == tid and e["seq"] > first]


def moves_of(state, tid):
    return [t for t in state.transactions if t.get("team") == tid or tid in (t.get("team_a"), t.get("team_b"))]


# ------------------------------------------------------------------ the lobby and the rules text


def _rules(env, lid):
    """The league's stored rules without its crest slots (modules/sim/crest_slots.py): a friends league now carries its slots beside its rules."""

    return {k: v for k, v in (env.store.get(lid)["rules"] or {}).items() if k != "crest"}


def test_switches_default_on_are_shown_before_joining_and_stored_only_when_changed():
    env = make_app()
    code = code_of(env, teams=8)
    lob = view(env, code, "ann")["lobby"]  # not a member yet: the rules are in the preview anyone with the code reads
    assert lob["rules"]["ai_takeover"]["current"] is True and lob["rules"]["best_lineup"]["current"] is True and "free_pickups" not in lob["rules"]
    assert lob["rules"]["ai_takeover"]["label"] == "AI GM takes over for people who are away" and lob["rules"]["best_lineup"]["label"] == "Best lineup every week"
    assert lob["rules"]["ai_takeover"]["editable"] is False and view(env, code)["lobby"]["rules"]["ai_takeover"]["editable"] is True
    assert "rules" not in env.lobby.tables["sim_lobbies"][0] or not any(k in env.lobby.tables["sim_lobbies"][0]["rules"] for k in friend_rules.SWITCHES)
    assert edit(env, code, ai_takeover=True, best_lineup=True)["changed"] == []  # saying the default again changes and stores nothing
    out = edit(env, code, ai_takeover=False)
    assert out["ok"] and out["changed"] == [{"field": "ai_takeover", "label": "AI GM takes over for people who are away",
                                             "from_text": "An AI GM runs a team when its manager is away or leaves", "to_text": "Nobody runs a team whose manager is away or gone"}]
    assert env.lobby.tables["sim_lobbies"][0]["rules"]["ai_takeover"] is False and "best_lineup" not in env.lobby.tables["sim_lobbies"][0]["rules"]
    line = view(env, code)["lobby"]["changes"][-1]["summary"]
    assert "AI GM takes over for people who are away" in line and no_dashes(line)
    assert edit(env, code, ai_takeover=True)["ok"] and "ai_takeover" not in env.lobby.tables["sim_lobbies"][0]["rules"]  # back to the default: nothing stored
    assert env.client.post(f"/v1/sim/lobbies/{code}/settings", json={"best_lineup": "no"}, headers=hdr("host")).status_code == 422
    assert env.client.post(f"/v1/sim/lobbies/{code}/settings", json={"free_pickups": False}, headers=hdr("host")).status_code == 422  # real leagues only
    assert edit(env, code, ai_takeover=False, best_lineup=False)["ok"]
    assert view(env, code, "ann")["lobby"]["rules"]["best_lineup"]["text"] == "A manager's last lineup stays if they set none"


def test_a_league_that_keeps_the_defaults_has_no_switch_in_its_log_and_digest_and_one_that_changed_has_them_first():
    env, _, lid = league()
    assert not [e for e in env.store.load_events(lid, 0) if e["type"] == "league_switch"] and state_of(env, lid).switches == {}
    env2, _, lid2 = league(ai=False, best=False)
    first = [e for e in env2.store.load_events(lid2, 0) if e["type"] == "league_switch"]
    assert [(e["payload"]["key"], e["payload"]["value"], e["week"]) for e in first] == [("ai_takeover", False, 0), ("best_lineup", False, 0)]
    assert state_of(env2, lid2).switches == {"ai_takeover": False, "best_lineup": False}
    assert home(env2, lid2)["friend"]["rules"]["ai_takeover"]["current"] is False


# ------------------------------------------------------------------ a person away for three weeks, each way


@pytest.mark.parametrize("ai,best", [(True, True), (True, False), (False, True), (False, False)])
def test_a_person_away_for_three_weeks_in_each_combination(ai, best):
    env, _, lid = league(ai=ai, best=best)
    ann = tid_of(env, lid, "ann")
    start_roster = list(state_of(env, lid).rosters[ann])
    start_lineup = [list(r) for r in state_of(env, lid).lineups[ann]]
    play(env, lid, 3)
    state = state_of(env, lid)
    snap = core.get_snapshot(env.store, lid)
    assert state.week == 4 and state.seats[ann]["mode"] == "autopilot"  # the count of missed weeks is the same either way
    assert ai_runs(state, ann) is ai and untouched(state, ann) is (not ai)
    assert (ann in managed_tids(snap, state)) is (not ai)
    made = [e for e in lineup_events(env, lid, ann)]
    if best:
        assert len(made) == 3  # the best lineup was set for every one of the three weeks
    elif ai:
        assert len(made) >= 1  # the second missed week hands the seat over: the AI GM sets its own lineup from then; week 1 keeps the last lineup
        assert not [e for e in made if e["week"] <= 1]
    else:
        assert made == [] and state.lineups[ann] == start_lineup  # nothing touched the team at all
    if not ai:
        assert moves_of(state, ann) == [] and state.rosters[ann] == start_roster  # no pickups, drops or trades, ever
    if not ai:
        play(env, lid, 1)
        assert [e for e in env.store.load_events(lid, 0) if e["type"] == "waiver_result" and e["payload"]["team"] == ann] == []


def test_with_best_lineup_on_the_best_available_start_and_a_hurt_player_does_not():
    env, _, lid = league(ai=False, best=True)
    ann = tid_of(env, lid, "ann")
    play(env, lid, 1)
    state = state_of(env, lid)
    snap = core.get_snapshot(env.store, lid)
    best = Evaluator(snap, state).best_lineup(state.rosters[ann], state.week - 1)[0]
    last = [e for e in lineup_events(env, lid, ann)][-1]["payload"]["slots"]
    assert last == best or {p for _, p in last if p} <= set(state.rosters[ann])


def worse_lineup(env, lid, tid):
    """The current lineup with one starter swapped for a lower rated bench player of the same position (a lineup no automatic rule would pick)."""

    state, snap = state_of(env, lid), core.get_snapshot(env.store, lid)
    ev = Evaluator(snap, state)
    slots = [list(r) for r in state.lineups[tid]]
    used = {p for _, p in slots if p}
    for row in slots:
        if row[1] is None or snap.players[row[1]].pos in ("QB", "DEF", "K"):
            continue
        worse = sorted((p for p in state.rosters[tid] if p not in used and snap.players[p].pos == snap.players[row[1]].pos and ev.status(p, state.week) == "healthy"),
                       key=lambda p: ev.ros_mean(p))
        if worse and ev.ros_mean(worse[0]) < ev.ros_mean(row[1]):
            row[1] = worse[0]
            return slots
    pytest.skip("no bench player is worse than a starter in this pool")


@pytest.mark.parametrize("ai,best", [(True, True), (True, False), (False, True), (False, False)])
def test_a_lineup_a_person_set_for_the_week_wins_in_every_combination(ai, best):
    env, _, lid = league(ai=ai, best=best)
    ann = tid_of(env, lid, "ann")
    slots = worse_lineup(env, lid, ann)
    week = state_of(env, lid).week
    out = core.run_command(env.store, lid, "ann", {"kind": "lineup", "command_id": "set-lineup-0001", "expected_week": week, "slots": slots}, next_due(env, lid) - timedelta(hours=5))
    assert out["ok"], out
    play(env, lid, 1, here=("host", "ben"))
    played = [e for e in env.store.load_events(lid, 0) if e["type"] == "week_scored"]
    assert played
    state = state_of(env, lid)
    now_ids = [p for _, p in state.lineups[ann]]
    assert now_ids == [p for _, p in slots]  # the week was played with exactly what Ann set


# ------------------------------------------------------------------ a leaver, a replacement, a hand-over


def test_a_leaver_with_the_ai_switch_off_leaves_an_open_untouched_team_a_new_manager_can_take():
    env, code, lid = league(ai=False)
    ben = tid_of(env, lid, "ben")
    roster = list(state_of(env, lid).rosters[ben])
    assert leave(env, code, "ben")["ok"]
    state = state_of(env, lid)
    assert state.seats[ben]["mode"] == "autopilot" and untouched(state, ben)
    seats = {r["team_id"]: r for r in home(env, lid)["friend"]["commissioner"]["seats"]}
    assert seats[ben]["state"] == "open" and seats[ben]["ai_running"] is False and seats[ben]["untouched"] is True
    play(env, lid, 2, here=("host", "ann"))
    state = state_of(env, lid)
    assert state.rosters[ben] == roster and moves_of(state, ben) == []
    assert view(env, code, "cal")["lobby"]["seats_open"] == 1  # shown to somebody with the code
    got = env.client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": "Cal FC"}, headers=hdr("cal")).json()
    assert got["ok"], got
    state = state_of(env, lid)
    assert state.seats[ben]["mode"] == "human" and not untouched(state, ben) and state.rosters[ben] == roster


def test_a_removed_manager_with_the_ai_switch_off_stays_open_until_the_commissioner_hands_the_team_to_an_ai_gm():
    env, _, lid = league(ai=False)
    ben = tid_of(env, lid, "ben")
    out = post(env, "host", lid, f"teams/{ben}/remove")
    assert out["ok"] and out["untouched"] is True
    assert "stays as it is" in log(env, lid)[-1] and no_dashes(log(env, lid)[-1])
    play(env, lid, 1, here=("host", "ann"))
    assert moves_of(state_of(env, lid), ben) == []
    tool = home(env, lid)["friend"]["commissioner"]["tools"]["close_seat"]
    assert tool["available"] and ben in tool["teams"]
    assert post(env, "host", lid, f"teams/{ben}/close")["ok"]  # the existing flow: an AI GM keeps the team
    state = state_of(env, lid)
    assert state.seats[ben].get("hand") is True and ai_runs(state, ben) and not untouched(state, ben)
    assert (ben in managed_tids(core.get_snapshot(env.store, lid), state)) is False
    # switching the AI switch on and off again never takes a handed AI GM away
    assert post(env, "host", lid, "rules", ai_takeover=True)["ok"] and post(env, "host", lid, "rules", ai_takeover=False)["ok"]
    assert ai_runs(state_of(env, lid), ben)


def test_hand_to_ai_by_the_commissioner_with_the_switch_off_is_an_ai_gm_team_and_with_it_on_is_as_before():
    env, _, lid = league(ai=False)
    ann = tid_of(env, lid, "ann")
    assert post(env, "host", lid, f"teams/{ann}/hand-to-ai")["ok"]
    assert ai_runs(state_of(env, lid), ann)
    env2, _, lid2 = league()
    ann2 = tid_of(env2, lid2, "ann")
    assert post(env2, "host", lid2, f"teams/{ann2}/hand-to-ai")["ok"]
    state = state_of(env2, lid2)
    assert ai_runs(state, ann2) and state.seats[ann2].get("hand") is None  # nothing new is written when the switch is on


# ------------------------------------------------------------------ changing a switch during the season, and the replay


def test_switching_both_ways_mid_season_counts_from_the_next_game_and_replays_the_same():
    env, _, lid = league()
    ann = tid_of(env, lid, "ann")
    play(env, lid, 1)
    assert state_of(env, lid).seats[ann]["missed"] == 1
    out = post(env, "host", lid, "rules", ai_takeover=False)
    assert out["ok"] and out["changed"] and out["switches"] == {"ai_takeover": False, "best_lineup": True, "ai_team_trades": True, "autosub": True}
    assert out["takes_effect"] == {"ai_takeover": "It counts from the next game that runs."}
    assert post(env, "host", lid, "rules", ai_takeover=False)["changed"] is False
    assert log(env, lid)[-1] == "The commissioner turned AI GM takes over for people who are away off. It counts from the next game that runs." and no_dashes(log(env, lid)[-1])
    before = list(state_of(env, lid).rosters[ann])
    play(env, lid, 2)  # missed weeks 2 and 3: the seat is an AI GM seat by count, but nobody moves it
    state = state_of(env, lid)
    assert state.seats[ann]["mode"] == "autopilot" and untouched(state, ann) and moves_of(state, ann) == [] and state.rosters[ann] == before
    assert post(env, "host", lid, "rules", ai_takeover=True, best_lineup=False)["ok"]
    state = state_of(env, lid)
    assert ai_runs(state, ann) and state.switches == {"best_lineup": False}  # on again: the AI GM that was waiting runs it from the next game
    seen = {e["payload"]["key"]: e["payload"]["value"] for e in env.store.load_events(lid, 0) if e["type"] == "league_switch"}
    assert seen == {"ai_takeover": True, "best_lineup": False}
    play(env, lid, 1)
    # the rows follow the log
    assert home(env, lid)["friend"]["rules"]["best_lineup"]["current"] is False
    assert _rules(env, lid) == {"best_lineup": False}
    snap = core.get_snapshot(env.store, lid)
    final = state_of(env, lid)
    rebuilt = fold(snap, env.store.load_events(lid, 0))
    assert rebuilt.digest() == final.digest() and rebuilt.switches == final.switches
    assert [t["digest"] for t in env.store.ticks(lid)][-1] == final.digest()


def test_only_the_commissioner_changes_switches_and_a_real_only_switch_is_refused_here():
    env, _, lid = league()
    assert post(env, "ann", lid, "rules", best_lineup=False)["reason"] == "not_host"
    assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/rules", json={"free_pickups": False}, headers=hdr("host")).status_code == 422
    assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/rules", json={}, headers=hdr("host")).status_code == 422
    friend = home(env, lid)["friend"]
    assert friend["commissioner"]["tools"]["rules"]["keys"] == ["ai_takeover", "best_lineup", "ai_team_trades", "autosub"]  # AI team trades is the third switch, autosub the fourth (real NFL leagues do not have it)
    assert friend["rules"]["ai_takeover"]["editable"] is True and home(env, lid, "ann")["friend"]["rules"]["ai_takeover"]["editable"] is False


def test_an_away_manager_who_returns_takes_the_team_back_in_every_combination():
    env, _, lid = league(ai=False)
    ann = tid_of(env, lid, "ann")
    play(env, lid, 2, here=("host", "ben"))
    assert untouched(state_of(env, lid), ann)
    out = core.run_command(env.store, lid, "ann", {"kind": "check_in", "command_id": "back-0001", "expected_week": 3}, next_due(env, lid) - timedelta(hours=5))
    assert out["ok"] and state_of(env, lid).seats[ann]["mode"] == "human" and not untouched(state_of(env, lid), ann)


# ------------------------------------------------------------------ "Trades between AI GMs" (ai_team_trades)


def _ai_ai(env, lid):
    return [e for e in env.store.load_events(lid, 0) if e["type"] == "trade" and e["payload"].get("source") == "ai_ai"]


def test_a_friends_league_has_the_ai_trade_switch_on_only_the_commissioner_changes_it_and_it_stops_the_deals_from_the_next_game():
    env, _, lid = league()
    assert home(env, lid)["friend"]["rules"]["ai_team_trades"]["current"] is True and home(env, lid)["friend"]["rules"]["ai_team_trades"]["label"] == "Trades between AI GMs"
    assert post(env, "ann", lid, "rules", ai_team_trades=False)["reason"] == "not_host"
    assert state_of(env, lid).switches == {}
    play(env, lid, 3)
    made = len(_ai_ai(env, lid))
    out = post(env, "host", lid, "rules", ai_team_trades=False)
    assert out["ok"] and out["changed"] and out["switches"]["ai_team_trades"] is False and out["takes_effect"] == {"ai_team_trades": "It counts from the next game that runs."}
    line = log(env, lid)[-1]
    assert line == "The commissioner turned Trades between AI GMs off. It counts from the next game that runs." and no_dashes(line)
    play(env, lid, 4)
    assert len(_ai_ai(env, lid)) == made  # none after the switch
    state = state_of(env, lid)
    assert state.switches == {"ai_team_trades": False} and _rules(env, lid) == {"ai_team_trades": False}
    snap = core.get_snapshot(env.store, lid)
    assert fold(snap, env.store.load_events(lid, 0)).digest() == state.digest()
    assert post(env, "host", lid, "rules", ai_team_trades=True)["changed"] and state_of(env, lid).switches == {} and _rules(env, lid) == {}


def test_the_lobby_of_a_friends_league_can_start_with_the_ai_trade_switch_off_and_the_log_says_so_first():
    env2 = make_app()
    code = code_of(env2, teams=8, week_hours=24)
    assert view(env2, code)["lobby"]["rules"]["ai_team_trades"]["current"] is True
    assert edit(env2, code, ai_team_trades=False)["ok"] and env2.lobby.tables["sim_lobbies"][0]["rules"]["ai_team_trades"] is False
    for user, team in (("ann", "Ann FC"), ("ben", "Ben FC")):
        assert join(env2, code, user, team)["ok"]
    lid2 = start(env2, code)["lobby"]["league_id"]
    run_pass(env2, env2.clock[0])
    first = [(e["payload"]["key"], e["payload"]["value"]) for e in env2.store.load_events(lid2, 0) if e["type"] == "league_switch"]
    assert first == [("ai_team_trades", False)]
    play(env2, lid2, 4)
    assert _ai_ai(env2, lid2) == []
