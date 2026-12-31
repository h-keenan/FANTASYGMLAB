"""A redraft league through every public builder that words team advice: no output text names a next season.
The helper is modules.league_format_context. Dynasty / default calls stay exactly as before."""

from __future__ import annotations

import json

import numpy as np
import pandas as pd
import pytest

from modules import live_draft, live_draft_context, roster_needs, team_eval, trade_analyzer_fit, trade_posture
from modules.league_format_context import one_season_for_settings
from modules.trade_ideas import _team_fit_assessment, trade_strategy_fit_context

BANNED = (
    "dynasty", "youth", "young", "younger", "draft capital", "future", "next year", "next season", "picks", "pick base",
    "aging", "older", "age curve", "franchise", "title window", "long-term", "long term", "timeline", "rebuild path",
)


def clean(payload) -> str:
    text = json.dumps(payload, default=str).lower()
    for phrase in BANNED:
        assert phrase not in text, (phrase, text[:400])
    return text


def frame(one_season: bool) -> pd.DataFrame:
    n = 12
    rng = np.arange(1, n + 1)
    df = pd.DataFrame({
        "roster_id": rng, "total_score": 1000.0 - rng * 50, "rank": rng, "current_roster_rank": rng, "current_roster_score": 900.0 - rng * 40,
        "starter_rank": rng, "starter_score": 800.0 - rng * 30, "bench_rank": rng[::-1], "bench_score": 100.0 + rng * 5,
        "age_rank": rng[::-1], "avg_age": 22.0 + rng * 0.7, "draft_capital_rank": rng[::-1], "draft_capital": 100.0 * rng,
        "power_rank": rng, "franchise_rank": rng[::-1], "strategy": "retool", "mode": "competitive",
        "injury_burden": 0.0, "injured_starters": 0, "top_heavy_ratio": 1.5, "impact_tier_starters": 2, "elite_tier_count": 1,
    })
    if one_season:
        df["one_season"] = True
    return df


def test_team_archetypes_and_stance_reasons_are_season_only_in_redraft():
    out = team_eval.refine_team_directions(frame(True))
    clean(out[["strategy", "strategy_reason", "archetype", "archetype_label", "archetype_explanation", "archetype_strengths",
               "archetype_risks", "archetype_recommendations"]].to_dict("records"))
    assert not {"Aging Contender", "Young Competitive Team", "Pick Hoarder", "Youth Movement"} & set(out["archetype"])
    assert not {"tank"} & set(out["strategy"])


def test_dynasty_frames_keep_every_archetype_text():
    a = team_eval.refine_team_directions(frame(False))
    b = team_eval.refine_team_directions(frame(False).assign(one_season=False))
    assert a.drop(columns=["one_season"], errors="ignore").equals(b.drop(columns=["one_season"], errors="ignore"))
    assert "one_season" not in a.columns


@pytest.mark.parametrize("key", ["contender", "fringe_contender", "retool", "rebuild", "tank"])
def test_trade_posture_words_only_this_season_in_redraft(key):
    posture = trade_posture.resolve_posture(declared_strategy=key, power_rank=3, league_size=12, one_season=True)
    assert posture["one_season"] is True and trade_posture.public_posture(posture)["one_season"] is True
    for pts, share in ((-12.0, 0.2), (8.0, 0.05), (-6.0, 0.05)):
        for present, future in ((-300, 300), (300, -300), (0, 0)):
            model = {"available": True, "points": {"ros_delta": pts, "ros_before": 100.0, "team_weekly_sd": 20.0},
                     "win_now_delta": present, "future_delta": future, "value_per_point": 40.0}
            assessment = trade_posture.assess(posture, model)
            assert assessment["direction"] == "neutral" and not assessment["direction_misaligned"]
            clean([trade_posture.posture_sentence(posture, assessment, weeks_text="over Weeks 5-14"),
                   trade_posture.tradeoff_tag(posture, assessment), trade_posture.alignment(posture, assessment), posture["why"]])
    assert trade_posture.young_core_for_picks_caution(
        posture, [{"asset_type": "player", "age": 22, "position": "WR", "score": 5000, "name": "A"}],
        [{"asset_type": "pick", "round": 2, "label": "2027 round 2", "score": 900}]) == ""


def test_dynasty_posture_is_unchanged():
    posture = trade_posture.resolve_posture(declared_strategy="rebuild", power_rank=9, league_size=12)
    assert "one_season" not in posture and "one_season" not in trade_posture.public_posture(posture)
    assert "age curve" in trade_posture.resolve_posture(auto_strategy="rebuild", power_rank=9, league_size=12)["why"]


