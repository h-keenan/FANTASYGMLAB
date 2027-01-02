"""Trades between people (and AI teams) in a live friends draft: what may move, ended offers, review, alerts, and two people acting at once."""

from __future__ import annotations

from datetime import timedelta

import pytest

from modules.sim import draft_slots, friend_ai_trades, friend_trades as ft, game_draft_trade, league_core as core, live_draft
from tests.test_sim_friend_leagues import state_of, tid_of
from tests.test_sim_friend_trades import RacingBackend, centre, cid, tapp, tpost
from tests.test_sim_live_draft import GO, at, draft_league, human_pick, post


@pytest.fixture(autouse=True)
def _fixed_seed(monkeypatch):
    """The league seed is drawn at start: pin it so the draft order and every AI choice are the same on every run."""

    from modules.sim import friend_league

    monkeypatch.setattr(friend_league.secrets, "randbits", lambda n: 123456789)


def room(people=3, review=None):
    env, lid, users = draft_league(people=people, teams=12, env=tapp(backend=RacingBackend(trades=True)))
    if review:
        row = env.store.get(lid)
        env.store.set_league(lid, {"rules": {**row["rules"], "trade_review": review}})
    at(env, GO + timedelta(seconds=5))
    human_pick(env, lid, users, 0)
    return env, lid, users


def picks(env, lid, user):
    snap, state = core.get_snapshot(env.store, lid), state_of(env, lid)
    return [p for p in draft_slots.picks_sorted(snap, state, tid_of(env, lid, user)) if draft_slots.movable(snap, state, p)]


def swap(env, lid, a="host", b="u1", k=5):
    give, get = [picks(env, lid, a)[k]], [picks(env, lid, b)[k]]
    out = tpost(env, a, lid, "offer", partner=tid_of(env, lid, b), give=give, get=get)
    assert out["ok"], out
    return out["trade_id"], give[0], get[0]


def test_a_live_league_has_the_version_and_the_trade_centre_is_open_with_picks_to_offer():
    env, lid, users = room()
    assert core.get_snapshot(env.store, lid).settings.dtrade_v == 1
    c = centre(env, "host", lid, partner=tid_of(env, lid, "u1"))
    assert c["open"] is True and c["partner"]["roster"]["picks"] and c["you"]["roster"]["picks"]
    assert all(p["draft"]["movable"] for p in c["you"]["roster"]["picks"])


def test_before_the_draft_starts_trades_are_closed_in_words():
    env, lid, users = draft_league(people=3, env=tapp(backend=RacingBackend(trades=True)))
    c = centre(env, "host", lid)
    assert c["open"] is False and c["closed"] == "draft_not_started" and "draft starts" in c["closed_text"]


def test_accepting_moves_the_pick_and_the_clock_follows_the_new_owner():
    env, lid, users = room()
    tid, mine, theirs = swap(env, lid)
    assert tpost(env, "u1", lid, f"{tid}/accept")["status"] == "accepted"
    snap, state = core.get_snapshot(env.store, lid), state_of(env, lid)
    assert state.pick_owner[mine] == tid_of(env, lid, "u1") and state.pick_owner[theirs] == tid_of(env, lid, "host")
    assert draft_slots.owner_at(snap, state, draft_slots.overall_of(snap, state, mine)) == tid_of(env, lid, "u1")


def test_the_pick_on_the_clock_is_not_offered_in_the_trade_centre_and_cannot_be_sent():
    env, lid, users = room()
    snap, state = core.get_snapshot(env.store, lid), state_of(env, lid)
    locked = draft_slots.on_clock_pick(snap, state)
    holder = draft_slots.owner_at(snap, state, state.pick_index)
    listed = {p["id"] for u in users for p in centre(env, u, lid, partner=tid_of(env, lid, "u1" if u != "u1" else "host"))["you"]["roster"]["picks"]}
    assert locked not in listed
    for u in users:
        if tid_of(env, lid, u) == holder:
            other = "u1" if u != "u1" else "host"
            out = tpost(env, u, lid, "offer", partner=tid_of(env, lid, other), give=[locked], get=[picks(env, lid, other)[3]])
            assert out["ok"] is False and out["reason"] in ("players_moved", "pick_on_clock")


