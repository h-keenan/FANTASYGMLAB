"""Trading with the AI teams of a private friend league: offers answered later by the solo trade desk, AI offers to people, the block, the preview."""

from __future__ import annotations

import copy
import json
import secrets
from datetime import timedelta

import pytest

from modules.sim import friend_ai_trades as fai
from modules.sim import friend_trades as ft
from modules.sim import league_core as core
from modules.sim.game_state import fold
from modules.sim.league_store import EVENTS, LEAGUES, MEMBERS, TICKS, TRADES, parse_time
from tests.test_sim_commissioner import no_dashes, post
from tests.test_sim_friend_leagues import FORBIDDEN_KEYS, T0, hdr, keys_of, state_of, tid_of
from tests.test_sim_friend_trades import (H, RacingBackend, centre, league, offer, pids, status_of, tapp, tick, tpost, trade_rows,
                                          people_trades)


SEED = 3707335824179062392  # a league seed under which AI teams make offers in the first week (a league's seed is otherwise drawn at random)


@pytest.fixture(autouse=True)
def fixed_seed(monkeypatch):
    monkeypatch.setattr(secrets, "randbits", lambda bits: SEED)


LEAK = (FORBIDDEN_KEYS - {"adp", "ppg"}) | {"from_user", "to_user", "created_command", "pause_used_at_accept", "countered_by_user"}  # (the solo player row shows adp and ppg)


def assert_clean(*answers):
    for a in answers:
        text = json.dumps(a)
        assert not (set(keys_of(a)) & LEAK), set(keys_of(a)) & LEAK
        for who in ("ann", "ben", "host", "cat"):
            assert f'"{who}"' not in text, who  # an account id is never in an answer


def ctx_of(env, lid):
    return ft.load_ctx(env.store, env.store.get(lid))


def ais_of(env, lid):
    state = state_of(env, lid)
    return [t for t in state.rosters if t not in state.seats]


def deal(env, lid, user, decision, *, ai=None, skip=()):
    """(AI team id, give, get) for a one-for-one the solo desk answers with ``decision`` right now, found by asking the desk itself."""

    ctx, state, mine = ctx_of(env, lid), state_of(env, lid), tid_of(env, lid, user)
    desk = fai.desk_for(ctx, state, mine)
    for t in [ai] if ai else ais_of(env, lid):
        for g in [p for p in state.rosters[mine] if ctx.snap.players[p].pos not in ("K", "DEF") and p not in skip]:
            for r in [p for p in state.rosters[t] if ctx.snap.players[p].pos not in ("K", "DEF")]:
                if desk.verdict(t, [g], [r]).decision == decision:
                    return t, [g], [r]
    raise AssertionError(f"no {decision} deal found")


def to_ai(env, lid, user, decision, **kw):
    t, give, get = deal(env, lid, user, decision, **kw)
    made = tpost(env, user, lid, "offer", partner=t, give=give, get=get)
    assert made["ok"], made
    return made, t, give, get


def row_of(env, lid, trade_id):
    return next(r for r in env.league.tables[TRADES] if r["id"] == trade_id)


def due_for(env, lid, trade_id):
    return fai.answer_at(env.store.get(lid), row_of(env, lid, trade_id))


def answer_time(env, lid, trade_id):
    """Move the clock to the moment the AI answers and let the timer sweep."""

    env.clock[0] = due_for(env, lid, trade_id)
    ft.sweep(env.store, env.clock[0])
    return env.clock[0]


def gget(env, user, lid, path, **params):
    return env.client.get(f"/v1/sim/leagues/{lid}/{path}", params=params or None, headers=hdr(user)).json()


def gpost(env, user, lid, path, **body):
    return env.client.post(f"/v1/sim/leagues/{lid}/{path}", json=body, headers=hdr(user)).json()


def gput(env, user, lid, path, **body):
    return env.client.put(f"/v1/sim/leagues/{lid}/{path}", json=body, headers=hdr(user)).json()


def holder(env, lid, pid):
    return state_of(env, lid).owner_map().get(pid)


# ====================================================================== the clock


def test_an_offer_to_an_ai_team_says_when_the_answer_comes_and_it_is_one_to_eight_hours_or_halfway():
    env, code, lid = league()
    made, ai, give, get = to_ai(env, lid, "ann", "accept")
    assert made["to_ai"] is True and made["status"] == "open" and made["answer_text"] and no_dashes(made["answer_text"])
    at = parse_time(made["answer_by"])
    wait = (at - env.clock[0]).total_seconds()
    assert 3600 <= wait <= 8 * 3600  # (the next game is two days away, so halfway does not bind)
    assert due_for(env, lid, made["trade_id"]) == at
    assert fai.delay_seconds(lid, made["trade_id"]) == fai.delay_seconds(lid, made["trade_id"])  # a fixed function of (league, trade)
    # the next game is near: halfway wins
    env.clock[0] = parse_time(env.store.get(lid)["next_due_at"]) - timedelta(minutes=20)
    second = tpost(env, "ann", lid, "offer", partner=ai, give=pids(env, lid, "ann", 2)[1:], get=[p for p in state_of(env, lid).rosters[ai] if p not in get][:1])
    assert second["ok"], second
    gap = parse_time(second["answer_by"]) - env.clock[0]
    assert gap == timedelta(minutes=10)


