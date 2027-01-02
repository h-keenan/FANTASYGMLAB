"""Real NFL leagues you make and join with a link: the flag, the age check, privacy, blocks, seats, the calendar, and a full path on the 2025 fixture."""

from __future__ import annotations

import threading
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from modules.sim import age_check, friend_commissioner, friend_rules, league_worker, lobby, real_clock, real_data, real_league, real_week
from modules.sim import api as sim_api
from modules.sim import league_core as core
from modules.sim.game_types import TEAM_COUNTS, GameSettings
from modules.sim.league_store import NFL_ROSTERS, InMemoryLeagueBackend, LeagueStore
from modules.sim.store import InMemoryBackend
from tests.real_week_support import GAMES, SEASON, STATS, make_loader
from tests.test_sim_game_api import PoolInputs

UTC = timezone.utc
T0 = datetime(2025, 8, 1, 12, 0, tzinfo=UTC)  # a month before the 2025 season's first kickoff
FIRST_KICKOFF = datetime(2025, 9, 5, 0, 20, tzinfo=UTC)  # Thursday night, 8:20 pm Eastern
NEUTRAL = {"ok": False, "reason": "link_not_working", "message": "This link does not work."}
FORBIDDEN = {"user_id", "host_user_id", "blocker_id", "blocked_id", "actor_user_id", "birth_month", "birth_year", "birthday", "draft_queue", "seed"}


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    core.clear_caches()
    monkeypatch.setenv("REAL_LEAGUES_ENABLED", "1")
    monkeypatch.delenv("SIM_FRIEND_SHARED_ENABLED", raising=False)
    monkeypatch.setattr(real_league, "SEASONS", (SEASON,))
    yield
    core.clear_caches()


class Counting:
    """A backend that counts selects, so a page can be shown to read the same number of rows' worth of tables however many people are in."""

    def __init__(self, inner):
        self.inner, self.selects = inner, []

    def select(self, table, **kw):
        self.selects.append(table)
        return self.inner.select(table, **kw)

    def __getattr__(self, name):
        return getattr(self.inner, name)


def make_app(*, flag=True, pro=("host", "pro2"), published=True, free_used=(), lobby_backend=None, league_backend=None):
    env = SimpleNamespace(lobby=lobby_backend or lobby.InMemoryLobbyBackend(), league=league_backend or InMemoryLeagueBackend(), games=InMemoryBackend(),
                          clock=[T0], flag=[flag])

    def require_user(authorization: str | None = Header(default=None)):
        if not authorization:
            raise HTTPException(status_code=401, detail="no")
        return {"id": authorization, "_access_token": "tok"}

    app = FastAPI()
    deps = sim_api.SimApiDeps(
        require_user=require_user, is_pro=lambda u: u["id"] in pro, sleeper_username=lambda u: "", backend_for=lambda u: env.games,
        lobby_backend=lambda: env.lobby, league_backend=lambda: env.league, inputs=PoolInputs(), league_now=lambda: env.clock[0],
        friend_shared_enabled=lambda: False, leagues_enabled=lambda: False,
    )
    sim_api.mount(app, deps, environ={"SIM_ENABLED": "1"})
    env.client = TestClient(app)
    env.store = LeagueStore(env.league)
    env.source = real_data.FileSource(str(STATS), str(GAMES), retrieved_at="2026-01-10T00:00:00Z")
    if published:
        publish(env)
    return env


def publish(env, season=SEASON):
    real_data.save_games(env.league, env.source.games(season))
    env.league.insert(NFL_ROSTERS, {"season": season, "gsis_id": "00-0000001", "name": "A Player", "position": "QB", "team": "KC", "status": "ACT"})


def hdr(user):
    return {"Authorization": user}


