"""Commissioner tools for friend leagues: rules before the draft, the clock, members and seats, privacy, races with the league timer."""

from __future__ import annotations

import hashlib
import json
import threading
from datetime import datetime, timedelta, timezone

import pytest

from modules.sim import friend_clock as clock
from modules.sim import friend_commissioner as fc
from modules.sim import friend_league, league_views, league_worker
from modules.sim import friend_rules
from modules.sim import league_core as core
from modules.sim.game_state import GameState, fold
from modules.sim.inputs import PlayerPool
from modules.sim.league_store import CHANGES, EPOCH, InMemoryLeagueBackend, LeagueStore, iso, parse_time
from tests.test_sim_friend_leagues import (
    BYES, FORBIDDEN_KEYS, ROWS, T0, code_of, create, edit, hdr, join, keys_of, leave, loader, make_app, run_pass, start, started, state_of, tid_of, view,
)

H = timedelta(hours=1)


def post(env, user, lid, path, **body):
    return env.client.post(f"/v1/sim/leagues/{lid}/commissioner/{path}", json=body, headers=hdr(user)).json()


def home(env, lid, user="host"):
    return env.client.get(f"/v1/sim/leagues/{lid}", headers=hdr(user)).json()


def log(env, lid, user="host"):
    return [c["summary"] for c in home(env, lid, user)["friend"]["changes"]]


def due(env, lid):
    return parse_time(env.store.get(lid)["next_due_at"])


def cmd(env, user, lid, kind="check_in", **extra):
    week = state_of(env, lid).week
    return env.client.post(f"/v1/sim/leagues/{lid}/commands", json={"kind": kind, "command_id": f"c{abs(hash((user, kind, str(extra), env.clock[0]))):x}"[:30].ljust(8, "0"),
                                                                     "expected_week": week, **extra}, headers=hdr(user)).json()


def no_dashes(text):
    return "\u2014" not in text and "\u2013" not in text


def play_out(env, lid, limit=40):
    """Run the league timer at every due time until the season is over. Returns the ticks played."""

    n = 0
    while env.store.get(lid)["status"] == "playing" and n < limit:
        due = parse_time(env.store.get(lid)["next_due_at"])
        env.clock[0] = due
        got = run_pass(env, due)
        assert got["errors"] == [], got
        n += 1
    return n


@pytest.mark.parametrize("teams,count", [(t, c) for t, cs in friend_rules.PLAYOFF_CHOICES.items() for c in cs])
def test_every_offered_playoff_field_plays_through_to_a_champion(teams, count):
    env = make_app()
    code = create(env, week_hours=24, teams=teams)["lobby"]["code"]
    join(env, code)
    assert edit(env, code, playoff_teams=count)["ok"]
    out = start(env, code)
    lid = out["lobby"]["league_id"]
    run_pass(env, T0)
    snap = core.get_snapshot(env.store, lid)
    assert snap.settings.playoff_teams == count
    assert env.store.get(lid)["season_days"] == snap.settings.total_weeks == friend_rules.season_weeks(teams, count)
    assert play_out(env, lid) == snap.settings.total_weeks
    state = state_of(env, lid)
    assert state.status == "complete" and state.champion
    assert len(state.playoff["seeds"]) == count


# ------------------------------------------------------------------ rules before the draft


def refs_of(env, code, user="host"):
    return {m["team_name"]: m["ref"] for m in view(env, code, user)["lobby"]["members"]}


def test_playoff_field_and_draft_order_are_set_in_the_lobby_and_fixed_at_the_draft():
    env = make_app()
    code = code_of(env, teams=8)
    join(env, code, "ann", "Ann FC")
    join(env, code, "ben", "Ben FC")
    lob = view(env, code)["lobby"]
    assert lob["rules"]["playoff_teams"]["current"] == 4 and lob["rules"]["draft_order"]["current"] == "lot"
    assert [c["id"] for c in lob["rules"]["playoff_teams"]["choices"]] == [4, 6] and lob["rules"]["playoff_teams"]["editable"] is True
    assert view(env, code, "ann")["lobby"]["rules"]["playoff_teams"]["editable"] is False
    refs = refs_of(env, code)
    assert len(set(refs.values())) == 3 and "user" not in json.dumps(refs)
    out = edit(env, code, playoff_teams=6, draft_order={"mode": "set", "order": [refs["Ben FC"], refs["Host FC"], refs["Ann FC"]]})
    assert out["ok"] and {c["field"] for c in out["changed"]} == {"playoff_teams", "draft_order"}, out
    assert out["lobby"]["season_weeks"] == 17 and out["lobby"]["rules"]["draft_order"]["order"][0] == refs["Ben FC"]
    assert edit(env, code, playoff_teams=6)["changed"] == []
    for bad in ({"playoff_teams": 5}, {"playoff_teams": 8}, {"playoff_teams": True}, {"draft_order": {"mode": "random"}},
                {"draft_order": {"mode": "set", "order": [refs["Ann FC"]]}}, {"draft_order": {"mode": "set", "order": [refs["Ann FC"], refs["Ann FC"], refs["Ben FC"]]}}):
        assert env.client.post(f"/v1/sim/lobbies/{code}/settings", json=bad, headers=hdr("host")).status_code == 422, bad
    line = view(env, code, "ann")["lobby"]["changes"][-1]["summary"]
    assert line.startswith("The commissioner changed Playoff teams from 4 teams to 6 teams; Draft order from Drawn by lot") and no_dashes(line)
    out = start(env, code)
    lid = out["lobby"]["league_id"]
    run_pass(env, T0)
    snap = core.get_snapshot(env.store, lid)
    assert snap.settings.playoff_teams == 6 and env.store.get(lid)["season_days"] == snap.settings.total_weeks == 17
    # Changed with the crest slots: a team id is now the person's crest slot (host 1, ann 2, ben 3: the order they joined), so the colour they had in
    # the lobby is the one they keep. What the commissioner set is the DRAFT position, which is the team's draft_slot: first pick first.
    assert [tid_of(env, lid, u) for u in ("ben", "host", "ann")] == ["3", "1", "2"]
    assert [snap.team(tid_of(env, lid, u)).draft_slot for u in ("ben", "host", "ann")] == [1, 2, 3]
    assert edit(env, code, playoff_teams=4)["reason"] == "lobby_started"
    rules = home(env, lid)["friend"]["rules"]
    assert rules["playoff_teams"] == {"current": 6, "text": "6 teams", "locked": True} and rules["draft_order"]["locked"] is True
    locked = home(env, lid)["friend"]["commissioner"]["locked"]
    assert locked["scoring_and_lineup"]["locked"] and locked["playoff_teams"]["locked"] and locked["draft_order"]["locked"]


def test_a_draft_order_left_by_lot_is_the_same_as_before_and_a_late_joiner_goes_behind_a_set_order():
    env = make_app()
    code = code_of(env, teams=8)
    join(env, code, "ann", "Ann FC")
    refs = refs_of(env, code)
    assert edit(env, code, draft_order={"mode": "set", "order": [refs["Ann FC"], refs["Host FC"]]})["ok"]
    join(env, code, "ben", "Ben FC")  # joined after the order was set: not on the list
    lid = start(env, code)["lobby"]["league_id"]
    run_pass(env, T0)
    # Changed with the crest slots (see the test above): team ids are the join-order slots, the set order is the draft slot.
    snap = core.get_snapshot(env.store, lid)
    assert [tid_of(env, lid, u) for u in ("ann", "host", "ben")] == ["2", "1", "3"]
    assert [snap.team(tid_of(env, lid, u)).draft_slot for u in ("ann", "host", "ben")] == [1, 2, 3]
    env2 = make_app()
    code2 = code_of(env2, teams=8)
    join(env2, code2, "ann", "Ann FC")
    join(env2, code2, "ben", "Ben FC")
    assert edit(env2, code2, draft_order={"mode": "lot"})["changed"] == []
    # Changed with the crest slots: a lobby that never set a rule stores only its crest slots, nothing of the rules themselves.
    assert set(env2.lobby.tables["sim_lobbies"][0]["rules"]) == {"crest"}
    lid2 = start(env2, code2)["lobby"]["league_id"]
    run_pass(env2, T0)
    assert set(env2.store.get(lid2)["rules"]) == {"crest"}  # changed with the crest slots: the league carries only its slots, so its rules are the defaults


