"""Waiver rules for friend leagues: worst record first (the default, untouched), a rolling order and bidding with a season budget."""

from __future__ import annotations

import json

import pytest

from modules.sim import friend_league, friend_rules
from modules.sim import game_wire as wire
from modules.sim import league_core as core
from modules.sim.game_engine import waiver_order
from modules.sim.game_setup import draft_order
from modules.sim.game_state import GameState, fold
from modules.sim.league_store import parse_time
from tests.test_sim_commissioner import cmd, home, post
from tests.test_sim_friend_leagues import code_of, edit, hdr, join, keys_of, make_app, run_pass, start, state_of, tid_of, view

PEOPLE = (("ann", "Ann FC"), ("ben", "Ben FC"))


def league(mode="worst", budget=None, people=PEOPLE, **create):
    """A started 8 team, 24 hour friend league with this waiver rule, its draft played. Returns (env, code, league id)."""

    env = make_app()
    code = code_of(env, week_hours=24, teams=8, **create)
    for user, team in people:
        assert join(env, code, user, team)["ok"]
    if mode != "worst" or budget:
        body = {"waiver_mode": mode, **({"waiver_budget": budget} if budget else {})}
        assert edit(env, code, **body)["ok"]
    out = start(env, code)
    assert out["ok"], out
    lid = out["lobby"]["league_id"]
    assert run_pass(env, env.clock[0])["errors"] == []
    return env, code, lid


def tick(env, lid):
    due = parse_time(env.store.get(lid)["next_due_at"])
    env.clock[0] = due
    got = run_pass(env, due)
    assert got["errors"] == [], got
    return due


def play_out(env, lid, limit=40):
    n = 0
    while env.store.get(lid)["status"] == "playing" and n < limit:
        tick(env, lid)
        n += 1
    return n


def snap_of(env, lid):
    return core.get_snapshot(env.store, lid)


def free(env, lid, user, *, last=0, pos=""):
    """Free agents the way a page lists them (best first). ``last`` takes from the bottom of the list, where no AI GM shops."""

    out = env.client.get(f"/v1/sim/leagues/{lid}/free-agents?page_size=50&pos={pos}", headers=hdr(user)).json()
    if last:
        out = env.client.get(f"/v1/sim/leagues/{lid}/free-agents?page_size=50&pos={pos}&page={(out['total'] - 1) // 50 + 1}", headers=hdr(user)).json()
    return out


def claim(env, lid, user, pid, **extra):
    return cmd(env, user, lid, "claim", add=pid, **extra)


def room(env, lid, user):
    return snap_of(env, lid).settings.roster_limit - len(state_of(env, lid).rosters[tid_of(env, lid, user)])


def results(env, lid, week=None):
    """Every waiver_result in the log, as (week, team, add, ok, reason, payload)."""

    return [(e["week"], e["payload"]["team"], e["payload"]["add"], e["payload"]["ok"], e["payload"]["reason"], e["payload"])
            for e in env.store.load_events(lid, 0) if e["type"] == "waiver_result" and (week is None or e["week"] == week)]


def claims_of(env, lid, week, tids):
    return [r for r in results(env, lid, week) if r[1] in tids and r[5].get("claim_id")]


def replayed(env, lid):
    snap = snap_of(env, lid)
    rebuilt = GameState(snap)
    fold(snap, env.store.load_events(lid, 0), rebuilt)
    return rebuilt


# ------------------------------------------------------------------ the choice, before the draft


