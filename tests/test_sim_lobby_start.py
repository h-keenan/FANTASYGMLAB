"""/v1/sim/lobbies/{code}/start and /enter: the creator starts a lobby, every member gets their own save of one league."""

from __future__ import annotations

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from modules.sim import api as sim_api
from modules.sim import game_api
from modules.sim import lobby
from modules.sim.store import InMemoryBackend
from tests.test_sim_game_api import PoolInputs


@pytest.fixture(autouse=True)
def _fresh_pool_cache():
    game_api.clear_pool_cache()
    yield
    game_api.clear_pool_cache()


def make_app(*, pro=("pro", "pro2"), lobby_backend=None):
    lobby_backend = lobby_backend if lobby_backend is not None else lobby.InMemoryLobbyBackend()
    game_backend = InMemoryBackend()

    def require_user(authorization: str | None = Header(default=None)):
        if not authorization:
            raise HTTPException(status_code=401, detail="no")
        return {"id": authorization, "_access_token": "tok"}

    app = FastAPI()
    sim_api.mount(
        app,
        sim_api.SimApiDeps(
            require_user=require_user, is_pro=lambda u: u["id"] in pro, sleeper_username=lambda u: "",
            backend_for=lambda u: game_backend, lobby_backend=lambda: lobby_backend, inputs=PoolInputs(),
        ),
        environ={"SIM_ENABLED": "1"},
    )
    return TestClient(app), lobby_backend, game_backend


def hdr(user="pro"):
    return {"Authorization": user}


def make(client, user="pro", **body):
    body = {"name": "Sunday Scaries", "visibility": "invite", "week_hours": 24, "teams": 8, "team_name": "Host FC", **body}
    return client.post("/v1/sim/lobbies", json=body, headers=hdr(user)).json()["lobby"]["code"]


def join(client, code, user="friend", team="Friend FC"):
    return client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": team}, headers=hdr(user)).json()


def start(client, code, user="pro"):
    return client.post(f"/v1/sim/lobbies/{code}/start", headers=hdr(user)).json()


def test_start_builds_host_league_and_locks_lobby():
    client, _, game_backend = make_app()
    code = make(client)
    join(client, code)
    out = start(client, code)
    assert out["ok"], out
    lob = out["lobby"]
    assert lob["started"] and lob["can_start"] is False and lob["game_id"]
    assert lob["seats_filled"] == 2 and lob["ai_seats"] == 6 and lob["week_hours"] == 24
    game = client.get(f"/v1/sim/games/{lob['game_id']}", headers=hdr("pro")).json()["game"]
    assert game["status"] == "drafting"
    assert len(game_backend.tables["sim_games"]) == 1
    late = join(client, code, user="late")
    assert late["reason"] == "lobby_started" and late["lobby"]["started"]
    assert client.post(f"/v1/sim/lobbies/{code}/leave", headers=hdr("friend")).json()["reason"] == "lobby_started"


def test_member_enters_with_own_save_in_same_league():
    client, _, game_backend = make_app()
    code = make(client)
    join(client, code)
    host_game = start(client, code)["lobby"]["game_id"]
    entered = client.post(f"/v1/sim/lobbies/{code}/enter", headers=hdr("friend")).json()
    assert entered["ok"] and entered["lobby"]["game_id"] and entered["lobby"]["game_id"] != host_game
    rows = game_backend.tables["sim_games"]
    assert len(rows) == 2 and len({r["seed"] for r in rows}) == 1
    assert {r["user_id"] for r in rows} == {"pro", "friend"}
    again = client.post(f"/v1/sim/lobbies/{code}/enter", headers=hdr("friend")).json()
    assert again["lobby"]["game_id"] == entered["lobby"]["game_id"] and len(game_backend.tables["sim_games"]) == 2
    assert client.post(f"/v1/sim/lobbies/{code}/enter", headers=hdr("stranger")).json()["reason"] == "not_member"


def test_enter_before_start_is_refused():
    client, _, _ = make_app()
    code = make(client)
    join(client, code)
    assert client.post(f"/v1/sim/lobbies/{code}/enter", headers=hdr("friend")).json()["reason"] == "lobby_not_started"


def test_only_the_creator_can_start():
    client, _, game_backend = make_app()
    code = make(client)
    join(client, code)
    assert start(client, code, user="friend")["reason"] == "not_host"
    assert start(client, code, user="stranger")["reason"] == "not_host"
    assert not game_backend.tables.get("sim_games")
    assert start(client, "ZZZZZZ")["reason"] == "lobby_not_found"


def test_too_few_members():
    client, _, game_backend = make_app()
    code = make(client)
    out = start(client, code)
    assert out["reason"] == "not_enough_members" and out["lobby"]["started"] is False and out["lobby"]["can_start"] is False
    assert not game_backend.tables.get("sim_games")
    join(client, code)
    assert client.get(f"/v1/sim/lobbies/{code}", headers=hdr()).json()["lobby"]["can_start"] is True


def test_double_start_makes_one_league():
    client, _, game_backend = make_app()
    code = make(client)
    join(client, code)
    first, second = start(client, code), start(client, code)
    assert first["ok"] and second["ok"]
    assert first["lobby"]["game_id"] == second["lobby"]["game_id"]
    assert len(game_backend.tables["sim_games"]) == 1


def test_lost_start_race_still_one_league():
    client, backend, game_backend = make_app()
    code = make(client)
    join(client, code)
    row = backend.tables["sim_lobbies"][0]
    store = lobby.LobbyStore(backend)
    assert store.claim_start(row["id"], 7) is True and store.claim_start(row["id"], 8) is False
    out = start(client, code)
    assert out["ok"] and len(game_backend.tables["sim_games"]) == 1
    assert game_backend.tables["sim_games"][0]["seed"] == 7


def test_started_lobbies_leave_the_public_list_but_stay_in_mine():
    client, _, _ = make_app()
    code = make(client, visibility="public")
    join(client, code)
    assert [l["code"] for l in client.get("/v1/sim/lobbies", headers=hdr("other")).json()["lobbies"]] == [code]
    start(client, code)
    assert client.get("/v1/sim/lobbies", headers=hdr("other")).json()["lobbies"] == []
    mine = client.get("/v1/sim/lobbies/mine", headers=hdr("friend")).json()["lobbies"]
    assert [l["started"] for l in mine] == [True]


def test_free_host_start_claims_the_free_season():
    client, _, game_backend = make_app()
    code = make(client, "free")
    join(client, code)
    assert start(client, code, user="free")["ok"]
    assert [c["user_id"] for c in game_backend.tables["sim_free_season_claims"]] == ["free"]


def test_storage_unavailable():
    client, backend, _ = make_app()
    code = make(client)
    join(client, code)
    backend.fail = True
    assert start(client, code)["reason"] == "sim_storage_unavailable"
    assert client.post(f"/v1/sim/lobbies/{code}/enter", headers=hdr("friend")).json()["reason"] == "sim_storage_unavailable"
    backend.fail = False
    assert start(client, code)["ok"]