def test_changing_the_team_count_keeps_a_playoff_field_that_still_fits_and_resets_one_that_does_not():
    env = make_app()
    code = code_of(env, teams=12)
    join(env, code)
    assert edit(env, code, playoff_teams=8)["ok"]
    out = edit(env, code, teams=10)
    assert out["lobby"]["rules"]["playoff_teams"]["current"] == 8 and not any(c["field"] == "playoff_teams" for c in out["changed"])
    out = edit(env, code, teams=8)
    assert out["lobby"]["rules"]["playoff_teams"]["current"] == 4 and [c["field"] for c in out["changed"]] == ["teams", "playoff_teams"]


# -------------------------------------------------------------- ranked leagues do not change

RANKED_GOLDEN = "30392be3366f731f73b2d385c9b91ff4bb1ae3d8bd66e454c4afa0f3e0eabf7b"


def test_a_ranked_league_draws_digests_and_answers_are_exactly_what_they_were_before_the_commissioner_tools(monkeypatch):
    """The whole season of a ranked league (seats, every tick digest, every league page, a command answer, the list summary), hashed. The golden
    was produced by the same scenario run on the code from before this change (git archive of its parent), not by this code. It is about the
    commissioner tools, not the player model, so it keeps the model it was produced with (player-model-8); the newest model's outputs are pinned by
    tests/test_sim_game_model_versions.py and tests/test_sim_teammates_backups_kickers.py."""

    from modules.sim import game_scoring
    monkeypatch.setattr(game_scoring, "_load_real", lambda: game_scoring._load_module("player-model-8"))

    lid = "11111111-1111-4111-8111-111111111111"
    store = LeagueStore(InMemoryLeagueBackend())
    t0 = datetime(2027, 1, 4, tzinfo=timezone.utc)
    starts = t0 + timedelta(days=6, hours=1)
    store.create_league({"id": lid, "slot_key": "public-ranked-2027-01-04", "name": "Ranked Jan 4", "variant": "public", "ranked": True, "status": "open",
                         "cadence_hours": 24, "teams": 12, "season_days": 17, "opens_at": iso(t0), "starts_at": iso(starts), "next_due_at": iso(starts),
                         "locked_until": EPOCH, "tick_no": 0, "current_week": 0, "seed": 4242, "created_at": iso(t0)})
    for i in range(5):
        core.join_league(store, lid, f"u{i}", f"Team {i}", t0 + timedelta(hours=i))
    out = {"ticks": [], "answers": []}
    for n in range(25):
        row = store.get(lid)
        if row["status"] == "complete":
            break
        now = parse_time(row["next_due_at"])
        res = core.run_pass(store, now, loader, open_weekly=False)
        assert not res["errors"], res
        row = store.get(lid)
        out["ticks"].append([row["status"], row["tick_no"], row["next_due_at"], row.get("current_week")])
        if row["status"] == "playing" and n >= 1:
            snap = core.get_snapshot(store, lid)
            state = store.load_state(lid, snap)
            home_view = league_views.home(row, store.members([lid])[lid], "u0", snap, state)
            out["answers"].append(hashlib.sha256(json.dumps(home_view, sort_keys=True, default=str).encode()).hexdigest()[:16])
            if n == 2:
                out["cmd"] = core.run_command(store, lid, "u0", {"kind": "check_in", "command_id": "abcdefgh12", "expected_week": state.week}, now - timedelta(hours=3))
    out["digests"] = [t["digest"] for t in store.ticks(lid)]
    out["summary"] = league_views.summary(store.get(lid), store.members([lid])[lid], "u0")
    # The summary's team_id (the crest's seat, 2027-01) was added after the golden was made: checked here and taken out before hashing.
    mine = next(m for m in store.members([lid])[lid] if m["user_id"] == "u0")
    assert out["summary"].pop("team_id") == str(mine["tid"])
    assert hashlib.sha256(json.dumps(out, sort_keys=True, default=str).encode()).hexdigest() == RANKED_GOLDEN
    row = store.get(lid)
    assert row["paused_at"] is None and row["game_time"] is None and row["open_seats"] == [] and row["rules"] is None and row["host_rev"] == 0
    assert "paused" not in out["summary"] and "kind" not in out["summary"]


def test_the_ranked_routes_refuse_every_commissioner_tool_as_not_found():
    env = make_app()
    env.store.create_league({"id": "22222222-2222-4222-8222-222222222222", "name": "Ranked", "variant": "public", "ranked": True, "status": "playing",
                            "cadence_hours": 24, "teams": 12, "season_days": 17, "opens_at": iso(T0), "starts_at": iso(T0), "next_due_at": iso(T0 + 24 * H),
                            "locked_until": EPOCH, "tick_no": 0, "current_week": 1, "seed": 1, "created_at": iso(T0)})
    env.store.add_member({"league_id": "22222222-2222-4222-8222-222222222222", "user_id": "host", "team_name": "T", "tid": "1", "status": "active",
                          "draft_queue": [], "name_review": "none", "joined_at": iso(T0)})
    for path, body in (("rename", {"name": "X"}), ("pause", {}), ("week-length", {"week_hours": 48}), ("teams/1/remove", {})):
        out = post(env, "host", "22222222-2222-4222-8222-222222222222", path, **body)
        assert out["reason"] == "league_not_found", (path, out)


# ---------------------------------------------------------------------- the clock


def test_nobody_but_the_commissioner_can_use_a_tool_and_a_stranger_cannot_tell_the_league_exists():
    env, code, lid = started()
    for path, body in (("rename", {"name": "X"}), ("pause", {}), ("resume", {}), ("week-length", {"week_hours": 72}), ("game-time", {"game_hour": 3}),
                       ("extend", {"hours": 24, "expected_next_due_at": "x"}), ("teams/1/remove", {}), ("teams/1/open", {}), ("teams/1/make-commissioner", {})):
        assert post(env, "ann", lid, path, **body)["reason"] == "not_host", path
        stranger = post(env, "nobody", lid, path, **body)
        assert stranger["reason"] == "league_not_found" and stranger["message"] == "That league was not found.", path
    missing = post(env, "nobody", "00000000-0000-4000-8000-000000000000", "pause")
    assert missing == post(env, "nobody", lid, "pause") and env.store.get(lid)["host_rev"] == 0


def test_the_week_length_moves_the_next_game_by_the_difference_and_is_logged_for_everyone():
    env, code, lid = started()
    d0 = due(env, lid)
    assert d0 == T0 + 48 * H
    out = post(env, "host", lid, "week-length", week_hours=72)
    assert out["ok"] and out["changed"] and out["moved"] and parse_time(out["next_due_at"]) == d0 + 24 * H and out["note"] == ""
    row = env.store.get(lid)
    assert row["cadence_hours"] == 72 and due(env, lid) == d0 + 24 * H and row["host_rev"] == 1
    assert post(env, "host", lid, "week-length", week_hours=72)["changed"] is False and env.store.get(lid)["host_rev"] == 1  # a repeat changes nothing
    for who in ("host", "ann", "ben"):
        assert log(env, lid, who)[-1] == "The commissioner changed the week length from 48 hours (Standard) to 72 hours (Slow)."
    assert home(env, lid, "ann")["league"]["cadence_hours"] == 72 and home(env, lid, "ann")["league"]["week_label"] == "Slow"
    for bad in (0, 36, True, "48", None):
        assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/week-length", json={"week_hours": bad}, headers=hdr("host")).status_code == 422
    # and the following game uses it
    env.clock[0] = due(env, lid)
    assert run_pass(env, env.clock[0])["ticked"][0]["result"] == "ran"
    assert due(env, lid) == d0 + 24 * H + 72 * H


def test_a_shorter_week_never_moves_a_game_earlier_than_members_were_told_without_a_days_notice():
    env, code, lid = started()
    d0 = due(env, lid)
    out = post(env, "host", lid, "week-length", week_hours=24)  # 36 hours from now at T0: the game moves 24 hours earlier, still a day away
    assert out["moved"] and parse_time(out["next_due_at"]) == d0 - 24 * H
    env, code, lid = started()
    env.clock[0] = T0 + 25 * H  # the game is 23 hours away: moving it earlier would be less than a day's notice
    out = post(env, "host", lid, "week-length", week_hours=24)
    assert out["changed"] and not out["moved"] and parse_time(out["next_due_at"]) == d0 and "24 hours' notice" in out["note"] and no_dashes(out["note"])
    assert env.store.get(lid)["cadence_hours"] == 24
    assert log(env, lid)[-1].endswith(out["note"])
    env.clock[0] = d0
    run_pass(env, d0)
    assert due(env, lid) == d0 + 24 * H  # the new length starts with the game after


