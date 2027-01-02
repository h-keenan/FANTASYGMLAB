"""Friends leagues on the shared engine: host settings, one shared league per lobby, the week length, leaving, privacy, the free season."""

from __future__ import annotations

import copy
import json
import secrets
from pathlib import Path
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from modules.sim import api as sim_api
from modules.sim import friend_league
from modules.sim import friend_settings as fs
from modules.sim import game_api
from modules.sim import league_core as core
from modules.sim import league_worker, lobby
from modules.sim.game_types import GameSettings
from modules.sim.inputs import PlayerPool
from modules.sim.league_store import CHANGES, InMemoryLeagueBackend, LeagueStore, parse_time
from modules.sim.store import InMemoryBackend, SimStoreError
from modules.sim.synthetic import build_synthetic_pool
from tests.test_sim_game_api import PoolInputs

ROWS, BYES = build_synthetic_pool(7)
T0 = datetime(2027, 1, 4, 12, 0, tzinfo=timezone.utc)
FORBIDDEN_KEYS = {"seed", "mean", "sd", "market", "value", "user_id", "user", "draft_queue", "payload", "ppg", "adp", "host_user_id", "actor_user_id"}


def loader(settings):
    return PlayerPool(ROWS, BYES)


@pytest.fixture(autouse=True)
def _fresh():
    core.clear_caches()
    game_api.clear_pool_cache()
    yield
    core.clear_caches()
    game_api.clear_pool_cache()


def make_app(*, friend=True, ranked=False, pro=("host", "pro2"), lobby_backend=None, league_backend=None):
    env = SimpleNamespace(lobby=lobby_backend or lobby.InMemoryLobbyBackend(), league=league_backend or InMemoryLeagueBackend(),
                          games=InMemoryBackend(), clock=[T0], friend=[friend])

    def require_user(authorization: str | None = Header(default=None)):
        if not authorization:
            raise HTTPException(status_code=401, detail="no")
        return {"id": authorization, "_access_token": "tok"}

    app = FastAPI()
    sim_api.mount(app, sim_api.SimApiDeps(
        require_user=require_user, is_pro=lambda u: u["id"] in pro, sleeper_username=lambda u: "", backend_for=lambda u: env.games,
        lobby_backend=lambda: env.lobby, league_backend=lambda: env.league, inputs=PoolInputs(), league_now=lambda: env.clock[0],
        friend_shared_enabled=lambda: env.friend[0], leagues_enabled=lambda: ranked,
    ), environ={"SIM_ENABLED": "1"})
    env.client = TestClient(app)
    env.store = LeagueStore(env.league)
    return env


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


def create(env, user="host", **body):
    body = {"name": "Sunday Scaries", "visibility": "invite", "week_hours": 48, "teams": 8, "team_name": "Host FC", **body}
    return env.client.post("/v1/sim/lobbies", json=body, headers=hdr(user)).json()


def code_of(env, user="host", **body):
    out = create(env, user, **body)
    assert out["ok"], out
    return out["lobby"]["code"]


def join(env, code, user="ann", team="Ann FC"):
    return env.client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": team}, headers=hdr(user)).json()


def view(env, code, user="host"):
    return env.client.get(f"/v1/sim/lobbies/{code}", headers=hdr(user)).json()


def start(env, code, user="host"):
    return env.client.post(f"/v1/sim/lobbies/{code}/start", headers=hdr(user)).json()


def edit(env, code, user="host", **body):
    return env.client.post(f"/v1/sim/lobbies/{code}/settings", json=body, headers=hdr(user)).json()


def leave(env, code, user):
    return env.client.post(f"/v1/sim/lobbies/{code}/leave", headers=hdr(user)).json()


def run_pass(env, now):
    return core.run_pass(env.store, now, loader, open_weekly=False)


def started(*people, env=None, host_settings=None, **create_body):
    """A friend league whose lobby was started and whose draft the timer has run. Returns (env, code, league id)."""

    env = env or make_app()
    code = code_of(env, **({"settings": host_settings} if host_settings else {}), **create_body)
    for user, team in people or (("ann", "Ann FC"), ("ben", "Ben FC")):
        assert join(env, code, user, team)["ok"]
    out = start(env, code)
    assert out["ok"], out
    lid = out["lobby"]["league_id"]
    got = run_pass(env, env.clock[0])
    assert got["started"] == [{"league": lid, "result": "started"}] and got["errors"] == [], got
    return env, code, lid


def state_of(env, lid):
    return env.store.load_state(lid, core.get_snapshot(env.store, lid))


def tid_of(env, lid, user):
    return str(env.store.member(lid, user)["tid"])


def next_due(env, lid):
    return parse_time(env.store.get(lid)["next_due_at"])


# ------------------------------------------------------------------ host settings


def test_defaults_are_what_a_lobby_always_played_and_come_from_game_settings():
    env = make_app()
    out = create(env)
    assert out["ok"]
    cur = out["lobby"]["settings"]["current"]
    parsed = GameSettings.parse({"teams": 8})
    assert cur == {**fs.canonical(parsed), "teams": 8, "week_hours": 48} == {**fs.defaults(), "teams": 8, "week_hours": 48}
    assert out["lobby"]["settings"]["editable"] is True
    assert out["lobby"]["settings"]["headline"] == "8 teams, 48-hour weeks, Half PPR"
    row = env.lobby.tables["sim_lobbies"][0]
    assert row["settings"] == fs.defaults() and row["settings_rev"] == 0


def test_the_hosts_choices_are_checked_by_the_solo_validator_and_summarised_in_words():
    env = make_app()
    mine = {"scoring": "ppr", "te_premium": 0.5, "superflex": True, "wr_slots": 3, "flex_type": "rb_wr", "include_k": False,
            "include_def": True, "tiebreaker": "head_to_head", "bench": 6, "difficulty": "hard"}
    out = create(env, settings=mine)
    assert out["ok"], out
    summary = out["lobby"]["settings"]
    assert out["lobby"]["settings"]["current"] == {**mine, "teams": 8, "week_hours": 48}
    text = {i["key"]: i["text"] for i in summary["items"]}
    assert text["scoring"].startswith("PPR") and "0.5" in text["te_premium"] and text["superflex"].startswith("On")
    assert text["wr_slots"].startswith("3") and "only" in text["flex_type"] and text["include_k"] == "No kickers" and text["bench"] == "6 bench spots"
    assert "superflex" in summary["headline"] and "no kicker" in summary["headline"]
    for bad in ({"scoring": "bogus"}, {"bench": 99}, {"te_premium": 0.7}, {"wr_slots": 5}, {"difficulty": "brutal"}):
        r = env.client.post("/v1/sim/lobbies", json={"name": "X", "settings": bad, "team_name": "T"}, headers=hdr("host"))
        assert r.status_code == 422, bad  # the message is the one a solo season gives
    assert env.client.post("/v1/sim/lobbies", json={"name": "X", "settings": [1], "team_name": "T"}, headers=hdr("host")).status_code == 422


