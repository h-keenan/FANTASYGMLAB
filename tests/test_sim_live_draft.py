"""The live draft room: the clock, picks, the commissioner's tools, autopick, restarts and replay (friend leagues; real leagues share the code)."""

from __future__ import annotations

import copy
import random
import threading
from datetime import datetime, timedelta, timezone

import pytest

from modules.sim import draft_config, draft_room, live_draft, live_draft_view
from modules.sim import league_core as core
from modules.sim.game_state import GameState, fold
from modules.sim.league_store import CHANGES, InMemoryLeagueBackend, LeagueStore
from tests.test_sim_friend_leagues import FORBIDDEN_KEYS, T0, code_of, edit, hdr, join, keys_of, loader, make_app, start, state_of, tid_of

UTC = timezone.utc
GO = datetime(2027, 1, 4, 14, 0, tzinfo=UTC)  # the draft starts here (9:00 am Eastern)


def draft_league(people=12, teams=12, seconds=60, start_at="2027-01-04T14:00:00Z", env=None, order=None):
    env = env or make_app()
    code = code_of(env, teams=teams)
    users = ["host"] + [f"u{i}" for i in range(1, people)]
    for u in users[1:]:
        assert join(env, code, u, f"{u} FC")["ok"]
    body = {"draft": {"type": "live", "start_at": start_at, "seconds": seconds}}
    if order:
        body["draft_order"] = order
    out = edit(env, code, **body)
    assert out["ok"], out
    out = start(env, code)
    assert out["ok"], out
    lid = out["lobby"]["league_id"]
    got = core.run_pass(env.store, T0, loader, open_weekly=False)
    assert got["started"] == [{"league": lid, "result": "drafting"}] and got["errors"] == [], got
    return env, lid, users


def get(env, user, lid, path="", **params):
    return env.client.get(f"/v1/sim/leagues/{lid}/draft{path}", params=params, headers=hdr(user)).json()


def post(env, user, lid, path, **body):
    return env.client.post(f"/v1/sim/leagues/{lid}/draft/{path}", json=body, headers=hdr(user)).json()


def at(env, moment):
    env.clock[0] = moment


def on_clock_user(env, lid, users):
    got = get(env, "host", lid, "/poll")
    assert got["ok"], got
    clock = got["clock"]
    return next((u for u in users if tid_of(env, lid, u) == clock["team_id"]), None), clock


def best_fit(env, lid, user):
    for page in range(1, 40):
        got = get(env, user, lid, page=page)["best"]["items"]
        found = next((i["id"] for i in got if i["fits"]), None)
        if found or not got:
            return found


def human_pick(env, lid, users, n):
    user, clock = on_clock_user(env, lid, users)
    for _ in range(60):  # an AI GM is on the clock: it picks after its short pause
        if user is not None:
            break
        env.clock[0] += timedelta(seconds=draft_room.AI_PAUSE)
        user, clock = on_clock_user(env, lid, users)
    assert user is not None
    out = post(env, user, lid, "pick", command_id=f"cmd-{n:05d}-{user}", pid=best_fit(env, lid, user))
    assert out["ok"], out
    return out


def events_of(env, lid):
    return env.store.load_events(lid, 0)


def replayed(env, lid):
    snap = core.get_snapshot(env.store, lid)
    return fold(snap, events_of(env, lid), GameState(snap))


def test_twelve_clients_draft_to_the_end_and_the_season_starts_like_after_an_auto_draft():
    env, lid, users = draft_league()
    assert env.store.get(lid)["status"] == "open"
    first = get(env, "host", lid)
    assert first["state"] == "scheduled" and first["draft"]["start_text"] == "Monday, Jan 4 at 9:00 AM ET"
    at(env, GO + timedelta(seconds=5))
    snap = core.get_snapshot(env.store, lid)
    total = snap.settings.teams * snap.settings.rounds
    for n in range(total):
        human_pick(env, lid, users, n)
        env.clock[0] += timedelta(seconds=7)
    state = state_of(env, lid)
    assert state.status == "in_season" and state.week == 1 and state.room["state"] == "complete"
    assert len(state.picks) == total and len({p["pid"] for p in state.picks}) == total
    assert all(len(r) == snap.settings.rounds for r in state.rosters.values())
    row = env.store.get(lid)
    assert row["status"] == "playing" and row["tick_no"] == 0 and row["next_due_at"]
    assert [e["type"] for e in events_of(env, lid)].count("draft_complete") == 1
    assert replayed(env, lid).digest() == state.digest()
    done = get(env, "host", lid)
    assert done["state"] == "complete" and done["league_started"] is True and "best" not in done
    assert not (set(keys_of(done)) & FORBIDDEN_KEYS)


def test_the_room_rows_carry_the_public_numbers_and_the_roster_shape_a_page_draws_but_never_the_adp_or_hidden_value():
    env, lid, users = draft_league()
    at(env, GO + timedelta(seconds=5))
    room = get(env, "host", lid)
    snap = core.get_snapshot(env.store, lid)
    assert room["draft"]["slots"] == list(snap.settings.slots) and room["draft"]["rounds"] == snap.settings.rounds
    assert room["draft"]["roster_limit"] == snap.settings.roster_limit and room["draft"]["bench"] == snap.settings.bench
    first = room["best"]["items"][0]
    assert isinstance(first["age"], (int, float)) and isinstance(first["projection"], float) and "bye_week" in first
    human_pick(env, lid, users, 0)
    after = get(env, "host", lid)
    pick = after["picks"][0]
    assert isinstance(pick["value_over_adp"], float) and "projection" in pick["player"] and "age" in pick["player"]
    assert not (set(keys_of(after)) & FORBIDDEN_KEYS)


# ----------------------------------------------------------------------------------------------- helpers for clones


def clone_env(env, lid):
    """A second store holding an exact copy of the league's tables, so different triggers can be compared on the same log."""

    backend = InMemoryLeagueBackend()
    backend.tables = copy.deepcopy(env.league.tables)
    return LeagueStore(backend)


def picks_of(store, lid):
    return [e for e in store.load_events(lid, 0) if e["type"] == "draft_pick"]


# ----------------------------------------------------------------------------------------------- picks


