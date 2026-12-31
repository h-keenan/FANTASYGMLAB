"""Earned card styles: each unlock, the locked refusal, the Pro lapse, the season reset, a deleted account, the flag and the table."""

from __future__ import annotations

import json
from datetime import datetime, timezone

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient
from test_sim_league_ranks import NOW, put_result
from test_sim_leagues import InMemoryBackend, hdr

from modules.sim import api as sim_api
from modules.sim import card_styles as cs
from modules.sim import gauntlet_views
from modules.sim import league_results as results
from modules.sim import league_ranks as ranks
from modules.sim.league_store import CARD_STYLES, GAUNTLET_RESULTS, InMemoryLeagueBackend, LeagueStore

DASH = chr(0x2014)
OPEN = datetime(2027, 1, 4, 0, 30, tzinfo=timezone.utc)
STYLE_PATH = "/v1/sim/leagues/card-styles"


@pytest.fixture(autouse=True)
def _flag(monkeypatch):
    monkeypatch.setenv(cs.ENV_FLAG, "1")


class Plan:
    """The plan the fake service reports: True, False, or 'unknown' (the read fails)."""

    def __init__(self, value=False):
        self.value = value

    def __call__(self, user):
        if self.value == "unknown":
            raise RuntimeError("plan not readable")
        return self.value


def client_for(backend, plan=None, now=NOW):
    plan = plan or Plan(False)

    def require_user(authorization: str | None = Header(default=None)):
        if not authorization:
            raise HTTPException(status_code=401, detail="no")
        return {"id": authorization, "_access_token": "tok"}

    app = FastAPI()
    sim_api.mount(app, sim_api.SimApiDeps(
        require_user=require_user, is_pro=plan, sleeper_username=lambda u: "", backend_for=lambda u: InMemoryBackend(),
        league_backend=lambda: backend, leagues_enabled=lambda: True, league_now=lambda: now), environ={"SIM_ENABLED": "1"})
    return TestClient(app)


def gauntlet_win(store, user, season=1):
    assert store.b.insert(GAUNTLET_RESULTS, {
        "gauntlet_id": f"00000000-0000-0000-0000-00000000000{season}", "user_id": user, "season": season, "finish": "champion", "label": "Champion",
        "team_name": f"{user} FC", "people_entered": 100, "teams_total": 1000, "people_in_field": 1, "ai_in_field": 0,
        "created_at": "2027-03-01T01:00:00Z"})[0]


def world(**people):
    """``{user: points}`` -> a store where each person has one ranked league result of that many points."""

    backend = InMemoryLeagueBackend()
    store = LeagueStore(backend)
    for i, (user, pts) in enumerate(people.items()):
        put_result(store, user, points=pts, source=f"L{i}")
    return backend, store


def styles(client, user="ann"):
    out = client.get(STYLE_PATH, headers=hdr(user)).json()
    assert out["ok"], out
    return {s["id"]: s for s in out["styles"]}, out


# ------------------------------------------------------------------ unlocks


@pytest.mark.parametrize("points,open_ids", [
    (0, {"starter", "bronze"}), (299, {"starter", "bronze"}), (300, {"starter", "bronze", "steel"}),
    (600, {"starter", "bronze", "steel", "gold_edge"}), (900, {"starter", "bronze", "steel", "gold_edge", "platinum"}),
    (1200, {"starter", "bronze", "steel", "gold_edge", "platinum", "diamond"}),
])
def test_each_rank_tier_unlocks_its_style_and_the_ones_below(points, open_ids):
    backend, _ = world(ann=points)
    got, _ = styles(client_for(backend))
    assert {k for k, v in got.items() if v["state"] != "locked"} == open_ids
    assert got["gold_foil"]["state"] == "locked" and got["gauntlet_champion"]["state"] == "locked" and got["daily_champion"]["state"] == "locked"


def test_nothing_earned_yet_only_the_starter_and_every_locked_one_says_how_to_earn_it():
    backend = InMemoryLeagueBackend()
    got, out = styles(client_for(backend))
    assert out["chosen"] == "starter" and out["saved"] is None and out["label"] == "Looks only" and out["plan_checked"] is True
    assert {k for k, v in got.items() if v["state"] != "locked"} == {"starter"}
    assert all(v["need"] for k, v in got.items() if v["state"] == "locked") and got["starter"]["need"] == ""
    assert got["gold_foil"]["need"] == "Pro only" and got["gauntlet_champion"]["need"] == "Win The Gauntlet"


