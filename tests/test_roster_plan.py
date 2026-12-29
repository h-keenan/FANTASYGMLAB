"""modules.roster_plan: one connected roster plan, checked by simulating the roster through the steps.

Fixtures are plain dicts; nothing here reads players.db or the network."""

from __future__ import annotations

import json
import random

import pytest

from modules import roster_plan as rp

SETTINGS = {"qb_count": 1, "rb_count": 2, "wr_count": 2, "te_count": 1, "regular_flex_count": 1, "k_count": 0, "def_count": 0}
CONTENDER = {"key": "contender", "group": "contender", "label": "Contender", "source": "auto", "confidence": 0.8,
             "rank": 2, "league_size": 12, "record": "5-2", "why": "Auto: strong roster and record"}
REBUILD = {"key": "rebuild", "group": "rebuild", "label": "Rebuild", "source": "declared", "confidence": 1.0,
           "rank": 11, "league_size": 12, "record": "2-5", "why": "You set this in Team Situation"}
RETOOL = {"key": "retool", "group": "retool", "label": "Retool", "source": "auto", "confidence": 0.5,
          "rank": 6, "league_size": 12, "record": "4-3", "why": "Auto: middle of the league"}
WINDOW_OPEN = {"trade_deadline_passed": False, "trade_deadline_week": 11, "weeks_to_deadline": 3, "current_week": 8}


def P(pid, name, pos, age, score, **extra):
    return {"player_id": pid, "name": name, "position": pos, "age": age, "team": "KC", "status": "Active",
            "injury_status": "", "value_score": score, **extra}


def base_roster():
    return [
        P("q1", "Quinn Back", "QB", 27, 9000),
        P("r1", "Rex Runner", "RB", 29, 6000),
        P("r2", "Ray Second", "RB", 24, 3000),
        P("w1", "Will Wide", "WR", 25, 7000),
        P("w2", "Walt Two", "WR", 26, 5000),
        P("w3", "Wes Three", "WR", 23, 2500),
        P("t1", "Tim End", "TE", 28, 4000),
    ]


def deep_roster():
    """The base roster plus a spare WR, so a trade can send a starter and the lineup stays legal."""

    return [*base_roster(), P("w4", "Wade Four", "WR", 24, 1500)]


def asset(row, **extra):
    return {"asset_type": "player", "player_id": row["player_id"], "name": row["name"], "position": row["position"],
            "age": row["age"], "score": row["value_score"], "injury_status": row["injury_status"], **extra}


def pick(season, rnd, rid="1", score=3000):
    return {"asset_type": "pick", "season": season, "round": rnd, "original_roster_id": rid, "label": f"{season} round {rnd}", "score": score}


def idea(send, receive, **extra):
    base = {"partner_team_name": "Rivals", "send_assets": send, "receive_assets": receive, "trade_gain": 800,
            "my_score": sum(a["score"] for a in send), "their_score": sum(a["score"] for a in receive),
            "my_strategy": "Contender", "partner_strategy": "Rebuild", "my_mode": "contender", "partner_mode": "rebuild"}
    base.update(extra)
    return base


def need(pos, tier="primary", wire="marginal", starters=2, **extra):
    return {"position": pos, "tier": tier, "need_type": "starter", "starters": starters, "wire_verdict": wire,
            "weakest_slot": {"slot": f"{pos}2", "rank": 11, "of": 12, "pct": 0.9}, "upgrade": {"ppw": 0.0, "name": "", "player_id": ""},
            "future_gap": False, "aging_starters": [], "injured_starters": [], "surplus_player_ids": [], **extra}


def profile(*, picks=None, cliff=(), rising=()):
    assets = [{"season": s, "round": r, "original_roster_id": "1", "value": 3000} for s, r in (picks or [])]
    return {"age": {"avg": 26.0, "core_avg": 26.4, "league_rank": 4, "cliff_ids": list(cliff), "rising_ids": list(rising)},
            "picks": {"assets": assets, "capital": 3000 * len(assets), "tier": "middle", "count": len(assets),
                      "firsts": sum(1 for _, r in (picks or []) if r == 1)},
            "needs": {"needs": [], "surplus_ids": {}}}


def build(roster=None, extra_players=(), **kw):
    roster = base_roster() if roster is None else roster
    players = {r["player_id"]: r for r in [*roster, *extra_players]}
    args = dict(
        league_id="L1", roster_id=1, score_field="value_score", lineup_settings=SETTINGS,
        active_ids=[r["player_id"] for r in roster], active_limit=10, players=players,
        current_starter_ids=None, posture=CONTENDER, team_profile=profile(picks=[(2027, 1), (2027, 2)]),
        needs_model={"positions": []}, trade_window=WINDOW_OPEN, season_phase="trade_deadline_approach", current_week=8,
    )
    args.update(kw)
    return rp.build_roster_plan(**args)


def steps_of(plan, kind):
    return [s for s in plan["steps"] if s["kind"] == kind]


def rejected_reasons(plan):
    return [(r["kind"], r["reason"]) for r in plan["rejected"]]


# --- shape and facts ---------------------------------------------------------------------------------------------


def test_plan_shape_goal_roster_steps_and_status():
    fa = P("f1", "Free Agent", "RB", 23, 3500)
    plan = build(waiver_adds=[fa], extra_players=[fa], current_starter_ids=["q1", "r1", "r2", "w1", "w2", "w3", "t1"])
    assert plan["version"] == 1 and plan["league_id"] == "L1" and plan["roster_id"] == "1"
    assert plan["goal"]["posture"]["group"] == "contender"
    assert plan["goal"]["summary"].startswith("Win now")
    assert len(plan["goal"]["evidence"]) >= 2
    assert {g["position"] for g in plan["roster"]["groups"]} == {"QB", "RB", "WR", "TE"}
    assert plan["roster"]["size"] == {"active_count": 7, "active_limit": 10, "open_spots": 3, "ir_count": 0, "taxi_count": 0}
    waiver = steps_of(plan, "waiver")[0]
    assert waiver["players_in"][0]["player_id"] == "f1"
    assert set(rp.STEP_KINDS) >= {s["kind"] for s in plan["steps"]}
    assert [s["order"] for s in plan["steps"]] == list(range(1, len(plan["steps"]) + 1))


def test_every_step_states_at_least_two_facts_with_source_and_key():
    fa = P("f1", "Free Agent", "RB", 23, 3500)
    plan = build(waiver_adds=[fa], extra_players=[fa], current_starter_ids=["q1", "r1", "r2", "w1", "w2", "w3", "t1"],
                 needs_model={"positions": [need("RB")]})
    assert plan["steps"]
    for step in plan["steps"]:
        assert len(step["because"]) >= 2, step["id"]
        for fact in step["because"]:
            assert fact["source"] and fact["key"] and fact["text"] and "value" in fact
    text = json.dumps(plan, ensure_ascii=False)
    assert "\u2014" not in text and "\u2013" not in text


def test_step_without_two_facts_is_rejected_not_emitted():
    # No posture, no trade value, unknown ages: nothing real to say about this trade.
    bare = idea([asset(P("w3", "Wes Three", "WR", None, 2500))], [asset(P("x9", "Xavier Nine", "WR", None, 3100))])
    for key in ("trade_gain", "my_strategy", "partner_strategy", "my_mode", "partner_mode"):
        bare.pop(key)
    plan = build(trade_ideas=[bare], posture={}, extra_players=[P("x9", "Xavier Nine", "WR", None, 3100)],
                 roster=[{**r, "age": None} if r["player_id"] == "w3" else r for r in base_roster()])
    assert not steps_of(plan, "trade")
    assert ("trade", rp.R_INSUFFICIENT_EVIDENCE) in rejected_reasons(plan)


def test_step_ids_are_stable_and_content_based():
    a = rp.step_id("waiver", ["f1"], ["d1"])
    assert a == rp.step_id("waiver", ["f1"], ["d1"])
    assert a != rp.step_id("waiver", ["f2"], ["d1"])
    assert a.startswith("rp_waiver_")


# --- conflicts ---------------------------------------------------------------------------------------------------


