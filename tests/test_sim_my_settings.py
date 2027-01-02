"""My team settings: a person's own three choices for their seat in a friend league (AI runs my team while I am away, AI can trade my players,
fix my lineup before games). They live in the league log as ``seat_prefs`` events, only while something is off."""

from __future__ import annotations

import json
import secrets

import pytest

from modules.sim import friend_commissioner as fc
from modules.sim import game_engine as eng
from modules.sim import league_core as core
from modules.sim.game_state import Emitter, GameState, fold, managed_tids, no_ai_trades
from modules.sim.league_store import parse_time
from tests.test_sim_commissioner import cmd, due, free_tid, home, log, post, seat_map
from tests.test_sim_friend_leagues import code_of, hdr, join, leave, make_app, run_pass, start, started, state_of, tid_of

MINE = "/v1/sim/leagues/{}/commands"


def mine(env, user, lid, **keys):
    """One my_settings command, with a fresh command id."""

    week = state_of(env, lid).week
    env.n = getattr(env, "n", 0) + 1
    body = {"kind": "my_settings", "command_id": f"set{env.n:06d}x", "expected_week": week, **keys}
    return env.client.post(MINE.format(lid), json=body, headers=hdr(user)).json()


def game_caps(env, user, lid):
    return env.client.get(f"/v1/sim/leagues/{lid}/game", headers=hdr(user)).json()["capabilities"]


def next_week(env, lid):
    d = parse_time(env.store.get(lid)["next_due_at"])
    env.clock[0] = d
    got = run_pass(env, d)
    assert got["errors"] == [], got


def play_out(env, lid, limit=40):
    n = 0
    while env.store.get(lid)["status"] == "playing" and n < limit:
        next_week(env, lid)
        n += 1


def types(env, lid):
    return [e["type"] for e in env.store.load_events(lid, 0)]


def replay_equals(env, lid):
    snap = core.get_snapshot(env.store, lid)
    rebuilt = GameState(snap)
    fold(snap, env.store.load_events(lid, 0), rebuilt)
    assert rebuilt.digest() == state_of(env, lid).digest()


@pytest.fixture
def fixed_seed(monkeypatch):
    monkeypatch.setattr(secrets, "randbits", lambda n: 123456789)


# ------------------------------------------------------------------ defaults change nothing


def season(*, touch):
    """One whole season; returns the env, the league id and every event as (type, payload)."""

    env, code, lid = started()
    for user in ("host", "ann", "ben"):  # being here either way; the settings command at its defaults writes nothing more than a check-in does
        if touch:
            out = mine(env, user, lid, ai_cover=True, ai_trades=True, best_lineup=True)
            assert out["ok"] and out["changed"] == []
        else:
            assert cmd(env, user, lid)["ok"]
    play_out(env, lid)
    ev = [(e["type"], json.dumps(e["payload"], sort_keys=True)) for e in env.store.load_events(lid, 0)]
    return env, lid, ev


def test_a_league_nobody_changed_has_the_same_log_digest_and_answers_with_or_without_the_default_commands(fixed_seed):
    env_a, lid_a, ev_a = season(touch=False)
    env_b, lid_b, ev_b = season(touch=True)
    # the same season, event for event, apart from the ids that name the league
    assert len(ev_a) > 100 and ev_a == ev_b
    assert "seat_prefs" not in {t for t, _ in ev_b}
    assert state_of(env_a, lid_a).digest() == state_of(env_b, lid_b).digest()
    for seat in state_of(env_b, lid_b).seats.values():
        assert "prefs" not in seat
    assert "prefs" not in json.dumps(state_of(env_b, lid_b).to_dict()["seats"])


def test_the_own_seat_read_says_everything_is_on_by_default():
    env, code, lid = started()
    got = game_caps(env, "ann", lid)["my_settings"]
    assert got == {"ai_cover": {"on": True, "by_commissioner": False}, "ai_trades": {"on": True, "by_commissioner": False},
                   "best_lineup": {"on": True, "by_commissioner": False}, "autosub": {"on": True, "by_commissioner": False}, "ai_running": False}


# ------------------------------------------------------------------ the command


