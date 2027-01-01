"""Untouchable players in a friend league: a person marks players on their own team; nobody may cut them, drop them, or ask for or offer them."""

from __future__ import annotations

import json

from modules.sim import game_engine as eng
from modules.sim import league_core as core
from modules.sim.game_state import Emitter, GameState, fold, marks_of, untouchable
from modules.sim.game_ai import TradeDesk
from tests.test_sim_commissioner import cmd, post
from tests.test_sim_friend_leagues import hdr, join, leave, started, state_of, tid_of
from tests.test_sim_friend_trades import league, offer, pids, tpost
from tests.test_sim_my_settings import game_caps, mine, next_week, replay_equals, seat_prefs_of, types

URL = "/v1/sim/leagues/{}/commands"


def mark(env, user, lid, pid, on=True):
    week = state_of(env, lid).week
    env.n = getattr(env, "n", 0) + 1
    body = {"kind": "untouchable", "command_id": f"unt{env.n:06d}x", "expected_week": week, "player": pid, "on": on}
    return env.client.post(URL.format(lid), json=body, headers=hdr(user)).json()


def roster(env, lid, user):
    return list(state_of(env, lid).rosters[tid_of(env, lid, user)])


# ----------------------------------------------------------------------------- the mark


def test_a_mark_is_public_stored_on_the_seat_and_comes_off_the_block():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    pid = roster(env, lid, "ann")[0]
    assert "untouchable" not in game_caps(env, "ben", lid)  # nobody marked anything: the answer is as before
    assert cmd(env, "ann", lid, "block", asset_id=pid, on=True)["ok"] and pid in state_of(env, lid).block
    out = mark(env, "ann", lid, pid)
    assert out["ok"] and out["changed"] is True and out["untouchable"] == [pid]
    assert pid not in state_of(env, lid).block
    assert state_of(env, lid).seats[ann]["untouchable"] == [pid]
    for who in ("ann", "ben", "host"):
        assert game_caps(env, who, lid)["untouchable"] == [pid]
    assert game_caps(env, "ann", lid)["my_settings"]["untouchable"] == [pid]
    assert "untouchable" not in game_caps(env, "ben", lid)["my_settings"]
    blocked = cmd(env, "ann", lid, "block", asset_id=pid, on=True, looking_for="WR")
    assert blocked["ok"] is False and blocked["message"].endswith("Take Untouchable off first.")
    assert mark(env, "ann", lid, pid)["changed"] is False  # a second tap writes nothing
    assert mark(env, "ann", lid, pid, on=False)["untouchable"] == []
    assert "untouchable" not in state_of(env, lid).seats[ann]
    replay_equals(env, lid)


def test_only_your_own_players_can_be_marked():
    env, code, lid = started()
    theirs = roster(env, lid, "ben")[0]
    out = mark(env, "ann", lid, theirs)
    assert out["ok"] is False and out["reason"] == "not_your_player"
    assert types(env, lid).count("seat_prefs") == 0


def test_the_owner_cannot_cut_him_or_name_him_as_a_claim_drop():
    env, code, lid = started()
    pid = roster(env, lid, "ann")[0]
    mark(env, "ann", lid, pid)
    cut = cmd(env, "ann", lid, "cut", player=pid)
    assert cut["ok"] is False and cut["message"] == "Take Untouchable off first."
    snap = core.get_snapshot(env.store, lid)
    free = next(p for p in snap.pids if p not in state_of(env, lid).owner_map() and not state_of(env, lid).no_team(p))
    claim = cmd(env, "ann", lid, "claim", add=free, drop=pid)
    assert claim["ok"] is False and claim["message"] == "Take Untouchable off first."
    assert pid in roster(env, lid, "ann")
    mark(env, "ann", lid, pid, on=False)
    assert cmd(env, "ann", lid, "cut", player=pid)["ok"]


def test_a_player_who_leaves_the_roster_any_way_loses_the_mark():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    a, b, c = roster(env, lid, "ann")[:3]
    for p in (a, b, c):
        mark(env, "ann", lid, p)
    state = state_of(env, lid).clone()
    snap = core.get_snapshot(env.store, lid)
    em = Emitter(state, snap)
    em.emit(state.week, "commissioner", "cut", team=ann, pid=a, reason="cut")
    assert state.seats[ann]["untouchable"] == sorted([b, c])
    other = roster(env, lid, "ben")[0]
    em.emit(state.week, "engine", "trade", team_a=ann, team_b=tid_of(env, lid, "ben"), give=[b], get=[other], key="", source="people")
    assert state.seats[ann]["untouchable"] == [c]
    em.emit(state.week, "engine", "cut", team=ann, pid=c, reason="cut")
    assert "untouchable" not in state.seats[ann]


def test_the_marks_go_when_the_seat_changes_hands():
    env, code, lid = started()
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    mark(env, "ann", lid, roster(env, lid, "ann")[0])
    mark(env, "ben", lid, roster(env, lid, "ben")[0])
    assert leave(env, code, "ann")["ok"]
    assert post(env, "host", lid, f"teams/{ben}/remove")["ok"]
    assert "untouchable" not in state_of(env, lid).seats[ann] and "untouchable" not in state_of(env, lid).seats[ben]
    assert "untouchable" not in game_caps(env, "host", lid)
    replay_equals(env, lid)


