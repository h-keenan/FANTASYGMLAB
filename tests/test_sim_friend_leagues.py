"""/v1/sim/friend-leagues*, /age-check, /learn-progress: friends leagues on the sim lobby tables."""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from modules.community_shared_trades import name_is_clean
from modules.nfl_teams import NFL_TEAM_CODES
from modules.sim import api as sim_api
from modules.sim import friends as fr
from modules.sim import game_api
from modules.sim import lobby
from modules.sim.store import CONFLICT, InMemoryBackend
from tests.test_sim_game_api import PoolInputs

FL = "/v1/sim/friend-leagues"


@pytest.fixture(autouse=True)
def _on(monkeypatch):
    monkeypatch.setenv(fr.ENV_FLAG, "1")
    monkeypatch.delenv(fr.ENV_ONE_FREE, raising=False)
    game_api.clear_pool_cache()
    yield
    game_api.clear_pool_cache()


def make_app(*, pro=("pro",), lobby_backend=None, free_used=(), **deps):
    lobby_backend = lobby_backend if lobby_backend is not None else lobby.InMemoryLobbyBackend()
    game_backend = InMemoryBackend()
    game_backend.tables["sim_free_season_claims"] = [{"user_id": u, "game_id": "g"} for u in free_used]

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
            **{"text_ok": name_is_clean, "team_codes": NFL_TEAM_CODES, **deps},
        ),
        environ={"SIM_ENABLED": "1"},
    )
    return TestClient(app), lobby_backend, game_backend


def h(user="pro"):
    return {"Authorization": user}


def adult(client, *users):
    for u in users:
        assert client.post("/v1/sim/age-check", json={"birth_month": 3, "birth_year": 1990}, headers=h(u)).json()["age"] == "13_plus"


def create(client, user="pro", **body):
    body = {"name": "Sunday Regulars", "teams": 8, "team_name": "Host FC", "display_name": "Maya Jones", **body}
    return client.post(FL, json=body, headers=h(user))


def new_league(client, user="pro", **body):
    adult(client, user)
    out = create(client, user, **body).json()
    assert out["ok"], out
    return out["league"]["code"]


def join(client, code, user, team=""):
    adult(client, user)
    return client.post(f"{FL}/{code}/join", json={"team_name": team}, headers=h(user)).json()


# ------------------------------------------------------------------ flags and missing tables
ROUTES = [
    ("get", "/v1/sim/age-check", None), ("post", "/v1/sim/age-check", {"birth_month": 1, "birth_year": 1990}),
    ("get", "/v1/sim/learn-progress", None), ("put", "/v1/sim/learn-progress", {"lesson_key": "lineup"}),
    ("get", f"{FL}/options", None), ("get", f"{FL}/mine", None), ("post", FL, {"name": "x"}),
    ("get", f"{FL}/preview/ABCDEF", None), ("get", f"{FL}/ABCDEF", None), ("post", f"{FL}/ABCDEF/join", {}),
    ("post", f"{FL}/ABCDEF/leave", None), ("delete", f"{FL}/ABCDEF/members/2", None), ("delete", f"{FL}/ABCDEF", None),
    ("put", f"{FL}/ABCDEF/favorite-team", {"fav_team": "KC"}), ("post", f"{FL}/ABCDEF/practice", None),
    ("post", f"{FL}/ABCDEF/report", {"target_kind": "league_name", "reason": "rude"}),
    ("post", f"{FL}/ABCDEF/blocks/2", None), ("delete", f"{FL}/ABCDEF/blocks/2", None),
]


def call(client, method, path, body, user="pro"):
    kw = {"headers": h(user)}
    if body is not None:
        kw["json"] = body
    return getattr(client, method)(path, **kw)


@pytest.mark.parametrize("method,path,body", ROUTES)
def test_flag_off_is_a_clean_not_available(monkeypatch, method, path, body):
    monkeypatch.delenv(fr.ENV_FLAG)
    client, backend, _ = make_app()
    res = call(client, method, path, body)
    assert res.status_code == 200 and res.json() == {"ok": False, "reason": fr.UNAVAILABLE}
    assert backend.tables == {}  # nothing was read or written


@pytest.mark.parametrize("method,path,body", ROUTES)
def test_missing_tables_is_a_clean_not_available(method, path, body):
    client, _, _ = make_app(lobby_backend=lobby.InMemoryLobbyBackend(fail=True))
    res = call(client, method, path, body)
    assert res.status_code == 200 and res.json()["reason"] == fr.UNAVAILABLE


NEW_SQL = {"age_checks", "sim_lobby_removed", "league_reports", "league_blocks", "learn_progress",
           "sim_lobbies.kind", "sim_lobbies.practice_seed", "sim_lobby_members.seat", "sim_lobby_members.team_key"}


