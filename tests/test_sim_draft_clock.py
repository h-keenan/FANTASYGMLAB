"""Solo draft pick clock and Auto draft choice: saved with the game, shown by the server's own clock, never changed by a read."""

from __future__ import annotations

import time
import types

import pytest

from modules.sim import game_api, game_draft
from test_sim_game_api import hdr, make_app, new_game


class Clock:
    def __init__(self, t=1_000_000.0):
        self.t = t

    def install(self, monkeypatch):
        fake = types.SimpleNamespace(time=lambda: self.t, monotonic=time.monotonic, perf_counter=time.perf_counter)
        monkeypatch.setattr(game_api, "time", fake)


@pytest.fixture
def clock(monkeypatch):
    c = Clock()
    c.install(monkeypatch)
    return c


def _draft(client, gid):
    return client.get(f"/v1/sim/games/{gid}/draft", headers=hdr()).json()["draft"]


def _draft_after(client, gid):
    return client.get(f"/v1/sim/games/{gid}/draft", headers=hdr()).json().get("draft") or {"auto_draft": None}


def _pick_hint(client, gid, **extra):
    hint = client.get(f"/v1/sim/games/{gid}/draft", headers=hdr()).json()["hint"]["player"]["id"]
    return client.post(f"/v1/sim/games/{gid}/draft/pick", json={"player_id": hint, **extra}, headers=hdr()).json()


def _game():
    client, _, _ = make_app()
    created = new_game(client)
    return client, created["game"]["id"], created


def test_clock_is_stamped_at_create_and_counts_down_on_the_server_clock(clock):
    client, gid, created = _game()
    assert created["draft"]["clock"] == {"seconds_left": 90, "total": 90, "away": False}
    clock.t += 30.4
    assert _draft(client, gid)["clock"] == {"seconds_left": 60, "total": 90, "away": False}


def test_reads_never_move_the_stamp(clock):
    client, gid, _ = _game()
    clock.t += 10
    first = _draft(client, gid)["clock"]["seconds_left"]
    clock.t += 20
    client.get(f"/v1/sim/games/{gid}", headers=hdr())
    again = _draft(client, gid)["clock"]["seconds_left"]
    assert first == 80 and again == 60


def test_a_pick_starts_a_fresh_clock_for_the_next_turn(clock):
    client, gid, _ = _game()
    clock.t += 50
    res = _pick_hint(client, gid)
    assert res["draft"]["clock"] == {"seconds_left": 90, "total": 90, "away": False}
    clock.t += 5
    assert _draft(client, gid)["clock"]["seconds_left"] == 85


def test_auto_picks_restamp_the_next_turn(clock):
    client, gid, _ = _game()
    clock.t += 70
    res = client.post(f"/v1/sim/games/{gid}/draft/auto", json={"once": True}, headers=hdr()).json()
    assert res["draft"]["clock"]["seconds_left"] == 90


def test_a_stale_double_tap_changes_nothing(clock):
    client, gid, _ = _game()
    pick_no = _draft(client, gid)["pick_no"]
    _pick_hint(client, gid, pick_no=pick_no)
    clock.t += 40
    stale = client.post(f"/v1/sim/games/{gid}/draft/auto", json={"once": True, "pick_no": pick_no}, headers=hdr())
    assert stale.status_code == 409
    assert _draft(client, gid)["clock"]["seconds_left"] == 50  # still the clock of the pick already on it


def test_away_gets_a_fresh_full_clock_and_nothing_is_drafted(clock):
    client, gid, _ = _game()
    before = _draft(client, gid)
    clock.t += 3600  # the app was closed for an hour
    after = _draft(client, gid)
    assert after["clock"] == {"seconds_left": 90, "total": 90, "away": True}
    assert after["pick_no"] == before["pick_no"] and len(after["picks"]) == len(before["picks"])  # opening drafts nobody
    assert after["on_the_clock"]["is_you"]


def test_a_wrong_server_clock_step_back_never_shows_more_than_a_full_clock(clock):
    client, gid, _ = _game()
    clock.t -= 500
    assert _draft(client, gid)["clock"]["seconds_left"] == 90


