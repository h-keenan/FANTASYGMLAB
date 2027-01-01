"""API surface for typed-in teams: create / read / update / delete, caps, ownership, limits, and what a one-roster league can
and cannot answer.

Supabase is replaced by a small fake that, like the real row-level rules, only ever lets a token read or write its owner's
rows. Every player is made up.
"""

from __future__ import annotations

import re
import time
from types import SimpleNamespace
from urllib.parse import quote

import pandas as pd
import pytest

from modules import manual_leagues

from datetime import date

from modules import season_clock

_SEASON = season_clock.current_season(date.today())
TOKENS = {"tok-a": "user-a", "tok-b": "user-b", "tok-pro": "user-pro"}
ENTITLEMENT = {"user-a": "free", "user-b": "free", "user-pro": "pro"}


def _frame() -> pd.DataFrame:
    rows = []

    def add(pid, name, pos, team, score, **extra):
        rows.append(
            {
                "player_id": pid, "canonical_player_id": pid, "name": name, "position": pos, "team": team, "age": 26,
                "years_exp": 4, "status": "Active", "injury_status": None, "active": True, "stats_season": _SEASON, "score": score,
                "dynasty_score": score, "value_score": score, "rebuild_score": score, **extra,
            }
        )

    add("q1", "Rex Vandermeer", "QB", "KC", 5000)
    add("r1", "Tobias Okonkwo-Reyes", "RB", "BUF", 4200)
    add("r2", "Ollie Fenwick", "RB", "GB", 3000)
    add("r3", "Hugo Pellegrino", "RB", "NO", 1500)
    add("w1", "Dax Calloway", "WR", "SEA", 4800)
    add("w2", "Nia Thornbury", "WR", "MIA", 3500)
    add("w3", "Cal Ostrander", "WR", "DEN", 2500)
    add("t1", "Milo Brantley", "TE", "DET", 3200)
    add("k1", "Jules Pemberton", "K", "BAL", 800)
    # Everyone else: players who are not on the typed-in team (some of them taken in the real league, which we cannot see).
    add("fa_rb", "Lars Whitcombe", "RB", "SF", 3900)
    add("fa_wr", "Ines Radcliffe", "WR", "LAC", 3600)
    add("fa_te", "Bram Tillery", "TE", "CLE", 2800)
    add("fa_qb", "Fenn Ashgrove", "QB", "TB", 4100)
    return pd.DataFrame(rows)


MY_PLAYERS = ["q1", "r1", "r2", "r3", "w1", "w2", "w3", "t1", "k1"]


