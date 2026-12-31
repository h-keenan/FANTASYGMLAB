"""One shared rule: a one-season (redraft) league never reads dynasty advice. The helper is modules.league_format_context
(``lead_with_franchise_construction`` / ``competition_format``); these tests scan the OUTPUT text, not the source."""

from __future__ import annotations

import json

import pytest

from modules import gm_plan, gm_plan_outlook, league_format_context as lfc
from modules import team_stance as ts
from modules.waiver_board import now_weight
from test_gm_plan_outlook import LOOKUP, profile

BANNED = (
    "dynasty", "youth", "young", "draft capital", "firsts", "roster age", "next year", "future", "younger", "picks",
    "age cliff", "near the cliff", "aging",
)
ADDS = [{"player_id": "4", "name": "Wes Deep", "position": "WR", "team": "SEA", "age": 24}]
FLAGS = {"1": {"flags": [{"key": "role_shrinking"}]}, "4": {"flags": [{"key": "role_expanding"}]}}
ROW = {"power_rank": 3, "power_rank_tied": False, "draft_capital_rank": 2, "draft_capital_rank_tied": False,
       "starter_rank": 4, "starter_rank_tied": False, "bench_rank": 5, "bench_rank_tied": False, "age_rank": 6, "age_rank_tied": False}


def _plan(stance: str, one_season: bool) -> dict:
    items = gm_plan_outlook.build_outlook(
        my_roster_id=1, profile=profile(), players_by_id=LOOKUP, declared_stance=stance, in_season=True,
        waiver_adds=ADDS, usage_flags=FLAGS, my_player_ids=["1", "4"], one_season=one_season,
    )
    return gm_plan.build_gm_plan(
        team_stance=stance, season_phase="trade_deadline_approach", rankings_row=ROW, total_teams=12,
        outlook_items=items, one_season=one_season,
    )


def test_the_helper_reads_the_league_type():
    assert lfc.lead_with_franchise_construction({"league_format": "Redraft"}) is False
    assert lfc.lead_with_franchise_construction({"league_format": "Dynasty"}) is True
    assert lfc.lead_with_franchise_construction({"league_format": "Dynasty", "_keeper_mode": True}) is True
    assert lfc.lead_with_franchise_construction({}) is True  # undetectable stays dynasty, as everywhere else


@pytest.mark.parametrize("stance", [ts.STANCE_REBUILDING, ts.STANCE_COMPETING, ts.STANCE_BALANCED, ""])
def test_a_one_season_gm_plan_never_shows_dynasty_phrases(stance):
    text = json.dumps(_plan(stance, True)).lower()
    for phrase in BANNED:
        assert phrase not in text, (phrase, stance)


@pytest.mark.parametrize("stance", [ts.STANCE_REBUILDING, ts.STANCE_COMPETING, ts.STANCE_BALANCED])
def test_dynasty_gm_plan_is_unchanged(stance):
    dyn = _plan(stance, False)
    items = gm_plan_outlook.build_outlook(
        my_roster_id=1, profile=profile(), players_by_id=LOOKUP, declared_stance=stance, in_season=True,
        waiver_adds=ADDS, usage_flags=FLAGS, my_player_ids=["1", "4"],
    )
    default = gm_plan.build_gm_plan(
        team_stance=stance, season_phase="trade_deadline_approach", rankings_row=ROW, total_teams=12, outlook_items=items,
    )
    assert json.dumps(dyn, sort_keys=True) == json.dumps(default, sort_keys=True)
    text = json.dumps(dyn).lower()
    assert "draft capital rank" in text and "roster age" in text and "team_outlook" in text
    assert [i["outlook_topic"] for i in items][:3] == ["age", "needs", "picks"]


def test_one_season_still_has_the_season_facts():
    plan = _plan(ts.STANCE_COMPETING, True)
    topics = {i.get("outlook_topic") for a in plan["focus_areas"] for i in a["items"]}
    assert {"needs", "waivers"} <= topics and not {"age", "picks"} & topics


class _Window:
    in_season = False


def test_waiver_weighting_reason_talks_about_this_season_when_one_season():
    assert now_weight("rebuild", _Window())[2] == "The season is over: future value comes first."
    off = now_weight("rebuild", _Window(), one_season=True)[2]
    assert "future" not in off and "next year" not in off.lower()


def _qb_market(league_format: str | None):
    import test_trade_strategy_fit as t
    from modules.trade_ideas import evaluate_trade_market_realism

    my = {"strategy": "fringe_contender", "mode": "contender", "needs": [], "surplus": ["WR"], "counts": {"QB": 2, "WR": 6}, "minimums": {"QB": 1, "WR": 4}}
    partner = {"strategy": "retool", "mode": "competitive", "needs": ["WR"], "surplus": ["QB"], "counts": {"QB": 3, "WR": 3}, "minimums": {"QB": 1, "WR": 4}}
    settings = {"qb_format": "1QB", **({"league_format": league_format} if league_format else {})}
    return evaluate_trade_market_realism(
        send_assets=[t.player("Premium WR", 5400, 27, tier="Star", role="Flex", position="WR")],
        receive_assets=[t.player("1QB Starter", 4600, 28, tier="Starter", role="Flex", position="QB"), t.pick(label="2027 3rd", score=500)],
        my_shape=my, partner_shape=partner, partner_name="Partner", league_settings=settings,
    )


def test_the_one_qb_trade_warning_says_dynasty_only_in_a_dynasty_league():
    dyn = json.dumps(_qb_market("Dynasty")).lower()
    undetected = json.dumps(_qb_market(None)).lower()
    redraft = _qb_market("Redraft")
    assert "in 1qb dynasty" in dyn and "in 1qb dynasty" in undetected
    assert "one_qb_qb_cost" in redraft["hard_fail_flags"]  # same verdict, same score
    assert "dynasty" not in json.dumps(redraft).lower() and "in a 1qb league" in json.dumps(redraft).lower()
    assert redraft["score"] == _qb_market("Dynasty")["score"]