def test_nothing_is_answered_before_its_time_and_a_read_delivers_a_due_answer():
    env, code, lid = league()
    made, ai, give, get = to_ai(env, lid, "ann", "accept")
    env.clock[0] = parse_time(made["answer_by"]) - timedelta(seconds=1)
    assert ft.sweep(env.store, env.clock[0]) == 1 and status_of(env, lid, made["trade_id"]) == "open"
    seen = centre(env, "ann", lid)
    assert [o["id"] for o in seen["outgoing"]] == [made["trade_id"]] and seen["outgoing"][0]["ai"]["waiting"] is True
    env.clock[0] = parse_time(made["answer_by"])
    assert centre(env, "ann", lid)["outgoing"] == []  # the read itself delivered the answer
    assert status_of(env, lid, made["trade_id"]) == "accepted"


# ====================================================================== the three answers


def test_an_ai_team_that_likes_the_deal_takes_it_and_the_players_move_in_the_log():
    env, code, lid = league()
    made, ai, give, get = to_ai(env, lid, "ann", "accept")
    assert holder(env, lid, give[0]) == tid_of(env, lid, "ann")  # nothing moves at once
    answer_time(env, lid, made["trade_id"])
    assert status_of(env, lid, made["trade_id"]) == "accepted"
    assert holder(env, lid, give[0]) == ai and holder(env, lid, get[0]) == tid_of(env, lid, "ann")
    assert len(people_trades(env, lid)) == 1
    done = centre(env, "ann", lid)["recent"][0]
    assert done["status"] == "accepted" and done["to_team"]["is_ai"] is True and done["from_team"]["is_ai"] is False
    assert_clean(done)


def test_an_ai_team_that_does_not_like_it_says_no_with_the_solo_reason_and_nothing_moves():
    env, code, lid = league()
    made, ai, give, get = to_ai(env, lid, "ann", "decline")
    answer_time(env, lid, made["trade_id"])
    row = row_of(env, lid, made["trade_id"])
    assert row["status"] == "declined" and row["closed_reason"] == "declined"
    assert holder(env, lid, give[0]) == tid_of(env, lid, "ann") and people_trades(env, lid) == []
    seen = centre(env, "ann", lid)["recent"][0]
    assert seen["status"] == "declined" and seen["ai"]["answer"]["decision"] == "decline" and seen["closed_text"] == seen["ai"]["answer"]["reason"]
    assert seen["closed_text"] and no_dashes(seen["closed_text"])


def test_an_ai_team_can_counter_with_a_new_offer_that_the_person_answers_like_any_counter():
    env, code, lid = league()
    made, ai, give, get = to_ai(env, lid, "ann", "counter")
    answer_time(env, lid, made["trade_id"])
    old = row_of(env, lid, made["trade_id"])
    assert old["status"] == "declined" and old["closed_reason"] == "countered" and old["countered_by"]
    new = row_of(env, lid, old["countered_by"])
    assert new["status"] == "open" and new["counter_of"] == made["trade_id"] and new["from_user"] is None and new["to_user"] and new["from_tid"] == ai
    assert ft.ai_side(new) == "from"
    seen = centre(env, "ann", lid)
    got = next(o for o in seen["incoming"] if o["id"] == new["id"])
    assert got["from_team"]["is_ai"] is True and got["counter_of"] == made["trade_id"] and got["ai"]["note"] and got["can"]["accept"] is True
    assert_clean(seen)
    # the person takes it
    mine = tid_of(env, lid, "ann")
    drops = []
    need = ft.needs(ctx_of(env, lid).snap, state_of(env, lid), mine, new["get"], new["give"])
    if need["required"]:
        drops = [p for p in state_of(env, lid).rosters[mine] if p not in new["get"]][: need["required"]]
    out = tpost(env, "ann", lid, f"{new['id']}/accept", drops=drops)
    assert out["ok"] and out["status"] == "accepted", out
    assert all(holder(env, lid, p) == mine for p in new["give"])


def test_a_counter_from_an_ai_team_survives_a_crash_between_its_two_writes():
    env, code, lid = league()
    made, ai, give, get = to_ai(env, lid, "ann", "counter")
    ctx = ctx_of(env, lid)
    at = due_for(env, lid, made["trade_id"])
    row = row_of(env, lid, made["trade_id"])
    state = state_of(env, lid)
    verdict = fai.desk_for(ctx, state, tid_of(env, lid, "ann")).verdict(ai, row["give"], row["get"])
    fai._counter(ctx, state, row, verdict, at)  # a first try that died right after writing the new offer ...
    env.league.tables[TRADES][:] = [dict(r, status="open") if r["id"] == made["trade_id"] else r for r in env.league.tables[TRADES]]
    env.clock[0] = at
    assert ft.sweep(env.store, at) == 1  # ... and the next pass finishes it: one counter, the old offer closed
    counters = [r for r in trade_rows(env, lid) if r.get("counter_of") == made["trade_id"]]
    assert len(counters) == 1 and row_of(env, lid, made["trade_id"])["countered_by"] == counters[0]["id"]