def test_sql_not_run_yet_new_routes_unavailable_and_old_lobbies_untouched():
    client, backend, _ = make_app(lobby_backend=lobby.InMemoryLobbyBackend(missing=NEW_SQL), pro=("pro", "friend"))
    for method, path, body in ROUTES:
        res = call(client, method, path, body)
        if path == f"{FL}/mine":  # nobody can be in a friends league yet: an empty list is the honest answer
            assert res.json() == {"ok": True, "reason": "", "leagues": []}
            continue
        # A lookup by code answers "not found" (there cannot be a friends league without the SQL); anything that needs
        # the new tables or columns answers "not available". Never an error status.
        allowed = {fr.UNAVAILABLE, "league_not_found"} if "/ABCDEF" in path else {fr.UNAVAILABLE}
        assert res.status_code == 200 and res.json()["reason"] in allowed, path
    old = client.post("/v1/sim/lobbies", json={"name": "Old", "teams": 8, "team_name": "A"}, headers=h("pro")).json()
    assert old["ok"], old
    code = old["lobby"]["code"]
    assert client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": "B"}, headers=h("friend")).json()["ok"]
    assert client.get("/v1/sim/lobbies/mine", headers=h("friend")).json()["lobbies"][0]["code"] == code
    assert client.get(f"/v1/sim/lobbies/{code}", headers=h("pro")).json()["lobby"]["seats_filled"] == 2


def test_half_created_league_is_cleaned_up_when_seating_fails():
    client, backend, _ = make_app(lobby_backend=lobby.InMemoryLobbyBackend(missing={"sim_lobby_members.team_key"}))
    adult(client, "pro")
    assert create(client).json()["reason"] == fr.UNAVAILABLE
    assert backend.tables.get("sim_lobbies", []) == []


def test_requires_auth_except_preview():
    client, _, _ = make_app()
    for method, path, body in ROUTES:
        res = getattr(client, method)(path, **({"json": body} if body is not None else {}))
        assert res.status_code == (200 if "/preview/" in path else 401), path


def test_old_clients_and_old_routes_never_see_friends_leagues():
    client, _, _ = make_app(pro=("pro", "friend"))
    code = new_league(client)
    adult(client, "friend")
    assert client.get(f"/v1/sim/lobbies/{code}", headers=h("friend")).json()["reason"] == "lobby_not_found"
    for method, path in (("post", "join"), ("post", "start"), ("post", "enter"), ("post", "leave"), ("delete", "")):
        res = getattr(client, method)(f"/v1/sim/lobbies/{code}/{path}".rstrip("/"), headers=h("pro"))
        assert res.json()["reason"] == "lobby_not_found", path
    assert client.get("/v1/sim/lobbies/mine", headers=h("pro")).json()["lobbies"] == []
    assert client.get("/v1/sim/lobbies", headers=h("pro")).json()["lobbies"] == []
    assert len(client.get(f"{FL}/{code}", headers=h("pro")).json()["league"]["members"]) == 1  # untouched


def test_old_lobby_limit_ignores_friends_leagues():
    client, _, _ = make_app()
    new_league(client)
    out = client.post("/v1/sim/lobbies", json={"name": "Sim", "teams": 8, "team_name": "A"}, headers=h("pro")).json()
    assert out["ok"]


# ------------------------------------------------------------------ age check
def test_age_check_stores_only_the_result():
    client, backend, _ = make_app()
    adult(client, "pro")
    assert backend.tables["age_checks"][0].keys() == {"user_id", "result", "checked_at"}
    assert "1990" not in json.dumps(backend.tables, default=str) and backend.tables["age_checks"][0]["result"] == "13_plus"


def test_under_13_is_sticky_and_blocks_create_and_join():
    client, backend, _ = make_app(pro=("pro", "kid"))
    code = new_league(client)
    year = date.today().year - 10
    assert client.post("/v1/sim/age-check", json={"birth_month": 1, "birth_year": year}, headers=h("kid")).json()["age"] == "under_13"
    # a second try with an adult birthday cannot flip it
    assert client.post("/v1/sim/age-check", json={"birth_month": 1, "birth_year": 1990}, headers=h("kid")).json()["age"] == "under_13"
    assert client.get("/v1/sim/age-check", headers=h("kid")).json()["age"] == "under_13"
    assert create(client, "kid").json()["reason"] == "age_blocked"
    assert client.post(f"{FL}/{code}/join", json={}, headers=h("kid")).json()["reason"] == "age_blocked"
    assert [r["result"] for r in backend.tables["age_checks"] if r["user_id"] == "kid"] == ["under_13"]


def test_an_adult_answer_can_still_be_corrected_downward():
    client, _, _ = make_app()
    adult(client, "pro")
    year = date.today().year - 9
    assert client.post("/v1/sim/age-check", json={"birth_month": 1, "birth_year": year}, headers=h()).json()["age"] == "under_13"


def test_no_age_check_means_no_league_actions():
    client, _, _ = make_app(pro=("pro", "friend"))
    code = new_league(client)
    assert create(client, "fresh").json()["reason"] == "age_check_required"
    assert client.post(f"{FL}/{code}/join", json={}, headers=h("fresh")).json()["reason"] == "age_check_required"


def test_minimum_age_boundaries():
    today = date(2026, 12, 28)
    assert fr.age_result(11, 2013, today) == "13_plus"      # 13th birthday month is over
    assert fr.age_result(12, 2013, today) == "under_13"     # turns 13 this month: the day is unknown, so not yet
    assert fr.age_result(1, 2000, today) == "13_plus"
    assert fr.age_result(1, 2014, today) == "under_13"      # turns 13 in January 2027
    assert fr.age_result(12, 2025, today) == "under_13"
    assert fr.age_result(12, 2026, today) == "under_13"