@pytest.fixture
def world(monkeypatch):
    pytest.importorskip("httpx")
    from fastapi import Header, HTTPException
    from fastapi.testclient import TestClient

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    from services import mobile_api_service as svc

    frame = _frame()
    monkeypatch.setattr(manual_leagues, "players_frame_provider", lambda: frame.copy())
    monkeypatch.setattr(manual_leagues, "sleeper_players_provider", lambda: {})
    manual_leagues.clear_player_index()
    manual_leagues.clear_snapshot_cache()
    svc.external_leagues.clear_snapshot_caches()
    # The advice engines read the same player table through modules.rankings (a throwaway frame, never data/players.db).
    monkeypatch.setattr("modules.rankings.load_players", lambda *a, **k: frame.copy())
    for module in ("modules.player_eligibility", "modules.player_state_authority"):
        monkeypatch.setattr(f"{module}.filter_current_fantasy_players", lambda df, **kwargs: df)

    # --- fake Supabase: rows are reachable only through their owner's token ---
    settings: dict[str, dict] = {}
    saved: dict[str, list[dict]] = {}
    calls = SimpleNamespace(settings_reads=0, writes=[])

    def owner(token: str) -> str:
        return TOKENS.get(token, "")

    def fake_user(authorization: str | None = Header(default=None)):
        token = (authorization or "").replace("Bearer ", "").strip()
        if token not in TOKENS:
            raise HTTPException(status_code=401, detail="Invalid or expired session.")
        return {"id": TOKENS[token], "email": f"{TOKENS[token]}@example.com", "_access_token": token}

    monkeypatch.setitem(svc.app.dependency_overrides, svc.require_user, fake_user)
    monkeypatch.setattr(svc, "_resolve_manual_login", lambda token: (TOKENS[token], token) if token in TOKENS else None)
    monkeypatch.setattr(
        svc, "_fetch_profile_fields",
        lambda config, user_id, token, *a, **k: {"entitlement": ENTITLEMENT.get(user_id, "free"), "sleeper_username": "", "status": "ok"},
    )

    def fetch_user_settings(config, access_token, *, user_id):
        calls.settings_reads += 1
        return {"user_id": owner(access_token), "settings": dict(settings.get(owner(access_token), {}))}, ""

    def upsert_user_settings(config, access_token, payload):
        who = owner(access_token)
        calls.writes.append((who, dict(payload["settings"])))
        settings[who] = dict(payload["settings"])
        return who != "", ""

    def fetch_rows(config, access_token, table, *, user_id, extra_query="", **_k):
        return [dict(r) for r in saved.get(owner(access_token), [])], ""

    def upsert_saved_league(config, access_token, payload):
        rows = saved.setdefault(owner(access_token), [])
        for row in rows:
            if row["league_id"] == payload["league_id"]:
                row.update({k: v for k, v in payload.items() if k != "is_default" or v})
                return True, ""
        if payload.get("is_default"):
            for row in rows:
                row["is_default"] = False
        rows.append(dict(payload))
        return True, ""

    def delete_rows(config, access_token, table, *, query, **_k):
        match = re.search(r"league_id=eq\.(.+)$", query)
        who = owner(access_token)
        saved[who] = [r for r in saved.get(who, []) if r["league_id"] != match.group(1)]
        return True, ""

    monkeypatch.setattr(svc.account_store, "fetch_user_settings", fetch_user_settings)
    monkeypatch.setattr(svc.account_store, "upsert_user_settings", upsert_user_settings)
    monkeypatch.setattr(svc.account_store, "fetch_rows", fetch_rows)
    monkeypatch.setattr(svc.account_store, "fetch_saved_leagues", lambda config, token, *, user_id: ([dict(r) for r in saved.get(owner(token), [])], ""))
    monkeypatch.setattr(svc.account_store, "upsert_saved_league", upsert_saved_league)
    monkeypatch.setattr(svc.account_store, "delete_rows", delete_rows)
    monkeypatch.setattr(svc, "_forget_saved_leagues_cache", lambda user_id: None)
    monkeypatch.setattr(svc, "_fetch_saved_leagues_cached", lambda config, token, user_id, include_archived=False: ([dict(r) for r in saved.get(owner(token), [])], ""))
    monkeypatch.setattr(svc.free_tier_ledger, "release_league_claims", lambda user_id: None)

    client = TestClient(svc.app)

    def call(method: str, path: str, token: str = "tok-a", **kwargs):
        return client.request(method, path, headers={"Authorization": f"Bearer {token}"}, **kwargs)

    yield SimpleNamespace(
        client=client, call=call, settings=settings, saved=saved, calls=calls, svc=svc, frame=frame, monkeypatch=monkeypatch
    )
    manual_leagues.clear_player_index()
    manual_leagues.clear_snapshot_cache()


def create(world, token="tok-a", **overrides):
    body = {"name": "Typed-in Squad", "team_name": "Vanderbolts", "players": MY_PLAYERS, "settings": {"teams": 10}}
    body.update(overrides)
    return world.call("POST", "/v1/manual-leagues", token, json=body)


def key_path(key: str, suffix: str = "") -> str:
    return f"/v1/leagues/{quote(key, safe='')}{suffix}"


SUPPORTED_SUFFIXES = {
    "", "/users", "/rosters", "/team-profiles", "/my-roster", "/my-team", "/rankings", "/players/search",
    "/players/{player_id}/rank", "/waivers", "/trade-analyzer", "/team-stance", "/alerts", "/alerts/read", "/draft-picks", "/settings-check", "/save",
}


def stored(world, user="user-a") -> dict:
    return world.settings.get(user, {}).get(manual_leagues.SETTINGS_KEY, {})


# --- parse endpoint ------------------------------------------------------------------------------------