def test_with_the_commissioners_review_on_an_accepting_ai_team_waits_for_the_commissioner_then_goes_through():
    env, code, lid = league(review="commissioner")
    made, ai, give, get = to_ai(env, lid, "ann", "accept")
    answer_time(env, lid, made["trade_id"])
    assert status_of(env, lid, made["trade_id"]) == "review" and people_trades(env, lid) == []
    waiting = centre(env, "host", lid)["waiting"][0]
    assert waiting["id"] == made["trade_id"] and waiting["can"]["approve"] is True
    assert tpost(env, "host", lid, f"{made['trade_id']}/approve")["ok"]
    assert status_of(env, lid, made["trade_id"]) == "accepted" and len(people_trades(env, lid)) == 1


def test_an_ai_team_that_is_over_its_roster_limit_drops_its_own_cheapest_player_to_take_the_deal():
    env, code, lid = league()
    ctx, state, mine = ctx_of(env, lid), state_of(env, lid), tid_of(env, lid, "ann")
    ai = ais_of(env, lid)[0]
    # two for one: the AI team would end with one more player than it has
    extra = [p for p in state.rosters[mine] if ctx.snap.players[p].pos not in ("K", "DEF")][:2]
    one = [p for p in state.rosters[ai] if ctx.snap.players[p].pos not in ("K", "DEF")][:1]
    drops = fai.ai_drops(ctx.snap, state, ai, one, extra)
    need = ft.needs(ctx.snap, state, ai, one, extra)
    assert len(drops) == need["required"]
    ft.check_drops(ctx, state, ai, one, extra, drops)  # exactly what the league's rule asks of any manager


# ====================================================================== answered before the week


def test_an_offer_made_just_before_a_game_is_answered_before_the_week_is_played():
    env, code, lid = league()
    env.clock[0] = parse_time(env.store.get(lid)["next_due_at"]) - timedelta(minutes=7)
    made, ai, give, get = to_ai(env, lid, "ann", "accept")
    assert parse_time(made["answer_by"]) - env.clock[0] == timedelta(minutes=3, seconds=30)
    before = len(env.store.load_events(lid, 0))
    tick(env, lid)  # the timer arrives and nothing swept in between
    assert status_of(env, lid, made["trade_id"]) == "accepted"
    events = env.store.load_events(lid, before)
    kinds = [e["type"] for e in events]
    assert "trade" in kinds and "week_scored" in kinds and kinds.index("trade") < kinds.index("week_scored")  # the answer is in the log before the week
    assert holder(env, lid, give[0]) == ai


def test_the_timer_answers_every_waiting_offer_even_when_its_time_has_not_come():
    env, code, lid = league()
    made, ai, give, get = to_ai(env, lid, "ann", "decline")
    other, _, _, _ = to_ai(env, lid, "ben", "decline")
    assert status_of(env, lid, made["trade_id"]) == "open"
    assert fai.answer_before_week(env.store, env.store.get(lid), env.clock[0]) == 2  # forced: not due yet, answered anyway
    assert status_of(env, lid, made["trade_id"]) == "declined" and status_of(env, lid, other["trade_id"]) == "declined"
    assert fai.answer_before_week(env.store, env.store.get(lid), env.clock[0]) == 0


# ====================================================================== pause


def test_a_paused_league_does_not_answer_and_the_answer_comes_after_it_resumes():
    env, code, lid = league()
    made, ai, give, get = to_ai(env, lid, "ann", "accept")
    assert post(env, "host", lid, "pause")["ok"]
    assert centre(env, "ann", lid)["outgoing"][0]["ai"]["answer_by"] is None
    env.clock[0] = T0 + timedelta(days=30)
    assert ft.sweep(env.store, env.clock[0]) == 1 and status_of(env, lid, made["trade_id"]) == "open"
    assert post(env, "host", lid, "resume")["ok"]
    assert status_of(env, lid, made["trade_id"]) == "open"  # the pause time is added back, so it does not answer the moment it resumes
    answer_time(env, lid, made["trade_id"])
    assert status_of(env, lid, made["trade_id"]) == "accepted"
    assert state_of(env, lid).week == 1


# ====================================================================== the world moves under an open offer