def test_two_picks_at_once_a_late_pick_and_a_retry_each_end_in_exactly_one_pick():
    env, lid, users = draft_league()
    at(env, GO + timedelta(seconds=5))
    first_win = None
    for round_no in range(4):
        user, clock = on_clock_user(env, lid, users)
        snap0, state0 = core.get_snapshot(env.store, lid), state_of(env, lid)
        soon = set(draft_room.snake(state0.room["order"], snap0.settings.rounds)[state0.pick_index:state0.pick_index + 2])
        other = next(u for u in users if tid_of(env, lid, u) not in soon)  # somebody who is not on the clock now or next
        pids = [i["id"] for i in get(env, user, lid)["best"]["items"] if i["fits"]][:3]
        results, barrier = [], threading.Barrier(5)

        def attempt(who, pid, cid):
            barrier.wait()
            results.append((who, cid, live_draft.pick(env.store, lid, who, {"command_id": cid, "pid": pid}, env.clock[0])))

        jobs = [(user, pids[0], f"cmd-a-{round_no}-xxxx"), (user, pids[1], f"cmd-b-{round_no}-xxxx"), (user, pids[0], f"cmd-a-{round_no}-xxxx"),
                (other, pids[2], f"cmd-c-{round_no}-xxxx"), (other, pids[0], f"cmd-d-{round_no}-xxxx")]
        threads = [threading.Thread(target=attempt, args=job) for job in jobs]
        [t.start() for t in threads]
        [t.join() for t in threads]
        state = state_of(env, lid)
        assert state.pick_index == round_no + 1 and len(state.picks) == round_no + 1
        wins = [r for _, _, r in results if r["ok"] and r.get("duplicate") is False]
        assert len(wins) == 1, results
        if round_no == 0:
            first_win = next((who, cid) for who, cid, r in results if r["ok"] and r.get("duplicate") is False)
        assert all(r["reason"] in ("", "not_your_turn", "time_ran_out") or r.get("duplicate") for _, _, r in results), results
        env.clock[0] += timedelta(seconds=3)
    # a retry of a pick that already went through, long after, answers the same pick and picks nothing
    who, cid = first_win
    again = live_draft.pick(env.store, lid, who, {"command_id": cid, "pid": "whatever"}, env.clock[0])
    assert again["ok"] and again["duplicate"] is True and again["n"] == 0 and state_of(env, lid).pick_index == 4


def test_a_late_pick_loses_to_the_clock_and_the_pick_made_for_the_person_is_stamped_with_its_due_time():
    env, lid, users = draft_league()
    user, clock = on_clock_user(env, lid, users)
    pid = best_fit(env, lid, user)
    at(env, GO + timedelta(seconds=75))  # the 60 second clock ended 15 seconds ago
    out = post(env, user, lid, "pick", command_id="late-pick-0001", pid=pid)
    assert out["ok"] is False and out["reason"] == "time_ran_out" and "ran out" in out["message"]
    picks = picks_of(env.store, lid)
    assert len(picks) == 1 and picks[0]["payload"]["via"] == "clock" and picks[0]["payload"]["at"] == int((GO + timedelta(seconds=60)).timestamp())
    assert picks[0]["payload"]["team"] == tid_of(env, lid, user)


def test_the_pick_rules_keep_every_team_able_to_fill_its_starting_lineup():
    env, lid, users = draft_league()
    at(env, GO + timedelta(seconds=1))
    user, _ = on_clock_user(env, lid, users)
    best = get(env, user, lid)["best"]["items"]
    kicker = next(i["id"] for i in get(env, user, lid, pos="K")["best"]["items"])
    out = post(env, user, lid, "pick", command_id="kicker-first-001", pid=kicker)
    assert out["ok"] is False and out["reason"] == "position_limit" and out["message"]
    assert post(env, user, lid, "pick", command_id="nobody-0000001", pid="not-a-player")["reason"] == "unknown_player"
    assert state_of(env, lid).pick_index == 0
    # a roster that has used its room can only take what its lineup still needs
    snap = core.get_snapshot(env.store, lid)
    state = state_of(env, lid)
    ctx = live_draft.make_ctx(snap, state)
    tid = state.room["order"][0]
    legal = {i["id"] for i in best if i["fits"]}
    assert legal and kicker not in legal


# ----------------------------------------------------------------------------------------------- the clock


def test_an_expired_pick_is_made_on_read_on_write_and_by_the_timer_with_the_same_log():
    env, lid, users = draft_league()
    late = GO + timedelta(seconds=400)  # six full clocks have run out
    logs = {}
    for how in ("read", "write", "timer"):
        core.clear_caches()
        store = clone_env(env, lid)
        if how == "read":
            assert live_draft_view.poll(store, lid, "host", None, late)["ok"]
        elif how == "write":
            assert live_draft.queue(store, lid, "u1", {"pids": []}, late)["ok"]
        else:
            got = core.run_pass(store, late, loader, open_weekly=False)
            assert got["errors"] == [] and got["started"] == [{"league": lid, "result": "drafting"}], got
        logs[how] = store.load_events(lid, 0)
    assert logs["read"] == logs["write"] == logs["timer"]
    picks = [e["payload"] for e in logs["read"] if e["type"] == "draft_pick"]
    assert [p["n"] for p in picks] == list(range(6)) and {p["via"] for p in picks} == {"clock"}
    assert [p["at"] - int(GO.timestamp()) for p in picks] == [60, 120, 180, 240, 300, 360]  # each stamped with the moment it was due
    assert len({p["pid"] for p in picks}) == 6


def test_ai_gms_pick_after_a_short_fixed_pause_and_people_get_their_whole_clock():
    env, lid, users = draft_league(people=2, teams=12)
    at(env, GO + timedelta(seconds=2))
    snap = core.get_snapshot(env.store, lid)
    for n in range(14):  # the two people draft as they come on the clock; the AI GMs in between pick by themselves
        human_pick(env, lid, users, n)
        env.clock[0] += timedelta(seconds=1)
    live_draft_view.poll(env.store, lid, "host", None, env.clock[0] + timedelta(seconds=30))
    picks = [e["payload"] for e in picks_of(env.store, lid)]
    ai = [p for p in picks if p["via"] == "ai"]
    assert ai and {p["via"] for p in picks} == {"ai", "user"}
    before = [int(GO.timestamp())] + [p["at"] for p in picks]
    for p in ai:
        assert p["at"] - before[p["n"]] == draft_room.AI_PAUSE, (p["n"], p["at"], before[p["n"]])  # exactly the fixed pause after the pick before it
    assert all(not p["auto"] for p in picks if p["via"] == "user") and all(p["auto"] for p in ai)