def test_a_counted_daily_season_title_unlocks_daily_champion_and_a_lesser_finish_does_not():
    backend, store = world(ann=100, ben=100)
    put_result(store, "ann", points=10, kind="daily", source="2027-01-05", result="champion", season=0, finished_at="2027-01-05T23:00:00Z")
    put_result(store, "ben", points=6, kind="daily", source="2027-01-05", result="final", season=0, finished_at="2027-01-05T23:00:00Z")
    client = client_for(backend)
    assert styles(client, "ann")[0]["daily_champion"]["state"] != "locked"
    assert styles(client, "ben")[0]["daily_champion"]["state"] == "locked"


def test_a_stored_gauntlet_title_unlocks_that_style_and_the_badge_and_nobody_else_gets_either():
    backend, store = world(ann=100, ben=100)
    gauntlet_win(store, "ann")
    client = client_for(backend)
    assert styles(client, "ann")[0]["gauntlet_champion"]["state"] != "locked"
    assert styles(client, "ben")[0]["gauntlet_champion"]["state"] == "locked"
    mine = client.get("/v1/sim/leagues/rank", headers=hdr("ann")).json()["public_id"]
    badges = client.get(f"/v1/sim/leagues/profile/{mine}", headers=hdr("ben")).json()["profile"]["badges"]
    assert [b["label"] for b in badges if b["kind"] == "gauntlet_champion"] == ["Gauntlet champion"]
    assert cs.unlocked_ids(cs.facts(None, 0, 1, False)) >= {"starter", "gauntlet_champion"}


def test_a_gauntlet_style_cannot_be_chosen_by_asking_for_it():
    backend, _ = world(ann=2000)
    out = client_for(backend).post(STYLE_PATH, json={"style_id": "gauntlet_champion"}, headers=hdr("ann")).json()
    assert out["ok"] is False and out["reason"] == "style_locked" and "Win The Gauntlet" in out["message"]
    assert not backend.tables.get(CARD_STYLES)


def test_the_season_reset_keeps_the_best_tier_ever_reached():
    backend, store = world()
    put_result(store, "ann", points=650, season=0, source="L1", finished_at="2027-01-20T01:00:00Z")
    put_result(store, "ann", points=-500, season=4, source="L2", finished_at="2027-04-20T01:00:00Z")
    fold = results.Board(store, NOW).fold["ann"]
    assert fold["points"] < 600 and fold["peak"] == 650  # they sit lower now, the best total is kept
    got, _ = styles(client_for(backend))
    assert got["gold_edge"]["state"] != "locked" and got["platinum"]["state"] == "locked"


# --------------------------------------------------------------- choosing


def test_choosing_is_idempotent_saves_one_row_and_the_server_marks_the_chosen_one():
    backend, _ = world(ann=450)
    client = client_for(backend)
    first = client.post(STYLE_PATH, json={"style_id": "bronze"}, headers=hdr("ann")).json()
    again = client.post(STYLE_PATH, json={"style_id": "bronze"}, headers=hdr("ann")).json()
    assert first == again and first["ok"] and first["chosen"] == "bronze" and first["saved"] == "bronze"
    assert len(backend.tables[CARD_STYLES]) == 1
    got, _ = styles(client)
    assert got["bronze"]["state"] == "chosen" and got["steel"]["state"] == "unlocked"
    assert client.post(STYLE_PATH, json={"style_id": "steel"}, headers=hdr("ann")).json()["chosen"] == "steel"
    assert len(backend.tables[CARD_STYLES]) == 1


def test_a_locked_or_unknown_style_is_refused_in_plain_words_and_nothing_is_saved():
    backend, _ = world(ann=50)
    client = client_for(backend)
    locked = client.post(STYLE_PATH, json={"style_id": "platinum"}, headers=hdr("ann")).json()
    assert locked["ok"] is False and locked["reason"] == "style_locked" and locked["message"] == "Platinum is locked. Reach Platinum rank."
    pro = client.post(STYLE_PATH, json={"style_id": "gold_foil"}, headers=hdr("ann")).json()
    assert pro["reason"] == "style_locked" and "Pro only" in pro["message"]
    for body in ({"style_id": "nope"}, {"style_id": 5}, {}):
        assert client.post(STYLE_PATH, json=body, headers=hdr("ann")).json()["reason"] == "unknown_style"
    assert not backend.tables.get(CARD_STYLES)


