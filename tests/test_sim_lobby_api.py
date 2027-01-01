"""/v1/sim/lobbies*: invite and public friend lobbies, with stubbed auth/Pro and in-memory backends."""

from __future__ import annotations

import threading
from concurrent.futures import ThreadPoolExecutor

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from modules.sim import api as sim_api
from modules.sim import backend as sim_backend
from modules.sim import lobby
from modules.sim.store import InMemoryBackend


def make_app(*, pro=("pro", "pro2"), lobby_backend=None, game_backend=None):
    lobby_backend = lobby_backend if lobby_backend is not None else lobby.InMemoryLobbyBackend()
    game_backend = game_backend if game_backend is not None else InMemoryBackend()

    def require_user(authorization: str | None = Header(default=None)):
        if not authorization:
            raise HTTPException(status_code=401, detail="no")
        return {"id": authorization, "_access_token": "tok"}

    app = FastAPI()
    sim_api.mount(
        app,
        sim_api.SimApiDeps(
            require_user=require_user, is_pro=lambda u: u["id"] in pro, sleeper_username=lambda u: "",
            backend_for=lambda u: game_backend, lobby_backend=lambda: lobby_backend,
        ),
        environ={"SIM_ENABLED": "1"},
    )
    return TestClient(app), lobby_backend, game_backend


def hdr(user="pro"):
    return {"Authorization": user}


def make(client, user="pro", **body):
    body = {"name": "Sunday Scaries", "visibility": "invite", "week_hours": 48, "teams": 12, "team_name": "Host FC", **body}
    return client.post("/v1/sim/lobbies", json=body, headers=hdr(user))


def test_requires_auth():
    client, _, _ = make_app()
    assert client.get("/v1/sim/lobbies").status_code == 401


def test_options_for_pro_and_free():
    client, _, game_backend = make_app()
    pro = client.get("/v1/sim/lobbies/options", headers=hdr("pro")).json()
    assert pro["can_create"] and pro["is_premium"] and pro["default_week_hours"] == 48
    assert [w["season_days"] for w in pro["week_hours"]] == [17, 34, 51]
    free = client.get("/v1/sim/lobbies/options", headers=hdr("free")).json()
    assert free["can_create"] and free["free_season_used"] is False and free["upsell"] is None
    game_backend.tables["sim_free_season_claims"] = [{"user_id": "free", "game_id": "g"}]
    spent = client.get("/v1/sim/lobbies/options", headers=hdr("free")).json()
    assert spent["can_create"] is False and spent["upsell"]["title"] == "Creating a league needs Pro"


def test_create_returns_code_and_host_seat():
    client, _, _ = make_app()
    body = make(client).json()
    assert body["ok"] and body["reason"] == ""
    lob = body["lobby"]
    assert len(lob["code"]) == 6 and set(lob["code"]) <= set(lobby.CODE_ALPHABET)
    assert lob["seats_filled"] == 1 and lob["seats_open"] == 11 and lob["is_host"] and lob["is_member"]
    assert lob["members"] == [{"team_name": "Host FC", "is_host": True, "is_you": True}]
    assert "host_user_id" not in str(lob) and lob["season_days"] == 34


@pytest.mark.parametrize("bad", [
    {"name": ""}, {"name": "x" * 31}, {"visibility": "secret"}, {"week_hours": 36}, {"week_hours": True},
    {"teams": 11}, {"team_name": "t" * 41},
])
def test_create_validation(bad):
    client, _, _ = make_app()
    assert make(client, **bad).status_code == 422


def test_free_host_uses_unspent_season_then_needs_premium():
    client, _, game_backend = make_app()
    assert make(client, "free").json()["ok"]
    capped = make(client, "free").json()
    assert capped["reason"] == "lobby_limit_reached" and capped["upsell"]
    game_backend.tables["sim_free_season_claims"] = [{"user_id": "free2", "game_id": "g"}]
    blocked = make(client, "free2").json()
    assert blocked["reason"] == "premium_required" and blocked["is_premium"] is False


def test_pro_host_cap():
    client, _, _ = make_app()
    for _ in range(lobby.MAX_HOSTED_PRO):
        assert make(client).json()["ok"]
    assert make(client).json()["reason"] == "lobby_limit_reached"