def test_a_game_inside_its_cutoff_does_not_move_and_the_change_applies_after_it():
    env, code, lid = started()
    d0 = due(env, lid)
    env.clock[0] = d0 - timedelta(minutes=2)
    out = post(env, "host", lid, "week-length", week_hours=72)
    assert out["changed"] and not out["moved"] and parse_time(out["next_due_at"]) == d0
    assert post(env, "host", lid, "extend", hours=24, expected_next_due_at=iso(d0))["reason"] == "too_late"
    out = post(env, "host", lid, "game-time", game_hour=20)
    assert out["changed"] and not out["moved"] and due(env, lid) == d0
    env.clock[0] = d0
    run_pass(env, d0)
    assert due(env, lid) == (d0 + 72 * H).replace(hour=20)  # a week length and a game time, both from the game after


def test_the_game_time_moves_the_next_game_to_the_new_hour_and_never_earlier_than_told_without_a_days_notice():
    env, code, lid = started()
    d0 = due(env, lid)
    assert home(env, lid)["league"]["game_time_utc"] == "12:00"
    out = post(env, "host", lid, "game-time", game_hour=20)
    assert out["moved"] and parse_time(out["next_due_at"]) == d0.replace(hour=20) and home(env, lid)["league"]["game_time_utc"] == "20:00"
    assert log(env, lid)[-1] == "The commissioner moved game time from 12:00 to 20:00 UTC."
    out = post(env, "host", lid, "game-time", game_hour=6)  # earlier on the same day, but a day and a half away: allowed
    assert parse_time(out["next_due_at"]) == d0.replace(hour=6)
    env.clock[0] = d0 - 10 * H  # now 02:00 on game day: 06:00 is 4 hours away, so the game goes to 06:00 the next day (later, never earlier)
    out = post(env, "host", lid, "game-time", game_hour=5)
    assert out["moved"] and parse_time(out["next_due_at"]) == (d0 + 24 * H).replace(hour=5) and "24 hours' notice" in out["note"]
    for bad in (24, -1, True, "5", 5.5):
        assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/game-time", json={"game_hour": bad}, headers=hdr("host")).status_code == 422
    # the league keeps playing at that hour
    env.clock[0] = due(env, lid)
    run_pass(env, env.clock[0])
    assert due(env, lid).hour == 5


def test_everyone_gets_more_time_a_day_or_two_at_a_time_and_only_for_the_game_they_are_looking_at():
    env, code, lid = started()
    d0 = due(env, lid)
    body = {"hours": 24, "expected_next_due_at": iso(d0)}
    out = post(env, "host", lid, "extend", **body)
    assert out["ok"] and parse_time(out["next_due_at"]) == d0 + 24 * H and out["extended_hours"] == 24
    assert post(env, "host", lid, "extend", **body)["reason"] == "stale"  # a double tap, or a second device, cannot push the game twice
    assert due(env, lid) == d0 + 24 * H
    assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/extend", json={"hours": 24}, headers=hdr("host")).status_code == 422
    assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/extend", json={"hours": 12, "expected_next_due_at": "x"}, headers=hdr("host")).status_code == 422
    assert post(env, "host", lid, "extend", hours=48, expected_next_due_at=iso(d0 + 24 * H))["reason"] == "limit_reached"  # 72 hours in all is too much
    assert post(env, "host", lid, "extend", hours=24, expected_next_due_at=iso(d0 + 24 * H))["extended_hours"] == 48
    assert post(env, "host", lid, "extend", hours=24, expected_next_due_at=iso(d0 + 48 * H))["reason"] == "limit_reached"
    assert log(env, lid)[-1] == "The commissioner gave everyone 24 more hours before the next game."
    tool = home(env, lid)["friend"]["commissioner"]["tools"]["extend"]
    assert tool["available"] is False and tool["reason"] == "limit_reached" and tool["message"]
    env.clock[0] = due(env, lid)
    run_pass(env, env.clock[0])
    assert env.store.get(lid)["extended_hours"] == 0  # a push back belongs to the game it was for
    assert home(env, lid)["friend"]["commissioner"]["tools"]["extend"]["available"] is True


def test_a_pause_freezes_the_clock_exactly_and_resuming_gives_back_exactly_what_was_left():
    env, code, lid = started()
    d0 = due(env, lid)
    env.clock[0] = T0 + 10 * H
    out = post(env, "host", lid, "pause")
    assert out["ok"] and out["changed"] and out["paused"] and out["resumes_by"] == iso(env.clock[0] + timedelta(hours=168))
    row = env.store.get(lid)
    assert row["next_due_at"] is None and row["paused_at"] == iso(env.clock[0]) and row["pause_remaining_s"] == int((d0 - env.clock[0]).total_seconds())
    assert post(env, "host", lid, "pause")["changed"] is False and env.store.get(lid)["host_rev"] == row["host_rev"]
    assert log(env, lid)[-1] == "The commissioner paused the league. It starts again by itself after 7 days."
    page = home(env, lid, "ann")
    assert page["league"]["paused"] is True and page["league"]["next_due_at"] is None and page["league"]["commands_close_at"] is None
    assert page["friend"]["commissioner"]["pause"]["paused"] and page["friend"]["commissioner"]["pause"]["remaining_seconds"] == 38 * 3600
    # the clock does not move, whatever the time: no game, no tick
    for days in (3, 6):
        assert run_pass(env, d0 + timedelta(days=days)) ["ticked"] == []
    assert state_of(env, lid).week == 1
    for path, body in (("week-length", {"week_hours": 72}), ("game-time", {"game_hour": 3}), ("extend", {"hours": 24, "expected_next_due_at": iso(d0)})):
        assert post(env, "host", lid, path, **body)["reason"] == "paused", path
    assert cmd(env, "ann", lid)["ok"]  # members can still set lineups and claims while the clock is stopped
    env.clock[0] = T0 + 130 * H
    out = post(env, "host", lid, "resume")
    assert out["ok"] and parse_time(out["next_due_at"]) == env.clock[0] + 38 * H
    assert due(env, lid) == env.clock[0] + 38 * H and env.store.get(lid)["paused_at"] is None
    assert log(env, lid)[-1] == "The commissioner started the league again." and post(env, "host", lid, "resume")["reason"] == "not_paused"
    assert home(env, lid, "ann")["league"]["paused"] is False
    run_pass(env, due(env, lid))
    assert state_of(env, lid).week == 2


def test_a_pause_ends_by_itself_after_a_week_so_a_vanished_host_cannot_strand_the_league():
    env, code, lid = started()
    env.clock[0] = T0 + 10 * H
    post(env, "host", lid, "pause")
    paused_at = env.clock[0]
    env.league  # the worker, as the server runs it
    env_vars = {"SIM_FRIEND_SHARED_ENABLED": "1"}
    just_before = paused_at + timedelta(hours=167, minutes=59)
    assert league_worker.main(environ=env_vars, store=env.store, pool_loader=loader, now=lambda: just_before) == 0
    assert env.store.get(lid)["paused_at"] is not None
    after = paused_at + timedelta(hours=168)
    import io
    buf = io.StringIO()
    assert league_worker.main(environ=env_vars, store=env.store, pool_loader=loader, now=lambda: after, out=buf) == 0
    assert json.loads(buf.getvalue())["pauses_ended"] == 1
    row = env.store.get(lid)
    assert row["paused_at"] is None and parse_time(row["next_due_at"]) == after + 38 * H
    assert log(env, lid)[-1] == "The pause ended by itself after 7 days." and no_dashes(log(env, lid)[-1])
    assert league_worker.main(environ=env_vars, store=env.store, pool_loader=loader, now=lambda: after, out=io.StringIO()) == 0
    assert len([s for s in log(env, lid) if "ended by itself" in s]) == 1  # two timers at once resume it once