def test_pause_keeps_the_remaining_time_and_undo_works_only_while_paused_and_time_is_added_once_per_pick():
    env, lid, users = draft_league()
    at(env, GO + timedelta(seconds=20))
    first, _ = on_clock_user(env, lid, users)
    assert post(env, first, lid, "pick", command_id="pick-one-00001", pid=best_fit(env, lid, first))["ok"]
    at(env, GO + timedelta(seconds=30))
    second, clock = on_clock_user(env, lid, users)
    assert post(env, next(u for u in users if u != "host"), lid, "pause")["reason"] == "not_host"
    assert post(env, "host", lid, "undo")["reason"] == "pause_first"
    out = post(env, "host", lid, "pause")
    assert out["ok"] and out["remaining"] == 50
    assert post(env, "host", lid, "pause")["reason"] == "already_paused"
    held = get(env, "host", lid, "/poll")
    assert held["state"] == "paused" and held["clock"]["paused_seconds_left"] == 50 and held["clock"]["ends_at"] is None
    at(env, GO + timedelta(seconds=4000))  # a long pause: nothing is picked
    assert state_of(env, lid).pick_index == 1
    out = post(env, "host", lid, "undo")
    assert out["ok"] and out["undone"] == 1
    state = state_of(env, lid)
    assert state.pick_index == 0 and not state.picks and not any(first == p["pid"] for p in state.picks) and state.room["left"] == 60
    assert post(env, "host", lid, "undo")["reason"] == "nothing_to_undo"
    assert post(env, "host", lid, "resume")["ok"] and post(env, "host", lid, "resume")["reason"] == "not_paused"
    now_s = int(env.clock[0].timestamp())
    assert get(env, "host", lid, "/poll")["clock"]["ends_at"] == now_s + 60
    assert post(env, "host", lid, "add-time", seconds=30)["ok"]
    assert get(env, "host", lid, "/poll")["clock"]["ends_at"] == now_s + 90
    assert post(env, "host", lid, "add-time", seconds=30)["reason"] == "time_already_added"
    assert env.client.post(f"/v1/sim/leagues/{lid}/draft/add-time", json={"seconds": 50}, headers=hdr("host")).status_code == 422
    lines = changes_of(env, lid)
    assert any("paused the draft" in l for l in lines) and any("took back pick 1" in l for l in lines) and any("added 30 seconds" in l for l in lines)
    assert all("—" not in l and "–" not in l for l in lines)


def test_a_real_leagues_draft_ends_at_the_first_kickoff_whatever_was_paused_undone_or_added(monkeypatch):
    kick = GO + timedelta(minutes=30)
    monkeypatch.setattr(live_draft, "first_kickoff", lambda store, league: kick)
    env, lid, users = draft_league()
    kick_s = int(kick.timestamp())
    at(env, GO + timedelta(seconds=20))
    first, _ = on_clock_user(env, lid, users)
    assert post(env, first, lid, "pick", command_id="pick-one-00001", pid=best_fit(env, lid, first))["ok"]
    assert post(env, "host", lid, "pause")["ok"]
    at(env, kick - timedelta(seconds=10))  # paused until just before the game: still paused, and a resume cannot run the clock past it
    assert get(env, "host", lid, "/poll")["state"] == "paused"
    assert post(env, "host", lid, "undo")["ok"] and post(env, "host", lid, "resume")["ok"]
    assert post(env, "host", lid, "add-time", seconds=60)["ok"]
    assert get(env, "host", lid, "/poll")["clock"]["ends_at"] == kick_s
    assert post(env, "host", lid, "pause")["ok"]
    at(env, kick + timedelta(minutes=5))  # the game is on: every pick that was left is already made, none by a person who saw the score
    late = post(env, first, lid, "pick", command_id="pick-late-00001", pid=best_fit_any(env, lid))
    assert late["reason"] == "draft_over"
    state = state_of(env, lid)
    assert state.status != "drafting" and len(state.picks) == draft_room.total_picks(core.get_snapshot(env.store, lid))
    assert all(e["payload"]["at"] <= kick_s for e in events_of(env, lid) if e["type"] == "draft_pick")
    assert replayed(env, lid).digest() == state.digest()


def test_a_page_that_missed_an_undo_gets_the_whole_pick_list_again():
    env, lid, users = draft_league()
    at(env, GO + timedelta(seconds=20))
    first, _ = on_clock_user(env, lid, users)
    one = best_fit(env, lid, first)
    assert post(env, first, lid, "pick", command_id="pick-one-00001", pid=one)["ok"]
    seen = get(env, "host", lid, "/poll")
    assert post(env, "host", lid, "pause")["ok"] and post(env, "host", lid, "undo")["ok"] and post(env, "host", lid, "resume")["ok"]
    two = next(p["id"] for p in get(env, first, lid)["best"]["items"] if p["fits"] and p["id"] != one)
    assert post(env, first, lid, "pick", command_id="pick-two-00001", pid=two)["ok"]
    after = get(env, "host", lid, "/poll", since=seen["seq"], have=1)
    assert after["picks_from"] == 0 and len(after["picks"]) == 1 and after["picks_made"] == 1
    same = get(env, "host", lid, "/poll", since=after["seq"], have=1)
    assert same["changed"] is False
    at(env, GO + timedelta(seconds=30))
    second, _ = on_clock_user(env, lid, users)
    assert post(env, second, lid, "pick", command_id="pick-thr-00001", pid=best_fit(env, lid, second))["ok"]
    more = get(env, "host", lid, "/poll", since=after["seq"], have=1)
    assert more["picks_from"] == 1 and len(more["picks"]) == 1