@pytest.mark.parametrize("body", [
    {}, {"birth_month": 13, "birth_year": 1990}, {"birth_month": 0, "birth_year": 1990}, {"birth_month": 5, "birth_year": 1800},
    {"birth_month": 5, "birth_year": date.today().year + 1}, {"birth_month": "5", "birth_year": 1990},
    {"birth_month": True, "birth_year": 1990}, {"birth_month": 5.5, "birth_year": 1990}, {"birth_month": 1, "birth_year": None},
])
def test_age_check_validation(body):
    client, backend, _ = make_app()
    assert client.post("/v1/sim/age-check", json=body, headers=h()).status_code == 422
    assert backend.tables.get("age_checks", []) == []


# ------------------------------------------------------------------ create and view
def test_create_returns_code_commissioner_seat_and_no_ids():
    client, _, _ = make_app()
    adult(client, "pro")
    body = create(client, fav_team="kc", rules="custom").json()
    assert body["ok"], body
    lg = body["league"]
    assert len(lg["code"]) == 6 and lg["is_commissioner"] and lg["your_seat"] == 1 and lg["season"] == 2027
    assert lg["seats_filled"] == 1 and lg["seats_open"] == 7 and lg["rules"] == "custom"
    assert lg["members"] == [{"seat": 1, "is_you": True, "is_commissioner": True, "blocked": False,
                              "team_name": "Host FC", "fav_team": "KC", "practice_done": False}]
    assert "pro" not in json.dumps(lg) and "host_user_id" not in lg


def test_create_stores_host_first_name_only_and_a_practice_seed():
    client, backend, _ = make_app()
    new_league(client, display_name="Maya Jones")
    row = backend.tables["sim_lobbies"][0]
    assert row["host_first_name"] == "Maya" and row["kind"] == "friends" and row["season"] == 2027
    assert row["visibility"] == "invite" and isinstance(row["practice_seed"], int) and row.get("started_at") is None


@pytest.mark.parametrize("bad", [
    {"name": ""}, {"name": "x" * 31}, {"teams": 11}, {"teams": True}, {"rules": "wild"}, {"sport": "baseball"},
    {"team_name": "t" * 41}, {"fav_team": "ZZZ"}, {"name": 5}, {"team_name": ["a"]},
])
def test_create_validation(bad):
    client, backend, _ = make_app()
    adult(client, "pro")
    assert create(client, **bad).status_code == 422
    assert backend.tables.get("sim_lobbies", []) == []


@pytest.mark.parametrize("field,value", [
    ("name", "Fuck League"), ("name", "sh1t happens"), ("name", "join www.bad.com"), ("name", "me@mail.com"),
    ("team_name", "Fuck Yeah"), ("team_name", "https://x.co/a"), ("team_name", "a@b"),
    ("name", "abcdefghij klmnopqrstuv fuck"),  # bad word past the cleaner's 24-char display limit
])
def test_names_are_filtered(field, value):
    client, backend, _ = make_app()
    adult(client, "pro")
    res = create(client, **{field: value}).json()
    assert res["reason"] == "name_not_allowed" and res["field"] == field
    assert backend.tables.get("sim_lobbies", []) == []


@pytest.mark.parametrize("name", ["Waffle Kings", "Dickerson Fan Club", "Sunday Regulars", "The Bucky's"])
def test_real_names_pass_the_filter(name):
    client, _, _ = make_app()
    adult(client, "pro")
    assert create(client, name=name, team_name=name).json()["ok"]


@pytest.mark.xfail(strict=True, reason="The shared community cleaner matches the stem 'cunt' inside words (the Scunthorpe problem); "
                                       "friends leagues use it as-is. Flips to XPASS, and fails, once the cleaner is fixed.")
def test_scunthorpe_style_names_known_cleaner_limitation():
    client, _, _ = make_app()
    adult(client, "pro")
    assert create(client, name="Scunthorpe United").json()["ok"]


def test_host_first_name_is_filtered_for_the_public_preview():
    assert fr.first_name("Fuckface Smith", name_is_clean) == "" and fr.first_name("  ", name_is_clean) == "" and fr.first_name(None, name_is_clean) == ""
    assert fr.first_name("Maya   Jones", name_is_clean) == "Maya" and len(fr.first_name("x" * 90, name_is_clean)) == 20


def test_options_shape_and_team_counts():
    client, _, _ = make_app()
    out = client.get(f"{FL}/options", headers=h()).json()
    assert out["team_counts"] == [8, 10, 12, 14] and out["can_create"] and out["rules"] == ["simple", "custom"]
    assert out["one_free_friends_league"] is False and out["min_age"] == 13


# ------------------------------------------------------------------ free / pro
def test_default_limit_is_todays_rule():
    client, _, _ = make_app(pro=("pro",), free_used=("spent",))
    adult(client, "free", "spent")
    assert create(client, "free").json()["ok"]                              # one free sim season to try it
    assert create(client, "free", name="Two").json()["reason"] == "lobby_limit_reached"
    spent = create(client, "spent").json()
    assert spent["reason"] == "premium_required" and spent["upsell"]["title"] == "Creating a league needs Pro"
    assert not client.get(f"{FL}/options", headers=h("spent")).json()["can_create"]