def test_an_offer_cannot_be_accepted_once_a_pick_in_it_was_used():
    env, lid, users = room()
    tid, mine, theirs = swap(env, lid, k=0)
    snap = core.get_snapshot(env.store, lid)
    while mine in state_of(env, lid).pick_owner and theirs in state_of(env, lid).pick_owner:
        env.clock[0] += timedelta(seconds=30)
        live_draft.evaluate(env.store, env.store.get(lid), snap, env.clock[0])
    out = tpost(env, "u1", lid, f"{tid}/accept")
    assert out["ok"] is False and out["reason"] in ("players_moved", "offer_closed")
    assert not [e for e in env.store.load_events(lid, 0) if e["type"] == "trade"]


def test_a_double_accept_is_one_trade_and_the_repeat_is_a_duplicate():
    env, lid, users = room()
    tid, mine, theirs = swap(env, lid)
    command = cid()
    first = tpost(env, "u1", lid, f"{tid}/accept", command_id=command)
    again = tpost(env, "u1", lid, f"{tid}/accept", command_id=command)
    assert first["status"] == "accepted" and again["duplicate"] is True
    assert len([e for e in env.store.load_events(lid, 0) if e["type"] == "trade"]) == 1


def test_accepting_while_the_draft_is_paused_works_and_the_draft_stays_paused():
    env, lid, users = room()
    tid, mine, theirs = swap(env, lid)
    assert post(env, "host", lid, "pause")["ok"]
    assert tpost(env, "u1", lid, f"{tid}/accept")["status"] == "accepted"
    assert state_of(env, lid).room["state"] == "paused"


def test_the_clock_using_the_pick_during_an_accept_wins_the_write_and_the_deal_is_off():
    env, lid, users = room()
    snap = core.get_snapshot(env.store, lid)
    tid, mine, theirs = swap(env, lid, k=0)
    state = state_of(env, lid)
    last = max(draft_slots.overall_of(snap, state, mine), draft_slots.overall_of(snap, state, theirs))

    def clock_runs_out():
        while state_of(env, lid).pick_index <= last:
            env.clock[0] += timedelta(seconds=200)
            live_draft.evaluate(env.store, env.store.get(lid), snap, env.clock[0])

    env.league.hook = clock_runs_out
    out = tpost(env, "u1", lid, f"{tid}/accept")
    assert out["ok"] is False and out["reason"] == "players_moved"
    assert not [e for e in env.store.load_events(lid, 0) if e["type"] == "trade"]


def test_a_draft_trade_is_not_held_for_the_commissioner():
    env, lid, users = room(review="commissioner")
    tid, mine, theirs = swap(env, lid, a="u1", b="u2")
    out = tpost(env, "u2", lid, f"{tid}/accept")
    assert out["status"] == "accepted"
    assert state_of(env, lid).pick_owner[mine] == tid_of(env, lid, "u2")