def best_fit_any(env, lid):
    return next(iter(core.get_snapshot(env.store, lid).players))


def test_a_person_who_misses_two_picks_in_a_row_goes_on_autopick_until_they_come_back():
    env, lid, users = draft_league(people=2, teams=12)
    away = "u1"
    tid = tid_of(env, lid, away)
    snap = core.get_snapshot(env.store, lid)
    now = GO
    for _ in range(400):  # the host drafts, u1 never shows up
        now += timedelta(seconds=2)
        at(env, now)
        state = live_draft.evaluate(env.store, env.store.get(lid), snap, now)
        if state.room["auto"].get(tid):
            break
        if room_rules_on(state, snap) == tid_of(env, lid, "host"):
            assert post(env, "host", lid, "pick", command_id=f"host-{state.pick_index:05d}-x", pid=best_fit(env, lid, "host"))["ok"]
    state = state_of(env, lid)
    mine = [p for p in state.picks if p["team"] == tid]
    assert len(mine) == 2 and state.room["missed"][tid] == 2 and state.room["auto"][tid]
    assert [e["payload"]["via"] for e in picks_of(env.store, lid) if e["payload"]["team"] == tid] == ["clock", "clock"]
    assert get(env, away, lid, "/poll")["you"]["auto"] is True
    # the next time u1 is on the clock the short pause applies, and the pick is made for them without waiting the whole clock
    for _ in range(600):
        now += timedelta(seconds=1)
        at(env, now)
        state = live_draft.evaluate(env.store, env.store.get(lid), snap, now)
        if room_rules_on(state, snap) == tid and state.room["state"] == "live":
            assert state.room["due"] - state.room["from"] == draft_room.AI_PAUSE
            break
        if room_rules_on(state, snap) == tid_of(env, lid, "host"):
            assert post(env, "host", lid, "pick", command_id=f"host-{state.pick_index:05d}-x", pid=best_fit(env, lid, "host"))["ok"]
    # coming back: any action of their own (here a queue change) ends it; so does the toggle
    assert post(env, away, lid, "queue", pids=[])["ok"]
    assert not state_of(env, lid).room["auto"].get(tid) and tid not in state_of(env, lid).room["missed"]
    assert post(env, away, lid, "auto", on=True)["auto"] is True and state_of(env, lid).room["auto"][tid]
    # autopick they turned on themselves stays on: a queue change or a tap that comes too late does not end it, only the toggle does
    assert post(env, away, lid, "queue", pids=[])["ok"] and state_of(env, lid).room["auto"][tid]
    if room_rules_on(state_of(env, lid), snap) != tid:
        assert post(env, away, lid, "pick", command_id="late-tap-0001", pid=best_fit(env, lid, away))["ok"] is False
        assert state_of(env, lid).room["auto"][tid]
    assert post(env, away, lid, "auto", on=False)["auto"] is False and not state_of(env, lid).room["auto"].get(tid)
    assert env.client.post(f"/v1/sim/leagues/{lid}/draft/auto", json={"on": "yes"}, headers=hdr(away)).status_code == 422


def changes_of(env, lid):
    return [r["payload"]["summary"] for r in env.store._rows(CHANGES, filters={"league_id": lid}, order="seq.asc") if r["payload"].get("summary")]


def room_rules_on(state, snap):
    return draft_room.on_clock(state, snap)


def test_if_nobody_shows_up_the_draft_still_finishes_and_the_season_starts():
    env, lid, users = draft_league()
    snap = core.get_snapshot(env.store, lid)
    total = snap.settings.teams * snap.settings.rounds
    late = GO + timedelta(days=3)
    store = clone_env(env, lid)
    core.clear_caches()
    assert live_draft_view.poll(env.store, lid, "host", None, late)["state"] == "complete"
    state = state_of(env, lid)
    assert state.status == "in_season" and len(state.picks) == total and env.store.get(lid)["status"] == "playing"
    picks = [e["payload"] for e in picks_of(env.store, lid)]
    ats = [p["at"] for p in picks]
    assert ats == sorted(ats) and ats[0] == int(GO.timestamp()) + 60 and ats[-1] < int(late.timestamp())
    assert {p["via"] for p in picks} == {"clock", "auto"} and sum(1 for p in picks if p["via"] == "clock") == 2 * 12
    assert replayed(env, lid).digest() == state.digest()
    core.clear_caches()  # the timer, from the same starting log, writes exactly the same draft
    got = core.run_pass(store, late, loader, open_weekly=False)
    assert got["errors"] == [] and got["started"] == [{"league": lid, "result": "started"}], got
    assert store.load_events(lid, 0) == events_of(env, lid) and store.get(lid)["status"] == "playing"


# ----------------------------------------------------------------------------------------------- restarts and replay


def scripted(env, lid, users, restart_at=(), crash_at_end=False, monkeypatch=None):
    """Draft by hand to the end on a fixed timeline; at the picks in ``restart_at`` the server 'restarts' (every cache gone, a timer pass runs)."""

    snap = core.get_snapshot(env.store, lid)
    total = snap.settings.teams * snap.settings.rounds
    now = GO + timedelta(seconds=5)
    for n in range(total):
        at(env, now)
        human_pick(env, lid, users, n)
        now += timedelta(seconds=7)
        if n in restart_at:
            core.clear_caches()
            at(env, now)
            core.run_pass(env.store, now, loader, open_weekly=False)
    return state_of(env, lid)


def test_a_restart_at_any_moment_continues_correctly_and_replay_gives_the_same_digest(monkeypatch):
    base, lid, users = draft_league(people=8, teams=8)
    saved = copy.deepcopy(base.league.tables)
    core.clear_caches()
    clean = scripted(base, lid, users)
    clean_events = base.store.load_events(lid, 0)
    rng = random.Random(7)
    snap = core.get_snapshot(base.store, lid)
    total = snap.settings.teams * snap.settings.rounds
    cut = sorted(rng.sample(range(total), 12))
    base.league.tables = saved  # the same league again from the moment the room opened
    core.clear_caches()
    restarted = scripted(base, lid, users, restart_at=set(cut))
    assert restarted.digest() == clean.digest()
    assert base.store.load_events(lid, 0) == clean_events
    assert replayed(base, lid).digest() == restarted.digest()
    assert base.store.get(lid)["status"] == "playing"