def test_join_by_code_is_free_and_idempotent():
    client, _, _ = make_app()
    code = make(client).json()["lobby"]["code"]
    joined = client.post(f"/v1/sim/lobbies/{code.lower()}/join", json={"team_name": "Joiner"}, headers=hdr("friend")).json()
    assert joined["ok"] and joined["lobby"]["seats_filled"] == 2 and not joined["lobby"]["is_host"]
    assert [m["team_name"] for m in joined["lobby"]["members"]] == ["Host FC", "Joiner"]
    again = client.post(f"/v1/sim/lobbies/{code}/join", headers=hdr("friend")).json()
    assert again["reason"] == "already_joined" and again["lobby"]["seats_filled"] == 2


def test_join_unknown_and_malformed_codes():
    client, _, _ = make_app()
    assert client.post("/v1/sim/lobbies/ABCDEF/join", headers=hdr("a")).json()["reason"] == "lobby_not_found"
    assert client.get("/v1/sim/lobbies/0O1I!!", headers=hdr("a")).json()["reason"] == "lobby_not_found"


def test_full_lobby_rejects_and_leave_frees_a_seat():
    client, _, _ = make_app()
    code = make(client, teams=8).json()["lobby"]["code"]
    for i in range(7):
        assert client.post(f"/v1/sim/lobbies/{code}/join", headers=hdr(f"u{i}")).json()["ok"]
    full = client.post(f"/v1/sim/lobbies/{code}/join", headers=hdr("late")).json()
    assert full["reason"] == "lobby_full" and full["lobby"]["seats_open"] == 0
    assert client.post(f"/v1/sim/lobbies/{code}/leave", headers=hdr("u0")).json()["ok"]
    assert client.post(f"/v1/sim/lobbies/{code}/join", headers=hdr("late")).json()["ok"]


def test_host_cannot_leave_and_only_host_can_delete():
    client, backend, _ = make_app()
    code = make(client).json()["lobby"]["code"]
    client.post(f"/v1/sim/lobbies/{code}/join", headers=hdr("friend"))
    assert client.post(f"/v1/sim/lobbies/{code}/leave", headers=hdr("pro")).json()["reason"] == "host_cannot_leave"
    assert client.delete(f"/v1/sim/lobbies/{code}", headers=hdr("friend")).json()["reason"] == "not_host"
    assert client.delete(f"/v1/sim/lobbies/{code}", headers=hdr("pro")).json()["ok"]
    assert client.get(f"/v1/sim/lobbies/{code}", headers=hdr("pro")).json()["reason"] == "lobby_not_found"
    assert backend.tables[lobby.MEMBERS] == []


def test_public_list_hides_invite_lobbies_full_ones_and_filters_by_week():
    client, _, _ = make_app()
    make(client, name="Hidden", visibility="invite")
    open48 = make(client, name="Open 48", visibility="public", week_hours=48).json()["lobby"]
    make(client, name="Open 24", visibility="public", week_hours=24)
    names = {lob["name"] for lob in client.get("/v1/sim/lobbies", headers=hdr("fan")).json()["lobbies"]}
    assert names == {"Open 48", "Open 24"}
    only48 = client.get("/v1/sim/lobbies?week_hours=48", headers=hdr("fan")).json()["lobbies"]
    assert [lob["name"] for lob in only48] == ["Open 48"] and only48[0]["seats_open"] == 11
    assert client.get("/v1/sim/lobbies?week_hours=5", headers=hdr("fan")).status_code == 422
    full = make(client, "pro2", name="Full", visibility="public", teams=8).json()["lobby"]["code"]
    for i in range(7):
        client.post(f"/v1/sim/lobbies/{full}/join", headers=hdr(f"f{i}"))
    listed = {lob["name"] for lob in client.get("/v1/sim/lobbies", headers=hdr("fan")).json()["lobbies"]}
    assert "Full" not in listed and open48["code"]