def test_pause_and_a_game_at_the_same_moment_one_wins_and_the_league_is_never_left_in_between():
    env, code, lid = started()
    d0 = due(env, lid)
    env.clock[0] = d0
    leased = env.store.claim_due(d0, 120)  # the timer has the league and is about to play the week
    assert [r["id"] for r in leased] == [lid]
    out = post(env, "host", lid, "pause")
    assert out["reason"] == "busy" and out["message"] == "A game is being played right now. Try again in a minute."
    assert env.store.get(lid)["paused_at"] is None
    for path, body in (("week-length", {"week_hours": 72}), ("game-time", {"game_hour": 3})):
        assert post(env, "host", lid, path, **body)["reason"] in ("busy", "too_late"), path
    assert core.run_tick(env.store, leased[0], d0) == "ran"
    assert post(env, "host", lid, "pause")["ok"] and state_of(env, lid).week == 2


def test_a_pause_that_lands_while_a_week_is_being_played_keeps_the_clock_still_after_it(monkeypatch):
    """The timer's lease lapsed mid-week (a slow tick), so the pause is allowed; the week still plays once and the next game stays frozen."""

    env, code, lid = started()
    d0 = due(env, lid)
    env.clock[0] = d0
    real = core.run_week
    calls = []

    def week_with_a_pause(*a, **kw):
        if not calls:
            calls.append(1)
            env.store.set_league(lid, {"locked_until": EPOCH})  # the lease lapsed while the week was being played
            env.clock[0] = d0 + timedelta(minutes=3)
            assert post(env, "host", lid, "pause")["ok"]
        return real(*a, **kw)

    monkeypatch.setattr(core, "run_week", week_with_a_pause)
    got = run_pass(env, d0)
    assert got["errors"] == [] and got["ticked"][0]["result"] == "ran"
    row = env.store.get(lid)
    assert row["tick_no"] == 1 and row["paused_at"] == iso(d0 + timedelta(minutes=3)) and row["next_due_at"] is None
    assert row["pause_remaining_s"] == 48 * 3600 - 180  # the next game was 48 hours after this one; 3 minutes of it had gone
    assert state_of(env, lid).week == 2
    assert env.store.ticks(lid)[0]["tick_no"] == 1 and len(env.store.ticks(lid)) == 1


def test_a_week_length_change_that_lands_while_a_week_is_being_played_is_used_for_the_game_after_it(monkeypatch):
    env, code, lid = started()
    d0 = due(env, lid)
    env.clock[0] = d0
    real = core.run_week
    done = []

    def week_with_a_change(*a, **kw):
        if not done:
            done.append(1)
            env.store.set_league(lid, {"locked_until": EPOCH})
            assert post(env, "host", lid, "week-length", week_hours=72)["ok"]
        return real(*a, **kw)

    monkeypatch.setattr(core, "run_week", week_with_a_change)
    assert run_pass(env, d0)["ticked"][0]["result"] == "ran"
    assert env.store.get(lid)["cadence_hours"] == 72 and due(env, lid) == d0 + 72 * H and env.store.get(lid)["tick_no"] == 1


def test_a_late_tick_that_loses_to_a_commissioner_change_writes_nothing_and_leaves_the_lease_to_lapse():
    env, code, lid = started()
    d0 = due(env, lid)
    late = d0 + timedelta(minutes=30)
    leased = env.store.claim_due(late, 120)[0]
    env.store.set_league(lid, {"host_rev": 5})  # a commissioner write landed after the timer read the row
    before = env.store.get(lid)
    assert core.run_tick(env.store, leased, late) == "busy"
    assert env.store.get(lid)["next_due_at"] == before["next_due_at"]


def test_the_tools_say_what_works_now_and_why_not():
    env, code, lid = started()
    tools = home(env, lid)["friend"]["commissioner"]["tools"]
    assert set(tools) == {"rename", "week_length", "game_time", "extend", "pause", "resume", "remove_member", "hand_to_ai", "open_seat", "close_seat",
                          "invite_back", "transfer", "rules"}
    assert tools["pause"]["available"] and tools["resume"] == {"available": False, "reason": "not_paused", "message": "The league is not paused."}
    assert tools["week_length"]["choices"] == [{"hours": 24, "label": "Fast"}, {"hours": 48, "label": "Standard"}, {"hours": 72, "label": "Slow"}]
    assert tools["week_length"]["current"] == 48 and tools["game_time"]["current"] == "12:00" and len(tools["game_time"]["choices"]) == 24
    assert tools["extend"]["choices"] == [24, 48] and tools["close_seat"]["reason"] == "seat_not_found" and len(tools["remove_member"]["teams"]) == 2
    assert tools["open_seat"]["available"] and len(tools["open_seat"]["teams"]) == 5  # eight teams, three of them people
    for t in tools.values():
        assert no_dashes(t["message"])
    assert home(env, lid, "ann")["friend"]["commissioner"]["tools"] is None and home(env, lid, "ann")["friend"]["commissioner"]["is_commissioner"] is False
    post(env, "host", lid, "pause")
    tools = home(env, lid)["friend"]["commissioner"]["tools"]
    assert tools["pause"]["reason"] == "paused" and tools["resume"]["available"] and tools["week_length"]["reason"] == "paused"
    env.clock[0] = T0
    off = started()
    env2, _, lid2 = off
    env2.store.set_league(lid2, {"status": "complete", "next_due_at": None})
    done = home(env2, lid2)["friend"]["commissioner"]["tools"]
    assert done["pause"]["reason"] == "league_complete" and done["rename"]["available"] is True and done["remove_member"]["reason"] == "league_complete"
    assert post(env2, "host", lid2, "pause")["reason"] == "league_complete" and post(env2, "host", lid2, "rename", name="Done")["ok"]


def test_a_league_that_is_still_drafting_has_no_tools_yet():
    env = make_app()
    code = code_of(env)
    join(env, code)
    lid = start(env, code)["lobby"]["league_id"]
    assert env.store.get(lid)["status"] == "open"
    assert post(env, "host", lid, "pause")["reason"] == "not_started" and post(env, "host", lid, "teams/1/remove")["reason"] == "not_started"
    assert "commissioner" not in home(env, lid)["friend"]


# ------------------------------------------------------------- members and seats


def free_tid(env, lid):
    """A team no person runs (an AI GM has it from the start)."""

    held = {str(m["tid"]) for m in env.store.members([lid])[lid] if m.get("tid")}
    return next(t for t in core.get_snapshot(env.store, lid).tids if t not in held)


def seat_map(env, lid, user="host"):
    return {s["team_id"]: s for s in home(env, lid, user)["friend"]["commissioner"]["seats"]}


def test_removing_a_manager_hands_the_team_to_an_ai_gm_and_they_cannot_come_back_unless_invited():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    roster = list(state_of(env, lid).rosters[ann])
    out = post(env, "host", lid, f"teams/{ann}/remove")
    assert out["ok"] and out["barred"] and out["team_id"] == ann
    assert env.store.members([lid])[lid][1]["user_id"] == "ann" and env.store.members([lid])[lid][1]["status"] == "removed"
    state = state_of(env, lid)
    assert state.seats[ann]["mode"] == "autopilot" and list(state.rosters[ann]) == roster  # the team stays as it is
    assert home(env, lid, "ann")["reason"] == "removed_from_league"  # told plainly; every command still answers as if the league were gone
    assert cmd(env, "ann", lid)["reason"] == "removed_from_league"
    for who in ("host", "ben"):
        assert log(env, lid, who)[-1] == "The commissioner removed the manager of Ann FC. An AI GM runs it now."
    assert seat_map(env, lid)[ann]["state"] == "ai" and seat_map(env, lid)[ann]["ai_running"]
    assert post(env, "host", lid, f"teams/{ann}/remove")["reason"] == "seat_not_found"  # nobody left to remove: a second tap is harmless
    # they cannot take the seat even when it is open
    post(env, "host", lid, f"teams/{ann}/open")
    again = env.client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr("ann")).json()
    assert again["ok"] is False and again["reason"] == "removed_from_league" and "invite you back" in again["message"]
    assert tid_of(env, lid, "ben")  # the others are untouched
    assert env.store.member(lid, "ann") is None
    # the week plays with the AI GM on the team
    env.clock[0] = due(env, lid)
    assert run_pass(env, env.clock[0])["errors"] == []
    # invited again: they may take the open seat
    assert post(env, "host", lid, f"teams/{ann}/invite-back")["ok"]
    assert log(env, lid)[-1] == "The commissioner invited the old manager of Ann FC back and opened the seat."
    back = env.client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr("ann")).json()
    assert back["ok"] and tid_of(env, lid, "ann") == ann and state_of(env, lid).seats[ann]["mode"] == "human"


