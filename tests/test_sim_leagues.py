"""Shared Fantasy Sim leagues: seats, storage, commands, the nightly tick, sealed views, the routes and the worker."""

from __future__ import annotations

import copy
import io
import json
from datetime import datetime, timedelta, timezone

import pytest
from fastapi import FastAPI, Header, HTTPException
from fastapi.testclient import TestClient

from modules.sim import api as sim_api
from modules.sim import game_api
from modules.sim import league_core as core
from modules.sim import league_worker
from modules.sim.game_state import AUTOPILOT_AFTER
from modules.sim.inputs import PlayerPool
from modules.sim.league_store import ALL_TABLES, EPOCH, InMemoryLeagueBackend, LeagueStore, iso, parse_time
from modules.sim.store import InMemoryBackend, SimStoreError
from modules.sim.synthetic import build_synthetic_pool

ROWS, BYES = build_synthetic_pool(7)
MONDAY = datetime(2027, 1, 4, 12, 0, tzinfo=timezone.utc)
START = datetime(2027, 1, 10, 1, 0, tzinfo=timezone.utc)
SEED = 4242


def loader(settings):
    return PlayerPool(ROWS, BYES)


@pytest.fixture(autouse=True)
def _fresh():
    core.clear_caches()
    game_api.clear_pool_cache()
    yield
    core.clear_caches()
    game_api.clear_pool_cache()


def new_league(*people, seed=SEED, backend=None):
    """A league with these people signed up (``(user, team name)``), seed fixed, ready to start at START."""

    store = LeagueStore(backend or InMemoryLeagueBackend())
    row = core.ensure_weekly_league(store, MONDAY)
    store.set_league(row["id"], {"seed": seed})
    for i, (user, name) in enumerate(people):
        assert core.join_league(store, row["id"], user, name, MONDAY + timedelta(minutes=i))["ok"]
    return store, row["id"]


def started(*people, **kw):
    store, lid = new_league(*people, **kw)
    out = core.run_pass(store, START, loader)
    assert out["started"] == [{"league": lid, "result": "started"}], out
    return store, lid


def night(n):
    return START + timedelta(days=n)


def state_of(store, lid):
    return store.load_state(lid, core.get_snapshot(store, lid))


def cmd(store, lid, user, kind, now, week, cid, **body):
    return core.run_command(store, lid, user, {"kind": kind, "command_id": cid, "expected_week": week, **body}, now)


def free_agent(state, snap, pos="WR"):
    owned = state.owner_map()
    return next(p for p in snap.pids if p not in owned and snap.players[p].pos == pos)


# ---------------------------------------------------------------- the season


def play_season(store, lid):
    """Both people tweak their lineup every night before the cutoff; the clock then ticks."""

    for day in range(1, core.SEASON_DAYS + 1):
        before_cutoff = night(day) - timedelta(minutes=30)
        state = state_of(store, lid)
        snap = core.get_snapshot(store, lid)
        if state.status != "complete":
            for tid, user in (("1", "ann"), ("2", "ben")):
                rows = [list(r) for r in state.lineups[tid]]
                out = cmd(store, lid, user, "lineup", before_cutoff, state.week, f"set-{user}-{day}-00", slots=rows)
                assert out["ok"], out
        got = core.run_pass(store, night(day), loader)
        assert got["errors"] == [] and got["ticked"][0]["result"] == "ran", got
    return store.ticks(lid)


def test_a_kept_state_is_the_stored_state_on_every_night_and_a_repeat_read_is_one_small_call(monkeypatch):
    """What a process keeps in memory never differs from a cold read, all season long, and reading a page again does not fetch the checkpoint."""

    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    asked = []
    select = store.b.select
    monkeypatch.setattr(store.b, "select", lambda table, **kw: (asked.append(table), select(table, **kw))[1])
    for day in range(1, core.SEASON_DAYS + 1):
        before = state_of(store, lid)
        rows = [list(r) for r in before.lineups["1"]]
        assert cmd(store, lid, "ann", "lineup", night(day) - timedelta(minutes=30), before.week, f"set-ann-{day}-000", slots=rows)["ok"]
        core.run_pass(store, night(day), loader)
        asked.clear()
        kept = state_of(store, lid)
        assert asked == ["sim_league_events"]
        kept.lineups.clear()  # a caller may do what it likes with its copy
        kept = state_of(store, lid).digest()
        core.clear_caches()  # another process, or a restart
        assert state_of(store, lid).digest() == kept
    assert state_of(store, lid).status == "complete"


def test_what_another_process_wrote_is_seen_at_once():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    old = state_of(store, lid)
    mine = core._STATES.get(lid)
    rows = [list(r) for r in old.lineups["1"]]
    assert cmd(store, lid, "ann", "lineup", night(1) - timedelta(minutes=30), 1, "other-proc-1", slots=rows)["ok"]
    after = store.load_events(lid, 0)[-1]["seq"] + 1
    core._STATES.put(lid, mine)  # this process last read the league before that
    assert old.seq < after == state_of(store, lid).seq