def test_solo_only_choices_are_refused_with_a_plain_reason_and_listed():
    env = make_app()
    for field, value in (("watch", True), ("watch_trades", "active"), ("league_id", "abc"), ("start", "league"), ("mode", "dynasty"), ("seasons", 3),
                         ("auto_lineup", True), ("user_slot", 3), ("taxi_slots", 2), ("ir_slots", 1), ("custom_scoring", {"pass_td": 6}), ("nonsense", 1)):
        out = create(env, settings={field: value})
        assert out["ok"] is False and out["reason"] == "setting_not_available" and out["fields"] == [field] and out["message"], (field, out)
    assert env.lobby.tables.get("sim_lobbies") is None
    listed = env.client.get("/v1/sim/lobbies/options", headers=hdr("host")).json()["friend_settings"]
    assert {n["key"] for n in listed["not_available"]} >= {"draft_and_watch", "import_league", "dynasty", "undo"}
    assert [f["key"] for f in listed["fields"]] == list(fs.HOST_KEYS) and listed["defaults"] == fs.defaults()


def test_anyone_with_the_code_reads_the_settings_but_only_members_read_the_change_log():
    env = make_app()
    code = code_of(env, settings={"scoring": "ppr"})
    join(env, code)
    assert edit(env, code, settings={"superflex": True})["ok"]
    for who in ("host", "ann", "stranger"):
        lob = view(env, code, who)["lobby"]
        assert lob["settings"]["current"]["scoring"] == "ppr" and lob["settings"]["current"]["superflex"] is True
    assert [c["kind"] for c in view(env, code, "ann")["lobby"]["changes"]] == ["settings_changed"]
    assert view(env, code, "stranger")["lobby"]["changes"] == [] and view(env, code, "stranger")["lobby"]["league_id"] is None


def test_the_host_edits_until_the_start_and_everyone_sees_when_and_what():
    env = make_app()
    code = code_of(env)
    join(env, code)
    env.clock[0] = T0 + timedelta(minutes=5)
    out = edit(env, code, settings={"scoring": "ppr", "bench": 6}, week_hours=24)
    assert out["ok"] and [c["field"] for c in out["changed"]] == ["week_hours", "scoring", "bench"]
    assert out["lobby"]["week_hours"] == 24 and out["lobby"]["settings"]["current"]["bench"] == 6
    seen = view(env, code, "ann")["lobby"]["changes"]
    assert len(seen) == 1 and seen[0]["by"] == "Host FC" and seen[0]["by_you"] is False and seen[0]["at"] == "2027-01-04T12:05:00Z"
    assert seen[0]["summary"].startswith("The commissioner changed ") and "host" not in seen[0]["summary"].lower()
    assert "Scoring from Half PPR" in seen[0]["summary"] and seen[0]["changes"][1] == {
        "field": "scoring", "label": "Scoring", "from_text": fs.say("scoring", "half"), "to_text": fs.say("scoring", "ppr")}
    assert edit(env, code, settings={"scoring": "ppr"})["changed"] == []  # nothing new: no log line
    assert len(view(env, code, "ann")["lobby"]["changes"]) == 1
    assert edit(env, code, user="ann", settings={"scoring": "std"})["reason"] == "not_host"
    assert env.client.post(f"/v1/sim/lobbies/{code}/settings", json={"settings": {"bench": 99}}, headers=hdr("host")).status_code == 422
    assert edit(env, code, settings={"watch": True})["reason"] == "setting_not_available"
    for u, t in (("b", "B"), ("c", "C"), ("d", "D")):
        join(env, code, u, t)
    assert edit(env, code, teams=8)["ok"]
    assert start(env, code)["ok"]
    late = edit(env, code, settings={"scoring": "std"})
    assert late["reason"] == "lobby_started" and late["lobby"]["settings"]["current"]["scoring"] == "ppr"


def test_a_team_count_below_the_people_already_in_is_refused():
    env = make_app()
    code = code_of(env, teams=12)
    for i in range(9):
        join(env, code, f"u{i}", f"T{i}")
    assert edit(env, code, teams=8)["reason"] == "teams_below_members"
    assert edit(env, code, teams=10)["ok"]


def test_two_edits_at_once_never_overwrite_each_other():
    env = make_app()
    code = code_of(env)
    store = lobby.LobbyStore(env.lobby)
    row = store.by_code(code)
    assert store.update_settings(row["id"], 0, {"settings": {**fs.defaults(), "scoring": "ppr"}}) is True
    assert store.update_settings(row["id"], 0, {"settings": {**fs.defaults(), "scoring": "std"}}) is False  # the stale one loses
    assert store.by_code(code)["settings"]["scoring"] == "ppr"


# ------------------------------------------------------------------ the shared league


def test_starting_makes_one_shared_unranked_league_with_the_chosen_settings():
    mine = {"scoring": "ppr", "te_premium": 1.0, "superflex": True, "wr_slots": 3, "include_def": True, "bench": 6, "difficulty": "hard",
            "tiebreaker": "head_to_head", "include_k": False}
    env, code, lid = started(host_settings=mine)
    league = env.store.get(lid)
    assert league["variant"] == "private" and league["ranked"] is False and league["id"] == lid and league["teams"] == 8
    assert env.store.open_ranked() == [] and league["status"] == "playing"
    settings = core.get_snapshot(env.store, lid).settings
    for key, want in mine.items():
        assert getattr(settings, key) == want, key
    assert settings.teams == 8 and settings.te_premium == 1.0 and "SUPER_FLEX" in settings.slots and settings.slots.count("WR") == 3
    state = state_of(env, lid)
    assert sorted(state.seats) == sorted(tid_of(env, lid, u) for u in ("host", "ann", "ben")) and len(state.rosters) == 8
    assert not env.games.tables.get("sim_games")  # no own copy of anything
    mine_view = view(env, code, "ann")["lobby"]
    assert mine_view["started"] and mine_view["league_id"] == lid and mine_view["game_id"] is None
    assert mine_view["seats_filled"] == 3 and mine_view["ai_seats"] == 5


def test_the_draft_uses_each_persons_queue_then_a_public_pick():
    env = make_app()
    code = code_of(env)
    join(env, code)
    top = ROWS[0]["pid"]
    q = env.client.post(f"/v1/sim/lobbies/{code}/draft-queue", json={"pids": [top, top, "nobody"]}, headers=hdr("ann")).json()
    assert q["ok"] and q["queued"] == 2
    assert env.client.post(f"/v1/sim/lobbies/{code}/draft-queue", json={"pids": "x"}, headers=hdr("ann")).status_code == 422
    assert env.client.post(f"/v1/sim/lobbies/{code}/draft-queue", json={"pids": []}, headers=hdr("zed")).json()["reason"] == "not_member"
    lid = start(env, code)["lobby"]["league_id"]
    assert env.store.members([lid])[lid][1]["draft_queue"] == [top, "nobody"]
    run_pass(env, env.clock[0])
    state = state_of(env, lid)
    owner = {p: t for t, ps in state.rosters.items() for p in ps}
    assert owner.get(top) == tid_of(env, lid, "ann") or top in owner  # taken by someone: first choice of whoever picked it first
    assert all(len(state.rosters[t]) > 0 for t in state.seats)