def test_pro_can_host_up_to_the_pro_limit():
    client, _, _ = make_app()
    adult(client, "pro")
    outs = [create(client, name=f"L{i}").json() for i in range(lobby.MAX_HOSTED_PRO + 1)]
    assert [o["ok"] for o in outs] == [True] * lobby.MAX_HOSTED_PRO + [False]
    assert outs[-1]["reason"] == "lobby_limit_reached"


def test_one_free_flag_lets_a_free_user_host_one_even_after_their_free_season(monkeypatch):
    monkeypatch.setenv(fr.ENV_ONE_FREE, "1")
    client, _, _ = make_app(pro=("pro",), free_used=("spent",))
    adult(client, "spent")
    assert client.get(f"{FL}/options", headers=h("spent")).json()["one_free_friends_league"] is True
    assert create(client, "spent").json()["ok"]
    assert create(client, "spent", name="Two").json()["reason"] == "lobby_limit_reached"  # still only one for Free


def test_friends_league_does_not_use_up_the_sim_lobby_slot_or_vice_versa():
    client, _, _ = make_app()
    adult(client, "free")
    assert client.post("/v1/sim/lobbies", json={"name": "Sim", "teams": 8, "team_name": "A"}, headers=h("free")).json()["ok"]
    assert create(client, "free").json()["ok"]


# ------------------------------------------------------------------ preview
def test_preview_returns_exactly_four_facts_without_login():
    client, _, _ = make_app(pro=("pro", "friend"))
    code = new_league(client, team_name="Secret Squad Name")
    join(client, code, "friend", "Friend Secret FC")
    res = client.get(f"{FL}/preview/{code.lower()}")  # no Authorization header
    assert res.status_code == 200
    assert res.json() == {"ok": True, "reason": "", "league_name": "Sunday Regulars", "host_first_name": "Maya",
                          "seats_filled": 2, "seats_total": 8}
    text = res.text
    for secret in ("Secret", "Squad", "pro", "friend", "Jones", "user_id", "host_user_id", "seat"):
        assert secret not in text.replace("seats_filled", "").replace("seats_total", ""), secret


@pytest.mark.parametrize("code", ["", "ABC", "ABCDEFG", "ABCDE0", "ABCDEI", "!!!!!!", "zzzzzz"])
def test_preview_bad_or_unknown_codes_are_one_boring_answer(code):
    client, _, _ = make_app()
    res = client.get(f"{FL}/preview/{code or '%20'}")
    assert res.status_code in (200, 404)
    if res.status_code == 200:
        assert res.json() == {"ok": False, "reason": "league_not_found"}


def test_preview_does_not_reveal_plain_sim_lobbies():
    client, _, _ = make_app()
    old = client.post("/v1/sim/lobbies", json={"name": "Old", "teams": 8, "team_name": "A"}, headers=h()).json()["lobby"]["code"]
    assert client.get(f"{FL}/preview/{old}").json() == {"ok": False, "reason": "league_not_found"}


def test_preview_is_rate_limited_per_address():
    client, _, _ = make_app()
    code = new_league(client)
    codes = [client.get(f"{FL}/preview/{code}").status_code for _ in range(35)]
    assert codes[:30] == [200] * 30 and codes[30:] == [429] * 5
    limited = client.get(f"{FL}/preview/{code}")
    assert limited.json() == {"ok": False, "reason": "rate_limited"} and int(limited.headers["Retry-After"]) >= 1


def test_preview_uses_the_services_shared_limiter_and_address():
    seen = []

    def hit(key, limit, window):
        seen.append((key, limit, window))
        return False, 12.0

    client, _, _ = make_app(rate_hit=hit, client_ip=lambda request: "9.9.9.9")
    res = client.get(f"{FL}/preview/ABCDEF")
    assert res.status_code == 429 and res.headers["Retry-After"] == "13"
    assert seen == [("friend_preview|9.9.9.9", 30, 60)]


# ------------------------------------------------------------------ join, seats, concurrency
def test_join_by_code_gets_the_next_seat_and_members_list_hides_ids():
    client, _, _ = make_app(pro=("pro", "a"))
    code = new_league(client)
    out = join(client, code, "a", "Alpha")
    assert out["ok"] and out["league"]["your_seat"] == 2 and out["league"]["seats_filled"] == 2
    lg = client.get(f"{FL}/{code}", headers=h("pro")).json()["league"]
    assert [(m["seat"], m["team_name"]) for m in lg["members"]] == [(1, "Host FC"), (2, "Alpha")]
    assert "\"a\"" not in json.dumps(lg) and [m["is_you"] for m in lg["members"]] == [True, False]
    assert [x["code"] for x in client.get(f"{FL}/mine", headers=h("a")).json()["leagues"]] == [code]