def test_waiver_and_trade_cannot_fill_the_same_hole():
    fa = P("f1", "Free Agent", "RB", 23, 3500)
    star = P("x1", "Star Back", "RB", 24, 6500)
    trade = idea([asset(P("w3", "Wes Three", "WR", 23, 2500))], [asset(star)])
    # The wire only holds a marginal RB: the trade gets the hole, the waiver becomes its alternative.
    plan = build(waiver_adds=[fa], trade_ideas=[trade], extra_players=[fa, star], needs_model={"positions": [need("RB", wire="marginal")]})
    assert [s["kind"] for s in plan["steps"] if s["kind"] in ("waiver", "trade")] == ["trade"]
    kept = steps_of(plan, "trade")[0]
    rej = next(r for r in plan["rejected"] if r["kind"] == "waiver")
    assert rej["reason"] == rp.R_HOLE_ALREADY_FILLED and rej["conflicts_with"] == kept["id"]
    assert kept["alternative"]["kind"] == "waiver" and kept["alternative"]["players_in"][0]["player_id"] == "f1"
    # When the wire holds a real upgrade the waiver wins and the trade is the one dropped.
    plan = build(waiver_adds=[fa], trade_ideas=[trade], extra_players=[fa, star], needs_model={"positions": [need("RB", wire="upgrade")]})
    assert [s["kind"] for s in plan["steps"] if s["kind"] in ("waiver", "trade")] == ["waiver"]
    assert ("trade", rp.R_HOLE_ALREADY_FILLED) in rejected_reasons(plan)
    assert plan["holes"][0]["served_by"] == steps_of(plan, "waiver")[0]["id"]


def test_two_waiver_adds_for_the_same_hole_keep_the_first():
    a, b = P("f1", "First Add", "RB", 23, 3500), P("f2", "Second Add", "RB", 22, 3400)
    plan = build(waiver_adds=[a, b], extra_players=[a, b], needs_model={"positions": [need("RB", wire="upgrade")]})
    assert [s["players_in"][0]["player_id"] for s in steps_of(plan, "waiver")] == ["f1"]
    assert steps_of(plan, "waiver")[0]["alternative"]["players_in"][0]["player_id"] == "f2"


def test_a_player_leaves_the_roster_at_most_once():
    fa = P("f1", "Free Agent", "RB", 23, 3500)
    add = {**fa, "drop_suggestion": {"drop": {"player_id": "w3", "name": "Wes Three"}}}
    trade = idea([asset(P("w3", "Wes Three", "WR", 23, 2500))], [asset(P("x2", "Extra Wide", "WR", 22, 2800))])
    plan = build(waiver_adds=[add], trade_ideas=[trade], extra_players=[fa, P("x2", "Extra Wide", "WR", 22, 2800)])
    waiver = steps_of(plan, "waiver")[0]
    assert [p["player_id"] for p in waiver["players_out"]] == ["w3"]
    rej = next(r for r in plan["rejected"] if r["kind"] == "trade")
    assert rej["reason"] == rp.R_PLAYER_ALREADY_MOVED and rej["conflicts_with"] == waiver["id"]
    # No kept step moves the same player twice.
    out_ids = [p["player_id"] for s in plan["steps"] for p in s["players_out"] if s["kind"] != "lineup"]
    assert len(out_ids) == len(set(out_ids))


def test_a_step_cannot_use_a_player_who_is_not_on_the_roster():
    ghost = idea([asset(P("zz", "Not Mine", "WR", 25, 2000))], [asset(P("x2", "Extra Wide", "WR", 22, 2800))])
    plan = build(trade_ideas=[ghost], extra_players=[P("x2", "Extra Wide", "WR", 22, 2800)])
    assert ("trade", rp.R_PLAYER_NOT_ON_ROSTER) in rejected_reasons(plan)


def test_adding_a_player_already_owned_is_rejected():
    owned = idea([asset(P("w3", "Wes Three", "WR", 23, 2500))], [asset(base_roster()[0])])
    plan = build(trade_ideas=[owned])
    assert ("trade", rp.R_PLAYER_ALREADY_ACQUIRED) in rejected_reasons(plan)


def test_trade_that_leaves_no_legal_lineup_is_rejected():
    # The only QB goes out for a WR: the QB slot cannot be filled.
    trade = idea([asset(base_roster()[0])], [asset(P("x3", "Wide Three", "WR", 24, 8000))])
    plan = build(trade_ideas=[trade], extra_players=[P("x3", "Wide Three", "WR", 24, 8000)], posture=RETOOL)
    rej = next(r for r in plan["rejected"] if r["kind"] == "trade")
    assert rej["reason"] == rp.R_NO_LEGAL_LINEUP and "QB" in rej["detail"]


def test_ruled_out_replacement_does_not_make_a_lineup_legal():
    hurt = P("x4", "Hurt Quarterback", "QB", 28, 8000, status="Injured Reserve", injury_status="Out")
    trade = idea([asset(base_roster()[0])], [asset(hurt)])
    plan = build(trade_ideas=[trade], extra_players=[hurt], posture=RETOOL)
    assert ("trade", rp.R_NO_LEGAL_LINEUP) in rejected_reasons(plan)


def test_roster_full_needs_a_named_drop():
    fa = P("f1", "Free Agent", "RB", 23, 3500)
    full = build(waiver_adds=[fa], extra_players=[fa], active_limit=7)
    assert not steps_of(full, "waiver")
    assert ("waiver", rp.R_ROSTER_FULL_NO_DROP) in rejected_reasons(full)
    assert "waiver_drop_not_connected" in full["missing"]
    add = {**fa, "drop_suggestion": {"drop": {"player_id": "w3", "name": "Wes Three"}}}
    with_drop = build(waiver_adds=[add], extra_players=[fa], active_limit=7)
    step = steps_of(with_drop, "waiver")[0]
    assert step["action"] == "Claim F. Agent and drop W. Three"
    assert step["players_out"][0]["player_id"] == "w3"


def test_trade_that_overfills_the_roster_without_a_satisfied_drop_is_rejected():
    spare = P("w4", "Wade Four", "WR", 24, 1200)
    roster = [*base_roster(), spare]
    incoming = [P("x5", "Wide Five", "WR", 24, 2600), P("x6", "Wide Six", "WR", 24, 2700)]
    two_for_one = idea([asset(P("w3", "Wes Three", "WR", 23, 2500))], [asset(p) for p in incoming],
                       roster_overflow={"need": 1, "drops": [], "satisfied": False})
    plan = build(roster=roster, trade_ideas=[two_for_one], active_limit=8, posture=RETOOL, extra_players=incoming)
    assert ("trade", rp.R_ROSTER_FULL_NO_DROP) in rejected_reasons(plan)
    # The engine named the cut: the trade is kept and the drop appears as a player out.
    satisfied = dict(two_for_one, roster_overflow={"need": 1, "satisfied": True, "drops": [{"player_id": "w4", "name": "Wade Four"}]})
    plan = build(roster=roster, trade_ideas=[satisfied], active_limit=8, posture=RETOOL, extra_players=incoming)
    assert {p["player_id"] for p in steps_of(plan, "trade")[0]["players_out"]} == {"w3", "w4"}
    # Without any overflow note the simulation itself refuses to go over the limit.
    plain = dict(two_for_one, roster_overflow=None)
    plan = build(roster=roster, trade_ideas=[plain], active_limit=8, posture=RETOOL, extra_players=incoming)
    assert ("trade", rp.R_ROSTER_FULL_NO_DROP) in rejected_reasons(plan)


def test_trade_deadline_passed_drops_every_trade_but_keeps_waivers():
    fa = P("f1", "Free Agent", "RB", 23, 3500)
    trade = idea([asset(P("w3", "Wes Three", "WR", 23, 2500))], [asset(P("x2", "Extra Wide", "WR", 22, 2800))])
    pick_only = idea([], [], send_assets=[pick(2027, 2)], receive_assets=[pick(2028, 2, "5")])
    plan = build(waiver_adds=[fa], trade_ideas=[trade, pick_only], extra_players=[fa, P("x2", "Extra Wide", "WR", 22, 2800)],
                 trade_window={**WINDOW_OPEN, "trade_deadline_passed": True, "weeks_to_deadline": None})
    assert not steps_of(plan, "trade") and not steps_of(plan, "pick")
    assert steps_of(plan, "waiver")
    assert sorted(rejected_reasons(plan)) == [("pick", rp.R_DEADLINE_PASSED), ("trade", rp.R_DEADLINE_PASSED)]


def test_pick_ownership_is_checked_against_the_pick_capital():
    owned = idea([], [], send_assets=[pick(2027, 1)], receive_assets=[pick(2028, 1, "5")])
    not_owned = idea([], [], send_assets=[pick(2030, 1)], receive_assets=[pick(2028, 2, "6")])
    plan = build(trade_ideas=[owned, not_owned], team_profile=profile(picks=[(2027, 1)]), posture=RETOOL)
    assert [s["kind"] for s in plan["steps"] if s["kind"] in ("pick", "trade")] == ["pick"]
    assert ("pick", rp.R_PICK_NOT_OWNED) in rejected_reasons(plan)