def test_the_commissioner_chooses_one_rule_before_the_draft_and_everyone_reads_it():
    env = make_app()
    code = code_of(env, teams=8)
    join(env, code, "ann", "Ann FC")
    rule = view(env, code, "ann")["lobby"]["rules"]["waiver"]
    assert rule["current"] == "worst" and rule["budget"] is None and rule["text"] == "Worst record first" and rule["editable"] is False
    assert [c["id"] for c in rule["choices"]] == ["worst", "rolling", "bidding"] and rule["budgets"] == [100, 200]
    out = edit(env, code, waiver_mode="bidding")
    assert out["ok"] and out["changed"] == [{"field": "waiver", "label": "Waiver rule", "from_text": "Worst record first",
                                              "to_text": "Bidding (FAAB): a budget of 100 a season, the highest hidden bid wins"}]
    assert view(env, code, "ann")["lobby"]["rules"]["waiver"]["text"] == "Bidding (FAAB): a budget of 100 a season, the highest hidden bid wins"
    assert edit(env, code, waiver_mode="bidding")["changed"] == []
    assert edit(env, code, waiver_budget=200)["changed"][0]["to_text"].startswith("Bidding (FAAB): a budget of 200")
    rolling = edit(env, code, waiver_mode="rolling")["lobby"]["rules"]["waiver"]
    assert (rolling["current"], rolling["budget"], rolling["text"]) == ("rolling", None, "Rolling order: a team that wins a claim goes to the back")
    assert edit(env, code, waiver_mode="worst")["ok"] and "waiver" not in env.lobby.tables["sim_lobbies"][0]["rules"]  # chosen back: nothing stays stored
    line = view(env, code, "ann")["lobby"]["changes"][-1]["summary"]
    assert line.startswith("The commissioner changed Waiver rule from Rolling order") and line.endswith("to Worst record first.") and "\u2014" not in line
    for bad in ({"waiver_mode": "auction"}, {"waiver_mode": True}, {"waiver_mode": "bidding", "waiver_budget": 150}, {"waiver_mode": "rolling", "waiver_budget": 100},
                {"waiver_budget": 100}, {"waiver_mode": "bidding", "waiver_budget": True}):
        assert env.client.post(f"/v1/sim/lobbies/{code}/settings", json=bad, headers=hdr("host")).status_code == 422, bad
    assert env.client.post(f"/v1/sim/lobbies/{code}/settings", json={"waiver_mode": "rolling"}, headers=hdr("ann")).json()["reason"] == "not_host"


def test_the_rule_is_fixed_at_the_draft_and_shown_in_the_league():
    env, code, lid = league("bidding", 200)
    assert edit(env, code, waiver_mode="rolling")["reason"] == "lobby_started"
    snap = snap_of(env, lid)
    assert (snap.settings.waiver_mode, snap.settings.waiver_budget) == ("bidding", 200)
    assert env.store.get(lid)["rules"]["waiver"] == {"mode": "bidding", "budget": 200}
    rules = home(env, lid, "ann")["friend"]["rules"]["waiver"]
    assert rules == {"current": "bidding", "budget": 200, "text": "Bidding (FAAB): a budget of 200 a season, the highest hidden bid wins", "locked": True}
    assert home(env, lid)["friend"]["commissioner"]["not_available"].get("waivers") is None
    assert "waiver" not in json.dumps(home(env, lid)["friend"]["commissioner"]["tools"])  # a commissioner tool changes nothing about it