def test_join_is_idempotent_for_the_same_person():
    client, backend, _ = make_app()
    code = new_league(client)
    again = client.post(f"{FL}/{code}/join", json={}, headers=h("pro")).json()
    assert again["reason"] == "already_joined" and again["league"]["seats_filled"] == 1
    assert join(client, code, "a")["ok"]
    assert join(client, code, "a")["reason"] == "already_joined"
    assert len(backend.tables["sim_lobby_members"]) == 2


def test_double_tap_join_from_one_person_makes_one_seat():
    client, backend, _ = make_app()
    code = new_league(client)
    adult(client, "dbl")
    with ThreadPoolExecutor(6) as ex:
        res = list(ex.map(lambda _: client.post(f"{FL}/{code}/join", json={}, headers=h("dbl")).json(), range(6)))
    assert sum(1 for r in res if r["ok"]) == 1 and {r["reason"] for r in res} <= {"", "already_joined"}
    assert sorted(m["seat"] for m in backend.tables["sim_lobby_members"]) == [1, 2]


def test_two_people_taking_the_last_seat_gives_exactly_one_winner():
    client, backend, _ = make_app()
    code = new_league(client, teams=8)
    for i in range(6):
        assert join(client, code, f"f{i}")["ok"]
    racers = ["r1", "r2", "r3", "r4"]
    adult(client, *racers)
    with ThreadPoolExecutor(4) as ex:
        res = list(ex.map(lambda u: client.post(f"{FL}/{code}/join", json={}, headers=h(u)).json(), racers))
    assert sum(1 for r in res if r["ok"]) == 1
    assert sorted(r["reason"] for r in res if not r["ok"]) == ["league_full"] * 3
    seats = [m["seat"] for m in backend.tables["sim_lobby_members"]]
    assert sorted(seats) == list(range(1, 9)) and len(set(seats)) == 8


def test_many_racers_for_few_seats_never_overfill():
    client, backend, _ = make_app()
    code = new_league(client, teams=8)
    for i in range(3):
        join(client, code, f"f{i}")
    racers = [f"r{i}" for i in range(12)]
    adult(client, *racers)
    with ThreadPoolExecutor(12) as ex:
        res = list(ex.map(lambda u: client.post(f"{FL}/{code}/join", json={}, headers=h(u)).json(), racers))
    assert sum(1 for r in res if r["ok"]) == 4
    seats = [m["seat"] for m in backend.tables["sim_lobby_members"]]
    assert sorted(seats) == list(range(1, 9))


def test_in_memory_store_unique_seat_is_what_decides_the_race():
    backend = lobby.InMemoryLobbyBackend()
    row = {"lobby_id": "L", "user_id": "u1", "seat": 2, "team_key": "a"}
    assert backend.insert(lobby.MEMBERS, row) == (True, "")
    assert backend.insert(lobby.MEMBERS, {**row, "user_id": "u2", "team_key": "b"})[1] == CONFLICT
    assert backend.insert(lobby.MEMBERS, {"lobby_id": "L", "user_id": "u3"}) == (True, "")   # old rows: NULL seat is fine
    assert backend.insert(lobby.MEMBERS, {"lobby_id": "L", "user_id": "u4"}) == (True, "")


def test_full_league_and_duplicate_team_names():
    client, _, _ = make_app()
    code = new_league(client, teams=8, team_name="Waffles")
    assert join(client, code, "a", "WAFFLES")["reason"] == "team_name_taken"
    assert join(client, code, "a", "Pancakes")["ok"]
    for i in range(6):
        assert join(client, code, f"f{i}")["ok"]
    assert join(client, code, "late")["reason"] == "league_full"


def test_default_team_names_do_not_collide():
    client, _, _ = make_app()
    code = new_league(client, team_name="")
    names = [join(client, code, f"f{i}")["league"]["members"][-1]["team_name"] for i in range(3)]
    assert len(set(names)) == 3 and names[0] == "Team 2"


def test_join_validation_and_bad_codes():
    client, _, _ = make_app()
    code = new_league(client)
    adult(client, "a")
    assert client.post(f"{FL}/{code}/join", json={"team_name": "x" * 41}, headers=h("a")).status_code == 422
    assert client.post(f"{FL}/{code}/join", json={"fav_team": "ZZZ"}, headers=h("a")).status_code == 422
    assert client.post(f"{FL}/{code}/join", json={"team_name": "Fuck Off"}, headers=h("a")).json()["reason"] == "name_not_allowed"
    for bad in ("ABCDEF", "short", "ABCDE0", "%20"):
        assert client.post(f"{FL}/{bad}/join", json={}, headers=h("a")).json()["reason"] == "league_not_found"


# ------------------------------------------------------------------ membership checks on every route
def test_every_member_route_refuses_a_stranger():
    client, backend, _ = make_app(pro=("pro", "stranger"))
    code = new_league(client)
    adult(client, "stranger")
    before = json.dumps(backend.tables, default=str, sort_keys=True)
    calls = [
        ("get", f"{FL}/{code}", None), ("post", f"{FL}/{code}/leave", None), ("delete", f"{FL}/{code}/members/1", None),
        ("put", f"{FL}/{code}/favorite-team", {"fav_team": "KC"}), ("post", f"{FL}/{code}/practice", None),
        ("post", f"{FL}/{code}/report", {"target_kind": "league_name", "reason": "rude"}),
        ("post", f"{FL}/{code}/blocks/1", None), ("delete", f"{FL}/{code}/blocks/1", None),
    ]
    for method, path, body in calls:
        res = call(client, method, path, body, user="stranger")
        assert res.status_code == 200 and res.json() == {"ok": False, "reason": "not_member"}, path
    assert json.dumps(backend.tables, default=str, sort_keys=True) == before
    assert client.get(f"{FL}/mine", headers=h("stranger")).json()["leagues"] == []