def test_same_pick_cannot_be_sent_twice():
    one = idea([], [], send_assets=[pick(2027, 1)], receive_assets=[pick(2028, 1, "5")])
    two = idea([], [], send_assets=[pick(2027, 1)], receive_assets=[pick(2028, 2, "6")])
    plan = build(trade_ideas=[one, two], team_profile=profile(picks=[(2027, 1)]), posture=RETOOL)
    assert len([s for s in plan["steps"] if s["kind"] == "pick"]) == 1
    assert ("pick", rp.R_PICK_ALREADY_MOVED) in rejected_reasons(plan)


def test_unknown_pick_holdings_are_reported_not_assumed():
    one = idea([], [], send_assets=[pick(2027, 1)], receive_assets=[pick(2028, 1, "5")])
    plan = build(trade_ideas=[one], team_profile=None, posture=RETOOL)
    assert "team_profile_missing" in plan["missing"] and "picks_unverified" in plan["missing"]
    step = next(s for s in plan["steps"] if s["kind"] == "pick")
    assert step["unverified"] == ["picks"]


def test_later_step_cannot_reopen_a_hole_an_earlier_step_filled():
    fa = P("f1", "Free Agent", "RB", 23, 3500)
    sell_rb = idea([asset(base_roster()[2])], [asset(P("x7", "Wide Seven", "WR", 24, 3000))])  # sends r2
    plan = build(waiver_adds=[fa], trade_ideas=[sell_rb], extra_players=[fa, P("x7", "Wide Seven", "WR", 24, 3000)],
                 needs_model={"positions": [need("RB", wire="upgrade")]}, posture=RETOOL)
    assert steps_of(plan, "waiver") and not steps_of(plan, "trade")
    rej = next(r for r in plan["rejected"] if r["kind"] == "trade")
    assert rej["reason"] == rp.R_REOPENS_HOLE and rej["conflicts_with"] == steps_of(plan, "waiver")[0]["id"]


# --- dependencies ------------------------------------------------------------------------------------------------


def test_trade_that_is_only_legal_after_a_waiver_depends_on_it():
    # RB2 goes out for a WR; the roster still fields two RBs only because the waiver add came first.
    fa = P("f1", "Free Agent", "RB", 23, 3500)
    sell_rb = idea([asset(base_roster()[2])], [asset(P("x7", "Wide Seven", "WR", 24, 7000))])
    plan = build(waiver_adds=[fa], trade_ideas=[sell_rb], extra_players=[fa, P("x7", "Wide Seven", "WR", 24, 7000)], posture=RETOOL)
    waiver, trade = steps_of(plan, "waiver")[0], steps_of(plan, "trade")[0]
    assert waiver["id"] in trade["depends_on"] and trade["id"] in waiver["enables"]
    order = [s["id"] for s in plan["steps"]]
    assert order.index(waiver["id"]) < order.index(trade["id"])
    alone = build(trade_ideas=[sell_rb], extra_players=[P("x7", "Wide Seven", "WR", 24, 7000)], posture=RETOOL)
    assert ("trade", rp.R_NO_LEGAL_LINEUP) in rejected_reasons(alone)


def test_lineup_step_depends_on_the_waiver_it_starts():
    fa = P("f1", "Free Agent", "RB", 23, 8000)
    plan = build(waiver_adds=[fa], extra_players=[fa], current_starter_ids=["q1", "r1", "r2", "w1", "w2", "w3", "t1"], posture=RETOOL)
    waiver, lineup = steps_of(plan, "waiver")[0], steps_of(plan, "lineup")[0]
    assert waiver["id"] in lineup["depends_on"] and lineup["id"] in waiver["enables"]
    assert "f1" in [p["player_id"] for p in lineup["players_in"]]
    order = [s["id"] for s in plan["steps"]]
    assert order.index(waiver["id"]) < order.index(lineup["id"])


def test_a_trade_that_sends_a_player_the_lineup_step_starts_runs_after_it():
    # The FLEX slot is empty in the real lineup; the plan starts w3 there, and a trade then sends him.
    sell_w3 = idea([asset(base_roster()[5])], [asset(P("x8", "Wide Eight", "WR", 22, 2600))])
    plan = build(roster=deep_roster(), trade_ideas=[sell_w3], extra_players=[P("x8", "Wide Eight", "WR", 22, 2600)],
                 current_starter_ids=["q1", "r1", "r2", "w1", "w2", "t1"], posture=RETOOL)
    lineup, trade = steps_of(plan, "lineup")[0], steps_of(plan, "trade")[0]
    assert "w3" in [p["player_id"] for p in lineup["players_in"]]
    assert lineup["id"] in trade["depends_on"] and trade["id"] in lineup["enables"]
    order = [s["id"] for s in plan["steps"]]
    assert order.index(lineup["id"]) < order.index(trade["id"])


def test_dependencies_only_point_at_kept_steps():
    plan = build(waiver_adds=[P("f1", "Free Agent", "RB", 23, 3500)], extra_players=[P("f1", "Free Agent", "RB", 23, 3500)],
                 current_starter_ids=["q1", "r1", "r2", "w1", "w2", "w3", "t1"])
    ids = {s["id"] for s in plan["steps"]}
    for s in plan["steps"]:
        assert set(s["depends_on"]) <= ids and set(s["enables"]) <= ids


# --- goal agreement ----------------------------------------------------------------------------------------------


def test_rebuild_does_not_sell_youth_for_an_ageing_veteran():
    young = P("y1", "Young Wide", "WR", 21, 6500)
    vet = P("v1", "Old Wide", "WR", 33, 6400)
    roster = [*base_roster(), young]
    trade = idea([asset(young)], [asset(vet)])
    plan = build(roster=roster, trade_ideas=[trade], extra_players=[vet], posture=REBUILD, team_profile=profile(picks=[(2027, 1)], rising=["y1"]))
    assert any(h["players_held"][0]["player_id"] == "y1" for h in steps_of(plan, "hold"))
    rej = next(r for r in plan["rejected"] if r["kind"] == "trade")
    assert rej["reason"] == rp.R_GOAL_MISMATCH and "rebuild" in rej["detail"].lower()
    assert rej["conflicts_with"] in [h["id"] for h in steps_of(plan, "hold")]


def test_rebuild_may_sell_an_ageing_veteran_for_a_pick():
    vet = P("v2", "Old Back", "RB", 31, 5000)
    roster = [*base_roster(), vet]
    trade = idea([asset(vet)], [], receive_assets=[pick(2028, 1, "5", 4000)])
    plan = build(roster=roster, trade_ideas=[trade], posture=REBUILD)
    assert steps_of(plan, "trade")


def test_tank_reads_like_rebuild_and_fringe_contender_like_contender():
    young = P("y1", "Young Wide", "WR", 21, 6500)
    vet = P("v1", "Old Wide", "WR", 33, 6400)
    trade = idea([asset(young)], [asset(vet)])
    tank = {**REBUILD, "key": "tank", "label": "Tank/Rebuild"}
    plan = build(roster=[*base_roster(), young], trade_ideas=[trade], extra_players=[vet], posture=tank)
    assert ("trade", rp.R_GOAL_MISMATCH) in rejected_reasons(plan)
    fringe = {**CONTENDER, "key": "fringe_contender", "label": "Fringe Contender"}
    sell_starter = idea([asset(base_roster()[3])], [], receive_assets=[pick(2028, 1, "5", 6000)])
    plan = build(roster=deep_roster(), trade_ideas=[sell_starter], posture=fringe)
    assert ("trade", rp.R_GOAL_MISMATCH) in rejected_reasons(plan)


def test_contender_does_not_sell_a_starter_without_a_starter_back():
    sell_starter = idea([asset(base_roster()[3])], [], receive_assets=[pick(2028, 1, "5", 6000)])
    plan = build(roster=deep_roster(), trade_ideas=[sell_starter], posture=CONTENDER)
    rej = next(r for r in plan["rejected"] if r["kind"] == "trade")
    assert rej["reason"] == rp.R_GOAL_MISMATCH and "contender" in rej["detail"].lower()
    better = P("x9", "Better Wide", "WR", 26, 9000)
    upgrade = idea([asset(base_roster()[3])], [asset(better)])
    plan = build(roster=deep_roster(), trade_ideas=[upgrade], extra_players=[better], posture=CONTENDER)
    assert steps_of(plan, "trade")


def test_retool_has_no_protected_core_beyond_the_lineup_rules():
    sell_starter = idea([asset(base_roster()[3])], [asset(P("x1", "Back Up", "WR", 25, 4000))])
    plan = build(roster=deep_roster(), trade_ideas=[sell_starter], extra_players=[P("x1", "Back Up", "WR", 25, 4000)], posture=RETOOL)
    assert not steps_of(plan, "hold") and steps_of(plan, "trade")