def test_mine_lists_hosted_and_joined():
    client, _, _ = make_app()
    code = make(client).json()["lobby"]["code"]
    client.post(f"/v1/sim/lobbies/{code}/join", headers=hdr("friend"))
    assert [lob["code"] for lob in client.get("/v1/sim/lobbies/mine", headers=hdr("friend")).json()["lobbies"]] == [code]
    assert client.get("/v1/sim/lobbies/mine", headers=hdr("stranger")).json()["lobbies"] == []


def test_storage_unavailable_is_a_reason_not_a_500():
    client, _, _ = make_app(lobby_backend=lobby.InMemoryLobbyBackend(fail=True))
    assert client.get("/v1/sim/lobbies", headers=hdr("a")).json()["reason"] == "sim_storage_unavailable"
    assert make(client).json()["reason"] == "sim_storage_unavailable"


def test_service_role_backend_builds_postgrest_queries():
    calls = []

    class Resp:
        status_code = 200
        def json(self):
            return [{"id": "1"}]

    class Session:
        def get(self, url, **kw):
            calls.append(url)
            return Resp()

    backend = sim_backend.ServiceRoleLobbyBackend("https://x.supabase.co/", "k", session=Session())
    rows, err = backend.select("sim_lobbies", filters={"visibility": "public", "id": "in.(a,b)"}, order="created_at.desc", limit=5)
    assert (rows, err) == ([{"id": "1"}], "")
    assert calls == ["https://x.supabase.co/rest/v1/sim_lobbies?visibility=eq.public&id=in.(a,b)&order=created_at.desc&limit=5"]


def test_normalize_code():
    assert lobby.normalize_code(" k7qx-2m ") == "K7QX2M"
    assert lobby.normalize_code("K7QX2") == "" and lobby.normalize_code("K7QX2O") == ""


def test_public_list_keeps_open_lobbies_when_many_newer_public_leagues_have_started():
    client, backend, _ = make_app()
    old = make(client, name="Still open", visibility="public").json()["lobby"]["code"]
    for row in backend.tables[lobby.LOBBIES]:
        row["created_at"] = "2020-01-01T00:00:00+00:00"
    for i in range(lobby.PUBLIC_LIST_LIMIT + 5):
        backend.tables[lobby.LOBBIES].append({
            "id": f"s{i}", "code": f"ZZZ{i:03d}", "host_user_id": "other", "name": f"Started {i}", "visibility": "public",
            "week_hours": 48, "teams": 12, "created_at": f"2024-01-01T00:00:{i % 60:02d}+00:00", "started_at": "2024-01-02T00:00:00+00:00",
        })
    listed = [lob["code"] for lob in client.get("/v1/sim/lobbies", headers=hdr("fan")).json()["lobbies"]]
    assert listed == [old]


def test_public_list_still_shows_a_started_public_league_the_caller_is_in():
    client, backend, _ = make_app()
    code = make(client, name="Mine", visibility="public").json()["lobby"]["code"]
    client.post(f"/v1/sim/lobbies/{code}/join", headers=hdr("friend"))
    for row in backend.tables[lobby.LOBBIES]:
        row["started_at"] = "2024-01-02T00:00:00+00:00"
    assert [lob["code"] for lob in client.get("/v1/sim/lobbies", headers=hdr("friend")).json()["lobbies"]] == [code]
    assert client.get("/v1/sim/lobbies", headers=hdr("fan")).json()["lobbies"] == []


# ------------------------------------------------------------------ the signed-out invite card (GET /lobbies/preview/{code})


def _invite(client, code):
    return client.get(f"/v1/sim/lobbies/preview/{code}")  # no Authorization header: this is the signed-out read


def test_invite_card_reads_without_sign_in_and_shows_only_the_public_facts():
    client, _, _ = make_app()
    code = make(client, teams=10, name="Sunday Crew", team_name="Harbor Foxes").json()["lobby"]["code"]
    client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": "Pine Wolves"}, headers=hdr("u2"))
    res = _invite(client, code.lower())
    assert res.status_code == 200
    body = res.json()
    assert body["ok"] and body["reason"] == ""
    assert body["invite"] == {
        "status": "open", "league_name": "Sunday Crew", "host_team": "Harbor Foxes", "teams": 10, "seats_filled": 2,
        "seats": [{"team_name": "Harbor Foxes"}, {"team_name": "Pine Wolves"}],
        "starts_text": "Starts when the commissioner starts it", "week_hours": 48, "week_text": "A new week every 2 days",
        "season_text": "Full season with playoffs",
    }