def test_every_member_route_answers_unknown_league():
    client, _, _ = make_app()
    adult(client, "pro")
    for method, path, body in ROUTES[8:]:
        if "/join" in path or "preview" in path:
            continue
        assert call(client, method, path, body).json()["reason"] == "league_not_found", path


# ------------------------------------------------------------------ leave, remove, ban
def test_leave_keeps_other_seats_and_a_later_joiner_takes_the_freed_seat():
    client, _, _ = make_app()
    code = new_league(client)
    for u in ("a", "b", "c"):
        join(client, code, u)
    assert client.post(f"{FL}/{code}/leave", headers=h("b")).json() == {"ok": True, "reason": ""}
    lg = client.get(f"{FL}/{code}", headers=h("pro")).json()["league"]
    assert [m["seat"] for m in lg["members"]] == [1, 2, 4]
    assert join(client, code, "d")["league"]["your_seat"] == 3
    assert client.get(f"{FL}/{code}", headers=h("b")).json()["reason"] == "not_member"
    assert join(client, code, "b")["ok"]  # leaving is not a ban


def test_commissioner_cannot_leave():
    client, _, _ = make_app()
    code = new_league(client)
    assert client.post(f"{FL}/{code}/leave", headers=h("pro")).json()["reason"] == "host_cannot_leave"


def test_commissioner_removes_a_member_who_then_cannot_rejoin():
    client, backend, _ = make_app()
    code = new_league(client)
    join(client, code, "a")
    join(client, code, "b")
    out = client.delete(f"{FL}/{code}/members/2", headers=h("pro")).json()
    assert out["ok"] and [m["seat"] for m in out["league"]["members"]] == [1, 3]
    assert backend.tables["sim_lobby_removed"][0]["user_id"] == "a"
    assert client.post(f"{FL}/{code}/join", json={}, headers=h("a")).json()["reason"] == "removed_from_league"
    assert client.get(f"{FL}/{code}", headers=h("a")).json()["reason"] == "not_member"
    assert client.post(f"{FL}/{code}/practice", headers=h("a")).json()["reason"] == "not_member"
    assert join(client, code, "b")["reason"] == "already_joined"  # others are unaffected


def test_only_the_commissioner_can_remove():
    client, _, _ = make_app()
    code = new_league(client)
    join(client, code, "a")
    join(client, code, "b")
    assert client.delete(f"{FL}/{code}/members/3", headers=h("a")).json()["reason"] == "not_commissioner"
    assert client.delete(f"{FL}/{code}/members/1", headers=h("pro")).json()["reason"] == "cannot_remove_self"
    assert client.delete(f"{FL}/{code}/members/7", headers=h("pro")).json()["reason"] == "seat_empty"
    assert len(client.get(f"{FL}/{code}", headers=h("pro")).json()["league"]["members"]) == 3


def test_removed_person_is_banned_only_from_that_league():
    client, _, _ = make_app()
    one, two = new_league(client), None
    adult(client, "pro")
    two = create(client, name="Other").json()["league"]["code"]
    join(client, one, "a")
    client.delete(f"{FL}/{one}/members/2", headers=h("pro"))
    assert join(client, two, "a")["ok"]


# ------------------------------------------------------------------ practice
def test_practice_gives_each_member_their_own_copy_without_locking_the_league():
    client, backend, game_backend = make_app(pro=("pro", "a", "b"))
    code = new_league(client)
    join(client, code, "a")
    first = client.post(f"{FL}/{code}/practice", headers=h("pro")).json()
    assert first["ok"], first
    assert join(client, code, "b")["ok"]                                  # still open after someone practised
    second = client.post(f"{FL}/{code}/practice", headers=h("a")).json()
    third = client.post(f"{FL}/{code}/practice", headers=h("b")).json()
    assert second["ok"] and third["ok"], (second, third)
    games = {u: next(m for m in x["league"]["practice"].items() if m[0] == "game_id")[1]
             for u, x in (("pro", first), ("a", second), ("b", third))}
    assert len(set(games.values())) == 3 and all(games.values())
    lobby_row = backend.tables["sim_lobbies"][0]
    assert not lobby_row.get("started_at") and not lobby_row.get("seed")  # never locked
    saves = game_backend.tables["sim_games"]
    assert len(saves) == 3 and {g["seed"] for g in saves} == {lobby_row["practice_seed"]}
    slots = {u: next(g for g in saves if g["id"] == gid)["snapshot"]["settings"]["user_slot"] for u, gid in games.items()}
    assert slots == {"pro": 1, "a": 2, "b": 3}
    assert join(client, code, "late")["ok"]