def test_a_league_that_never_chose_keeps_exactly_the_rules_state_and_answers_it_always_had():
    env, code, lid = league()
    row = env.store.get(lid)
    assert "waiver" not in (row["rules"] or {}) and row["settings"].keys() == {"oneseason_v", "seat_reserve_v", "autosub_v", "status_v", "credit_v", "scoring", "te_premium", "superflex", "wr_slots", "flex_type", "include_k", "include_def",
                                                                              "tiebreaker", "bench", "difficulty"}
    snap = snap_of(env, lid)
    assert snap.settings.waiver_mode == "worst" and "waiver_mode" not in snap.settings.to_dict() and "waiver_budget" not in snap.settings.to_dict()
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    assert claim(env, lid, "ann", pid)["ok"]
    assert claim(env, lid, "ann", free(env, lid, "ann", last=1)["items"][1]["id"], bid=5)["reason"] == "no_bidding"
    for page in (env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ann")).json(), free(env, lid, "ann")):
        assert "wire" not in page and "bid" not in json.dumps(page)
    tick(env, lid)
    state = state_of(env, lid)
    assert state.wire == {}
    for e in env.store.load_events(lid, 0):
        if e["type"] in ("waiver_claim", "waiver_result"):
            assert not {"bid", "paid", "rolled"} & set(e["payload"]), e
    assert all("bid" not in t for t in state.transactions)
    assert env.client.get(f"/v1/sim/leagues/{lid}/transactions", headers=hdr("ann")).json()["you"] is None
    assert waiver_order(snap, state) == sorted(snap.tids, key=lambda t: (_pct(state.stand[t]), state.stand[t]["pf"], -snap.team(t).coin))


def _pct(rec):
    games = rec["w"] + rec["l"] + rec["t"]
    return (rec["w"] + 0.5 * rec["t"]) / games if games else 0.0


# ------------------------------------------------------------------ rolling order


def test_a_rolling_order_starts_with_the_last_drafter_and_a_winner_goes_to_the_back_and_replays():
    env, code, lid = league("rolling")
    snap = snap_of(env, lid)
    first = list(reversed(draft_order(snap)[:snap.settings.teams]))
    assert wire.order(snap, state_of(env, lid)) == first
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    mine = free(env, lid, "ann", last=1)["items"]
    take = [p for p in mine if p["pos"] in ("TE", "QB", "RB", "WR")][:4]
    assert claim(env, lid, "ann", take[0]["id"])["ok"] and claim(env, lid, "ann", take[1]["id"])["ok"] and claim(env, lid, "ben", take[2]["id"])["ok"]
    page = env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ann")).json()
    assert page["wire"] == {"mode": "rolling", "place": first.index(ann) + 1, "of": 8, "text": page["wire"]["text"]} and page["wire"]["text"].endswith("in the claim order")
    tick(env, lid)
    got = [(r[1], r[2]) for r in claims_of(env, lid, 1, {ann, ben}) if r[3]]
    # the same rule written out here, apart from the engine: the first team in line with a claim settles one, the winner goes to the back
    waiting = {ann: [take[0]["id"], take[1]["id"]], ben: [take[2]["id"]]}
    order, expect = list(first), []
    while any(waiting.values()):
        t = next(t for t in order if waiting.get(t))
        expect.append((t, waiting[t].pop(0)))
        order = [x for x in order if x != t] + [t]
    assert got == expect
    state = state_of(env, lid)
    assert {r[1] for r in results(env, lid, 1) if r[3] and r[5].get("rolled")} >= {ann, ben}
    assert state.wire["order"][-1] in {t for _, t, _, ok, _, p in results(env, lid, 1) if ok and p.get("rolled")}
    assert sorted(state.wire["order"]) == sorted(first)
    assert replayed(env, lid).digest() == state.digest() and replayed(env, lid).wire == state.wire
    assert env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ann")).json()["wire"]["place"] == state.wire["order"].index(ann) + 1


def test_a_failed_claim_does_not_cost_the_place_in_a_rolling_order():
    env, code, lid = league("rolling")
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    first = wire.order(snap_of(env, lid), state_of(env, lid))
    winner, loser = (ann, ben) if first.index(ann) < first.index(ben) else (ben, ann)
    names = {ann: "ann", ben: "ben"}
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    assert claim(env, lid, names[loser], pid)["ok"] and claim(env, lid, names[winner], pid)["ok"]  # the one behind in the order asks first
    tick(env, lid)
    got = {r[1]: r for r in claims_of(env, lid, 1, {ann, ben}) if r[2] == pid}
    assert got[winner][3] is True and got[loser][3] is False and got[loser][4] == "taken" and not got[loser][5].get("rolled")
    order = state_of(env, lid).wire["order"]
    assert order.index(winner) > order.index(loser)  # the loser kept its place, the winner went behind it


def test_a_rolling_season_plays_to_a_champion_and_replays_the_same():
    env, code, lid = league("rolling")
    mine = free(env, lid, "ann", last=1)["items"][:2]
    assert claim(env, lid, "ann", mine[0]["id"])["ok"]
    assert play_out(env, lid) == snap_of(env, lid).settings.total_weeks
    state = state_of(env, lid)
    assert state.status == "complete" and state.champion
    assert sorted(state.wire["order"]) == sorted(snap_of(env, lid).tids)
    assert replayed(env, lid).digest() == state.digest()
    assert env.store.ticks(lid)[-1]["digest"] == state.digest()


# ------------------------------------------------------------------ bidding


def test_a_bid_is_a_whole_number_up_to_the_money_left_and_says_so_plainly():
    env, code, lid = league("bidding", 100)
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    page = free(env, lid, "ann")
    assert page["wire"] == {"mode": "bidding", "budget_total": 100, "budget_left": 100, "text": "100 of 100 left"}
    assert claim(env, lid, "ann", pid)["reason"] == "bid_invalid"
    for bad in ("10", 2.5, True, -1, None):
        assert claim(env, lid, "ann", pid, bid=bad)["reason"] == "bid_invalid", bad
    over = claim(env, lid, "ann", pid, bid=101)
    assert over["reason"] == "bid_too_high" and over["message"] == "You have 100 left, so a bid can be 100 at most." and over["left"] == 100
    assert claim(env, lid, "ann", pid, bid=0)["ok"]  # 0 is a bid
    lineup = env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ann")).json()
    assert [c["bid"] for c in lineup["claims"]] == [0] and lineup["wire"]["budget_left"] == 100
    assert claim(env, lid, "ann", free(env, lid, "ann", last=1)["items"][1]["id"], bid=100)["ok"]


def test_the_highest_bid_wins_and_pays_its_bid_and_the_loser_pays_nothing():
    env, code, lid = league("bidding", 100)
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    assert claim(env, lid, "ann", pid, bid=60)["ok"] and claim(env, lid, "ben", pid, bid=70)["ok"]
    tick(env, lid)
    got = {r[1]: r for r in claims_of(env, lid, 1, {ann, ben})}
    assert got[ben][3] is True and got[ben][5]["paid"] == 70 and got[ann][3] is False and got[ann][4] == "taken" and "paid" not in got[ann][5]
    state = state_of(env, lid)
    assert state.wire["budget"][ben] == 30 and state.wire["budget"][ann] == 100 and pid in state.rosters[ben]
    assert env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ben")).json()["wire"]["text"] == "30 of 100 left"
    assert env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ann")).json()["wire"]["text"] == "100 of 100 left"
    assert any(t.get("bid") == 70 and t["add"] == pid for t in state.transactions)


def test_equal_bids_go_to_the_worse_record_then_to_the_written_tiebreak():
    env, code, lid = league("bidding", 100)
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    for _ in range(3):
        tick(env, lid)
    state, snap = state_of(env, lid), snap_of(env, lid)
    order = waiver_order(snap, state)
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    for who, tid in (("ann", ann), ("ben", ben)):  # a trade may have filled a roster by now: name a drop then, so only the tie decides who gets him
        swap = {} if room(env, lid, who) > 0 else {"drop": state.rosters[tid][-1]}
        out = claim(env, lid, who, pid, bid=50, **swap)
        assert out["ok"], out
    expect = ann if order.index(ann) < order.index(ben) else ben
    tick(env, lid)
    got = {r[1]: r for r in claims_of(env, lid, 4, {ann, ben})}
    assert got[expect][3] is True and got[ben if expect == ann else ann][3] is False
    assert {"w": state.stand[ann]["w"], "pf": state.stand[ann]["pf"]} != {"w": state.stand[ben]["w"], "pf": state.stand[ben]["pf"]}  # the records differ by now


def test_a_tie_between_teams_with_the_same_record_is_settled_by_the_fixed_coin_and_never_by_who_asked_first():
    env, code, lid = league("bidding", 100)
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    snap = snap_of(env, lid)
    order = waiver_order(snap, state_of(env, lid))  # week 1: nobody has a record, so the coin decides
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    winner = ann if order.index(ann) < order.index(ben) else ben
    loser = ben if winner == ann else ann
    assert claim(env, lid, loser and ("ben" if loser == ben else "ann"), pid, bid=40)["ok"]  # the loser asks first
    assert claim(env, lid, "ben" if winner == ben else "ann", pid, bid=40)["ok"]
    tick(env, lid)
    got = {r[1]: r for r in claims_of(env, lid, 1, {ann, ben})}
    assert got[winner][3] is True and got[loser][3] is False


def test_money_is_checked_again_at_every_claim_and_a_claim_that_cannot_be_paid_is_written_off_free():
    env, code, lid = league("bidding", 100)
    ann = tid_of(env, lid, "ann")
    items = free(env, lid, "ann", last=1)["items"]
    assert claim(env, lid, "ann", items[0]["id"], bid=60)["ok"] and claim(env, lid, "ann", items[1]["id"], bid=60)["ok"]  # 120 on 100: each is fine alone
    tick(env, lid)
    got = claims_of(env, lid, 1, {ann})
    assert [(r[2], r[3], r[4]) for r in got] == [(items[0]["id"], True, ""), (items[1]["id"], False, "over_budget")]  # in her own order
    state = state_of(env, lid)
    assert state.wire["budget"][ann] == 40 and items[1]["id"] not in state.rosters[ann]
    notes = env.client.get(f"/v1/sim/leagues/{lid}/transactions", headers=hdr("ann")).json()["last_night"]
    assert [(c["add"]["id"], c["ok"], c["text"]) for c in notes["claims"]] == [(items[0]["id"], True, ""), (items[1]["id"], False, "Your bid was more than your budget left")]
    assert [c["bid"] for c in notes["claims"]] == [60, 60]
    assert claim(env, lid, "ann", items[1]["id"], bid=41)["reason"] == "bid_too_high"


def test_a_full_roster_wastes_a_claim_but_never_the_money_and_a_swap_pays_once():
    env, code, lid = league("bidding", 100)
    ann = tid_of(env, lid, "ann")
    n = room(env, lid, "ann")
    items = free(env, lid, "ann", last=1)["items"]
    for item in items[: n + 1]:
        assert claim(env, lid, "ann", item["id"], bid=10)["ok"]
    tick(env, lid)
    got = claims_of(env, lid, 1, {ann})
    assert [r[3] for r in got] == [True] * n + [False] and got[-1][4] == "roster_full" and "paid" not in got[-1][5]
    assert state_of(env, lid).wire["budget"][ann] == 100 - 10 * n


def test_several_claims_in_one_night_settle_in_the_teams_own_order_against_other_teams():
    env, code, lid = league("bidding", 100)
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    items = free(env, lid, "ann", last=1)["items"]
    a, b, c = items[0]["id"], items[1]["id"], items[2]["id"]
    assert claim(env, lid, "ann", a, bid=5)["ok"] and claim(env, lid, "ann", b, bid=90)["ok"]  # her first choice is a small bid, her second a big one
    assert claim(env, lid, "ben", b, bid=50)["ok"] and claim(env, lid, "ben", c, bid=1)["ok"]
    tick(env, lid)
    got = [(r[1], r[2], r[3], r[4]) for r in claims_of(env, lid, 1, {ann, ben})]
    # the highest bid among the claims each team has NEXT goes first: ben's 50 on b, then ann's 5 on a (her first), then her 90 on b is too late
    assert got == [(ben, b, True, ""), (ann, a, True, ""), (ann, b, False, "taken"), (ben, c, True, "")]
    state = state_of(env, lid)
    assert (state.wire["budget"][ann], state.wire["budget"][ben]) == (95, 49)


def test_the_money_never_goes_below_nothing_and_a_season_with_bids_plays_to_a_champion_and_replays_the_same():
    env, code, lid = league("bidding", 200)
    ann = tid_of(env, lid, "ann")
    for item in free(env, lid, "ann", last=1)["items"][:1]:
        assert claim(env, lid, "ann", item["id"], bid=120)["ok"]
    assert play_out(env, lid) == snap_of(env, lid).settings.total_weeks
    state = state_of(env, lid)
    assert state.status == "complete" and state.champion
    assert min(state.wire["budget"].values()) >= 0 and max(state.wire["budget"].values()) <= 200 and state.wire["budget"][ann] <= 80
    spent = {t: 200 - left for t, left in state.wire["budget"].items()}
    paid = {}
    for _, tid, _, ok, _, p in results(env, lid):
        if ok and p.get("paid"):
            paid[tid] = paid.get(tid, 0) + p["paid"]
    assert paid == {t: s for t, s in spent.items() if s}
    rebuilt = replayed(env, lid)
    assert rebuilt.digest() == state.digest() and rebuilt.wire == state.wire
    assert [t["digest"] for t in env.store.ticks(lid)][-1] == state.digest()
    items = env.client.get(f"/v1/sim/leagues/{lid}/transactions", headers=hdr("ben")).json()["items"]
    assert items and all(isinstance(i["bid"], int) and i["bid"] >= 0 for i in items if "bid" in i)


def test_ai_gms_bid_from_their_own_claims_and_their_own_money_spread_over_the_season_and_the_same_every_run(monkeypatch):
    monkeypatch.setattr(friend_league.secrets, "randbits", lambda n: 424242)  # the same league seed both times
    runs = []
    for _ in range(2):
        env, code, lid = league("bidding", 100)
        by_week: dict[str, list[int]] = {}
        play_out(env, lid)
        humans = {tid_of(env, lid, "host"), tid_of(env, lid, "ann"), tid_of(env, lid, "ben")}
        for week, tid, _, ok, _, p in results(env, lid):
            if tid not in humans and "bid" in p:
                assert 0 <= p["bid"] <= 33  # never more than a third of what is left, and 100 is the most there is to start with
                by_week.setdefault(tid, []).append(week)
        state = state_of(env, lid)
        assert min(state.wire["budget"].values()) >= 0
        early = sum(p["paid"] for w, t, _, ok, _, p in results(env, lid) if ok and t not in humans and "paid" in p and w <= 3)
        assert early <= 8 * 100 * 0.35  # nobody spends most of the season's money in the first weeks
        runs.append(json.dumps(sorted(((w, t, a, ok, r, p.get("bid")) for w, t, a, ok, r, p in results(env, lid)), key=repr), sort_keys=True))  # repr: a team may drop and re-sign the same player in a week, so rows can tie on the first fields (None vs a bid)
    assert runs[0] == runs[1]


def test_ai_bids_use_nothing_about_what_people_bid():
    env, code, lid = league("bidding", 100)
    snap = snap_of(env, lid)
    state = state_of(env, lid)
    ai = next(t for t in snap.tids if t not in state.seats)
    claim_row = {"add": "x", "gain": 12.0, "why": "upgrade"}
    before = wire.ai_bid(snap, state, ai, claim_row, 3, 99)
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    assert claim(env, lid, "ann", pid, bid=100)["ok"] and claim(env, lid, "ben", pid, bid=77)["ok"]
    assert wire.ai_bid(snap, state_of(env, lid), ai, claim_row, 3, 99) == before
    assert wire.ai_bid(snap, state, ai, {**claim_row, "why": "depth"}, 3, 99) == 0
    assert wire.ai_bid(snap, state, ai, {**claim_row, "gain": 40.0, "why": "injury"}, 3, 99) >= before


# ------------------------------------------------------------------ nothing hidden leaks


def every_answer(env, code, lid, viewer):
    out = {}
    for path in (f"/v1/sim/leagues/{lid}", f"/v1/sim/leagues/{lid}/lineup", f"/v1/sim/leagues/{lid}/transactions", f"/v1/sim/leagues/{lid}/trades",
                 f"/v1/sim/leagues/{lid}/reactions", "/v1/sim/leagues/mine", "/v1/sim/leagues", "/v1/sim/leagues/options", f"/v1/sim/lobbies/{code}",
                 "/v1/sim/lobbies/mine", "/v1/sim/lobbies/options"):
        res = env.client.get(path, headers=hdr(viewer))
        out[path] = res.json() if res.status_code == 200 else {"status": res.status_code}
    for pos in ("", "QB", "RB", "WR", "TE", "K", "DEF"):
        for page in (1, 2, 3):
            out[f"free-agents {pos} {page}"] = env.client.get(f"/v1/sim/leagues/{lid}/free-agents?pos={pos}&page={page}&page_size=50", headers=hdr(viewer)).json()
    for team in core.get_snapshot(env.store, lid).tids:
        res = env.client.get(f"/v1/sim/leagues/{lid}/trades?partner={team}", headers=hdr(viewer))
        out[f"trades {team}"] = res.json() if res.status_code == 200 else {"status": res.status_code}
    return out


@pytest.mark.parametrize("mode,budget", [("bidding", 100), ("rolling", None)])
def test_nobody_sees_another_teams_pending_claim_or_bid_in_any_answer_before_or_after_the_night(mode, budget):
    env, code, lid = league(mode, budget)
    secret = free(env, lid, "ann", last=1)["items"][:2]
    extra = {"bid": 73} if mode == "bidding" else {}
    ids = [claim(env, lid, "ann", p["id"], **extra)["claim_id"] for p in secret]
    mine = env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ann")).json()
    assert [c["id"] for c in mine["claims"]] == ids and (mode == "rolling" or [c["bid"] for c in mine["claims"]] == [73, 73])
    for viewer in ("ben", "host"):
        seen = every_answer(env, code, lid, viewer)
        text = json.dumps(seen, sort_keys=True)
        found = [i for i in ids if i in text]
        assert not found, viewer
        assert all(not a.get("claim_queued") for k, a in seen.items() if k.startswith("free-agents") for a in a.get("items", []) if a["id"] in {p["id"] for p in secret})
        assert "bid" not in set(keys_of(seen)), viewer  # no bid, anybody's, anywhere in what they read
        assert seen[f"/v1/sim/leagues/{lid}/lineup"]["claims"] == []
        assert seen[f"/v1/sim/leagues/{lid}/transactions"]["items"] == [] or all(i["team_id"] != tid_of(env, lid, "ann") for i in seen[f"/v1/sim/leagues/{lid}/transactions"]["items"])
    tick(env, lid)
    after = env.client.get(f"/v1/sim/leagues/{lid}/transactions", headers=hdr("ben")).json()
    ann = tid_of(env, lid, "ann")
    shown = [i for i in after["items"] if i["team_id"] == ann]
    assert [i["add"]["id"] for i in shown] and (mode == "rolling" or all(i["bid"] == 73 for i in shown))  # what won is public after the night, nothing else
    assert after["last_night"]["claims"] == []  # ben had no claims: he reads nothing about hers


def test_a_claim_that_lost_is_seen_only_by_its_own_team():
    env, code, lid = league("bidding", 100)
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    assert claim(env, lid, "ann", pid, bid=30)["ok"] and claim(env, lid, "ben", pid, bid=31)["ok"]
    tick(env, lid)
    a = env.client.get(f"/v1/sim/leagues/{lid}/transactions", headers=hdr("ann")).json()
    b = env.client.get(f"/v1/sim/leagues/{lid}/transactions", headers=hdr("ben")).json()
    assert [(c["ok"], c["text"], c["bid"]) for c in a["last_night"]["claims"]] == [(False, "Another team got him first", 30)]
    assert [(c["ok"], c["bid"]) for c in b["last_night"]["claims"]] == [(True, 31)]
    host = env.client.get(f"/v1/sim/leagues/{lid}/transactions", headers=hdr("host")).json()
    assert host["last_night"]["claims"] == [] and any(i["bid"] == 31 for i in host["items"]) and not any(i["bid"] == 30 for i in host["items"] if i["add"]["id"] == pid)
    assert env.client.get(f"/v1/sim/leagues/{lid}/transactions", headers=hdr("stranger")).json()["reason"] == "league_not_found"


# ------------------------------------------------------------------ seats, pauses and resumes


def test_a_seat_handed_to_an_ai_gm_and_back_keeps_its_budget_and_its_place():
    env, code, lid = league("bidding", 100)
    ann = tid_of(env, lid, "ann")
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    assert claim(env, lid, "ann", pid, bid=40)["ok"]
    tick(env, lid)
    assert state_of(env, lid).wire["budget"][ann] == 60
    assert post(env, "host", lid, f"teams/{ann}/hand-to-ai")["ok"]
    for _ in range(3):
        tick(env, lid)
    state = state_of(env, lid)
    assert state.seats[ann]["mode"] == "autopilot" and state.wire["budget"][ann] <= 60  # the AI GM spends the same money, never more
    left = state.wire["budget"][ann]
    assert post(env, "host", lid, f"teams/{ann}/open")["ok"]
    assert env.client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr("ann")).json()["ok"]  # back in the seat they left
    assert tid_of(env, lid, "ann") == ann and state_of(env, lid).seats[ann]["mode"] == "human" and state_of(env, lid).wire["budget"][ann] == left
    assert env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ann")).json()["wire"]["budget_left"] == left