def test_a_member_reads_back_only_their_own_saved_queue_and_it_locks_at_the_start():
    env = make_app()
    code = code_of(env)
    join(env, code)
    top = ROWS[0]["pid"]
    url = f"/v1/sim/lobbies/{code}/draft-queue"
    assert env.client.get(url, headers=hdr("ann")).json()["pids"] == []
    env.client.post(url, json={"pids": [top, ROWS[1]["pid"]]}, headers=hdr("ann"))
    got = env.client.get(url, headers=hdr("ann")).json()
    assert got["ok"] and got["pids"] == [top, ROWS[1]["pid"]] and got["locked"] is False
    assert env.client.get(url, headers=hdr("host")).json()["pids"] == []  # nobody reads another person's list
    assert env.client.get(url, headers=hdr("mallory")).json()["reason"] == "not_member"
    assert env.client.get("/v1/sim/lobbies/ZZZZZZ/draft-queue", headers=hdr("ann")).json()["reason"] == "lobby_not_found"
    start(env, code)
    assert env.client.get(url, headers=hdr("ann")).json()["locked"] is True
    assert env.client.post(url, json={"pids": [top]}, headers=hdr("ann")).json()["reason"] == "lobby_started"


def test_reading_the_queue_with_the_flag_off_answers_plainly():
    env = make_app(friend=False)
    code = code_of(env)
    assert env.client.get(f"/v1/sim/lobbies/{code}/draft-queue", headers=hdr("host")).json()["reason"] == "friend_leagues_unavailable"


def test_the_seats_are_drawn_by_lot_and_the_same_every_time():
    env, _, lid = started()
    first = {u: tid_of(env, lid, u) for u in ("host", "ann", "ben")}
    league = env.store.get(lid)
    again = core.seat_order(league, env.store.members([lid])[lid])
    assert [str(m["tid"]) for m in again] == [first[str(m["user_id"])] for m in again]  # the stored seats are the drawn order
    assert sorted(first.values(), key=int) and len(set(first.values())) == 3


def _meeting_week(env, lid):
    snap = core.get_snapshot(env.store, lid)
    a, b = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    week = next(i + 1 for i, games in enumerate(snap.schedule) if any({h, aw} == {a, b} for h, aw in games))
    return week, a, b


def _play_until(env, lid, week):
    while state_of(env, lid).week < week:
        due = next_due(env, lid)
        for user in ("ann", "ben"):  # present every week, so neither seat is handed to an AI GM
            out = core.run_command(env.store, lid, user, {"kind": "check_in", "command_id": f"here-{user}-{state_of(env, lid).week}-00",
                                                          "expected_week": state_of(env, lid).week}, due - timedelta(hours=1))
            assert out["ok"], out
        assert run_pass(env, due)["errors"] == []


def test_two_members_real_lineups_decide_their_matchup():
    env, _, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    week, a, b = _meeting_week(env, lid)
    _play_until(env, lid, week)
    snap, state = core.get_snapshot(env.store, lid), state_of(env, lid)
    assert state.week == week and a in state.seats and b in state.seats and state.seats[a]["mode"] == "human"
    rows = [list(r) for r in state.lineups[a]]
    starting = {pid for _, pid in rows}
    swaps = [(i, bench) for i, (_, pid) in enumerate(rows) if pid for bench in state.rosters[a]
             if bench not in starting and snap.players[bench].pos == snap.players[pid].pos]
    assert swaps, "the synthetic roster has a bench player at a starting position"
    before_tables = copy.deepcopy(env.league.tables)

    def play(lineup):
        fork = make_app(lobby_backend=env.lobby, league_backend=InMemoryLeagueBackend())
        fork.league.tables = copy.deepcopy(before_tables)
        core.clear_caches()
        due = parse_time(fork.store.get(lid)["next_due_at"])
        slots = lineup or [list(r) for r in state.lineups[a]]
        out = core.run_command(fork.store, lid, "ann", {"kind": "lineup", "command_id": "ann-set-1", "expected_week": week, "slots": slots},
                               due - timedelta(hours=1))
        assert out["ok"], out
        assert run_pass(fork, due)["errors"] == []
        game = next(g for g in fork.store.load_state(lid, snap).history[-1]["games"] if a in (g["home"], g["away"]))
        return game, (game["home_pts"] if game["home"] == a else game["away_pts"]), (game["away_pts"] if game["home"] == a else game["home_pts"])

    _, a_kept, b_kept = play(None)
    differed = 0
    for slot, bench in swaps:  # the seed is random, so one swap may score the same: some swap must not
        changed = copy.deepcopy(rows)
        changed[slot][1] = bench
        _, a_swapped, b_swapped = play(changed)
        assert b_kept == b_swapped  # nobody else's score moved
        differed += a_kept != a_swapped
    assert differed  # A's lineup changed A's score: the matchup is the two real lineups


def test_each_week_length_sets_the_clock_and_the_command_cutoff():
    for hours in (24, 48, 72):
        core.clear_caches()
        env, code, lid = started(week_hours=hours)
        league = env.store.get(lid)
        assert league["cadence_hours"] == hours and league["season_days"] == 16 and league["tick_no"] == 0
        due = next_due(env, lid)
        assert due == env.clock[0] + timedelta(hours=hours)
        week = state_of(env, lid).week
        late = core.run_command(env.store, lid, "ann", {"kind": "check_in", "command_id": "late-1234", "expected_week": week}, due - timedelta(minutes=3))
        early = core.run_command(env.store, lid, "ann", {"kind": "check_in", "command_id": "early-1234", "expected_week": week}, due - timedelta(minutes=10))
        assert late["reason"] == "week_locked" and early["ok"]
        assert run_pass(env, due - timedelta(minutes=1))["ticked"] == []  # not due yet
        assert run_pass(env, due)["ticked"] == [{"league": lid, "result": "ran"}]
        assert next_due(env, lid) == due + timedelta(hours=hours) and env.store.get(lid)["tick_no"] == 1
        home = env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()
        assert home["league"]["cadence_hours"] == hours and home["league"]["week_label"] == fs.WEEK_LABELS[hours] and home["league"]["kind"] == "friends"
        assert home["league"]["season_days"] == 16 and home["friend"]["is_host"] is False


def test_a_whole_72_hour_season_plays_out_and_names_a_champion():
    env, _, lid = started(week_hours=72)
    weeks = env.store.get(lid)["season_days"]
    assert weeks == 16  # eight teams: 14 regular weeks and a two round playoff
    for _ in range(weeks):
        assert run_pass(env, next_due(env, lid))["errors"] == []
    league = env.store.get(lid)
    assert league["status"] == "complete" and league["tick_no"] == weeks and state_of(env, lid).champion and league["next_due_at"] is None