def test_the_default_look_is_the_best_earned_style_until_a_choice_is_saved():
    backend, _ = world(ann=700)
    got, out = styles(client_for(backend))
    assert out["chosen"] == "gold_edge" and got["gold_edge"]["state"] == "chosen" and out["saved"] is None


# ------------------------------------------------------------------ Pro


def test_gold_foil_follows_the_plan_falls_back_to_the_best_earned_and_returns_with_pro():
    backend, store = world(ann=350, ben=100)
    plan = Plan(True)
    client = client_for(backend, plan)
    assert client.post(STYLE_PATH, json={"style_id": "gold_foil"}, headers=hdr("ann")).json()["chosen"] == "gold_foil"
    pid = client.get("/v1/sim/leagues/rank", headers=hdr("ann")).json()["public_id"]
    seen = lambda: client.get(f"/v1/sim/leagues/profile/{pid}", headers=hdr("ben")).json()["profile"]["card"]["id"]  # noqa: E731
    assert seen() == "gold_foil"
    plan.value = False  # Pro ends: the card falls back to the best earned one, the choice is kept
    got, out = styles(client)
    assert out["chosen"] == "steel" and out["saved"] == "gold_foil" and got["gold_foil"]["state"] == "locked"
    assert client.post(STYLE_PATH, json={"style_id": "gold_foil"}, headers=hdr("ann")).json()["reason"] == "style_locked"
    assert seen() == "steel"  # other people see the fallback once the server has seen the lapse
    plan.value = True  # Pro returns: Gold foil returns by itself
    assert styles(client)[1]["chosen"] == "gold_foil" and seen() == "gold_foil"


def test_an_unreadable_plan_is_never_read_as_free_and_never_unlocks_gold_foil():
    backend, _ = world(ann=350)
    plan = Plan(True)
    client = client_for(backend, plan)
    client.post(STYLE_PATH, json={"style_id": "gold_foil"}, headers=hdr("ann"))
    plan.value = "unknown"
    got, out = styles(client)
    assert out["plan_checked"] is False and got["gold_foil"]["need"] == cs.PRO_NEED_UNKNOWN
    assert client.post(STYLE_PATH, json={"style_id": "gold_foil"}, headers=hdr("ann")).json()["reason"] == "plan_unverified"
    assert backend.tables[CARD_STYLES][0]["pro"] is True and backend.tables[CARD_STYLES][0]["style_id"] == "gold_foil"  # nothing was overwritten


# ------------------------------------------------------- other people, rows


def test_someone_elses_profile_shows_their_card_style_and_leaks_no_account():
    backend, _ = world(ann=650, ben=100)
    client = client_for(backend)
    client.post(STYLE_PATH, json={"style_id": "steel"}, headers=hdr("ann"))
    pid = client.get("/v1/sim/leagues/rank", headers=hdr("ann")).json()["public_id"]
    prof = client.get(f"/v1/sim/leagues/profile/{pid}", headers=hdr("ben")).json()["profile"]
    assert prof["card"] == {"id": "steel", "name": "Steel"} and prof["is_you"] is False
    assert '"ann"' not in json.dumps(prof)


def test_leaderboard_rows_get_a_card_with_one_batched_read_not_one_per_row():
    backend, store = world(**{f"u{i}": 100 + i * 100 for i in range(8)})
    reads = []
    original = backend.select

    def counting(table, **kw):
        reads.append(table)
        return original(table, **kw)

    backend.select = counting
    out = results.leaderboard(store, "u0", "all_time", 1, 25, NOW)
    assert len(out["entries"]) == 8 and all(e["card"]["id"] for e in out["entries"]) and out["you"]["card"]["id"]
    assert reads.count(CARD_STYLES) == 1 and reads.count(GAUNTLET_RESULTS) == 1


def test_a_deleted_account_takes_its_choice_with_it():
    backend, store = world(ann=450, ben=450)
    client = client_for(backend)
    client.post(STYLE_PATH, json={"style_id": "bronze"}, headers=hdr("ann"))
    pid = client.get("/v1/sim/leagues/rank", headers=hdr("ann")).json()["public_id"]
    for table in list(backend.tables):  # the database cascade of auth.users on delete (docs/supabase_sim_card_styles.sql)
        backend.tables[table] = [r for r in backend.tables[table] if r.get("user_id") != "ann"]
    assert not backend.tables[CARD_STYLES]
    assert client.get(f"/v1/sim/leagues/profile/{pid}", headers=hdr("ben")).json()["reason"] == "profile_not_found"
    assert styles(client, "ann")[1]["chosen"] == "starter"  # a new account with the same id starts over