def test_not_in_other_leagues_and_not_after_the_season():
    env, code, lid = started()
    pid = roster(env, lid, "ann")[0]
    env.store.set_league(lid, {"variant": "public"})
    assert mark(env, "ann", lid, pid)["reason"] == "not_available"
    env.store.set_league(lid, {"variant": "private"})
    from tests.test_sim_my_settings import play_out
    play_out(env, lid)
    assert mark(env, "ann", lid, pid)["reason"] == "season_over"


# ----------------------------------------------------------------------------- the engine


def covered(env, lid, snap):
    """The league's cached state, copied, with every seat on autopilot (every person is away)."""

    state = state_of(env, lid).clone()
    for tid in sorted(state.seats):
        Emitter(state, snap).emit(state.week, "engine", "seat_set", tid=tid, mode="autopilot")
    return state


def test_an_away_seat_with_marked_players_never_loses_them_over_many_seeds_and_weeks():
    env, code, lid = started()
    for _ in range(2):
        next_week(env, lid)
    snap = core.get_snapshot(env.store, lid)
    base = covered(env, lid, snap)
    ann = tid_of(env, lid, "ann")
    marked = sorted(base.rosters[ann])[:4]
    Emitter(base, snap).emit(base.week, ann, "seat_prefs", tid=ann, untouchable={"add": marked, "remove": []})
    assert marks_of(base, ann) == tuple(sorted(marked))
    limit = snap.settings.roster_limit
    claims = 0
    for seed in range(40):
        for week in range(base.week, 10):
            state = base.clone()
            state.week = week
            em = Emitter(state, snap)
            eng._week_moves(em, snap, state, seed * 7919 + 13, week, set(), True)
            assert set(marked) <= set(state.holdings(ann)) and len(state.rosters[ann]) <= limit
            claims += sum(1 for e in em.events if e["type"] == "waiver_result" and e["payload"]["team"] == ann and e["payload"]["ok"])
            assert not [e for e in em.events if e["type"] == "trade" and ann in (e["payload"]["team_a"], e["payload"]["team_b"]) and set(marked) & set(e["payload"]["give"] + e["payload"]["get"])]
            assert not [e for e in em.events if e["type"] in ("cut", "drop") and e["payload"].get("pid") in marked]
            assert not [e for e in em.events if e["type"] == "waiver_result" and e["payload"].get("drop") in marked]


def test_a_roster_with_every_player_marked_stays_legal_and_nothing_crashes():
    env, code, lid = started()
    for _ in range(2):
        next_week(env, lid)
    snap = core.get_snapshot(env.store, lid)
    base = covered(env, lid, snap)
    limit = snap.settings.roster_limit
    for who in ("ann", "ben"):
        tid = tid_of(env, lid, who)
        Emitter(base, snap).emit(base.week, tid, "seat_prefs", tid=tid, untouchable={"add": list(base.holdings(tid)), "remove": []})
    before = {t: sorted(base.holdings(t)) for t in (tid_of(env, lid, "ann"), tid_of(env, lid, "ben"))}
    for seed in range(25):
        for week in range(base.week, 10):
            state = base.clone()
            state.week = week
            em = Emitter(state, snap)
            eng._week_moves(em, snap, state, seed * 104729 + 7, week, set(), True)
            for t, held in before.items():
                assert set(held) <= set(state.holdings(t)) and len(state.rosters[t]) <= max(limit, len(base.rosters[t]))


def test_a_marked_player_is_in_no_ai_offer_or_search_in_either_direction():
    env, code, lid = started()
    for _ in range(2):
        next_week(env, lid)
    snap = core.get_snapshot(env.store, lid)
    base = covered(env, lid, snap)
    ann = tid_of(env, lid, "ann")
    marked = sorted(base.rosters[ann])[:6]
    Emitter(base, snap).emit(base.week, ann, "seat_prefs", tid=ann, untouchable={"add": marked, "remove": []})
    from modules.sim.game_eval import Evaluator
    desk = TradeDesk(Evaluator(snap, base), 1, base.week)
    assert not set(marked) & set(desk.tradable(ann))
    others = [t for t in snap.tids if t != ann]
    for proposer in [ann, *others[:3]]:
        found = desk.find_deal(proposer, [t for t in snap.tids if t != proposer])
        if found:
            assert not set(marked) & set(found[1] + found[2])


# ----------------------------------------------------------------------------- offers


def test_asking_for_a_marked_player_or_offering_one_is_refused_in_plain_words():
    env, code, lid = league()
    mine_p = pids(env, lid, "ann")[0]
    his = pids(env, lid, "ben")[0]
    mark(env, "ben", lid, his)
    asked = offer(env, lid, "ann", "ben", give=[mine_p], get=[his])
    snap = core.get_snapshot(env.store, lid)
    assert asked["ok"] is False and asked["message"] == f"{snap.players[his].name} is untouchable."
    mark(env, "ann", lid, mine_p)
    own = offer(env, lid, "ann", "ben", give=[mine_p], get=[pids(env, lid, "ben", 2)[1]])
    assert own["ok"] is False and own["message"] == "Take Untouchable off first."
    mark(env, "ann", lid, mine_p, on=False)
    assert offer(env, lid, "ann", "ben", give=[mine_p], get=[pids(env, lid, "ben", 2)[1]])["ok"]


