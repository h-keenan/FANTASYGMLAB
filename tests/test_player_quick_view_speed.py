"""The player pop-up answers with the same numbers as before while doing each piece of work once."""

from __future__ import annotations

import json
from unittest.mock import patch

import numpy as np
import pandas as pd
import pytest

from modules import percentile_explorer, player_quick_view
from services import mobile_api_service as svc

POSITIONS = ["QB", "RB", "WR", "TE", "K", "DEF", "LB"]


def _frame(version: str = "v1") -> pd.DataFrame:
    rng = np.random.default_rng(11)
    n = 400
    frame = pd.DataFrame(
        {
            "player_id": [f"p{i}" for i in range(n)],
            "name": [f"Name {i}" for i in range(n)],
            "position": [POSITIONS[i % len(POSITIONS)] for i in range(n)],
            "team": "NYJ",
            "status": "Active",
            "active": True,
            "years_exp": 3,
            "stats_season": 2026,
            "games_played": rng.integers(1, 17, n),
            "targets": rng.integers(0, 150, n),
            "receptions": rng.integers(0, 100, n),
            "receiving_yards": rng.integers(0, 1500, n),
            "carries": rng.integers(0, 300, n),
            "rushing_yards": rng.integers(0, 1500, n),
            "fantasy_points_ppr": rng.integers(0, 300, n).astype(float),
            "ppg": rng.random(n) * 20,
            "snap_share": rng.random(n),
            "value_score": rng.random(n) * 100,
            "market_score": rng.random(n),
            "opportunity_score": rng.random(n),
            "scarcity_score": rng.random(n),
            "role_score": rng.random(n),
            "is_current_fantasy_eligible": True,
            "player_eligibility_reason": "active_fantasy_player",
            "trust_enforcement": "pass",
            "trust_evidence_confidence": 1.0,
            "trust_block_reason": "",
            "trust_validation_fingerprint": "fp",
        }
    )
    frame.loc[0, ["games_played", "targets", "receptions", "receiving_yards", "fantasy_points_ppr", "ppg"]] = np.nan
    frame.loc[0, ["position", "years_exp"]] = ["WR", 0]
    frame.attrs["public_player_fingerprint_prefix"] = version
    return frame


@pytest.fixture(autouse=True)
def _fresh_pools():
    player_quick_view.clear_pools()
    percentile_explorer.clear_cache()
    yield
    player_quick_view.clear_pools()
    percentile_explorer.clear_cache()


def _call(frame, player_id, *, pro, league_id=None, user_id="u1", league=None):
    league = league if league is not None else {"scoring_settings": {"rec": 1.0}}
    with (
        patch("modules.rankings.load_players", side_effect=lambda _path: frame.copy()),
        patch("modules.sleeper.get_players", return_value={}),
        patch("modules.sleeper.get_season_player_stats", return_value={}),
        patch("modules.sleeper.get_league", return_value=league),
        patch.object(svc, "_is_pro_caller", return_value=pro),
    ):
        body = svc.get_player_quick_view(player_id, league_id, {"id": user_id})
    return json.loads(json.dumps(body, default=str))


def _ids_by_position(frame):
    ids = {pos: frame[frame["position"] == pos]["player_id"].iloc[2] for pos in POSITIONS}
    ids["rookie"] = "p0"
    return ids


@pytest.mark.parametrize("pro", [True, False])
@pytest.mark.parametrize("league_id", [None, "L1"])
def test_shared_groups_give_the_same_answer_as_fresh_ones(pro, league_id):
    """The answer with shared peer groups equals the answer with none shared, for every position and a rookie."""

    frame = _frame()
    for label, pid in _ids_by_position(frame).items():
        shared = _call(frame, pid, pro=pro, league_id=league_id)
        assert _call(frame, pid, pro=pro, league_id=league_id) == shared, label  # warm repeat
        player_quick_view.clear_pools()
        unshared_frame = frame.copy()
        unshared_frame.attrs.clear()  # no version: every call builds its own groups
        assert _call(unshared_frame, pid, pro=pro, league_id=league_id) == shared, label
        player_quick_view.clear_pools()