def test_options_and_parse_need_a_signed_in_user_and_return_the_documented_shape(world):
    assert world.client.get("/v1/manual-leagues/options").status_code == 401
    assert world.client.post("/v1/manual-leagues/parse", json={"text": "Rex Vandermeer"}).status_code == 401

    options = world.call("GET", "/v1/manual-leagues/options").json()
    assert options["ok"] is True
    assert options["defaults"]["lineup"]["bench"] == 6 and options["scoring_presets"] == ["standard", "half_ppr", "ppr"]
    assert {item["feature"] for item in options["features"]} >= {"My Team", "Waivers", "Matchup"}

    body = world.call("POST", "/v1/manual-leagues/parse", json={"text": "QB\tRex Vandermeer KC QB Q\nDax Calloway\nNobody Atall\n"}).json()
    assert body["ok"] is True
    assert [m["player_id"] for m in body["matched"]] == ["q1", "w1"]
    assert body["matched"][0] == {"line": 1, "text": "Rex Vandermeer KC QB Q", "player_id": "q1", "name": "Rex Vandermeer", "position": "QB", "team": "KC"}
    assert body["unmatched"][0]["text"] == "Nobody Atall" and body["unmatched"][0]["reason"] == "no_match"
    assert {"uncertain", "unmatched_total", "ignored_count", "duplicate_count", "line_count"} <= set(body)


def test_parse_limits_and_rate_limit(world, monkeypatch):
    too_big = world.call("POST", "/v1/manual-leagues/parse", json={"text": "x" * (manual_leagues.MAX_TEXT_CHARS + 1)})
    assert too_big.status_code == 413 and too_big.json()["reason"] == "text_too_large"
    way_too_big = world.call("POST", "/v1/manual-leagues/parse", json={"text": "x" * (manual_leagues.MAX_TEXT_CHARS * 2 + 1)})
    assert way_too_big.status_code == 422
    many_lines = world.call("POST", "/v1/manual-leagues/parse", json={"text": "Rex Vandermeer\n" * (manual_leagues.MAX_LINES + 1)})
    assert many_lines.status_code == 413 and many_lines.json()["reason"] == "too_many_lines"
    assert world.call("POST", "/v1/manual-leagues/parse", json={"text": "  "}).json()["reason"] == "empty_text"

    monkeypatch.setenv("DYNASTYGM_FORCE_RATE_LIMIT", "1")
    monkeypatch.setattr(manual_leagues, "PARSE_RATE_LIMIT", (3, 60))
    # The limiter counts per clock minute: hold its clock still, so the calls can never fall on both sides of a minute.
    monkeypatch.setattr(world.svc, "time", SimpleNamespace(**{**vars(time), "time": lambda: 1_800_000_000.0}))
    world.svc._rate_limiter.reset()
    try:
        statuses = [world.call("POST", "/v1/manual-leagues/parse", json={"text": "Rex Vandermeer"}).status_code for _ in range(5)]
        assert statuses[:3] == [200, 200, 200] and statuses[3:] == [429, 429]
        limited = world.call("POST", "/v1/manual-leagues/parse", json={"text": "Rex Vandermeer"})
        assert limited.json()["reason"] == "rate_limited" and "Retry-After" in limited.headers
        # Another person is not slowed down by this one's bucket.
        assert world.call("POST", "/v1/manual-leagues/parse", "tok-b", json={"text": "Rex Vandermeer"}).status_code == 200
    finally:
        world.svc._rate_limiter.reset()


# --- create / read / update / delete ---------------------------------------------------------------------


def test_create_stores_only_confirmed_ids_and_settings_next_to_a_saved_row(world):
    world.settings["user-a"] = {"theme_mode": "dark"}
    body = create(world, settings={"teams": 10, "scoring": "half_ppr", "te_premium": True, "superflex": True, "format": "dynasty"}).json()
    assert body["ok"] is True and body["cap"] == 1
    key = body["league"]["league_id"]
    assert manual_leagues.is_league_key(key) and body["league"]["platform"] == "manual" and body["league"]["is_default"] is True
    view = body["manual_league"]
    assert view["settings"]["lineup"]["superflex"] == 1 and view["settings"]["te_premium"] is True
    assert [p["player_id"] for p in view["players"]] == MY_PLAYERS and view["players"][0]["name"] == "Rex Vandermeer"

    record = stored(world)[key]
    assert record["player_ids"] == MY_PLAYERS and record["settings"]["format"] == "dynasty"
    assert world.settings["user-a"]["theme_mode"] == "dark"  # the rest of the settings blob is untouched
    # Nothing but ids, names, settings and timestamps is stored: no pasted text of any kind.
    assert set(record) == {"name", "team_name", "season", "settings", "player_ids", "source_league_key", "created_at", "updated_at"}
    row = world.saved["user-a"][0]
    assert row["league_id"] == key and row["roster_id"] == "1" and row["sleeper_username"] == "" and row["league_name"] == "Typed-in Squad"


