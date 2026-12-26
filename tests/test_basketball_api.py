"""/v1/basketball/* with a stubbed user, an in-memory repo, and a fake PostgREST client."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from modules.nba import api as bb_api
from modules.nba.repo import InMemoryRepo, SupabaseRepo
from modules.nba.types import Game, Period, Pick, Player

NOW = datetime(2027, 1, 12, 18, 0, tzinfo=timezone.utc)
ENV_ON = {"BASKETBALL_ENABLED": "1", "BASKETBALL_SQUAD_SIZE": "3"}


def make_repo(teams=5):
    ids = [f"T{i}" for i in range(teams)]  # any team count: nothing here assumes one
    games = [
        Game("g_past", "T0", "T1", NOW - timedelta(hours=1)),       # already tipped
        Game("g_soon", "T0", "T2", NOW + timedelta(hours=1)),
        Game("g_late", "T0", "T3", NOW + timedelta(days=2)),
        Game("g_other", "T1", "T2", NOW + timedelta(days=1)),
    ]
    period = Period("2027-w1", "Week of Jan 11", NOW - timedelta(days=1), NOW + timedelta(days=6), "week",
                    tuple(g.game_id for g in games))
    players = [Player("p0", "T0", "Alpha", "G"), Player("p1", "T1", "Bravo", "F"),
               Player("p2", "T2", "Charlie", "C"), Player("p3", "T3", "Delta", "G"), Player("p4", "T4", "Echo", "F")]
    assert len(ids) == teams
    return InMemoryRepo([("2027", period)], games, players)


def make_client(repo=None, env=ENV_ON, now=NOW):
    repo = repo or make_repo()

    def require_user(authorization: str | None = Header(default=None)):
        if not authorization:
            raise HTTPException(status_code=401, detail="no")
        return {"id": authorization, "_access_token": "t"}

    app = FastAPI()
    bb_api.mount(app, bb_api.BasketballDeps(require_user=require_user, repo_for=lambda u: repo,
                                            now=lambda: now, environ=env))
    return TestClient(app), repo


def H(u="u1"):
    return {"Authorization": u}


def seed(repo, user="u1", ids=("p0", "p1"), picks=()):
    repo.save_squad(user, "2027", {"squad_size": 3}, list(ids), NOW)
    for p in picks:
        repo.replace_pick(user, None, p)


def auto(user, player, game, **kw):
    return Pick(user, "2027-w1", player, game, "auto", "rested", "Rested", **kw)


@pytest.mark.parametrize("method,path", [("get", "/v1/basketball/week"), ("get", "/v1/basketball/squad"),
                                         ("put", "/v1/basketball/squad"), ("post", "/v1/basketball/pick")])
def test_auth_required(method, path):
    c, _ = make_client()
    assert getattr(c, method)(path).status_code in (401, 422)
    body = {"player_ids": []} if method == "put" else {"player_id": "p0", "game_id": "g_late"}
    kw = {"json": body} if method in ("put", "post") else {}
    assert getattr(c, method)(path, **kw).status_code == 401


def test_flag_off_is_standard_not_available_and_touches_no_storage():
    class Boom:
        def __getattr__(self, name):
            raise AssertionError("storage touched")

    app = FastAPI()
    bb_api.mount(app, bb_api.BasketballDeps(require_user=lambda: {"id": "u1"}, repo_for=lambda u: Boom(), environ={}))
    c = TestClient(app)
    assert c.get("/v1/basketball/week").json() == {"ok": False, "reason": "not_available"}
    assert c.get("/v1/basketball/squad").json() == {"ok": False, "reason": "not_available"}
    assert c.put("/v1/basketball/squad", json={"player_ids": []}).json()["reason"] == "not_available"
    assert c.post("/v1/basketball/pick", json={"player_id": "p0", "game_id": "g"}).json()["reason"] == "not_available"
    assert bb_api.basketball_enabled({}) is False
    assert bb_api.basketball_enabled({"BASKETBALL_ENABLED": "on"}) is True


def test_week_shows_picks_lock_times_reasons_and_states():
    c, repo = make_client()
    seed(repo, picks=[auto("u1", "p0", "g_soon")])
    body = c.get("/v1/basketball/week", headers=H()).json()
    assert body["ok"] and body["mode"] == "beginner" and body["period"]["kind"] == "week"
    row = {r["player_id"]: r for r in body["picks"]}
    assert row["p0"]["state"] == "open" and row["p0"]["lock_utc"].startswith("2027-01-12T19:00")
    assert row["p0"]["locks_in_seconds"] == 3600 and row["p0"]["reason_text"] == "Rested"
    assert [o["game_id"] for o in row["p0"]["options"]] == ["g_past", "g_soon", "g_late"]
    assert [o["can_pick"] for o in row["p0"]["options"]] == [False, True, True]
    assert row["p1"]["state"] == "no_pick" and row["p1"]["can_change"] is True


def test_week_state_locks_at_tipoff():
    c, repo = make_client()
    seed(repo, picks=[auto("u1", "p0", "g_past")])
    row = c.get("/v1/basketball/week", headers=H()).json()["picks"][0]
    assert row["state"] == "locked" and row["can_change"] is False


def test_users_cannot_see_or_change_each_others_picks():
    c, repo = make_client()
    seed(repo, "u1", picks=[auto("u1", "p0", "g_soon")])
    assert c.get("/v1/basketball/week", headers=H("u2")).json()["picks"] == []
    r = c.post("/v1/basketball/pick", json={"player_id": "p0", "game_id": "g_late"}, headers=H("u2"))
    assert r.status_code == 404 and r.json()["code"] == "not_in_squad"
    assert repo.live_picks("u1", "2027-w1")[0].game_id == "g_soon"
    seed(repo, "u2", ids=("p0",))
    assert c.get("/v1/basketball/week", headers=H("u2")).json()["picks"][0]["state"] == "no_pick"
    assert c.get("/v1/basketball/squad", headers=H("u2")).json()["player_ids"] == ["p0"]


def test_change_pick_before_tipoff_records_user_pick():
    c, repo = make_client()
    seed(repo, picks=[auto("u1", "p0", "g_soon")])
    r = c.post("/v1/basketball/pick", json={"player_id": "p0", "game_id": "g_late"}, headers=H()).json()
    assert r["ok"] and r["pick"]["game"]["game_id"] == "g_late" and r["pick"]["source"] == "user"
    assert [p.game_id for p in repo.live_picks("u1", "2027-w1")] == ["g_late"]


def test_change_rejected_at_and_after_tipoff():
    # Exactly at tip-off is already locked (strict, server time).
    c, repo = make_client(now=NOW + timedelta(hours=1))
    seed(repo, picks=[auto("u1", "p0", "g_soon")])
    r = c.post("/v1/basketball/pick", json={"player_id": "p0", "game_id": "g_late"}, headers=H())
    assert r.status_code == 409 and r.json()["code"] == "pick_locked"
    assert repo.live_picks("u1", "2027-w1")[0].game_id == "g_soon"
    # Moving a pick onto a game that already tipped is also refused.
    c2, repo2 = make_client()
    seed(repo2, picks=[auto("u1", "p0", "g_late")])
    r = c2.post("/v1/basketball/pick", json={"player_id": "p0", "game_id": "g_past"}, headers=H())
    assert r.status_code == 409 and r.json()["code"] == "pick_locked"
    # The one-second-before case still works.
    c3, repo3 = make_client(now=NOW + timedelta(hours=1) - timedelta(seconds=1))
    seed(repo3, picks=[auto("u1", "p0", "g_soon")])
    assert c3.post("/v1/basketball/pick", json={"player_id": "p0", "game_id": "g_late"}, headers=H()).json()["ok"]


def test_change_with_no_existing_pick_and_bad_games():
    c, repo = make_client()
    seed(repo)
    assert c.post("/v1/basketball/pick", json={"player_id": "p0", "game_id": "g_late"}, headers=H()).json()["ok"]
    bad = c.post("/v1/basketball/pick", json={"player_id": "p1", "game_id": "g_late"}, headers=H())
    assert bad.status_code == 422 and bad.json()["code"] == "bad_game"
    assert c.post("/v1/basketball/pick", json={"player_id": "p0"}, headers=H()).status_code == 422
    assert c.post("/v1/basketball/pick", json={"player_id": "p0", "action": "zap"}, headers=H()).status_code == 422


def test_keep_our_pick_records_auto_confirmed():
    c, repo = make_client()
    seed(repo, picks=[auto("u1", "p0", "g_soon")])
    r = c.post("/v1/basketball/pick", json={"player_id": "p0", "action": "keep"}, headers=H()).json()
    assert r["ok"] and r["pick"]["confirmed"] is True and r["pick"]["source"] == "auto"
    p = repo.live_picks("u1", "2027-w1")[0]
    assert (p.source, p.confirmed, p.game_id) == ("auto", True, "g_soon")
    # Nothing to keep when the player has no automatic pick, or after tip-off.
    seed(repo, "u3", ids=("p1",))
    assert c.post("/v1/basketball/pick", json={"player_id": "p1", "action": "keep"}, headers=H("u3")).status_code == 409
    c2, repo2 = make_client(now=NOW + timedelta(hours=2))
    seed(repo2, picks=[auto("u1", "p0", "g_soon")])
    assert c2.post("/v1/basketball/pick", json={"player_id": "p0", "action": "keep"}, headers=H()).json()["code"] == "pick_locked"


def test_squad_read_edit_and_bounds_come_from_settings():
    c, repo = make_client()
    assert c.get("/v1/basketball/squad", headers=H()).json()["player_ids"] == []
    ok = c.put("/v1/basketball/squad", json={"player_ids": ["p0", "p1", "p2"]}, headers=H()).json()
    assert ok["ok"] and ok["squad_size"] == 3 and ok["player_ids"] == ["p0", "p1", "p2"]
    too_many = c.put("/v1/basketball/squad", json={"player_ids": ["p0", "p1", "p2", "p3"]}, headers=H())
    assert too_many.status_code == 422 and too_many.json()["code"] == "squad_too_large"
    assert c.put("/v1/basketball/squad", json={"player_ids": ["p0", "p0"]}, headers=H()).json()["code"] == "duplicate_player"
    assert c.put("/v1/basketball/squad", json={"player_ids": ["nope"]}, headers=H()).json()["code"] == "unknown_player"
    assert c.get("/v1/basketball/squad", headers=H()).json()["player_ids"] == ["p0", "p1", "p2"]


def test_squad_bounds_follow_the_setting_not_a_literal():
    c, _ = make_client(env={"BASKETBALL_ENABLED": "1", "BASKETBALL_SQUAD_SIZE": "5", "BASKETBALL_MAX_PER_TEAM": "1"})
    assert c.put("/v1/basketball/squad", json={"player_ids": ["p0", "p1", "p2", "p3", "p4"]}, headers=H()).json()["ok"]
    c2, repo2 = make_client(env={"BASKETBALL_ENABLED": "1", "BASKETBALL_SQUAD_SIZE": "2"})
    assert c2.put("/v1/basketball/squad", json={"player_ids": ["p0", "p1", "p2"]}, headers=H()).status_code == 422
    repo2._players["px"] = Player("px", "T0", "Same team", "G")
    c3, repo3 = make_client(repo2, env={"BASKETBALL_ENABLED": "1", "BASKETBALL_SQUAD_SIZE": "3", "BASKETBALL_MAX_PER_TEAM": "1"})
    r = c3.put("/v1/basketball/squad", json={"player_ids": ["p0", "px"]}, headers=H())
    assert r.json()["code"] == "too_many_from_team"


def test_squad_not_configured_without_a_size():
    c, _ = make_client(env={"BASKETBALL_ENABLED": "1"})
    r = c.put("/v1/basketball/squad", json={"player_ids": ["p0"]}, headers=H())
    assert r.status_code == 409 and r.json()["code"] == "squad_not_configured"


def test_no_season_and_skip_week():
    c, _ = make_client(InMemoryRepo())
    assert c.get("/v1/basketball/week", headers=H()).json()["reason"] == "no_season"
    repo = make_repo()
    repo._periods = [("2027", Period("2027-brk", "Break", NOW - timedelta(days=1), NOW + timedelta(days=6), "skip", ()))]
    c2, _ = make_client(repo)
    seed(repo)
    row = c2.get("/v1/basketball/week", headers=H()).json()["picks"][0]
    assert row["state"] == "no_game" and row["options"] == []


def test_storage_failure_is_503():
    from modules.nba.repo import RepoError

    class Down:
        def current_period(self, now):
            raise RepoError("http_500")

    app = FastAPI()
    bb_api.mount(app, bb_api.BasketballDeps(require_user=lambda: {"id": "u1"}, repo_for=lambda u: Down(), environ=ENV_ON))
    r = TestClient(app).get("/v1/basketball/week")
    assert r.status_code == 503 and r.json()["code"] == "storage_unavailable"


def test_service_mounts_routes_behind_auth(monkeypatch):
    from services import mobile_api_service as svc

    paths = {getattr(r, "path", "") for r in svc.app.routes}
    assert {"/v1/basketball/week", "/v1/basketball/pick", "/v1/basketball/squad"} <= paths
    monkeypatch.delenv("BASKETBALL_ENABLED", raising=False)
    assert TestClient(svc.app).get("/v1/basketball/week").status_code in (401, 503)


# ---- Supabase repo with a fake client (no network, no table applied) ----

class FakeClient:
    def __init__(self):
        self.t: dict = {}
        self.seq = 0

    @staticmethod
    def _match(row, filters):
        for k, v in (filters or {}).items():
            if v is None:
                if row.get(k) is not None:
                    return False
            elif isinstance(v, list):
                if row.get(k) not in v:
                    return False
            elif isinstance(v, tuple):
                op, val = v
                if not (row[k] <= val if op == "lte" else row[k] > val):
                    return False
            elif row.get(k) != v:
                return False
        return True

    def select(self, table, filters=None, order="", limit=0):
        rows = [r for r in self.t.get(table, []) if self._match(r, filters)]
        if order:
            col, _, d = order.partition(".")
            rows.sort(key=lambda r: r[col], reverse=d == "desc")
        return [dict(r) for r in (rows[:limit] if limit else rows)]

    def insert(self, table, row):
        row = dict(row)
        if table == "bb_pick":
            self.seq += 1
            row["id"] = self.seq
            row.setdefault("superseded_by", None)
            live = [r for r in self.t.get(table, []) if r["superseded_by"] is None
                    and (r["user_id"], r["period_id"], r["player_id"]) == (row["user_id"], row["period_id"], row["player_id"])]
            assert not live, "unique live-pick index violated"
        if table == "bb_squad_player":
            row.setdefault("dropped_at", None)
        self.t.setdefault(table, []).append(row)
        return [dict(row)]

    def update(self, table, filters, values):
        for r in self.t.get(table, []):
            if self._match(r, filters):
                r.update(values)


def fake_repo():
    c = FakeClient()
    c.t["bb_period"] = [{"period_id": "w1", "season": "2027", "label": "Week", "kind": "week",
                         "start_utc": (NOW - timedelta(days=1)).isoformat(), "end_utc": (NOW + timedelta(days=6)).isoformat()}]
    c.t["bb_game"] = [{"game_id": "g1", "period_id": "w1", "home_team_id": "A", "away_team_id": "B",
                       "tip_utc": (NOW + timedelta(hours=3)).isoformat(), "status": "scheduled"},
                      {"game_id": "g2", "period_id": "w1", "home_team_id": "A", "away_team_id": "C",
                       "tip_utc": (NOW + timedelta(days=1)).isoformat(), "status": "scheduled"}]
    c.t["bb_player"] = [{"player_id": "p1", "team_id": "A", "name": "One", "pos": "G", "status": "questionable"},
                        {"player_id": "p2", "team_id": "B", "name": "Two", "pos": "F", "status": "available"}]
    return SupabaseRepo(c), c


def test_supabase_repo_reads_period_games_players():
    repo, _ = fake_repo()
    season, period = repo.current_period(NOW)
    assert season == "2027" and period.game_ids == ("g1", "g2")
    assert [g.game_id for g in repo.games_for_period("w1")] == ["g1", "g2"]
    assert repo.players(["p1", "zz"])["p1"].team_id == "A" and "zz" not in repo.players(["p1", "zz"])
    assert repo.availability(["p1", "p2"]) == {"p1": "questionable", "p2": "available"}
    assert repo.current_period(NOW + timedelta(days=30)) is None


def test_supabase_repo_squad_and_pick_lifecycle():
    repo, c = fake_repo()
    assert repo.get_squad("u1", "2027") is None
    repo.save_squad("u1", "2027", {"squad_size": 2}, ["p1", "p2"], NOW)
    repo.save_squad("u1", "2027", {"squad_size": 2}, ["p2"], NOW + timedelta(hours=1))
    assert repo.get_squad("u1", "2027").player_ids == ["p2"]
    assert repo.get_squad("u2", "2027") is None
    first = Pick("u1", "w1", "p1", "g1", "auto", "r", "R")
    repo.replace_pick("u1", None, first)
    repo.confirm_pick("u1", first)
    assert repo.live_picks("u1", "w1")[0].confirmed is True
    repo.replace_pick("u1", first, Pick("u1", "w1", "p1", "g2", "user", "user_choice", "Your choice"))
    live = repo.live_picks("u1", "w1")
    assert [p.game_id for p in live] == ["g2"] and repo.live_picks("u2", "w1") == []
    old = [r for r in c.t["bb_pick"] if r["game_id"] == "g1"][0]
    assert old["superseded_by"] == [r for r in c.t["bb_pick"] if r["game_id"] == "g2"][0]["id"]


def test_postgrest_filter_encoding():
    from modules.nba.repo import PostgrestClient

    q = PostgrestClient._q({"a": "x y", "b": None, "c": ["1", "2"], "d": ("lte", "2027-01-01T00:00:00+00:00")})
    assert q == "a=eq.x%20y&b=is.null&c=in.(1,2)&d=lte.2027-01-01T00%3A00%3A00%2B00%3A00"