def test_practice_is_idempotent_and_survives_double_taps():
    client, _, game_backend = make_app(pro=("pro", "a"))
    code = new_league(client)
    with ThreadPoolExecutor(5) as ex:
        res = list(ex.map(lambda _: client.post(f"{FL}/{code}/practice", headers=h("pro")).json(), range(5)))
    assert all(r["reason"] in ("", "practice_in_progress") for r in res) and any(r["ok"] for r in res)
    again = client.post(f"{FL}/{code}/practice", headers=h("pro")).json()
    assert again["ok"] and again["league"]["practice"]["done"]
    assert len(game_backend.tables["sim_games"]) == 1


def test_practice_does_not_use_the_start_route_or_the_free_season_claim():
    client, backend, game_backend = make_app(pro=("a",))
    code = new_league(client, user="a")
    client.post(f"{FL}/{code}/practice", headers=h("a"))
    assert game_backend.tables.get("sim_free_season_claims", []) == []
    assert client.post(f"/v1/sim/lobbies/{code}/start", headers=h("a")).json()["reason"] == "lobby_not_found"


def test_practice_failure_releases_the_claim_so_it_can_be_retried(monkeypatch):
    client, backend, game_backend = make_app()
    code = new_league(client)
    game_backend.tables["sim_games"] = [{"id": f"g{i}", "user_id": "pro"} for i in range(3)]  # at the game limit
    out = client.post(f"{FL}/{code}/practice", headers=h()).json()
    assert out["reason"] == "game_limit_reached"
    member = backend.tables["sim_lobby_members"][0]
    assert member["practice_claim"] is None and member.get("practice_game_id") is None


def test_stale_practice_claim_can_be_taken_over_but_a_fresh_one_cannot():
    client, backend, _ = make_app()
    code = new_league(client)
    fs = fr.FriendStore(lobby.LobbyStore(backend))
    lid = backend.tables["sim_lobbies"][0]["id"]
    assert fs.claim_practice(lid, "pro") is True
    assert fs.claim_practice(lid, "pro") is False
    assert fs.claim_practice(lid, "pro", stale_after=0) is True
    assert client.post(f"{FL}/{code}/practice", headers=h()).json()["reason"] == "practice_in_progress"


def test_member_view_shows_practice_progress_for_others_without_game_ids():
    client, _, _ = make_app(pro=("pro", "a"))
    code = new_league(client)
    join(client, code, "a")
    client.post(f"{FL}/{code}/practice", headers=h("a"))
    lg = client.get(f"{FL}/{code}", headers=h("pro")).json()["league"]
    assert [m["practice_done"] for m in lg["members"]] == [False, True] and lg["practice"] == {"done": False, "game_id": None}


# ------------------------------------------------------------------ favourite team
def test_favourite_team_set_and_cleared_and_validated():
    client, _, _ = make_app()
    code = new_league(client)
    assert client.put(f"{FL}/{code}/favorite-team", json={"fav_team": "buf"}, headers=h()).json()["league"]["members"][0]["fav_team"] == "BUF"
    assert client.put(f"{FL}/{code}/favorite-team", json={"fav_team": None}, headers=h()).json()["league"]["members"][0]["fav_team"] is None
    assert client.put(f"{FL}/{code}/favorite-team", json={"fav_team": "XYZ"}, headers=h()).status_code == 422


# ------------------------------------------------------------------ report and block
def test_report_copies_the_text_from_the_server_and_checks_membership():
    client, backend, _ = make_app()
    code = new_league(client)
    join(client, code, "a", "Rude Team")
    ok = client.post(f"{FL}/{code}/report", json={"target_kind": "team_name", "seat": 2, "reason": "rude",
                                                  "target_text": "forged"}, headers=h("pro")).json()
    assert ok == {"ok": True, "reason": ""}
    row = backend.tables["league_reports"][0]
    assert row["target_text"] == "Rude Team" and row["target_user_id"] == "a" and row["reporter_id"] == "pro"
    assert row["status"] == "open" and row["target_kind"] == "team_name"
    client.post(f"{FL}/{code}/report", json={"target_kind": "league_name", "reason": "spam"}, headers=h("a"))
    assert backend.tables["league_reports"][1]["target_text"] == "Sunday Regulars" and backend.tables["league_reports"][1]["target_user_id"] is None


@pytest.mark.parametrize("body,status", [
    ({"target_kind": "nope", "reason": "rude"}, 422), ({"target_kind": "league_name", "reason": "nope"}, 422),
    ({"target_kind": "member", "reason": "rude"}, 422), ({"target_kind": "member", "reason": "rude", "seat": "2"}, 422),
    ({"target_kind": "member", "reason": "rude", "seat": True}, 422), ({}, 422),
])
def test_report_validation(body, status):
    client, backend, _ = make_app()
    code = new_league(client)
    assert client.post(f"{FL}/{code}/report", json=body, headers=h()).status_code == status
    assert backend.tables.get("league_reports", []) == []