def test_the_existing_league_caps_count_typed_in_teams(world):
    assert create(world).json()["ok"] is True
    blocked = create(world).json()
    assert blocked == {"ok": False, "reason": "at_cap", "cap": 1}
    assert len(stored(world)) == 1 and len(world.saved["user-a"]) == 1  # nothing written for the refused team

    # A Free account whose one slot already holds a Sleeper league is at its cap too.
    world.saved["user-b"] = [{"user_id": "user-b", "league_id": "1234567890", "league_name": "Sleeper league"}]
    assert create(world, "tok-b").json()["reason"] == "at_cap" and stored(world, "user-b") == {}

    # Pro has no league cap today (modules.saved_leagues); a separate ceiling stops a runaway settings blob.
    for _ in range(manual_leagues.MAX_MANUAL_LEAGUES):
        assert create(world, "tok-pro").json()["ok"] is True
    extra = create(world, "tok-pro").json()
    assert extra["ok"] is False and extra["reason"] == "too_many_manual_leagues"
    assert len(stored(world, "user-pro")) == manual_leagues.MAX_MANUAL_LEAGUES
    # And a finite cap is honoured whatever the plan says (the same is_at_cap authority).
    world.monkeypatch.setattr(world.svc.saved_leagues, "max_leagues_for_entitlement", lambda entitlement: 3)
    world.saved["user-pro"] = world.saved["user-pro"][:3]
    assert create(world, "tok-pro").json()["reason"] == "at_cap"


def test_a_failed_saved_row_write_leaves_no_uncounted_team(world, monkeypatch):
    monkeypatch.setattr(world.svc.account_store, "upsert_saved_league", lambda *a, **k: (False, "down"))
    assert create(world).json() == {"ok": False, "reason": "not_available", "cap": 1}
    assert stored(world) == {}


@pytest.mark.parametrize(
    "overrides, reason",
    [
        ({"players": []}, "invalid_players"),
        ({"players": None}, "invalid_players"),
        ({"players": ["q1", "nobody-we-know"]}, "unknown_players"),
        ({"players": [f"p{n}" for n in range(manual_leagues.MAX_ROSTER_PLAYERS + 1)]}, "too_many_players"),
        ({"settings": {"teams": 1}}, "invalid_settings"),
        ({"settings": {"teams": 33}}, "invalid_settings"),
        ({"settings": {"teams": "twelve"}}, "invalid_settings"),
        ({"settings": {"scoring": "bonkers"}}, "invalid_settings"),
        ({"settings": {"format": "keeper"}}, "invalid_settings"),
        ({"settings": {"superflex": "yes"}}, "invalid_settings"),
        ({"settings": {"lineup": {"qb": 9}}}, "invalid_settings"),
        ({"settings": {"lineup": {"punter": 1}}}, "invalid_settings"),
        ({"settings": {"lineup": {"qb": 0, "rb": 0, "wr": 0, "te": 0, "flex": 0, "superflex": 0, "k": 0, "def": 0}}}, "invalid_settings"),
        ({"season": 1999}, "invalid_settings"),
    ],
)
def test_bad_players_and_settings_are_refused_clearly_and_nothing_is_stored(world, overrides, reason):
    response = create(world, **overrides)
    assert response.status_code in (413, 422)
    assert response.json()["reason"] == reason and response.json()["message"]
    assert stored(world) == {} and world.saved.get("user-a", []) == []