def test_a_database_restored_to_an_earlier_night_is_read_again_not_remembered():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    core.run_pass(store, night(1), loader)
    early, tables = state_of(store, lid).digest(), copy.deepcopy(store.b.tables)
    core.run_pass(store, night(2), loader)
    assert state_of(store, lid).digest() != early
    store.b.tables.clear()
    store.b.tables.update(tables)
    assert state_of(store, lid).digest() == early


def test_two_people_and_bots_play_a_full_season_deterministically():
    runs = []
    for _ in range(2):
        core.clear_caches()
        store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
        ticks = play_season(store, lid)
        state = state_of(store, lid)
        runs.append(([t["digest"] for t in ticks], state.digest(), [(e["type"], e["actor"]) for e in store.load_events(lid, 0)]))
        league = store.get(lid)
        assert league["status"] == "complete" and league["tick_no"] == core.SEASON_DAYS and league["next_due_at"] is None
        assert len(ticks) == core.SEASON_DAYS and state.status == "complete" and state.champion
        assert sorted(state.seats) == ["1", "2"] and len(state.rosters) == core.TEAMS
        assert all(len(state.rosters[t]) > 0 for t in state.rosters)
        assert sum(int(r["w"] + r["l"] + r["t"]) for r in state.stand.values()) == 14 * core.TEAMS
    assert runs[0] == runs[1]  # same seed, same people, same commands: the same league, event for event


def test_replaying_the_log_from_scratch_matches_the_checkpointed_state():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    for day in range(1, 5):
        core.run_pass(store, night(day), loader)
    snap = core.get_snapshot(store, lid)
    from modules.sim.game_state import GameState, fold

    scratch = fold(snap, store.load_events(lid, 0), GameState(snap))
    assert scratch.digest() == state_of(store, lid).digest() == store.ticks(lid)[-1]["digest"]


def test_the_lineup_of_someone_away_is_set_for_them_and_two_misses_hand_the_seat_to_an_ai_gm():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    for day in range(1, AUTOPILOT_AFTER + 1):
        core.run_pass(store, night(day), loader)
    state = state_of(store, lid)
    assert state.seats["1"]["mode"] == "autopilot" and state.seats["2"]["mode"] == "autopilot"
    assert all(slot[1] for slot in state.lineups["1"])  # nobody ever blocked the league
    out = cmd(store, lid, "ann", "lineup", night(3) - timedelta(minutes=30), state.week, "back-0001", slots=[list(r) for r in state.lineups["1"]])
    assert out["ok"]
    after = state_of(store, lid)
    assert after.seats["1"]["mode"] == "human" and after.seats["2"]["mode"] == "autopilot"


def test_a_draft_queue_is_honoured_and_an_empty_or_taken_queue_falls_back_to_a_public_pick():
    store, lid = new_league(("ann", "Ann FC"), ("ben", "Ben FC"))
    snap_ids = sorted(r["pid"] for r in ROWS if r["pos"] == "WR")[3:6]
    assert core.run_command(store, lid, "ann", {"kind": "draft_queue", "pids": [snap_ids[0], "nonsense"]}, MONDAY)["ok"]
    core.run_pass(store, START, loader)
    state = state_of(store, lid)
    first = next(p for p in state.picks if p["team"] == "1")
    assert first["pid"] == snap_ids[0] and first["auto"] is False
    assert all(p["auto"] for p in state.picks if p["team"] == "2")  # no queue: the best public pick, marked automatic


# -------------------------------------------------------- ticks: double, crash, late


def test_a_double_tick_plays_one_week():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    first = core.run_pass(store, night(1), loader)
    second = core.run_pass(store, night(1), loader)
    assert first["ticked"][0]["result"] == "ran" and second["ticked"] == []
    league = store.get(lid)
    assert league["tick_no"] == 1 and len(store.ticks(lid)) == 1 and state_of(store, lid).week == 2
    # a second runner holding the stale row of the same league (a lapsed lease) must not play the week again
    stale = {**league, "tick_no": 0, "next_due_at": iso(night(1))}
    seq_before = len(store.load_events(lid, 0))
    assert core.run_tick(store, stale, night(1)) == "reconciled"
    assert len(store.load_events(lid, 0)) == seq_before and len(store.ticks(lid)) == 1 and state_of(store, lid).week == 2


def test_a_crashed_tick_is_finished_once_and_never_played_twice(monkeypatch):
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    real = store.save_checkpoint
    calls = {"n": 0}

    def dies_once(*a, **k):
        calls["n"] += 1
        if calls["n"] == 1:
            raise RuntimeError("killed mid tick")
        return real(*a, **k)

    monkeypatch.setattr(store, "save_checkpoint", dies_once)
    out = core.run_pass(store, night(1), loader)
    assert out["errors"] == [{"league": lid, "error": "RuntimeError"}]
    league = store.get(lid)
    assert league["tick_no"] == 0 and state_of(store, lid).week == 2  # the log has the week, the league row does not yet
    assert core.run_pass(store, night(1) + timedelta(seconds=30), loader)["ticked"] == []  # still leased
    resumed = core.run_pass(store, night(1) + timedelta(seconds=core.LEASE_SECONDS + 5), loader)
    assert resumed["ticked"][0]["result"] == "reconciled"
    league = store.get(lid)
    assert league["tick_no"] == 1 and state_of(store, lid).week == 2 and len(store.ticks(lid)) == 1
    assert league["next_due_at"] == iso(night(2))
    assert core.run_pass(store, night(2), loader)["ticked"][0]["result"] == "ran"