def test_the_commissioner_cannot_remove_themself_or_a_team_nobody_runs():
    env, code, lid = started()
    me = tid_of(env, lid, "host")
    out = post(env, "host", lid, f"teams/{me}/remove")
    assert out["reason"] == "cannot_remove_self" and "Hand the commissioner role to someone" in out["message"]
    assert post(env, "host", lid, f"teams/{free_tid(env, lid)}/remove")["reason"] == "seat_not_found"
    assert post(env, "host", lid, "teams/99/remove")["reason"] == "seat_not_found"
    assert env.store.member(lid, "host")["status"] == "active"


def test_handing_a_seat_to_an_ai_gm_does_not_bar_the_person_and_they_can_take_an_open_seat_later():
    env, code, lid = started()
    ben = tid_of(env, lid, "ben")
    assert post(env, "host", lid, f"teams/{ben}/hand-to-ai")["ok"]
    assert log(env, lid)[-1] == "The commissioner handed Ben FC to an AI GM." and state_of(env, lid).seats[ben]["mode"] == "autopilot"
    assert env.client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr("ben")).json()["reason"] == "no_open_seats"
    post(env, "host", lid, f"teams/{ben}/open")
    back = env.client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr("ben")).json()
    assert back["ok"] and tid_of(env, lid, "ben") == ben and state_of(env, lid).seats[ben]["mode"] == "human"


def test_a_new_person_joins_an_open_seat_with_the_code_and_takes_the_team_over_as_it_stands():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    env.clock[0] = due(env, lid)
    run_pass(env, env.clock[0])  # a week is played first, so the team has a record
    before = state_of(env, lid)
    roster, record = list(before.rosters[ann]), dict(before.stand[ann])
    assert env.client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": "Cal FC"}, headers=hdr("cal")).json()["reason"] == "no_open_seats"
    assert post(env, "host", lid, f"teams/{ann}/remove")["ok"]
    assert post(env, "host", lid, f"teams/{ann}/open")["ok"] and post(env, "host", lid, f"teams/{ann}/open")["changed"] is False
    assert log(env, lid)[-1] == "The commissioner opened Ann FC for a new manager."
    peek = env.client.get(f"/v1/sim/lobbies/{code}", headers=hdr("cal")).json()["lobby"]
    assert peek["seats_open"] == 1 and peek["open_seats"] == [{"team_id": ann, "crest_slot": int(ann), "team_name": "Ann FC"}] and peek["is_member"] is False and peek["league_id"] is None
    out = env.client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": "Whatever"}, headers=hdr("cal")).json()
    assert out["ok"] and out["lobby"]["is_member"] and out["lobby"]["league_id"] == lid and out["lobby"]["seats_open"] == 0
    after = state_of(env, lid)
    assert after.seats[ann]["mode"] == "human" and list(after.rosters[ann]) == roster and dict(after.stand[ann]) == record
    assert tid_of(env, lid, "cal") == ann and env.store.member(lid, "cal")["team_name"] == "Ann FC"  # the team as it stands, name included
    assert [m for m in env.store.members([lid])[lid] if m["user_id"] == "ann"][0]["tid"] is None  # the old manager no longer owns the team number
    snap = core.get_snapshot(env.store, lid)
    rebuilt = GameState(snap)
    fold(snap, env.store.load_events(lid, 0), rebuilt)
    assert rebuilt.digest() == after.digest()  # the takeover is in the log: the season replays the same
    page = home(env, lid, "cal")
    assert page["you"]["team_id"] == ann and page["you"]["mode"] == "human" and page["you"]["record"]["wins"] + page["you"]["record"]["losses"] + page["you"]["record"]["ties"] == 1
    assert cmd(env, "cal", lid)["ok"]
    assert seat_map(env, lid)[ann]["state"] == "person" and seat_map(env, lid, "cal")[ann]["is_you"] and not seat_map(env, lid)[ann]["is_you"]
    assert log(env, lid)[-1] == "A new manager took over Ann FC."
    assert lid in [l["id"] for l in env.client.get("/v1/sim/leagues/mine", headers=hdr("cal")).json()["leagues"]]
    assert code in [l["code"] for l in env.client.get("/v1/sim/lobbies/mine", headers=hdr("cal")).json()["lobbies"]]
    assert env.client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr("cal")).json()["reason"] == "already_joined"
    assert home(env, lid, "ann")["reason"] == "removed_from_league"  # a new manager has the team; the old one is out
    env.clock[0] = due(env, lid)
    assert run_pass(env, env.clock[0])["errors"] == [] and state_of(env, lid).week == 3


def test_a_seat_no_person_ever_held_can_be_opened_and_filled_and_a_chosen_seat_is_honoured():
    env, code, lid = started()
    snap = core.get_snapshot(env.store, lid)
    free = [t for t in snap.tids if t not in {tid_of(env, lid, u) for u in ("host", "ann", "ben")}]
    a, b = free[0], free[1]
    assert a not in state_of(env, lid).seats
    for t in (a, b):
        assert post(env, "host", lid, f"teams/{t}/open")["ok"]
    assert seat_map(env, lid)[a]["state"] == "open" and home(env, lid)["friend"]["commissioner"]["tools"]["close_seat"]["teams"] == [a, b]
    assert env.client.post(f"/v1/sim/lobbies/{code}/join", json={"seat": free[3]}, headers=hdr("cal")).json()["reason"] == "seat_taken"  # not an open seat
    out = env.client.post(f"/v1/sim/lobbies/{code}/join", json={"seat": b}, headers=hdr("cal")).json()
    assert out["ok"] and tid_of(env, lid, "cal") == b
    assert state_of(env, lid).seats[b]["mode"] == "human"
    out = env.client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr("dan")).json()
    assert out["ok"] and tid_of(env, lid, "dan") == a  # no choice: the lowest open seat
    assert post(env, "host", lid, f"teams/{a}/open")["reason"] == "person_in_seat"
    assert post(env, "host", lid, f"teams/{free[2]}/open")["ok"] and post(env, "host", lid, f"teams/{free[2]}/close")["ok"]
    assert log(env, lid)[-1] == f"The commissioner closed {snap.team(free[2]).name}. An AI GM keeps it."
    assert env.client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr("eve")).json()["reason"] == "no_open_seats"
    env.clock[0] = due(env, lid)
    assert run_pass(env, env.clock[0])["errors"] == []


def test_two_people_racing_for_one_open_seat_cannot_both_get_it():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    post(env, "host", lid, f"teams/{ann}/remove")
    post(env, "host", lid, f"teams/{ann}/open")
    row = env.lobby.tables["sim_lobbies"][0]
    results, gate = {}, threading.Barrier(2)

    def go(user):
        gate.wait()
        results[user] = fc.take_open_seat(env.store, row, user, None, env.clock[0])

    threads = [threading.Thread(target=go, args=(u,)) for u in ("cal", "dan")]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert sorted(r["ok"] for r in results.values()) == [False, True], results
    loser = next(r for r in results.values() if not r["ok"])
    assert loser["reason"] in ("seat_taken", "no_open_seats")
    holders = [m for m in env.store.members([lid])[lid] if str(m.get("tid")) == ann and m["status"] == "active"]
    assert len(holders) == 1
    assert env.store.get(lid)["open_seats"] == [] and [e for e in state_of(env, lid).seats if e == ann]


def test_the_database_itself_refuses_a_second_active_holder_of_a_seat():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    twin = {"league_id": lid, "user_id": "intruder", "team_name": "X", "tid": ann, "status": "active", "draft_queue": [], "name_review": "none", "joined_at": iso(T0)}
    assert env.store.add_member(twin) is False  # the unique index on (league, team) for active seats
    assert env.store.add_member({**twin, "status": "left"}) is True  # somebody who left keeps a number without owning the seat
    assert env.store.set_member_if(lid, "intruder", {"status": "left"}, {"status": "active"}) is False