def test_old_save_without_a_stamp_has_no_clock_until_the_next_change(clock, monkeypatch):
    with monkeypatch.context() as m:
        m.setattr(game_draft, "stamp_clock", lambda *a, **k: None)
        client, gid, created = _game()
    assert created["draft"]["clock"] is None
    assert _draft(client, gid)["clock"] is None  # a read does not stamp
    assert _draft(client, gid)["clock"] is None
    res = _pick_hint(client, gid)
    assert res["draft"]["clock"]["seconds_left"] == 90  # stamped on the next change


def test_no_clock_when_an_ai_team_is_up_or_after_the_draft(clock):
    client, gid, _ = _game()
    res = client.post(f"/v1/sim/games/{gid}/draft/auto", headers=hdr()).json()
    assert res["completed"] is True and res["draft"]["clock"] is None


def test_auto_draft_defaults_off_team_mode():
    client, gid, created = _game()
    assert created["draft"]["auto_draft"] == {"on": False, "mode": "team"}


def test_auto_draft_choice_is_saved_and_restored_on_reopen():
    client, gid, _ = _game()
    res = client.put(f"/v1/sim/games/{gid}/draft/auto-draft", json={"on": True, "mode": "value"}, headers=hdr())
    assert res.status_code == 200 and res.json()["auto_draft"] == {"on": True, "mode": "value"}
    assert _draft(client, gid)["auto_draft"] == {"on": True, "mode": "value"}
    # survives a picked turn and a fresh read (a reopen, on any device)
    _pick_hint(client, gid)
    assert _draft(client, gid)["auto_draft"] == {"on": True, "mode": "value"}
    client.put(f"/v1/sim/games/{gid}/draft/auto-draft", json={"on": False, "mode": "team"}, headers=hdr())
    assert _draft(client, gid)["auto_draft"] == {"on": False, "mode": "team"}


def test_auto_draft_is_validated_and_idempotent():
    client, gid, _ = _game()
    url = f"/v1/sim/games/{gid}/draft/auto-draft"
    assert client.put(url, json={"on": True, "mode": "chaos"}, headers=hdr()).status_code == 422
    assert client.put(url, json={"mode": "team"}, headers=hdr()).status_code == 422
    assert client.put(url, json={"on": "maybe", "mode": "team"}, headers=hdr()).status_code == 422
    a = client.put(url, json={"on": True, "mode": "team"}, headers=hdr()).json()
    b = client.put(url, json={"on": True, "mode": "team"}, headers=hdr()).json()  # a double tap
    assert a["auto_draft"] == b["auto_draft"] == {"on": True, "mode": "team"}


def test_auto_draft_cannot_be_saved_after_the_draft():
    client, gid, _ = _game()
    client.post(f"/v1/sim/games/{gid}/draft/auto", headers=hdr())
    res = client.put(f"/v1/sim/games/{gid}/draft/auto-draft", json={"on": True, "mode": "team"}, headers=hdr())
    assert res.json().get("reason") == "wrong_phase" or res.status_code in (400, 409)
    assert _draft_after(client, gid)["auto_draft"] == {"on": False, "mode": "team"}  # nothing was saved


def test_stamp_and_choice_do_not_change_the_digest_and_replay_the_same():
    from test_sim_hint_v import snap_of

    from modules.sim.game_state import Emitter, GameState, fold

    snap = snap_of(1)
    state = GameState(snap)
    ctx = game_draft.DraftContext(snap, state)
    em = Emitter(state, snap)
    game_draft.run_ai_picks(ctx, em, 11)
    game_draft.stamp_clock(ctx, em, 1234.5)
    game_draft.set_auto_draft(ctx, em, True, "value")
    with_fields = state.digest()
    state.draft_clock = state.auto_draft = None
    assert state.digest() == with_fields  # the fingerprint ignores both, so an older save keeps its digest
    state.draft_clock = {"n": state.pick_index, "at": 1234.5}
    state.auto_draft = {"on": True, "mode": "value"}
    replayed = fold(snap, em.events)
    assert replayed.draft_clock == {"n": state.pick_index, "at": 1234.5} and replayed.auto_draft == {"on": True, "mode": "value"}
    game_draft.stamp_clock(ctx, em, 9999.0)  # already stamped for this pick: no second event
    assert [e["type"] for e in em.events].count("draft_clock") == 1
    with pytest.raises(ValueError):
        game_draft.set_auto_draft(ctx, em, True, "chaos")