def test_a_late_runner_extends_the_week_instead_of_playing_several():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    late = night(1) + timedelta(minutes=95)
    out = core.run_pass(store, late, loader)
    assert out["ticked"][0]["result"] == "shifted"
    league = store.get(lid)
    assert league["tick_no"] == 0 and state_of(store, lid).week == 1
    assert parse_time(league["next_due_at"]) == night(1) + timedelta(minutes=105)  # 95 rounded up to 15-minute steps
    assert any(e["type"] == "clock_shift" for e in store.load_events(lid, 0))
    again = core.run_pass(store, parse_time(league["next_due_at"]), loader)
    assert again["ticked"][0]["result"] == "ran"
    assert parse_time(store.get(lid)["next_due_at"]) == night(2) + timedelta(minutes=105)  # every later night moved with it


def test_a_week_that_waited_minutes_behind_many_other_leagues_is_played_not_pushed_back():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    late = night(1) + timedelta(minutes=12)
    assert cmd(store, lid, "ann", "check_in", late, 1, "too-late-1")["reason"] == "week_locked"  # nobody loses time
    assert core.run_pass(store, late, loader)["ticked"][0]["result"] == "ran"
    assert parse_time(store.get(lid)["next_due_at"]) == night(2)  # and the next night keeps its time


def test_a_tick_that_is_a_minute_late_runs_normally():
    store, lid = started(("ann", "Ann FC"))
    assert core.run_pass(store, night(1) + timedelta(seconds=90), loader)["ticked"][0]["result"] == "ran"
    assert store.get(lid)["next_due_at"] == iso(night(2))


# ----------------------------------------------------------------- commands


def test_a_non_member_cannot_command_or_see_a_started_league():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    state = state_of(store, lid)
    out = cmd(store, lid, "mallory", "lineup", night(1) - timedelta(hours=1), 1, "mal-0001", slots=[list(r) for r in state.lineups["1"]])
    assert out["reason"] == "not_member"
    assert state_of(store, lid).seq == state.seq


def test_the_team_comes_from_the_membership_never_from_the_request():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    state = state_of(store, lid)
    ben_rows = [list(r) for r in state.lineups["2"]]
    with pytest.raises(ValueError):  # ben's players are not on ann's roster, whatever team the request names
        cmd(store, lid, "ann", "lineup", night(1) - timedelta(hours=1), 1, "ann-0001", slots=ben_rows, team="2", tid="2")
    assert state_of(store, lid).lineups["2"] == state.lineups["2"]


def test_commands_close_five_minutes_before_the_tick_and_stale_weeks_are_refused():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    state = state_of(store, lid)
    rows = [list(r) for r in state.lineups["1"]]
    due = night(1)
    locked = cmd(store, lid, "ann", "lineup", due - timedelta(minutes=4), 1, "late-0001", slots=rows)
    assert locked["reason"] == "week_locked"
    assert cmd(store, lid, "ann", "lineup", due + timedelta(seconds=3), 1, "late-0002", slots=rows)["reason"] == "week_locked"
    assert cmd(store, lid, "ann", "lineup", due - timedelta(minutes=6), 1, "late-0003", slots=rows)["ok"]
    core.run_pass(store, due, loader)
    stale = cmd(store, lid, "ann", "lineup", due + timedelta(hours=2), 1, "stale-001", slots=rows)
    assert stale["reason"] == "week_mismatch" and stale["week"] == 2
    with pytest.raises(ValueError):
        core.run_command(store, lid, "ann", {"kind": "lineup", "command_id": "x" * 10, "slots": rows}, due)  # no expected_week


def test_a_repeated_command_id_runs_once():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    state = state_of(store, lid)
    rows = [list(r) for r in state.lineups["1"]]
    now = night(1) - timedelta(hours=1)
    first = cmd(store, lid, "ann", "lineup", now, 1, "tap-tap-01", slots=rows)
    second = cmd(store, lid, "ann", "lineup", now, 1, "tap-tap-01", slots=rows)
    assert first["ok"] and second["ok"] and second["duplicate"] is True
    assert sum(1 for e in store.load_events(lid, 0) if e["type"] == "lineup_set" and e["actor"] == "1" and e["payload"].get("auto") is False) == 1
    assert cmd(store, lid, "ben", "lineup", now, 1, "tap-tap-01", slots=[list(r) for r in state.lineups["2"]])["duplicate"] is False  # ids are per person


def test_disabled_single_player_commands():
    store, lid = started(("ann", "Ann FC"))
    for kind in core.DISABLED_COMMANDS:
        out = core.run_command(store, lid, "ann", {"kind": kind, "command_id": "dis-00001", "expected_week": 1}, night(1) - timedelta(hours=1))
        assert out["reason"] == "not_in_league"
    assert state_of(store, lid).week == 1