def test_a_choice_is_stored_as_an_event_and_only_non_defaults_are_kept():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    out = mine(env, "ann", lid, ai_trades=False)
    assert out["ok"] and out["changed"] == ["ai_trades"] and out["settings"]["ai_trades"]["on"] is False
    assert state_of(env, lid).seats[ann]["prefs"] == {"ai_trades": False}
    assert "prefs" not in state_of(env, lid).seats[tid_of(env, lid, "ben")]
    assert game_caps(env, "ann", lid)["my_settings"]["ai_trades"]["on"] is False
    # turning it back on leaves nothing behind
    assert mine(env, "ann", lid, ai_trades=True)["changed"] == ["ai_trades"]
    assert "prefs" not in state_of(env, lid).seats[ann]
    replay_equals(env, lid)


def test_a_double_tap_with_one_command_id_runs_once_and_a_repeat_value_writes_nothing():
    env, code, lid = started()
    body = {"kind": "my_settings", "command_id": "double-tap-1", "expected_week": 1, "best_lineup": False}
    first = env.client.post(MINE.format(lid), json=body, headers=hdr("ann")).json()
    second = env.client.post(MINE.format(lid), json=body, headers=hdr("ann")).json()
    assert first["ok"] and second["ok"] and second["duplicate"] is True
    assert types(env, lid).count("seat_prefs") == 1
    before = len(env.store.load_events(lid, 0))
    assert mine(env, "ann", lid, best_lineup=False)["changed"] == []
    assert len(env.store.load_events(lid, 0)) == before


def test_bad_input_is_refused_and_strangers_and_other_kinds_of_league_are_told_so():
    env, code, lid = started()
    week = state_of(env, lid).week
    for body in ({}, {"ai_cover": "no"}, {"ai_cover": 0}):
        r = env.client.post(MINE.format(lid), json={"kind": "my_settings", "command_id": "bad-input-1", "expected_week": week, **body}, headers=hdr("ann"))
        assert r.status_code == 422, body
    out = env.client.post(MINE.format(lid), json={"kind": "my_settings", "command_id": "stranger-1", "expected_week": week, "ai_cover": False}, headers=hdr("nobody")).json()
    assert out["ok"] is False
    assert types(env, lid).count("seat_prefs") == 0


def test_a_finished_league_says_so_in_plain_words():
    env, code, lid = started()
    play_out(env, lid)
    assert env.store.get(lid)["status"] == "complete"
    out = mine(env, "ann", lid, ai_cover=False)
    assert out["ok"] is False and out["reason"] == "season_over" and out["message"] == "The season is over, so these settings can no longer change."
    assert "—" not in out["message"]


def test_a_choice_counts_as_being_here_and_gives_the_seat_back_from_an_ai_gm():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    for _ in range(3):
        next_week(env, lid)
    assert state_of(env, lid).seats[ann]["mode"] == "autopilot"
    assert game_caps(env, "ann", lid)["my_settings"]["ai_running"] is True
    out = mine(env, "ann", lid, ai_trades=False)
    assert out["ok"] and state_of(env, lid).seats[ann]["mode"] == "human" and out["settings"]["ai_running"] is False


def test_the_missed_week_warning_follows_the_persons_own_choice():
    """Nobody takes the team over when its person switched the AI off, so the warning must not say one will."""

    for cover in (True, False):
        env, code, lid = started()
        if not cover:
            assert mine(env, "ann", lid, ai_cover=False)["ok"]
        next_week(env, lid)
        if not cover:  # the change itself counted as being here that week
            next_week(env, lid)
        assert game_caps(env, "ann", lid)["away"]["takeover"] is cover


def test_it_works_while_the_draft_is_on():
    # the command asks only for a league that is playing and a seat; the game state being "drafting" (a live draft room) changes nothing for it
    env, code, lid = started()
    state = state_of(env, lid).clone()
    state.status = "drafting"
    ann = tid_of(env, lid, "ann")
    em = Emitter(state, core.get_snapshot(env.store, lid))
    core._cmd_my_settings(em, em.snap, state, ann, 1, {"ai_cover": False})
    assert state.seats[ann]["prefs"] == {"ai_cover": False} and [e["type"] for e in em.events] == ["seat_prefs"]


def test_not_in_ranked_or_gauntlet_leagues():
    env, code, lid = started()
    env.store.set_league(lid, {"variant": "public"})
    out = mine(env, "ann", lid, ai_cover=False)
    assert out["ok"] is False and out["reason"] == "not_available"


# ------------------------------------------------------------------ cover off