def test_goal_notes_tension_between_posture_and_odds():
    plan = build(playoff_odds={"playoff_probability": 4.0, "eliminated": False})
    assert plan["goal"]["tension"][0]["key"] == "tension.contender_low_odds"
    plan = build(posture=REBUILD, playoff_odds={"playoff_probability": 80.0})
    assert plan["goal"]["tension"][0]["key"] == "tension.rebuild_high_odds"
    assert build(playoff_odds={"playoff_probability": 55.0})["goal"]["tension"] == []


# --- timing ------------------------------------------------------------------------------------------------------


def test_timing_by_kind_and_phase():
    fa = P("f1", "Free Agent", "RB", 23, 3500)
    trade = idea([asset(base_roster()[2])], [asset(P("x7", "Wide Seven", "WR", 24, 7000))])
    plan = build(waiver_adds=[fa], trade_ideas=[trade], extra_players=[fa, P("x7", "Wide Seven", "WR", 24, 7000)], posture=RETOOL,
                 current_starter_ids=["q1", "r1", "r2", "w1", "w2", "w3", "t1"], next_kickoff_at="2026-12-28T18:00:00+00:00")
    assert steps_of(plan, "waiver")[0]["timing"]["when"] == rp.WHEN_WAIVER
    assert steps_of(plan, "lineup")[0]["timing"]["kickoff_at"] == "2026-12-28T18:00:00+00:00"
    t = steps_of(plan, "trade")[0]["timing"]
    assert t["when"] == rp.WHEN_TRADE_DEADLINE and t["deadline_week"] == 11 and t["weeks_left"] == 3
    late = build(trade_ideas=[trade], extra_players=[P("x7", "Wide Seven", "WR", 24, 7000)], posture=RETOOL, season_phase="playoff_push",
                 waiver_adds=[fa])
    assert steps_of(late, "trade")[0]["timing"]["when"] == rp.WHEN_BEFORE_PLAYOFFS
    off = build(waiver_adds=[fa], extra_players=[fa], season_phase="offseason_adjacent", current_week=None)
    assert steps_of(off, "waiver")[0]["timing"]["when"] == rp.WHEN_OFFSEASON


# --- missing inputs ----------------------------------------------------------------------------------------------


def test_missing_inputs_are_reported_never_invented():
    plan = rp.build_roster_plan(
        league_id="L1", roster_id=1, score_field="value_score", lineup_settings=SETTINGS,
        active_ids=[r["player_id"] for r in base_roster()], players={r["player_id"]: r for r in base_roster()},
    )
    assert plan["status"] == "partial" and plan["model_status"]["degraded"] is True
    for code in ("team_profile_missing", "roster_needs_missing", "posture_default", "roster_limit_missing",
                 "trade_window_missing", "current_lineup_missing"):
        assert code in plan["missing"], code
    assert [r["code"] for r in plan["model_status"]["reasons"]] == plan["missing"]
    assert not plan["steps"] and not plan["holes"]


def test_unavailable_inputs_are_named_by_the_caller():
    plan = build(unavailable=["waivers", "trades", "bye_cover", "playoff_odds"])
    for code in ("waivers_unavailable", "trades_unavailable", "bye_cover_unavailable", "playoff_odds_unavailable"):
        assert code in plan["missing"]
    assert plan["status"] == "partial"


def test_rows_missing_for_roster_players_are_reported():
    roster = base_roster()
    plan = build(roster=roster, active_ids=[*[r["player_id"] for r in roster], "ghost"])
    assert "roster_rows_missing" in plan["missing"]


def test_full_inputs_give_an_ok_plan_and_lists_what_is_not_connected():
    fa = P("f1", "Free Agent", "RB", 23, 3500)
    plan = build(waiver_adds=[fa], extra_players=[fa], current_starter_ids=["q1", "r1", "r2", "w1", "w2", "w3", "t1"],
                 next_kickoff_at="2026-12-28T18:00:00+00:00")
    assert plan["missing"] == [] and plan["status"] == "ok"
    assert set(plan["inputs"]["not_connected"]) == {"manager_tendencies", "decision_outcome_history", "usage_roles"}


def test_empty_plan_status_when_nothing_to_do():
    plan = build(next_kickoff_at="x", current_starter_ids=["q1", "r1", "r2", "w1", "w2", "w3", "t1"], posture=RETOOL)
    assert plan["steps"] == [] and plan["status"] == "empty"


def test_truncated_trade_card_is_rejected():
    card = {"partner_team_name": "Rivals", "trade_gain": 100, "send_score": 9999, "receive_score": 100,
            "package": {"send": [asset(P(f"s{i}", f"S{i}", "WR", 25, 100)) for i in range(3)], "receive": [asset(P("x1", "X One", "WR", 25, 100))]}}
    converted = rp.idea_from_card(card, max_side_assets=3)
    assert converted["assets_truncated"] is True
    plan = build(trade_ideas=[converted], extra_players=[P("x1", "X One", "WR", 25, 100)])
    assert ("trade", rp.R_INCOMPLETE) in rejected_reasons(plan)
    whole = dict(card, send_score=300)
    assert rp.idea_from_card(whole, max_side_assets=3)["assets_truncated"] is False


# --- lineup formats ----------------------------------------------------------------------------------------------


def test_superflex_second_quarterback_is_protected_by_the_slot():
    sf = {**SETTINGS, "superflex_count": 1}
    roster = [*base_roster(), P("q2", "Second Back", "QB", 25, 7000)]
    sell_qb2 = idea([asset(roster[-1])], [asset(P("x1", "Plain Wide", "WR", 25, 1500))])
    # With a super flex slot the bench WR3 / RB can fill it, so selling QB2 is legal ...
    legal = build(roster=roster, lineup_settings=sf, trade_ideas=[sell_qb2], extra_players=[P("x1", "Plain Wide", "WR", 25, 1500)], posture=RETOOL)
    assert steps_of(legal, "trade")
    # ... but with 2QB starting slots it is not.
    two_qb = {**SETTINGS, "qb_format": "2QB", "qb_count": 2}
    illegal = build(roster=roster, lineup_settings=two_qb, trade_ideas=[sell_qb2], extra_players=[P("x1", "Plain Wide", "WR", 25, 1500)], posture=RETOOL)
    assert ("trade", rp.R_NO_LEGAL_LINEUP) in rejected_reasons(illegal)


def test_te_premium_league_open_te_slot_becomes_a_hole_a_waiver_can_fill():
    tep = {**SETTINGS, "te_premium": True}
    hurt = P("t1", "Tim End", "TE", 28, 4000, status="Injured Reserve", injury_status="Out")
    roster = [*base_roster()[:-1], hurt]
    te = P("f9", "Free Tight", "TE", 24, 2000)
    plan = build(roster=roster, lineup_settings=tep, waiver_adds=[te], extra_players=[te], posture=RETOOL)
    assert plan["roster"]["lineup"]["open_slots"] == ["TE"]
    hole = next(h for h in plan["holes"] if h["id"] == "slot:TE")
    waiver = steps_of(plan, "waiver")[0]
    assert hole["served_by"] == waiver["id"] and plan["roster"]["lineup"]["open_slots_after_plan"] == []


def test_idp_slots_are_part_of_the_legal_lineup():
    idp = {**SETTINGS, "idp_slots": {"LB": 1}}
    lb = P("l1", "Line Backer", "LB", 26, 3000)
    roster = [*base_roster(), lb]
    sell_lb = idea([asset(lb)], [asset(P("x1", "Plain Wide", "WR", 25, 2000))])
    plan = build(roster=roster, lineup_settings=idp, trade_ideas=[sell_lb], extra_players=[P("x1", "Plain Wide", "WR", 25, 2000)], posture=RETOOL)
    assert ("trade", rp.R_NO_LEGAL_LINEUP) in rejected_reasons(plan)
    assert any(g["position"] == "LB" for g in plan["roster"]["groups"])


def test_odd_flex_slots_wrrb_and_rec_flex():
    odd = {**SETTINGS, "regular_flex_count": 0, "wrrb_flex_count": 1, "rec_flex_count": 1}
    plan = build(roster=deep_roster(), lineup_settings=odd, posture=RETOOL)
    assert plan["roster"]["lineup"]["open_slots"] == []
    thin = [r for r in base_roster() if r["player_id"] not in {"w3", "r2"}]
    plan = build(roster=thin, lineup_settings=odd, posture=RETOOL)
    assert set(plan["roster"]["lineup"]["open_slots"]) <= {"RB", "WR/RB", "REC_FLEX"} and plan["roster"]["lineup"]["open_slots"]