def test_two_people_grabbing_the_same_player_both_queue_and_the_wire_order_decides():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    snap = core.get_snapshot(store, lid)
    state = state_of(store, lid)
    target = free_agent(state, snap, "WR")
    drops = {tid: next(p for p in state.rosters[tid] if snap.players[p].pos == "WR") for tid in ("1", "2")}
    now = night(1) - timedelta(hours=1)
    a = cmd(store, lid, "ann", "claim", now, 1, "claim-ann-1", add=target, drop=drops["1"])
    b = cmd(store, lid, "ben", "claim", now, 1, "claim-ben-1", add=target, drop=drops["2"])
    assert a["ok"] and b["ok"], (a, b)
    with pytest.raises(ValueError):  # but never twice by one person
        cmd(store, lid, "ann", "claim", now, 1, "claim-ann-2", add=target)
    core.run_pass(store, night(1), loader)
    after = state_of(store, lid)
    owners = [t for t, roster in after.rosters.items() if target in roster]
    assert len(owners) == 1 and owners[0] in ("1", "2")
    results = [e["payload"] for e in store.load_events(lid, 0) if e["type"] == "waiver_result" and e["payload"].get("add") == target]
    assert sorted(r["ok"] for r in results) == [False, True] and {r["reason"] for r in results} == {"", "taken"}
    loser = "2" if owners[0] == "1" else "1"
    assert drops[loser] in after.rosters[loser]  # the loser keeps the player they offered to drop


def test_cancel_claim_only_your_own():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    snap, state = core.get_snapshot(store, lid), state_of(store, lid)
    now = night(1) - timedelta(hours=1)
    target = free_agent(state, snap, "RB")
    made = cmd(store, lid, "ann", "claim", now, 1, "claim-ann-1", add=target)
    with pytest.raises(ValueError):
        cmd(store, lid, "ben", "cancel_claim", now, 1, "cancel-ben-1", id=made["claim_id"])
    assert cmd(store, lid, "ann", "cancel_claim", now, 1, "cancel-ann-1", id=made["claim_id"])["ok"]
    assert state_of(store, lid).claims == []


def test_trade_offer_to_a_bot_works_and_to_a_person_is_not_open_yet():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    snap, state = core.get_snapshot(store, lid), state_of(store, lid)
    now = night(1) - timedelta(hours=1)
    give = next(p for p in state.rosters["1"] if snap.players[p].pos == "RB" and p not in [s[1] for s in state.lineups["1"]])
    get = state.rosters["5"][0]
    out = cmd(store, lid, "ann", "trade_offer", now, 1, "trade-bot-1", partner="5", give=[give], get=[get])
    assert out["ok"] and out["decision"] in ("accept", "counter", "decline")
    assert out["traded"] == (get in state_of(store, lid).rosters["1"])
    person = cmd(store, lid, "ann", "trade_offer", now, 1, "trade-ppl-1", partner="2", give=[give], get=[state.rosters["2"][0]])
    assert person["reason"] == "people_trades_not_available"


# ------------------------------------------------------------- sealed views


FORBIDDEN_KEYS = {"seed", "mean", "sd", "market", "value", "user_id", "user", "draft_queue", "payload", "ppg", "adp"}


def keys_of(obj):
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield k
            yield from keys_of(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from keys_of(v)


def make_client(backend, now_ref, *, enabled=True, user_extra=None):
    def require_user(authorization: str | None = Header(default=None)):
        if not authorization:
            raise HTTPException(status_code=401, detail="no")
        return {"id": authorization, "_access_token": "tok", **(user_extra or {})}

    app = FastAPI()
    sim_api.mount(app, sim_api.SimApiDeps(
        require_user=require_user, is_pro=lambda u: False, sleeper_username=lambda u: "",
        backend_for=lambda u: InMemoryBackend(), league_backend=lambda: backend, leagues_enabled=lambda: enabled,
        league_now=lambda: now_ref[0],
    ), environ={"SIM_ENABLED": "1"})
    return TestClient(app)


def hdr(user):
    return {"Authorization": user}


def test_other_peoples_lineups_queues_claims_and_the_seed_never_leave_the_server():
    backend = InMemoryLeagueBackend()
    store, lid = new_league(("ann", "Ann FC"), ("ben", "Ben FC"), backend=backend, seed=918273645)
    clock = [MONDAY]
    client = make_client(backend, clock)
    queue = ROWS[0]["pid"]
    assert client.post(f"/v1/sim/leagues/{lid}/commands", json={"kind": "draft_queue", "pids": [queue]}, headers=hdr("ben")).json()["ok"]
    clock[0] = START
    core.run_pass(store, START, loader)
    clock[0] = night(1) - timedelta(hours=1)
    snap, state = core.get_snapshot(store, lid), state_of(store, lid)
    target = free_agent(state, snap, "TE")
    body = {"kind": "claim", "command_id": "ben-claim-1", "expected_week": 1, "add": target}
    assert client.post(f"/v1/sim/leagues/{lid}/commands", json=body, headers=hdr("ben")).json()["ok"]
    seen = {
        "home": client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json(),
        "lineup": client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ann")).json(),
        "mine": client.get("/v1/sim/leagues/mine", headers=hdr("ann")).json(),
    }
    text = json.dumps(seen)
    assert not (set(keys_of(seen)) & FORBIDDEN_KEYS), set(keys_of(seen)) & FORBIDDEN_KEYS
    assert "918273645" not in text and '"ben"' not in text and '"ann"' not in text
    assert target not in text  # ben's sealed claim
    ben_roster = set(state.rosters["2"])
    assert not any(f'"id": "{p}"' in text for p in ben_roster)  # no row of ben's roster or lineup
    assert seen["lineup"]["claims"] == []
    ben_view = client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ben")).json()
    assert [c["add"]["id"] for c in ben_view["claims"]] == [target]
    assert all(set(r["player"]) <= {"id", "headshot_id", "name", "pos", "team", "status", "weeks_out", "grade", "grade_range", "grade_uncertain"}
               for r in ben_view["slots"] if r["player"])  # letter grades only
    assert all(r["player"]["headshot_id"] in (None, r["player"]["id"]) for r in ben_view["slots"] if r["player"])
    assert client.get(f"/v1/sim/leagues/{lid}", headers=hdr("mallory")).json()["reason"] == "league_not_found"
    assert client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("mallory")).json()["reason"] == "not_member"