def test_with_cover_off_nobody_moves_the_team_over_many_weeks_away():
    env, code, lid = started()
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    assert mine(env, "ann", lid, ai_cover=False, best_lineup=False)["ok"]
    roster, lineup = list(state_of(env, lid).rosters[ann]), state_of(env, lid).lineups[ann]
    for _ in range(8):
        next_week(env, lid)
        assert cmd(env, "ben", lid)["ok"]  # ben keeps showing up; ann never does
    state = state_of(env, lid)
    assert state.seats[ann]["mode"] == "autopilot" and state.seats[ben]["mode"] == "human"
    assert list(state.rosters[ann]) == roster and state.lineups[ann] == lineup
    ev = env.store.load_events(lid, 0)
    since = next(e["seq"] for e in ev if e["type"] == "seat_prefs")
    moved = [e for e in ev if e["seq"] > since and e["type"] in ("waiver_result", "drop", "cut", "trade", "lineup_set")
             and ann in (e["payload"].get("team"), e["payload"].get("team_a"), e["payload"].get("team_b"))]
    assert moved == []  # not one claim, drop, trade or lineup change for the seat after its person turned cover off
    assert ann in managed_tids(core.get_snapshot(env.store, lid), state)
    replay_equals(env, lid)


def test_without_the_choice_an_ai_gm_does_move_the_same_away_team():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    for _ in range(10):
        next_week(env, lid)
        cmd(env, "ben", lid)
    assert ann not in managed_tids(core.get_snapshot(env.store, lid), state_of(env, lid))
    assert state_of(env, lid).seats[ann]["mode"] == "autopilot"
    assert any(e["type"] in ("waiver_result", "trade", "drop") for e in env.store.load_events(lid, 0))  # the AI GMs of the league are busy


def test_coming_back_gives_the_seat_back_and_cover_on_again_resumes_from_the_next_game():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    mine(env, "ann", lid, ai_cover=False)
    for _ in range(3):
        next_week(env, lid)
    assert ann in managed_tids(core.get_snapshot(env.store, lid), state_of(env, lid))
    assert mine(env, "ann", lid, ai_cover=True)["ok"]  # being here again, and the choice is on
    assert state_of(env, lid).seats[ann]["mode"] == "human" and "prefs" not in state_of(env, lid).seats[ann]
    for _ in range(3):
        next_week(env, lid)
    assert state_of(env, lid).seats[ann]["mode"] == "autopilot"
    assert ann not in managed_tids(core.get_snapshot(env.store, lid), state_of(env, lid))
    replay_equals(env, lid)


# ------------------------------------------------------------------ trades off


def test_with_trades_off_a_covered_seat_never_trades_in_either_direction_while_claims_still_happen(monkeypatch):
    monkeypatch.setattr(secrets, "randbits", lambda n: 656247381085762037)  # one fixed league: in some leagues no AI team ever finds a trade
    env, code, lid = started()
    for _ in range(3):
        next_week(env, lid)  # some games played, so teams know their needs and standings
    snap = core.get_snapshot(env.store, lid)
    state0 = state_of(env, lid).clone()  # a copy: the cached state is shared
    seats = sorted(state0.seats)
    for tid in seats:  # every person is away: an AI GM covers every seat
        em = Emitter(state0, snap)
        em.emit(state0.week, "engine", "seat_set", tid=tid, mode="autopilot")
    seeds = [(i + 1) * 2654435761 * 4093 for i in range(60)]
    weeks = range(state0.week, 10)

    def trades_of(state_in):
        out = []
        for seed in seeds:
            for week in weeks:
                state = state_in.clone()
                state.week, state.status = week, "in_season"
                out += eng._ai_trade_phase(Emitter(state, snap), snap, state, seed, week)
        return out

    # Without the choice the AI does trade with covered seats, so the zero below means something. Leagues differ from run to run and in some of
    # them a few seeds only ever pair the same two teams, so more seeds are drawn until one team is in some of the trades but not in all of them.
    shy, base = None, []
    while shy is None and len(seeds) <= 960:
        base = trades_of(state0)
        involved = {tid: sum(1 for m in base if tid in (m["team_a"], m["team_b"])) for tid in seats}
        shy = max((t for t in seats if 0 < involved[t] < len(base)), key=involved.get, default=None)
        if shy is None:
            seeds += [(len(seeds) + i + 1) * 2654435761 * 4093 for i in range(len(seeds))]
    assert shy is not None
    em = Emitter(state0, snap)
    em.emit(state0.week, shy, "seat_prefs", tid=shy, set={"ai_trades": False})
    assert no_ai_trades(state0) == {shy}
    after = trades_of(state0)
    assert after and not any(shy in (m["team_a"], m["team_b"]) for m in after)  # others still trade among themselves