def test_an_ai_team_offers_to_a_person_through_the_alert_path_with_a_cap_and_one_waiting(monkeypatch):
    from modules.sim import friend_league

    monkeypatch.setattr(friend_league.secrets, "randbits", lambda n: 7)  # a league whose AI teams have a deal to offer
    env, lid, users = room()
    sent = []
    monkeypatch.setattr(ft, "_alert_offer", lambda ctx, row: sent.append(row["id"]))
    monkeypatch.setattr(game_draft_trade, "OFFER_ODDS", 24.0)  # (the chance is certain here: the search decides)
    league = env.store.get(lid)
    for n in range(1, 110):  # picks go on (each one also asks for offers); stop at the first offer written
        human_pick(env, lid, users, n)
        friend_ai_trades.offers_during_draft(env.store, league, env.clock[0])
        env.clock[0] += timedelta(seconds=7)
        if any(str(r["created_command"]).startswith("ai:draft:") for r in ft.rows_of(env.store, lid)):
            break
    rows = [r for r in ft.rows_of(env.store, lid) if str(r["created_command"]).startswith("ai:draft:")]
    assert rows and len(sent) == len(rows)
    for user in users:
        mine = [r for r in rows if r["to_user"] == user]
        assert len(mine) <= friend_ai_trades.DRAFT_OFFERS_PER_PERSON and sum(1 for r in mine if r["status"] == ft.OPEN) <= 1
    assert all(any(draft_slots.is_slot_id(core.get_snapshot(env.store, lid), p) for p in (*r["give"], *r["get"])) for r in rows)


def test_a_pick_cannot_be_taken_back_once_the_player_was_traded():
    env, lid, users = room()
    for n in range(1, 80):  # until the person who picked last and another person each hold a player
        human_pick(env, lid, users, n)
        state = state_of(env, lid)
        last = state.picks[-1]
        taker = next(u for u in users if tid_of(env, lid, u) == last["team"])
        other = "u1" if taker != "u1" else "host"
        if state.rosters[tid_of(env, lid, other)]:
            break
    assert state.rosters[tid_of(env, lid, other)]
    out = tpost(env, taker, lid, "offer", partner=tid_of(env, lid, other), give=[last["pid"]], get=[state.rosters[tid_of(env, lid, other)][0]])
    assert out["ok"], out
    assert tpost(env, other, lid, f"{out['trade_id']}/accept")["status"] == "accepted"
    assert post(env, "host", lid, "pause")["ok"]
    assert post(env, "host", lid, "undo")["reason"] == "player_traded"


def test_the_league_draft_gives_the_trade_panel_everything_it_reads_and_nothing_else_opens_early():
    env, lid, users = room()
    base = f"/v1/sim/leagues/{lid}"

    def read(path, user="host"):
        return env.client.get(base + path, headers={"Authorization": user}).json()

    game = read("/game")
    assert game["ok"] and game["game"]["phase"] == "draft" and game["game"]["can_trade"] is True
    assert game["capabilities"]["closed"] is False and game["capabilities"]["next_game_at"] is None  # the draft timer is not a game
    assets = read("/game/draft/trade-assets")
    assert assets["ok"] and len(assets["roster_teams"]) == 12 and assets["locked_pick"] not in {p["id"] for t in assets["teams"] for p in t["picks"]}
    assert read("/game/inbox")["ok"] and read("/trades")["open"] is True
    me = next(t for t in assets["teams"] if t["is_you"])
    other = next(t for t in assets["teams"] if not t["is_you"])
    body = {"partner": other["team_id"], "give": [me["picks"][3]["id"]], "get": [other["picks"][3]["id"]]}
    assert env.client.post(base + "/game/trades/preview", json=body, headers={"Authorization": "host"}).json()["ok"] is True
    # the rest of the game pages still wait for the season, and a stranger gets nothing
    assert read("/game/league/rosters")["reason"] == "league_not_playing"
    assert read("/game/draft/trade-assets", "nobody")["reason"] in ("not_member", "league_not_found", "league_not_playing")


def test_a_league_draft_without_the_version_and_a_real_league_have_no_trade_assets():
    env, lid, users = room()
    row = env.store.get(lid)
    env.store.set_league(lid, {"settings": {k: v for k, v in row["settings"].items() if k != "dtrade_v"}})
    out = env.client.get(f"/v1/sim/leagues/{lid}/game/draft/trade-assets", headers={"Authorization": "host"}).json()
    assert out["reason"] == "league_not_playing"