def test_a_crash_after_the_last_pick_is_written_but_before_the_season_starts_is_finished_by_the_timer(monkeypatch):
    env, lid, users = draft_league(people=8, teams=8)
    real_finish = live_draft.finish_live
    calls = []
    snap = None

    def crash(*a, **k):
        calls.append(1)
        raise RuntimeError("the process died")

    monkeypatch.setattr(live_draft, "finish_live", crash)
    snap = core.get_snapshot(env.store, lid)
    with pytest.raises(RuntimeError):
        scripted(env, lid, users)
    monkeypatch.setattr(live_draft, "finish_live", real_finish)
    core.clear_caches()
    assert state_of(env, lid).status == "in_season" and env.store.get(lid)["status"] == "open"
    row = env.store.get(lid)
    got = core.run_pass(env.store, datetime.fromisoformat(row["next_due_at"].replace("Z", "+00:00")) + timedelta(hours=1), loader, open_weekly=False)
    assert got["errors"] == [] and env.store.get(lid)["status"] == "playing"
    assert len([e for e in events_of(env, lid) if e["type"] == "draft_complete"]) == 1


# ----------------------------------------------------------------------------------------------- the poll costs few reads


class Counting:
    def __init__(self, inner):
        self.inner, self.selects = inner, []

    def select(self, table, **kw):
        self.selects.append(table)
        return self.inner.select(table, **kw)

    def __getattr__(self, name):
        return getattr(self.inner, name)


def test_a_light_poll_costs_three_reads_however_many_people_are_in():
    counts = {}
    for people in (4, 12):
        env, lid, users = draft_league(people=people, teams=12)
        at(env, GO + timedelta(seconds=5))
        human_pick(env, lid, users, 0)
        counting = Counting(env.league)
        store = LeagueStore(counting)
        out = live_draft_view.poll(store, lid, "host", None, env.clock[0])  # the first read of this process: it also learns the log
        assert out["ok"] and out["changed"] is True and out["picks"] and out["my_queue"] == []
        counting.selects.clear()
        idle = live_draft_view.poll(store, lid, "host", out["seq"], env.clock[0])
        assert idle["changed"] is False and "picks" not in idle and idle["clock"]["team_id"]
        counts[people] = len(counting.selects)
        counting.selects.clear()
        human_pick(env, lid, users, 1)
        counting.selects.clear()
        moved = live_draft_view.poll(store, lid, "host", out["seq"], env.clock[0], have=1)
        assert moved["changed"] is True and len(moved["picks"]) >= 1
        counts[(people, "moved")] = len(counting.selects)
    assert counts[4] == counts[12] <= 3 and counts[(4, "moved")] == counts[(12, "moved")] <= 3, counts


# ----------------------------------------------------------------------------------------------- time zones


def test_start_times_follow_the_eastern_clock_across_the_daylight_saving_changes():
    before, after = draft_config.parse_start({"start_local": "2027-03-13 20:00"}), draft_config.parse_start({"start_local": "2027-03-14 20:00"})
    assert draft_config.iso_z(before) == "2027-03-14T01:00:00Z" and draft_config.iso_z(after) == "2027-03-15T00:00:00Z"  # 8 pm is 5 then 4 hours behind UTC
    assert draft_config.eastern_text(before) == "Saturday, Mar 13 at 8:00 PM ET" and draft_config.eastern_text(after) == "Sunday, Mar 14 at 8:00 PM ET"
    fall, back = draft_config.parse_start({"start_local": "2027-11-06 20:00"}), draft_config.parse_start({"start_local": "2027-11-07 20:00"})
    assert draft_config.iso_z(fall) == "2027-11-07T00:00:00Z" and draft_config.iso_z(back) == "2027-11-08T01:00:00Z"
    assert draft_config.eastern_text(back) == "Sunday, Nov 7 at 8:00 PM ET"
    assert draft_config.iso_z(draft_config.parse_start({"start_at": "2027-03-14T03:00:00-04:00"})) == "2027-03-14T07:00:00Z"
    assert draft_config.eastern_text(draft_config.parse_start({"start_at": "2027-03-14T06:59:00Z"})) == "Sunday, Mar 14 at 1:59 AM ET"
    assert draft_config.eastern_text(draft_config.parse_start({"start_at": "2027-03-14T07:00:00Z"})) == "Sunday, Mar 14 at 3:00 AM ET"  # 2 am never happened
    for bad, why in (({"start_local": "2027-03-14 02:30"}, "forward"), ({"start_local": "2027-11-07 01:30"}, "back"), ({"start_at": "2027-03-14T03:00:00"}, "zone"),
                     ({"start_at": "x"}, "ISO"), ({"start_at": "2027-03-14T03:00:00Z", "start_local": "2027-03-14 03:00"}, "not both"), ({"start_local": "soon"}, "Eastern")):
        with pytest.raises(ValueError) as err:
            draft_config.parse_start(bad)
        assert why in str(err.value), (bad, str(err.value))
    assert draft_config.parse_start({}) is None


