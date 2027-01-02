"""A request sent again after its answer was lost is answered with what the first one did, never with an error for something that worked."""

from __future__ import annotations

import pytest

from modules.sim import game_api
from modules.sim.game_store import GameStore
from tests import test_sim_fuzz as fz

UID = fz.UID


@pytest.fixture()
def game():
    game_api.clear_pool_cache()
    client, backend = fz.make_client()
    store = GameStore(backend)
    out = client.post("/v1/sim/games", json={"teams": 8, "user_slot": 2, "scoring": "ppr"}, headers={"Authorization": UID}).json()
    gid = out["game"]["id"]
    assert client.post(f"/v1/sim/games/{gid}/draft/auto", headers={"Authorization": UID}).json()["ok"]

    def load():
        row = store.get_game(UID, gid)
        snap, state = store.load_game(UID, gid, row)
        return snap, state

    return client, gid, load


def _call(client, method, path, **kw):
    r = getattr(client, method)(path, headers={"Authorization": UID}, **kw)
    return r.status_code, r.json()


def _claim_body(load):
    snap, state = load()
    user = snap.user_team.tid
    drop = next(p for p in state.rosters[user] if p not in {x for _, x in state.lineups[user] if x})
    free = next(pid for pid in snap.pids if pid not in state.owner_map() and not state.no_team(pid))
    return {"add": free, "drop": drop}, user


def test_the_same_claim_sent_twice_is_one_claim_and_the_second_answer_is_the_saved_claim(game):
    client, gid, load = game
    body, user = _claim_body(load)
    st1, first = _call(client, "post", f"/v1/sim/games/{gid}/waivers", json=body)
    seq = load()[1].seq
    st2, second = _call(client, "post", f"/v1/sim/games/{gid}/waivers", json=body)  # the answer was lost: the person taps again
    assert (st1, st2) == (200, 200) and first["ok"] and second["ok"], (first, second)
    assert second["claim"]["id"] == first["claim"]["id"] and len(second["claims"]) == 1
    snap, state = load()
    assert state.seq == seq and len(state.claims) == 1  # nothing was written the second time


def test_a_different_claim_on_the_same_player_or_the_same_drop_is_still_refused_with_the_way_out(game):
    client, gid, load = game
    body, user = _claim_body(load)
    assert _call(client, "post", f"/v1/sim/games/{gid}/waivers", json=body)[0] == 200
    snap, state = load()
    other_drop = next(p for p in state.rosters[user] if p != body["drop"] and p not in {x for _, x in state.lineups[user] if x})
    st, same_player = _call(client, "post", f"/v1/sim/games/{gid}/waivers", json={"add": body["add"], "drop": other_drop})
    assert st == 422 and "Cancel it first" in same_player["detail"]
    other_add = next(pid for pid in snap.pids if pid not in state.owner_map() and pid != body["add"] and not state.no_team(pid))
    st, same_drop = _call(client, "post", f"/v1/sim/games/{gid}/waivers", json={"add": other_add, "drop": body["drop"]})
    assert st == 422 and "Cancel that claim first" in same_drop["detail"]
    assert len(load()[1].claims) == 1


def test_cancelling_a_claim_again_says_it_is_not_waiting_and_where_to_look(game):
    client, gid, load = game
    body, _ = _claim_body(load)
    cid = _call(client, "post", f"/v1/sim/games/{gid}/waivers", json=body)[1]["claim"]["id"]
    assert _call(client, "delete", f"/v1/sim/games/{gid}/waivers/{cid}")[1]["ok"]
    st, again = _call(client, "delete", f"/v1/sim/games/{gid}/waivers/{cid}")
    assert st == 422 and "not waiting any more" in again["detail"] and "roster" in again["detail"]


def test_a_friends_league_claim_sent_again_under_a_new_command_id_is_the_saved_claim_too():
    from tests.test_sim_friend_waivers import claim, free, league, state_of, tid_of

    env, code, lid = league()
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    one = claim(env, lid, "ann", pid)
    assert one["ok"], one
    seq = len(env.store.load_events(lid, 0))
    env.clock[0] = env.clock[0].replace(microsecond=1)  # a new command id (the test helper derives it from the clock): the app sent it again
    two = claim(env, lid, "ann", pid)
    assert two["ok"], two
    assert len(env.store.load_events(lid, 0)) == seq  # nothing more in the log
    assert len([c for c in state_of(env, lid).claims if c["team"] == tid_of(env, lid, "ann")]) == 1