def test_styles_are_only_ever_worked_out_for_people_who_are_asked_about():
    backend, store = world(ann=500)
    board = results.Board(store, NOW)
    assert set(cs.cards_for(store, board, ["ann"])) == {"ann"} and cs.cards_for(store, board, []) == {}
    assert cs.cards_for(store, board, ["nobody"])["nobody"] == {"id": "starter", "name": "Plain"}  # no result, no rank style: an AI seat has no account at all


# ------------------------------------------------- flag off, table missing


def strip(value):
    """The answer with everything the flag adds taken out."""

    if isinstance(value, dict):
        return {k: strip(v) for k, v in value.items() if k not in ("card", "prize")}
    if isinstance(value, list):
        return [strip(v) for v in value if not (isinstance(v, dict) and v.get("kind") == "gauntlet_champion")]
    return value


def test_flag_off_every_answer_is_the_same_and_the_new_routes_do_not_exist(monkeypatch):
    backend, store = world(ann=650, ben=350)
    gauntlet_win(store, "ann")
    pid = results.ensure_profile(store, "ann", NOW)["public_id"]
    paths = ["/v1/sim/leagues/rank", "/v1/sim/leagues/leaderboard?scope=all_time", f"/v1/sim/leagues/profile/{pid}"]
    client = client_for(backend)
    on = {p: client.get(p, headers=hdr("ben")).json() for p in paths}
    assert "card" in on[paths[2]]["profile"] and "card" in on[paths[1]]["entries"][0]
    monkeypatch.delenv(cs.ENV_FLAG)
    off = {p: client.get(p, headers=hdr("ben")).json() for p in paths}
    assert off == strip(on)
    assert "card" not in json.dumps(off) and "gauntlet_champion" not in json.dumps(off)
    assert client.get(STYLE_PATH, headers=hdr("ben")).status_code == 404
    assert client.post(STYLE_PATH, json={"style_id": "bronze"}, headers=hdr("ben")).status_code == 404
    assert not backend.tables.get(CARD_STYLES)


def test_the_gauntlet_page_prize_line_shows_only_with_the_flag(monkeypatch):
    from test_sim_gauntlet import Rig

    rig = Rig()
    rig.go(OPEN)
    on = gauntlet_views.state(rig.store, "ann", OPEN)
    assert on["prize"] == "Champion wins a rare badge and a card style that cannot be bought."
    monkeypatch.delenv(cs.ENV_FLAG)
    off = gauntlet_views.state(rig.store, "ann", OPEN)
    assert "prize" not in off and {k: v for k, v in on.items() if k != "prize"} == off


def test_a_missing_table_answers_not_available_and_hides_the_feature_while_everything_else_works():
    backend, store = world(ann=450)
    pid = results.ensure_profile(store, "ann", NOW)["public_id"]
    backend.missing.add(CARD_STYLES)
    client = client_for(backend)
    for call in (lambda: client.get(STYLE_PATH, headers=hdr("ann")), lambda: client.post(STYLE_PATH, json={"style_id": "bronze"}, headers=hdr("ann"))):
        out = call().json()
        assert out == {"ok": False, "reason": "card_styles_unavailable", "message": "Card styles are not available yet."}
    prof = client.get(f"/v1/sim/leagues/profile/{pid}", headers=hdr("ben")).json()["profile"]
    assert "card" not in prof and prof["team_name"]
    board = client.get("/v1/sim/leagues/leaderboard?scope=all_time", headers=hdr("ben")).json()
    assert board["ok"] and "card" not in json.dumps(board)


def test_a_failed_read_says_so_and_never_looks_like_nothing_earned():
    class Flaky(InMemoryLeagueBackend):
        def select(self, table, **kw):
            if table == CARD_STYLES:
                return [], "Could not reach Supabase table storage."
            return super().select(table, **kw)

    backend = Flaky()
    put_result(LeagueStore(backend), "ann", points=450)
    out = client_for(backend).get(STYLE_PATH, headers=hdr("ann")).json()
    assert out["ok"] is False and out["reason"] == "card_styles_failed" and out["message"] == "Could not load card styles. Try again."
    assert "styles" not in out


def test_no_added_text_uses_an_em_dash():
    text = json.dumps([cs.STYLES, cs.PRIZE_LINE, cs.UNAVAILABLE, cs.FAILED, cs.PRO_NEED_UNKNOWN])
    assert chr(0x2014) not in text and "\\u2014" not in text