def test_read_update_and_delete(world):
    key = create(world).json()["league"]["league_id"]
    got = world.call("GET", f"/v1/manual-leagues/{quote(key, safe='')}").json()
    assert got["ok"] is True and got["manual_league"]["name"] == "Typed-in Squad"

    updated = world.call(
        "PUT", f"/v1/manual-leagues/{quote(key, safe='')}",
        json={"name": "Renamed", "players": ["q1", "w1"], "settings": {"scoring": "standard", "lineup": {"bench": 2}}},
    ).json()
    assert updated["ok"] is True
    view = updated["manual_league"]
    assert [p["player_id"] for p in view["players"]] == ["q1", "w1"] and view["name"] == "Renamed"
    assert view["settings"]["teams"] == 10 and view["settings"]["scoring"] == "standard" and view["settings"]["lineup"]["bench"] == 2
    assert view["settings"]["lineup"]["rb"] == 2  # left out, kept
    assert world.saved["user-a"][0]["league_name"] == "Renamed"
    # The league the engines read changed with it.
    assert world.call("GET", key_path(key, "/my-roster")).json()["roster"]["players"] == ["q1", "w1"]
    assert world.call("GET", key_path(key)).json()["league"]["scoring_settings"]["rec"] == 0.0

    assert world.call("PUT", f"/v1/manual-leagues/{quote(key, safe='')}", json={"settings": {"teams": 99}}).status_code == 422
    assert world.call("GET", f"/v1/manual-leagues/{quote(key, safe='')}").json()["manual_league"]["settings"]["teams"] == 10

    assert world.call("DELETE", f"/v1/manual-leagues/{quote(key, safe='')}").json()["ok"] is True
    assert stored(world) == {} and world.saved["user-a"] == []
    assert world.call("GET", f"/v1/manual-leagues/{quote(key, safe='')}").status_code == 404
    assert world.call("GET", key_path(key)).status_code == 404
    # A new team fits again (the cap counted the deleted one only while it existed).
    assert create(world).json()["ok"] is True


def test_removing_the_saved_league_the_usual_way_removes_the_stored_team_too(world):
    key = create(world).json()["league"]["league_id"]
    assert world.call("DELETE", key_path(key, "/save")).json()["ok"] is True
    assert stored(world) == {}


# --- ownership ---------------------------------------------------------------------------------------------


def test_nobody_can_read_or_change_someone_elses_typed_in_team(world):
    key = create(world).json()["league"]["league_id"]
    enc = quote(key, safe="")
    before = {k: dict(v) for k, v in stored(world).items()}

    assert world.client.get(f"/v1/manual-leagues/{enc}").status_code == 401
    assert world.call("GET", f"/v1/manual-leagues/{enc}", "bad-token").status_code == 401
    for method, kwargs in (("GET", {}), ("PUT", {"json": {"name": "Hijacked", "players": ["q1"]}}), ("DELETE", {})):
        response = world.call(method, f"/v1/manual-leagues/{enc}", "tok-b", **kwargs)
        assert response.status_code == 404 and response.json()["reason"] == "league_not_found", method
    # Not through the league routes either: B sees no league, no roster, no values built from A's players.
    assert world.call("GET", key_path(key), "tok-b").status_code == 404
    for suffix in ("/rosters", "/users", "/my-roster", "/my-team", "/waivers"):
        response = world.call("GET", key_path(key, suffix), "tok-b")
        body = response.json()
        assert "q1" not in str(body) and "Vandermeer" not in str(body), suffix

    # A's data is exactly as it was, and still works for A.
    assert stored(world) == before and stored(world, "user-b") == {}
    assert world.call("GET", key_path(key, "/my-roster")).json()["roster"]["players"] == MY_PLAYERS
    # An id cannot be chosen: the server always generates it, so no request can create into A's key.
    forged = create(world, "tok-pro", source_league_id=key).json()
    assert forged["league"]["league_id"] != key and stored(world) == before


def test_a_snapshot_is_never_served_across_users_even_from_cache(world):
    key = create(world).json()["league"]["league_id"]
    assert world.call("GET", key_path(key, "/rosters")).status_code == 200  # warms the cache for A
    body = world.call("GET", key_path(key, "/rosters"), "tok-b")
    assert "q1" not in str(body.json())
    assert world.call("GET", key_path(key), "tok-b").status_code == 404


def test_moving_a_broken_espn_league_never_deletes_or_overwrites_it(world):
    espn_key = "espn:123456:2026"
    espn_row = {"user_id": "user-pro", "league_id": espn_key, "league_name": "Broken ESPN", "roster_id": "4", "team_id": "4", "is_default": True}
    world.saved["user-pro"] = [dict(espn_row)]
    world.settings["user-pro"] = {"espn_note": "keep me"}

    created = create(world, "tok-pro", source_league_id=espn_key, name="Typed-in copy").json()
    assert created["ok"] is True
    new_key = created["league"]["league_id"]
    assert new_key != espn_key
    rows = {row["league_id"]: row for row in world.saved["user-pro"]}
    # The ESPN row is byte-for-byte what it was: same name, same team, still saved, still the default's owner.
    assert rows[espn_key] == espn_row
    assert world.settings["user-pro"]["espn_note"] == "keep me"
    assert stored(world, "user-pro")[new_key]["source_league_key"] == espn_key
    assert created["manual_league"]["source_league_id"] == espn_key
    # Deleting the typed-in copy leaves the ESPN league alone as well, and updating never rewrites the reference.
    world.call("PUT", f"/v1/manual-leagues/{quote(new_key, safe='')}", "tok-pro", json={"name": "Renamed copy"})
    assert stored(world, "user-pro")[new_key]["source_league_key"] == espn_key
    assert world.call("DELETE", f"/v1/manual-leagues/{quote(new_key, safe='')}", "tok-pro").json()["ok"] is True
    assert {row["league_id"] for row in world.saved["user-pro"]} == {espn_key}
    assert world.saved["user-pro"][0] == espn_row