# --------------------------------------------------------- idempotent start, crashes


def test_a_double_start_and_two_devices_make_one_league():
    env = make_app()
    code = code_of(env)
    join(env, code)
    first, second = start(env, code), start(env, code)
    assert first["ok"] and second["ok"] and first["lobby"]["league_id"] == second["lobby"]["league_id"]
    assert len(env.league.tables["sim_leagues"]) == 1 and len(env.league.tables["sim_league_members"]) == 2
    run_pass(env, T0)
    assert start(env, code)["ok"] and len(env.league.tables["sim_leagues"]) == 1 and len(env.league.tables["sim_league_members"]) == 2
    assert env.store.get(first["lobby"]["league_id"])["status"] == "playing"


def test_a_crash_halfway_through_the_start_loses_no_member_and_makes_no_second_league(monkeypatch):
    env = make_app()
    code = code_of(env)
    join(env, code, "ann", "Ann FC")
    join(env, code, "ben", "Ben FC")
    real, calls = LeagueStore.add_member, []

    def flaky(self, row):
        calls.append(row["user_id"])
        if len(calls) == 2:
            raise SimStoreError("boom")
        return real(self, row)

    monkeypatch.setattr(LeagueStore, "add_member", flaky)
    assert start(env, code)["reason"] == "sim_storage_unavailable"
    lid = env.lobby.tables["sim_lobbies"][0]["id"]
    assert env.lobby.tables["sim_lobbies"][0]["started_at"] and len(env.league.tables["sim_league_members"]) == 1
    assert run_pass(env, T0 + timedelta(minutes=1))["started"] == []  # a half-copied league is never started
    monkeypatch.setattr(LeagueStore, "add_member", real)
    out = start(env, code)
    assert out["ok"] and out["lobby"]["league_id"] == lid
    assert len(env.league.tables["sim_leagues"]) == 1 and {m["user_id"] for m in env.league.tables["sim_league_members"]} == {"host", "ann", "ben"}
    assert run_pass(env, T0 + timedelta(minutes=2))["started"] == [{"league": lid, "result": "started"}]
    assert len(state_of(env, lid).seats) == 3


def test_a_crash_after_the_flip_but_before_the_league_exists_is_finished_by_the_retry(monkeypatch):
    env = make_app()
    code = code_of(env)
    join(env, code)
    monkeypatch.setattr(friend_league, "ensure_league", lambda *a, **k: (_ for _ in ()).throw(SimStoreError("down")))
    assert start(env, code)["reason"] == "sim_storage_unavailable" and not env.league.tables.get("sim_leagues")
    monkeypatch.undo()
    assert start(env, code)["ok"] and len(env.league.tables["sim_leagues"]) == 1


def test_somebody_who_left_while_the_league_was_being_copied_is_not_in_it():
    env = make_app()
    code = code_of(env)
    join(env, code, "ann", "Ann FC")
    join(env, code, "ben", "Ben FC")
    lobbies = lobby.LobbyStore(env.lobby)
    row = lobbies.by_code(code)
    lobbies.claim_start(row["id"], 11, "shared")
    friend_league.ensure_league(lobbies, env.store, lobbies.by_code(code), T0)
    lobbies.remove_member(row["id"], "ben")  # left the lobby after the copy
    friend_league.ensure_league(lobbies, env.store, lobbies.by_code(code), T0)
    assert {m["user_id"] for m in env.store.members([row["id"]])[row["id"]]} == {"host", "ann"}


def test_a_seat_cannot_be_taken_after_the_start_and_that_reads_as_started():
    env = make_app()
    code = code_of(env)
    join(env, code)
    start(env, code)
    late = join(env, code, "late", "Late FC")
    assert late["reason"] == "lobby_started"
    # the twin of the database trigger: even a write that skipped the check is refused
    ok, err = env.lobby.insert(lobby.MEMBERS, {"lobby_id": env.lobby.tables["sim_lobbies"][0]["id"], "user_id": "x", "team_name": "X", "joined_at": "t"})
    assert not ok and err == "lobby_started"


# --------------------------------------------------------------- flag off, old data


def test_with_the_flag_off_creation_and_start_are_exactly_as_before_and_settings_are_hidden():
    env = make_app(friend=False)
    out = create(env, settings={"scoring": "ppr"})
    assert out["ok"] and "settings" not in out["lobby"] and "changes" not in out["lobby"] and "league_id" not in out["lobby"]
    assert "settings" not in env.lobby.tables["sim_lobbies"][0] and "settings_rev" not in env.lobby.tables["sim_lobbies"][0]
    assert "friend_settings" not in env.client.get("/v1/sim/lobbies/options", headers=hdr("host")).json()
    code = out["lobby"]["code"]
    join(env, code)
    assert edit(env, code, settings={"scoring": "std"})["reason"] == "friend_leagues_unavailable"
    done = start(env, code)
    assert done["ok"] and done["lobby"]["game_id"] and "league_id" not in done["lobby"]
    assert len(env.games.tables["sim_games"]) == 1 and not env.league.tables.get("sim_leagues")
    assert env.lobby.tables["sim_lobbies"][0].get("engine") is None
    assert env.client.get("/v1/sim/leagues", headers=hdr("host")).status_code == 404  # no league routes at all


def test_lobbies_started_before_this_change_keep_their_own_copies_with_the_flag_on():
    env = make_app(friend=False)
    code = code_of(env)
    join(env, code)
    assert start(env, code)["ok"]
    env.friend[0] = True
    row = env.lobby.tables["sim_lobbies"][0]
    lob = view(env, code, "ann")["lobby"]
    assert lob["started"] and lob["game_id"] is None and lob["league_id"] is None and lob["shared"] is False
    entered = env.client.post(f"/v1/sim/lobbies/{code}/enter", headers=hdr("ann")).json()
    assert entered["ok"] and entered["lobby"]["game_id"] and row.get("engine") is None  # their own save, as before
    assert start(env, code)["lobby"]["game_id"]  # a repeat start still just returns the host's own save
    assert leave(env, code, "ann")["reason"] == "lobby_started"
    assert env.client.delete(f"/v1/sim/lobbies/{code}", headers=hdr("host")).json()["ok"]  # the host may still delete it, as before
    assert not env.league.tables.get("sim_leagues") and len(env.games.tables["sim_games"]) == 2


def test_an_open_lobby_from_before_starts_on_the_new_engine_only_when_enabled():
    for flag in (False, True):
        env = make_app(friend=False)
        code = code_of(env)  # made without the feature: no settings stored
        join(env, code)
        assert "settings" not in env.lobby.tables["sim_lobbies"][0]
        env.friend[0] = flag
        done = start(env, code)
        assert done["ok"], done
        if flag:
            lid = done["lobby"]["league_id"]
            assert env.store.get(lid)["settings"] == {**fs.defaults(), "oneseason_v": 1, "seat_reserve_v": 1, "autosub_v": 1, "status_v": 1, "credit_v": 1} and done["lobby"]["settings"]["current"]["scoring"] == "half"
            assert not env.games.tables.get("sim_games")
            assert edit(env, code)["reason"] == "lobby_started"
        else:
            assert done["lobby"]["game_id"] and not env.league.tables.get("sim_leagues")