def test_an_open_offer_with_a_player_marked_later_is_voided_but_an_accepted_one_goes_through():
    env, code, lid = league(review="commissioner")
    give, get = pids(env, lid, "ann")[0], pids(env, lid, "ben")[0]
    made = offer(env, lid, "ann", "ben", give=[give], get=[get])
    assert made["ok"], made
    mark(env, "ben", lid, get)
    out = tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    assert out["ok"] is False and out["status"] == "void" and out["closed_reason"] == "untouchable"
    assert out["message"] == "A player in this offer was marked Untouchable, so the offer is off."
    mark(env, "ben", lid, get, on=False)
    # a deal both people accepted that waits for the commissioner is not stopped by a mark made after
    give2, get2 = pids(env, lid, "ann", 2)[1], pids(env, lid, "ben", 2)[1]
    again = offer(env, lid, "ann", "ben", give=[give2], get=[get2])
    accepted = tpost(env, "ben", lid, f"{again['trade_id']}/accept")
    assert accepted["ok"] and accepted["status"] == "review", accepted
    mark(env, "ben", lid, get2)
    approved = tpost(env, "host", lid, f"{again['trade_id']}/approve")
    assert approved["ok"], approved
    assert get2 in state_of(env, lid).holdings(tid_of(env, lid, "ann"))
    assert "untouchable" not in state_of(env, lid).seats[tid_of(env, lid, "ben")]  # he left the roster, so the mark went with him


# ----------------------------------------------------------------------------- defaults


def test_nothing_marked_means_no_trace_anywhere():
    env, code, lid = started()
    for _ in range(4):
        next_week(env, lid)
    state = state_of(env, lid)
    assert all("untouchable" not in seat for seat in state.seats.values())
    assert "untouchable" not in json.dumps(state.to_dict()["seats"])
    assert "untouchable" not in game_caps(env, "ann", lid) and "untouchable" not in game_caps(env, "ann", lid)["my_settings"]
    assert "seat_prefs" not in types(env, lid)


def test_the_search_copy_for_ai_offers_still_knows_who_is_untouchable():
    from modules.sim import friend_ai_trades as fai

    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    pid = roster(env, lid, "ann")[0]
    mark(env, "ann", lid, pid)
    scratch = fai._scratch(state_of(env, lid))
    assert scratch.seats == {} and untouchable(scratch, ann, pid) and marks_of(scratch, tid_of(env, lid, "ben")) == ()


def test_every_league_read_of_a_marked_player_says_so_and_nobody_else_does():
    env, code, lid = started()
    pid = roster(env, lid, "ann")[0]
    mark(env, "ann", lid, pid)
    for who in ("ann", "ben"):
        mine_rows = env.client.get(f"/v1/sim/leagues/{lid}/game/lineup", headers=hdr("ann")).json()
        assert any(r.get("untouchable") for r in [*(mine_rows.get("bench") or []), *[s.get("player") or {} for s in mine_rows.get("slots") or []]]) or who == "ben"
        page = env.client.get(f"/v1/sim/leagues/{lid}/game/players", params={"page_size": 100}, headers=hdr(who)).json()
        hits = [r["id"] for r in page["items"] if r.get("untouchable")]
        assert hits == [pid], who
        sheet = env.client.get(f"/v1/sim/leagues/{lid}/game/players/{pid}", headers=hdr(who)).json()
        assert (sheet.get("player") or sheet).get("untouchable") is True


def test_a_claim_whose_drop_was_marked_later_is_refused_when_it_settles():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    snap = core.get_snapshot(env.store, lid)
    state = state_of(env, lid)
    drop = roster(env, lid, "ann")[-1]
    free = next(p for p in snap.pids if p not in state.owner_map() and not state.no_team(p) and state.out.get(p, 0) == 0)
    assert cmd(env, "ann", lid, "claim", add=free, drop=drop)["ok"]
    assert mark(env, "ann", lid, drop)["ok"]
    next_week(env, lid)
    results = [e["payload"] for e in env.store.load_events(lid, 0) if e["type"] == "waiver_result" and e["payload"]["team"] == ann and e["payload"].get("claim_id")]
    assert results and results[-1]["ok"] is False and results[-1]["reason"] == "untouchable"
    assert drop in roster(env, lid, "ann") and free not in roster(env, lid, "ann")


def test_a_finished_league_no_longer_sends_the_settings_so_screens_hide_them():
    env, code, lid = started()
    assert "my_settings" in game_caps(env, "ann", lid)
    from tests.test_sim_my_settings import play_out
    play_out(env, lid)
    assert env.store.get(lid)["status"] == "complete"
    caps = env.client.get(f"/v1/sim/leagues/{lid}/game", headers=hdr("ann")).json().get("capabilities")
    assert caps is None or "my_settings" not in caps