def test_a_new_manager_who_takes_a_seat_over_gets_its_remaining_budget_and_its_place_in_the_order():
    env, code, lid = league("rolling")
    ann = tid_of(env, lid, "ann")
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    assert claim(env, lid, "ann", pid)["ok"]
    tick(env, lid)
    order = list(state_of(env, lid).wire["order"])
    place = order.index(ann)
    assert post(env, "host", lid, f"teams/{ann}/remove")["ok"] and post(env, "host", lid, f"teams/{ann}/open")["ok"]
    assert env.client.post(f"/v1/sim/lobbies/{code}/join", json={"team_name": "Cal FC"}, headers=hdr("cal")).json()["ok"]
    assert tid_of(env, lid, "cal") == ann
    assert env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("cal")).json()["wire"]["place"] == place + 1
    assert state_of(env, lid).wire["order"] == order


def test_a_new_manager_in_a_bidding_league_takes_over_the_money_that_is_left():
    env, code, lid = league("bidding", 100)
    ann = tid_of(env, lid, "ann")
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    assert claim(env, lid, "ann", pid, bid=35)["ok"]
    tick(env, lid)
    assert post(env, "host", lid, f"teams/{ann}/remove")["ok"] and post(env, "host", lid, f"teams/{ann}/open")["ok"]
    assert env.client.post(f"/v1/sim/lobbies/{code}/join", json={}, headers=hdr("cal")).json()["ok"]
    assert env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("cal")).json()["wire"]["text"] == "65 of 100 left"
    other = free(env, lid, "cal", last=1)["items"][1]["id"]
    assert claim(env, lid, "cal", other, bid=66)["reason"] == "bid_too_high"