def test_trades_off_over_a_played_season_still_lets_the_ai_run_claims_and_lineups():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    assert mine(env, "ann", lid, ai_trades=False)["ok"]
    for _ in range(12):
        next_week(env, lid)
        cmd(env, "ben", lid)
    state = state_of(env, lid)
    assert state.seats[ann]["mode"] == "autopilot" and ann not in managed_tids(core.get_snapshot(env.store, lid), state)
    ev = env.store.load_events(lid, 0)
    assert not any(e["type"] == "trade" and ann in (e["payload"]["team_a"], e["payload"]["team_b"]) for e in ev)
    assert any(e["type"] == "lineup_set" and e["payload"].get("team") == ann and e["payload"].get("auto") for e in ev)  # the AI GM sets the lineup


def test_trades_off_has_no_effect_while_the_person_is_here_or_cover_is_off():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    mine(env, "ann", lid, ai_trades=False)
    assert no_ai_trades(state_of(env, lid)) == set()  # a person who plays their own team: nothing to exclude
    mine(env, "ann", lid, ai_cover=False)
    for _ in range(3):
        next_week(env, lid)
    assert no_ai_trades(state_of(env, lid)) == set()  # nobody runs the seat at all


# ------------------------------------------------------------------ lineup off


def test_with_lineup_off_the_last_lineup_stays_for_that_seat_only():
    env, code, lid = started()
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    mine(env, "ann", lid, best_lineup=False)
    for _ in range(4):
        next_week(env, lid)
    ev = env.store.load_events(lid, 0)
    after_pref = next(e["seq"] for e in ev if e["type"] == "seat_prefs")
    assert not [e for e in ev if e["seq"] > after_pref and e["type"] == "lineup_set" and e["payload"].get("team") == ann and e["payload"].get("auto") and e["actor"] == "engine"]
    assert [e for e in ev if e["seq"] > after_pref and e["type"] == "lineup_set" and e["payload"].get("team") == ben]  # ben still gets the best lineup


# ------------------------------------------------------------------ the commissioner wins


def test_the_commissioners_league_wide_switch_wins_and_the_choice_shows_as_off_by_the_commissioner():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    assert post(env, "host", lid, "rules", ai_takeover=False, best_lineup=False)["ok"]
    got = game_caps(env, "ann", lid)["my_settings"]
    assert got["ai_cover"] == {"on": False, "by_commissioner": True} and got["best_lineup"] == {"on": False, "by_commissioner": True}
    assert got["ai_trades"] == {"on": True, "by_commissioner": False}
    out = mine(env, "ann", lid, ai_cover=True)
    assert out["ok"] is False and out["reason"] == "commissioner_off" and "Commissioner" in out["message"]
    assert mine(env, "ann", lid, ai_trades=False)["ok"]  # the one without a league switch still works
    assert state_of(env, lid).seats[ann]["prefs"] == {"ai_trades": False}


def test_a_personal_off_stays_off_when_the_commissioner_switches_back_on():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    mine(env, "ann", lid, ai_cover=False)
    post(env, "host", lid, "rules", ai_takeover=False)
    post(env, "host", lid, "rules", ai_takeover=True)
    assert game_caps(env, "ann", lid)["my_settings"]["ai_cover"] == {"on": False, "by_commissioner": False}
    for _ in range(3):
        next_week(env, lid)
    assert ann in managed_tids(core.get_snapshot(env.store, lid), state_of(env, lid))


# ------------------------------------------------------------------ seats changing hands


def seat_prefs_of(env, lid, tid):
    return state_of(env, lid).seats[tid].get("prefs")


def test_the_choices_go_when_the_person_leaves_and_an_ai_gm_runs_the_seat_as_before():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    mine(env, "ann", lid, ai_cover=False, ai_trades=False, best_lineup=False)
    for _ in range(3):
        next_week(env, lid)  # away with cover off: autopilot, nobody moves the seat
    assert ann in managed_tids(core.get_snapshot(env.store, lid), state_of(env, lid))
    assert leave(env, code, "ann")["ok"]
    assert seat_prefs_of(env, lid, ann) is None
    assert ann not in managed_tids(core.get_snapshot(env.store, lid), state_of(env, lid))  # an AI GM runs it
    assert not seat_map(env, lid)[ann]["state"] == "open"
    replay_equals(env, lid)