def test_a_seat_opened_while_a_replacement_joins_goes_to_the_replacement_and_never_to_two(monkeypatch):
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    post(env, "host", lid, f"teams/{ann}/remove")
    row = env.lobby.tables["sim_lobbies"][0]
    real = fc._set_open
    taken = []

    def open_then_somebody_joins(leagues, league_id, tid, *, add):
        out = real(leagues, league_id, tid, add=add)
        if add and not taken:
            taken.append(fc.take_open_seat(leagues, row, "cal", None, env.clock[0]))  # the seat is listed and a person takes it in the same instant
        return out

    monkeypatch.setattr(fc, "_set_open", open_then_somebody_joins)
    out = post(env, "host", lid, f"teams/{ann}/open")
    assert taken[0]["ok"] and out["reason"] == "seat_taken"
    assert tid_of(env, lid, "cal") == ann and env.store.get(lid)["open_seats"] == []  # no stale "open" flag is left on a seat with a person in it
    monkeypatch.undo()
    assert post(env, "host", lid, f"teams/{ann}/open")["reason"] == "person_in_seat"


def test_removing_a_manager_on_game_night_lands_before_or_after_the_week_never_halfway(monkeypatch):
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    d0 = due(env, lid)
    env.clock[0] = d0
    real = core.run_week
    fired = []

    def week_with_a_removal(*a, **kw):
        if not fired:
            fired.append(1)
            assert post(env, "host", lid, f"teams/{ann}/remove")["ok"]  # lands while the timer is about to play the week
        return real(*a, **kw)

    monkeypatch.setattr(core, "run_week", week_with_a_removal)
    got = run_pass(env, d0)
    assert got["errors"] == [] and got["ticked"][0]["result"] == "ran"
    state = state_of(env, lid)
    assert state.week == 2 and state.seats[ann]["mode"] == "autopilot" and env.store.get(lid)["tick_no"] == 1
    assert len(env.store.ticks(lid)) == 1 and env.store.member(lid, "ann") is None
    # the log alone rebuilds the same league: nothing hangs on the wall clock
    snap = core.get_snapshot(env.store, lid)
    rebuilt = GameState(snap)
    fold(snap, env.store.load_events(lid, 0), rebuilt)
    assert rebuilt.digest() == state.digest()


def test_removing_a_manager_who_leaves_at_the_same_moment_is_one_change(monkeypatch):
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    assert leave(env, code, "ann")["ok"]
    assert post(env, "host", lid, f"teams/{ann}/remove")["reason"] == "seat_not_found"  # already gone: no second line in the log
    assert not any("removed the manager" in s for s in log(env, lid))
    assert state_of(env, lid).seats[ann]["mode"] == "autopilot"


def test_the_commissioner_role_passes_to_an_active_manager_and_the_old_host_loses_the_tools():
    env, code, lid = started()
    ann, host = tid_of(env, lid, "ann"), tid_of(env, lid, "host")
    assert post(env, "host", lid, f"teams/{host}/make-commissioner")["reason"] == "cannot_transfer_self"
    assert post(env, "host", lid, f"teams/{free_tid(env, lid)}/make-commissioner")["reason"] == "not_active_member"
    out = post(env, "host", lid, f"teams/{ann}/make-commissioner")
    assert out["ok"] and out["is_host"] is False and env.store.get(lid)["host_user_id"] == "ann"
    assert [log(env, lid, w)[-1] for w in ("host", "ann", "ben")] == ["Ann FC is now the commissioner."] * 3
    assert post(env, "host", lid, "pause")["reason"] == "not_host" and post(env, "ann", lid, "pause")["ok"]
    assert home(env, lid, "ann")["friend"]["is_host"] is True and home(env, lid)["friend"]["is_host"] is False and home(env, lid)["friend"]["commissioner"]["tools"] is None
    assert post(env, "host", lid, f"teams/{ann}/make-commissioner")["reason"] == "not_host"  # two transfers: only the first wins


def test_a_transfer_and_the_old_host_leaving_at_the_same_moment_leave_one_active_host(monkeypatch):
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    real = friend_league.settle_host

    def transfer_lands_first(leagues, league, now, reason=friend_league.HOST_LEFT):
        # the host's own leave has marked them gone but not yet passed the role: their transfer arrives right then
        assert post(env, "host", lid, f"teams/{ann}/make-commissioner")["reason"] == "left_league"
        return real(leagues, league, now, reason)

    monkeypatch.setattr(friend_league, "settle_host", transfer_lands_first)
    assert leave(env, code, "host")["ok"]
    monkeypatch.undo()
    host = env.store.get(lid)["host_user_id"]
    assert host in ("ann", "ben") and env.store.member(lid, host)["status"] == "active"
    # and the other order: the transfer first, then the old host leaves
    env, code, lid = started()
    assert post(env, "host", lid, f"teams/{tid_of(env, lid, 'ben')}/make-commissioner")["ok"]
    assert leave(env, code, "host")["ok"] and env.store.get(lid)["host_user_id"] == "ben"


def test_renaming_the_league_uses_the_name_filter_and_updates_the_lobby_too():
    env, code, lid = started()
    out = post(env, "host", lid, "rename", name="  Gridiron   Gang ")
    assert out["ok"] and out["name"] == "Gridiron Gang" and env.store.get(lid)["name"] == "Gridiron Gang"
    assert env.lobby.tables["sim_lobbies"][0]["name"] == "Gridiron Gang" and view(env, code, "ann")["lobby"]["name"] == "Gridiron Gang"
    assert log(env, lid)[-1] == "The commissioner renamed the league from Sunday Scaries to Gridiron Gang." and post(env, "host", lid, "rename", name="Gridiron Gang")["changed"] is False
    for bad in ("", "   ", "x" * 31, "nigger"):
        assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/rename", json={"name": bad}, headers=hdr("host")).status_code == 422, bad
    assert env.store.get(lid)["name"] == "Gridiron Gang"


def test_a_commissioner_change_is_one_plain_line_every_member_reads_and_a_hidden_name_stays_hidden():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    post(env, "host", lid, f"teams/{ann}/remove")
    kinds = [r["kind"] for r in env.store.b.tables[CHANGES]]
    assert kinds == ["member_removed"]
    env.store.set_member(lid, "ann", {"name_review": "hidden"})  # reports hid her team name after the line was written
    assert log(env, lid, "ben")[-1] == "The commissioner removed the manager of A manager. An AI GM runs it now."
    row = env.store.b.tables[CHANGES][0]
    assert row["actor_user_id"] == "host" and "user" not in json.dumps(home(env, lid, "ben")["friend"]["changes"])
    for line in log(env, lid):
        assert no_dashes(line)


def test_every_answer_is_free_of_accounts_seeds_and_other_peoples_lineups():
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    post(env, "host", lid, f"teams/{ann}/remove")
    post(env, "host", lid, f"teams/{ann}/open")
    post(env, "host", lid, "pause")
    for who in ("host", "ben"):
        for obj in (home(env, lid, who), env.client.get(f"/v1/sim/lobbies/{code}", headers=hdr(who)).json(),
                    post(env, "host", lid, "pause"), post(env, "host", lid, "resume")):
            bad = set(keys_of(obj)) & (FORBIDDEN_KEYS | {"email", "user_ids", "host_rev", "seed"})
            assert not bad, bad
    page = json.dumps(home(env, lid, "ben")["friend"])
    for secret in ("\"ann\"", "\"ben\"", "\"host\"", "draft_queue"):
        assert secret not in page.replace('"host_team"', ""), secret


def test_everything_is_refused_with_the_flag_off_and_a_started_lobby_is_not_joinable_as_before():
    env, code, lid = started()
    env.friend[0] = False
    out = post(env, "host", lid, "pause")
    assert out["ok"] is False and out["reason"] == "friend_leagues_unavailable"
    assert env.store.get(lid)["paused_at"] is None
    assert env.client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr("cal")).json()["reason"] == "lobby_started"  # exactly as before the tools
    assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/rename", json={"name": "X"}, headers=hdr("ben")).json()["reason"] == "friend_leagues_unavailable"