def test_invite_card_carries_nothing_private():
    client, backend, _ = make_app()
    code = make(client).json()["lobby"]["code"]
    client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": "Joiner"}, headers=hdr("u2"))
    backend.tables[lobby.MEMBERS][0].update(email="host@example.com", real_name="Pat Smith")
    text = _invite(client, code).text
    for secret in ("pro", "u2", "host@example.com", "Pat Smith", "user_id", "host_user_id", "email", "game_id", "settings", "visibility"):
        # "pro" and "u2" are the user ids the test app uses; the names above are team names, so they never match
        if secret in ("pro", "u2"):
            assert f'"{secret}"' not in text
        else:
            assert secret not in text
    assert set(_invite(client, code).json()["invite"]) == {
        "status", "league_name", "host_team", "teams", "seats_filled", "seats", "starts_text", "week_hours", "week_text", "season_text"}


def test_invite_card_statuses_open_full_started_and_not_found():
    client, backend, _ = make_app()
    code = make(client, teams=8).json()["lobby"]["code"]
    assert _invite(client, code).json()["invite"]["status"] == "open"
    for i in range(7):
        client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": f"T{i}"}, headers=hdr(f"m{i}"))
    full = _invite(client, code).json()
    assert full["ok"] and full["invite"]["status"] == "full" and full["invite"]["seats_filled"] == 8
    backend.tables[lobby.LOBBIES][0]["started_at"] = "2026-01-01T00:00:00+00:00"
    started = _invite(client, code).json()
    assert started["ok"] and started["invite"]["status"] == "started" and started["invite"]["starts_text"] == "Already started"
    unknown = _invite(client, "ZZZZZZ").json()
    assert unknown == {"ok": False, "reason": "lobby_not_found", "invite": {"status": "not_found"}}
    assert _invite(client, "x").json() == unknown  # a code that cannot even be one answers the same


def test_a_closed_lobby_answers_exactly_like_a_code_that_does_not_exist():
    client, backend, _ = make_app()
    code = make(client).json()["lobby"]["code"]
    backend.tables[lobby.MEMBERS].clear()  # the host seat is gone: it can never start
    assert _invite(client, code).json() == _invite(client, "ZZZZZZ").json()


def test_invite_card_hides_names_under_review_and_names_that_fail_the_filter():
    from modules.sim.league_store import InMemoryLeagueBackend, MEMBERS as LEAGUE_MEMBERS

    leagues = InMemoryLeagueBackend()
    lobbies = lobby.InMemoryLobbyBackend()
    app = FastAPI()
    sim_api.mount(
        app,
        sim_api.SimApiDeps(
            require_user=lambda: {"id": "x"}, is_pro=lambda u: True, sleeper_username=lambda u: "", backend_for=lambda u: InMemoryBackend(),
            lobby_backend=lambda: lobbies, league_backend=lambda: leagues),
        environ={"SIM_ENABLED": "1"},
    )
    client = TestClient(app)
    host = lobbies.tables.setdefault(lobby.LOBBIES, [])
    store = lobby.LobbyStore(lobbies)
    row = store.create("host1", name="Sunday Crew", visibility="invite", week_hours=48, teams=8, team_name="Harbor Foxes")
    store.add_member(row["id"], "u2", "Under Review")
    store.add_member(row["id"], "u3", "Pine Wolves")
    leagues.tables.setdefault(LEAGUE_MEMBERS, []).append({"league_id": "L", "user_id": "u2", "team_name": "Under Review", "name_review": "hidden"})
    assert host  # the lobby is stored
    seats = _invite(client, row["code"]).json()["invite"]["seats"]
    assert [s["team_name"] for s in seats] == ["Harbor Foxes", None, "Pine Wolves"]


def test_invite_card_makes_a_few_reads_and_no_writes():
    client, backend, _ = make_app()
    code = make(client).json()["lobby"]["code"]
    before = {t: [dict(r) for r in rows] for t, rows in backend.tables.items()}
    calls: list[str] = []
    original = backend.select
    backend.select = lambda table, **kw: (calls.append(table), original(table, **kw))[1]
    backend.insert = backend.update = backend.delete = lambda *a, **k: (_ for _ in ()).throw(AssertionError("a write"))
    assert _invite(client, code).status_code == 200
    assert len(calls) <= 2
    assert backend.tables == before