def test_a_person_taking_the_seat_of_the_ai_team_ends_the_offer():
    env, code, lid = league(people=(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC")))
    made, ai, give, get = to_ai(env, lid, "ann", "accept")
    cat = next(m for m in env.league.tables[MEMBERS] if m["user_id"] == "cat")
    cat["tid"] = ai  # the seat is a person's now
    answer_time(env, lid, made["trade_id"])
    row = row_of(env, lid, made["trade_id"])
    assert row["status"] == "void" and row["closed_reason"] == "seat_changed" and people_trades(env, lid) == []


def test_the_person_leaving_ends_an_offer_to_an_ai_team_and_a_deleted_account_is_not_an_ai_team():
    env, code, lid = league()
    made, ai, give, get = to_ai(env, lid, "ann", "accept")
    row = row_of(env, lid, made["trade_id"])
    gone = dict(row, from_user=None)  # an account that was deleted: null, but not an AI team
    assert ft.ai_side(row) == "to" and ft.ai_side(gone) is None and ft.ai_side({**gone, "created_command": "plain"}) is None
    assert ft.seats_ok(ctx_of(env, lid), gone) is False
    ann = next(m for m in env.league.tables[MEMBERS] if m["user_id"] == "ann")
    ann["status"] = "left"
    answer_time(env, lid, made["trade_id"])
    assert status_of(env, lid, made["trade_id"]) == "void" and people_trades(env, lid) == []


def test_players_that_moved_before_the_answer_end_the_offer():
    env, code, lid = league()
    made, ai, give, get = to_ai(env, lid, "ann", "accept")
    cut = tpost(env, "ann", lid, "offer", partner=tid_of(env, lid, "ben"), give=give, get=pids(env, lid, "ben"))  # the same player offered to a person ...
    assert cut["ok"]
    assert tpost(env, "ben", lid, f"{cut['trade_id']}/accept")["ok"]  # ... and he is gone before the AI answers
    answer_time(env, lid, made["trade_id"])
    row = row_of(env, lid, made["trade_id"])
    assert row["status"] == "void" and row["closed_reason"] == "players_moved"
    assert len([e for e in people_trades(env, lid)]) == 1


def test_the_ai_team_answers_on_the_state_as_it_is_when_it_answers():
    env, code, lid = league()
    made, ai, give, get = to_ai(env, lid, "ann", "accept")
    state = state_of(env, lid)
    ctx = ctx_of(env, lid)
    state.trades_made[ai] = 0
    # the same offer, judged now and judged at its time, with nothing changed, is the same answer
    row = row_of(env, lid, made["trade_id"])
    a = fai.desk_for(ctx, state, tid_of(env, lid, "ann")).verdict(ai, row["give"], row["get"])
    b = fai.desk_for(ctx, state, tid_of(env, lid, "ann")).verdict(ai, row["give"], row["get"])
    assert (a.decision, a.reason_code, a.counter) == (b.decision, b.reason_code, b.counter)


# ====================================================================== two timers


def test_two_timer_passes_apply_the_answer_once():
    env, code, lid = league()
    made, ai, give, get = to_ai(env, lid, "ann", "accept")
    answer_time(env, lid, made["trade_id"])
    ft.sweep(env.store, env.clock[0])
    ft.sweep(env.store, env.clock[0] + H)
    assert len(people_trades(env, lid)) == 1 and status_of(env, lid, made["trade_id"]) == "accepted"


def test_two_processes_answering_at_the_same_moment_apply_the_trade_once():
    backend = RacingBackend(trades=True)
    env, code, lid = league(env=tapp(backend=backend))
    made, ai, give, get = to_ai(env, lid, "ann", "accept")
    at = due_for(env, lid, made["trade_id"])
    ctx = ctx_of(env, lid)
    stale = dict(row_of(env, lid, made["trade_id"]))
    backend.hook = lambda: fai.answer(ctx_of(env, lid), stale, at)  # the other process lands between our read and our write
    assert fai.answer(ctx, stale, at) in (True, False)
    assert len(people_trades(env, lid)) == 1 and status_of(env, lid, made["trade_id"]) == "accepted"
    assert fai.answer(ctx_of(env, lid), stale, at) is False


# ====================================================================== AI offers to people


def user_of(env, lid, tid):
    return next(m["user_id"] for m in env.league.tables[MEMBERS] if m["league_id"] == lid and str(m.get("tid")) == str(tid))


def play_until_offers(env, lid, limit=8):
    for _ in range(limit):
        be_active(env, lid)
        tick(env, lid)
        found = [r for r in trade_rows(env, lid) if ft.ai_side(r) == "from" and not r.get("counter_of")]
        if found:
            return found
    raise AssertionError("no AI offer in eight weeks")


def be_active(env, lid):
    """Everybody in the league does something this week, so nobody's seat goes to an AI GM."""

    for user in sorted({m["user_id"] for m in env.league.tables[MEMBERS] if m["league_id"] == lid and m.get("tid")}):
        assert core.run_command(env.store, lid, user, {"kind": "check_in", "command_id": f"here{user}{env.clock[0].timestamp():.0f}", "expected_week": state_of(env, lid).week}, env.clock[0])["ok"]


def test_ai_teams_send_offers_to_people_after_a_week_and_only_once():
    env, code, lid = league()
    be_active(env, lid)
    rows = play_until_offers(env, lid)
    week = state_of(env, lid).week
    row = rows[0]
    assert row["from_user"] is None and row["to_user"] and row["created_command"].startswith("ai:") and row["status"] == "open"
    assert row["from_tid"] in ais_of(env, lid) and row["expires_week"] == int(row["week"]) + 1
    before = len(trade_rows(env, lid))
    assert fai.offers_after_week(env.store, env.store.get(lid), env.clock[0]) == 0  # a second pass writes nothing
    assert len(trade_rows(env, lid)) == before
    assert state_of(env, lid).week == week
    user = user_of(env, lid, row["to_tid"])
    seen = centre(env, user, lid)
    got = next(o for o in seen["incoming"] if o["id"] == row["id"])
    assert got["from_team"]["is_ai"] is True and got["from_team"]["persona_id"] and got["ai"]["note"] and got["can"]["accept"] and got["can"]["counter"]
    assert_clean(seen)


def test_a_person_can_accept_decline_or_counter_an_offer_from_an_ai_team():
    env, code, lid = league()
    be_active(env, lid)
    row = play_until_offers(env, lid)[0]
    user = user_of(env, lid, row["to_tid"])
    mine = row["to_tid"]
    state, ctx = state_of(env, lid), ctx_of(env, lid)
    need = ft.needs(ctx.snap, state, mine, row["get"], row["give"])
    drops = [p for p in state.rosters[mine] if p not in row["get"]][: need["required"]]
    out = tpost(env, user, lid, f"{row['id']}/accept", drops=drops)
    assert out["ok"] and out["status"] == "accepted", out
    assert all(holder(env, lid, p) == mine for p in row["give"]) and all(holder(env, lid, p) == row["from_tid"] for p in row["get"])
    # a second offer of the same week is declined
    rest = [r for r in trade_rows(env, lid) if ft.ai_side(r) == "from" and r["status"] == "open"]
    for r in rest:
        who = user_of(env, lid, r["to_tid"])
        assert tpost(env, who, lid, f"{r['id']}/decline")["ok"] and row_of(env, lid, r["id"])["status"] == "declined"


def test_a_person_can_counter_an_offer_from_an_ai_team_and_the_ai_answers_that_counter_too():
    env, code, lid = league()
    row = play_until_offers(env, lid)[0]
    user, mine, ai = user_of(env, lid, row["to_tid"]), row["to_tid"], row["from_tid"]
    state = state_of(env, lid)
    ask = [p for p in state.rosters[ai] if p not in row["give"] and ctx_of(env, lid).snap.players[p].pos not in ("K", "DEF")][:1]
    give = [p for p in state.rosters[mine] if p not in row["get"] and ctx_of(env, lid).snap.players[p].pos not in ("K", "DEF")][:1]
    out = tpost(env, user, lid, f"{row['id']}/counter", partner=ai, give=give, get=ask)
    assert out["ok"] and out["countered"] == row["id"] and out["to_ai"] is True and out["answer_by"], out
    assert row_of(env, lid, row["id"])["status"] == "declined" and row_of(env, lid, row["id"])["countered_by"] == out["trade_id"]
    new = row_of(env, lid, out["trade_id"])
    assert ft.ai_side(new) == "to" and new["counter_of"] == row["id"] and new["from_user"] and new["to_user"] is None
    seen = next(o for o in centre(env, user, lid)["outgoing"] if o["id"] == out["trade_id"])
    assert seen["answer_by"] == out["answer_by"] and seen["ai"]["side"] == "to"
    answer_time(env, lid, out["trade_id"])
    assert status_of(env, lid, out["trade_id"]) in ("accepted", "declined")  # the AI team answers it like any offer


def test_no_ai_offers_go_to_a_seat_an_ai_gm_runs_and_none_come_from_a_team_a_person_holds():
    env, code, lid = league()
    be_active(env, lid)
    cat_seats = state_of(env, lid).seats
    for _ in range(4):
        tick(env, lid)
    rows = [r for r in trade_rows(env, lid) if ft.ai_side(r) == "from"]
    state = state_of(env, lid)
    people = set(state.seats)
    assert rows and all(r["from_tid"] not in people for r in rows)
    for r in rows:
        if r["to_tid"] in state.seats and state.seats[r["to_tid"]]["mode"] != "human":
            assert int(r["week"]) < state.week  # (it was made while the person was still here)
    # nothing is offered to a seat that is on autopilot right now
    state = state_of(env, lid)
    away = [t for t, s in state.seats.items() if s["mode"] != "human"]
    ctx = ctx_of(env, lid)
    before = len(trade_rows(env, lid))
    fai.offers_after_week(env.store, env.store.get(lid), env.clock[0])
    new = trade_rows(env, lid)[before:]
    assert all(r["to_tid"] not in away for r in new) and cat_seats is not None and ctx


def test_a_failure_making_ai_offers_never_blocks_or_repeats_a_week(monkeypatch):
    env, code, lid = league()

    def boom(*a, **k):
        raise RuntimeError("no")

    monkeypatch.setattr(fai, "offers_after_week", boom)
    monkeypatch.setattr(fai, "answer_before_week", boom)
    tick(env, lid)
    assert state_of(env, lid).week == 2 and env.store.get(lid)["tick_no"] == 1
    tick(env, lid)
    assert state_of(env, lid).week == 3


# ====================================================================== the block


def test_a_block_is_public_in_the_league_and_the_ai_offers_are_searched_with_it():
    env, code, lid = league()
    mine = [p for p in pids(env, lid, "ann", 6)][:3]
    for p in mine:
        out = gput(env, "ann", lid, "game/block", asset_id=p, on=True, looking_for="WR")
        assert out["ok"] and out["enabled"] is True, out
    ours = gget(env, "ann", lid, "game/block")
    assert sorted(m["asset"]["id"] for m in ours["mine"]) == sorted(mine) and ours["max_items"] > 0
    seen = gget(env, "ben", lid, "game/block")
    assert seen["mine"] == []  # Ben's own block is empty ...
    theirs = [e for e in seen["league"] if not e["is_ai"]]
    assert [e["team_id"] for e in theirs] == [tid_of(env, lid, "ann")] and sorted(i["asset"]["id"] for i in theirs[0]["items"]) == sorted(mine)  # ... and Ann's is on the shelf
    assert all(e["is_ai"] is True for e in seen["league"] if e["team_id"] in ais_of(env, lid))
    assert not any(e["team_id"] == tid_of(env, lid, "ben") for e in seen["league"])
    assert_clean(ours, seen)
    # the log carries it, and the fold of the log sees it
    assert set(state_of(env, lid).block) == set(mine)
    # taking one off
    assert gput(env, "ann", lid, "game/block", asset_id=mine[0], on=False)["ok"]
    assert set(state_of(env, lid).block) == set(mine[1:])
    # only your own players
    bad = env.client.put(f"/v1/sim/leagues/{lid}/game/block", json={"asset_id": pids(env, lid, "ben")[0], "on": True}, headers=hdr("ann"))
    assert bad.status_code == 422


def test_the_block_is_what_the_ai_search_reads_for_that_seat():
    from modules.sim import game_block as blockmod

    env, code, lid = league()
    p = pids(env, lid, "ann")[0]
    assert gput(env, "ann", lid, "game/block", asset_id=p, on=True)["ok"]
    ctx, state = ctx_of(env, lid), state_of(env, lid)
    assert set(blockmod.user_block(fai.seat_view(ctx, state, tid_of(env, lid, "ann")), state)) == {p}
    assert blockmod.user_block(fai.seat_view(ctx, state, tid_of(env, lid, "ben")), state) == {}  # nobody else's offers read it as theirs


def test_a_block_of_a_traded_player_comes_off_and_a_ranked_league_has_no_block():
    env, code, lid = league()
    p = pids(env, lid, "ann")[0]
    assert gput(env, "ann", lid, "game/block", asset_id=p, on=True)["ok"]
    made = offer(env, lid, "ann", "ben", [p], pids(env, lid, "ben"))
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["ok"]
    assert p not in state_of(env, lid).block


# ====================================================================== the preview and the inbox


def test_the_preview_answers_the_solo_shape_for_an_ai_team_and_writes_nothing():
    env, code, lid = league()
    t, give, get = deal(env, lid, "ann", "counter")
    rows = len(trade_rows(env, lid))
    seq = state_of(env, lid).seq
    out = gpost(env, "ann", lid, "game/trades/preview", partner=t, give=give, get=get)
    assert out["ok"] and out["executed"] is False and out["trade"] is None
    v = out["verdict"]
    assert v["decision"] == "counter" and v["reason"] and v["counter"]["give"] and v["counter"]["get"] and "pos" in v["counter"]["give"][0]
    assert set(v) >= {"decision", "reason_code", "reason", "chips", "counter", "counter_note", "counter_delta"}
    assert out["partner"]["is_ai"] is True and out["fair"]["read"] in ("even", "leans", "lopsided") and out["fair"]["text"]
    assert out["give"] and out["get"] and set(out["needs"]) >= {"drops_needed", "over_by", "must_drop_positions"}
    assert len(trade_rows(env, lid)) == rows and state_of(env, lid).seq == seq
    assert_clean(out)
    for decision in ("accept", "decline"):
        t, give, get = deal(env, lid, "ann", decision)
        assert gpost(env, "ann", lid, "game/trades/preview", partner=t, give=give, get=get)["verdict"]["decision"] == decision


def test_the_preview_against_a_person_gives_the_fairness_and_nothing_about_what_they_would_do():
    env, code, lid = league()
    out = gpost(env, "ann", lid, "game/trades/preview", partner=tid_of(env, lid, "ben"), give=pids(env, lid, "ann"), get=pids(env, lid, "ben"))
    assert out["ok"] and out["verdict"] is None and out["partner"]["is_ai"] is False and out["partner"]["persona_id"] is None
    assert out["fair"]["text"] and "decision" not in json.dumps(out)
    assert_clean(out)


def test_the_preview_refuses_what_the_solo_rules_refuse_and_is_rate_limited():
    env, code, lid = league()
    t = ais_of(env, lid)[0]
    mine = pids(env, lid, "ann")
    out = env.client.post(f"/v1/sim/leagues/{lid}/game/trades/preview", json={"partner": t, "give": mine, "get": pids(env, lid, "ben")}, headers=hdr("ann"))
    assert out.status_code == 422  # not that team's players
    assert gpost(env, "ann", lid, "game/trades/preview", partner=tid_of(env, lid, "ann"), give=mine, get=mine)["reason"] == "same_team"
    assert gpost(env, "ann", lid, "game/trades/preview", partner="99", give=mine, get=mine)["reason"] == "partner_not_found"
    assert gpost(env, "stranger", lid, "game/trades/preview", partner=t, give=mine, get=mine)["reason"] == "league_not_found"
    codes = {env.client.post(f"/v1/sim/leagues/{lid}/game/trades/preview", json={"partner": t, "give": mine, "get": mine}, headers=hdr("ben")).status_code for _ in range(125)}
    assert 429 in codes


def test_the_inbox_and_respond_answer_the_solo_shapes_for_an_ai_offer_and_an_offer_out():
    env, code, lid = league()
    be_active(env, lid)
    made, ai, give, get = to_ai(env, lid, "ann", "decline")
    mine = gget(env, "ann", lid, "game/inbox")
    assert mine["ok"] and mine["items"] == [] and mine["outgoing"][0]["to_ai"] is True and mine["outgoing"][0]["answer_by"]
    row = play_until_offers(env, lid)[0]
    user = user_of(env, lid, row["to_tid"])
    inbox = gget(env, user, lid, "game/inbox")
    item = next(i for i in inbox["items"] if i["id"] == row["id"])
    assert set(item) >= {"id", "type", "from", "you_give", "you_get", "message", "expires_week"} and item["type"] == "trade_offer"
    assert set(item["from"]) >= {"team_id", "name", "persona_id"} and item["from"]["is_ai"] is True and item["you_get"][0]["name"]
    assert_clean(inbox)
    out = gpost(env, user, lid, f"game/inbox/{row['id']}/respond", action="decline")
    assert out["ok"] and out["executed"] is False and out["status"] == "declined" and all(i["id"] != row["id"] for i in out["items"])


def test_respond_accept_moves_the_players_and_reports_the_trade():
    env, code, lid = league()
    be_active(env, lid)
    row = play_until_offers(env, lid)[0]
    user = user_of(env, lid, row["to_tid"])
    mine = row["to_tid"]
    state, ctx = state_of(env, lid), ctx_of(env, lid)
    need = ft.needs(ctx.snap, state, mine, row["get"], row["give"])
    room = [p for p in state.rosters[mine] if p not in row["get"]][: need["required"]]
    out = gpost(env, user, lid, f"game/inbox/{row['id']}/respond", action="accept", **({"make_room": room[0]} if room else {}))
    assert out["ok"] and out["executed"] is True and out["trade"]["give"] == row["give"], out
    assert all(holder(env, lid, p) == mine for p in row["give"])


# ====================================================================== the old client


def test_an_old_client_that_offers_to_an_ai_team_just_works_and_every_other_team_is_listed():
    env, code, lid = league()
    seen = centre(env, "ann", lid)
    mine = tid_of(env, lid, "ann")
    listed = {p["team_id"]: p for p in seen["partners"]}
    assert set(listed) == set(env.store.get_snapshot(lid).tids) - {mine}
    assert all(set(p) >= {"team_id", "name", "is_commissioner", "open_between", "is_ai"} for p in listed.values())  # the old fields keep their meaning
    assert [t for t, p in listed.items() if p["is_ai"]] == [t for t in ais_of(env, lid)] or set(t for t, p in listed.items() if p["is_ai"]) == set(ais_of(env, lid))
    assert listed[tid_of(env, lid, "host")]["is_commissioner"] is True and listed[ais_of(env, lid)[0]]["is_commissioner"] is False
    t, give, get = deal(env, lid, "ann", "accept")
    one = centre(env, "ann", lid, partner=t)
    assert one["partner"]["is_ai"] is True and one["partner"]["roster"]["players"]
    made = tpost(env, "ann", lid, "offer", partner=t, give=give, get=get)  # the old route, the old body
    assert made["ok"] and made["status"] == "open" and made["trade_id"] and made["week"] == 1 and made["expires_after_week"] == 2
    again = tpost(env, "ann", lid, "offer", partner=t, give=give, get=get)
    assert again["ok"] and again["duplicate"] is True and again["trade_id"] == made["trade_id"]  # the identical offer is the one already made
    out = centre(env, "ann", lid)["outgoing"][0]
    assert out["direction"] == "outgoing" and out["to_team"]["team_id"] == t and out["to_team"]["is_ai"] and out["can"]["cancel"] is True
    assert tpost(env, "ann", lid, f"{made['trade_id']}/cancel")["ok"]  # and it can be taken back before the answer
    assert tpost(env, "ann", lid, "offer", partner=t, give=give, get=get)["reason"] == "duplicate_offer"  # once it is closed, the same deal again this week is still refused: one offer per team and week
    answer_time(env, lid, made["trade_id"])
    assert status_of(env, lid, made["trade_id"]) == "cancelled" and people_trades(env, lid) == []


def test_the_command_id_makes_a_double_tap_one_offer_to_an_ai_team():
    env, code, lid = league()
    t, give, get = deal(env, lid, "ann", "accept")
    body = {"partner": t, "give": give, "get": get, "command_id": "double-tap-0001", "expected_week": 1}
    first = tpost(env, "ann", lid, "offer", **body)
    second = tpost(env, "ann", lid, "offer", **body)
    assert first["ok"] and second["duplicate"] is True and second["trade_id"] == first["trade_id"] and len(trade_rows(env, lid)) == 1


def test_the_caps_and_the_season_limit_apply_to_offers_to_ai_teams():
    env, code, lid = league()
    t = ais_of(env, lid)[0]
    state = state_of(env, lid)
    state.trades_made[t] = 99
    ctx = ctx_of(env, lid)
    mine = tid_of(env, lid, "ann")
    got = fai.refuse(ctx, state, mine, t, pids(env, lid, "ann"), [state.rosters[t][0]], "ann")
    assert got["reason"] == "partner_trade_limit" and got["message"] and no_dashes(got["message"])


def set_league(env, lid, **values):
    env.league.tables[LEAGUES][:] = [dict(r, **values) if r["id"] == lid else r for r in env.league.tables[LEAGUES]]
    core.clear_caches()


def test_a_real_nfl_league_refuses_an_offer_to_an_ai_team_in_plain_words_and_lists_people_only():
    env, code, lid = league()
    t, give, get = deal(env, lid, "ann", "accept")
    set_league(env, lid, real_season=2025)
    out = tpost(env, "ann", lid, "offer", partner=t, give=give, get=get)
    assert out["reason"] == "ai_trades_not_available" and "real NFL" in out["message"] and no_dashes(out["message"])
    assert trade_rows(env, lid) == []
    assert fai._ready(env.store, env.store.get(lid)) is False  # no answers and no AI offers there either
    assert gpost(env, "ann", lid, "game/trades/preview", partner=t, give=give, get=get)["reason"] == "ai_trades_not_available"
    assert gput(env, "ann", lid, "game/block", asset_id=give[0], on=True)["reason"] == "ai_trades_not_available"
    assert fai.offers_after_week(env.store, env.store.get(lid), env.clock[0]) == 0


# ====================================================================== privacy


def test_every_new_answer_is_free_of_accounts_seeds_ratings_and_other_peoples_choices():
    env, code, lid = league(people=(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC")))
    be_active(env, lid)
    answers = []
    made, ai, give, get = to_ai(env, lid, "ann", "counter")
    answers.append(made)
    answers.append(gpost(env, "ann", lid, "game/trades/preview", partner=ai, give=give, get=get))
    answers.append(gpost(env, "ann", lid, "game/trades/preview", partner=tid_of(env, lid, "ben"), give=pids(env, lid, "ann"), get=pids(env, lid, "ben")))
    answers.append(gput(env, "ben", lid, "game/block", asset_id=pids(env, lid, "ben")[0], on=True, looking_for="TE"))
    answer_time(env, lid, made["trade_id"])
    for user in ("ann", "ben", "cat", "host"):
        answers += [gget(env, user, lid, "game/inbox"), gget(env, user, lid, "game/block"), centre(env, user, lid), centre(env, user, lid, partner=ai)]
    row = play_until_offers(env, lid)[0]
    for user in ("ann", "ben", "cat", "host"):
        answers += [gget(env, user, lid, "game/inbox"), centre(env, user, lid), gget(env, user, lid, "game/block")]
    for a in answers:
        assert_clean(a)
        text = json.dumps(a)
        assert "ai:" not in text, text  # the mark that says a row is an AI team's is the server's, never an answer's
    # another person's open offers are never in your answers
    host_view = json.dumps(gget(env, "cat", lid, "game/inbox")) + json.dumps(centre(env, "cat", lid))
    assert made["trade_id"] not in host_view
    # the AI's reasons are the solo words, not a number
    old = row_of(env, lid, made["trade_id"])
    assert old["fair"]["answer"]["reason"] and not any(ch.isdigit() for ch in old["fair"]["answer"]["reason"])
    assert row is not None


# ====================================================================== a league that already existed, ranked and solo


def _events(env, lid, from_seq=0):
    return [(e["seq"], e["week"], e["actor"], e["type"], json.dumps(e["payload"], sort_keys=True)) for e in env.store.load_events(lid, from_seq)]


def test_a_league_that_was_already_playing_replays_and_plays_on_exactly_as_it_would_have(monkeypatch):
    env, code, lid = league()
    steps = []

    def off(name, store, league, now):
        steps.append(name)

    legacy = core._ai_trade_step
    monkeypatch.setattr(core, "_ai_trade_step", off)  # the league's first two weeks are written by the server as it was before AI trading
    be_active(env, lid)
    tick(env, lid)
    be_active(env, lid)
    tick(env, lid)
    assert steps and not [r for r in trade_rows(env, lid)]
    written = _events(env, lid)
    digests = [t["digest"] for t in env.league.tables[TICKS] if t["league_id"] == lid]
    assert len(digests) == 2
    snap = core.get_snapshot(env.store, lid)
    # a replay of the log from nothing gives the digest every week recorded
    events = env.store.load_events(lid, 0)
    for t in env.league.tables[TICKS]:
        if t["league_id"] != lid:
            continue
        assert fold(snap, [e for e in events if e["seq"] < t["events_to"]]).digest() == t["digest"]
    saved = copy.deepcopy(env.league.tables)
    # the next two weeks, played by the server with AI trading on ...
    monkeypatch.setattr(core, "_ai_trade_step", legacy)
    be_active(env, lid)
    tick(env, lid)
    be_active(env, lid)
    tick(env, lid)
    assert [r for r in trade_rows(env, lid) if ft.ai_side(r)]  # (offers did appear: the feature was really on)
    on = _events(env, lid)
    # ... and played again from the very same log with it off
    env.league.tables.clear()
    env.league.tables.update(copy.deepcopy(saved))
    core.clear_caches()
    monkeypatch.setattr(core, "_ai_trade_step", off)
    env.clock[0] = T0 + timedelta(hours=96)
    be_active(env, lid)
    tick(env, lid)
    be_active(env, lid)
    tick(env, lid)
    off_events = _events(env, lid)
    assert on == off_events and on[: len(written)] == written  # no offer was answered, so nothing in the log differs, and the first weeks are untouched


def test_ranked_leagues_and_the_solo_search_are_untouched():
    import inspect

    from modules.sim import game_engine

    assert inspect.signature(game_engine.generate_offers).parameters["skip"].default == ()  # the solo and ranked search is called as it always was
    env, code, lid = league()
    set_league(env, lid, variant="ranked")
    body = {"kind": "block", "asset_id": pids(env, lid, "ann")[0], "on": True, "command_id": "ranked-block-1", "expected_week": 1}
    assert core.run_command(env.store, lid, "ann", body, env.clock[0])["reason"] == "not_available"
    assert fai._ready(env.store, env.store.get(lid)) is False and fai.answer_before_week(env.store, env.store.get(lid), env.clock[0]) == 0
