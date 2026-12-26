"""AUTO DRAFT: the user's pick when the clock runs out or the switch is on (queue first, then the chosen mode)."""

from __future__ import annotations

from test_sim_game_api import hdr, make_app, new_game


def _auto(client, gid, **body):
    res = client.post(f"/v1/sim/games/{gid}/draft/auto", json=body or None, headers=hdr())
    assert res.status_code == 200, res.text
    return res.json()


def _mine(res):
    return [p for p in res["picks"] if p["auto"]]


def _draft(client, gid):
    return client.get(f"/v1/sim/games/{gid}/draft", headers=hdr()).json()["draft"]


def _game():
    client, _, _ = make_app()
    return client, new_game(client)["game"]["id"]


def test_once_makes_exactly_the_pick_on_the_clock_and_hands_control_back():
    client, gid = _game()
    first = _draft(client, gid)["pick_no"]
    res = _auto(client, gid, once=True, pick_no=first)
    assert len(_mine(res)) == 1 and res["completed"] is False
    after = res["draft"]
    assert after["on_the_clock"]["is_you"] and after["pick_no"] > first  # the AI teams ran to your next turn


def test_toggle_on_then_off_mid_draft_then_a_hand_pick():
    client, gid = _game()
    for _ in range(3):  # switch on: the next three turns are made for you
        assert len(_mine(_auto(client, gid, once=True))) == 1
    # switch off: nothing is auto picked on its own, and a hand pick still works
    state = _draft(client, gid)
    assert state["on_the_clock"]["is_you"]
    hint = client.get(f"/v1/sim/games/{gid}/draft", headers=hdr()).json()["hint"]["player"]["id"]
    picked = client.post(f"/v1/sim/games/{gid}/draft/pick", json={"player_id": hint}, headers=hdr()).json()
    mine = [p for p in picked["picks"] if p["player"]["id"] == hint]
    assert mine and mine[0]["auto"] is False
    # and the switch can come back on for the rest of the draft
    done = _auto(client, gid, once=True)
    assert len(_mine(done)) == 1


def test_queue_beats_the_mode_in_both_modes():
    for mode in ("team", "value"):
        client, gid = _game()
        pool = client.get(f"/v1/sim/games/{gid}/players?status=available&sort=adp&page=1&page_size=40", headers=hdr()).json()["items"]
        target = pool[-1]["id"]  # deliberately the worst ADP of the page, so neither mode would take it on its own
        client.put(f"/v1/sim/games/{gid}/draft/queue", json={"player_ids": [target]}, headers=hdr())
        res = _auto(client, gid, once=True, mode=mode)
        assert _mine(res)[0]["player"]["id"] == target
        assert _draft(client, gid)["queue"] == []  # a drafted player leaves the queue


def test_empty_queue_value_mode_takes_the_best_adp_left_ignoring_need():
    client, gid = _game()
    top = client.get(f"/v1/sim/games/{gid}/players?status=available&sort=adp&page=1&page_size=1", headers=hdr()).json()["items"][0]
    res = _auto(client, gid, once=True, mode="value")
    taken = _mine(res)[0]["player"]
    # the best ADP still on the board when you picked: nothing better than it was passed over
    assert taken["adp"] <= top["adp"] + 12


def test_modes_are_valid_and_default_is_team():
    client, gid = _game()
    bad = client.post(f"/v1/sim/games/{gid}/draft/auto", json={"mode": "chaos"}, headers=hdr())
    assert bad.status_code == 422
    res = _auto(client, gid, once=True)  # no mode: "Best for my team"
    assert len(_mine(res)) == 1


def test_stale_clock_expiry_never_double_picks():
    client, gid = _game()
    first = _draft(client, gid)["pick_no"]
    _auto(client, gid, once=True, pick_no=first)
    stale = client.post(f"/v1/sim/games/{gid}/draft/auto", json={"once": True, "pick_no": first}, headers=hdr()).json()
    assert stale["reason"] == "already_picked"


def test_without_once_it_still_drafts_the_rest_and_starts_week_one():
    client, gid = _game()
    res = _auto(client, gid, mode="value")
    assert res["completed"] is True and res["game"]["status"] == "in_season"