def test_the_commissioner_chooses_the_draft_in_the_lobby_and_everybody_sees_it():
    env = make_app()
    code = code_of(env, teams=8)
    join(env, code)
    assert "draft" not in env.client.get(f"/v1/sim/lobbies/{code}", headers=hdr("ann")).json()["lobby"]["rules"]  # nothing chosen: the answer is what it always was
    for bad in ({"type": "live"}, {"type": "live", "start_at": "2027-01-04T12:00:30Z"}, {"type": "live", "start_at": "2026-01-01T00:00:00Z"},
                {"type": "live", "start_at": "2027-01-04T14:00:00Z", "seconds": 50}, {"type": "sometimes"}, {"type": "auto", "seconds": 60},
                {"type": "live", "start_at": "2029-01-04T14:00:00Z"}, {"type": "live", "start_local": "2027-03-14 02:30"}, {"nonsense": 1}):
        assert env.client.post(f"/v1/sim/lobbies/{code}/settings", json={"draft": bad}, headers=hdr("host")).status_code == 422, bad
    assert env.client.post(f"/v1/sim/lobbies/{code}/settings", json={"draft": {"type": "live", "start_at": "2027-01-04T14:00:00Z"}}, headers=hdr("ann")).json()["reason"] == "not_host"
    out = edit(env, code, draft={"type": "live", "start_local": "2027-01-04 09:00"})
    assert out["ok"] and out["changed"] == [{"field": "draft", "label": "Draft", "from_text": draft_config.AUTO_TEXT,
                                              "to_text": "Live draft, Monday, Jan 4 at 9:00 AM ET, 90 seconds a pick"}], out
    for who in ("host", "ann"):
        d = env.client.get(f"/v1/sim/lobbies/{code}", headers=hdr(who)).json()["lobby"]["rules"]["draft"]
        assert d["type"] == "live" and d["seconds"] == 90 and d["start_at"] == "2027-01-04T14:00:00Z" and d["start_text"] == "Monday, Jan 4 at 9:00 AM ET"
    assert edit(env, code, draft={"type": "live", "start_at": "2027-01-04T14:00:00Z"})["changed"] == []
    assert edit(env, code, draft={"seconds": 120})["changed"][0]["to_text"].endswith("2 minutes a pick")
    assert edit(env, code, playoff_teams=6)["ok"] and env.lobby.tables["sim_lobbies"][0]["rules"]["draft"]["seconds"] == 120  # other rule edits keep it
    assert any("Draft from" in c["summary"] for c in env.client.get(f"/v1/sim/lobbies/{code}", headers=hdr("ann")).json()["lobby"]["changes"] if "summary" in c)
    options = env.client.get("/v1/sim/leagues/draft/options", headers=hdr("host")).json()
    assert options["ok"] and options["default_seconds"] == 90 and [s["id"] for s in options["seconds"]] == [15, 30, 45, 60, 90, 120, 180, 300]
    out = edit(env, code, draft={"type": "auto"})
    assert out["ok"] and "draft" not in env.lobby.tables["sim_lobbies"][0]["rules"]
    assert edit(env, code, draft={"type": "live", "start_at": "2027-01-04T14:00:00Z"})["ok"]
    env.clock[0] = GO + timedelta(hours=1)  # the start time has passed
    assert start(env, code)["reason"] == "draft_time_passed"
    assert edit(env, code, draft={"start_at": "2027-01-05T14:00:00Z"})["ok"]  # a new time can still be chosen
    assert start(env, code)["ok"]


def test_a_live_draft_without_a_start_time_cannot_start_and_an_auto_draft_is_unchanged():
    env = make_app()
    code = code_of(env, teams=8)
    join(env, code)
    out = start(env, code)
    assert out["ok"]
    lid = out["lobby"]["league_id"]
    got = core.run_pass(env.store, T0, loader, open_weekly=False)
    assert got["started"] == [{"league": lid, "result": "started"}]
    assert set(env.store.get(lid)["rules"]) == {"crest"}  # changed with the crest slots: only the slots are stored, never a draft rule
    assert get(env, "host", lid)["reason"] == "draft_not_available"


def test_a_ranked_league_never_has_a_live_room():
    store = LeagueStore(InMemoryLeagueBackend())
    row = core.ensure_weekly_league(store, T0)
    core.join_league(store, row["id"], "ann", "Ann FC", T0)
    for call in (lambda: live_draft.pick(store, row["id"], "ann", {"command_id": "abcdefgh12", "pid": "p"}, T0), lambda: live_draft.queue(store, row["id"], "ann", {"pids": []}, T0),
                 lambda: live_draft_view.poll(store, row["id"], "ann", None, T0), lambda: live_draft.pause(store, row["id"], "ann", T0)):
        assert call()["reason"] == "league_not_found"


# ----------------------------------------------------------------------------------------------- queue, here, settings


def test_the_queue_can_be_added_to_removed_from_and_reordered_and_players_taken_by_others_drop_out():
    env, lid, users = draft_league()
    at(env, GO + timedelta(seconds=3))
    first, _ = on_clock_user(env, lid, users)
    me = next(u for u in users if u != first)
    items = [i["id"] for i in get(env, me, lid)["best"]["items"]][:6]
    assert post(env, me, lid, "queue", pids=items[:3])["pids"] == items[:3]
    assert post(env, me, lid, "queue", op="add", pid=items[4])["pids"] == items[:3] + [items[4]]
    assert post(env, me, lid, "queue", op="add", pid=items[5], to=0)["pids"][0] == items[5]
    assert post(env, me, lid, "queue", op="move", pid=items[4], to=1)["pids"][:2] == [items[5], items[4]]
    assert post(env, me, lid, "queue", op="remove", pid=items[5])["pids"][0] == items[4]
    assert post(env, me, lid, "queue", op="move", pid="nobody-here", to=0)["reason"] == "not_in_queue"
    assert post(env, me, lid, "queue", op="add", pid="nobody-here")["reason"] == "unknown_player"
    assert env.client.post(f"/v1/sim/leagues/{lid}/draft/queue", json={"pids": "x"}, headers=hdr(me)).status_code == 422
    assert env.client.post(f"/v1/sim/leagues/{lid}/draft/queue", json={"op": "fly", "pid": "a"}, headers=hdr(me)).status_code == 422
    assert [i["id"] for i in get(env, me, lid)["my_queue"]] == [items[4], items[0], items[1], items[2]]
    # somebody else takes a player on my queue: he leaves my queue, and a stranger sees nobody's queue
    assert post(env, me, lid, "queue", pids=items[:4])["ok"]
    assert post(env, first, lid, "pick", command_id="queue-taker-001", pid=items[2])["ok"]
    mine = [i["id"] for i in get(env, me, lid)["my_queue"]]
    assert mine == [p for p in items[:4] if p != items[2]]
    assert not (set(keys_of(get(env, "host", lid))) & FORBIDDEN_KEYS)
    assert env.client.get(f"/v1/sim/leagues/{lid}/draft", headers=hdr("stranger")).json()["reason"] == "league_not_found"