def test_league_home_shows_the_day_the_matchup_the_table_and_last_result():
    backend = InMemoryLeagueBackend()
    store, lid = new_league(("ann", "Ann FC"), ("ben", "Ben FC"), backend=backend)
    clock = [START]
    client = make_client(backend, clock)
    core.run_pass(store, START, loader)
    core.run_pass(store, night(1), loader)
    clock[0] = night(1) + timedelta(hours=2)
    home = client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()
    assert home["ok"] and home["league"]["day"] == 2 and home["league"]["season_days"] == 17 and home["league"]["phase"] == "regular"
    assert home["league"]["game_time_utc"] == "01:00" and home["league"]["next_due_at"] == iso(night(2))
    assert home["tonight"]["kind"] == "game" and home["tonight"]["opponent"]["name"]
    assert home["last_result"]["week"] == 1 and home["last_result"]["you"]["result"] in ("win", "loss", "tie")
    assert len(home["standings"]) == 12 and sum(1 for r in home["standings"] if r["is_you"]) == 1
    assert sum(1 for r in home["standings"] if r["is_person"]) == 2 and home["you"]["mode"] == "human"


# ------------------------------------------------- routes: join, leave, lists


def test_open_ranked_leagues_join_leave_and_my_leagues():
    backend = InMemoryLeagueBackend()
    store = LeagueStore(backend)
    row = core.ensure_weekly_league(store, MONDAY)
    assert core.ensure_weekly_league(store, MONDAY + timedelta(days=2)) is None  # the Monday slot exists: no second league
    clock = [MONDAY + timedelta(hours=1)]
    client = make_client(backend, clock)
    listed = client.get("/v1/sim/leagues", headers=hdr("ann")).json()
    assert listed["ok"] and [x["id"] for x in listed["leagues"]] == [row["id"]]
    one = listed["leagues"][0]
    assert one["ranked"] and one["teams"] == 12 and one["ai_seats"] == 12 and one["game_time_utc"] == "01:00" and not one["is_member"]
    joined = client.post(f"/v1/sim/leagues/{row['id']}/join", json={"team_name": "Ann FC"}, headers=hdr("ann")).json()
    assert joined["ok"] and joined["league"]["is_member"] and joined["league"]["ai_seats"] == 11
    assert client.post(f"/v1/sim/leagues/{row['id']}/join", json={}, headers=hdr("ann")).json()["reason"] == "already_joined"
    assert [x["id"] for x in client.get("/v1/sim/leagues/mine", headers=hdr("ann")).json()["leagues"]] == [row["id"]]
    assert client.post(f"/v1/sim/leagues/{row['id']}/leave", headers=hdr("ann")).json()["ok"]
    assert client.get("/v1/sim/leagues/mine", headers=hdr("ann")).json()["leagues"] == []
    assert client.post(f"/v1/sim/leagues/{row['id']}/leave", headers=hdr("ann")).json()["reason"] == "not_member"
    client.post(f"/v1/sim/leagues/{row['id']}/join", json={"team_name": "Ann FC"}, headers=hdr("ann"))
    with_long_name = client.post(f"/v1/sim/leagues/{row['id']}/join", json={"team_name": "x" * 80}, headers=hdr("zed"))
    assert with_long_name.status_code == 422
    clock[0] = START + timedelta(minutes=1)
    assert client.post(f"/v1/sim/leagues/{row['id']}/leave", headers=hdr("ann")).json()["reason"] == "league_started"
    assert client.post(f"/v1/sim/leagues/{row['id']}/join", json={}, headers=hdr("late")).json()["reason"] == "league_started"
    assert client.post("/v1/sim/leagues/nope/join", json={}, headers=hdr("late")).json()["reason"] == "league_not_found"


def test_a_full_league_turns_people_away():
    store, lid = new_league(*[(f"u{i}", f"Team {i}") for i in range(12)])
    out = core.join_league(store, lid, "extra", "Extra", MONDAY + timedelta(hours=1))
    assert out["reason"] == "league_full"
    started_out = core.run_pass(store, START, loader)
    assert started_out["started"][0]["result"] == "started"
    assert sorted(state_of(store, lid).seats, key=int) == [str(i) for i in range(1, 13)]