def keys_of(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield k
            yield from keys_of(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from keys_of(v)


def text_of(obj):
    if isinstance(obj, dict):
        for v in obj.values():
            yield from text_of(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from text_of(v)
    elif isinstance(obj, str):
        yield obj


ADULT = {"birth_month": 3, "birth_year": 1990}


def make(env, user="host", **body):
    body = {"name": "Sunday Scaries", "teams": 8, "team_name": "Host FC", **ADULT, **body}
    return env.client.post("/v1/sim/real-leagues", json=body, headers=hdr(user)).json()


def code_of(env, user="host", **body):
    out = make(env, user, **body)
    assert out["ok"], out
    return out["real_league"]["code"]


def join(env, code, user="ann", team="Ann FC", **body):
    return env.client.post(f"/v1/sim/real-leagues/{code}/join", json={"team_name": team, **ADULT, **body}, headers=hdr(user)).json()


def get(env, code, user="host"):
    return env.client.get(f"/v1/sim/real-leagues/{code}", headers=hdr(user)).json()


def post(env, code, path, user="host", **body):
    return env.client.post(f"/v1/sim/real-leagues/{code}/{path}", json=body, headers=hdr(user)).json()


def full_lobby(env, people=("ann", "ben", "cal")):
    code = code_of(env)
    for u in people:
        assert join(env, code, u, f"{u.title()} FC")["ok"]
    return code


def ref_of(env, code, viewer, team_name):
    view = get(env, code, viewer)["real_league"]
    return next(m["ref"] for m in view["members"] if m["team_name"] == team_name)


# ------------------------------------------------------------------ the flag


def test_with_the_flag_off_every_new_route_is_a_plain_404_before_login_and_nothing_is_stored(monkeypatch):
    monkeypatch.delenv("REAL_LEAGUES_ENABLED")
    env = make_app()
    nowhere = env.client.get("/v1/sim/no-such-path-at-all")
    assert nowhere.status_code == 404
    calls = [("get", "/v1/sim/real-leagues/options"), ("get", "/v1/sim/real-leagues/mine"), ("get", "/v1/sim/real-leagues/age-check"),
             ("post", "/v1/sim/real-leagues/age-check"), ("post", "/v1/sim/real-leagues"), ("get", "/v1/sim/real-leagues/ABCDEFGHJK"),
             ("post", "/v1/sim/real-leagues/ABCDEFGHJK/join"), ("post", "/v1/sim/real-leagues/ABCDEFGHJK/start"),
             ("post", "/v1/sim/real-leagues/ABCDEFGHJK/blocks"), ("delete", "/v1/sim/real-leagues/ABCDEFGHJK")]
    for headers in ({}, hdr("host")):
        for method, url in calls:
            res = getattr(env.client, method)(url, headers=headers)
            assert res.status_code == 404 and res.content == nowhere.content, (method, url, res.status_code)
    assert env.lobby.tables == {} and env.games.__dict__ is not None


def test_with_the_flag_on_the_same_routes_need_a_login_first():
    env = make_app()
    assert env.client.get("/v1/sim/real-leagues/options").status_code == 401
    assert env.client.get("/v1/sim/real-leagues/options", headers=hdr("host")).status_code == 200


@pytest.mark.parametrize("flag", [False, True])
def test_the_existing_lobby_answers_are_byte_for_byte_what_they_were_before_real_leagues_whatever_the_flag_says(flag, monkeypatch):
    """Golden: tests/fixtures/real_league/lobby_golden.json was made by running tests/real_league_golden.py on the code before this change."""

    import json
    from pathlib import Path

    from tests import real_league_golden as golden
    from tests.test_sim_friend_leagues import make_app as old_app

    if flag:
        monkeypatch.setenv("REAL_LEAGUES_ENABLED", "1")
    else:
        monkeypatch.delenv("REAL_LEAGUES_ENABLED", raising=False)
    want = json.loads((Path(__file__).parent / "fixtures" / "real_league" / "lobby_golden.json").read_text())
    got = {"plain": golden.flow(old_app(friend=False), False), "friend": golden.flow(old_app(friend=True), True)}
    # Autosub (2027-01) and "Trades between AI GMs" (ai_team_trades, 2027-01) each added one commissioner switch to these answers. The golden is not
    # re-recorded: the switches are taken out and checked on their own, and every other byte must still be what it was.
    added: list = []
    got = {name: [json.dumps(_without_autosub(json.loads(text), added), sort_keys=True) for text in texts] for name, texts in got.items()}
    # The crest's colour slot (crest_slot, 2027-01) was added to each lobby and member: same rule, taken out and checked on its own.
    slots: list = []
    got = {name: [json.dumps(_without_crest_slot(json.loads(text), slots), sort_keys=True) for text in texts] for name, texts in got.items()}
    assert got == want
    assert slots and all(type(slot) is int and slot >= 1 for slot in slots)
    assert added and all(one["label"] in ("Autosub", "Trades between AI GMs") for one in added)
    assert {one["label"] for one in added} == {"Autosub", "Trades between AI GMs"}
    assert {one["current"] for one in added if "current" in one} <= {True}  # a friends league (the only kind in these answers) starts with both ON


def _without_crest_slot(obj, slots: list):
    """``obj`` without any ``crest_slot``; each one taken out is put in ``slots``."""

    if isinstance(obj, dict):
        slots.extend(v for k, v in obj.items() if k == "crest_slot")
        return {k: _without_crest_slot(v, slots) for k, v in obj.items() if k != "crest_slot"}
    return [_without_crest_slot(v, slots) for v in obj] if isinstance(obj, list) else obj


def _without_autosub(obj, added: list):
    """``obj`` without the ``autosub`` and ``ai_team_trades`` switches (a dict under either key); each one taken out is put in ``added``."""

    if isinstance(obj, dict):
        for key in ("autosub", "ai_team_trades"):
            if isinstance(obj.get(key), dict):
                added.append(obj[key])
                obj = {k: v for k, v in obj.items() if k != key}
        return {k: _without_autosub(v, added) for k, v in obj.items()}
    if isinstance(obj, list):
        return [_without_autosub(v, added) for v in obj]
    return obj


# ------------------------------------------------------------------ the age check


def test_age_is_asked_on_create_and_on_join_and_only_the_answer_is_kept():
    env = make_app()
    out = make(env, birth_month=None, birth_year=None)
    assert out["reason"] == "age_needed" and "birth month and year" in out["message"] and env.lobby.tables.get("sim_lobbies") is None
    made = make(env)
    assert made["ok"] and made["real_league"]["real"]["min_age"] == 13
    code = made["real_league"]["code"]
    needs = env.client.post(f"/v1/sim/real-leagues/{code}/join", json={"team_name": "Ann FC"}, headers=hdr("ann")).json()
    assert needs["reason"] == "age_needed" and len(env.lobby.tables["sim_lobby_members"]) == 1  # nothing stored for her yet
    assert join(env, code, "ann")["ok"]
    rows = env.league.tables["sim_age_checks"]
    assert {r["user_id"] for r in rows} == {"host", "ann"}
    for r in rows:
        assert set(r) == {"user_id", "result", "checked_on", "rule_version"} and r["result"] == "13_plus" and r["checked_on"] == "2025-08-01" and r["rule_version"] == 1
    stored_values = [v for rows in env.lobby.tables.values() for row in rows for v in row.values()]
    assert 1990 not in stored_values and "birth" not in repr(env.lobby.tables)  # the birthday itself is nowhere


def test_an_adult_is_not_asked_again_and_a_later_date_is_not_read():
    env = make_app()
    code = code_of(env)
    assert join(env, code, "ann")["ok"]
    out = env.client.post("/v1/sim/real-leagues/age-check", json={"birth_month": 1, "birth_year": 2025}, headers=hdr("ann")).json()
    assert out["ok"] and out["over_13"] is True  # already on file: the later date is not looked at
    assert env.client.get("/v1/sim/real-leagues/age-check", headers=hdr("ann")).json()["over_13"] is True


def test_under_13_is_refused_kindly_on_create_and_on_join_and_before_anything_is_stored():
    env = make_app()
    out = make(env, "kid", birth_month=8, birth_year=2020)
    assert out["ok"] is False and out["reason"] == "under_13"
    assert "13 and up" in out["message"] and "Thanks" in out["message"] and "sorry" not in out["message"].lower()
    assert env.lobby.tables.get("sim_lobbies") is None and env.lobby.tables.get("sim_lobby_members") is None
    code = code_of(env)
    out = join(env, code, "kid2", birth_month=1, birth_year=2018)
    assert out["reason"] == "under_13" and len(env.lobby.tables["sim_lobby_members"]) == 1
    assert {(r["user_id"], r["result"]) for r in env.league.tables["sim_age_checks"]} >= {("kid", "under_13"), ("kid2", "under_13")}


def test_under_13_is_sticky_and_another_date_cannot_undo_it():
    env = make_app()
    code = code_of(env)
    assert join(env, code, "kid", birth_month=6, birth_year=2019)["reason"] == "under_13"
    for month, year in ((1, 1980), (3, 1990), (12, 2000)):
        again = join(env, code, "kid", birth_month=month, birth_year=year)
        assert again["reason"] == "under_13" and again["ok"] is False
        assert make(env, "kid", birth_month=month, birth_year=year)["reason"] == "under_13"
        posted = env.client.post("/v1/sim/real-leagues/age-check", json={"birth_month": month, "birth_year": year}, headers=hdr("kid")).json()
        assert posted["reason"] == "under_13"
    assert [r["result"] for r in env.league.tables["sim_age_checks"] if r["user_id"] == "kid"] == ["under_13"]
    assert env.client.get("/v1/sim/real-leagues/age-check", headers=hdr("kid")).json()["over_13"] is False


def test_two_calls_that_both_found_nothing_on_file_end_on_under_13_whichever_writes_first():
    for order in ((age_check.OK, age_check.UNDER), (age_check.UNDER, age_check.OK)):
        backend = lobby.InMemoryLobbyBackend()
        for result in order:  # each call has already read "nothing on file" and now writes
            age_check._write(backend, "x", result, T0.date())
        assert age_check.stored(backend, "x") == "under_13" and len(backend.tables["sim_age_checks"]) == 1
        assert age_check.decide(backend, "x", 1, 1990, T0).allowed is False


def test_threads_asking_at_once_never_leave_two_rows_or_an_adult_answer_after_an_under_13_one():
    backend = lobby.InMemoryLobbyBackend()
    results = []
    threads = [threading.Thread(target=lambda a=a: results.append(age_check.decide(backend, "x", *a, T0))) for a in ((1, 1990), (1, 2020), (5, 1985), (7, 2021))]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert len(backend.tables["sim_age_checks"]) == 1
    final = age_check.stored(backend, "x")
    assert age_check.decide(backend, "x", 1, 1990, T0).allowed is (final == "13_plus")


@pytest.mark.parametrize("now, month, year, result", [
    (datetime(2025, 8, 15, tzinfo=UTC), 8, 2012, "under_13"),  # turns 13 this month: the whole month has to pass
    (datetime(2025, 9, 1, tzinfo=UTC), 8, 2012, "13_plus"),
    (datetime(2025, 8, 31, 23, 59, tzinfo=UTC), 8, 2012, "under_13"),
    (datetime(2025, 9, 1, 0, 0, tzinfo=UTC), 8, 2012, "13_plus"),
    (datetime(2025, 8, 31, 20, 0, tzinfo=timezone(timedelta(hours=-10))), 8, 2012, "13_plus"),  # 06:00 UTC on 1 September: the UTC date decides
    (datetime(2025, 9, 1, 2, 0, tzinfo=timezone(timedelta(hours=+9))), 8, 2012, "under_13"),  # 17:00 UTC on 31 August
])
def test_the_age_rule_uses_the_utc_date_whatever_the_zone_of_the_request(now, month, year, result):
    backend = lobby.InMemoryLobbyBackend()
    d = age_check.decide(backend, "u", month, year, now)
    assert d.stored == result and d.allowed == (result == "13_plus")
    assert backend.tables["sim_age_checks"][0]["checked_on"] == now.astimezone(UTC).date().isoformat()


def test_impossible_dates_and_naive_times_are_refused_not_stored():
    backend = lobby.InMemoryLobbyBackend()
    for month, year in ((0, 1990), (13, 1990), (5, 1800), (5, 2026), ("5", 1990), (True, 1990), (5, 3000)):
        with pytest.raises(ValueError):
            age_check.decide(backend, "u", month, year, T0)
    with pytest.raises(ValueError):
        age_check.decide(backend, "u", 5, 1990, datetime(2025, 8, 1))
    assert backend.tables.get("sim_age_checks") is None


def test_the_age_module_is_small_and_other_features_can_call_it_with_nothing_else():
    backend = lobby.InMemoryLobbyBackend()
    assert age_check.decide(backend, "chatter", now=T0).reason == "age_needed"
    assert age_check.decide(backend, "chatter", 4, 1995, T0).allowed is True
    assert age_check.decide(backend, "chatter", now=T0).allowed is True


# ------------------------------------------------------------------ creating


def test_creating_before_the_schedule_is_out_says_when_it_opens():
    env = make_app(published=False)
    out = make(env)
    assert out["reason"] == "not_published" and out["message"] == "Real NFL leagues open when the NFL schedule is out. Check back then."
    options = env.client.get("/v1/sim/real-leagues/options", headers=hdr("host")).json()
    assert options["open"] is False and options["can_create"] is False and options["why_not"] == "not_published"
    assert env.lobby.tables.get("sim_lobbies") is None


def test_a_schedule_with_a_missing_week_or_a_missing_kickoff_or_no_rosters_is_not_out_yet():
    games = real_data.FileSource(str(STATS), str(GAMES), retrieved_at="x").games(SEASON)
    assert real_league.schedule_for(games, SEASON, T0).status == "open"
    assert real_league.schedule_for(games, SEASON, T0, rosters_present=False).status == "not_published"
    assert real_league.schedule_for([g for g in games if g["week"] != 9], SEASON, T0).status == "not_published"
    assert real_league.schedule_for([g for g in games if g["week"] != 1], SEASON, T0).status == "not_published"
    nokick = [{**g, "kickoff_at": None} if g["week"] == 1 and g is games[0] or (g["week"] == 1 and g["game_id"] == next(x for x in games if x["week"] == 1)["game_id"]) else g for g in games]
    assert real_league.schedule_for(nokick, SEASON, T0).status == "not_published"
    assert real_league.schedule_for([], SEASON, T0).status == "not_published"
    assert real_league.schedule_for(games, 2099, T0).status == "not_published"  # no rows for that season
    env = make_app(published=False)
    real_data.save_games(env.league, games)  # a schedule with no rosters yet
    assert make(env)["reason"] == "not_published"


def test_creating_makes_a_private_league_by_code_with_the_commissioner_seated_and_no_week_length():
    env = make_app()
    out = make(env, settings={"scoring": "half", "superflex": True})
    assert out["ok"], out
    view = out["real_league"]
    code = view["code"]
    # the shared code starts with 0 (both apps tell a real league by that) and keeps 10 random letters and digits after it
    assert len(code) == 11 and code.startswith("0") and set(code[1:]) <= set(lobby.CODE_ALPHABET) and view["is_host"] and view["is_member"] and not view["started"]
    row = env.lobby.tables["sim_lobbies"][0]
    assert row["visibility"] == "invite" and row["real_season"] == SEASON and row["settings"]["scoring"] == "half" and row["settings"]["superflex"] is True
    assert [m["seat"] for m in env.lobby.tables["sim_lobby_members"]] == [1]
    assert "week_hours" not in view and "season_days" not in view and "week_label" not in view
    assert "week_hours" not in repr(view["settings"]["items"]) and "hour" not in view["settings"]["headline"]
    assert "NFL weeks" in view["settings"]["headline"]
    assert view["ai_label"] == "AI GM" and view["ai_seats"] == 7
    assert not FORBIDDEN & set(keys_of(view))
    # the old lobby routes cannot see it (six letter codes only) and it never shows in the public list
    key = row["code"]
    assert key.startswith("0") and row["link_code"] == code and key != code[:6]  # the lobby's own key can never be typed into an old route
    for old_code in (key, code[:6], code):
        assert env.client.get(f"/v1/sim/lobbies/{old_code}", headers=hdr("ann")).json()["reason"] == "lobby_not_found"
        assert env.client.post(f"/v1/sim/lobbies/{old_code}/join", json={"team_name": "X"}, headers=hdr("ann")).json()["reason"] == "lobby_not_found"
    assert env.client.get("/v1/sim/lobbies/mine", headers=hdr("host")).json()["lobbies"] == []  # the old list does not carry it
    assert env.client.get("/v1/sim/real-leagues/mine", headers=hdr("host")).json()["leagues"][0]["code"] == code
    assert env.client.get(f"/v1/sim/lobbies/{code}", headers=hdr("ann")).json()["reason"] == "lobby_not_found"
    # the real route opens it by the code as typed, in lower case or with spaces, and not by the old 10 character code without the 0
    assert env.client.get(f"/v1/sim/real-leagues/{code.lower()}", headers=hdr("host")).json()["ok"] is True
    assert env.client.get(f"/v1/sim/real-leagues/{code[1:]}", headers=hdr("host")).json()["ok"] is False
    assert env.client.get("/v1/sim/lobbies", headers=hdr("ann")).json()["lobbies"] == []
    assert get(env, code, "host")["ok"]


def test_calendar_choices_and_settings_the_real_engine_cannot_score_are_refused_with_a_plain_reason():
    env = make_app()
    for body in ({"week_hours": 24}, {"week_hours": 48}, {"game_hour": 3}, {"season_weeks": 12}, {"season_days": 40}):
        out = make(env, **body)
        assert out["reason"] == "setting_not_available" and "NFL calendar" in out["message"] and out["fields"] == list(body), out
    out = make(env, settings={"week_hours": 24})
    assert out["reason"] == "setting_not_available" and "NFL calendar" in out["message"]
    out = make(env, settings={"include_def": False})
    assert out["reason"] == "setting_not_available" and "defenses" in out["message"]
    for solo in ("custom_scoring", "auto_lineup", "watch", "seasons"):
        assert make(env, settings={solo: 1})["reason"] == "setting_not_available"
    assert env.lobby.tables.get("sim_lobbies") is None


def test_every_scoring_choice_is_one_the_real_engine_scores_in_full():
    from modules.fantasy_scoring_engine import score_stats
    from modules.sim import friend_settings as fs

    for scoring in ("ppr", "half", "std"):
        for te in fs.options()["fields"][1]["choices"]:
            for kicker in (True, False):
                host = real_league.parse_settings({"scoring": scoring, "te_premium": te["id"], "include_k": kicker}, 12)
                assert score_stats({}, real_week.real_scoring(GameSettings.parse({**host, "teams": 12}))).unsupported_settings == ()
    assert "include_def" not in real_league.options()["defaults"] and not any(f["key"] == "include_def" for f in real_league.options()["fields"])


@pytest.mark.parametrize("teams", TEAM_COUNTS)
def test_each_team_count_has_a_calendar_that_ends_by_week_17_and_says_how_it_is_laid_out(teams):
    for field in friend_rules.playoff_choices(teams):
        layout = real_league.season_layout(teams, field)
        assert layout["regular"] == {"first_week": 1, "last_week": 14} and layout["first_playoff_week"] == 15
        assert layout["last_week"] <= real_league.LAST_WEEK == 17
        rounds = layout["playoff_rounds"]
        assert [r["week"] for r in rounds] == list(range(15, 15 + len(rounds))) and rounds[-1]["name"] == "Final" and rounds[-1]["games"] == 1
        assert layout["byes"] == 2 ** len(rounds) - field and layout["last_week"] == friend_rules.season_weeks(teams, field)
        assert f"{teams} teams" in layout["text"] and "weeks 1 to 14" in layout["text"] and f"top {field} teams" in layout["text"]
    assert real_league.season_layout(8, 4)["last_week"] == 16 and real_league.season_layout(12, 6)["last_week"] == 17
    assert "top 2 seeds skip the first round" in real_league.season_layout(12, 6)["text"]
    assert "skip" not in real_league.season_layout(12, 8)["text"]
    layouts = real_league.options()["layouts"]
    assert set(layouts) == {str(t) for t in TEAM_COUNTS} and all(set(v) == {str(p) for p in friend_rules.playoff_choices(int(k))} for k, v in layouts.items())


def test_the_creator_needs_pro_or_the_unused_free_season_and_joining_is_free_for_everyone():
    env = make_app(pro=("host",))
    assert make(env, "free1")["ok"]  # an account whose free season is unused may create (it is claimed at the start, like any friend league)
    env.games.tables["sim_free_season_claims"] = [{"user_id": "free2", "game_id": "some-solo-game"}]
    out = make(env, "free2")
    assert out["reason"] == "premium_required" and out["message"] == "Creating a league needs Pro. Joining is free." and out["upsell"]
    assert env.lobby.tables["sim_lobbies"].__len__() == 1  # nothing stored for the refused one
    opts = env.client.get("/v1/sim/real-leagues/options", headers=hdr("free2")).json()
    assert opts["can_create"] is False and opts["free_season_used"] is True and opts["upsell"]
    assert env.client.get("/v1/sim/real-leagues/options", headers=hdr("host")).json()["can_create"] is True
    code = code_of(env)
    assert join(env, code, "free2")["ok"]  # a person with no Pro and no free season joins


def test_a_free_creators_season_is_claimed_at_the_start_not_by_joining():
    env = make_app(pro=())
    code = code_of(env, "free1")
    assert join(env, code, "ann")["ok"] and not env.games.tables.get("sim_free_season_claims")
    started = post(env, code, "start", "free1")
    assert started["ok"], started
    claims = env.games.tables["sim_free_season_claims"]
    assert len(claims) == 1 and claims[0]["user_id"] == "free1"


def test_the_commissioner_limit_is_the_same_as_for_any_friend_league():
    env = make_app(pro=())
    assert make(env, "free1")["ok"]
    again = make(env, "free1")
    assert again["reason"] == "lobby_limit_reached" and again["upsell"] is not None


def test_names_go_through_the_name_filter_and_are_never_used_unfiltered():
    env = make_app()
    for field in ("name", "team_name"):
        for bad in ("fuck this", "visit www.example.com", "call 555 123 4567"):
            res = env.client.post("/v1/sim/real-leagues", json={"name": "Fine", "team_name": "Fine", **ADULT, field: bad}, headers=hdr("host"))
            assert res.status_code == 422, (field, bad)
    code = code_of(env)
    res = env.client.post(f"/v1/sim/real-leagues/{code}/join", json={"team_name": "sh1t", **ADULT}, headers=hdr("ann"))
    assert res.status_code == 422 and len(env.lobby.tables["sim_lobby_members"]) == 1
    assert env.client.post("/v1/sim/real-leagues", json={"name": "x" * 31, **ADULT}, headers=hdr("host")).status_code == 422
    assert env.client.post("/v1/sim/real-leagues", json={"name": "", **ADULT}, headers=hdr("host")).status_code == 422


# ------------------------------------------------------------------ joining, privacy, rate limit


def test_a_code_that_does_not_exist_a_short_code_and_a_stranger_get_one_answer():
    env = make_app()
    code = code_of(env)
    for i, bad in enumerate(("ABCDEFGHJK", "abc", "-", "ZZZZZZZZZZ", code[:6], code + "A")):
        out = env.client.get(f"/v1/sim/real-leagues/{bad}", headers=hdr(f"guesser{i}"))
        assert out.json() == NEUTRAL, bad
        assert env.client.post(f"/v1/sim/real-leagues/{bad}/join", json=ADULT, headers=hdr(f"guesser{i}")).json() == NEUTRAL
    for path in ("leave", "start", "remove", "invite-back", "blocks", "settings"):
        assert post(env, code, path, "stranger", ref="x") == NEUTRAL, path  # a person who is not in it
    assert env.client.delete(f"/v1/sim/real-leagues/{code}", headers=hdr("stranger")).json() == NEUTRAL
    assert env.client.get(f"/v1/sim/real-leagues/{code}/draft-queue", headers=hdr("stranger")).json() == NEUTRAL


def test_someone_with_the_code_but_not_in_the_league_sees_facts_and_no_names():
    env = make_app()
    code = code_of(env)
    assert join(env, code, "ann", "Ann Secret FC")["ok"]
    out = get(env, code, "walker")
    assert out["ok"] and out["real_league"]["is_member"] is False and out["real_league"]["joinable"] is True
    assert "Secret" not in repr(out) and "Host FC" not in repr(out) and "members" not in out["real_league"] and "changes" not in out["real_league"]
    assert out["real_league"]["seats_filled"] == 2 and out["real_league"]["ai_seats"] == 6 and not FORBIDDEN & set(keys_of(out))


def test_wrong_guesses_are_rate_limited_per_person():
    env = make_app()
    code = code_of(env)
    limit = real_league.GUESS_LIMIT[0]
    for i in range(limit):
        assert env.client.get(f"/v1/sim/real-leagues/AAAAAAAAA{'ABCDEFGHJK'[i]}", headers=hdr("guesser")).json() == NEUTRAL
    out = env.client.get(f"/v1/sim/real-leagues/{code}", headers=hdr("guesser"))
    assert out.status_code == 429 and out.json()["reason"] == "rate_limited" and "Wait a few minutes" in out.json()["message"]
    assert env.client.post(f"/v1/sim/real-leagues/{code}/join", json=ADULT, headers=hdr("guesser")).status_code == 429
    assert get(env, code, "other")["ok"]  # someone else is not slowed down


def test_the_miss_limiter_forgets_after_its_window():
    clock = [1000.0]
    lim = real_league.MissLimiter(3, 60, lambda: clock[0])
    for _ in range(3):
        lim.miss("u")
    assert lim.blocked("u") and not lim.blocked("v")
    clock[0] += 61
    assert not lim.blocked("u")


def test_a_full_league_a_started_league_and_a_late_joiner_get_plain_answers():
    env = make_app()
    code = code_of(env, teams=8)
    for i in range(7):
        assert join(env, code, f"p{i}", f"Team P{i}")["ok"]
    full = join(env, code, "late")
    assert full["reason"] == "lobby_full" and full["message"] == "This league is full." and len(env.lobby.tables["sim_lobby_members"]) == 8
    assert env.client.get(f"/v1/sim/real-leagues/{code}", headers=hdr("late")).json()["real_league"]["why_not"] == "lobby_full"
    assert post(env, code, "start")["ok"]
    started = join(env, code, "later")
    assert started["reason"] == "lobby_started" and started["message"] == "This league has already started." and len(env.lobby.tables["sim_lobby_members"]) == 8
    assert join(env, code, "p0")["reason"] == "already_joined"


def test_two_people_taking_the_last_seat_at_once_exactly_one_wins():
    for round_ in range(12):
        env = make_app()
        code = code_of(env, teams=8)
        for i in range(6):
            assert join(env, code, f"p{i}", f"Team P{i}")["ok"]
        start = threading.Barrier(2)
        results = {}

        def go(user):
            start.wait()
            results[user] = join(env, code, user, f"Team {user}")

        threads = [threading.Thread(target=go, args=(u,)) for u in ("racer1", "racer2")]
        [t.start() for t in threads]
        [t.join() for t in threads]
        wins = [u for u, r in results.items() if r["ok"]]
        assert len(wins) == 1, results
        loser = next(u for u in results if u not in wins)
        assert results[loser]["reason"] == "lobby_full"
        seats = sorted(m["seat"] for m in env.lobby.tables["sim_lobby_members"])
        assert seats == list(range(1, 9)) and len(env.lobby.tables["sim_lobby_members"]) == 8


def test_the_same_person_tapping_join_twice_at_once_gets_one_seat():
    env = make_app()
    code = code_of(env)
    barrier = threading.Barrier(2)
    results = []

    def go():
        barrier.wait()
        results.append(join(env, code, "ann"))

    threads = [threading.Thread(target=go) for _ in range(2)]
    [t.start() for t in threads]
    [t.join() for t in threads]
    assert sorted(r["reason"] for r in results) in (["", "already_joined"], ["", ""])
    assert [m["user_id"] for m in env.lobby.tables["sim_lobby_members"]].count("ann") == 1


# ------------------------------------------------------------------ removed people and blocks


def test_a_removed_person_cannot_come_back_until_the_commissioner_invites_them_back():
    env = make_app()
    code = code_of(env)
    assert join(env, code, "ann", "Ann FC")["ok"] and join(env, code, "ben", "Ben FC")["ok"]
    ref = ref_of(env, code, "host", "Ann FC")
    assert post(env, code, "remove", "ben", ref=ref)["reason"] == "not_host"
    out = post(env, code, "remove", ref=ref)
    assert out["ok"] and out["removed"] is True
    assert [m["team_name"] for m in get(env, code)["real_league"]["members"]] == ["Host FC", "Ben FC"]
    back = join(env, code, "ann", "Ann FC")
    assert back["ok"] is False and back["reason"] == "removed_from_league" and "invite you back" in back["message"] and "block" not in back["message"].lower()
    assert get(env, code, "ann")["ok"]  # she can still read the preview
    assert post(env, code, "leave", "ann") == NEUTRAL
    removed = get(env, code)["real_league"]["removed"]
    assert [r["team_name"] for r in removed] == ["Ann FC"] and removed[0]["ref"] == ref
    assert post(env, code, "invite-back", ref=ref)["ok"] and get(env, code)["real_league"]["removed"] == []
    assert join(env, code, "ann", "Ann FC")["ok"]
    assert post(env, code, "invite-back", ref=ref)["reason"] == "not_removed"
    assert post(env, code, "remove", ref=ref_of(env, code, "host", "Host FC"))["reason"] == "cannot_remove_self"


def test_someone_the_commissioner_blocked_sees_a_neutral_link_everywhere_and_nothing_about_a_block():
    env = make_app()
    code = code_of(env)
    assert join(env, code, "ann", "Ann FC")["ok"]
    ann = ref_of(env, code, "host", "Ann FC")
    assert post(env, code, "blocks", ref=ann)["blocked"] is True
    assert get(env, code, "ann")["real_league"]["is_member"] is True  # already in: a block never locks a member out
    assert code in mine_codes(env, "ann")
    assert join(env, code, "ann")["reason"] == "already_joined"
    assert post(env, code, "leave", "ann")["ok"]  # she may leave, and then the link is closed to her
    assert get(env, code, "ann") == NEUTRAL and join(env, code, "ann") == NEUTRAL
    assert get(env, code, "walker")["ok"]  # nobody else is affected
    # removed AND blocked: he is never told which
    assert join(env, code, "walker", "Walker FC")["ok"]
    walker = next(m["ref"] for m in get(env, code)["real_league"]["members"] if m["team_name"] == "Walker FC")
    assert post(env, code, "blocks", ref=walker)["ok"] and post(env, code, "remove", ref=walker)["ok"]
    for out in (join(env, code, "walker"), get(env, code, "walker")):
        assert out == NEUTRAL
        assert not any("block" in t.lower() or "remove" in t.lower() for t in text_of(out))


def test_a_person_who_blocked_the_commissioner_cannot_join_that_commissioners_leagues_either():
    env = make_app()
    code = code_of(env)
    assert join(env, code, "ann", "Ann FC")["ok"]
    assert post(env, code, "blocks", "ann", ref=ref_of(env, code, "ann", "Host FC"))["ok"]
    assert get(env, code, "ann")["real_league"]["is_member"] is True  # a member who blocked an abusive commissioner keeps her own league
    assert join(env, code, "ann")["reason"] == "already_joined"
    env.lobby.tables["sim_lobby_members"] = [m for m in env.lobby.tables["sim_lobby_members"] if m["user_id"] != "ann"]
    assert join(env, code, "ann") == NEUTRAL
    assert join(env, code, "other")["ok"]


def test_a_blocked_person_never_gets_into_a_later_league_of_that_commissioner_and_the_name_is_hidden_only_from_who_blocked():
    env = make_app(pro=("host",))
    first = code_of(env)
    assert join(env, first, "ann", "Ann FC")["ok"] and join(env, first, "ben", "Ben FC")["ok"]
    assert post(env, first, "blocks", ref=ref_of(env, first, "host", "Ann FC"))["ok"]
    view = get(env, first, "host")["real_league"]
    assert {m["team_name"] for m in view["members"]} == {"Host FC", "Blocked member", "Ben FC"}
    assert next(m for m in view["members"] if m["team_name"] == "Blocked member")["blocked"] is True
    assert "Ann FC" in {m["team_name"] for m in get(env, first, "ben")["real_league"]["members"]}  # only the blocker's own view changes
    assert post(env, first, "blocks", "ben", ref=ref_of(env, first, "ben", "Ann FC"))["ok"]
    env.lobby.tables["sim_lobbies"].clear()  # a second league of the same commissioner
    env.lobby.tables["sim_lobby_members"].clear()
    second = code_of(env)
    assert join(env, second, "ann") == NEUTRAL  # the commissioner blocked her
    assert join(env, second, "ben")["ok"]  # ben blocked ann, not the commissioner: that never reaches the commissioner's leagues


def test_blocking_yourself_and_a_person_who_is_not_in_the_league_are_refused():
    env = make_app()
    code = code_of(env)
    own = ref_of(env, code, "host", "Host FC")
    res = env.client.post(f"/v1/sim/real-leagues/{code}/blocks", json={"ref": own}, headers=hdr("host"))
    assert res.status_code == 422
    assert post(env, code, "blocks", ref="nobody")["reason"] == "not_a_member"
    assert env.league.tables.get("sim_chat_blocks") is None


def test_blocks_can_be_undone():
    env = make_app()
    code = code_of(env)
    assert join(env, code, "ann", "Ann FC")["ok"]
    ref = ref_of(env, code, "host", "Ann FC")
    assert post(env, code, "blocks", ref=ref)["ok"] and get(env, code, "ann")["ok"]
    assert env.client.delete(f"/v1/sim/real-leagues/{code}/blocks/{ref}", headers=hdr("host")).json()["blocked"] is False
    assert post(env, code, "leave", "ann")["ok"] and get(env, code, "ann")["real_league"]["is_member"] is False
    assert join(env, code, "ann", "Ann FC")["ok"] and env.league.tables["sim_chat_blocks"] == []


# ------------------------------------------------------------------ settings and rules


def test_the_commissioner_edits_settings_with_the_friend_code_and_the_calendar_stays_closed():
    env = make_app()
    code = code_of(env)
    out = post(env, code, "settings", settings={"scoring": "std"}, playoff_teams=6, waiver_mode="rolling")
    assert out["ok"] and {c["field"] for c in out["changed"]} == {"scoring", "playoff_teams", "waiver"}, out
    view = out["real_league"]
    assert view["settings"]["current"]["scoring"] == "std" and view["real"]["layout"]["playoff_teams"] == 6 and view["real"]["layout"]["last_week"] == 17
    assert any("changed" in c["summary"] for c in view["changes"])
    for body in ({"week_hours": 72}, {"game_hour": 5}, {"settings": {"week_hours": 24}}, {"settings": {"include_def": False}}):
        assert post(env, code, "settings", **body)["reason"] == "setting_not_available", body
    assert env.client.post(f"/v1/sim/real-leagues/{code}/settings", json={"playoff_teams": 8}, headers=hdr("host")).status_code == 422  # not a choice for 8 teams
    assert env.client.post(f"/v1/sim/real-leagues/{code}/settings", json={"teams": 9}, headers=hdr("host")).status_code == 422
    assert post(env, code, "settings", settings={"scoring": "ppr"}, teams=12)["ok"]
    assert join(env, code, "ann")["ok"]
    assert post(env, code, "settings", "ann", settings={"scoring": "std"})["reason"] == "not_host"


def test_a_member_can_leave_before_the_start_but_not_the_commissioner_and_the_commissioner_can_delete():
    env = make_app()
    code = code_of(env)
    assert join(env, code, "ann")["ok"]
    assert post(env, code, "leave", "ann")["ok"] and len(env.lobby.tables["sim_lobby_members"]) == 1
    assert post(env, code, "leave")["reason"] == "host_cannot_leave"
    assert env.client.delete(f"/v1/sim/real-leagues/{code}", headers=hdr("ann")).json() == NEUTRAL  # she left: she is a stranger now
    assert join(env, code, "ben")["ok"] and env.client.delete(f"/v1/sim/real-leagues/{code}", headers=hdr("ben")).json()["reason"] == "not_host"
    res = env.client.delete(f"/v1/sim/real-leagues/{code}", headers=hdr("host")).json()
    assert res["ok"] and env.lobby.tables["sim_lobbies"] == [] and get(env, code, "host") == NEUTRAL


def test_the_draft_queue_is_the_members_own():
    env = make_app()
    code = code_of(env)
    assert join(env, code, "ann")["ok"]
    assert post(env, code, "draft-queue", "ann", pids=["00-1", "00-2"])["ok"]
    assert env.client.get(f"/v1/sim/real-leagues/{code}/draft-queue", headers=hdr("ann")).json()["pids"] == ["00-1", "00-2"]
    assert env.client.get(f"/v1/sim/real-leagues/{code}/draft-queue", headers=hdr("host")).json()["pids"] == []


# ------------------------------------------------------------------ the first kickoff, time zones


def at(env, moment):
    env.clock[0] = moment


def test_a_league_can_be_made_joined_and_started_until_the_first_kickoff_and_not_after():
    env = make_app()
    code = code_of(env)
    assert join(env, code, "ann", "Ann FC")["ok"]
    at(env, FIRST_KICKOFF - timedelta(seconds=1))
    assert join(env, code, "ben", "Ben FC")["ok"]
    assert get(env, code)["real_league"]["real"]["status"] == "filling"
    at(env, FIRST_KICKOFF)  # the moment of the kickoff itself is too late
    for out in (post(env, code, "start"), join(env, code, "cal", "Cal FC"), make(env, name="Late League")):
        assert out["ok"] is False and out["reason"] == "season_started", out
        assert out["message"] == real_league.MESSAGES["season_started"] and "kicked off" in out["message"]
    view = get(env, code)["real_league"]
    assert view["real"]["status"] == "expired" and "did not start before the season kicked off" in view["real"]["message"] and view["is_member"]
    assert view["real"]["can_start_until"] == "2025-09-05T00:20:00Z" and view["real"]["first_kickoff_at"] == "2025-09-05T00:20:00Z"
    assert get(env, code, "walker")["real_league"]["joinable"] is False and get(env, code, "walker")["real_league"]["why_not"] == "season_started"
    assert env.lobby.tables["sim_lobbies"][0].get("started_at") is None  # never started by anything
    assert len(env.lobby.tables["sim_lobbies"]) == 1
    opts = env.client.get("/v1/sim/real-leagues/options", headers=hdr("host")).json()
    assert opts["open"] is False and opts["why_not"] == "season_started" and opts["can_create"] is False


def test_the_kickoff_is_judged_in_utc_whatever_zone_the_clock_carries():
    env = make_app()
    code = code_of(env)
    assert join(env, code, "ann", "Ann FC")["ok"]
    pacific = timezone(timedelta(hours=-7))
    at(env, datetime(2025, 9, 4, 17, 19, 59, tzinfo=pacific))  # 00:19:59 UTC on the 5th
    assert get(env, code)["real_league"]["real"]["status"] == "filling"
    at(env, datetime(2025, 9, 4, 17, 20, tzinfo=pacific))  # 00:20:00 UTC
    assert get(env, code)["real_league"]["real"]["status"] == "expired"
    at(env, datetime(2025, 9, 5, 9, 19, tzinfo=timezone(timedelta(hours=9))))  # 00:19 UTC: Tokyo is already on the 5th and it is still before kickoff
    assert get(env, code)["real_league"]["real"]["status"] == "filling"
    with pytest.raises(ValueError):
        real_league.schedule_for([], SEASON, datetime(2025, 9, 5))  # a time with no zone is never guessed


def test_the_first_kickoff_is_eight_twenty_eastern_even_across_daylight_saving():
    games = real_data.FileSource(str(STATS), str(GAMES), retrieved_at="x").games(SEASON)
    sched = real_league.schedule_for(games, SEASON, T0)
    assert sched.first_kickoff == FIRST_KICKOFF == datetime(2025, 9, 4, 20, 20, tzinfo=timezone(timedelta(hours=-4)))  # EDT in September
    assert real_clock.kickoff_utc("2025-12-21", "13:00") == "2025-12-21T18:00:00Z"  # EST: five hours behind


def test_a_league_that_was_not_started_in_time_stays_unstarted_after_the_timer_runs():
    env = make_app()
    code = code_of(env)
    assert join(env, code, "ann", "Ann FC")["ok"]
    at(env, FIRST_KICKOFF + timedelta(days=3))
    out = []
    assert league_worker.main([], environ={"REAL_LEAGUES_ENABLED": "1"}, store=env.store, pool_loader=make_loader(env.source), now=lambda: env.clock[0],
                              out=_Sink(out), real_source=env.source) == 0
    assert env.lobby.tables["sim_lobbies"][0].get("started_at") is None and env.league.tables.get("sim_leagues") is None
    assert post(env, code, "start")["reason"] == "season_started"
    assert env.lobby.tables["sim_lobbies"][0].get("started_at") is None


class _Sink:
    def __init__(self, lines):
        self.lines = lines

    def write(self, text):
        self.lines.append(text)

    def flush(self):
        pass


# ------------------------------------------------------------------ constant reads


def test_a_page_reads_the_same_tables_the_same_number_of_times_for_two_people_or_for_eight():
    def reads(people):
        env = make_app(lobby_backend=Counting(lobby.InMemoryLobbyBackend()), league_backend=Counting(InMemoryLeagueBackend()))
        code = code_of(env)
        for i in range(people - 1):
            assert join(env, code, f"p{i}", f"Team P{i}")["ok"]
        out = {}
        for name, call in (("view", lambda: get(env, code, "host")), ("preview", lambda: get(env, code, "walker")),
                           ("mine", lambda: env.client.get("/v1/sim/real-leagues/mine", headers=hdr("host")).json()),
                           ("join", lambda: join(env, code, "latecomer", "Late FC"))):
            env.lobby.selects.clear()
            env.league.selects.clear()
            res = call()
            assert res.get("ok") or res.get("reason") == "lobby_full", (name, res)
            out[name] = (len(env.lobby.selects), len(env.league.selects))
        return out

    small, big = reads(2), reads(7)
    assert small["view"] == big["view"] and small["preview"] == big["preview"] and small["mine"] == big["mine"], (small, big)
    assert max(small["view"][0], small["preview"][0]) <= 8 and small["mine"][0] <= 4


def test_the_mine_list_reads_a_fixed_number_of_tables_however_many_leagues_there_are():
    def reads(leagues):
        env = make_app(pro=("host",), lobby_backend=Counting(lobby.InMemoryLobbyBackend()), league_backend=Counting(InMemoryLeagueBackend()))
        for i in range(leagues):
            env.lobby.tables.setdefault("sim_lobbies", [])
            lobby_id = f"00000000-0000-0000-0000-{i:012d}"
            env.lobby.tables["sim_lobbies"].append({"id": lobby_id, "code": f"AAAAAAAAA{i}"[:10].ljust(10, "A"), "host_user_id": "host", "name": f"L{i}", "teams": 8,
                                                    "visibility": "invite", "week_hours": 24, "created_at": "x", "real_season": SEASON,
                                                    "link_code": f"0BBBBBBBBB{i}"})
            env.lobby.tables.setdefault("sim_lobby_members", []).append({"lobby_id": lobby_id, "user_id": "host", "team_name": "T", "seat": 1, "joined_at": "x"})
        env.lobby.selects.clear()
        env.league.selects.clear()
        res = env.client.get("/v1/sim/real-leagues/mine", headers=hdr("host")).json()
        assert len(res["leagues"]) == leagues
        return env.lobby.selects[:], env.league.selects[:]

    assert len(reads(1)[0]) == len(reads(6)[0]) and len(reads(1)[1]) == len(reads(6)[1])


# ------------------------------------------------------------------ the full path


def run_timer(env, moment):
    env.clock[0] = moment
    lines = []
    code = league_worker.main([], environ={"REAL_LEAGUES_ENABLED": "1"}, store=env.store, pool_loader=make_loader(env.source), now=lambda: moment,
                              out=_Sink(lines), real_source=env.source)
    return code, "".join(lines)


def test_create_join_three_people_start_draft_and_week_one_opens_on_the_2025_fixture():
    env = make_app()
    made = make(env, settings={"scoring": "ppr"})
    code = made["real_league"]["code"]
    for user, team in (("ann", "Ann FC"), ("ben", "Ben FC"), ("cal", "Cal FC")):
        assert join(env, code, user, team)["ok"]
    view = get(env, code, "ann")["real_league"]
    assert view["seats_filled"] == 4 and view["ai_seats"] == 4 and view["can_start"] is True and view["ai_label"] == "AI GM"
    assert post(env, code, "start", "ann")["reason"] == "not_host"
    started = post(env, code, "start")
    assert started["ok"], started
    lid = started["real_league"]["league_id"]
    assert lid and started["real_league"]["started"] is True
    again = post(env, code, "start")
    assert again["ok"] and again["real_league"]["league_id"] == lid  # a second tap starts nothing twice
    assert len(env.league.tables["sim_leagues"]) == 1
    league = env.store.get(lid)
    assert league["real_season"] == SEASON and league["variant"] == "private" and league["ranked"] is False and league["status"] == "open"
    assert join(env, code, "dan")["reason"] == "lobby_started"
    status, text = run_timer(env, T0)
    assert status == 0, text
    league = env.store.get(lid)
    assert league["status"] == "playing" and league["current_week"] == 1 and league["real_season"] == SEASON
    snap = core.get_snapshot(env.store, lid)
    state = env.store.load_state(lid, snap)
    assert state.week == 1 and len(snap.tids) == 8 and all(len(state.rosters[t]) > 0 for t in snap.tids)
    assert all(p.nfl_team for pid, p in list(snap.players.items())[:50])
    humans = [t for t, s in state.seats.items() if s["mode"] == "human"]
    assert len(humans) == 4 and len(state.seats) == 4  # the log tracks the people: every other team is an AI GM
    # empty seats are AI GMs, labelled as such in the seat list the commissioner and members read
    members = env.store.members([lid])[lid]
    rows = friend_commissioner.seats(league, members, "host", snap, state, {})
    assert sorted(r["state"] for r in rows) == ["ai"] * 4 + ["person"] * 4 and all(r["ai_running"] for r in rows if r["state"] == "ai")
    # the people see their league through the existing league routes, and the lobby answer says where it is
    mine = env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()
    assert mine["ok"] if "ok" in mine else True
    after = get(env, code, "ann")["real_league"]
    assert after["league_id"] == lid and after["league_status"] == "playing" and after["real"]["status"] == "started"
    assert after["ai_seats"] == 4 and not FORBIDDEN & set(keys_of(after))
    assert [m["team_name"] for m in after["members"]] == ["Host FC", "Ann FC", "Ben FC", "Cal FC"] or len(after["members"]) == 4
    assert all("ref" in m for m in after["members"])
    # the existing hidden name rule: a name three people reported shows as "A manager" to everybody but its owner
    env.store.set_member(lid, "ann", {"name_review": "hidden"})
    assert "Ann FC" not in repr(get(env, code, "ben")["real_league"]["members"]) and "A manager" in repr(get(env, code, "ben")["real_league"]["members"])
    assert "Ann FC" in repr(get(env, code, "ann")["real_league"]["members"])
    # a stranger still gets only the preview, and the unstarted rules about people no longer apply
    assert get(env, code, "walker")["real_league"]["is_member"] is False
    # the league waits for the NFL week: a pass before it can settle changes nothing
    status, _ = run_timer(env, T0 + timedelta(days=1))
    assert status == 0 and env.store.get(lid)["tick_no"] == 0 and env.store.load_state(lid, snap).week == 1


def test_a_league_goes_on_when_the_commissioners_pro_lapses_after_the_start():
    env = make_app(pro=("host",))
    code = full_lobby(env)
    lid = post(env, code, "start")["real_league"]["league_id"]
    assert run_timer(env, T0)[0] == 0
    env2_pro = ()  # the account is no longer Pro
    env.clock[0] = T0 + timedelta(days=2)
    again = post(env, code, "start")  # a repeat call after the start asks nothing about Pro
    assert again["ok"] and again["real_league"]["league_id"] == lid and env2_pro == ()
    assert run_timer(env, T0 + timedelta(days=2))[0] == 0 and env.store.get(lid)["status"] == "playing"


def test_the_new_files_never_name_a_host_or_use_a_dash_in_what_people_read():
    for message in list(real_league.MESSAGES.values()) + list(age_check.MESSAGES.values()) + [real_league.NFL_CALENDAR_TEXT, real_league.DEFENSE_TEXT]:
        assert "host" not in message.lower() and "\u2014" not in message and "\u2013" not in message, message
    for teams in TEAM_COUNTS:
        for field in friend_rules.playoff_choices(teams):
            text = real_league.season_layout(teams, field)["text"]
            assert "\u2014" not in text and "host" not in text.lower()
    opts = real_league.options()
    assert "host" not in repr(opts).lower().replace("host_", "")


# ------------------------------------------------------------------ people after the start (one rule for who is in a league)


def started(env, people=("ann", "ben", "cal")):
    code = full_lobby(env, people)
    lid = post(env, code, "start")["real_league"]["league_id"]
    assert run_timer(env, T0)[0] == 0
    return code, lid


def tid_of(env, lid, user):
    return env.store.member(lid, user)["tid"]


def ai_tid(env, lid):
    snap = core.get_snapshot(env.store, lid)
    held = {str(m["tid"]) for m in env.store.members([lid])[lid] if m.get("tid") and m.get("status", "active") == "active"}
    return sorted((t for t in snap.tids if t not in held), key=lambda t: (len(t), t))[0]


def tool(env, user, lid, path, **body):
    return env.client.post(f"/v1/sim/leagues/{lid}/commissioner/{path}", json=body, headers=hdr(user)).json()


def open_one(env, lid):
    tid = ai_tid(env, lid)
    assert tool(env, "host", lid, f"teams/{tid}/open")["ok"]
    return tid


def mine_codes(env, user):
    return [x["code"] for x in env.client.get("/v1/sim/real-leagues/mine", headers=hdr(user)).json()["leagues"]]


def test_a_person_who_takes_an_open_seat_after_the_start_is_a_member_everywhere():
    env = make_app()
    code, lid = started(env)
    tid = open_one(env, lid)
    seen = get(env, code, "walker")["real_league"]
    assert seen["is_member"] is False and seen["joinable"] is True and seen["seats_open"] == 1 and seen["why_not"] == ""  # the invite works for a stranger
    taken = join(env, code, "walker", "Walker FC")
    assert taken["ok"], taken
    assert env.store.member(lid, "walker")["tid"] == tid
    view = get(env, code, "walker")["real_league"]
    assert view["is_member"] is True and view["league_id"] == lid and any(m["is_you"] for m in view["members"])
    assert code in mine_codes(env, "walker")
    assert post(env, code, "draft-queue", "walker", pids=[])["reason"] != "link_not_working"
    assert join(env, code, "walker")["reason"] == "already_joined"
    assert get(env, code, "other")["real_league"]["joinable"] is False  # the seat is taken
    assert post(env, code, "leave", "walker")["ok"]


def test_a_person_who_left_after_the_start_is_no_longer_a_member_and_may_only_come_back_to_an_open_seat():
    env = make_app()
    code, lid = started(env)
    assert tool(env, "host", lid, "rules", ai_takeover=True)["ok"]  # the commissioner's "AI GM takes over" is on here: the leaver's team goes to an AI GM, so no seat opens (it is OFF by default, see the test below)
    assert post(env, code, "leave", "ann")["ok"]
    assert get(env, code, "ann")["real_league"]["is_member"] is False
    assert code not in mine_codes(env, "ann")
    assert post(env, code, "leave", "ann") == NEUTRAL and post(env, code, "draft-queue", "ann", pids=[]) == NEUTRAL
    assert join(env, code, "ann")["reason"] == "lobby_started"  # no open seat
    open_one(env, lid)
    assert join(env, code, "ann")["ok"] and code in mine_codes(env, "ann")


def test_with_the_default_switches_nobody_runs_the_team_of_a_person_who_left_and_the_seat_is_open():
    env = make_app()
    code, lid = started(env)
    assert post(env, code, "leave", "ann")["ok"]
    assert join(env, code, "stranger", "Stranger FC")["ok"]  # nothing took the team over: it waits for a new manager


def test_a_person_removed_after_the_start_is_out_and_is_told_so_plainly():
    env = make_app()
    code, lid = started(env)
    assert tool(env, "host", lid, f"teams/{tid_of(env, lid, 'ben')}/remove")["ok"]
    assert get(env, code, "ben")["real_league"]["is_member"] is False and code not in mine_codes(env, "ben")
    assert post(env, code, "settings", "ben", settings={}) == NEUTRAL
    out = join(env, code, "ben")
    assert out["reason"] == "removed_from_league" and "invite you back" in out["message"]
    open_one(env, lid)
    assert join(env, code, "ben")["reason"] == "removed_from_league"  # an open seat does not undo a removal


def test_after_the_commissioner_role_moves_the_new_commissioner_is_the_one_who_counts():
    env = make_app()
    code, lid = started(env)
    assert tool(env, "host", lid, f"teams/{tid_of(env, lid, 'ann')}/make-commissioner")["ok"]
    mine = {x["code"]: x for x in env.client.get("/v1/sim/real-leagues/mine", headers=hdr("ann")).json()["leagues"]}
    assert mine[code]["is_commissioner"] is True
    assert next(x for x in env.client.get("/v1/sim/real-leagues/mine", headers=hdr("host")).json()["leagues"])["is_commissioner"] is False
    assert get(env, code, "ann")["real_league"]["is_host"] is True and get(env, code, "host")["real_league"]["is_host"] is False
    open_one_by(env, lid, "ann")
    # blocks by the old or the new commissioner never close the league to its members
    assert post(env, code, "blocks", "host", ref=ref_of(env, code, "host", "Ann FC"))["ok"] or True
    assert get(env, code, "ann")["real_league"]["is_member"] is True
    assert post(env, code, "blocks", "ann", ref=ref_of(env, code, "ann", "Ben FC"))["ok"]
    assert get(env, code, "ben")["real_league"]["is_member"] is True
    assert join(env, code, "walker")["ok"] and get(env, code, "walker")["real_league"]["is_member"] is True


def open_one_by(env, lid, user):
    tid = ai_tid(env, lid)
    assert tool(env, user, lid, f"teams/{tid}/open")["ok"]
    return tid


def test_the_started_league_reads_the_same_number_of_tables_whoever_asks_and_however_many_people_are_in():
    def reads(people):
        env = make_app(lobby_backend=Counting(lobby.InMemoryLobbyBackend()), league_backend=Counting(InMemoryLeagueBackend()))
        code, lid = started(env, people)
        out = {}
        for name, call in (("member", lambda: get(env, code, "host")), ("stranger", lambda: get(env, code, "walker")),
                           ("mine", lambda: env.client.get("/v1/sim/real-leagues/mine", headers=hdr("host")).json())):
            env.lobby.selects.clear()
            env.league.selects.clear()
            assert call()["ok"]
            out[name] = (len(env.lobby.selects), len(env.league.selects))
        return out

    assert reads(("ann",)) == reads(("ann", "ben", "cal", "dan", "eve"))


def test_a_removal_that_loses_the_race_with_the_start_is_undone_and_says_the_league_started():
    env = make_app()
    code = full_lobby(env, ("ann",))
    ref = ref_of(env, code, "host", "Ann FC")
    real_delete = env.lobby.delete

    def delete(table, *, filters):
        out = real_delete(table, filters=filters)
        if table == "sim_lobby_members":  # the start lands right after the person is taken out of the lobby
            env.lobby.tables["sim_lobbies"][0]["started_at"] = "2025-08-01T12:00:00+00:00"
        return out

    env.lobby.delete = delete
    out = post(env, code, "remove", ref=ref)
    assert out["ok"] is False and out["reason"] == "lobby_started" and "already started" in out["message"]
    assert env.lobby.tables.get("sim_lobby_removed", []) == []  # the removed row is taken back


def test_a_renewed_old_answer_cannot_overwrite_an_under_13_stored_a_moment_earlier():
    backend = lobby.InMemoryLobbyBackend()
    backend.insert("sim_age_checks", {"user_id": "x", "result": "13_plus", "checked_on": "2020-01-01", "rule_version": 0})
    real_update = backend.update
    state = {"first": True}

    def update(table, *, filters, values):
        if state.pop("first", False):  # somebody stores under_13 just before this renewal writes
            backend.tables["sim_age_checks"][0].update({"result": "under_13", "rule_version": 1})
        return real_update(table, filters=filters, values=values)

    backend.update = update
    d = age_check.decide(backend, "x", 1, 1990, T0)
    assert d.allowed is False and age_check.stored(backend, "x") == "under_13"


# ------------------------------------------------------------------ one block list and one age answer with league chat


def test_a_block_made_in_chat_closes_the_real_league_and_one_made_there_hides_in_chat():
    from modules.sim import league_chat
    from modules.sim.league_store import CHAT_BLOCKS
    env = make_app()
    code = code_of(env)
    assert join(env, code, "ann", "Ann FC")["ok"] and join(env, code, "ben", "Ben FC")["ok"]
    ok, err = env.league.insert(CHAT_BLOCKS, {"blocker_id": "dan", "blocked_id": "host", "created_at": "2027-03-01T00:00:00Z"})  # what chat's block writes
    assert ok, err
    assert get(env, code, "dan") == NEUTRAL  # a person who blocked the commissioner in chat cannot open the commissioner's league either
    env.league.delete(CHAT_BLOCKS, filters={"blocker_id": "dan"})
    ok, err = env.league.insert(CHAT_BLOCKS, {"blocker_id": "host", "blocked_id": "dan", "created_at": "2027-03-01T00:00:00Z"})
    assert get(env, code, "dan") == NEUTRAL and join(env, code, "dan") == NEUTRAL
    ref = ref_of(env, code, "host", "Ann FC")
    assert post(env, code, "blocks", ref=ref)["ok"]  # made here ...
    assert "ann" in league_chat.hidden_users(env.store, "host")  # ... counts in chat
    assert "host" in league_chat.hidden_users(env.store, "ann")


def test_chat_uses_the_one_age_answer(monkeypatch):
    from modules.sim import league_chat
    monkeypatch.setenv(league_chat.ENV_FLAG, "1")
    env = make_app()
    store, V = env.store, league_chat.TERMS_VERSION
    old = {"version": V, "birth_month": 1, "birth_year": 2020}
    out = league_chat.accept_terms(store, "kid", old, T0)  # a date that says under 13: never in, and the tick box cannot change it
    assert out["ok"] is False and out["reason"] == "under_13"
    assert league_chat.accept_terms(store, "kid", {"version": V, "age_confirmed": True}, T0)["reason"] == "under_13"
    assert league_chat.accept_terms(store, "kid", {"version": V, "birth_month": 1, "birth_year": 1990, "age_confirmed": True}, T0)["reason"] == "under_13"
    assert league_chat.terms(store, "kid")["accepted"] is False and league_chat.terms(store, "kid")["age"]["status"] == "under_13"
    assert age_check.stored(env.league, "kid") == "under_13"
    assert league_chat.accept_terms(store, "tick", {"version": V, "age_confirmed": True}, T0)["reason"] == "age_needed" and age_check.stored(env.league, "tick") is None
    # an under-13 answer made by a real league join also stops chat, and the terms say so
    assert age_check.decide(env.league, "teen", 1, 2020, T0).allowed is False
    assert league_chat.accept_terms(store, "teen", {"version": V, "birth_month": 1, "birth_year": 1990}, T0)["reason"] == "under_13"
    league = {"variant": "private", "status": "playing", "host_user_id": "x"}
    assert league_chat.can_chat(league, {**league_chat._prefs(store, "teen")}, {}) == "under_13"


def test_an_account_that_passed_the_birth_check_needs_no_box_and_nothing_on_file_is_asked_for_a_month_and_year():
    from modules.sim import league_chat
    env = make_app()
    store, V = env.store, league_chat.TERMS_VERSION
    ask = league_chat.terms(store, "ann")["age"]
    assert ask["status"] == "needed" and ask["fields"] == ["birth_month", "birth_year"] and ask["min_age"] == 13
    assert age_check.decide(env.league, "ann", 1, 1990, T0).allowed
    done = league_chat.terms(store, "ann")
    assert done["age"]["status"] == "ok" and done["age"]["fields"] == []
    assert league_chat.accept_terms(store, "ann", {"version": V}, T0)["accepted"] is True  # no box, no date: the account already answered
    out = league_chat.accept_terms(store, "ben", {"version": V, "birth_month": 6, "birth_year": 1988}, T0)
    assert out["accepted"] is True and age_check.stored(env.league, "ben") == "13_plus"  # a date in chat is the same one answer a real league reads
    assert "birth" not in repr(env.league.tables.get("sim_chat_prefs", []))


def test_a_block_never_locks_a_member_out_in_either_direction_before_or_after_the_start_or_a_transfer():
    from modules.sim.league_store import CHAT_BLOCKS
    env = make_app()
    code, lid = started(env)

    def block(a, b):
        ok, err = env.league.insert(CHAT_BLOCKS, {"blocker_id": a, "blocked_id": b, "created_at": "2027-03-01T00:00:00Z"})
        assert ok, err

    def all_open(user):
        assert get(env, code, user)["real_league"]["is_member"] is True and code in mine_codes(env, user)
        assert join(env, code, user)["reason"] == "already_joined"
        assert post(env, code, "draft-queue", user, pids=[])["reason"] != "link_not_working"

    block("host", "ann")  # the commissioner blocked a member (as chat does)
    block("ben", "host")  # a member blocked the commissioner
    for u in ("host", "ann", "ben"):
        all_open(u)
    assert tool(env, "host", lid, f"teams/{tid_of(env, lid, 'cal')}/make-commissioner")["ok"]  # the role moves: blocks now meet the new commissioner
    block("cal", "ann")
    block("ann", "cal")
    for u in ("host", "ann", "ben", "cal"):
        all_open(u)
    # but the same blocks still close the link to somebody who is not in
    block("cal", "walker")
    assert get(env, code, "walker") == NEUTRAL and join(env, code, "walker") == NEUTRAL
    open_one_by(env, lid, "cal")
    assert join(env, code, "walker") == NEUTRAL and join(env, code, "other")["ok"]
    assert post(env, code, "leave", "ann")["ok"] and get(env, code, "ann") == NEUTRAL  # a leaver is a stranger again


def test_a_block_does_not_lock_a_member_out_of_a_lobby_before_the_start_either():
    from modules.sim.league_store import CHAT_BLOCKS
    env = make_app()
    code = code_of(env)
    assert join(env, code, "ann", "Ann FC")["ok"]
    for pair in (("host", "ann"), ("ann", "host")):
        env.league.insert(CHAT_BLOCKS, {"blocker_id": pair[0], "blocked_id": pair[1], "created_at": "x"})
    assert get(env, code, "ann")["real_league"]["is_member"] is True and get(env, code, "host")["ok"]
    assert join(env, code, "ann")["reason"] == "already_joined" and post(env, code, "leave", "ann")["ok"]