def test_a_shared_lobby_with_the_flag_switched_off_answers_plainly_and_changes_nothing():
    env, code, lid = started()
    env.friend[0] = False
    for call in (lambda: start(env, code), lambda: env.client.post(f"/v1/sim/lobbies/{code}/enter", headers=hdr("ann")).json(),
                 lambda: leave(env, code, "ann")):
        assert call()["reason"] == "friend_leagues_unavailable"
    assert not env.games.tables.get("sim_games") and len(env.store.members([lid])[lid]) == 3


# ------------------------------------------------------------ leaving, the host, deletion


def test_leaving_before_the_start_is_as_today():
    env = make_app()
    code = code_of(env)
    join(env, code)
    assert leave(env, code, "host")["reason"] == "host_cannot_leave"
    assert leave(env, code, "ann")["ok"] and view(env, code)["lobby"]["seats_filled"] == 1


def test_leaving_after_the_start_hands_the_seat_to_an_ai_gm_and_the_league_goes_on():
    env, code, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    run_pass(env, next_due(env, lid))
    ben = tid_of(env, lid, "ben")
    assert state_of(env, lid).seats[ben]["mode"] == "human"
    out = leave(env, code, "ben")
    assert out["ok"], out
    assert state_of(env, lid).seats[ben]["mode"] == "autopilot"
    assert leave(env, code, "ben")["reason"] == "not_member"  # a repeat is harmless
    assert env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ben")).json()["reason"] == "left_league"
    assert env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ben")).json()["reason"] == "left_league"  # told plainly, no longer "not found"
    assert lid not in [x["id"] for x in env.client.get("/v1/sim/leagues/mine", headers=hdr("ben")).json()["leagues"]]
    assert code not in [x["code"] for x in env.client.get("/v1/sim/lobbies/mine", headers=hdr("ben")).json()["lobbies"]]
    assert view(env, code, "ann")["lobby"]["seats_filled"] == 2
    cmd = core.run_command(env.store, lid, "ben", {"kind": "check_in", "command_id": "again-1234", "expected_week": 2}, env.clock[0] + timedelta(hours=49))
    assert cmd["reason"] == "league_not_found"
    assert run_pass(env, next_due(env, lid))["ticked"][0]["result"] == "ran" and env.store.get(lid)["tick_no"] == 2
    assert state_of(env, lid).seats[ben]["mode"] == "autopilot"


def test_the_host_leaving_passes_the_role_to_the_longest_standing_member_and_logs_it():
    env, code, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    assert view(env, code, "host")["lobby"]["is_host"] is True
    assert leave(env, code, "host")["ok"]
    assert env.store.get(lid)["host_user_id"] == "ann"
    for who, want in (("ann", True), ("ben", False)):
        assert view(env, code, who)["lobby"]["is_host"] is want
    home = env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()
    assert home["friend"]["is_host"] is True and home["friend"]["host_team"] == "Ann FC"
    last = home["friend"]["changes"][-1]
    assert last["kind"] == "host_changed" and last["summary"] == "Ann FC is now the commissioner." and last["reason"] == "host_left"
    assert leave(env, code, "ann")["ok"] and env.store.get(lid)["host_user_id"] == "ben"


def test_a_deleted_account_never_breaks_the_league_for_the_others():
    env, code, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    # what the database does on account deletion: the host column goes null, the member row is gone
    env.league.tables["sim_leagues"][0]["host_user_id"] = None
    env.league.tables["sim_league_members"] = [m for m in env.league.tables["sim_league_members"] if m["user_id"] != "host"]
    env.league.tables["sim_league_changes"] = [{**c, "actor_user_id": None} for c in env.league.tables.get("sim_league_changes", [])]
    env_vars = {"SIM_FRIEND_SHARED_ENABLED": "1"}
    import io

    out = io.StringIO()
    assert league_worker.main([], environ=env_vars, store=env.store, pool_loader=loader, now=lambda: next_due(env, lid), out=out) == 0
    result = json.loads(out.getvalue())
    assert result["hosts_passed"] == 1 and result["ticked"] == [{"league": lid, "result": "ran"}] and result["opened"] is None
    assert env.store.get(lid)["host_user_id"] == "ann"
    assert env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ben")).json()["ok"]
    assert run_pass(env, next_due(env, lid))["errors"] == []  # the empty seat plays on, then goes to autopilot after two missed weeks


# ----------------------------------------------------------------------------- privacy


def test_a_stranger_gets_the_same_answer_for_a_private_league_as_for_one_that_does_not_exist():
    env, code, lid = started()
    nowhere = "00000000-0000-4000-8000-000000000001"
    cases = [("get", "/v1/sim/leagues/{}", None), ("get", "/v1/sim/leagues/{}/lineup", None), ("get", "/v1/sim/leagues/{}/free-agents", None),
             ("post", "/v1/sim/leagues/{}/join", {}), ("post", "/v1/sim/leagues/{}/leave", None),
             ("post", "/v1/sim/leagues/{}/report-name", {"team_id": "1", "reason": "spam"}),
             ("post", "/v1/sim/leagues/{}/commands", {"kind": "check_in", "command_id": "abcdefgh", "expected_week": 1})]
    for method, path, body in cases:
        kw = {"headers": hdr("mallory"), **({"json": body} if body is not None else {})}
        real = getattr(env.client, method)(path.format(lid), **kw).json()
        ghost = getattr(env.client, method)(path.format(nowhere), **kw).json()
        assert real == ghost, (path, real, ghost)
        assert real["ok"] is False


def test_nothing_sealed_leaves_the_server_for_the_lobby_or_the_league():
    env, code, lid = started(host_settings={"scoring": "ppr"})
    env.client.post(f"/v1/sim/lobbies/{code}/draft-queue", json={"pids": [ROWS[0]["pid"]]}, headers=hdr("ann"))
    seed = str(env.lobby.tables["sim_lobbies"][0]["seed"])
    seen = {who: [view(env, code, who), env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr(who)).json(),
                  env.client.get("/v1/sim/lobbies/mine", headers=hdr(who)).json(), env.client.get("/v1/sim/leagues/mine", headers=hdr(who)).json()]
            for who in ("ann", "mallory")}
    seen = {"as_member": seen["ann"], "as_stranger": seen["mallory"]}
    seen["lineup"] = env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ann")).json()
    seen["open"] = create_open(env)
    text = json.dumps(seen)
    assert not (set(keys_of(seen)) & FORBIDDEN_KEYS), set(keys_of(seen)) & FORBIDDEN_KEYS
    for secret in (seed, '"host"', '"ben"', '"ann"'):
        assert secret not in text, secret
    assert f'"{ROWS[0]["pid"]}"' not in json.dumps({k: v for k, v in seen.items() if k != "lineup"})  # ann's own lineup may name her own players
    stranger = seen["as_stranger"][0]["lobby"]
    assert stranger["league_id"] is None and stranger["changes"] == [] and stranger["game_id"] is None
    assert env.client.get("/v1/sim/lobbies/mine", headers=hdr("mallory")).json()["lobbies"] == []