def test_trades_between_people_are_not_faked_and_no_commissioner_tool_changes_the_waiver_rule():
    env, code, lid = started()
    tools = home(env, lid)["friend"]["commissioner"]
    assert not any("trade" in k or "waiver" in k for k in tools["tools"])
    assert tools["not_available"]["trades"]["available"] is False and "Trades between people are not open yet" in tools["not_available"]["trades"]["message"]
    assert "waivers" not in tools["not_available"]  # the waiver rule is chosen in the lobby now (tests/test_sim_friend_waivers.py)
    for path in ("trade-deadline", "trade-approval", "waivers", "playoff-teams", "draft-order", "settings"):
        assert env.client.post(f"/v1/sim/leagues/{lid}/commissioner/{path}", json={}, headers=hdr("host")).status_code in (404, 405), path
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    offer = env.client.post(f"/v1/sim/leagues/{lid}/commands", json={"kind": "trade_offer", "command_id": "tradecmd1", "expected_week": 1, "partner": ben,
                                                                     "give": ["x"], "get": ["y"]}, headers=hdr("ann")).json()
    assert offer["reason"] == "people_trades_not_available" and ann != ben
    assert env.store.get(lid)["settings"].keys() == {"oneseason_v", "seat_reserve_v", "autosub_v", "status_v", "credit_v", "scoring", "te_premium", "superflex", "wr_slots", "flex_type", "include_k", "include_def", "tiebreaker", "bench", "difficulty"}


def test_scoring_and_lineup_settings_cannot_change_after_the_draft_by_any_route():
    env, code, lid = started()
    before = dict(env.store.get(lid)["settings"])
    assert edit(env, code, settings={"scoring": "ppr"})["reason"] == "lobby_started"
    assert edit(env, code, week_hours=24)["reason"] == "lobby_started" and edit(env, code, teams=10)["reason"] == "lobby_started"
    assert env.store.get(lid)["settings"] == before and home(env, lid)["friend"]["settings"]["editable"] is False


def test_account_deletion_never_breaks_the_commissioner_tools_for_the_others():
    env, code, lid = started()
    # the cascade: the host's account is gone (their seat row deleted, the league's host set to null)
    env.store.remove_member(lid, "host")
    env.store.set_league(lid, {"host_user_id": None})
    assert friend_league.settle_hosts(env.store, T0) == 1
    new = env.store.get(lid)["host_user_id"]
    assert new in ("ann", "ben")
    assert post(env, new, lid, "pause")["ok"] and post(env, new, lid, "resume")["ok"]
    env.store.b.tables[CHANGES][0]["actor_user_id"] = None  # on delete set null: the line stays
    assert any(c["by"] == "A former manager" or c["by"] is None for c in home(env, lid, new)["friend"]["changes"])
    env.clock[0] = due(env, lid)
    assert run_pass(env, env.clock[0])["errors"] == []


def test_the_friend_block_carries_what_a_page_needs():
    env, code, lid = started()
    blk = home(env, lid, "ann")["friend"]
    assert {"kind", "is_host", "host_team", "settings", "changes", "rules", "commissioner"} <= set(blk)
    c = blk["commissioner"]
    assert c["is_commissioner"] is False and c["available"] is True
    assert len(c["seats"]) == 8 and sum(s["state"] == "person" for s in c["seats"]) == 3 and sum(s["is_you"] for s in c["seats"]) == 1
    assert {s["team_id"] for s in c["seats"]} == set(core.get_snapshot(env.store, lid).tids)
    assert set(c["seats"][0]) == {"team_id", "team_name", "state", "is_you", "is_host", "ai_running", "untouched"}
    assert c["clock"] == {"week_hours": 48, "week_label": "Standard", "game_time_utc": "12:00", "next_due_at": iso(T0 + 48 * H), "extended_hours": 0}
    assert c["pause"] == {"paused": False, "since": None, "resumes_by": None, "max_hours": 168, "budget_hours": 336, "days_left": 14.0, "remaining_seconds": None}
    assert sum(s["is_host"] for s in c["seats"]) == 1


def test_without_the_commissioner_sql_the_tools_say_so_and_the_league_keeps_playing():
    class OldColumns(InMemoryLeagueBackend):
        DEFAULTS = {}  # a database that never got docs/supabase_sim_commissioner.sql: no host_rev, no pause columns

    env = make_app(league_backend=OldColumns())
    env, code, lid = started(env=env)
    out = post(env, "host", lid, "pause")
    assert out["reason"] == "commissioner_unavailable" and out["message"] == "Commissioner tools are not set up yet."
    assert "host_rev" not in env.store.get(lid) and home(env, lid)["friend"]["commissioner"]["available"] is False and home(env, lid)["friend"]["commissioner"]["tools"] is None
    env.clock[0] = due(env, lid)
    got = run_pass(env, env.clock[0])
    assert got["errors"] == [] and got["ticked"][0]["result"] == "ran" and due(env, lid) == T0 + 96 * H
    assert env.client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr("cal")).json()["reason"] == "lobby_started"


def test_a_missing_change_log_table_stops_a_tool_before_it_changes_anything():
    env, code, lid = started()
    seat = next(m["tid"] for m in env.store.members([lid])[lid] if m["user_id"] == "ann")  # the draw is random: team 1 may be the host's own
    env.league.missing.add(CHANGES)
    for path, body in (("pause", {}), ("week-length", {"week_hours": 72}), ("rename", {"name": "Nope"}), (f"teams/{seat}/remove", {})):
        out = post(env, "host", lid, path, **body)
        assert out["reason"] == "sim_storage_unavailable", (path, out)
    row = env.store.get(lid)
    assert row["paused_at"] is None and row["cadence_hours"] == 48 and row["name"] == "Sunday Scaries" and row["host_rev"] == 0
    assert all(m["status"] == "active" for m in env.store.members([lid])[lid])


# ------------------------------------------------- pause budget, healing, worker, missing column, game spacing


def test_a_league_can_be_paused_for_fourteen_days_a_season_a_week_at_a_time_and_then_no_more():
    env, code, lid = started()
    env.clock[0] = T0 + H
    day = timedelta(days=1)
    tool = home(env, lid)["friend"]["commissioner"]["tools"]["pause"]
    assert tool["available"] and tool["days_left"] == 14.0 and tool["longest_days"] == 7.0
    assert post(env, "host", lid, "pause")["days_left"] == 14.0
    env.clock[0] += 3 * day
    assert post(env, "host", lid, "resume")["ok"] and env.store.get(lid)["pause_used_s"] == 3 * 86400
    assert home(env, lid)["friend"]["commissioner"]["pause"]["days_left"] == 11.0
    assert post(env, "host", lid, "pause")["ok"]
    env.clock[0] += 20 * day  # a vanished host: the pause ends by itself after a week, and only a week is counted
    paused_at = parse_time(env.store.get(lid)["paused_at"])
    assert clock.pause_ends_by(env.store.get(lid)) == iso(paused_at + 7 * day)
    assert clock.resume_due(env.store, paused_at + 7 * day) == 1
    assert env.store.get(lid)["pause_used_s"] == 10 * 86400 and env.store.get(lid)["paused_at"] is None
    env.clock[0] = paused_at + 8 * day
    assert post(env, "host", lid, "pause")["ok"]
    ends = parse_time(env.store.get(lid)["paused_at"]) + 4 * day  # only 4 days are left, so this pause is capped at 4
    assert clock.pause_ends_by(env.store.get(lid)) == iso(ends) and "after 4 days." in log(env, lid)[-1]
    assert clock.resume_due(env.store, ends - timedelta(seconds=1)) == 0 and clock.resume_due(env.store, ends) == 1
    assert env.store.get(lid)["pause_used_s"] == 14 * 86400
    env.clock[0] = ends + H
    out = post(env, "host", lid, "pause")
    assert out["reason"] == "limit_reached" and "all of its pause time" in out["message"] and no_dashes(out["message"])
    tool = home(env, lid)["friend"]["commissioner"]["tools"]["pause"]
    assert tool["available"] is False and tool["reason"] == "limit_reached" and tool["days_left"] == 0.0
    assert env.store.get(lid)["paused_at"] is None


def test_a_manual_resume_counts_what_was_used_and_a_second_resume_counts_nothing():
    env, code, lid = started()
    post(env, "host", lid, "pause")
    env.clock[0] += timedelta(hours=5)
    assert post(env, "host", lid, "resume")["ok"] and post(env, "host", lid, "resume")["reason"] == "not_paused"
    assert env.store.get(lid)["pause_used_s"] == 5 * 3600


