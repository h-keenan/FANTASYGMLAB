"""Trades between two people in a private friend league: offers, answers, the log, review, races with the timer, privacy and the SQL gate."""

from __future__ import annotations

import itertools
import json
from datetime import timedelta

import pytest

from modules.sim import friend_rules
from modules.sim import friend_trades as ft
from modules.sim import league_core as core
from modules.sim import league_views, league_worker
from modules.sim.game_state import Emitter, fold
from modules.sim.store import SimStoreError
from modules.sim.league_store import CHANGES, EVENTS, MEMBERS, TRADES, InMemoryLeagueBackend, LeagueStore, iso, parse_time
from tests.test_sim_commissioner import home, log, no_dashes, post
from tests.test_sim_friend_leagues import FORBIDDEN_KEYS, T0, code_of, loader, edit, hdr, join, keys_of, leave, make_app, run_pass, start, state_of, tid_of

H = timedelta(hours=1)
_ids = itertools.count(1)


def cid() -> str:
    return f"cmd{next(_ids):08d}"


class RacingBackend(InMemoryLeagueBackend):
    """An in-memory league whose next write of events first runs ``hook`` (once): another request, or the timer, that lands in the gap."""

    hook = None

    def insert_many(self, table, rows):
        if table == EVENTS and self.hook is not None:
            hook, self.hook = self.hook, None
            hook()
        return super().insert_many(table, rows)


def tapp(**kw):
    return make_app(league_backend=kw.pop("backend", None) or InMemoryLeagueBackend(trades=True), **kw)


def league(*, env=None, review=None, deadline=None, people=(("ann", "Ann FC"), ("ben", "Ben FC"))):
    """A started friend league (host + the people given) whose trade rules were chosen in the lobby. Returns (env, lobby code, league id)."""

    env = env or tapp()
    code = code_of(env)
    for user, team in people:
        assert join(env, code, user, team)["ok"]
    rules = {k: v for k, v in (("trade_review", review), ("trade_deadline", deadline)) if v is not None}
    if rules:
        out = edit(env, code, **rules)
        assert out["ok"], out
    lid = start(env, code)["lobby"]["league_id"]
    got = run_pass(env, env.clock[0])
    assert got["errors"] == [] and got["started"], got
    return env, code, lid


def week(env, lid):
    return state_of(env, lid).week


def tpost(env, user, lid, path, **body):
    body.setdefault("command_id", cid())
    if "expected_week" not in body:
        body["expected_week"] = week(env, lid)
    return env.client.post(f"/v1/sim/leagues/{lid}/trades/{path}", json=body, headers=hdr(user)).json()


def centre(env, user, lid, partner=""):
    return env.client.get(f"/v1/sim/leagues/{lid}/trades", params={"partner": partner} if partner else None, headers=hdr(user)).json()


def pids(env, lid, user, n=1, skip=()):
    """The first ``n`` ordinary players (not kickers or defenses) on a person's active roster, by roster order."""

    snap, state = core.get_snapshot(env.store, lid), state_of(env, lid)
    out = [p for p in state.rosters[tid_of(env, lid, user)] if snap.players[p].pos not in ("K", "DEF") and p not in skip]
    assert len(out) >= n
    return out[:n]


def offer(env, lid, frm, to, give=None, get=None, **extra):
    give = give if give is not None else pids(env, lid, frm)
    get = get if get is not None else pids(env, lid, to)
    return tpost(env, frm, lid, "offer", partner=tid_of(env, lid, to), give=give, get=get, **extra)


def tick(env, lid):
    due = parse_time(env.store.get(lid)["next_due_at"])
    env.clock[0] = due
    got = run_pass(env, due)
    assert got["errors"] == [] and got["ticked"], got
    return due


def be_here(env, lid, user, partner):
    """The person does something this week (an offer they take back), so their seat is theirs and no AI GM touches the roster."""

    made = offer(env, lid, user, partner)
    assert made["ok"] and tpost(env, user, lid, f"{made['trade_id']}/cancel")["ok"], made


def seat_of(env, lid, user):
    return state_of(env, lid).seats[tid_of(env, lid, user)]


def people_trades(env, lid):
    """The trades between people in the league log (the AI GMs trade among themselves in the same log)."""

    return [e for e in env.store.load_events(lid, 0) if e["type"] == "trade" and e["payload"].get("source") == "people"]


def holder(env, lid, pid):
    return state_of(env, lid).owner_map().get(pid)


def trade_rows(env, lid):
    return [r for r in env.league.tables.get(TRADES, []) if r["league_id"] == lid]


def people_offers(env, lid):
    """The offers people made, oldest first. AI teams send offers of their own (no ``from_user``), and which ones they send differs from league to
    league, so a test that counts or takes the first row must not see them."""

    return [r for r in trade_rows(env, lid) if r["from_user"] is not None]


def status_of(env, lid, trade_id):
    return next(r["status"] for r in env.league.tables[TRADES] if r["id"] == trade_id)


def assert_clean(*answers):
    for a in answers:
        text = json.dumps(a)
        assert not (set(keys_of(a)) & FORBIDDEN_KEYS), set(keys_of(a)) & FORBIDDEN_KEYS
        for who in ("ann", "ben", "host", "cat"):
            assert f'"{who}"' not in text, who  # an account id is never in an answer


# ===================================================================== rules in the lobby


def _rules(env, lid):
    """The league's stored rules without its crest slots (modules/sim/crest_slots.py): a friends league now carries its slots beside its rules."""

    return {k: v for k, v in (env.store.get(lid)["rules"] or {}).items() if k != "crest"}


def test_the_lobby_offers_a_trade_deadline_and_a_review_and_the_league_keeps_them_locked():
    env = tapp()
    code = code_of(env)
    join(env, code)
    lob = env.client.get(f"/v1/sim/lobbies/{code}", headers=hdr("host")).json()["lobby"]
    rules = lob["rules"]
    assert rules["trade_deadline"]["current"] == 10 and rules["trade_review"]["current"] == "none"
    assert [c["id"] for c in rules["trade_deadline"]["choices"]] == [6, 8, 10, 12, "none"]
    assert rules["trade_deadline"]["choices"][-1]["text"] == "No deadline until the playoffs"
    assert [c["id"] for c in rules["trade_review"]["choices"]] == ["none", "commissioner"] and rules["trade_review"]["editable"] is True
    out = edit(env, code, trade_deadline="none", trade_review="commissioner")
    assert [c["field"] for c in out["changed"]] == ["trade_deadline", "trade_review"] and all(no_dashes(c["to_text"]) for c in out["changed"])
    lines = [c["summary"] for c in env.client.get(f"/v1/sim/lobbies/{code}", headers=hdr("ann")).json()["lobby"]["changes"]]
    assert lines[-1].startswith("The commissioner changed Trade deadline from After week 10 to No deadline until the playoffs; Trade review from")
    for bad in ({"trade_deadline": 7}, {"trade_deadline": True}, {"trade_deadline": "never"}, {"trade_review": "everyone"}, {"trade_review": 1}):
        assert env.client.post(f"/v1/sim/lobbies/{code}/settings", json=bad, headers=hdr("host")).status_code == 422, bad
    lid = start(env, code)["lobby"]["league_id"]
    run_pass(env, T0)
    fr = home(env, lid)["friend"]["rules"]
    assert fr["trade_deadline"] == {"current": "none", "text": "No deadline until the playoffs", "locked": True}
    assert fr["trade_review"]["current"] == "commissioner" and fr["trade_review"]["locked"] is True
    assert edit(env, code, trade_review="none")["reason"] == "lobby_started"
    assert env.store.get(lid)["rules"]["trade_review"] == "commissioner"


def test_a_league_that_never_set_the_trade_rules_plays_the_engine_deadline_and_no_review():
    env, code, lid = league()
    assert _rules(env, lid) == {}  # changed with the crest slots: the league stores only its slots, no trade rule
    rules = friend_rules.stored(env.store.get(lid))
    assert rules["trade_deadline"] == 10 and rules["trade_review"] == "none"
    assert centre(env, "ann", lid)["rules"]["deadline"]["text"] == "After week 10"


def test_a_commissioner_not_available_block_lists_neither_trades_nor_waivers():
    env, code, lid = league()
    assert "trades" not in home(env, lid)["friend"]["commissioner"]["not_available"]
    assert "waivers" not in home(env, lid)["friend"]["commissioner"]["not_available"]


# ========================================================================= the happy path


def test_an_offer_is_answered_and_the_trade_is_in_the_log_for_everyone():
    env, code, lid = league()
    a, b = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    give, get = pids(env, lid, "ann", 1), pids(env, lid, "ben", 1)
    made = offer(env, lid, "ann", "ben", give, get)
    assert made["ok"] and made["duplicate"] is False and made["status"] == "open" and made["expires_after_week"] == 2
    tid = made["trade_id"]
    seen = centre(env, "ben", lid, partner=a)
    assert seen["ok"] and [o["id"] for o in seen["incoming"]] == [tid] and seen["outgoing"] == [] and seen["counters"] == {"incoming": 1, "outgoing": 0, "waiting": 0}
    o = seen["incoming"][0]
    assert o["direction"] == "incoming" and o["can"]["accept"] and o["can"]["decline"] and o["can"]["counter"] and not o["can"]["cancel"]
    assert [p["id"] for p in o["give"]] == give and [p["id"] for p in o["get"]] == get
    assert {"id", "name", "pos", "team", "bye_week", "projection", "grade", "status"} <= set(o["give"][0])
    assert o["fair"]["read"] in ("even", "leans", "lopsided") and o["fair"]["text"].startswith("By the league's market values")
    assert seen["partner"]["team_id"] == a and {p["id"] for p in seen["partner"]["roster"]["players"]} >= set(give)
    assert {p["id"] for p in seen["you"]["roster"]["players"]} >= set(get) and seen["partners"] and not any(p["team_id"] == b for p in seen["partners"])
    assert home(env, lid, "ben")["trades"]["incoming"] == 1 and home(env, lid, "ann")["trades"]["outgoing"] == 1
    assert home(env, lid, "host")["trades"] == {"incoming": 0, "outgoing": 0, "waiting": 0, "deadline": "After week 10", "review": "none"}
    done = tpost(env, "ben", lid, f"{tid}/accept")
    assert done["ok"] and done["status"] == "accepted" and done["duplicate"] is False
    state = state_of(env, lid)
    assert [holder(env, lid, p) for p in give] == [b] and [holder(env, lid, p) for p in get] == [a]
    assert sorted(sum((state.rosters[t] for t in state.rosters), [])) == sorted(set(sum((state.rosters[t] for t in state.rosters), [])))  # nobody is on two teams
    line = [c for c in home(env, lid, "host")["friend"]["changes"] if c["kind"] == "trade_accepted"]
    assert len(line) == 1 and no_dashes(line[0]["summary"]) and "Ann FC sent" in line[0]["summary"] and "Ben FC sent" in line[0]["summary"]
    assert "Market read:" in line[0]["summary"] and "{team" not in line[0]["summary"]
    feed = centre(env, "host", lid)["league"]
    assert [t["id"] for t in feed] == [tid] and feed[0]["status"] == "accepted" and feed[0]["direction"] == "league"
    assert home(env, lid, "ben")["trades"]["incoming"] == 0
    assert_clean(made, seen, done, feed, home(env, lid, "host"))
    ev = people_trades(env, lid)
    assert len(ev) == 1 and ev[0]["payload"]["key"] == f"p:{tid}" and ev[0]["payload"]["source"] == "people" and ev[0]["actor"] == b