# --- honest limits -------------------------------------------------------------------------------------------


def _league_routes(svc):
    seen = set()
    for route in svc.app.routes:
        path = getattr(route, "path", "")
        if not path.startswith("/v1/leagues/{league_id}"):
            continue
        suffix = path[len("/v1/leagues/{league_id}"):]
        for method in sorted(getattr(route, "methods", set()) - {"HEAD", "OPTIONS"}):
            seen.add((method, suffix))
    return sorted(seen)


def test_every_league_route_is_either_served_or_refused_with_a_clear_not_available(world):
    key = create(world).json()["league"]["league_id"]
    routes = _league_routes(world.svc)
    assert len(routes) > 60  # the whole league surface is covered, not a hand-picked list
    served = {suffix for _method, suffix in routes if manual_leagues.is_supported_league_route(re.sub(r"\{[^}]+\}", "x1", suffix))}
    assert served == SUPPORTED_SUFFIXES, "the supported list changed: update this list on purpose, with a test for the new route"
    for method, suffix in routes:
        concrete = re.sub(r"\{[^}]+\}", "x1", suffix)
        if manual_leagues.is_supported_league_route(concrete):
            continue
        response = world.call(method, key_path(key, concrete), json={} if method in ("POST", "PUT", "PATCH") else None)
        assert response.status_code == 409, (method, suffix, response.status_code)
        assert response.json() == {
            "ok": False,
            "error": "Not available for a typed-in team.",
            "detail": "Not available for a typed-in team.",
            "reason": "manual_not_supported",
            "platform": "manual",
        }, (method, suffix)


def test_the_league_payload_has_no_record_standings_or_opponents(world):
    key = create(world, settings={"teams": 12}).json()["league"]["league_id"]
    roster = world.call("GET", key_path(key, "/rosters")).json()["rosters"]
    assert len(roster) == 1 and roster[0]["settings"] == {}  # no 0-0 record, no points
    assert roster[0]["starters"] == []
    users = world.call("GET", key_path(key, "/users")).json()["users"]
    assert [u["display_name"] for u in users] == ["Vanderbolts"]
    league = world.call("GET", key_path(key)).json()["league"]
    assert league["manual"] is True and league["platform"] == "manual" and league["total_rosters"] == 12
    assert world.call("GET", key_path(key, "/draft-picks")).json() == {"ok": True, "picks": [], "reason": "manual_not_supported"}


def test_settings_become_the_leagues_scoring_and_lineup(world):
    plain = create(world, "tok-pro", settings={"scoring": "ppr", "format": "redraft"}).json()["league"]["league_id"]
    fancy = create(
        world, "tok-pro",
        settings={"scoring": "half_ppr", "te_premium": True, "superflex": True, "format": "dynasty", "teams": 14,
                  "lineup": {"qb": 1, "rb": 2, "wr": 3, "te": 1, "flex": 2, "k": 1, "def": 1, "bench": 7}},
    ).json()["league"]["league_id"]
    a = world.call("GET", key_path(plain), "tok-pro").json()["league"]
    b = world.call("GET", key_path(fancy), "tok-pro").json()["league"]
    assert a["scoring_settings"]["rec"] == 1.0 and "bonus_rec_te" not in a["scoring_settings"] and a["settings"]["type"] == 0
    assert b["scoring_settings"]["rec"] == 0.5 and b["scoring_settings"]["bonus_rec_te"] == 0.5 and b["settings"]["type"] == 2
    assert a["roster_positions"] == ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"] + ["BN"] * 6
    assert b["roster_positions"] == ["QB", "RB", "RB", "WR", "WR", "WR", "TE", "FLEX", "FLEX", "SUPER_FLEX", "K", "DEF"] + ["BN"] * 7
    assert b["total_rosters"] == 14
    # The same format detection every Sleeper league goes through reads these.
    from modules import league_value_settings

    detected = league_value_settings.detect_league_value_settings_from_payload(b)
    assert detected["scoring_format"] == "Half-PPR" and detected["te_premium"] is True and detected["league_format"] == "Dynasty"