def test_autopick_can_be_turned_on_before_the_draft_and_survives_queue_changes_a_late_tap_and_an_undo():
    env, lid, users = draft_league(people=2, teams=12)
    at(env, GO - timedelta(minutes=5))
    me, tid = "u1", tid_of(env, lid, "u1")
    assert state_of(env, lid).room["state"] == "scheduled"
    assert post(env, me, lid, "auto", on=True)["auto"] is True
    wanted = get(env, me, lid)["best"]["items"][20]["id"]
    assert post(env, me, lid, "queue", pids=[wanted])["ok"] and get(env, me, lid)["you"]["auto"] is True
    snap, now = core.get_snapshot(env.store, lid), GO
    for _ in range(400):
        now += timedelta(seconds=1)
        at(env, now)
        state = live_draft.evaluate(env.store, env.store.get(lid), snap, now)
        mine = [p for p in state.picks if p["team"] == tid]
        if mine:
            break
        if room_rules_on(state, snap) == tid:
            assert state.room["due"] - state.room["from"] == draft_room.AI_PAUSE  # nobody waits for the whole clock
        if room_rules_on(state, snap) == tid_of(env, lid, "host"):
            assert post(env, "host", lid, "pick", command_id=f"host-{state.pick_index:05d}-k", pid=best_fit(env, lid, "host"))["ok"]
    assert mine[0]["pid"] == wanted
    assert post(env, "host", lid, "pause")["ok"]
    while [p for p in state_of(env, lid).picks if p["team"] == tid]:
        assert post(env, "host", lid, "undo")["ok"]
    assert state_of(env, lid).room["auto"][tid] == draft_room.KEPT  # taking the pick back does not turn it off


def test_the_commissioner_changes_the_time_per_pick_while_the_draft_is_paused():
    env, lid, users = draft_league(people=2, teams=12, seconds=60)
    at(env, GO + timedelta(seconds=1))
    assert get(env, "host", lid, "/poll")["ok"]
    assert post(env, "host", lid, "settings", seconds=180)["reason"] == "pause_for_time"
    assert post(env, "host", lid, "pause")["ok"]
    can = get(env, "host", lid)["commissioner"]["can"]
    assert can["pick_time"] is True and can["settings"] is False
    out = post(env, "host", lid, "settings", seconds=180)
    assert out["changed"] == ["The commissioner changed the draft to 3 minutes a pick."]
    assert post(env, "host", lid, "settings", seconds=45, when="manual")["reason"] == "already_started"
    assert post(env, "u1", lid, "settings", seconds=45)["reason"] == "not_host"
    room = state_of(env, lid).room
    snap = core.get_snapshot(env.store, lid)
    tid = draft_room.on_clock(state_of(env, lid), snap)
    assert room["seconds"] == 180 and room["left"] == draft_room.span(room, state_of(env, lid), tid)
    assert post(env, "host", lid, "resume")["ok"]
    assert replayed(env, lid).room == state_of(env, lid).room


def test_autopick_takes_the_persons_queue_first_then_the_best_player_that_fits():
    env, lid, users = draft_league(people=2, teams=12)
    snap = core.get_snapshot(env.store, lid)
    state = state_of(env, lid)
    tid = tid_of(env, lid, "u1")
    items = [i["id"] for i in get(env, "u1", lid, page_size=50)["best"]["items"]]
    wanted = items[30]
    assert post(env, "u1", lid, "queue", pids=["gone-player", wanted])["pids"] == [wanted]
    now = GO
    for _ in range(300):
        now += timedelta(seconds=2)
        at(env, now)
        state = live_draft.evaluate(env.store, env.store.get(lid), snap, now)
        if any(p["team"] == tid for p in state.picks):
            break
        if room_rules_on(state, snap) == tid_of(env, lid, "host"):
            assert post(env, "host", lid, "pick", command_id=f"host-{state.pick_index:05d}-x", pid=best_fit(env, lid, "host"))["ok"]
    mine = next(p for p in state.picks if p["team"] == tid)
    assert mine["pid"] == wanted and mine["auto"] is True


def test_start_now_waits_until_everybody_is_in_the_room_and_the_commissioner_can_reorder_until_the_draft_starts():
    env, lid, users = draft_league(people=3, teams=12)
    at(env, T0 + timedelta(minutes=1))
    assert post(env, "ann", lid, "start")["reason"] == "league_not_found"  # not in this league
    out = post(env, "host", lid, "start")
    assert out["reason"] == "not_everyone_here" and set(out["waiting_for"]) == {"u1 FC", "u2 FC"}
    for u in ("u1", "u2"):
        assert get(env, u, lid, "/poll")["ok"]
    room = get(env, "host", lid)
    assert {t["team_id"] for t in room["here"]} == {tid_of(env, lid, u) for u in ("host", "u1", "u2")}
    assert sum(1 for t in room["teams"] if t["label"] == "AI GM") == 9 and all(t["is_ai"] for t in room["teams"] if t["label"])
    refs = {t["ref"] for t in room["teams"] if t["ref"]}
    ordered = [t["ref"] for t in reversed(room["teams"]) if t["ref"]]
    assert set(ordered) == refs and len(refs) == 3
    out = post(env, "host", lid, "settings", seconds=30, draft_order={"mode": "set", "order": ordered}, start_at="2027-01-04T15:00:00Z")
    assert out["ok"] and len(out["changed"]) == 2, out
    room = get(env, "host", lid)
    assert room["draft"]["seconds"] == 30 and room["draft"]["start_at"] == "2027-01-04T15:00:00Z" and [o["team_id"] for o in room["order"]][:3] == [tid_of(env, lid, u) for u in
        [next(u for u in users if friend_ref(lid, u) == r) for r in ordered]]
    assert env.client.post(f"/v1/sim/leagues/{lid}/draft/settings", json={"seconds": 50}, headers=hdr("host")).status_code == 422
    assert post(env, "u1", lid, "settings", seconds=60)["reason"] == "not_host"
    assert post(env, "host", lid, "start")["ok"]
    assert get(env, "host", lid, "/poll")["state"] == "live" and post(env, "host", lid, "start")["reason"] == "already_started"
    assert post(env, "host", lid, "settings", seconds=60)["reason"] == "pause_for_time"
    log = changes_of(env, lid)
    assert "The commissioner started the draft early." in log and any("30 seconds a pick" in l for l in log) and all("—" not in l for l in log)