def test_replaying_the_log_gives_the_same_digest_and_a_week_after_the_trade_plays_on():
    env, code, lid = league()
    made = offer(env, lid, "ann", "ben")
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["ok"]
    snap = core.get_snapshot(env.store, lid)
    live = state_of(env, lid)
    assert fold(snap, env.store.load_events(lid, 0)).digest() == live.digest()
    tick(env, lid)
    assert fold(snap, env.store.load_events(lid, 0)).digest() == state_of(env, lid).digest() == env.store.ticks(lid)[-1]["digest"]


def test_the_players_who_left_are_taken_out_of_the_lineup_and_a_tick_fills_the_hole():
    env, code, lid = league()
    a = tid_of(env, lid, "ann")
    snap, state = core.get_snapshot(env.store, lid), state_of(env, lid)
    starter = next(p for _, p in state.lineups[a] if p and snap.players[p].pos not in ("K", "DEF"))
    made = offer(env, lid, "ann", "ben", [starter], pids(env, lid, "ben"))
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["ok"]
    assert starter not in {p for _, p in state_of(env, lid).lineups[a]}
    tick(env, lid)
    assert starter not in {p for _, p in state_of(env, lid).lineups[a]} and any(p for _, p in state_of(env, lid).lineups[a])


def test_a_person_the_ai_had_taken_over_is_back_when_they_accept():
    env, code, lid = league()
    tick(env, lid)
    tick(env, lid)
    b = tid_of(env, lid, "ben")
    assert state_of(env, lid).seats[b]["mode"] == "autopilot"
    made = offer(env, lid, "ann", "ben")
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["ok"]
    assert state_of(env, lid).seats[b]["mode"] == "human"


def test_a_counter_declines_the_offer_and_makes_a_new_one_linked_to_it():
    env, code, lid = league()
    a, b = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    first = offer(env, lid, "ann", "ben")
    mine = pids(env, lid, "ben", 2)
    got = pids(env, lid, "ann", 2)
    c = tpost(env, "ben", lid, f"{first['trade_id']}/counter", give=mine, get=got)
    assert c["ok"] and c["countered"] == first["trade_id"] and c["status"] == "open"
    rows = {r["id"]: r for r in people_offers(env, lid)}
    assert rows[first["trade_id"]]["status"] == "declined" and rows[first["trade_id"]]["closed_reason"] == "countered"
    assert rows[first["trade_id"]]["countered_by"] == c["trade_id"] and rows[c["trade_id"]]["counter_of"] == first["trade_id"]
    assert rows[c["trade_id"]]["from_tid"] == b and rows[c["trade_id"]]["to_tid"] == a
    seen = centre(env, "ann", lid)
    assert [o["id"] for o in seen["incoming"]] == [c["trade_id"]] and seen["incoming"][0]["counter_of"] == first["trade_id"]
    assert [o["closed_text"] for o in seen["recent"]] == ["Declined with a counter offer."]
    assert tpost(env, "ben", lid, f"{first['trade_id']}/accept")["reason"] == "offer_closed"
    assert tpost(env, "ann", lid, f"{c['trade_id']}/accept")["ok"]
    assert [holder(env, lid, p) for p in mine] == [a] * 2 and [holder(env, lid, p) for p in got] == [b] * 2


def test_a_counter_that_cannot_be_made_leaves_the_offer_open():
    env, code, lid = league()
    first = offer(env, lid, "ann", "ben")
    bad = tpost(env, "ben", lid, f"{first['trade_id']}/counter", give=pids(env, lid, "ann"), get=pids(env, lid, "ben"))  # the players are on the wrong teams
    assert bad["reason"] == "players_moved" and status_of(env, lid, first["trade_id"]) == "open"


def test_cancel_and_decline_are_idempotent_and_private_to_the_two_people():
    env, code, lid = league()
    one, two = offer(env, lid, "ann", "ben"), offer(env, lid, "ben", "ann")
    assert tpost(env, "host", lid, f"{one['trade_id']}/cancel")["reason"] == "offer_not_found"  # a third person cannot even tell it exists
    assert tpost(env, "ben", lid, f"{one['trade_id']}/cancel")["reason"] == "not_offerer"
    assert tpost(env, "ann", lid, f"{one['trade_id']}/decline")["reason"] == "not_recipient"
    c = cid()
    first = tpost(env, "ann", lid, f"{one['trade_id']}/cancel", command_id=c)
    again = tpost(env, "ann", lid, f"{one['trade_id']}/cancel", command_id=c)
    assert first["ok"] and first["duplicate"] is False and again["ok"] and again["duplicate"] is True
    assert tpost(env, "ann", lid, f"{one['trade_id']}/cancel")["reason"] == "offer_closed"
    d = cid()
    assert tpost(env, "ann", lid, f"{two['trade_id']}/decline", command_id=d)["ok"]
    assert tpost(env, "ann", lid, f"{two['trade_id']}/decline", command_id=d)["duplicate"] is True
    assert tpost(env, "ann", lid, f"{two['trade_id']}/accept")["reason"] == "offer_closed"
    assert state_of(env, lid).trades_made == {t: 0 for t in state_of(env, lid).trades_made}


def test_double_taps_are_the_same_offer_and_the_same_accept():
    env, code, lid = league()
    c = cid()
    one = offer(env, lid, "ann", "ben", command_id=c)
    two = offer(env, lid, "ann", "ben", command_id=c)
    assert one["trade_id"] == two["trade_id"] and two["duplicate"] is True and len(people_offers(env, lid)) == 1
    d = cid()
    first = tpost(env, "ben", lid, f"{one['trade_id']}/accept", command_id=d)
    second = tpost(env, "ben", lid, f"{one['trade_id']}/accept", command_id=d)
    assert first["ok"] and second["ok"] and second["duplicate"] is True
    assert len(people_trades(env, lid)) == 1


# ========================================================================= every refusal


def test_malformed_bodies_are_422_and_nothing_is_stored():
    env, code, lid = league()
    b = tid_of(env, lid, "ben")
    mine, theirs = pids(env, lid, "ann"), pids(env, lid, "ben")
    ok = {"command_id": cid(), "expected_week": 1, "partner": b, "give": mine, "get": theirs}
    url = f"/v1/sim/leagues/{lid}/trades/offer"
    cases = [{**ok, "command_id": "x"}, {**ok, "command_id": 5}, {k: v for k, v in ok.items() if k != "command_id"}, {k: v for k, v in ok.items() if k != "expected_week"},
             {**ok, "expected_week": "1"}, {**ok, "expected_week": True}, {**ok, "partner": 3}, {**ok, "partner": ""}, {**ok, "give": []}, {**ok, "get": "p"},
             {**ok, "give": [1]}, {**ok, "give": mine * 2}, {**ok, "give": ["nobody-here"]}, {**ok, "give": ["pick:2027:1:1"]}, {**ok, "drops": "x"},
             {**ok, "drops": ["a"] * 5}, {**ok, "drops": [theirs[0]] * 2}]
    for body in cases:
        assert env.client.post(url, json=body, headers=hdr("ann")).status_code == 422, body
    assert env.client.post(url, json=[1], headers=hdr("ann")).status_code == 422
    assert env.client.post(f"/v1/sim/leagues/{lid}/trades/{'0' * 8}-0000-4000-8000-{'0' * 12}/accept", json={"command_id": cid()}, headers=hdr("ben")).status_code == 422
    assert people_offers(env, lid) == []