def test_an_empty_league_is_cancelled_not_played():
    store, lid = new_league()
    assert core.run_pass(store, START, loader)["started"][0]["result"] == "cancelled"
    assert store.get(lid)["status"] == "cancelled" and store.load_events(lid, 0) == []


# ---------------------------------------- tables missing, flag off, the worker


def test_missing_tables_answer_not_available_yet_and_never_an_empty_list():
    backend = InMemoryLeagueBackend(missing=ALL_TABLES)
    client = make_client(backend, [MONDAY])
    for method, path in (("get", "/v1/sim/leagues"), ("get", "/v1/sim/leagues/mine"), ("get", "/v1/sim/leagues/00000000-0000-4000-8000-000000000001"),
                         ("post", "/v1/sim/leagues/00000000-0000-4000-8000-000000000001/join"), ("get", "/v1/sim/leagues/00000000-0000-4000-8000-000000000001/lineup")):
        out = getattr(client, method)(path, headers=hdr("ann")).json()
        assert out["ok"] is False and out["reason"] == "sim_storage_unavailable" and "not available" in out["message"], (path, out)
    cmd_out = client.post("/v1/sim/leagues/00000000-0000-4000-8000-000000000001/commands", json={"kind": "lineup"}, headers=hdr("ann")).json()
    assert cmd_out["reason"] == "sim_storage_unavailable"
    only_events = InMemoryLeagueBackend(missing=("sim_league_events",))
    with pytest.raises(SimStoreError):
        LeagueStore(only_events).ready()


def test_flag_off_means_no_league_routes_and_the_lobbies_untouched():
    backend = InMemoryLeagueBackend()
    client = make_client(backend, [MONDAY], enabled=False)
    assert client.get("/v1/sim/leagues", headers=hdr("ann")).status_code == 404
    assert client.get("/v1/sim/lobbies/options", headers=hdr("ann")).status_code == 200
    assert core.leagues_enabled({}) is False and core.leagues_enabled({"SIM_LEAGUES_ENABLED": "1"}) is True
    assert core.leagues_enabled({"SIM_LEAGUES_ENABLED": "0"}) is False


def test_the_worker_does_nothing_with_the_flag_off_and_one_pass_with_it_on():
    out = io.StringIO()
    boom = LeagueStore(InMemoryLeagueBackend(fail=True))
    assert league_worker.main(environ={}, store=boom, out=out) == 0 and json.loads(out.getvalue()) == {"enabled": False}
    store, lid = new_league(("ann", "Ann FC"))
    out = io.StringIO()
    env = {"SIM_LEAGUES_ENABLED": "1"}
    assert league_worker.main(environ=env, store=store, pool_loader=loader, now=lambda: START, out=out) == 0
    report = json.loads(out.getvalue())
    assert report["enabled"] and report["started"] == [{"league": lid, "result": "started"}] and report["errors"] == []
    out = io.StringIO()
    assert league_worker.main(environ=env, store=LeagueStore(InMemoryLeagueBackend(missing=ALL_TABLES)), out=out, now=lambda: START) == 1
    assert "not available" in json.loads(out.getvalue())["error"]


def test_the_worker_opens_the_weeks_league_on_an_empty_database():
    store = LeagueStore(InMemoryLeagueBackend())
    out = core.run_pass(store, MONDAY, loader)
    assert out["opened"] and store.open_ranked()[0]["status"] == "open"
    assert core.run_pass(store, MONDAY + timedelta(minutes=1), loader)["opened"] is None
    assert store.get(out["opened"])["locked_until"] == EPOCH


# ------------------------------------------------------- review regressions


def test_a_claim_that_drops_a_starter_never_leaves_an_empty_slot_on_game_night():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    snap, state = core.get_snapshot(store, lid), state_of(store, lid)
    now = night(1) - timedelta(hours=1)
    rows = [list(r) for r in state.lineups["1"]]
    assert cmd(store, lid, "ann", "lineup", now, 1, "ann-line-1", slots=rows)["ok"]
    starter = next(p for _, p in rows if p and snap.players[p].pos == "WR")
    assert cmd(store, lid, "ann", "claim", now, 1, "ann-claim-1", add=free_agent(state, snap), drop=starter)["ok"]
    core.run_pass(store, night(1), loader)
    events = store.load_events(lid, 0)
    assert any(e["type"] == "waiver_result" and e["payload"]["team"] == "1" and e["payload"]["ok"] for e in events)
    last = [e["payload"]["slots"] for e in events if e["type"] == "lineup_set" and e["payload"]["team"] == "1"][-1]
    assert all(p for _, p in last) and starter not in [p for _, p in last]


def test_any_command_counts_as_being_here_so_an_active_person_keeps_the_seat():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    for day in range(1, AUTOPILOT_AFTER + 2):
        assert cmd(store, lid, "ann", "check_in", night(day) - timedelta(hours=1), day, f"here-{day:04d}")["ok"]
        core.run_pass(store, night(day), loader)
    seats = state_of(store, lid).seats
    assert seats["1"]["mode"] == "human" and seats["1"]["missed"] == 0 and seats["2"]["mode"] == "autopilot"