def test_the_choices_go_when_the_commissioner_removes_or_hands_over_the_seat():
    env, code, lid = started()
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    mine(env, "ann", lid, ai_cover=False)
    mine(env, "ben", lid, ai_cover=False)
    assert post(env, "host", lid, f"teams/{ann}/remove")["ok"]
    assert post(env, "host", lid, f"teams/{ben}/hand-to-ai")["ok"]
    assert seat_prefs_of(env, lid, ann) is None and seat_prefs_of(env, lid, ben) is None
    assert ann not in managed_tids(core.get_snapshot(env.store, lid), state_of(env, lid))
    replay_equals(env, lid)


def test_a_new_manager_starts_from_the_defaults():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    mine(env, "ann", lid, ai_cover=False)
    assert post(env, "host", lid, f"teams/{ann}/remove")["ok"]
    post(env, "host", lid, f"teams/{ann}/open")
    assert join(env, code, "cat", "Cat FC")["ok"]
    assert tid_of(env, lid, "cat") == ann and seat_prefs_of(env, lid, ann) is None


def test_a_deleted_account_clears_the_choices_at_the_next_game(monkeypatch):
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    mine(env, "ann", lid, ai_cover=False)
    for _ in range(3):
        next_week(env, lid)
    assert seat_prefs_of(env, lid, ann)
    env.store.set_member(lid, "ann", {"status": "left"})  # the account went: the membership no longer holds the seat
    next_week(env, lid)
    assert seat_prefs_of(env, lid, ann) is None
    replay_equals(env, lid)


def test_an_away_person_with_cover_off_keeps_the_seat_and_it_is_not_listed_as_open():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    mine(env, "ann", lid, ai_cover=False)
    for _ in range(4):
        next_week(env, lid)
    seats = seat_map(env, lid)
    assert seats[ann]["state"] == "person" and seats[ann]["untouched"] is False  # the commissioner's list never shows a personal choice
    assert ann not in (env.store.get(lid).get("open_seats") or [])
    assert env.store.member(lid, "ann")["tid"] == ann


# ------------------------------------------------------------------ privacy


def test_other_people_never_see_a_choice_and_no_answer_names_an_account():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    mine(env, "ann", lid, ai_cover=False, ai_trades=False)
    for who in ("host", "ben"):
        caps = game_caps(env, who, lid)
        assert caps["my_settings"]["ai_cover"]["on"] is True
        text = json.dumps(home(env, lid, who)) + json.dumps(env.client.get(f"/v1/sim/leagues/{lid}/game", headers=hdr(who)).json())
        assert "prefs" not in text and "ai_trades" not in json.dumps(home(env, lid, who))
        assert seat_map(env, lid, who)[ann]["ai_running"] is not None
    out = mine(env, "ann", lid, best_lineup=False)
    assert "user_id" not in json.dumps(out) and '"ann"' not in json.dumps(out)
    # the events of a seat's choices are private to that seat in every history read
    from modules.sim.league_game_view import safe_events
    ev = env.store.load_events(lid, 0)
    assert any(e["type"] == "seat_prefs" for e in safe_events(ev, ann))
    assert not any(e["type"] == "seat_prefs" for e in safe_events(ev, tid_of(env, lid, "ben")))


def test_with_trades_off_the_covered_seats_still_make_claims_over_many_weeks():
    # every covered seat, not one: in some leagues one team has nobody worth claiming, with or without the choice
    env, code, lid = started()
    for _ in range(2):
        next_week(env, lid)
    snap = core.get_snapshot(env.store, lid)
    base = state_of(env, lid).clone()
    ann = tid_of(env, lid, "ann")
    for tid in sorted(base.seats):
        Emitter(base, snap).emit(base.week, "engine", "seat_set", tid=tid, mode="autopilot")
        Emitter(base, snap).emit(base.week, tid, "seat_prefs", tid=tid, set={"ai_trades": False})
    covered = set(base.seats)
    assert ann in covered and no_ai_trades(base) == covered
    claims = 0
    for seed in range(60):
        for week in range(base.week, 10):
            state = base.clone()
            state.week = week
            em = Emitter(state, snap)
            eng._week_moves(em, snap, state, (seed + 1) * 2654435761 * 4093, week, set(), True)
            claims += sum(1 for e in em.events if e["type"] == "waiver_result" and e["payload"]["team"] in covered and e["payload"]["ok"])
            assert not [e for e in em.events if e["type"] == "trade" and covered & {e["payload"]["team_a"], e["payload"]["team_b"]}]
    assert claims > 0