@pytest.mark.parametrize("key", ["contender", "fringe_contender", "retool", "rebuild", "tank"])
def test_the_lens_note_is_season_only_in_redraft(key):
    clean(trade_analyzer_fit.strategy_trade_result_note(key, True))
    assert "youth" in trade_analyzer_fit.strategy_trade_result_note("rebuild")
    assert trade_analyzer_fit.strategy_trade_result_note(key) == trade_analyzer_fit.strategy_trade_result_note(key, False)


def _shape(strategy: str, one_season: bool) -> dict:
    return {"strategy": strategy, "mode": "contender" if "contender" in strategy else "rebuild", "needs": ["WR"], "surplus": ["RB"],
            "counts": {"QB": 2, "RB": 5, "WR": 3}, "minimums": {"QB": 1, "RB": 2, "WR": 3}, "archetype_label": "Youth Movement",
            **({"one_season": True} if one_season else {})}


@pytest.mark.parametrize("strategy", ["contender", "fringe_contender", "retool", "rebuild", "tank"])
def test_trade_idea_fit_text_has_no_picks_or_youth_in_redraft(strategy):
    send = [{"asset_type": "player", "position": "RB", "age": 23, "score": 3000, "name": "Young RB", "role": "Bench"}]
    get = [{"asset_type": "pick", "label": "2027 round 1", "score": 4000, "round": 1}, {"asset_type": "player", "position": "WR", "age": 31, "score": 3500, "name": "Vet WR"}]
    one = trade_strategy_fit_context(_shape(strategy, True), send, get)
    clean([one["reason"], one["risk_label"], one["profile_label"], one["archetype"]])
    for view in (_team_fit_assessment(_shape(strategy, True), send, get, team_label="You", is_you=True),
                 _team_fit_assessment(_shape(strategy, True), get, send, team_label="Them", is_you=False)):
        clean([view["positives"], view["negatives"], view["summary"]])
    dyn = trade_strategy_fit_context(_shape(strategy, False), send, get)
    assert dyn != one or strategy in {"contender", "fringe_contender"}


def test_need_headline_has_no_future_risk_or_offseason_target_in_redraft():
    assessment = _assessment(future_risks=["QB"])
    head = roster_needs.select_need_headline(assessment, True)
    assert head["category"] != "future_risk"
    assert roster_needs.select_need_headline(assessment)["category"] == "future_risk"  # default keeps today's ladder
    need = roster_needs.select_need_headline(_assessment(true_needs=["RB"]), True)
    out = roster_needs.contextual_need_headline(
        need, {"positions": [{"position": "RB", "aging_starters": ["Old Guy"], "future_gap": True}]},
        strategy="rebuild", weeks_remaining=3, one_season=True)
    assert out["framing"] == "current"
    clean([head, out])


def _assessment(**kw):
    return roster_needs.TeamNeedsAssessment(**{**_defaults(), **kw})


def _defaults():
    from dataclasses import MISSING, fields

    out = {}
    for f in fields(roster_needs.TeamNeedsAssessment):
        if f.default is not MISSING:
            out[f.name] = f.default
        elif f.default_factory is not MISSING:  # type: ignore[misc]
            out[f.name] = f.default_factory()  # type: ignore[misc]
        else:
            out[f.name] = [] if f.name != "positions" else ()
    return out


def test_live_draft_has_no_age_picks_or_aging_rooms_in_redraft():
    players = pd.DataFrame([
        {"player_id": str(i), "name": f"P{i}", "position": pos, "team": "KC", "age": age, "active": True, "status": "Active",
         "value_score": 90 - i, "fantasycalc_value": 90 - i}
        for i, (pos, age) in enumerate([("RB", 22), ("WR", 31), ("QB", 25), ("TE", 29), ("WR", 23), ("RB", 30)])
    ])
    roster = pd.DataFrame([{"position": "RB"}, {"position": "WR"}])
    recs = live_draft.build_live_draft_recommendations(players, roster_df=roster, league_settings={"league_format": "Redraft"}, score_field="value_score")
    clean([r["reason"] for r in recs])
    assert {r["label"] for r in recs} & {"Safe Pick", "Upside Pick"} == set()
    dyn = live_draft.build_live_draft_recommendations(players, roster_df=roster, league_settings={"league_format": "Dynasty"}, score_field="value_score")
    assert {"Safe Pick"} <= {r["label"] for r in dyn}
    profile = {"teams": {"1": {"posture": {"key": "rebuild", "label": "Rebuild"}, "needs": {"needs": ["WR"]},
                               "age": {"by_position": {"RB": {"past_peak": 3, "count": 4}}, "core_avg": 29.0, "cliff_ids": []}}}}
    ctx = live_draft_context.build_context(profile=profile, my_roster_id=1, one_season=True)
    assert ctx["aging_rooms"] == {}
    clean(live_draft_context.summary(ctx))
    assert one_season_for_settings({"league_format": "Redraft"})