def test_cut_releases_only_your_own_player():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    state, now = state_of(store, lid), night(1) - timedelta(hours=1)
    mine, theirs = state.rosters["1"][-1], state.rosters["2"][-1]
    with pytest.raises(ValueError):
        cmd(store, lid, "ann", "cut", now, 1, "cut-00001", player=theirs)
    assert cmd(store, lid, "ann", "cut", now, 1, "cut-00002", player=mine)["ok"]
    after = state_of(store, lid)
    assert mine not in after.rosters["1"] and theirs in after.rosters["2"]


def test_a_start_that_died_before_the_draft_was_saved_uses_the_players_it_froze(monkeypatch):
    store, lid = new_league(("ann", "Ann FC"))
    with monkeypatch.context() as m:
        m.setattr(store, "append_events", lambda *a, **k: (_ for _ in ()).throw(SimStoreError("down")))
        assert core.run_pass(store, START, loader)["errors"]
    core.clear_caches()

    def changed(settings):
        raise AssertionError("the player pool must not be read again")

    later = START + timedelta(seconds=core.LEASE_SECONDS + 5)
    assert core.run_pass(store, later, changed)["started"][0]["result"] == "started"
    assert state_of(store, lid).week == 1


def test_an_overfull_league_still_starts_and_sign_up_closes_before_the_seats_are_dealt():
    store, lid = new_league(*[(f"u{i:02d}", f"Team {i}") for i in range(core.TEAMS)])
    store.add_member({"league_id": lid, "user_id": "zz", "team_name": "Extra", "tid": None, "status": "active", "draft_queue": [],
                      "joined_at": iso(START - timedelta(minutes=2))})
    almost = START - timedelta(seconds=20)
    assert core.join_league(store, lid, "late", "Late", almost)["reason"] == "league_started"
    assert core.leave_league(store, lid, "u01", almost)["reason"] == "league_started"
    assert core.run_pass(store, START, loader)["started"][0]["result"] == "started"
    assert len(state_of(store, lid).seats) == core.TEAMS


def test_ids_from_the_outside_cannot_reach_the_storage_query_and_the_log_names_no_account():
    store, lid = started(("ann-account", "Ann FC"))
    now = night(1) - timedelta(hours=1)
    for bad in ("abcdefgh&league_id=eq.x", "with spaces 1", "short"):
        with pytest.raises(ValueError):
            cmd(store, lid, "ann-account", "check_in", now, 1, bad)
    assert store.get("x&status=eq.open") is None and store.get("") is None
    assert cmd(store, lid, "ann-account", "check_in", now, 1, "fine-0001")["ok"]
    assert "ann-account" not in json.dumps(store.b.tables["sim_league_events"])


# ------------------------------------------------- the lobby and the free agents (read-only views)


def test_a_finished_league_names_its_champion_and_which_team_it_was():
    store, lid = started(("ann", "Ann FC"), ("ben", "Ben FC"))
    play_season(store, lid)
    backend = store.b
    home = make_client(backend, [night(20)]).get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()
    league = home["league"]
    assert league["status"] == "complete" and league["champion"] and league["champion_team_id"] in {r["team_id"] for r in home["standings"]}
    assert next(r for r in home["standings"] if r["team_id"] == league["champion_team_id"])["name"] == league["champion"]
    assert home["tonight"] is None


def test_the_lobby_lists_people_then_open_ai_seats_and_never_ids_or_queues():
    backend = InMemoryLeagueBackend()
    store, lid = new_league(("ann", "Ann FC"), ("ben", "Ben FC"), backend=backend)
    client = make_client(backend, [MONDAY])
    assert client.post(f"/v1/sim/leagues/{lid}/commands", json={"kind": "draft_queue", "pids": [ROWS[0]["pid"]]}, headers=hdr("ben")).json()["ok"]
    out = client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()
    assert out["ok"] and out["league"]["status"] == "open"
    seats = out["lobby"]["seats"]
    assert [s["kind"] for s in seats] == ["person", "person"] + ["ai"] * 10 and out["lobby"]["people"] == 2 and out["lobby"]["ai_seats"] == 10
    assert [s["name"] for s in seats[:2]] == ["Ann FC", "Ben FC"] and [s["is_you"] for s in seats[:2]] == [True, False]
    assert all(s["name"] is None for s in seats[2:])
    text = json.dumps(out)
    assert not (set(keys_of(out)) & FORBIDDEN_KEYS) and '"ann"' not in text and '"ben"' not in text and ROWS[0]["pid"] not in text
    # someone who is not in the league can look at an open one (it is public) and sees the same names
    assert [s["name"] for s in client.get(f"/v1/sim/leagues/{lid}", headers=hdr("zed")).json()["lobby"]["seats"][:2]] == ["Ann FC", "Ben FC"]