def test_report_targets_must_be_real_other_members():
    client, _, _ = make_app()
    code = new_league(client)
    assert client.post(f"{FL}/{code}/report", json={"target_kind": "member", "seat": 1, "reason": "rude"}, headers=h()).json()["reason"] == "cannot_target_self"
    assert client.post(f"{FL}/{code}/report", json={"target_kind": "member", "seat": 5, "reason": "rude"}, headers=h()).json()["reason"] == "seat_empty"


def test_report_is_rate_limited_per_hour():
    client, backend, _ = make_app()
    code = new_league(client)
    res = [client.post(f"{FL}/{code}/report", json={"target_kind": "league_name", "reason": "spam"}, headers=h()) for _ in range(12)]
    assert [r.status_code for r in res] == [200] * 10 + [429] * 2 and len(backend.tables["league_reports"]) == 10
    other = client.post(f"{FL}/{code}/report", json={"target_kind": "league_name", "reason": "spam"}, headers=h("pro"))
    assert other.status_code == 429


def test_block_hides_the_name_from_the_blocker_only():
    client, _, _ = make_app(pro=("pro", "a"))
    code = new_league(client)
    join(client, code, "a", "Annoying")
    out = client.post(f"{FL}/{code}/blocks/2", headers=h("pro")).json()
    assert out["ok"] and out["league"]["members"][1]["team_name"] == fr.BLOCKED_NAME and out["league"]["members"][1]["blocked"]
    assert "Annoying" not in json.dumps(client.get(f"{FL}/{code}", headers=h("pro")).json())
    assert client.get(f"{FL}/{code}", headers=h("a")).json()["league"]["members"][1]["team_name"] == "Annoying"
    assert client.post(f"{FL}/{code}/blocks/2", headers=h("pro")).json()["ok"]  # idempotent
    un = client.delete(f"{FL}/{code}/blocks/2", headers=h("pro")).json()
    assert un["league"]["members"][1]["team_name"] == "Annoying"


def test_cannot_block_yourself_or_an_empty_seat():
    client, _, _ = make_app()
    code = new_league(client)
    assert client.post(f"{FL}/{code}/blocks/1", headers=h()).json()["reason"] == "cannot_target_self"
    assert client.post(f"{FL}/{code}/blocks/6", headers=h()).json()["reason"] == "seat_empty"


# ------------------------------------------------------------------ lessons
def test_learn_progress_roundtrip_and_validation():
    client, backend, _ = make_app()
    assert client.get("/v1/sim/learn-progress", headers=h()).json()["done"] == []
    assert client.put("/v1/sim/learn-progress", json={"lesson_key": "points"}, headers=h()).json()["done"] == ["points"]
    client.put("/v1/sim/learn-progress", json={"lesson_key": "points"}, headers=h())
    out = client.put("/v1/sim/learn-progress", json={"lesson_key": "lineup"}, headers=h()).json()
    assert out["done"] == ["lineup", "points"] and len(backend.tables["learn_progress"]) == 2
    assert client.get("/v1/sim/learn-progress", headers=h("other")).json()["done"] == []
    for bad in ({}, {"lesson_key": "nope"}, {"lesson_key": 5}, {"lesson_key": ["lineup"]}):
        assert client.put("/v1/sim/learn-progress", json=bad, headers=h()).status_code == 422


def test_no_name_filter_means_not_available():
    client, _, _ = make_app(text_ok=None)
    assert create(client).json()["reason"] == fr.UNAVAILABLE


def test_only_the_commissioner_can_close_a_league_and_it_frees_their_slot():
    client, _, _ = make_app(pro=())
    code = new_league(client, "pro")
    assert join(client, code, "friend")["ok"]
    assert client.delete(f"{FL}/{code}", headers=h("friend")).json()["reason"] == "not_commissioner"
    assert client.delete(f"{FL}/{code}", headers=h("stranger")).json()["reason"] == "not_member"
    assert create(client).json()["reason"] == "lobby_limit_reached"
    assert client.delete(f"{FL}/{code}", headers=h()).json()["ok"]
    assert client.get(f"{FL}/{code}", headers=h("friend")).json()["reason"] == "league_not_found"
    assert client.get(f"{FL}/mine", headers=h("friend")).json()["leagues"] == []
    assert create(client).json()["ok"]


# ------------------------------------------------------------------ only the creator needs Pro
def test_only_the_creator_ever_needs_pro():
    """Decided 2026-12-29: making a friends league is what needs Pro (after one free season). A friend on Free, even one
    whose free sim season is spent, joins and plays every week without ever meeting the paywall."""

    from tests.test_sim_game_api import advance, finish_draft

    client, _, _ = make_app(pro=("pro",), free_used=("friend",))
    code = new_league(client)
    join(client, code, "friend", "Friend FC")
    out = client.post(f"{FL}/{code}/practice", headers=h("friend")).json()
    assert out["ok"], out
    gid = out["league"]["practice"]["game_id"]
    finish_draft(client, gid, "friend")
    weeks = 0
    for _ in range(40):
        res = advance(client, gid, "friend")
        assert res["reason"] != "premium_required", res
        if res["reason"] == "season_complete":
            break
        assert res["preview"]["paywalled"] is False
        weeks += 1
    assert weeks >= 14
    assert create(client, "friend").json()["reason"] == "premium_required"  # their own league does need Pro
