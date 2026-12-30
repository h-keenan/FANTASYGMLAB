"""Audit round 12: what the pages need to tell a hiccup from "switched off", and a removed person from a stranger."""

from __future__ import annotations

import pytest

from modules.sim import store as sim_store
from modules.sim.league_store import InMemoryLeagueBackend
from modules.sim.lobby import InMemoryLobbyBackend
from modules.sim.store import SimStoreError, classify_store_error
from tests.test_sim_commissioner import home, post
from tests.test_sim_friend_leagues import code_of, hdr, join, make_app, run_pass, start, tid_of
from tests.test_sim_friend_trades import tapp


class Flaky(InMemoryLeagueBackend):
    """A database that answers with this error text while ``broken`` is set (and is fine again afterwards)."""

    error = "Supabase request timed out. (504)"
    broken = False

    def _gate(self, table):
        return self.error if self.broken else super()._gate(table)


class FlakyLobbies(InMemoryLobbyBackend):
    error = "Supabase is not reachable."
    broken = False

    def select(self, table, **kw):
        if self.broken:
            return [], self.error
        return super().select(table, **kw)


@pytest.mark.parametrize("text,code", [("timed out (504)", "timeout"), ("boom (503)", "http_5xx"), ("could not reach it", "unreachable"),
                                       ("event log has a gap", "log_inconsistent")])
def test_a_storage_hiccup_is_a_503_try_again_not_unavailable(text, code):
    assert classify_store_error(text) == code and code in sim_store.TRANSIENT_CODES
    backend = Flaky()
    backend.error = text
    env = make_app(league_backend=backend)
    backend.broken = True
    for path in ("/v1/sim/leagues/mine", "/v1/sim/leagues/rank", "/v1/sim/leagues/00000000-0000-4000-8000-000000000001"):
        r = env.client.get(path, headers=hdr("ann"))
        assert r.status_code == 503 and r.json()["detail"] == sim_store.BUSY_MESSAGE and r.headers["retry-after"] == "5", path
    backend.broken = False
    assert env.client.get("/v1/sim/leagues/mine", headers=hdr("ann")).json() == {"ok": True, "reason": "", "leagues": []}  # and it recovers


def test_tables_that_are_not_set_up_still_answer_unavailable_so_the_page_stays_quiet():
    env = make_app(league_backend=InMemoryLeagueBackend(fail=True))
    out = env.client.get("/v1/sim/leagues/mine", headers=hdr("ann"))
    assert out.status_code == 200 and out.json()["reason"] == "sim_storage_unavailable"


def test_the_lobby_routes_say_try_again_for_a_hiccup_too():
    lobbies = FlakyLobbies()
    env = make_app(lobby_backend=lobbies)
    lobbies.broken = True
    r = env.client.get("/v1/sim/lobbies/mine", headers=hdr("ann"))
    assert r.status_code == 503 and r.json()["detail"] == sim_store.BUSY_MESSAGE


def test_the_daily_routes_say_try_again_for_a_hiccup_too():
    from tests.test_sim_daily import Rig

    rig = Rig()
    rig.daily.error = "Supabase request timed out. (504)"
    rig.daily._gate = lambda table: rig.daily.error  # type: ignore[method-assign]
    r = rig.client.get("/v1/sim/daily", headers={"Authorization": "a"})
    assert r.status_code == 503 and r.json()["detail"] == sim_store.BUSY_MESSAGE


def test_raise_if_busy_leaves_other_errors_alone():
    sim_store.raise_if_busy(SimStoreError("Supabase tables are not set up yet. (404)"))
    sim_store.raise_if_busy(SimStoreError("new row violates check constraint pg=23514"))


def test_somebody_the_commissioner_removed_is_told_so_and_a_stranger_still_finds_nothing():
    env = tapp()
    code = code_of(env)
    for user, team in (("ann", "Ann FC"), ("ben", "Ben FC")):
        assert join(env, code, user, team)["ok"]
    lid = start(env, code)["lobby"]["league_id"]
    run_pass(env, env.clock[0])
    assert post(env, "host", lid, f"teams/{tid_of(env, lid, 'ben')}/remove")["ok"]
    gone = home(env, lid, "ben")
    assert gone["ok"] is False and gone["reason"] == "removed_from_league" and gone["message"] == "You were removed from this league. The commissioner can invite you back."
    assert home(env, lid, "zed") == {"ok": False, "reason": "league_not_found"}
    assert post(env, "host", lid, f"teams/{tid_of(env, lid, 'ann')}/hand-to-ai")["ok"]
    handed = home(env, lid, "ann")
    assert handed["ok"] is False and handed["reason"] == "left_league" and "AI GM" in handed["message"]
    assert "—" not in handed["message"] and "–" not in handed["message"]