def test_overall_rating_and_a_stat_percentile_match_a_direct_ranking():
    frame = _frame()
    row = frame[frame["player_id"] == "p9"].iloc[0]
    body = _call(frame, "p9", pro=True)
    group = frame[frame["position"] == row["position"]]
    expected = player_quick_view._overall_rating_from_percentile(float(group["value_score"].rank(pct=True).loc[row.name]))
    assert body["stats"]["overall_rating"] == expected
    ppg = next(i for i in body["stats"]["seasons"][0]["fantasy"] if i["label"] == "PPR PPG")
    assert ppg["percentile"] == int(np.clip(np.rint(group["ppg"].rank(pct=True).loc[row.name] * 100), 1, 100))


def test_the_eligible_pool_is_filtered_once_then_not_again(monkeypatch):
    monkeypatch.setattr(player_quick_view, "_hour_now", lambda: "2027-01-01T04")
    frame = _frame()
    calls = []
    real = player_quick_view.filter_current_fantasy_players

    def counting(players, **kwargs):
        calls.append(kwargs.get("surface"))
        return real(players, **kwargs)

    monkeypatch.setattr(player_quick_view, "filter_current_fantasy_players", counting)
    monkeypatch.setattr(percentile_explorer, "filter_current_fantasy_players", counting)
    _call(frame, "p9", pro=True)
    assert len(calls) == 1  # was one per figure: 4 in the quick view plus 5 in the usage block
    _call(frame, "p10", pro=False)
    assert len(calls) == 1  # same frame version: nothing re-filtered


def test_a_new_frame_version_is_not_served_from_the_old_groups():
    first = _frame("v1")
    second = _frame("v2")
    second.loc[second["player_id"] == "p9", "value_score"] = 10_000.0
    before = _call(first, "p9", pro=True)["stats"]["overall_rating"]
    after = _call(second, "p9", pro=True)["stats"]["overall_rating"]
    assert after == player_quick_view.OVERALL_RATING_MAX
    assert before != after


def test_groups_are_built_again_when_the_hour_changes(monkeypatch):
    frame = _frame()
    monkeypatch.setattr(player_quick_view, "_hour_now", lambda: "2027-01-01T04")
    groups = player_quick_view.pools_for(frame)
    assert player_quick_view.pools_for(frame) is groups
    monkeypatch.setattr(player_quick_view, "_hour_now", lambda: "2027-01-01T05")
    assert player_quick_view.pools_for(frame) is not groups


def test_free_never_gets_a_pro_field_from_groups_a_pro_call_built():
    frame = _frame()
    with patch.object(svc, "_project_usage_trend", return_value="PRO-ONLY-TREND"):
        pro_first = _call(frame, "p9", pro=True)
        free_after = _call(frame, "p9", pro=False)
        free_first_frame = _frame("v2")
        free_first = _call(free_first_frame, "p9", pro=False)
        pro_after = _call(free_first_frame, "p9", pro=True)
    assert pro_first["model"]["usage_trend"] == "PRO-ONLY-TREND"
    assert free_after["model"]["usage_trend"] is None
    assert free_first["model"]["usage_trend"] is None
    assert pro_after["model"]["usage_trend"] == "PRO-ONLY-TREND"
    assert free_after["model"]["usage_profile"] == free_first["model"]["usage_profile"]
    assert pro_first["model"]["usage_profile"] == pro_after["model"]["usage_profile"]


def test_league_and_user_data_stay_per_request():
    frame = _frame()
    pid = frame[frame["position"] == "WR"]["player_id"].iloc[3]
    ppr = _call(frame, pid, pro=True, league_id="L1", user_id="alice", league={"scoring_settings": {"rec": 1.0}})
    std = _call(frame, pid, pro=True, league_id="L2", user_id="bob", league={"scoring_settings": {"rec": 0.0}})
    none = _call(frame, pid, pro=True, league_id=None, user_id="carol")
    assert none["league_ppg"] is None
    assert ppr["league_ppg"] != std["league_ppg"]
    again = _call(frame, pid, pro=True, league_id="L1", user_id="alice", league={"scoring_settings": {"rec": 1.0}})
    assert again == ppr
    shared = player_quick_view.pools_for(frame)
    held = " ".join(str(v) for v in vars(shared).values() if not isinstance(v, (pd.DataFrame, dict, np.ndarray)))
    assert "alice" not in held and "L1" not in held