def test_every_refusal_has_a_reason_and_a_message():
    env, code, lid = league(people=(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC")))
    a, b = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    mine, theirs = pids(env, lid, "ann"), pids(env, lid, "ben")
    state = state_of(env, lid)
    ai = next(t for t in state.rosters if t not in state.seats)
    assert tpost(env, "ann", lid, "offer", partner=a, give=mine, get=theirs)["reason"] == "same_team"
    assert "can only" in tpost(env, "ann", lid, "offer", partner=ai, give=mine, get=pids(env, lid, "ben"))["detail"]  # an AI team is a partner now: ben's players are not on its roster
    assert tpost(env, "ann", lid, "offer", partner="99", give=mine, get=theirs)["reason"] == "partner_not_found"
    assert tpost(env, "ann", lid, "offer", partner=b, give=theirs, get=mine)["reason"] == "players_moved"
    assert tpost(env, "ann", lid, "offer", partner=b, give=mine, get=theirs, expected_week=7)["reason"] == "week_mismatch"
    five = pids(env, lid, "ann", 5)
    assert tpost(env, "ann", lid, "offer", partner=b, give=five, get=theirs)["reason"] == "too_many_assets"
    for reason in ("same_team", "ai_trades_not_available", "partner_not_found", "players_moved", "week_mismatch", "too_many_assets"):
        assert ft.MESSAGES[reason]
    out = tpost(env, "ann", lid, "offer", partner="99", give=mine, get=theirs)
    assert out["ok"] is False and out["message"] and no_dashes(out["message"])
    assert people_offers(env, lid) == []


def test_the_caps_per_person_per_pair_and_per_week():
    env, code, lid = league(people=(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC")))
    ann = pids(env, lid, "ann", 8)
    ben, cat = pids(env, lid, "ben", 8), pids(env, lid, "cat", 8)
    assert offer(env, lid, "ann", "ben", [ann[0]], [ben[0]])["ok"] and offer(env, lid, "ann", "ben", [ann[1]], [ben[1]])["ok"]
    assert offer(env, lid, "ann", "ben", [ann[2]], [ben[2]])["reason"] == "offer_cap_pair"
    assert offer(env, lid, "ben", "ann", [ben[3]], [ann[3]])["reason"] == "offer_cap_pair"  # the other direction counts too
    assert offer(env, lid, "ann", "cat", [ann[2]], [cat[0]])["ok"] and offer(env, lid, "ann", "cat", [ann[3]], [cat[1]])["ok"]
    assert offer(env, lid, "ann", "cat", [ann[4]], [cat[2]])["reason"] == "offer_cap_pair"
    env2, _, lid2 = league(people=(("ann", "Ann FC"), ("ben", "Ben FC")))
    made = []
    for i in range(ft.MAX_OFFERS_PER_WEEK):  # cancel each one: opening and cancelling endlessly is still capped (a probe of the market read)
        out = offer(env2, lid2, "ann", "ben", [pids(env2, lid2, "ann", i + 1)[i]], [pids(env2, lid2, "ben", i + 1)[i]])
        assert out["ok"], (i, out)
        assert tpost(env2, "ann", lid2, f"{out['trade_id']}/cancel")["ok"]
    assert offer(env2, lid2, "ann", "ben")["reason"] == "offers_per_week"
    tick(env2, lid2)
    assert offer(env2, lid2, "ann", "ben")["ok"]


def test_the_open_offers_per_person_cap():
    env, code, lid = league(people=(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC"), ("dan", "Dan FC")))
    ann = pids(env, lid, "ann", 8)
    others = {u: pids(env, lid, u, 8) for u in ("ben", "cat", "dan")}
    n = 0
    for u in ("ben", "cat", "dan"):
        for i in range(ft.MAX_OPEN_PER_PAIR):
            out = offer(env, lid, "ann", u, [ann[n % 8]], [others[u][i]])
            n += 1
            if n > ft.MAX_OPEN_PER_PERSON:
                assert out["reason"] == "offer_cap_person"
            else:
                assert out["ok"], out


def test_the_game_cutoff_and_a_stale_week_close_offers_and_accepts_but_not_a_decline():
    env, code, lid = league()
    made = offer(env, lid, "ann", "ben")
    due = parse_time(env.store.get(lid)["next_due_at"])
    env.clock[0] = due - timedelta(minutes=3)
    locked = offer(env, lid, "ann", "ben")
    assert locked["reason"] == "week_locked" and locked["next_due_at"]
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["reason"] == "week_locked"
    assert holder(env, lid, ft.rows_of(env.store, lid)[0]["give"][0]) == tid_of(env, lid, "ann")
    assert tpost(env, "ben", lid, f"{made['trade_id']}/decline")["ok"]  # nothing here touches the league log
    env.clock[0] = T0
    assert tpost(env, "ann", lid, "offer", partner=tid_of(env, lid, "ben"), give=pids(env, lid, "ann"), get=pids(env, lid, "ben"), expected_week=2)["reason"] == "week_mismatch"


def test_strangers_get_the_same_answer_as_for_a_league_that_does_not_exist_and_people_who_left_are_told_so():
    env, code, lid = league()
    ghost = tpost(env, "nobody", lid, "offer", partner="1", give=["a"], get=["b"], expected_week=1)
    assert ghost["reason"] == "league_not_found" and env.client.get(f"/v1/sim/leagues/{lid}/trades", headers=hdr("nobody")).json()["reason"] == "league_not_found"
    missing = "00000000-0000-4000-8000-000000000000"
    assert tpost(env, "ann", missing, "offer", partner="1", give=["a"], get=["b"], expected_week=1)["reason"] == "league_not_found"
    assert leave(env, code, "ann")["ok"]
    assert centre(env, "ann", lid)["reason"] == "left_league"  # somebody who was in the league is told, a stranger is not


@pytest.mark.parametrize("how", ["offer", "counter", "decline", "cancel", "agree"])
def test_every_trade_command_gives_a_returning_person_their_team_back(how):
    """An AI GM runs both seats after weeks away. A person who comes back through the trade desk is back: before this an AI GM went on running
    the team and could drop or trade the player they had just offered."""

    env, code, lid = league(review="commissioner" if how == "agree" else None, people=(("ann", "Ann FC"), ("ben", "Ben FC")))
    waiting = None
    for _ in range(3):
        tick(env, lid)
    assert seat_of(env, lid, "ann")["mode"] == seat_of(env, lid, "ben")["mode"] == "autopilot"
    waiting = offer(env, lid, "ann", "ben")
    assert waiting["ok"] and seat_of(env, lid, "ann")["mode"] == "human" and seat_of(env, lid, "ann")["active_week"] == week(env, lid)
    who, path = {"offer": ("ann", None), "counter": ("ben", "counter"), "decline": ("ben", "decline"), "cancel": ("ann", "cancel"), "agree": ("ben", "accept")}[how]
    if path:
        body = {"give": pids(env, lid, "ben"), "get": pids(env, lid, "ann")} if path == "counter" else {}
        out = tpost(env, who, lid, f"{waiting['trade_id']}/{path}", **body)
        assert out["ok"], out
        assert seat_of(env, lid, who)["mode"] == "human"
    ben = seat_of(env, lid, "ben")["mode"]
    assert ben == ("human" if who == "ben" else "autopilot")  # nobody else's seat changes hands
    tick(env, lid)
    assert seat_of(env, lid, who)["missed"] == 0
    if how == "offer":  # and the AI GM left the offered player alone
        assert holder(env, lid, people_offers(env, lid)[0]["give"][0]) == tid_of(env, lid, "ann")


def test_a_repeated_offer_and_an_answer_in_the_cutoff_write_nothing_to_the_log():
    env, code, lid = league()
    first = offer(env, lid, "ann", "ben", command_id="same-offer-1")
    seq = state_of(env, lid).seq
    again = offer(env, lid, "ann", "ben", command_id="same-offer-1")
    assert again["duplicate"] is True and again["trade_id"] == first["trade_id"] and state_of(env, lid).seq == seq
    env.clock[0] = parse_time(env.store.get(lid)["next_due_at"]) - timedelta(minutes=1)
    assert tpost(env, "ben", lid, f"{first['trade_id']}/decline")["ok"]
    assert state_of(env, lid).seq == seq and seat_of(env, lid, "ben")["active_week"] != week(env, lid)


def test_trades_are_closed_in_the_playoffs_and_after_the_deadline():
    env, code, lid = league(deadline=6)
    for _ in range(5):
        tick(env, lid)
    assert week(env, lid) == 6
    late = offer(env, lid, "ann", "ben")
    assert late["ok"]
    be_here(env, lid, "ben", "ann")  # both people are back, so no AI GM moves either player before the game
    tick(env, lid)
    assert week(env, lid) == 7
    assert status_of(env, lid, late["trade_id"]) in ("open", "expired")  # nothing read it yet
    seen = centre(env, "ben", lid)
    assert seen["open"] is False and seen["closed"] == "trade_deadline_passed" and seen["incoming"] == []
    assert status_of(env, lid, late["trade_id"]) == "expired" and people_offers(env, lid)[0]["closed_reason"] == "trade_deadline_passed"
    assert offer(env, lid, "ann", "ben")["reason"] == "trade_deadline_passed"
    assert tpost(env, "ben", lid, f"{late['trade_id']}/accept")["reason"] == "offer_closed"


def test_with_no_deadline_trading_runs_to_the_last_regular_week_and_then_stops():
    env, code, lid = league(deadline="none")
    for _ in range(13):
        tick(env, lid)
    assert week(env, lid) == 14 and centre(env, "ann", lid)["open"] is True
    last = offer(env, lid, "ann", "ben")
    assert last["ok"]
    be_here(env, lid, "ben", "ann")  # both people are back, so no AI GM moves either player before the game
    tick(env, lid)
    assert state_of(env, lid).status == "playoffs"
    assert offer(env, lid, "ann", "ben")["reason"] == "trades_closed"
    assert centre(env, "ben", lid)["incoming"] == [] and status_of(env, lid, last["trade_id"]) == "expired"


# ======================================================================= expiry by games


def test_an_offer_lives_through_one_game_and_is_gone_when_the_second_has_been_played():
    env, code, lid = league()
    made = offer(env, lid, "ann", "ben")
    tick(env, lid)
    seen = centre(env, "ben", lid)
    mine = [o for o in seen["incoming"] if "ai" not in o]  # (AI teams send offers of their own after a game: they are not this test's)
    assert [o["id"] for o in mine] == [made["trade_id"]] and mine[0]["games_left"] == 1
    tick(env, lid)
    assert [o for o in centre(env, "ben", lid)["incoming"] if "ai" not in o] == [] and status_of(env, lid, made["trade_id"]) == "expired"
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["reason"] == "offer_closed"
    assert [o["closed_text"] for o in centre(env, "ben", lid)["recent"] if "ai" not in o] == ["The offer ran out."]


def test_a_paused_league_takes_and_answers_offers_and_nothing_runs_out_by_the_clock():
    env, code, lid = league()
    made = offer(env, lid, "ann", "ben")
    assert post(env, "host", lid, "pause")["ok"]
    env.clock[0] = T0 + timedelta(days=60)
    assert ft.sweep(env.store, env.clock[0]) == 1 and status_of(env, lid, made["trade_id"]) == "open"
    other = offer(env, lid, "ben", "ann", pids(env, lid, "ben", 2)[1:], pids(env, lid, "ann", 2)[1:])
    assert other["ok"] and centre(env, "ann", lid)["paused"] is True
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["ok"] and tpost(env, "ann", lid, f"{other['trade_id']}/decline")["ok"]
    assert state_of(env, lid).week == 1


# ================================================================ rosters: overflow and drops


def test_a_side_that_would_end_over_the_limit_must_name_who_it_drops_when_offering():
    env, code, lid = league()
    a = tid_of(env, lid, "ann")
    state = state_of(env, lid)
    assert len(state.rosters[a]) == 14
    give, get = pids(env, lid, "ann", 1), pids(env, lid, "ben", 4)  # +3: 17 players, the limit is 16
    out = offer(env, lid, "ann", "ben", give, get)
    assert out["reason"] == "roster_full" and out["need_drops"] == 1 and out["over_by"] == 1 and out["team_id"] == a and out["message"]
    keep = pids(env, lid, "ann", 3, skip=give)
    assert offer(env, lid, "ann", "ben", give, get, drops=[keep[0], keep[1]])["reason"] == "too_many_drops"
    elsewhere = pids(env, lid, "ben", 6, skip=get)[0]  # a player on the other team who is not in the deal
    assert offer(env, lid, "ann", "ben", give, get, drops=[elsewhere])["reason"] == "drops_invalid" and people_offers(env, lid) == []
    ok = offer(env, lid, "ann", "ben", give, get, drops=[keep[0]])
    assert ok["ok"], ok
    assert people_offers(env, lid)[0]["from_drops"] == [keep[0]]
    accepted = tpost(env, "ben", lid, f"{ok['trade_id']}/accept")
    assert accepted["ok"], accepted
    state = state_of(env, lid)
    assert len(state.rosters[a]) == 16 and holder(env, lid, keep[0]) is None  # the named player is released, nobody else
    assert [holder(env, lid, p) for p in get] == [a] * 4


# ====================================================== other things that happen at the same time


def test_the_same_player_in_two_offers_goes_to_whoever_accepts_first():
    env, code, lid = league(people=(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC")))
    star = pids(env, lid, "ann")
    to_ben = offer(env, lid, "ann", "ben", star, pids(env, lid, "ben"))
    to_cat = offer(env, lid, "ann", "cat", star, pids(env, lid, "cat"))
    assert to_ben["ok"] and to_cat["ok"]
    assert tpost(env, "cat", lid, f"{to_cat['trade_id']}/accept")["ok"]
    late = tpost(env, "ben", lid, f"{to_ben['trade_id']}/accept")
    assert late["reason"] == "offer_closed" and late["closed_reason"] == "players_moved" and late["message"] and status_of(env, lid, to_ben["trade_id"]) == "void"
    assert holder(env, lid, star[0]) == tid_of(env, lid, "cat")
    assert len(people_trades(env, lid)) == 1


def test_two_accepts_at_the_same_moment_make_one_trade():
    backend = RacingBackend(trades=True)
    env, code, lid = league(env=tapp(backend=backend))
    made = offer(env, lid, "ann", "ben")
    second: list = []
    backend.hook = lambda: second.append(tpost(env, "ben", lid, f"{made['trade_id']}/accept"))  # a second device, in the gap before the first writes
    first = tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    assert first["ok"] and first["status"] == "accepted" and second[0]["reason"] == "offer_closed"
    assert len(people_trades(env, lid)) == 1


def test_an_accept_and_the_weekly_tick_at_the_same_moment_the_tick_first():
    backend = RacingBackend(trades=True)
    env, code, lid = league(env=tapp(backend=backend))
    made = offer(env, lid, "ann", "ben")
    due = parse_time(env.store.get(lid)["next_due_at"])
    env.clock[0] = due - H
    backend.hook = lambda: run_pass(env, due)  # the week is played in the gap between the accept's check and its write
    out = tpost(env, "ben", lid, f"{made['trade_id']}/accept", expected_week=1)
    assert out["reason"] == "week_mismatch" and out["week"] == 2
    assert status_of(env, lid, made["trade_id"]) == "open" and not people_trades(env, lid)
    env.clock[0] = due
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["ok"]
    snap = core.get_snapshot(env.store, lid)
    assert fold(snap, env.store.load_events(lid, 0)).digest() == state_of(env, lid).digest()


def test_an_accept_and_the_weekly_tick_at_the_same_moment_the_accept_first():
    backend = RacingBackend(trades=True)
    env, code, lid = league(env=tapp(backend=backend))
    made = offer(env, lid, "ann", "ben")
    a, b = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    give, get = people_offers(env, lid)[0]["give"], people_offers(env, lid)[0]["get"]
    due = parse_time(env.store.get(lid)["next_due_at"])
    answers: list = []

    def accept_now():
        env.clock[0] = due - H
        answers.append(tpost(env, "ben", lid, f"{made['trade_id']}/accept"))
        env.clock[0] = due

    backend.hook = accept_now  # lands between the tick's reading of the log and its write
    env.clock[0] = due
    got = run_pass(env, due)
    assert got["errors"] == [] and got["ticked"] == [{"league": lid, "result": "ran"}]
    assert answers[0]["ok"]
    state = state_of(env, lid)
    assert state.week == 2 and holder(env, lid, give[0]) == b and holder(env, lid, get[0]) == a
    events = env.store.load_events(lid, 0)
    theirs, advanced = people_trades(env, lid), [e for e in events if e["type"] == "week_advanced"]  # AI GMs may trade among themselves the same night
    assert len(theirs) == 1 and len(advanced) == 1 and theirs[0]["seq"] < advanced[0]["seq"]
    assert [e["seq"] for e in events] == sorted(e["seq"] for e in events)
    assert fold(core.get_snapshot(env.store, lid), events).digest() == state.digest() == env.store.ticks(lid)[-1]["digest"]


def release_player(env, lid, user, pid):
    """The player leaves his team by a road no command guards (the log gets his release, as an AI GM's would write it)."""

    snap, state = core.get_snapshot(env.store, lid), state_of(env, lid)
    em = Emitter(state, snap)
    em.emit(state.week, "engine", "cut", team=tid_of(env, lid, user), pid=pid, reason="cut")
    env.store.append_events(lid, em.events)


def test_an_accept_and_a_release_of_one_of_the_players_at_the_same_moment():
    backend = RacingBackend(trades=True)
    env, code, lid = league(env=tapp(backend=backend))
    made = offer(env, lid, "ann", "ben")
    mine = people_offers(env, lid)[0]["get"][0]  # ben's player in the deal

    backend.hook = lambda: release_player(env, lid, "ben", mine)
    out = tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    assert out["reason"] == "players_moved" and status_of(env, lid, made["trade_id"]) == "void"
    assert not people_trades(env, lid)


def test_a_waiver_claim_that_drops_a_player_in_an_open_offer_ends_the_offer_at_the_tick():
    env, code, lid = league()
    made = offer(env, lid, "ann", "ben")
    theirs = people_offers(env, lid)[0]["get"][0]
    state = state_of(env, lid)
    snap = core.get_snapshot(env.store, lid)
    pos = snap.players[theirs].pos
    free = next(p for p in state.free_agents(snap) if snap.players[p].pos == pos)
    out = env.client.post(f"/v1/sim/leagues/{lid}/commands", json={"kind": "claim", "command_id": cid(), "expected_week": 1, "add": free, "drop": theirs}, headers=hdr("ben")).json()
    assert out["ok"], out
    tick(env, lid)
    assert holder(env, lid, theirs) is None
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["reason"] in ("offer_closed", "players_moved")
    assert status_of(env, lid, made["trade_id"]) == "void" and not people_trades(env, lid)


# =================================================================== seats change


def test_a_person_who_leaves_ends_every_open_offer_that_names_them():
    env, code, lid = league(people=(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC")))
    to_ben = offer(env, lid, "ann", "ben")
    from_ben = offer(env, lid, "ben", "cat")
    keep = offer(env, lid, "ann", "cat")
    assert leave(env, code, "ben")["ok"]
    seen = centre(env, "ann", lid)
    assert [o["id"] for o in seen["outgoing"]] == [keep["trade_id"]]
    assert status_of(env, lid, to_ben["trade_id"]) == "void" and status_of(env, lid, from_ben["trade_id"]) == "void"
    assert {r["closed_reason"] for r in people_offers(env, lid) if r["status"] == "void"} == {"seat_changed"}
    assert tpost(env, "cat", lid, f"{from_ben['trade_id']}/accept")["reason"] == "offer_closed"
    recent = [o for o in centre(env, "ann", lid)["recent"] if o["id"] == to_ben["trade_id"]]
    assert [o["closed_text"] for o in recent] == [ft.MESSAGES["seat_changed"]] and seen["incoming"] == []


@pytest.mark.parametrize("tool", ["remove", "hand-to-ai"])
def test_the_commissioner_removing_or_handing_a_seat_to_an_ai_ends_that_persons_offers(tool):
    env, code, lid = league()
    made = offer(env, lid, "ann", "ben")
    out = offer(env, lid, "ben", "ann")
    assert post(env, "host", lid, f"teams/{tid_of(env, lid, 'ben')}/{tool}")["ok"]
    assert tpost(env, "ann", lid, f"{made['trade_id']}/cancel")["reason"] == "offer_closed"
    assert centre(env, "ann", lid)["incoming"] == [] and {r["status"] for r in people_offers(env, lid)} == {"void"}
    assert out["ok"] and tpost(env, "ann", lid, f"{out['trade_id']}/decline")["reason"] == "offer_closed"


def test_a_new_person_in_a_seat_does_not_inherit_the_old_persons_offers():
    env, code, lid = league()
    made = offer(env, lid, "ann", "ben")
    b = tid_of(env, lid, "ben")
    assert post(env, "host", lid, f"teams/{b}/hand-to-ai")["ok"] and post(env, "host", lid, f"teams/{b}/open")["ok"]
    assert join(env, code, "dan", "Dan FC")["ok"]
    assert tid_of(env, lid, "dan") == b
    assert centre(env, "dan", lid)["incoming"] == [] and tpost(env, "dan", lid, f"{made['trade_id']}/accept")["reason"] == "offer_not_found"
    assert status_of(env, lid, made["trade_id"]) == "void"


def test_a_deleted_account_ends_its_offers_and_keeps_the_trades_it_made():
    env, code, lid = league(people=(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC")))
    done = offer(env, lid, "ann", "ben")
    assert tpost(env, "ben", lid, f"{done['trade_id']}/accept")["ok"]
    open_one = offer(env, lid, "ben", "cat")
    env.league.tables[MEMBERS] = [m for m in env.league.tables[MEMBERS] if m["user_id"] != "ben"]  # on delete cascade
    for r in env.league.tables[TRADES]:  # on delete set null
        for col in ("from_user", "to_user"):
            r[col] = None if r[col] == "ben" else r[col]
    seen = centre(env, "cat", lid)
    assert seen["incoming"] == [] and status_of(env, lid, open_one["trade_id"]) == "void" and status_of(env, lid, done["trade_id"]) == "accepted"
    assert [t["id"] for t in seen["league"]] == [done["trade_id"]]
    tick(env, lid)  # the league goes on: the seat plays on autopilot with the players it traded for
    assert state_of(env, lid).week == 2


# =============================================================== the commissioner's review


def test_without_a_review_nothing_waits_and_with_one_an_agreed_trade_waits_for_the_commissioner():
    env, code, lid = league(review="commissioner")
    made = offer(env, lid, "ann", "ben")
    out = tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    assert out["ok"] and out["status"] == "review" and out["auto_at"] == iso(T0 + timedelta(hours=24))
    assert not people_trades(env, lid)  # nothing in the league log, nothing moved
    row = people_offers(env, lid)[0]
    assert holder(env, lid, row["give"][0]) == tid_of(env, lid, "ann")
    for who, n in (("host", 1), ("ann", 1), ("ben", 1)):
        assert home(env, lid, who)["trades"]["waiting"] == n
    w = centre(env, "host", lid)["waiting"][0]
    assert w["status"] == "review" and w["can"]["approve"] and w["can"]["veto"] and w["review"]["auto_at"] and "commissioner" in w["review"]["text"]
    assert not centre(env, "ann", lid)["waiting"][0]["can"]["approve"]
    lines = [c["summary"] for c in home(env, lid, "ann")["friend"]["changes"]]
    assert lines[-1].startswith("Ann FC and Ben FC agreed to a trade and it now waits for the commissioner.") and no_dashes(lines[-1])
    assert "goes through by itself 24 hours from now" in lines[-1]


def test_the_commissioner_approves_and_the_trade_is_one_line_in_the_log():
    env, code, lid = league(review="commissioner")
    made = offer(env, lid, "ann", "ben")
    tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    assert tpost(env, "ann", lid, f"{made['trade_id']}/approve")["reason"] == "not_host"
    c = cid()
    done = tpost(env, "host", lid, f"{made['trade_id']}/approve", command_id=c)
    assert done["ok"] and done["status"] == "accepted"
    assert tpost(env, "host", lid, f"{made['trade_id']}/approve", command_id=c)["duplicate"] is True
    row = people_offers(env, lid)[0]
    assert holder(env, lid, row["give"][0]) == tid_of(env, lid, "ben") and row["review_result"] == "approved"
    assert tpost(env, "host", lid, f"{made['trade_id']}/veto")["reason"] == "offer_closed"
    lines = [c["summary"] for c in home(env, lid, "ben")["friend"]["changes"] if c["kind"] == "trade_approved"]
    assert len(lines) == 1 and lines[0].startswith("The commissioner approved the trade between Ann FC and Ben FC.") and no_dashes(lines[0])
    assert [e["actor"] for e in people_trades(env, lid)] == [tid_of(env, lid, "host")]


def test_the_commissioner_vetoes_and_nothing_moves():
    env, code, lid = league(review="commissioner")
    made = offer(env, lid, "ann", "ben")
    tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    c = cid()
    assert tpost(env, "host", lid, f"{made['trade_id']}/veto", command_id=c)["ok"]
    assert tpost(env, "host", lid, f"{made['trade_id']}/veto", command_id=c)["duplicate"] is True
    assert tpost(env, "host", lid, f"{made['trade_id']}/approve")["reason"] == "offer_closed"
    row = people_offers(env, lid)[0]
    assert holder(env, lid, row["give"][0]) == tid_of(env, lid, "ann") and row["status"] == "vetoed"
    line = [c["summary"] for c in home(env, lid, "ann")["friend"]["changes"] if c["kind"] == "trade_vetoed"]
    assert len(line) == 1 and line[0].startswith("The commissioner vetoed the trade between Ann FC and Ben FC. Nothing moved.")
    assert centre(env, "ann", lid)["recent"][0]["closed_text"] == "The commissioner vetoed this trade."
    tick(env, lid)
    assert holder(env, lid, row["give"][0]) == tid_of(env, lid, "ann")


def test_a_trade_nobody_reviews_goes_through_by_itself_after_a_day():
    env, code, lid = league(review="commissioner")
    made = offer(env, lid, "ann", "ben")
    tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    row = people_offers(env, lid)[0]
    assert ft.sweep(env.store, T0 + timedelta(hours=23)) == 1 and status_of(env, lid, made["trade_id"]) == "review"
    assert ft.sweep(env.store, T0 + timedelta(hours=24)) == 1
    assert status_of(env, lid, made["trade_id"]) == "accepted" and people_offers(env, lid)[0]["review_result"] == "auto"
    assert holder(env, lid, row["give"][0]) == tid_of(env, lid, "ben")
    line = [c["summary"] for c in home(env, lid, "ann")["friend"]["changes"] if c["kind"] == "trade_auto_approved"]
    assert len(line) == 1 and "because the commissioner did not answer in time" in line[0] and no_dashes(line[0])
    assert ft.sweep(env.store, T0 + timedelta(hours=30)) == 0


def test_a_trade_waiting_for_review_goes_through_in_the_same_write_as_the_next_game():
    env, code, lid = league(review="commissioner")
    made = offer(env, lid, "ann", "ben")
    tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    row = people_offers(env, lid)[0]
    due = tick(env, lid)
    assert status_of(env, lid, made["trade_id"]) == "accepted" and holder(env, lid, row["give"][0]) == tid_of(env, lid, "ben")
    events = env.store.load_events(lid, 0)
    (trade_event,) = people_trades(env, lid)
    tick_row = env.store.ticks(lid)[-1]
    assert tick_row["events_from"] <= trade_event["seq"] < tick_row["events_to"]  # the trade is part of the week's own write
    assert [e["type"] for e in events if e["seq"] >= trade_event["seq"]][-1] == "week_advanced"
    assert fold(core.get_snapshot(env.store, lid), events).digest() == env.store.ticks(lid)[-1]["digest"]
    assert any(c["kind"] == "trade_auto_approved" for c in home(env, lid, "ann")["friend"]["changes"]) and due


def test_the_commissioners_own_trade_goes_through_and_is_marked_in_the_log():
    env, code, lid = league(review="commissioner")
    made = offer(env, lid, "host", "ann")
    out = tpost(env, "ann", lid, f"{made['trade_id']}/accept")
    assert out["ok"] and out["status"] == "accepted"
    row = people_offers(env, lid)[0]
    assert row["review_result"] == "commissioner_own" and holder(env, lid, row["give"][0]) == tid_of(env, lid, "ann")
    line = [c["summary"] for c in home(env, lid, "ann")["friend"]["changes"] if c["kind"] == "trade_accepted"][0]
    assert line.endswith("The commissioner is one of the two managers, so nobody reviewed this trade.") and no_dashes(line)


def test_when_the_commissioner_passes_the_role_on_their_trade_is_released_not_reviewed_by_themself():
    env, code, lid = league(review="commissioner")
    made = offer(env, lid, "ann", "ben")
    tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    assert post(env, "host", lid, f"teams/{tid_of(env, lid, 'ann')}/make-commissioner")["ok"]
    assert tpost(env, "ann", lid, f"{made['trade_id']}/approve")["reason"] == "own_trade"
    assert tpost(env, "ann", lid, f"{made['trade_id']}/veto")["reason"] == "own_trade"
    assert ft.sweep(env.store, T0 + H) == 1
    assert people_offers(env, lid)[0]["review_result"] == "commissioner_own"
    assert any("nobody reviewed this trade" in c["summary"] for c in home(env, lid, "ben")["friend"]["changes"])


def test_approve_and_veto_at_the_same_moment_only_one_wins():
    backend = RacingBackend(trades=True)
    env, code, lid = league(env=tapp(backend=backend), review="commissioner")
    made = offer(env, lid, "ann", "ben")
    tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    second: list = []
    backend.hook = lambda: second.append(tpost(env, "host", lid, f"{made['trade_id']}/veto"))
    assert tpost(env, "host", lid, f"{made['trade_id']}/approve")["ok"] and second[0]["reason"] == "offer_closed"
    assert people_offers(env, lid)[0]["status"] == "accepted"
    env2 = tapp(backend=RacingBackend(trades=True))
    env2, _, lid2 = league(env=env2, review="commissioner")
    m2 = offer(env2, lid2, "ann", "ben")
    tpost(env2, "ben", lid2, f"{m2['trade_id']}/accept")
    assert tpost(env2, "host", lid2, f"{m2['trade_id']}/veto")["ok"] and tpost(env2, "host", lid2, f"{m2['trade_id']}/approve")["reason"] == "offer_closed"


def test_the_tick_and_a_veto_at_the_same_moment_only_one_wins():
    backend = RacingBackend(trades=True)
    env, code, lid = league(env=tapp(backend=backend), review="commissioner")
    made = offer(env, lid, "ann", "ben")
    tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    due = parse_time(env.store.get(lid)["next_due_at"])
    answers: list = []

    def veto_now():
        env.clock[0] = due - H
        answers.append(tpost(env, "host", lid, f"{made['trade_id']}/veto"))
        env.clock[0] = due

    backend.hook = veto_now
    env.clock[0] = due
    assert run_pass(env, due)["errors"] == []
    assert answers[0]["reason"] == "offer_closed" and people_offers(env, lid)[0]["review_result"] == "auto"
    assert len(people_trades(env, lid)) == 1


def test_a_review_that_waits_locks_its_players_and_checks_them_again_at_approval():
    env, code, lid = league(review="commissioner", people=(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC")))
    star = pids(env, lid, "ann")
    first = offer(env, lid, "ann", "ben", star, pids(env, lid, "ben"))
    second = offer(env, lid, "ann", "cat", star, pids(env, lid, "cat"))
    assert tpost(env, "ben", lid, f"{first['trade_id']}/accept")["status"] == "review"
    assert tpost(env, "cat", lid, f"{second['trade_id']}/accept")["reason"] == "already_in_trade"
    assert offer(env, lid, "ann", "cat", star, pids(env, lid, "cat"))["reason"] == "already_in_trade"
    # the player leaves his team while the trade waits (by a road no command guards): approval finds the deal impossible and says so in the log
    release_player(env, lid, "ann", star[0])
    out = tpost(env, "host", lid, f"{first['trade_id']}/approve")
    assert out["reason"] == "offer_closed" and out["closed_reason"] == "players_moved" and status_of(env, lid, first["trade_id"]) == "void"
    assert any(c["kind"] == "trade_fell_through" and "did not happen" in c["summary"] for c in home(env, lid, "ben")["friend"]["changes"])


def test_a_pause_stops_the_review_clock_and_the_time_paused_is_added_back():
    env, code, lid = league(review="commissioner")
    made = offer(env, lid, "ann", "ben")
    tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    env.clock[0] = T0 + H
    assert post(env, "host", lid, "pause")["ok"]
    env.clock[0] = T0 + 31 * H
    assert ft.sweep(env.store, env.clock[0]) == 1 and status_of(env, lid, made["trade_id"]) == "review"  # a day passed, the league is paused
    assert centre(env, "host", lid)["waiting"][0]["review"]["auto_at"] is None
    assert post(env, "host", lid, "resume")["ok"]
    assert ft.sweep(env.store, T0 + 53 * H) == 1 and status_of(env, lid, made["trade_id"]) == "review"
    assert ft.sweep(env.store, T0 + 55 * H) == 1 and status_of(env, lid, made["trade_id"]) == "accepted"


# ======================================================================== the fairness read


def test_the_fairness_read_is_a_direction_in_words_never_a_number():
    env, code, lid = league()
    snap, state = core.get_snapshot(env.store, lid), state_of(env, lid)
    a, b = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    from modules.sim.game_eval import USER_PARAMS, Evaluator

    ev = Evaluator(snap, state)
    ranked = lambda tid: sorted([p for p in state.rosters[tid] if snap.players[p].pos not in ("K", "DEF")], key=lambda p: ev.worth(USER_PARAMS, p))  # noqa: E731
    best_a, worst_b = ranked(a)[-1], ranked(b)[0]
    row = {"from_tid": a, "to_tid": b, "give": [best_a], "get": [worst_b]}
    read = ft.fair_read(snap, state, row)
    assert read["read"] in ("leans", "lopsided") and read["favors_tid"] == b
    assert set(read) == {"read", "favors_tid"}
    even = ft.fair_read(snap, state, {"from_tid": a, "to_tid": b, "give": [best_a], "get": [best_a]})
    assert even["read"] == "even" and even["favors_tid"] is None
    text = ft.fair_text(read, {a: "Ann FC", b: "Ben FC"})
    assert "Ben FC" in text and "market values" in text and not any(ch.isdigit() for ch in text) and no_dashes(text)
    made = offer(env, lid, "ann", "ben", [best_a], [worst_b])
    shown = centre(env, "ben", lid)["incoming"][0]["fair"]
    assert shown["favors_team_id"] == b and shown["read"] in ("leans", "lopsided") and "Ben FC" in shown["text"]
    assert made["ok"]


# ================================================================== privacy and the plumbing


def test_an_open_offer_is_seen_by_its_two_people_and_nobody_else_and_nothing_names_an_account():
    env, code, lid = league(people=(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC")))
    made = offer(env, lid, "ann", "ben")
    answers = {u: centre(env, u, lid) for u in ("ann", "ben", "cat", "host")}
    assert len(answers["ann"]["outgoing"]) == 1 and len(answers["ben"]["incoming"]) == 1
    for who in ("cat", "host"):
        a = answers[who]
        assert a["incoming"] == a["outgoing"] == a["recent"] == a["waiting"] == a["league"] == [] and a["counters"] == {"incoming": 0, "outgoing": 0, "waiting": 0}
        assert made["trade_id"] not in json.dumps(a)
        assert home(env, lid, who)["trades"]["incoming"] == home(env, lid, who)["trades"]["outgoing"] == 0
    assert tpost(env, "cat", lid, f"{made['trade_id']}/accept")["reason"] == "offer_not_found"
    assert tpost(env, "cat", lid, f"{made['trade_id']}/decline")["reason"] == "offer_not_found"
    assert tpost(env, "host", lid, f"{made['trade_id']}/veto")["reason"] == "offer_not_found"  # not even the commissioner sees an open offer
    done = tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    assert_clean(*answers.values(), done, centre(env, "cat", lid), home(env, lid, "cat"))
    events = json.dumps([e for e in env.store.load_events(lid, 0)])
    changes = json.dumps([r["payload"] for r in env.league.tables[CHANGES]])
    for who in ("ann", "ben", "host", "cat"):
        assert f'"{who}"' not in events and f'"{who}"' not in changes
    assert [t["id"] for t in centre(env, "cat", lid)["league"]] == [made["trade_id"]]


def test_a_team_name_hidden_by_reports_stays_hidden_in_the_trade_lines():
    env, code, lid = league(people=(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC")))
    for who in ("ben", "cat", "host"):
        env.client.post(f"/v1/sim/leagues/{lid}/report-name", json={"team_id": tid_of(env, lid, "ann"), "reason": "spam"}, headers=hdr(who))
    made = offer(env, lid, "ann", "ben")
    tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    lines = [c["summary"] for c in home(env, lid, "cat")["friend"]["changes"] if c["kind"] == "trade_accepted"]
    assert lines and "Ann FC" not in lines[0] and lines[0].startswith("A manager and Ben FC made a trade. A manager sent")
    own = [c["summary"] for c in home(env, lid, "ann")["friend"]["changes"] if c["kind"] == "trade_accepted"]
    assert "Ann FC sent" in own[0]


def test_without_the_trades_table_every_route_says_not_available_and_the_league_plays_as_before():
    env = make_app()  # the in-memory league has no trades table unless asked, like a database that has not had docs/supabase_sim_trades.sql applied
    code = code_of(env)
    join(env, code)
    join(env, code, "ben", "Ben FC")
    out = edit(env, code, trade_review="commissioner")
    assert out["reason"] == "not_available" and "not open yet" in out["message"]
    lid = start(env, code)["lobby"]["league_id"]
    run_pass(env, T0)
    b = tid_of(env, lid, "ben")
    for path, body in (("offer", {"partner": b, "give": ["x"], "get": ["y"]}), ("00000000-0000-4000-8000-000000000000/accept", {})):
        got = env.client.post(f"/v1/sim/leagues/{lid}/trades/{path}", json={"command_id": cid(), "expected_week": 1, **body}, headers=hdr("ann")).json()
        assert got["ok"] is False and got["reason"] == "not_available" and got["message"]
    assert centre(env, "ann", lid)["reason"] == "not_available"
    h = home(env, lid, "ann")
    assert "trades" not in h and h["friend"]["commissioner"]["not_available"]["trades"]["available"] is False
    tick(env, lid)
    assert state_of(env, lid).week == 2
    worker = league_worker.main(environ={"SIM_FRIEND_SHARED_ENABLED": "1"}, store=env.store, pool_loader=lambda s: None, now=lambda: T0, out=_Sink())
    assert worker == 0


class _Sink:
    def __init__(self):
        self.text = ""

    def write(self, s):
        self.text += s

    def flush(self):
        pass


def test_with_the_friend_flag_off_the_trade_routes_are_unavailable_and_the_home_has_no_trades():
    env, code, lid = league()
    env.friend[0] = False
    assert centre(env, "ann", lid)["reason"] == "friend_leagues_unavailable"
    assert tpost(env, "ann", lid, "offer", partner="1", give=["a"], get=["b"])["reason"] == "friend_leagues_unavailable"
    assert "trades" not in home(env, lid, "ann")


def test_ranked_leagues_keep_answering_people_trades_not_available_and_have_no_trade_routes():
    env = tapp()
    lid = "11111111-1111-4111-8111-111111111111"
    store = env.store
    from modules.sim.league_store import EPOCH

    t0 = T0.replace(hour=0)
    store.create_league({"id": lid, "slot_key": "public-ranked-2027-01-04", "name": "Ranked", "variant": "public", "ranked": True, "status": "open", "cadence_hours": 24,
                         "teams": 12, "season_days": 17, "opens_at": iso(t0), "starts_at": iso(t0 + timedelta(days=6, hours=1)), "next_due_at": iso(t0 + timedelta(days=6, hours=1)),
                         "locked_until": EPOCH, "tick_no": 0, "current_week": 0, "seed": 4242, "created_at": iso(t0)})
    for i in range(3):
        core.join_league(store, lid, f"u{i}", f"Team {i}", t0 + timedelta(hours=i))
    got = core.run_pass(store, t0 + timedelta(days=6, hours=1), loader, open_weekly=False)
    assert got["errors"] == []
    snap = core.get_snapshot(store, lid)
    state = store.load_state(lid, snap)
    mine = store.member(lid, "u0")["tid"]
    other = store.member(lid, "u1")["tid"]
    out = core.run_command(store, lid, "u0", {"kind": "trade_offer", "command_id": cid(), "expected_week": state.week, "partner": other, "give": ["a"], "get": ["b"]}, T0)
    assert out["reason"] == "people_trades_not_available" and mine != other
    assert ft.gate(store, lid, "u0")[2]["reason"] == "people_trades_not_available" and ft.gate(store, lid, "stranger")[2]["reason"] == "league_not_found"
    assert "trades" not in json.dumps(league_views.home(store.get(lid), store.members([lid])[lid], "u0", snap, state))


# ======================================================================== crashes and repair


def test_a_crash_between_the_log_and_the_row_is_healed_from_the_log_without_a_second_trade(monkeypatch):
    env, code, lid = league()
    made = offer(env, lid, "ann", "ben")
    calls = []
    real = ft._finish

    def broken(*a, **k):
        calls.append(1)
        raise RuntimeError("the process died here")

    monkeypatch.setattr(ft, "_finish", broken)
    with pytest.raises(RuntimeError):
        tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    monkeypatch.setattr(ft, "_finish", real)
    assert status_of(env, lid, made["trade_id"]) == "applying" and len(people_trades(env, lid)) == 1
    seen = centre(env, "ben", lid)  # any read settles: the log says it happened
    assert status_of(env, lid, made["trade_id"]) == "accepted" and seen["incoming"] == []
    assert [c["kind"] for c in home(env, lid, "ann")["friend"]["changes"]].count("trade_accepted") == 1
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["reason"] == "offer_closed"
    assert len(people_trades(env, lid)) == 1


def test_a_claim_that_never_reached_the_log_goes_back_to_where_it_was():
    env, code, lid = league()
    made = offer(env, lid, "ann", "ben")
    row = next(r for r in env.league.tables[TRADES] if r["id"] == made["trade_id"])
    row.update({"status": "applying", "applying_from": "open", "applying_by": "request", "applying_at": iso(T0 - timedelta(minutes=10)), "accept_seq": 0})
    centre(env, "ben", lid)
    assert row["status"] == "open" and row["applying_at"] is None
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["ok"]


def test_the_worker_reports_the_trade_step_when_the_friend_flag_is_on():
    env, code, lid = league()
    offer(env, lid, "ann", "ben")
    sink = _Sink()
    rc = league_worker.main(environ={"SIM_FRIEND_SHARED_ENABLED": "1"}, store=env.store, pool_loader=lambda s: None, now=lambda: T0, out=sink)
    got = json.loads(sink.text)
    assert rc == 0 and got["trades_settled"] == 1


def test_the_sql_file_is_marked_not_run_and_is_additive():
    text = open("docs/supabase_sim_trades.sql").read()
    assert "NOT RUN ANYWHERE YET" in text and "safe to re-run" in text
    assert "create table if not exists public.sim_league_trades" in text and "enable row level security" in text and "revoke all on public.sim_league_trades from anon, authenticated" in text
    lowered = text.lower()
    assert "drop table" not in lowered and "drop column" not in lowered and "delete from" not in lowered
    for col in ("from_user", "to_user"):
        assert f"{col} uuid references auth.users(id) on delete set null" in text
    assert chr(0x2014) not in text and chr(0x2013) not in text


def test_a_counter_repeated_with_its_command_id_is_one_pair_and_an_interrupted_one_is_finished():
    env, code, lid = league()
    first = offer(env, lid, "ann", "ben")
    mine, got = pids(env, lid, "ben", 2), pids(env, lid, "ann", 2)
    c = cid()
    one = tpost(env, "ben", lid, f"{first['trade_id']}/counter", give=mine, get=got, command_id=c)
    two = tpost(env, "ben", lid, f"{first['trade_id']}/counter", give=mine, get=got, command_id=c)
    assert one["ok"] and two["ok"] and two["duplicate"] is True and two["trade_id"] == one["trade_id"] and len(people_offers(env, lid)) == 2
    # the decline happened and the process died before the new offer was written: the same command finishes it
    env2, _, lid2 = league()
    first2 = offer(env2, lid2, "ann", "ben")
    mine2, got2 = pids(env2, lid2, "ben", 2), pids(env2, lid2, "ann", 2)
    c2 = cid()
    row = next(r for r in env2.league.tables[TRADES] if r["id"] == first2["trade_id"])
    row.update({"status": "declined", "closed_reason": "countered", "closed_command": c2})
    done = tpost(env2, "ben", lid2, f"{first2['trade_id']}/counter", give=mine2, get=got2, command_id=c2)
    assert done["ok"] and done["status"] == "open" and row["countered_by"] == done["trade_id"] and len(trade_rows(env2, lid2)) == 2


def test_a_crash_after_the_timer_wrote_a_waiting_trade_is_healed_from_the_log(monkeypatch):
    env, code, lid = league(review="commissioner")
    made = offer(env, lid, "ann", "ben")
    tpost(env, "ben", lid, f"{made['trade_id']}/accept")
    real = ft._finish
    monkeypatch.setattr(ft, "_finish", lambda *a, **k: (_ for _ in ()).throw(SimStoreError("died")))
    due = parse_time(env.store.get(lid)["next_due_at"])
    env.clock[0] = due
    run_pass(env, due)  # the week and the trade are in the log, the row and the line are not closed
    monkeypatch.setattr(ft, "_finish", real)
    assert status_of(env, lid, made["trade_id"]) == "applying" and len(people_trades(env, lid)) == 1
    centre(env, "ben", lid)
    assert status_of(env, lid, made["trade_id"]) == "accepted" and people_offers(env, lid)[0]["review_result"] == "auto"
    assert [c["kind"] for c in home(env, lid, "ann")["friend"]["changes"]].count("trade_auto_approved") == 1
    run_pass(env, parse_time(env.store.get(lid)["next_due_at"]))
    assert len(people_trades(env, lid)) == 1


def test_new_offers_show_however_many_finished_ones_a_league_has():
    env, _, lid = league()
    assert offer(env, lid, "ann", "ben")["ok"]
    first = env.store._rows(TRADES, limit=1)[0]
    for i in range(1200):  # a long, busy season: more finished offers than one read returns, all older than the live one
        env.store.b.insert(TRADES, {**first, "id": f"00000000-0000-4000-8000-{i:012d}", "status": "declined", "closed_reason": "declined",
                                    "created_at": iso(parse_time(first["created_at"]) - timedelta(days=30) + timedelta(seconds=i)), "created_command": f"old{i:08d}"})
    ann, ben = centre(env, "ann", lid), centre(env, "ben", lid)
    assert [o["id"] for o in ann["outgoing"]] == [first["id"]] == [o["id"] for o in ben["incoming"]]
    assert [o["id"] for o in ben["recent"]] == [f"00000000-0000-4000-8000-{i:012d}" for i in range(1199, 1184, -1)] == [o["id"] for o in ann["recent"]]


# ======================================================== one trade deadline for every screen (the commissioner's rule)


def game_of(env, lid, user, route=""):
    return env.client.get(f"/v1/sim/leagues/{lid}/game{route}", headers=hdr(user)).json()


def test_the_screens_read_the_commissioners_deadline_not_the_engines_default_week():
    env, code, lid = league(deadline=12)  # the engine's default is week 10
    snap = core.get_snapshot(env.store, lid)
    assert snap.settings.trade_deadline_week == 10  # the frozen snapshot (what a replay reads) is untouched
    for _ in range(10):
        tick(env, lid)
    assert week(env, lid) == 11
    seen = game_of(env, lid, "ann")
    assert seen["game"]["can_trade"] is True and seen["game"]["trade_deadline_week"] == 12
    assert seen["game"]["settings"]["trade_deadline_week"] == 12
    assert game_of(env, lid, "ann", "/home")["inbox"]["open"] is True
    assert centre(env, "ann", lid)["open"] is True  # the Trades page agrees
    assert core.get_snapshot(env.store, lid).settings.trade_deadline_week == 10


def test_a_deadline_before_the_default_week_closes_every_screen_at_once():
    env, code, lid = league(deadline=6)
    for _ in range(6):
        tick(env, lid)
    assert week(env, lid) == 7
    seen = game_of(env, lid, "ann")
    assert seen["game"]["can_trade"] is False and seen["game"]["trade_deadline_week"] == 6
    assert game_of(env, lid, "ann", "/home")["inbox"]["open"] is False and centre(env, "ann", lid)["open"] is False


def test_no_deadline_reads_as_the_last_regular_week_and_a_league_without_a_rule_keeps_the_engines_week():
    env, code, lid = league(deadline="none")
    assert game_of(env, lid, "ann")["game"]["trade_deadline_week"] == core.get_snapshot(env.store, lid).settings.regular_weeks
    env2, code2, lid2 = league()
    assert game_of(env2, lid2, "ann")["game"]["trade_deadline_week"] == core.get_snapshot(env2.store, lid2).settings.trade_deadline_week


def test_a_running_league_whose_snapshot_has_the_default_week_answers_from_its_rules_row():
    """Leagues started before this change: the frozen snapshot has week 10 and the rule is only on the league row."""

    env, code, lid = league()
    snap = core.get_snapshot(env.store, lid)
    row = {**env.store.get(lid), "rules": {**(env.store.get(lid).get("rules") or {}), "trade_deadline": 8}}
    assert core.with_trade_rule(snap, row).settings.trade_deadline_week == 8 and snap.settings.trade_deadline_week == 10
    ranked = {**row, "variant": "public"}
    assert core.with_trade_rule(snap, ranked) is snap  # a ranked league keeps the engine's week
    assert core.with_trade_rule(snap, None) is snap


# ======================================================== a player in a trade both sides agreed to stays on the team


def command(env, lid, user, kind, **body):
    return env.client.post(f"/v1/sim/leagues/{lid}/commands", json={"kind": kind, "command_id": cid(), "expected_week": week(env, lid), **body}, headers=hdr(user)).json()


def free_agent(env, lid):
    snap, state = core.get_snapshot(env.store, lid), state_of(env, lid)
    owned = state.owner_map()
    return next(p for p in snap.pids if p not in owned and snap.players[p].pos not in ("K", "DEF"))


def test_a_player_in_an_agreed_trade_cannot_be_cut_or_dropped_by_a_claim_or_traded_away():
    env2, _, lid2 = league(review="commissioner")
    made2 = offer(env2, lid2, "ann", "ben")
    row2 = people_offers(env2, lid2)[0]
    mine2, theirs2 = row2["give"][0], row2["get"][0]
    assert tpost(env2, "ben", lid2, f"{made2['trade_id']}/accept")["status"] == "review"
    for user, pid in (("ann", mine2), ("ben", theirs2)):
        out = command(env2, lid2, user, "cut", player=pid)
        assert out["ok"] is False and out["reason"] == "player_in_trade" and "already agreed" in out["message"] and no_dashes(out["message"])
    claim = command(env2, lid2, "ann", "claim", add=free_agent(env2, lid2), drop=mine2)
    assert claim["reason"] == "player_in_trade"
    away = command(env2, lid2, "ann", "trade_offer", partner="3", give=[mine2], get=[])
    assert away["reason"] == "player_in_trade"
    assert holder(env2, lid2, mine2) == tid_of(env2, lid2, "ann") and holder(env2, lid2, theirs2) == tid_of(env2, lid2, "ben")
    # the screens know in advance: his own players only, never the other pair's deal
    assert game_of(env2, lid2, "ann")["capabilities"]["in_trade"] == [mine2] and game_of(env2, lid2, "ben")["capabilities"]["in_trade"] == [theirs2]
    # somebody else on the roster can still be cut, and after the commissioner's veto the player is free again
    other = pids(env2, lid2, "ann", 2, skip=[mine2])[0]
    assert command(env2, lid2, "ann", "cut", player=other)["ok"] is True
    assert tpost(env2, "host", lid2, f"{made2['trade_id']}/veto")["status"] == "vetoed"
    assert game_of(env2, lid2, "ann")["capabilities"]["in_trade"] == []
    assert command(env2, lid2, "ann", "cut", player=mine2)["ok"] is True


def test_an_offer_nobody_agreed_to_yet_holds_nobody_and_a_trade_that_went_through_holds_nobody():
    env, code, lid = league()
    made = offer(env, lid, "ann", "ben")
    mine = people_offers(env, lid)[0]["give"][0]
    assert game_of(env, lid, "ann")["capabilities"]["in_trade"] == []
    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["status"] == "accepted"
    assert game_of(env, lid, "ben")["capabilities"]["in_trade"] == []
    other = pids(env, lid, "ben", 2, skip=[mine])[0]
    assert command(env, lid, "ben", "cut", player=other)["ok"] is True


# ======================================================== a timer that lost the race for the week leaves no trade claimed


def claimed_by_a_timer_that_then_lost(env, lid, made, monkeypatch):
    """The deal waits for review. A timer claims it for the week, a second worker plays the week without it (it had read the row before the
    claim), and the first timer's write is refused: the row is left claimed, the trade is not in the log."""

    assert tpost(env, "ben", lid, f"{made['trade_id']}/accept")["status"] == "review"
    row = next(r for r in env.league.tables[TRADES] if r["id"] == made["trade_id"])
    row.update({"status": "applying", "applying_from": "review", "applying_by": "tick", "applying_how": "auto", "applying_at": iso(env.clock[0])})
    with monkeypatch.context() as m:
        m.setattr(ft, "before_week", lambda *a, **k: [])
        tick(env, lid)
    assert row["status"] == "applying" and not people_trades(env, lid)
    return row


def test_a_review_trade_claimed_by_a_timer_that_lost_the_race_goes_through_at_the_next_pass_not_a_week_later(monkeypatch):
    env, code, lid = league(review="commissioner")
    made = offer(env, lid, "ann", "ben")
    pair = people_offers(env, lid)[0]
    row = claimed_by_a_timer_that_then_lost(env, lid, made, monkeypatch)
    assert ft.sweep(env.store, env.clock[0]) == 1
    assert row["status"] == "accepted" and row["review_result"] == "auto" and len(people_trades(env, lid)) == 1
    assert holder(env, lid, pair["give"][0]) == tid_of(env, lid, "ben") and holder(env, lid, pair["get"][0]) == tid_of(env, lid, "ann")
    assert [c["kind"] for c in home(env, lid, "ann")["friend"]["changes"]].count("trade_auto_approved") == 1
    assert ft.sweep(env.store, env.clock[0]) in (0, 1) and len(people_trades(env, lid)) == 1  # a second pass changes nothing


def test_one_league_that_fails_does_not_stop_the_trades_of_the_others(monkeypatch):
    env, code, lid = league(review="commissioner")
    made = offer(env, lid, "ann", "ben")
    row = claimed_by_a_timer_that_then_lost(env, lid, made, monkeypatch)
    real_rows, real_get = env.store._rows, env.store.get
    with monkeypatch.context() as m:
        m.setattr(env.store, "_rows", lambda table, **kw: real_rows(table, **kw) + ([{"league_id": "0-broken"}] if table == ft.TRADES and "league_id" not in kw["filters"] else []))
        m.setattr(env.store, "get", lambda x: real_get(x) if x != "0-broken" else 1 / 0)
        assert ft.sweep(env.store, env.clock[0]) == 1
    assert row["status"] == "accepted" and len(people_trades(env, lid)) == 1


def test_a_claim_is_left_alone_while_a_timer_may_own_it(monkeypatch):
    env, code, lid = league(review="commissioner")
    made = offer(env, lid, "ann", "ben")
    row = claimed_by_a_timer_that_then_lost(env, lid, made, monkeypatch)
    row["applying_at"] = iso(env.clock[0] - timedelta(seconds=30))  # too recent: the timer may still be writing
    ft.sweep(env.store, env.clock[0])
    assert row["status"] == "applying" and not people_trades(env, lid)
    row["applying_at"] = iso(env.clock[0] - timedelta(minutes=10))
    env.store.set_league(lid, {"locked_until": iso(env.clock[0] + timedelta(seconds=90))})  # a timer holds the league right now
    ft.sweep(env.store, env.clock[0])
    assert row["status"] == "applying" and not people_trades(env, lid)
    env.store.set_league(lid, {"locked_until": iso(env.clock[0] - timedelta(seconds=1))})  # the lease lapsed: nobody owns it
    ft.sweep(env.store, env.clock[0])
    assert row["status"] == "accepted" and len(people_trades(env, lid)) == 1
    assert parse_time(env.store.get(lid)["locked_until"]) <= env.clock[0]  # the lease was only borrowed while the row changed


def test_the_commissioner_can_still_veto_a_claim_that_was_given_back(monkeypatch):
    env, code, lid = league(review="commissioner")
    made = offer(env, lid, "ann", "ben")
    row = claimed_by_a_timer_that_then_lost(env, lid, made, monkeypatch)
    env.store.set_league(lid, {"locked_until": iso(env.clock[0] - timedelta(seconds=1))})
    assert ft._heal(ft.load_ctx(env.store, env.store.get(lid)), dict(row), state_of(env, lid), env.clock[0])["status"] == "review"
    assert tpost(env, "host", lid, f"{made['trade_id']}/veto")["status"] == "vetoed" and not people_trades(env, lid)


def test_the_same_open_offer_to_the_same_person_is_the_one_already_made():
    env, code, lid = league()
    ann, ben = pids(env, lid, "ann", 3), pids(env, lid, "ben", 3)
    first = offer(env, lid, "ann", "ben", [ann[0], ann[1]], [ben[0]])
    assert first["ok"] and first["duplicate"] is False
    again = offer(env, lid, "ann", "ben", [ann[1], ann[0]], [ben[0]])  # a retry with a new command id, the players in another order
    assert again["ok"] and again["duplicate"] is True and again["trade_id"] == first["trade_id"] and again["status"] == "open"
    assert len([r for r in people_offers(env, lid)]) == 1
    other = offer(env, lid, "ann", "ben", [ann[2]], [ben[2]])  # a different deal still counts, so the pair keeps both of its places
    assert other["ok"] and other["duplicate"] is False
    assert offer(env, lid, "ann", "ben", [ann[0], ann[1]], [ben[0]])["trade_id"] == first["trade_id"]  # not an "at most 2 open offers" answer
    assert tpost(env, "ann", lid, f"{first['trade_id']}/cancel")["ok"]
    fresh = offer(env, lid, "ann", "ben", [ann[0], ann[1]], [ben[0]])
    assert fresh["ok"] and fresh["duplicate"] is False and fresh["trade_id"] != first["trade_id"]  # once it is closed, the same deal can be offered again


def test_two_identical_offers_that_arrive_together_leave_one_row():
    env, code, lid = league()
    ann, ben = pids(env, lid, "ann", 1), pids(env, lid, "ben", 1)
    body = lambda: {"command_id": cid(), "expected_week": week(env, lid), "partner": tid_of(env, lid, "ben"), "give": ann, "get": ben, "drops": []}
    a = ft.prepare_offer(env.store, lid, "ann", body(), env.clock[0])  # both requests pass the check before either is stored
    b = ft.prepare_offer(env.store, lid, "ann", body(), env.clock[0] + timedelta(seconds=1))
    assert isinstance(a, tuple) and isinstance(b, tuple)
    out_a = ft._settle_twins(a[0], a[1], ft._store_offer(*a))
    out_b = ft._settle_twins(b[0], b[1], ft._store_offer(*b))
    assert len(people_offers(env, lid)) == 1 and out_a["trade_id"] == out_b["trade_id"] and out_b["duplicate"] is True and out_b["ok"] is True


def test_an_identical_offer_whose_players_are_tied_up_in_another_deal_is_refused_not_answered_as_made():
    env, code, lid = league(review="commissioner", people=(("ann", "Ann FC"), ("ben", "Ben FC"), ("cat", "Cat FC")))
    star = pids(env, lid, "ann")
    first = offer(env, lid, "ann", "ben", star, pids(env, lid, "ben"))
    second = offer(env, lid, "ann", "cat", star, pids(env, lid, "cat"))
    assert tpost(env, "ben", lid, f"{first['trade_id']}/accept")["status"] == "review"
    assert offer(env, lid, "ann", "cat", star, pids(env, lid, "cat"))["reason"] == "already_in_trade"  # the same offer as `second`, but its players are held now
    assert second["ok"]


# ------------------------------------------------------------------ the trade page: how many reads, and the same answers for people outside


def counted_reads(env):
    """Every table call the league backend gets from now on, as ``(call, table, filters)``."""

    calls = []
    backend = env.league
    for name in ("select", "insert", "update", "delete", "insert_many"):
        original = getattr(backend, name)

        def wrapper(table, *a, _o=original, _n=name, **kw):
            calls.append((_n, table, dict(kw.get("filters") or {})))
            return _o(table, *a, **kw)

        setattr(backend, name, wrapper)
    return calls


def test_the_trade_page_reads_the_league_once_and_asks_the_table_of_trades_once_per_question():
    env, _, lid = league()
    calls = counted_reads(env)
    out = env.client.get(f"/v1/sim/leagues/{lid}/trades", headers=hdr("host")).json()
    assert out["ok"] is True
    assert len(calls) <= 10 and all(c[0] == "select" for c in calls)
    assert sum(1 for c in calls if c[1] == "sim_leagues") == 1
    assert sum(1 for c in calls if c[1] == MEMBERS and str(c[2].get("league_id", "")).startswith("in.(")) == 1
    assert sum(1 for c in calls if c[1] == MEMBERS and "user_id" in c[2]) == 1  # the person's own seat
    assert sum(1 for c in calls if c[1] == EVENTS) == 1
    assert sum(1 for c in calls if c[1] == "sim_league_name_reports") == 1
    assert sum(1 for c in calls if c[1] == TRADES and c[2].get("status") == "in.(open,review,applying)") == 1  # the live offers are read once
    first = len(calls)
    del calls[:]
    env.client.get(f"/v1/sim/leagues/{lid}/trades", headers=hdr("host"))
    assert len(calls) == first - 1  # the table is known to exist now: no probe


def test_the_trade_page_reads_the_live_offers_again_when_the_settle_changed_one():
    env, code, lid = league()
    made = offer(env, lid, "ann", "ben", give=pids(env, lid, "ann")[:1], get=pids(env, lid, "ben")[:1])
    assert made["ok"], made
    env.store.set_member(lid, "ben", {"status": "left"})  # the other manager left: the offer is off, and closing it is a change
    calls = counted_reads(env)
    out = env.client.get(f"/v1/sim/leagues/{lid}/trades", headers=hdr("ann")).json()
    assert out["ok"] and out["outgoing"] == []
    assert sum(1 for c in calls if c[1] == TRADES and c[2].get("status") == "in.(open,review,applying)") == 2  # read, changed, read again


def test_a_table_that_was_missing_is_asked_again_and_a_table_that_exists_is_remembered():
    env, _, lid = league(env=tapp(backend=InMemoryLeagueBackend()))  # no trades table
    asked = lambda: env.client.get(f"/v1/sim/leagues/{lid}/trades", headers=hdr("host")).json()  # noqa: E731
    assert asked()["reason"] == "not_available"
    env.league.missing.discard(TRADES)
    assert asked()["ok"] is True


def test_people_outside_the_league_get_the_same_trade_page_answers():
    env, _, lid = league()
    none = {"ok": False, "reason": "league_not_found", "message": "That league was not found."}
    got = lambda who, path="trades": env.client.get(f"/v1/sim/leagues/{lid}/{path}", headers=hdr(who)).json()  # noqa: E731
    assert got("stranger") == none and got("stranger", "game/home") == {"ok": False, "reason": "league_not_found"}
    assert env.client.get("/v1/sim/leagues/not-an-id/trades", headers=hdr("ann")).json() == none
    env.store.set_member(lid, "ben", {"status": "removed"})
    removed = {"ok": False, "reason": "removed_from_league", "message": "You were removed from this league. The commissioner can invite you back."}
    assert got("ben") == removed and got("ben", "game") == removed and got("ben", "game/home") == removed


def test_the_league_page_and_the_game_pages_pin_their_reads_and_keep_the_events_tail_live():
    env, _, lid = league()
    calls = counted_reads(env)
    for path, most in (("", 7), ("/game", 6), ("/game/home", 5), ("/game/lineup", 5)):  # the first page also asks whether the trades table exists
        del calls[:]
        out = env.client.get(f"/v1/sim/leagues/{lid}{path}", headers=hdr("host")).json()
        assert out["ok"] is True, path
        assert len(calls) <= most, (path, len(calls))
        assert sum(1 for c in calls if c[1] == EVENTS) == 1, path  # the tail of the log is read on every request, never kept
        assert sum(1 for c in calls if c[1] == MEMBERS and "user_id" in c[2]) == 0, path  # the seat comes from the member list already loaded
