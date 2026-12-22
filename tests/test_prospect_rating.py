"""Projected rookie/devy rating: deterministic, labelled projected, never invents data."""

from __future__ import annotations

from modules import college_scouting as cs
from modules import prospect_rating as pr


def _wr_row(rec=1100, td=10, ppa=0.45, stars=4, class_year=3):
    return {
        "seasons": [{"season": 2026, "receiving": {"rec": 80, "yds": rec, "td": td}}],
        "advanced": {"ppa": {"avg": {"all": ppa}}},
        "recruiting": {"stars": stars},
        "class_year": class_year,
    }


def test_no_signal_means_no_rating():
    assert pr.rate_prospect({"position": "WR"}, None) is None
    # pedigree + class year alone are not a performance signal
    assert pr.rate_prospect({"position": "WR"}, {"recruiting": {"stars": 5}, "class_year": 2}) is None
    assert pr.rate_prospect({"position": "OT"}, _wr_row()) is None


def test_rating_is_deterministic_and_labelled_projected():
    a = pr.rate_prospect({"position": "WR"}, _wr_row())
    b = pr.rate_prospect({"position": "WR"}, _wr_row())
    assert a == b
    assert a["projected"] is True and a["label"] == "Projected"
    assert a["basis"] == "college_production"
    assert 0 <= a["value"] <= 100
    assert a["confidence"] == "medium"
    assert set(a["components"]) == {"production", "efficiency", "pedigree", "class_year"}


def test_more_production_rates_higher():
    low = pr.rate_prospect({"position": "WR"}, _wr_row(rec=400, td=2, ppa=0.1))
    high = pr.rate_prospect({"position": "WR"}, _wr_row(rec=1500, td=14, ppa=0.6))
    assert high["value"] > low["value"]


def test_missing_components_renormalise_and_lower_confidence():
    only = pr.rate_prospect({"position": "RB"}, {"seasons": [{"season": 2026, "rushing": {"yds": 1350, "td": 15}}]})
    assert only["components"] == {"production": only["value"]}
    assert only["confidence"] == "low"


def test_draft_capital_dominates_when_drafted():
    p1 = pr.rate_prospect({"position": "WR", "draft_round": 1, "draft_pick": 4}, _wr_row(rec=300, td=1, ppa=0.1))
    r7 = pr.rate_prospect({"position": "WR", "draft_round": 7, "draft_pick": 250}, _wr_row(rec=1500, td=14, ppa=0.6))
    assert p1["basis"] == "draft_capital" and p1["confidence"] == "high"
    assert p1["value"] > r7["value"]


def test_draft_capital_curve_and_round_only_fallback():
    assert pr.draft_capital_score(1, 1) == 100.0
    assert pr.draft_capital_score(None, 32) > pr.draft_capital_score(None, 64) > pr.draft_capital_score(None, 200)
    assert pr.draft_capital_score(2, None) == pr.draft_capital_score(None, 48)
    assert pr.draft_capital_score(None, None) is None
    assert pr.draft_capital_score(9, None) is None


def test_class_year_younger_scores_higher():
    assert pr.class_year_score(2) > pr.class_year_score(4) > pr.class_year_score(5)
    assert pr.class_year_score(None) is None


def test_pedigree_prefers_composite_rating_then_stars():
    assert pr.pedigree_score({"rating": 0.95, "stars": 3}) > pr.pedigree_score({"stars": 3})
    assert pr.pedigree_score({"stars": 5}) == 100.0
    assert pr.pedigree_score({}) is None


def test_view_rows_carry_rating_only_when_data_exists():
    prospects = [
        {"id": "a", "name": "A One", "position": "WR", "school": "X", "draft_year": 2027},
        {"id": "b", "name": "B Two", "position": "QB", "school": "Y", "draft_year": 2027},
    ]
    rows = cs.build_prospect_views(prospects, [], stats_by_prospect={"a": _wr_row()})
    by_id = {r["id"]: r for r in rows}
    assert by_id["a"]["projected_rating"]["projected"] is True
    assert by_id["b"]["projected_rating"] is None