def test_bye_cover_hole_is_served_by_a_suggested_waiver_add():
    fa = P("f1", "Free Agent", "RB", 23, 3500)
    bye = {"week": 9, "weeks_away": 1, "position": "RB", "depth": 1, "also_on_bye": 0, "suggestions": [{"player_id": "f1", "name": "Free Agent"}]}
    plan = build(waiver_adds=[fa], extra_players=[fa], bye_cover=bye)
    hole = next(h for h in plan["holes"] if h["kind"] == rp.HOLE_BYE)
    assert hole["served_by"] == steps_of(plan, "waiver")[0]["id"]
    assert any(f["key"] == "bye.week" for f in steps_of(plan, "waiver")[0]["because"])


def test_ageing_starters_future_hole_is_served_by_young_cover():
    youth = P("f2", "Young Back", "RB", 21, 3200)
    old = {**need("RB", tier="covered", wire="marginal"), "future_gap": True, "aging_starters": ["Rex Runner"]}
    plan = build(waiver_adds=[youth], extra_players=[youth], needs_model={"positions": [old]})
    assert next(h for h in plan["holes"] if h["id"] == "future:RB")["served_by"] == steps_of(plan, "waiver")[0]["id"]


# --- determinism -------------------------------------------------------------------------------------------------


def test_same_inputs_same_plan_regardless_of_input_order():
    fa, fb = P("f1", "Free Agent", "RB", 23, 3500), P("f2", "Second Add", "WR", 22, 3000)
    trade = idea([asset(base_roster()[2])], [asset(P("x7", "Wide Seven", "WR", 24, 7000))])
    kwargs = dict(waiver_adds=[fa, fb], trade_ideas=[trade], extra_players=[fa, fb, P("x7", "Wide Seven", "WR", 24, 7000)],
                  current_starter_ids=["q1", "r1", "r2", "w1", "w2", "w3", "t1"], posture=RETOOL)
    first = json.dumps(build(**kwargs), sort_keys=True, default=str)
    assert first == json.dumps(build(**kwargs), sort_keys=True, default=str)
    roster = base_roster()
    random.Random(7).shuffle(roster)
    shuffled = build(roster=roster, **kwargs)
    ordered = build(**kwargs)
    assert [s["id"] for s in shuffled["steps"]] == [s["id"] for s in ordered["steps"]]
    assert [r["id"] for r in shuffled["rejected"]] == [r["id"] for r in ordered["rejected"]]


def test_flag_default_off(monkeypatch):
    monkeypatch.delenv(rp.ROSTER_PLAN_ENV_KEY, raising=False)
    assert rp.enabled() is False
    monkeypatch.setenv(rp.ROSTER_PLAN_ENV_KEY, "1")
    assert rp.enabled() is True
    monkeypatch.setenv(rp.ROSTER_PLAN_ENV_KEY, "off")
    assert rp.enabled() is False


def test_rejected_entries_are_machine_readable():
    ghost = idea([asset(P("zz", "Not Mine", "WR", 25, 2000))], [asset(P("x2", "Extra Wide", "WR", 22, 2800))])
    plan = build(trade_ideas=[ghost], extra_players=[P("x2", "Extra Wide", "WR", 22, 2800)])
    rej = plan["rejected"][0]
    assert set(rej) >= {"id", "kind", "action", "players_in", "players_out", "picks_in", "picks_out", "reason", "detail", "conflicts_with", "serves"}
    assert rej["reason"] in {v for k, v in vars(rp).items() if k.startswith("R_")}


@pytest.mark.parametrize("kind", rp.STEP_KINDS)
def test_step_kinds_are_the_documented_six(kind):
    # "ir_move" is the sixth, added with docs/roster-plan.md: an injured player moved to an open IR spot.
    assert kind in {"lineup", "waiver", "trade", "hold", "pick", "ir_move"}


# --- acquisition packages: arranged, never built ---------------------------------------------------------------


def test_plan_cannot_emit_a_package_that_did_not_come_from_a_validated_idea():
    """roster_plan is a downstream presenter (modules/recommendation_surfaces.py). Ideas that failed
    modules.target_viability never reach it; and whatever it is given, a step carries exactly one idea's assets."""

    from modules import target_viability, trade_ideas

    ir = P("ir", "IR Guy", "RB", 24, 2600, status="Inactive", injury_status="IR", injury_body_part="Knee", depth_chart_order=6)
    ok = P("ok", "Starter Back", "RB", 26, 2600, depth_chart_order=1)
    import os
    os.environ[target_viability.ENV_KEY] = "1"
    try:
        import pandas as pd
        assets = [asset(ir, label=ir["name"]), asset(ok, label=ok["name"])]
        viable = trade_ideas._viable_target_assets(
            [{**a, "label": a["name"]} for a in assets], pd.DataFrame([ir, ok]), strategy="contender", league_settings={"current_week": 11}
        )
    finally:
        os.environ.pop(target_viability.ENV_KEY, None)
    assert [a["player_id"] for a in viable] == ["ok"]
    ideas = [idea([asset(base_roster()[5])], [asset(ok)])]  # only the viable target is ever offered to the plan
    plan = build(roster=deep_roster(), trade_ideas=ideas, extra_players=[ok, ir], posture=RETOOL)
    seen = {p["player_id"] for s in plan["steps"] for p in s["players_in"] + s["players_out"]}
    assert "ir" not in seen
    for s in steps_of(plan, "trade"):
        given = ideas[0]
        assert {p["player_id"] for p in s["players_in"]} <= {a["player_id"] for a in given["receive_assets"]}
        assert {p["player_id"] for p in s["players_out"]} <= {a["player_id"] for a in given["send_assets"]}


def test_roster_plan_never_imports_the_package_builders():
    import pathlib

    src = pathlib.Path(rp.__file__).read_text(encoding="utf-8")
    for token in ("import trade_ideas", "from modules.trade_ideas", "trade_hub_engine import", "multi_team_trade_finder", "_make_idea("):
        assert token not in src, token


# --- real-league findings: the contest, the kicker slot, the holds -------------------------------------------------


def test_a_winner_that_fails_the_roster_simulation_does_not_block_the_next_best_for_the_hole():
    """The first RB add has no drop on a full roster. It must not keep the RB hole from the second add, who has one."""

    roster = deep_roster()
    a = P("fa", "Alpha Back", "RB", 23, 3600)
    b = P("fb", "Bravo Back", "RB", 23, 3500, drop_suggestion={"drop": {"player_id": "w4"}})
    plan = build(roster=roster, active_limit=len(roster), waiver_adds=[a, b], extra_players=[a, b],
                 needs_model={"positions": [need("RB")]})
    waiver = steps_of(plan, "waiver")
    assert [s["players_in"][0]["player_id"] for s in waiver] == ["fb"]
    assert "drop W. Four" in waiver[0]["action"]
    reasons = {r["players_in"][0]["player_id"]: r["reason"] for r in plan["rejected"] if r["kind"] == "waiver"}
    assert reasons == {"fa": rp.R_ROSTER_FULL_NO_DROP}  # no reject names a step that does not exist


def test_no_rejection_blames_a_step_that_is_not_in_the_plan():
    roster = deep_roster()
    fas = [P(f"f{i}", f"Free Back{i}", "RB", 23, 3600 - i) for i in range(3)]
    plan = build(roster=roster, active_limit=len(roster), waiver_adds=fas, extra_players=fas, needs_model={"positions": [need("RB")]})
    ids = {s["id"] for s in plan["steps"]}
    for r in plan["rejected"]:
        assert r["conflicts_with"] is None or r["conflicts_with"] in ids


KICKER_SETTINGS = {**SETTINGS, "k_count": 1}


def test_an_empty_kicker_slot_is_filled_even_when_the_ranker_lists_kickers_after_other_adds():
    roster = [*base_roster(), P("k0", "Old Kicker", "K", 30, 900, status="Inactive", injury_status="IR")]
    flood = [P(f"f{i}", f"Free Back{i}", "RB", 23, 3600 - i) for i in range(4)]
    kicker = P("k1", "Free Kicker", "K", 27, 1200, drop_suggestion={"drop": {"player_id": "k0"}})
    plan = build(roster=roster, active_limit=len(roster), lineup_settings=KICKER_SETTINGS, waiver_adds=[*flood, kicker],
                 extra_players=[*flood, kicker])
    assert any(h["id"] == "slot:K" for h in plan["holes"])
    claimed = [s["players_in"][0]["player_id"] for s in steps_of(plan, "waiver")]
    assert "k1" in claimed
    assert next(h for h in plan["holes"] if h["id"] == "slot:K")["served_by"] is not None
    assert plan["roster"]["lineup"]["open_slots_after_plan"] == []