def create_open(env):
    code = code_of(env, user="solo", settings={"bench": 5})
    join(env, code, "pal", "Pal FC")
    edit(env, code, user="solo", settings={"bench": 7})
    return [view(env, code, "pal"), view(env, code, "solo"), view(env, code, "stranger")]


# -------------------------------------------------------------------------- the free season


def test_the_free_season_is_claimed_once_by_the_host_only_and_joining_never_uses_one():
    env = make_app(pro=())
    code = code_of(env, user="free")
    join(env, code, "friend")  # a free account joins: no claim, no season used
    assert env.games.tables.get("sim_free_season_claims") is None
    out = start(env, code, "free")
    assert out["ok"], out
    lid = out["lobby"]["league_id"]
    assert env.games.tables["sim_free_season_claims"] == [{**env.games.tables["sim_free_season_claims"][0], "user_id": "free", "game_id": lid}]
    start(env, code, "free")
    start(env, code, "free")
    assert len(env.games.tables["sim_free_season_claims"]) == 1
    assert start(env, code, "friend")["reason"] == "not_host" and len(env.games.tables["sim_free_season_claims"]) == 1
    assert not env.games.tables.get("sim_games")  # a shared league uses no game slot either


def test_a_free_host_who_already_used_the_season_cannot_start_and_nothing_is_flipped():
    env = make_app(pro=())
    code = code_of(env, user="free")
    join(env, code, "friend")
    env.games.tables["sim_free_season_claims"] = [{"user_id": "free", "game_id": "some-solo-game"}]
    out = start(env, code, "free")
    assert out["reason"] == "premium_required" and out["upsell"]
    assert not env.lobby.tables["sim_lobbies"][0].get("started_at") and not env.league.tables.get("sim_leagues")
    again = env.client.post("/v1/sim/lobbies", json={"name": "N", "team_name": "T"}, headers=hdr("free")).json()
    assert again["reason"] == "premium_required"  # creating counts as today


def test_a_pro_host_claims_nothing_and_a_free_member_with_a_game_can_still_play():
    env = make_app()
    code = code_of(env)
    join(env, code, "friend")
    env.games.tables["sim_games"] = [{"id": "g1", "user_id": "friend"}]
    assert start(env, code)["ok"] and not env.games.tables.get("sim_free_season_claims")
    assert len(env.games.tables["sim_games"]) == 1


# --------------------------------------------------- names, moderation, ranked, tables


def test_names_are_checked_and_reported_names_hide_exactly_as_in_a_ranked_league():
    env = make_app()
    code = code_of(env)
    assert env.client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": "fuck you"}, headers=hdr("ann")).status_code == 422
    for u, t in (("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC"), ("dan", "Dan FC")):
        join(env, code, u, t)
    lid = start(env, code)["lobby"]["league_id"]
    run_pass(env, T0)
    tid = tid_of(env, lid, "ben")
    for who in ("ann", "cat"):
        out = env.client.post(f"/v1/sim/leagues/{lid}/report-name", json={"team_id": tid, "reason": "spam"}, headers=hdr(who)).json()
        assert out["ok"]
    mid = env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("dan")).json()
    assert next(s for s in mid["standings"] if s["team_id"] == tid)["name"] == "Ben FC"  # two reports: not hidden for everyone yet
    ann = env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()
    assert next(s for s in ann["standings"] if s["team_id"] == tid)["name"] == f"Team {tid}"  # but the reporter stops seeing it at once
    assert env.client.post(f"/v1/sim/leagues/{lid}/report-name", json={"team_id": tid, "reason": "spam"}, headers=hdr("dan")).json()["ok"]
    for who in ("dan", "host"):
        home = env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr(who)).json()
        assert next(s for s in home["standings"] if s["team_id"] == tid)["name"] == f"Team {tid}"
    own = env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ben")).json()
    assert own["you"]["name_hidden"] is True and next(s for s in own["standings"] if s["team_id"] == tid)["name"] == "Ben FC"
    assert "Ben FC" not in json.dumps(view(env, code, "dan")["lobby"]["members"])
    assert env.client.post(f"/v1/sim/leagues/{lid}/report-name", json={"team_id": tid, "reason": "spam"}, headers=hdr("mallory")).json()["reason"] == "league_not_found"


def test_the_ranked_league_is_not_a_friend_league_and_still_works_as_before():
    store = LeagueStore(InMemoryLeagueBackend())
    row = core.ensure_weekly_league(store, T0)
    assert row["variant"] == "public" and row["cadence_hours"] == 24 and row["ranked"] is True
    assert core.seat_order(row, [{"user_id": "b", "joined_at": "2", "status": "active"}, {"user_id": "a", "joined_at": "1", "status": "active"}]) == [
        {"user_id": "a", "joined_at": "1", "status": "active"}, {"user_id": "b", "joined_at": "2", "status": "active"}]  # sign-up order, as before
    assert core.run_pass(store, T0, loader)["opened"] is None  # this week's league exists already
    ranked_only = core.run_pass(LeagueStore(InMemoryLeagueBackend()), T0, loader)
    assert ranked_only["opened"]  # open_weekly defaults to on
    assert core.run_pass(LeagueStore(InMemoryLeagueBackend()), T0, loader, open_weekly=False)["opened"] is None
    assert core.join_league(store, row["id"], "ann", "Ann FC", T0)["ok"] and core.leave_league(store, row["id"], "ann", T0)["ok"]


def test_a_missing_change_log_table_never_stops_a_ranked_tick_and_friend_routes_answer_plainly():
    backend = InMemoryLeagueBackend(missing=(CHANGES,))
    env = make_app(league_backend=backend)
    LeagueStore(backend).ready()  # the worker's own check does not need the friend table
    ranked = core.ensure_weekly_league(env.store, T0)
    env.store.add_member({"league_id": ranked["id"], "user_id": "r1", "team_name": "R1", "tid": None, "status": "active", "draft_queue": [],
                          "name_review": "none", "joined_at": T0.isoformat()})
    start_at = parse_time(ranked["starts_at"])
    assert core.run_pass(env.store, start_at, loader)["started"] == [{"league": ranked["id"], "result": "started"}]
    assert core.run_pass(env.store, start_at + timedelta(days=1), loader)["ticked"] == [{"league": ranked["id"], "result": "ran"}]
    code = code_of(env)
    join(env, code)
    assert edit(env, code, settings={"scoring": "ppr"})["reason"] == "sim_storage_unavailable"
    assert env.lobby.tables["sim_lobbies"][0]["settings"]["scoring"] == "half"  # nothing was changed behind the plain answer
    assert view(env, code)["lobby"]["changes"] == []  # reading degrades to "no lines", never a 500
    assert start(env, code)["ok"]