def test_a_seat_nobody_holds_plays_on_autopilot_from_the_next_game_whatever_stopped_halfway(monkeypatch):
    env, code, lid = started()
    ann = tid_of(env, lid, "ann")
    # a removal that crashed after the membership changed but before the AI GM took the seat
    monkeypatch.setattr(fc, "_autopilot", lambda *a, **k: False)
    assert post(env, "host", lid, f"teams/{ann}/remove")["ok"]
    monkeypatch.undo()
    assert state_of(env, lid).seats[ann]["mode"] == "human"
    env.clock[0] = due(env, lid)
    assert run_pass(env, env.clock[0])["errors"] == []
    assert state_of(env, lid).seats[ann]["mode"] == "autopilot" and state_of(env, lid).week == 2
    # a deleted account: its membership row is gone
    ben = tid_of(env, lid, "ben")
    env.store.remove_member(lid, "ben")
    assert state_of(env, lid).seats[ben]["mode"] == "human"
    env.clock[0] = due(env, lid)
    assert run_pass(env, env.clock[0])["errors"] == []
    assert state_of(env, lid).seats[ben]["mode"] == "autopilot"
    snap = core.get_snapshot(env.store, lid)
    rebuilt = GameState(snap)
    fold(snap, env.store.load_events(lid, 0), rebuilt)
    assert rebuilt.digest() == state_of(env, lid).digest()
    env.clock[0] = due(env, lid)
    run_pass(env, env.clock[0])
    assert len([e for e in env.store.load_events(lid, 0) if e["type"] == "seat_set" and e["payload"].get("tid") == ann]) == 1  # healed once, not every week


def test_with_only_the_ranked_flag_on_friend_leagues_keep_ticking_and_their_pauses_and_hosts_are_looked_after_too():
    import io

    env, code, lid = started()
    env.clock[0] = T0 + H
    post(env, "host", lid, "pause")
    env.store.set_league(lid, {"host_user_id": None})
    later = env.clock[0] + timedelta(days=8)
    buf = io.StringIO()
    assert league_worker.main(environ={"SIM_LEAGUES_ENABLED": "1"}, store=env.store, pool_loader=loader, now=lambda: later, out=buf) == 0
    out = json.loads(buf.getvalue())
    assert "pauses_ended" not in out and "hosts_passed" not in out  # a ranked-only worker answers what it always did
    row = env.store.get(lid)
    assert row["paused_at"] is None and row["host_user_id"] in ("ann", "ben", "host")


def test_a_database_without_the_lobby_rules_column_still_creates_starts_and_plays_a_lobby_that_sets_no_rule():
    from modules.sim import lobby as lobby_mod

    class NoRulesColumn(lobby_mod.InMemoryLobbyBackend):
        def insert(self, table, row):
            return (False, "Supabase insert failed. (400)") if "rules" in row else super().insert(table, row)

        def update(self, table, *, filters, values):
            return ([], "Supabase update failed. (400)") if "rules" in values else super().update(table, filters=filters, values=values)

    class NoRulesLeagueColumn(InMemoryLeagueBackend):
        def insert(self, table, row):
            return (False, "Supabase insert failed. (400)") if "rules" in row else super().insert(table, row)

    env = make_app(lobby_backend=NoRulesColumn(), league_backend=NoRulesLeagueColumn())
    code = code_of(env, teams=8)
    join(env, code, "ann", "Ann FC")
    assert edit(env, code, settings={"scoring": "ppr"})["ok"] and edit(env, code, week_hours=24)["ok"] and edit(env, code, playoff_teams=4)["changed"] == []
    refused = edit(env, code, playoff_teams=6)
    assert refused["reason"] == "sim_storage_unavailable" and view(env, code)["lobby"]["rules"]["playoff_teams"]["current"] == 4
    lid = start(env, code)["lobby"]["league_id"]
    assert run_pass(env, T0)["errors"] == [] and env.store.get(lid)["status"] == "playing"
    env.clock[0] = due(env, lid)
    assert run_pass(env, env.clock[0])["errors"] == []


def _row(cadence, game_time=None):
    return {"cadence_hours": cadence, "game_time": game_time, "starts_at": "2027-01-04T00:00:00Z"}


def test_the_game_after_a_week_is_never_earlier_than_told_without_a_days_notice_and_never_under_a_day_after_it_property():
    base = datetime(2027, 1, 4, tzinfo=timezone.utc)
    for cadence in (24, 48, 72):
        for sched_hour in range(24):
            for late in (0, 90):
                scheduled = base + sched_hour * H + timedelta(minutes=sched_hour * 2)
                now = scheduled + timedelta(seconds=late)
                for hour in range(24):
                    nxt = clock.next_after(scheduled, _row(cadence, f"{hour:02d}:00"), now)
                    told = scheduled + cadence * H
                    assert nxt - scheduled >= timedelta(hours=24), (cadence, sched_hour, hour)
                    assert nxt >= told or nxt - now >= timedelta(hours=24), (cadence, sched_hour, hour, nxt)
                    assert nxt - told < timedelta(hours=48) and (nxt.hour == hour or nxt == told)
    assert clock.next_after(base, _row(48)) == base + 48 * H  # no game time chosen: exactly one week length later


def test_the_example_game_inside_its_cutoff_moved_to_two_in_the_morning_is_not_followed_by_a_game_three_hours_later():
    env, code, lid = started(env=make_app())
    env.store.set_league(lid, {"cadence_hours": 24, "next_due_at": iso(datetime(2027, 1, 5, 23, 0, tzinfo=timezone.utc))})
    env.clock[0] = datetime(2027, 1, 5, 22, 57, tzinfo=timezone.utc)
    out = post(env, "host", lid, "game-time", game_hour=2)
    assert out["changed"] and not out["moved"] and due(env, lid).hour == 23
    env.clock[0] = due(env, lid)
    run_pass(env, env.clock[0])
    assert due(env, lid) == datetime(2027, 1, 7, 2, 0, tzinfo=timezone.utc)  # told Jan 6 23:00: 02:00 that morning would be 3 hours after, so the following night


def test_changes_that_land_mid_week_after_a_late_timer_and_after_a_pause_keep_the_same_spacing(monkeypatch):
    # 1. a week length change that lands while the week is played (every old and new length)
    for old in (24, 48, 72):
        for new in (24, 48, 72):
            env, code, lid = started()
            env.store.set_league(lid, {"cadence_hours": old, "next_due_at": iso(T0 + old * H)})
            claimed = {**env.store.get(lid)}
            scheduled = parse_time(claimed["next_due_at"])
            now = scheduled + timedelta(seconds=30)
            env.store.set_league(lid, {"cadence_hours": new, "host_rev": 1})
            clock.after_tick(env.store, claimed, {"locked_until": EPOCH}, scheduled, now)
            nxt = due(env, lid)
            assert nxt - scheduled >= 24 * H and (nxt >= scheduled + old * H or nxt - now >= 24 * H), (old, new)
    # 2. a timer that was down for days: the league shifts, plays, and the next game is still a full week length on
    for hour in (0, 5, 13, 23):
        env, code, lid = started(env=make_app())
        env.store.set_league(lid, {"cadence_hours": 24, "game_time": f"{hour:02d}:00"})
        d0 = due(env, lid)
        assert run_pass(env, d0 + timedelta(days=3))["ticked"][0]["result"] == "shifted"
        d1 = due(env, lid)
        assert d1 >= d0 + timedelta(days=3)
        env.clock[0] = d1
        assert run_pass(env, d1)["ticked"][0]["result"] == "ran"
        assert due(env, lid) - d1 >= 24 * H - timedelta(minutes=2)
    # 3. a pause, a resume at an odd hour, then the game: spacing again
    for hour in (1, 9, 22):
        env, code, lid = started(env=make_app())
        env.store.set_league(lid, {"game_time": f"{hour:02d}:00"})
        env.clock[0] = T0 + 7 * H + timedelta(minutes=13)
        post(env, "host", lid, "pause")
        env.clock[0] += timedelta(hours=40, minutes=7)
        post(env, "host", lid, "resume")
        d = due(env, lid)
        env.clock[0] = d
        assert run_pass(env, d)["ticked"][0]["result"] == "ran"
        assert due(env, lid) - d >= 48 * H or due(env, lid) - d >= 24 * H
        assert (due(env, lid) - d) >= timedelta(hours=24)