def test_claims_can_be_made_while_the_league_is_paused_and_settle_after_it_resumes():
    env, code, lid = league("bidding", 100)
    ann = tid_of(env, lid, "ann")
    assert post(env, "host", lid, "pause")["ok"]
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    assert claim(env, lid, "ann", pid, bid=25)["ok"]
    assert env.client.get(f"/v1/sim/leagues/{lid}/lineup", headers=hdr("ann")).json()["wire"]["budget_left"] == 100
    assert post(env, "host", lid, "resume")["ok"]
    tick(env, lid)
    assert state_of(env, lid).wire["budget"][ann] == 75 and pid in state_of(env, lid).rosters[ann]


def test_a_resumed_tick_gives_the_same_state_as_a_replay_and_a_checkpoint_resume():
    env, code, lid = league("bidding", 100)
    for week in range(1, 6):
        for user in ("ann", "ben"):
            it = free(env, lid, user, last=1)["items"]
            if room(env, lid, user) > 0:
                claim(env, lid, user, it[week % len(it)]["id"], bid=week * 4)
        tick(env, lid)
    resumed = state_of(env, lid)  # latest checkpoint plus the log after it
    full = replayed(env, lid)  # every event from the start
    assert resumed.digest() == full.digest() and resumed.wire == full.wire and resumed.to_dict()["wire"] == full.to_dict()["wire"]
    assert [t["digest"] for t in env.store.ticks(lid)][-1] == full.digest()
    again = state_of(env, lid)
    assert again.digest() == resumed.digest()