def test_the_draft_room_says_when_it_has_a_trade_tab():
    env, lid, users = room()
    assert env.client.get(f"/v1/sim/leagues/{lid}/draft", headers={"Authorization": "host"}).json()["trade"] == {"open": True}


def test_an_offer_made_in_a_league_draft_has_no_week_to_run_out_and_says_when_it_ends():
    env, lid, users = room()
    tid, mine, theirs = swap(env, lid)
    base = f"/v1/sim/leagues/{lid}"
    got = env.client.get(base + "/game/inbox", headers={"Authorization": "u1"}).json()["items"]
    assert len(got) == 1 and got[0]["draft"]["open"] is True and "draft ends" in got[0]["draft"]["ends_text"]
    out = env.client.get(base + "/game/inbox", headers={"Authorization": "host"}).json()["outgoing"]
    assert out and out[0]["draft"]["open"] is True
    made = tpost(env, "host", lid, "offer", partner=tid_of(env, lid, "u1"), give=[picks(env, lid, "host")[6]], get=[picks(env, lid, "u1")[6]])
    assert "expires_after_week" not in made  # no "runs out after week 1" in a draft


def test_an_offer_to_an_ai_team_in_a_league_draft_says_it_is_answered_in_seconds():
    env, lid, users = room()
    assets = env.client.get(f"/v1/sim/leagues/{lid}/game/draft/trade-assets", headers={"Authorization": "host"}).json()
    held = {tid_of(env, lid, u) for u in users}
    ai = next(t for t in assets["teams"] if t["team_id"] not in held)
    me = next(t for t in assets["teams"] if t["is_you"])
    out = tpost(env, "host", lid, "offer", partner=ai["team_id"], give=[me["picks"][6]["id"]], get=[ai["picks"][6]["id"]])
    assert out["ok"] and "a few seconds" in out["answer_text"]


def test_an_offer_for_the_pick_on_the_clock_is_refused_at_once_in_words_and_never_stored_as_an_open_offer():
    from modules.sim import draft_room
    from tests.test_sim_live_draft import on_clock_user

    env, lid, users = room()
    user, _clock = on_clock_user(env, lid, users)
    for _ in range(60):  # an AI GM is on the clock: it picks after its short pause, until a person is
        if user is not None:
            break
        env.clock[0] += timedelta(seconds=draft_room.AI_PAUSE)
        user, _clock = on_clock_user(env, lid, users)
    assert user is not None
    snap, state = core.get_snapshot(env.store, lid), state_of(env, lid)
    locked = draft_slots.on_clock_pick(snap, state)
    assert draft_slots.owner_at(snap, state, state.pick_index) == tid_of(env, lid, user)
    other = "u1" if user != "u1" else "host"
    out = tpost(env, user, lid, "offer", partner=tid_of(env, lid, other), give=[locked], get=[picks(env, lid, other)[4]])
    assert out["ok"] is False and out["reason"] == "pick_on_clock" and "on the clock" in out["message"], out


def test_a_friends_inbox_neither_lists_nor_counts_an_offer_that_ended_and_solo_counts_it_the_same_way():
    """One rule for both: an ended offer is not counted. Solo still lists it marked as ended (tests/test_sim_draft_trades.py); a league drops it from the list."""

    env, lid, users = room()
    tid, mine, theirs = swap(env, lid, k=0)
    base = f"/v1/sim/leagues/{lid}"
    assert len(env.client.get(base + "/game/inbox", headers={"Authorization": "u1"}).json()["items"]) == 1
    snap = core.get_snapshot(env.store, lid)
    while mine in state_of(env, lid).pick_owner and theirs in state_of(env, lid).pick_owner:
        env.clock[0] += timedelta(seconds=30)
        live_draft.evaluate(env.store, env.store.get(lid), snap, env.clock[0])
    body = env.client.get(base + "/game/inbox", headers={"Authorization": "u1"}).json()
    assert body["items"] == [] and body["outgoing"] == []