def test_at_most_three_waiver_steps_and_the_overflow_is_audited():
    flood = [P(f"f{i}", f"Free Wide{i}", "WR", 23, 3600 - i) for i in range(6)]
    plan = build(waiver_adds=flood, extra_players=flood, active_limit=20)
    assert len(steps_of(plan, "waiver")) == rp.MAX_WAIVER_CANDIDATES
    assert [s["players_in"][0]["player_id"] for s in steps_of(plan, "waiver")] == ["f0", "f1", "f2"]
    assert [r["players_in"][0]["player_id"] for r in plan["rejected"] if r["reason"] == rp.R_WAIVER_LIMIT] == ["f3", "f4", "f5"]


def test_a_kicker_is_never_a_hold():
    roster = [*base_roster(), P("k0", "Young Kicker", "K", 22, 9999)]
    plan = build(roster=roster, posture=REBUILD, lineup_settings=KICKER_SETTINGS, current_starter_ids=[])
    held = [h["player_id"] for s in plan["steps"] if s["kind"] == "hold" for h in s["players_held"]]
    assert "k0" not in held


# --- the real bracket beats the odds model once the playoffs have started -------------------------------------------


ODDS_IN_FIELD = {"playoff_probability": 100.0, "eliminated": False}


def test_a_team_out_of_the_bracket_is_not_told_it_has_full_playoff_odds():
    plan = build(playoff_odds=ODDS_IN_FIELD, bracket={"status": "consolation", "round": 2, "rounds": 3})
    keys = [f["key"] for f in plan["goal"]["evidence"]]
    assert "bracket.status" in keys and "odds.playoff_probability" not in keys
    assert any("Out of the title race" in f["text"] for f in plan["goal"]["evidence"])
    assert plan["goal"]["out_of_title"] is True
    assert plan["goal"]["summary"].startswith("Your title run is over")
    assert [t["key"] for t in plan["goal"]["tension"]] == ["tension.out_of_title"]


def test_a_team_still_alive_reads_the_bracket_not_the_odds():
    plan = build(playoff_odds=ODDS_IN_FIELD, bracket={"status": "alive", "round": 2, "rounds": 3})
    text = [f["text"] for f in plan["goal"]["evidence"]]
    assert "Still alive in the playoff bracket, round 2 of 3" in text
    assert plan["goal"]["out_of_title"] is False and plan["goal"]["summary"].startswith("Win now")


def test_without_a_bracket_the_odds_still_speak():
    plan = build(playoff_odds=ODDS_IN_FIELD, bracket={"status": "unknown", "round": None, "rounds": None})
    assert "odds.playoff_probability" in [f["key"] for f in plan["goal"]["evidence"]]


def test_a_team_out_of_the_title_race_does_not_add_an_ageing_player_for_depth():
    old = P("fo", "Old Back", "RB", 29, 3000)
    young = P("fy", "Young Back", "RB", 22, 2900)
    plan = build(waiver_adds=[old, young], extra_players=[old, young], posture=RETOOL, active_limit=20,
                 bracket={"status": "eliminated", "round": 2, "rounds": 3})
    claimed = [s["players_in"][0]["player_id"] for s in steps_of(plan, "waiver")]
    assert "fo" not in claimed
    assert any(r["reason"] == rp.R_GOAL_MISMATCH and r["players_in"][0]["player_id"] == "fo" for r in plan["rejected"])


def test_an_ageing_add_that_fills_a_hole_is_still_allowed_out_of_the_title_race():
    old = P("fo", "Old Back", "RB", 29, 3000)
    plan = build(waiver_adds=[old], extra_players=[old], posture=RETOOL, active_limit=20, needs_model={"positions": [need("RB")]},
                 bracket={"status": "eliminated", "round": 2, "rounds": 3})
    assert [s["players_in"][0]["player_id"] for s in steps_of(plan, "waiver")] == ["fo"]


# --- the lineup step is this week's lineup: byes, projections, locks, kickoff -----------------------------------------


CURRENT = ["q1", "r1", "r2", "w1", "w2", "w3", "t1"]
WEEK_ROSTER = [*base_roster(), P("t2", "Tad Backup", "TE", 25, 1500)]
ALL_IDS = {r["player_id"] for r in WEEK_ROSTER}


def week_ctx(**kw):
    base = {"weekly_points": {}, "bye_ids": [], "started_ids": [], "kickoff_by_player": {}}
    base.update(kw)
    return base


def lineup_of(plan):
    steps = steps_of(plan, "lineup")
    return steps[0] if steps else None


def test_a_starter_on_bye_is_benched_for_the_player_behind_him():
    plan = build(roster=WEEK_ROSTER, active_limit=10, current_starter_ids=CURRENT, week_context=week_ctx(bye_ids=["t1"]), current_week=8)
    step = lineup_of(plan)
    assert [p["player_id"] for p in step["players_in"]] == ["t2"] and [p["player_id"] for p in step["players_out"]] == ["t1"]
    assert any("on a bye this week" in f["text"] for f in step["because"])


def test_projected_points_decide_the_lineup_not_season_value():
    plan = build(roster=WEEK_ROSTER, active_limit=10, current_starter_ids=CURRENT,
                 week_context=week_ctx(weekly_points={"t1": 6.0, "t2": 13.5}), current_week=8)
    step = lineup_of(plan)
    assert [p["player_id"] for p in step["players_in"]] == ["t2"]
    texts = [f["text"] for f in step["because"]]
    assert any("projected for 13.5 points" in t for t in texts) and any("projected for 6.0 points, fewer" in t for t in texts)


def test_without_week_inputs_the_lineup_is_by_season_value_and_kickoff_is_reported_unknown():
    plan = build(roster=WEEK_ROSTER, active_limit=10, current_starter_ids=["q1", "r1", "r2", "w1", "w2", "w3", "t2"])
    step = lineup_of(plan)
    assert [p["player_id"] for p in step["players_in"]] == ["t1"]
    assert "kickoff_time_unknown" in plan["missing"] and plan["week_state"] is None


def test_a_started_game_locks_the_player_in_the_lineup_and_out_of_it():
    def moved(plan):
        step = lineup_of(plan)
        return ([], []) if step is None else ([p["player_id"] for p in step["players_in"]], [p["player_id"] for p in step["players_out"]])

    # t1 already played (locked in): he cannot be benched, however poorly he scored and however well his backup projects.
    plan = build(roster=WEEK_ROSTER, active_limit=10, current_starter_ids=CURRENT,
                 week_context=week_ctx(weekly_points={"t1": 2.0, "t2": 19.0}, started_ids=["t1"]), current_week=8)
    assert "t1" not in moved(plan)[1]
    # t2 already played (locked on the bench): he cannot be started either.
    plan = build(roster=WEEK_ROSTER, active_limit=10, current_starter_ids=CURRENT,
                 week_context=week_ctx(weekly_points={"t1": 2.0, "t2": 19.0}, started_ids=["t2"]), current_week=8)
    assert moved(plan) == ([], [])


def test_when_every_game_is_done_there_is_no_lineup_step_and_the_plan_says_so():
    plan = build(roster=WEEK_ROSTER, active_limit=10, current_starter_ids=CURRENT,
                 week_context=week_ctx(weekly_points={"t1": 2.0, "t2": 19.0}, started_ids=sorted(ALL_IDS)), current_week=16)
    assert lineup_of(plan) is None
    state = plan["week_state"]
    assert state["week_over"] is True and state["locked_count"] == len(ALL_IDS)
    assert state["label"] == "Week 16 games are done for your players. Your next lineup opens when the week rolls over."


def test_the_lineup_step_carries_the_earliest_kickoff_of_players_it_still_moves():
    kick = {"t1": "2026-12-28T18:00:00+00:00", "t2": "2026-12-27T18:00:00+00:00", "w1": "2026-12-26T18:00:00+00:00"}
    plan = build(roster=WEEK_ROSTER, active_limit=10, current_starter_ids=CURRENT,
                 week_context=week_ctx(weekly_points={"t1": 6.0, "t2": 13.5}, kickoff_by_player=kick), current_week=8)
    step = lineup_of(plan)
    assert step["timing"]["kickoff_at"] == "2026-12-27T18:00:00+00:00"  # w1 is not in the step; t2 is the earliest of the two it moves
    assert "kickoff_time_unknown" not in plan["missing"]
    assert plan["week_state"]["next_kickoff_at"] == "2026-12-26T18:00:00+00:00"