def test_the_worst_record_default_resolves_exactly_as_before_for_the_same_claims():
    env, code, lid = league("worst")
    ann, ben = tid_of(env, lid, "ann"), tid_of(env, lid, "ben")
    snap = snap_of(env, lid)
    pid = free(env, lid, "ann", last=1)["items"][0]["id"]
    assert claim(env, lid, "ann", pid)["ok"] and claim(env, lid, "ben", pid)["ok"]
    order = waiver_order(snap, state_of(env, lid))
    tick(env, lid)
    got = {r[1]: r for r in claims_of(env, lid, 1, {ann, ben})}
    winner = ann if order.index(ann) < order.index(ben) else ben
    assert got[winner][3] is True and got[ben if winner == ann else ann][4] == "taken"
    assert all(not {"bid", "paid", "rolled"} & set(r[5]) for r in results(env, lid))
    assert friend_rules.waiver_of(env.store.get(lid)) == {"mode": "worst", "budget": None}


def test_a_default_season_still_plays_to_a_champion_with_no_waiver_state():
    env, code, lid = league("worst")
    assert play_out(env, lid) == snap_of(env, lid).settings.total_weeks
    state = state_of(env, lid)
    assert state.status == "complete" and state.champion and state.wire == {} and replayed(env, lid).digest() == state.digest()