def test_invite_card_is_a_plain_404_when_the_simulator_is_off():
    app = FastAPI()
    sim_api.mount(app, sim_api.SimApiDeps(require_user=lambda: {}, is_pro=lambda u: False, sleeper_username=lambda u: "",
                                          backend_for=lambda u: InMemoryBackend()), environ={})
    assert TestClient(app).get("/v1/sim/lobbies/preview/ABCDEF").status_code == 404


def test_invite_card_when_storage_is_down_says_so_instead_of_not_found():
    client, _, _ = make_app(lobby_backend=lobby.InMemoryLobbyBackend(fail=True))
    body = _invite(client, "ABCDEF").json()
    assert body["ok"] is False and body["reason"] == "sim_storage_unavailable"


# ------------------------------------------------------------------ a crowd joining at the same moment


class _Crowd(lobby.InMemoryLobbyBackend):
    """Holds every join after its first look at the lobby until ``size`` people have looked, and again until each has tried its insert, which is
    the worst case: everybody saw free seats and nobody has decided yet."""

    def __init__(self, enforced):
        super().__init__()
        self.seats_enforced = enforced
        self.gate = None

    def crowd(self, size):
        self.gate = threading.Barrier(size, timeout=20)

    def insert(self, table, row):
        if table != lobby.MEMBERS or self.gate is None:
            return super().insert(table, row)
        self.gate.wait()
        done = super().insert(table, row)
        self.gate.wait()
        return done


def _join_at_once(client, backend, code, people, **body):
    backend.crowd(len(people))
    with ThreadPoolExecutor(len(people)) as pool:
        out = list(pool.map(lambda u: client.post(f"/v1/sim/lobbies/{code}/join", json=body, headers=hdr(u)).json(), people))
    backend.gate = None
    return out


@pytest.mark.parametrize("enforced", [True, False], ids=["database rule on", "database rule not run yet"])
@pytest.mark.parametrize("already", [1, 11], ids=["empty lobby", "one seat left"])
def test_a_crowd_at_the_same_moment_fills_exactly_the_free_seats(enforced, already):
    backend = _Crowd(enforced)
    client, _, _ = make_app(lobby_backend=backend)
    code = make(client).json()["lobby"]["code"]
    for i in range(already - 1):
        assert client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr(f"early{i}")).json()["ok"]
    out = _join_at_once(client, backend, code, [f"p{i:02d}" for i in range(20)])
    assert sum(r["ok"] for r in out) == 12 - already
    assert {r["reason"] for r in out if not r["ok"]} == {"lobby_full"}
    members = backend.tables[lobby.MEMBERS]
    assert len(members) == 12 and "pro" in {m["user_id"] for m in members}  # the host's seat is never the one that goes
    assert len({m["team_name"] for m in members}) == 12  # everybody took the default name at once and still has their own


@pytest.mark.parametrize("enforced", [True, False])
def test_one_chosen_name_taken_by_several_at_once_goes_to_one_of_them(enforced):
    backend = _Crowd(enforced)
    client, _, _ = make_app(lobby_backend=backend)
    code = make(client).json()["lobby"]["code"]
    out = _join_at_once(client, backend, code, [f"p{i}" for i in range(4)], team_name="Dynasty Kings")
    assert sorted(r["reason"] for r in out) == ["", "team_name_taken", "team_name_taken", "team_name_taken"]
    assert [m["team_name"] for m in backend.tables[lobby.MEMBERS]].count("Dynasty Kings") == 1


def test_a_double_tap_on_join_is_one_seat_and_says_so():
    backend = _Crowd(True)
    client, _, _ = make_app(lobby_backend=backend)
    code = make(client).json()["lobby"]["code"]
    out = _join_at_once(client, backend, code, ["friend", "friend"])
    assert sorted(r["reason"] for r in out) == ["", "already_joined"]
    assert len(backend.tables[lobby.MEMBERS]) == 2