def test_no_step_moves_a_player_whose_game_has_started():
    plan = build(roster=WEEK_ROSTER, active_limit=10, current_starter_ids=CURRENT,
                 week_context=week_ctx(weekly_points={"t1": 2.0, "t2": 19.0, "w3": 1.0}, started_ids=["t1"]), current_week=8)
    started = {"t1"}
    for s in steps_of(plan, "lineup"):
        assert not started & {p["player_id"] for p in [*s["players_in"], *s["players_out"]]}


def test_a_hold_for_a_team_out_of_the_title_race_is_for_next_season_not_win_now():
    # A hold shows only where something would move him: here a trade idea sends a top starter out.
    sell = idea([asset(base_roster()[3])], [asset(P("x1", "Back Up", "WR", 25, 4000))])
    plan = build(bracket={"status": "eliminated", "round": 2, "rounds": 3}, current_starter_ids=CURRENT,
                 trade_ideas=[sell], extra_players=[P("x1", "Back Up", "WR", 25, 4000)], roster=deep_roster(), posture=CONTENDER)
    holds = steps_of(plan, "hold")
    assert holds and all(h["goal"] == "next season: top starter in his prime" for h in holds)


# --- game lines: one plain fact, never a score ---------------------------------------------------------------------------


def line(week=8, opp="LV", home=True, favored_by=3.5, total=47.5):
    """``favored_by``: points this team is favored by. The schedule publishes that as a negative line."""
    return {"week": week, "opponent": opp, "is_home": home, "spread_line": None if favored_by is None else -favored_by, "total_line": total}


def test_a_lineup_start_cites_this_weeks_spread_total_and_implied_points():
    plan = build(roster=WEEK_ROSTER, active_limit=10, current_starter_ids=CURRENT,
                 week_context=week_ctx(weekly_points={"t1": 6.0, "t2": 13.5}), current_week=8, game_lines={"KC": line()})
    facts = {f["key"]: f for f in lineup_of(plan)["because"]}
    fact = facts["line.t2"]
    assert fact["source"] == "nfl_schedule.team_matchup_for_week"
    assert fact["text"] == "KC is favored by 3.5 vs LV; game total 47.5, about 25.5 points for KC"
    assert fact["value"]["implied_total"] == 25.5  # (47.5 + 3.5) / 2: the favorite gets the larger share of the total


def test_the_line_changes_no_choice():
    kwargs = dict(roster=WEEK_ROSTER, active_limit=10, current_starter_ids=CURRENT, week_context=week_ctx(weekly_points={"t1": 6.0, "t2": 13.5}), current_week=8)
    with_lines = build(game_lines={"KC": line(favored_by=-9.0, total=30.0)}, **kwargs)
    without = build(**kwargs)
    assert [s["id"] for s in with_lines["steps"]] == [s["id"] for s in without["steps"]]
    assert [h["id"] for h in with_lines["holes"]] == [h["id"] for h in without["holes"]]


def test_an_underdog_away_and_a_pickem_read_plainly():
    away = rp._line_fact({"player_id": "x", "team": "KC"}, {"KC": line(opp="DEN", home=False, favored_by=-2.5, total=40.0)}, None)
    assert away["text"] == "Week 8: KC is an underdog by 2.5 at DEN; game total 40, about 18.8 points for KC"
    pick = rp._line_fact({"player_id": "x", "team": "KC"}, {"KC": line(favored_by=0.0, total=44.0)}, 8)
    assert pick["text"] == "KC is a pick'em vs LV; game total 44, about 22.0 points for KC"


def test_a_line_for_another_week_is_not_cited_on_this_weeks_lineup_and_missing_lines_add_no_fact():
    plan = build(roster=WEEK_ROSTER, active_limit=10, current_starter_ids=CURRENT,
                 week_context=week_ctx(weekly_points={"t1": 6.0, "t2": 13.5}), current_week=8, game_lines={"KC": line(week=9)})
    assert not [f for f in lineup_of(plan)["because"] if f["key"].startswith("line.")]
    assert rp._line_fact({"player_id": "x", "team": "KC"}, {"KC": line(favored_by=None)}, None) is None
    assert rp._line_fact({"player_id": "x", "team": "ZZ"}, {"KC": line()}, None) is None


def test_a_waiver_add_cites_the_line_for_his_next_game():
    fa = P("f1", "Free Agent", "RB", 23, 3500)
    plan = build(waiver_adds=[fa], extra_players=[fa], active_limit=20, game_lines={"KC": line(week=9, opp="DEN", home=False, favored_by=1.5, total=44.5)},
                 needs_model={"positions": [need("RB")]})
    step = steps_of(plan, "waiver")[0]
    assert any(f["text"].startswith("Week 9: KC is favored by 1.5 at DEN") for f in step["because"])


def test_lines_that_could_not_load_are_reported_by_the_caller_not_read_as_none():
    plan = build(unavailable=["game_lines"])
    assert "game_lines_unavailable" in plan["missing"] and plan["status"] == "partial"


# --- which player to drop for each add --------------------------------------------------------------------------------


def drop(pid, name, action="drop", **extra):
    return {"player_id": pid, "name": name, "action": action, "reasons": ["bench depth he never starts"],
            "effect": {"lineup_points_ros": 0.0, "weeks": 5, "value_delta": -120}, **extra}


def test_a_waiver_add_on_a_full_roster_names_the_drop_and_why():
    roster = [*deep_roster(), P("w5", "Wyatt Five", "WR", 22, 1200)]
    fa = P("f1", "Free Agent", "RB", 23, 3500, drop_suggestion={"drop": drop("w5", "Wyatt Five"), "alternatives": [], "no_good_drop": False})
    plan = build(roster=roster, active_limit=len(roster), waiver_adds=[fa], extra_players=[fa], needs_model={"positions": [need("RB")]})
    step = steps_of(plan, "waiver")[0]
    assert step["action"] == "Claim F. Agent and drop W. Five"
    assert [p["player_id"] for p in step["players_out"]] == ["w5"]
    fact = next(f for f in step["because"] if f["source"] == "drop_candidates.suggest_drop_for_add")
    assert fact["text"] == "W. Five: bench depth he never starts; no change to your lineup points"
    assert "waiver_drop_not_connected" not in plan["missing"]


def test_two_adds_that_name_the_same_drop_do_not_both_use_him():
    roster = [*deep_roster(), P("w5", "Wyatt Five", "WR", 22, 1200)]
    rb = P("f1", "Free Back", "RB", 23, 3500, drop_suggestion={"drop": drop("w5", "Wyatt Five"), "alternatives": [drop("w4", "Wade Four")]})
    te = P("f2", "Free End", "TE", 23, 3400, drop_suggestion={"drop": drop("w5", "Wyatt Five"), "alternatives": [drop("w4", "Wade Four")]})
    plan = build(roster=roster, active_limit=len(roster), waiver_adds=[rb, te], extra_players=[rb, te],
                 needs_model={"positions": [need("RB"), need("TE")]})
    drops = sorted(p["player_id"] for s in steps_of(plan, "waiver") for p in s["players_out"])
    assert drops == ["w4", "w5"]
    ids = [s["id"] for s in steps_of(plan, "waiver")]
    assert len(set(ids)) == 2


def test_a_move_to_ir_reads_as_one():
    roster = [*deep_roster(), P("w5", "Wyatt Five", "WR", 22, 1200, injury_status="Out")]
    fa = P("f1", "Free Agent", "RB", 23, 3500, drop_suggestion={"drop": drop("w5", "Wyatt Five", action="move_to_ir")})
    plan = build(roster=roster, active_limit=len(roster), waiver_adds=[fa], extra_players=[fa], needs_model={"positions": [need("RB")]})
    assert steps_of(plan, "waiver")[0]["action"] == "Claim F. Agent and move W. Five to IR"


def test_no_safe_drop_is_a_reasoned_rejection_not_a_missing_connection():
    fa = P("f1", "Free Agent", "RB", 23, 3500, drop_suggestion={"drop": None, "alternatives": [], "no_good_drop": True,
                                                              "why": "No good drop for Free Agent. Everyone else on your roster is protected."})
    plan = build(active_limit=len(base_roster()), waiver_adds=[fa], extra_players=[fa], needs_model={"positions": [need("RB")]})
    assert steps_of(plan, "waiver") == []
    rej = next(r for r in plan["rejected"] if r["kind"] == "waiver")
    assert rej["reason"] == rp.R_ROSTER_FULL_NO_DROP and "Everyone else on your roster is protected" in rej["detail"]
    assert "waiver_drop_not_connected" not in plan["missing"]