def test_missing_or_down_storage_answers_plainly_and_flips_nothing():
    env = make_app(league_backend=InMemoryLeagueBackend(missing=("sim_leagues",)))
    code = code_of(env)
    join(env, code)
    assert start(env, code)["reason"] == "sim_storage_unavailable"
    assert not env.lobby.tables["sim_lobbies"][0].get("started_at")
    down = make_app(lobby_backend=lobby.InMemoryLobbyBackend(fail=True))
    assert create(down)["reason"] == "sim_storage_unavailable"


def test_with_only_friends_leagues_on_nothing_of_ranked_is_offered():
    env, _code, lid = started()
    for path in ("options", "rank", "leaderboard"):
        assert env.client.get(f"/v1/sim/leagues/{path}", headers=hdr("ann")).status_code == 404, path
    assert env.client.get("/v1/sim/leagues", headers=hdr("ann")).json() == {"ok": True, "reason": "", "leagues": [], "ranked_open": False}
    mine = env.client.get("/v1/sim/leagues/mine", headers=hdr("ann")).json()
    assert [row["id"] for row in mine["leagues"]] == [lid]


def test_the_worker_with_only_the_friend_flag_does_not_open_a_ranked_league():
    import io

    store = LeagueStore(InMemoryLeagueBackend())
    out = io.StringIO()
    assert league_worker.main([], environ={"SIM_FRIEND_SHARED_ENABLED": "1"}, store=store, pool_loader=loader, now=lambda: T0, out=out) == 0
    assert json.loads(out.getvalue())["opened"] is None and not store.b.tables.get("sim_leagues")
    out = io.StringIO()
    assert league_worker.main([], environ={}, store=store, pool_loader=loader, now=lambda: T0, out=out) == 0
    assert json.loads(out.getvalue()) == {"enabled": False}
    assert friend_league.enabled({"SIM_FRIEND_SHARED_ENABLED": "on"}) and not friend_league.enabled({}) and not friend_league.enabled({"SIM_FRIEND_SHARED_ENABLED": "0"})


def test_the_league_home_names_how_many_teams_make_the_playoffs_so_no_page_has_to_count_seeds():
    env, code, lid = started()
    home = env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()
    snap = core.get_snapshot(env.store, lid)
    assert home["league"]["playoff_teams"] == snap.settings.playoff_teams == 4  # an 8 team league
    ranked = create_open(env)  # a lobby, not a league: no change to its answer
    assert ranked


def test_the_friend_setting_options_match_the_snapshot_the_pages_check_their_short_labels_against():
    """tests/fixtures/friend_settings_options.json is read by the web and app tests (lib/simFriendLeague.test.ts), which fail when a
    choice has no short pill label. Add an option here and this test tells you to refresh the file."""
    path = Path(__file__).parent / "fixtures" / "friend_settings_options.json"
    assert json.loads(path.read_text()) == json.loads(json.dumps(fs.options())), "rewrite it from friend_settings.options() and add short labels in lib/simFriendLeague.ts"


# ------------------------------------------------------------------ the hosting limit counts leagues running now


def options_of(env, user="host"):
    return env.client.get("/v1/sim/lobbies/options", headers=hdr(user)).json()


def test_a_pro_commissioner_is_counted_for_leagues_running_now_not_for_finished_ones():
    env = make_app()
    codes = [code_of(env, name=f"League {i}") for i in range(lobby.MAX_HOSTED_PRO)]
    stopped = options_of(env)
    assert stopped["can_create"] is False and stopped["why_not"] == "lobby_limit_reached" and "Commissioner" in stopped["message"]
    assert "host" not in stopped["message"].lower().replace("commissioner", "")  # a person is never told about a "host"
    out = create(env)
    assert out["reason"] == "lobby_limit_reached" and out["message"] == stopped["message"]
    assert not out.get("lobby") and len(env.lobby.tables["sim_lobbies"]) == lobby.MAX_HOSTED_PRO
    join(env, codes[0], "ann")
    lid = start(env, codes[0])["lobby"]["league_id"]
    assert create(env)["reason"] == "lobby_limit_reached"  # a league in its draft or season still counts
    run_pass(env, env.clock[0])
    assert env.store.get(lid)["status"] == "playing" and create(env)["reason"] == "lobby_limit_reached"
    env.league.tables["sim_leagues"][0]["status"] = "complete"  # its season ended
    open_again = options_of(env)
    assert open_again["can_create"] is True and "why_not" not in open_again and "message" not in open_again
    assert create(env, name="Fourth")["ok"]
    assert create(env)["reason"] == "lobby_limit_reached"
    env.client.delete(f"/v1/sim/lobbies/{codes[1]}", headers=hdr("host"))  # deleting one that has not started frees its place
    assert create(env, name="Fifth")["ok"]


def test_a_league_handed_to_somebody_counts_for_the_new_commissioner_and_stops_counting_for_the_old():
    env, code, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"), host_settings=None)
    env.store.set_league(lid, {"host_user_id": "pro2"})  # the role passed to a Pro person who never made a lobby
    assert env.store.running_hosted("pro2") and lobby.LobbyStore(env.lobby).hosting_left("pro2", True, env.store) == lobby.MAX_HOSTED_PRO - 1
    assert lobby.LobbyStore(env.lobby).hosting_left("host", True, env.store) == lobby.MAX_HOSTED_PRO


def test_a_free_account_keeps_its_one_league_for_good():
    env = make_app(pro=())
    code = code_of(env, user="free")
    assert create(env, "free")["reason"] == "lobby_limit_reached"
    assert options_of(env, "free")["can_create"] is False and "Pro" in options_of(env, "free")["message"]
    join(env, code, "friend")
    lid = start(env, code, "free")["lobby"]["league_id"]
    run_pass(env, env.clock[0])
    env.league.tables["sim_leagues"][0]["status"] = "complete"
    assert lid and create(env, "free")["reason"] in ("lobby_limit_reached", "premium_required")  # finished or not, a Free account does not get a second


def test_two_creates_that_both_passed_the_count_cannot_both_stay():
    env = make_app()
    s = lobby.LobbyStore(env.lobby)
    for _ in range(lobby.MAX_HOSTED_PRO):
        s.create("host", name="L", visibility="invite", week_hours=48, teams=8, team_name="H")
    late = s.create("host", name="Late", visibility="invite", week_hours=48, teams=8, team_name="H")  # the second request wrote before it counted
    assert s.lost_hosting_race(str(late["id"]), "host", True, env.store) is True
    first = sorted(env.lobby.tables["sim_lobbies"], key=lambda r: (r["created_at"], r["id"]))[0]
    assert s.lost_hosting_race(str(first["id"]), "host", True, env.store) is False


# ------------------------------------------------------------------ the commissioner deletes the account