def test_a_hidden_name_shows_as_team_n_in_the_lobby_and_the_lists_but_its_owner_is_told():
    backend = InMemoryLeagueBackend()
    store, lid = new_league(("ann", "Ann FC"), ("ben", "Ben FC"), backend=backend)
    store.set_member(lid, "ben", {"name_review": "hidden"})
    client = make_client(backend, [MONDAY])
    for_ann = client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json()["lobby"]["seats"][1]
    assert for_ann["name"] == "Team 2" and not for_ann["name_hidden"]
    for_ben = client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ben")).json()["lobby"]["seats"][1]
    assert for_ben["name"] == "Ben FC" and for_ben["name_hidden"] is True and for_ben["is_you"]
    assert client.get("/v1/sim/leagues/mine", headers=hdr("ben")).json()["leagues"][0]["name_hidden"] is True
    assert client.get("/v1/sim/leagues/mine", headers=hdr("ann")).json()["leagues"][0]["name_hidden"] is False
    assert "Ben FC" not in json.dumps(client.get("/v1/sim/leagues/mine", headers=hdr("ann")).json())
    assert "Ben FC" not in json.dumps(client.get(f"/v1/sim/leagues/{lid}", headers=hdr("ann")).json())


def test_free_agents_are_unowned_players_with_letter_grades_paged_and_without_other_peoples_claims():
    backend = InMemoryLeagueBackend()
    store, lid = new_league(("ann", "Ann FC"), ("ben", "Ben FC"), backend=backend, seed=555111222)
    clock = [MONDAY]
    client = make_client(backend, clock)
    clock[0] = START
    core.run_pass(store, START, loader)
    clock[0] = night(1) - timedelta(hours=1)
    snap, state = core.get_snapshot(store, lid), state_of(store, lid)
    target = free_agent(state, snap, "TE")
    mine_add = free_agent(state, snap, "WR")
    body = {"kind": "claim", "command_id": "ben-claim-2", "expected_week": 1, "add": target}
    assert client.post(f"/v1/sim/leagues/{lid}/commands", json=body, headers=hdr("ben")).json()["ok"]
    assert client.post(f"/v1/sim/leagues/{lid}/commands", json={**body, "command_id": "ann-claim-2", "add": mine_add}, headers=hdr("ann")).json()["ok"]
    url = f"/v1/sim/leagues/{lid}/free-agents"
    page1 = client.get(url, params={"page_size": 10}, headers=hdr("ann")).json()
    assert page1["ok"] and len(page1["items"]) == 10 and page1["total"] == len(state.free_agents(snap)) and page1["page"] == 1
    page2 = client.get(url, params={"page_size": 10, "page": 2}, headers=hdr("ann")).json()
    assert not ({p["id"] for p in page1["items"]} & {p["id"] for p in page2["items"]})
    owned = state.owner_map()
    assert all(p["id"] not in owned for p in page1["items"] + page2["items"])
    assert all(set(p) <= {"id", "headshot_id", "name", "pos", "team", "status", "weeks_out", "grade", "grade_range", "grade_uncertain", "claim_queued"} for p in page1["items"])
    assert all(p["headshot_id"] in (None, p["id"]) for p in page1["items"])  # a photo id is the public player id, nothing new
    only_te = client.get(url, params={"pos": "te", "page_size": 50}, headers=hdr("ann")).json()
    assert only_te["items"] and {p["pos"] for p in only_te["items"]} == {"TE"}
    named = client.get(url, params={"q": snap.players[mine_add].name[:6]}, headers=hdr("ann")).json()
    assert [p["claim_queued"] for p in named["items"] if p["id"] == mine_add] == [True]
    every = client.get(url, params={"pos": "TE", "page_size": 50}, headers=hdr("ann")).json()["items"]
    assert [p["claim_queued"] for p in every if p["id"] == target] == [False]  # ben's claim is not marked for ann
    roster = page1["roster"]
    assert roster["size"] == len(state.rosters["1"]) and roster["limit"] == snap.settings.roster_limit
    assert {p["id"] for p in roster["drop_candidates"]} == set(state.rosters["1"])
    seen = {"a": page1, "b": only_te}
    text = json.dumps(seen)
    assert not (set(keys_of(seen)) & FORBIDDEN_KEYS), set(keys_of(seen)) & FORBIDDEN_KEYS
    assert "555111222" not in text and '"ben"' not in text and '"ann"' not in text
    assert not any(f'"id": "{p}"' in text for p in state.rosters["2"])  # nothing of ben's roster
    assert client.get(url, params={"pos": "XX"}, headers=hdr("ann")).status_code == 422
    assert client.get(url, headers=hdr("mallory")).json()["reason"] == "not_member"


def test_free_agents_before_the_start_and_with_tables_missing_answer_plainly():
    backend = InMemoryLeagueBackend()
    store, lid = new_league(("ann", "Ann FC"), backend=backend)
    client = make_client(backend, [MONDAY])
    assert client.get(f"/v1/sim/leagues/{lid}/free-agents", headers=hdr("ann")).json()["reason"] == "league_not_playing"
    gone = make_client(InMemoryLeagueBackend(missing=ALL_TABLES), [MONDAY])
    out = gone.get(f"/v1/sim/leagues/{lid}/free-agents", headers=hdr("ann")).json()
    assert out["ok"] is False and out["reason"] == "sim_storage_unavailable"
    off = make_client(backend, [MONDAY], enabled=False)
    assert off.get(f"/v1/sim/leagues/{lid}/free-agents", headers=hdr("ann")).status_code == 404