def test_a_step_id_does_not_change_when_an_earlier_step_forces_a_different_drop():
    roster = [*deep_roster(), P("w5", "Wyatt Five", "WR", 22, 1200)]
    alt = [drop("w4", "Wade Four")]
    rb = P("f1", "Free Back", "RB", 23, 3500, drop_suggestion={"drop": drop("w5", "Wyatt Five"), "alternatives": alt})
    te = P("f2", "Free End", "TE", 23, 3400, drop_suggestion={"drop": drop("w5", "Wyatt Five"), "alternatives": alt})
    kw = dict(roster=roster, active_limit=len(roster), needs_model={"positions": [need("RB"), need("TE")]})
    alone = {s["players_in"][0]["player_id"]: s for s in steps_of(build(waiver_adds=[te], extra_players=[te], **kw), "waiver")}
    both = {s["players_in"][0]["player_id"]: s for s in steps_of(build(waiver_adds=[rb, te], extra_players=[rb, te], **kw), "waiver")}
    assert alone["f2"]["players_out"][0]["player_id"] == "w5" and both["f2"]["players_out"][0]["player_id"] == "w4"
    assert alone["f2"]["id"] == both["f2"]["id"]


def test_adds_that_move_players_to_ir_share_the_open_ir_spots():
    roster = [*deep_roster(), P("w5", "Wyatt Five", "WR", 22, 1200, injury_status="Out"), P("w6", "Wally Six", "WR", 22, 1100, injury_status="Out")]
    rb = P("f1", "Free Back", "RB", 23, 3500, drop_suggestion={"drop": drop("w5", "Wyatt Five", action="move_to_ir"), "alternatives": []})
    te = P("f2", "Free End", "TE", 23, 3400, drop_suggestion={"drop": drop("w6", "Wally Six", action="move_to_ir"), "alternatives": []})
    kw = dict(roster=roster, active_limit=len(roster), waiver_adds=[rb, te], extra_players=[rb, te], needs_model={"positions": [need("RB"), need("TE")]})
    one_spot = build(ir_open_slots=1, **kw)
    assert len(steps_of(one_spot, "waiver")) == 1
    assert [r["reason"] for r in one_spot["rejected"] if r["kind"] == "waiver"] == [rp.R_ROSTER_FULL_NO_DROP]
    two_spots = build(ir_open_slots=2, **kw)
    assert len(steps_of(two_spots, "waiver")) == 2


def test_two_players_a_reader_could_mix_up_are_told_apart():
    roster = [*deep_roster(), P("b1", "Bijan Robinson", "RB", 24, 7000, injury_status="Out", team="ATL")]
    fa = P("f1", "Brian Robinson Jr.", "RB", 27, 3500, team="ATL", drop_suggestion={"drop": drop("b1", "Bijan Robinson", action="move_to_ir")})
    plan = build(roster=roster, active_limit=len(roster), waiver_adds=[fa], extra_players=[fa], needs_model={"positions": [need("RB")]})
    assert steps_of(plan, "waiver")[0]["action"] == "Claim B. Robinson Jr. (ATL) and move B. Robinson (ATL) to IR"


def test_a_rebuild_never_adds_an_ageing_player_even_for_a_need_and_keeps_the_young_one():
    old = P("fo", "Old Back", "RB", 29, 3600)
    young = P("fy", "Young Back", "RB", 22, 3000)
    plan = build(waiver_adds=[old, young], extra_players=[old, young], posture=REBUILD, active_limit=20, needs_model={"positions": [need("RB")]})
    assert [s["players_in"][0]["player_id"] for s in steps_of(plan, "waiver")] == ["fy"]
    assert any(r["reason"] == rp.R_GOAL_MISMATCH and r["players_in"][0]["player_id"] == "fo" for r in plan["rejected"])
    # The rejected ageing player is never offered as the young player's alternative.
    assert steps_of(plan, "waiver")[0]["alternative"] is None


# --- plan gaps: IR steps, a closed trade window, holds only for a real decision -----------------------------------------


def test_a_protected_player_nobody_is_moving_gets_no_hold_step():
    plan = build(posture=CONTENDER, current_starter_ids=CURRENT)
    assert not steps_of(plan, "hold")


def test_a_hold_names_the_trade_idea_that_tempts_the_plan_to_sell_him():
    sell = idea([asset(base_roster()[3])], [asset(P("x1", "Back Up", "WR", 25, 4000))])
    plan = build(roster=deep_roster(), trade_ideas=[sell], extra_players=[P("x1", "Back Up", "WR", 25, 4000)], posture=CONTENDER)
    holds = steps_of(plan, "hold")
    assert holds
    assert any("A trade idea would send him out" in f["text"] for h in holds for f in h["because"])


def test_no_hold_for_a_trade_idea_once_trades_are_closed():
    sell = idea([asset(base_roster()[3])], [asset(P("x1", "Back Up", "WR", 25, 4000))])
    plan = build(roster=deep_roster(), trade_ideas=[sell], extra_players=[P("x1", "Back Up", "WR", 25, 4000)], posture=CONTENDER,
                 trade_window={**WINDOW_OPEN, "trade_deadline_passed": True, "weeks_to_deadline": None})
    assert not steps_of(plan, "hold")


def hurt_roster():
    return [*base_roster(), P("w5", "Wyatt Five", "WR", 22, 1200, status="Active", injury_status="Out")]


def test_an_injured_player_with_an_open_ir_spot_gets_his_own_step():
    plan = build(roster=hurt_roster(), ir_open_slots=1, ir_eligible_ids=["w5"])
    steps = steps_of(plan, "ir_move")
    assert [s["action"] for s in steps] == ["Move W. Five to IR"]
    assert steps[0]["players_out"][0]["player_id"] == "w5" and len(steps[0]["because"]) >= 2
    assert steps[0]["timing"]["when"] == rp.WHEN_ONGOING


def test_no_ir_step_without_an_open_spot_or_an_eligible_player():
    assert not steps_of(build(roster=hurt_roster(), ir_open_slots=0, ir_eligible_ids=["w5"]), "ir_move")
    assert not steps_of(build(roster=hurt_roster(), ir_open_slots=None, ir_eligible_ids=["w5"]), "ir_move")
    assert not steps_of(build(roster=hurt_roster(), ir_open_slots=1, ir_eligible_ids=[]), "ir_move")


def test_ir_steps_never_use_more_spots_than_are_open_or_a_spot_a_waiver_move_uses():
    roster = [*hurt_roster(), P("w6", "Wally Six", "WR", 22, 1100, injury_status="Out")]
    assert len(steps_of(build(roster=roster, ir_open_slots=1, ir_eligible_ids=["w5", "w6"]), "ir_move")) == 1
    assert len(steps_of(build(roster=roster, ir_open_slots=2, ir_eligible_ids=["w5", "w6"]), "ir_move")) == 2
    rb = P("f1", "Free Back", "RB", 23, 3500, drop_suggestion={"drop": drop("w5", "Wyatt Five", action="move_to_ir"), "alternatives": []})
    plan = build(roster=roster, active_limit=len(roster), waiver_adds=[rb], extra_players=[rb], ir_open_slots=1, ir_eligible_ids=["w5", "w6"],
                 needs_model={"positions": [need("RB")]})
    moved = [s["players_out"][0]["player_id"] for s in plan["steps"] if s["kind"] in ("ir_move", "waiver") and s["players_out"]]
    assert len(moved) == len(set(moved))
    assert not steps_of(plan, "ir_move") or len(steps_of(plan, "ir_move")) + len([s for s in steps_of(plan, "waiver") if "IR" in s["action"]]) <= 1


def test_a_closed_trade_window_is_one_plain_line_and_never_guesses_a_reopening():
    closed = build(trade_window={**WINDOW_OPEN, "trade_deadline_passed": True, "trade_deadline_week": 14, "weeks_to_deadline": None})
    assert closed["trade_state"] == {"open": False, "deadline_week": 14, "label": "Trades are closed: the league's deadline was week 14."}
    assert "reopen" not in closed["trade_state"]["label"].lower()
    assert build()["trade_state"] is None


def test_an_add_that_needs_room_moves_an_injured_player_to_ir_instead_of_dropping_a_healthy_one():
    roster = [*deep_roster(), P("w5", "Wyatt Five", "WR", 22, 1200, injury_status="Out"), P("b1", "Bench Guy", "WR", 22, 900)]
    rb = P("f1", "Free Back", "RB", 23, 3500, drop_suggestion={"drop": drop("b1", "Bench Guy"), "alternatives": []})
    plan = build(roster=roster, active_limit=len(roster), waiver_adds=[rb], extra_players=[rb], ir_open_slots=1, ir_eligible_ids=["w5"],
                 needs_model={"positions": [need("RB")]})
    waiver = steps_of(plan, "waiver")[0]
    assert waiver["action"] == "Claim F. Back and move W. Five to IR"
    assert not steps_of(plan, "ir_move")  # the one open spot is already used by the claim