# --- what works for a typed-in team ---------------------------------------------------------------------------


def test_lineup_advice_uses_the_typed_in_lineup_slots(world):
    key = create(world, settings={"lineup": {"qb": 1, "rb": 2, "wr": 2, "te": 1, "flex": 1, "k": 0, "bench": 6}}).json()["league"]["league_id"]
    body = world.call("GET", key_path(key, "/my-team")).json()
    assert body["ok"] is True and body["reason"] == "" and body["roster_id"] == "1"
    assert len(body["starters"]) == 7  # QB, 2 RB, 2 WR, TE, FLEX
    placed = {p["player_id"] for p in body["starters"]} | {p["player_id"] for p in body["bench"]}
    assert placed >= set(MY_PLAYERS) - {"k1"}
    assert {p["player_id"] for p in body["starters"]} >= {"q1", "r1", "w1", "t1"}  # the clearly best at each spot start
    # Two more flex slots mean two more starters from the same nine players (the kicker cannot fill a flex).
    wide = create(world, "tok-pro", settings={"lineup": {"flex": 3}}).json()["league"]["league_id"]
    assert len(world.call("GET", key_path(wide, "/my-team"), "tok-pro").json()["starters"]) == 8


def test_player_values_search_rank_and_alerts_work(world):
    key = create(world).json()["league"]["league_id"]
    rankings = world.call("GET", key_path(key, "/rankings")).json()
    assert rankings["ok"] is True and {"q1", "w1", "fa_rb"} <= {p["player_id"] for p in rankings["players"]}
    found = world.call("GET", key_path(key, "/players/search?q=Calloway")).json()
    assert [p["player_id"] for p in found["players"]] == ["w1"]
    rank = world.call("GET", key_path(key, "/players/w1/rank")).json()
    assert rank["ok"] is True and rank["player"]["player_id"] == "w1"
    alerts = world.call("GET", key_path(key, "/alerts")).json()
    assert alerts["ok"] is True and alerts["reason"] != "league_not_found" and "roundup_notice" in alerts and alerts["roundup_notice"] is None


def test_waiver_ideas_exclude_the_roster_and_say_they_may_already_be_taken(world):
    key = create(world).json()["league"]["league_id"]
    body = world.call("GET", key_path(key, "/waivers")).json()
    assert body["ok"] is True
    listed = {p["player_id"] for p in body["players"]}
    assert listed == {"fa_rb", "fa_wr", "fa_te", "fa_qb"} and not listed & set(MY_PLAYERS)
    assert body["availability_unknown"] is True and body["pool_scope"] == "not_on_your_team"
    assert "may already be taken in your league" in body["availability_note"]
    # No bid advice for a league whose waiver rules are unknown.
    assert all(p["faab"]["applicable"] is False for p in body["priority_adds"])
    assert body["priority_adds"], "a real need should still produce an idea"


def test_trade_analyzer_runs_player_for_player_with_no_invented_standing(world):
    key = create(world).json()["league"]["league_id"]
    body = world.call("POST", key_path(key, "/trade-analyzer"), json={"send_player_ids": ["r3"], "receive_player_ids": ["fa_rb"]}).json()
    assert body["ok"] is True and body["verdict"]["tone"] == "accept"  # a 1500-value RB for a 3900-value one
    text = str(body)
    assert "1st of 1" not in text and "#1 of 1" not in text
    assert world.call("GET", key_path(key, "/team-stance")).json()["ok"] is True


def test_the_leagues_glance_card_has_no_record(world):
    created = create(world, "tok-pro").json()
    key = created["league"]["league_id"]
    body = world.call("GET", "/v1/leagues-glance", "tok-pro").json()
    cards = {card["league_id"]: card for card in body.get("leagues", [])}
    failed = {card["league_id"]: card for card in body.get("failed_leagues", [])}
    assert key in cards, (cards, failed)
    assert cards[key]["record"] is None and cards[key]["platform"] == "manual"