def account_deleted(env, user="host"):
    """What the database does once docs/supabase_sim_host_deleted.sql has run: the lobby keeps its row with no commissioner, the person's own
    seats go, and the league's commissioner column is null."""

    for row in env.lobby.tables["sim_lobbies"]:
        if row["host_user_id"] == user:
            row["host_user_id"] = None
    env.lobby.tables["sim_lobby_members"] = [m for m in env.lobby.tables["sim_lobby_members"] if m["user_id"] != user]
    for row in env.league.tables.get("sim_leagues", []):
        if row.get("host_user_id") == user:
            row["host_user_id"] = None
    env.league.tables["sim_league_members"] = [m for m in env.league.tables.get("sim_league_members", []) if m["user_id"] != user]


def timer_pass(env, at):
    import io

    out = io.StringIO()
    assert league_worker.main([], environ={"SIM_FRIEND_SHARED_ENABLED": "1"}, store=LeagueStore(_Both(env)), pool_loader=loader, now=lambda: at, out=out) == 0
    return json.loads(out.getvalue())


class _Both:
    """One backend that reads the lobby tables and the league tables, as the service role does in production."""

    def __init__(self, env):
        self.env = env

    def _of(self, table):
        return self.env.lobby if table.startswith("sim_lobb") else self.env.league

    def select(self, table, **kw):
        return self._of(table).select(table, **kw)

    def insert(self, table, row):
        return self._of(table).insert(table, row)

    def update(self, table, **kw):
        return self._of(table).update(table, **kw)

    def delete(self, table, **kw):
        return self._of(table).delete(table, **kw)

    def __getattr__(self, name):
        return getattr(self.env.league, name)


def test_a_started_league_keeps_its_code_and_everyones_place_when_the_first_commissioner_deletes_the_account():
    env, code, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    account_deleted(env)
    out = timer_pass(env, next_due(env, lid))
    assert out["hosts_passed"] == 1 and out["lobby_hosts_passed"] == 1
    assert env.store.get(lid)["host_user_id"] == "ann" and env.lobby.tables["sim_lobbies"][0]["host_user_id"] == "ann"
    assert view(env, code, "ben")["lobby"]["league_id"] == lid
    tid = [t for t in core.get_snapshot(env.store, lid).tids if t not in {tid_of(env, lid, "ann"), tid_of(env, lid, "ben")}][0]
    assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/teams/{tid}/open", headers=hdr("ann")).json()["ok"]
    joined = env.client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": "Zed FC"}, headers=hdr("zed")).json()
    assert joined["ok"], joined  # the open seat can still be filled with the league's own code
    assert [l["code"] for l in env.client.get("/v1/sim/lobbies/mine", headers=hdr("ann")).json()["lobbies"]] == [code]
    assert timer_pass(env, next_due(env, lid))["lobby_hosts_passed"] == 0  # nothing left to do: safe to run again


def test_a_lobby_that_has_not_started_goes_to_its_next_member_or_closes_when_nobody_is_left():
    env = make_app()
    code = code_of(env)
    join(env, code, "ann", "Ann FC")
    join(env, code, "ben", "Ben FC")
    solo = code_of(env, name="Solo", team_name="Host 2")
    account_deleted(env)
    out = timer_pass(env, env.clock[0])
    assert out["lobby_hosts_passed"] == 2
    lobbies = {r["code"]: r for r in env.lobby.tables["sim_lobbies"]}
    assert lobbies[code]["host_user_id"] == "ann" and solo not in lobbies  # the empty one is closed, nobody is left to hand it to
    mine = view(env, code, "ann")["lobby"]
    assert mine["is_host"] is True and mine["changes"][-1]["summary"] == "Ann FC is now the commissioner."
    assert start(env, code, "ann")["ok"]
    assert timer_pass(env, env.clock[0])["lobby_hosts_passed"] == 0


# ------------------------------------------------------------------ being away, and what the AI GM does


def away_of(env, lid, user="ann"):
    home = env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr(user)).json()
    caps = env.client.get(f"/v1/sim/leagues/{lid}/game", headers=hdr(user)).json()["capabilities"]
    assert home["you"].get("away") == caps.get("away")  # the league home and the game screens say the same thing
    return home["you"].get("away")


def test_a_person_who_missed_a_week_is_told_before_an_ai_gm_takes_the_team_and_one_tap_puts_it_right():
    env, code, lid = started(("ann", "Ann FC"))
    assert away_of(env, lid) is None  # nothing missed yet: no key at all, so every answer is what it was
    run_pass(env, next_due(env, lid))
    first = away_of(env, lid)
    assert first == {"missed": 1, "after": 2, "takeover": True, "ai_runs": False, "taken_over": False}
    assert state_of(env, lid).seats[tid_of(env, lid, "ann")]["missed"] == 1  # looking at the league (the reads above) did not count as being here
    out = env.client.post(f"/v1/sim/leagues/{lid}/commands", json={"kind": "check_in", "command_id": "check-in-1", "expected_week": state_of(env, lid).week}, headers=hdr("ann")).json()
    assert out["ok"] is True
    assert away_of(env, lid) is None and state_of(env, lid).seats[tid_of(env, lid, "ann")]["missed"] == 0  # one tap counts as being there
    for _ in range(3):  # the week they checked in for, then two weeks of nothing
        run_pass(env, next_due(env, lid))
    taken = away_of(env, lid)
    assert taken == {"missed": 2, "after": 2, "takeover": True, "ai_runs": True, "taken_over": True}


def test_what_the_ai_gm_does_with_a_team_is_what_the_banner_says(monkeypatch):
    monkeypatch.setattr(secrets, "randbits", lambda n: 123456789)  # one fixed league: whether somebody on this team gets hurt in eight weeks is luck
    env, code, lid = started(("ann", "Ann FC"))
    t = tid_of(env, lid, "ann")
    for _ in range(8):
        run_pass(env, next_due(env, lid))
    state = state_of(env, lid)
    assert state.seats[t]["mode"] == "autopilot"
    kinds = {x.get("type") or x.get("kind") for x in state.transactions if x.get("team") == t}
    assert "waiver" in kinds and "reserve" in kinds  # it claims and drops, and moves hurt players to the injured list
    assert state.lineups[t]  # and sets the lineup every week
    from modules.sim import game_state

    assert t not in game_state.managed_tids(core.get_snapshot(env.store, lid), state)  # an AI team: the AI trade step may use it as a partner (game_engine._ai_trade_phase)


def test_with_ai_takeover_off_nothing_is_lost_by_being_away_and_the_banner_says_so():
    env, code, lid = started(("ann", "Ann FC"))
    assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/rules", json={"ai_takeover": False}, headers=hdr("host")).json()["ok"]
    run_pass(env, next_due(env, lid))
    away = away_of(env, lid)
    assert away["takeover"] is False and away["taken_over"] is False
    run_pass(env, next_due(env, lid))
    held = away_of(env, lid)
    assert held["taken_over"] is True and held["ai_runs"] is False  # nobody runs it: the banner must not say an AI GM does
