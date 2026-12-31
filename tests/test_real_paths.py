"""Every way a real league can move a player or set a lineup, tried after the week's last kickoff: none moves a started player, none sets a lineup."""

from __future__ import annotations

import itertools
from datetime import timedelta

import pytest

from modules.sim import friend_trades as ft
from modules.sim import league_core as core
from modules.sim import real_data, real_locks
from modules.sim.league_store import iso
from tests.test_real_locks_friends import write_games
from tests.test_sim_commissioner import post
from tests.test_sim_friend_leagues import T0, hdr, state_of, tid_of
from tests.test_sim_friend_trades import league, offer, pids, tpost

H = timedelta(hours=1)
LAST = T0 + 5 * H  # the last kickoff of the week; every NFL team plays in it
MOVES = {"lineup_set", "cut", "drop", "trade", "waiver_result", "slot_move"}
_ids = itertools.count(1)


@pytest.fixture(autouse=True)
def _fresh():
    core.clear_caches()
    yield
    core.clear_caches()


def build(review=None):
    env, code, lid = league(review=review)
    snap = core.get_snapshot(env.store, lid)
    kicks = {t: T0 + (1 + i % 5) * H for i, t in enumerate(sorted({p.nfl_team for p in snap.players.values() if p.nfl_team}))}
    kicks[sorted(kicks)[0]] = LAST
    write_games(env, lid, kicks)
    assert env.store.set_league(lid, {"real_season": 2025, "real_phase": "open"})
    return env, code, lid


def cmd(env, user, lid, **body):
    body.setdefault("command_id", f"path-{next(_ids):06d}")
    body.setdefault("expected_week", state_of(env, lid).week)
    return env.client.post(f"/v1/sim/leagues/{lid}/commands", json=body, headers=hdr(user)).json()


def swap_bench(env, lid, user):
    snap, s, tid = core.get_snapshot(env.store, lid), state_of(env, lid), tid_of(env, lid, user)
    start = next((slot, p) for slot, p in s.lineups[tid] if p)
    bench = next(p for p in s.rosters[tid] if p not in {x for _, x in s.lineups[tid]} and snap.players[p].pos in (snap.players[start[1]].pos,))
    return [[slot, bench if p == start[1] else p] for slot, p in s.lineups[tid]]


# Each path: (name, needs a review-before-trade league, setup before the kickoffs, the path itself). Every one runs at LAST + 1 minute.
def p_lineup(env, code, lid, st):
    return cmd(env, "ann", lid, kind="lineup", slots=swap_bench(env, lid, "ann"))


def p_cut(env, code, lid, st):
    return cmd(env, "ann", lid, kind="cut", player=pids(env, lid, "ann")[0])


def p_claim(env, code, lid, st):
    snap, s = core.get_snapshot(env.store, lid), state_of(env, lid)
    free = next(p for p in snap.pids if p not in s.owner_map() and snap.players[p].pos == "WR")
    return cmd(env, "ann", lid, kind="claim", add=free, drop=pids(env, lid, "ann")[0])


def p_offer(env, code, lid, st):
    return offer(env, lid, "ann", "ben")


def s_offer(env, code, lid):
    return offer(env, lid, "ann", "ben")["trade_id"]


def p_accept(env, code, lid, st):
    return tpost(env, "ben", lid, f"{st}/accept")


def p_review(env, code, lid, st):
    ft.sweep(env.store, LAST + 30 * H)
    return tpost(env, "host", lid, f"{st}/approve")


def s_review(env, code, lid):
    made = offer(env, lid, "ann", "ben")
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["status"] == "review"
    return made["trade_id"]


def p_hand_to_ai(env, code, lid, st):
    return post(env, "host", lid, f"teams/{tid_of(env, lid, 'ann')}/hand-to-ai")


def p_remove(env, code, lid, st):
    return post(env, "host", lid, f"teams/{tid_of(env, lid, 'ann')}/remove")


def p_leave(env, code, lid, st):
    return env.client.post(f"/v1/sim/leagues/{lid}/leave", headers=hdr("ann")).json()


def p_join_open_seat(env, code, lid, st):
    ann = tid_of(env, lid, "ann")
    assert post(env, "host", lid, f"teams/{ann}/hand-to-ai")["ok"]
    assert post(env, "host", lid, f"teams/{ann}/open")["ok"]
    joined = env.client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": "Cal FC"}, headers=hdr("cal")).json()
    assert joined["ok"], joined
    return joined


def p_come_back(env, code, lid, st):
    ann = tid_of(env, lid, "ann")
    assert post(env, "host", lid, f"teams/{ann}/remove")["ok"]
    assert post(env, "host", lid, f"teams/{ann}/invite-back")["ok"]
    back = env.client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr("ann")).json()
    assert back["ok"], back
    return back


def p_rename(env, code, lid, st):
    return post(env, "host", lid, "rename", name="New Name")


def p_recheck(env, code, lid, st):
    out = real_locks.recheck_pass(env.store, LAST + timedelta(minutes=1), real_data.TableSource(env.store.b))
    assert out["errors"] == [] and out["changed"] == {}
    return {}


def p_timer_every_minute_to_the_settle(env, code, lid, st):
    source = real_data.TableSource(env.store.b)
    now = LAST + timedelta(minutes=1)
    while now < LAST + 6 * H:
        assert real_locks.recheck_pass(env.store, now, source)["changed"] == {}
        now += timedelta(minutes=1)
    return {}


PATHS = [
    ("member lineup command", False, None, p_lineup), ("member drop command", False, None, p_cut), ("member claim", False, None, p_claim),
    ("trade offer", False, None, p_offer), ("trade accept after kickoff", False, s_offer, p_accept), ("held trade approved by the commissioner", True, s_review, p_review),
    ("hand to AI", False, None, p_hand_to_ai), ("commissioner removes", False, None, p_remove), ("member leaves", False, None, p_leave),
    ("a new person joins an open seat", False, None, p_join_open_seat), ("a removed person comes back", False, None, p_come_back),
    ("commissioner rename", False, None, p_rename), ("the pre-kickoff check", False, None, p_recheck), ("the pre-kickoff check every minute until the settle", False, None, p_timer_every_minute_to_the_settle),
]


@pytest.mark.parametrize("name,review,setup,path", PATHS, ids=[p[0] for p in PATHS])
def test_no_path_moves_a_started_player_or_sets_a_lineup_after_the_last_kickoff(name, review, setup, path):
    env, code, lid = build("commissioner" if review else None)
    state_before = state_of(env, lid)
    st = setup(env, code, lid) if setup else None
    seq = state_of(env, lid).seq
    owners = state_of(env, lid).owner_map()
    lineups = {t: [list(r) for r in rows] for t, rows in state_of(env, lid).lineups.items()}
    env.clock[0] = LAST + timedelta(minutes=1)
    path(env, code, lid, st)
    events = env.store.load_events(lid, seq)
    moved = [e for e in events if e["type"] in MOVES]
    assert moved == [], (name, [e["type"] for e in moved])
    after = state_of(env, lid)
    assert after.owner_map() == owners and {t: [list(r) for r in rows] for t, rows in after.lineups.items()} == lineups
    assert state_before.week == after.week