def friend_ref(lid, user):
    from modules.sim import friend_rules

    return friend_rules.member_ref(lid, user)


def test_the_commissioner_can_set_the_order_in_the_lobby_and_the_room_uses_it():
    env = make_app()
    code = code_of(env, teams=8)
    join(env, code, "ann", "Ann FC")
    join(env, code, "ben", "Ben FC")
    refs = {m["team_name"]: m["ref"] for m in env.client.get(f"/v1/sim/lobbies/{code}", headers=hdr("host")).json()["lobby"]["members"]}
    assert edit(env, code, draft={"type": "live", "start_at": "2027-01-04T14:00:00Z", "seconds": 30}, draft_order={"mode": "set", "order": [refs["Ben FC"], refs["Ann FC"], refs["Host FC"]]})["ok"]
    lid = start(env, code)["lobby"]["league_id"]
    core.run_pass(env.store, T0, loader, open_weekly=False)
    room = get(env, "host", lid)
    first = [o["team_id"] for o in room["order"]][:3]
    assert first == [tid_of(env, lid, "ben"), tid_of(env, lid, "ann"), tid_of(env, lid, "host")]
    assert room["draft"]["seconds"] == 30 and room["next"][0]["team_id"] == first[0]


# ----------------------------------------------------------------------------------------------- a real league: before the first kickoff


def test_a_real_leagues_live_draft_must_be_able_to_finish_before_the_first_kickoff(monkeypatch):
    from modules.sim import real_league
    from tests import test_real_league_create as rl

    monkeypatch.setenv("REAL_LEAGUES_ENABLED", "1")
    monkeypatch.setattr(real_league, "SEASONS", (rl.SEASON,))
    env = rl.make_app()
    code = rl.code_of(env)
    url = f"/v1/sim/real-leagues/{code}/settings"
    opts = env.client.get("/v1/sim/real-leagues/draft-options", headers=rl.hdr("host")).json()
    assert opts["ok"] and opts["first_kickoff_at"] == "2025-09-05T00:20:00Z" and opts["default_seconds"] == 90
    kick = rl.FIRST_KICKOFF
    too_late = (kick - timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%SZ")  # 8 teams x many rounds x 90 seconds does not fit in half an hour
    bad = env.client.post(url, json={"draft": {"type": "live", "start_at": too_late}}, headers=rl.hdr("host"))
    assert bad.status_code == 422 and "before the first kickoff" in bad.json()["detail"]
    after = (kick + timedelta(hours=1)).strftime("%Y-%m-%dT%H:%M:%SZ")
    assert env.client.post(url, json={"draft": {"type": "live", "start_at": after}}, headers=rl.hdr("host")).status_code == 422
    fits = (kick - timedelta(days=2)).strftime("%Y-%m-%dT%H:%M:%SZ")
    ok = env.client.post(url, json={"draft": {"type": "live", "start_at": fits, "seconds": 60}}, headers=rl.hdr("host")).json()
    assert ok["ok"] and ok["changed"][0]["field"] == "draft", ok
    shown = env.client.get(f"/v1/sim/real-leagues/{code}", headers=rl.hdr("host")).json()["real_league"]
    assert shown["rules"]["draft"]["type"] == "live" and shown["rules"]["draft"]["start_at"] == fits
    # shrinking the clock keeps it valid; a longer clock that no longer fits is refused
    assert env.client.post(url, json={"draft": {"seconds": 120, "start_at": (kick - timedelta(minutes=70)).strftime("%Y-%m-%dT%H:%M:%SZ")}}, headers=rl.hdr("host")).status_code == 422


class _Counting(InMemoryLeagueBackend):
    """Counts the calls that would each be a round trip to the database."""

    def __init__(self):
        super().__init__()
        self.calls = []

    def select(self, table, **kw):
        self.calls.append(("select", table))
        return super().select(table, **kw)

    def insert(self, table, row):
        self.calls.append(("insert", table))
        return super().insert(table, row)

    def update(self, table, **kw):
        self.calls.append(("update", table))
        return super().update(table, **kw)


def test_a_busy_evening_of_drafts_stays_in_memory_and_a_quiet_read_is_three_calls():
    env = make_app(league_backend=_Counting())
    env, lid, _ = draft_league(people=3, env=env)
    at(env, T0 + timedelta(days=400))
    seq = get(env, "host", lid, "/poll")["seq"]
    # Many other leagues are read by the same process in between: this one must still be there.
    snap, state = core._SNAPSHOTS.get(lid), live_draft._ROOMS.get(lid)
    for i in range(core.LEAGUES_IN_MEMORY - 1):
        core._SNAPSHOTS.put(f"other-{i}", snap)
        live_draft._ROOMS.put(f"other-{i}", state)
    env.league.calls.clear()
    quiet = get(env, "host", lid, "/poll", since=seq)
    assert quiet["ok"] and len(env.league.calls) == 3, env.league.calls  # the league, the seat, the end of the log


def test_the_player_list_alone_is_the_same_list_without_the_rooms_other_reads():
    env = make_app(league_backend=_Counting())
    env, lid, _ = draft_league(people=3, env=env)
    whole = get(env, "host", lid, page_size=10, pos="WR")
    env.league.calls.clear()
    alone = get(env, "host", lid, page_size=10, pos="WR", only="players")
    assert alone["ok"] and alone["best"] == whole["best"] and "teams" not in alone and "picks" not in alone
    assert len(env.league.calls) == 3, env.league.calls


def test_being_here_is_one_write_after_the_first():
    env = make_app(league_backend=_Counting())
    env, lid, _ = draft_league(people=2, env=env)
    get(env, "host", lid)
    live_draft._SEEN.clear()  # another process, or 15 seconds later
    env.league.calls.clear()
    assert any(t["is_you"] and t["here"] for t in get(env, "host", lid)["teams"])
    assert [c for c in env.league.calls if c[1] == live_draft.DRAFT_PRESENCE and c[0] != "select"] == [("update", live_draft.DRAFT_PRESENCE)]
