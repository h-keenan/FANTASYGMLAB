"""Engine rules, rounding and presets. Hand-worked numbers are in the comments."""

from decimal import Decimal

import pytest

from modules import fantasy_scoring_engine as eng
from modules import idp_scoring

D = Decimal


def pts(stats, settings, **kw):
    return eng.score_stats(stats, settings, **kw)


def test_decimal_exactness_no_float_noise():
    # 253 yds x 0.04 = 10.12 exactly; 0.1 x 3 = 0.3 exactly
    assert pts({"pass_yd": 253}, {"pass_yd": 0.04}).total == D("10.12")
    assert pts({"rush_yd": 3}, {"rush_yd": 0.1}).exact_total == D("0.3")


def test_rounding_half_away_from_zero_once_at_the_end():
    assert pts({"rush_yd": 1}, {"rush_yd": "0.025"}).total == D("0.03")
    assert pts({"rush_yd": 1}, {"rush_yd": "-0.025"}).total == D("-0.03")
    # two categories of 0.004 each: summed first (0.008 -> 0.01), never rounded one by one (0.00 + 0.00)
    r = pts({"rush_yd": 1, "rec_yd": 1}, {"rush_yd": "0.004", "rec_yd": "0.004"})
    assert r.total == D("0.01") and r.exact_total == D("0.008")


def test_category_breakdown_is_exact_and_sums_to_total():
    r = pts({"pass_yd": 300, "pass_td": 2, "pass_int": 1}, {**eng.STANDARD, "bonus_pass_yd_300": 3})
    assert r.breakdown() == {"bonus_pass_yd_300": "3", "pass_int": "-2", "pass_td": "8", "pass_yd": "12"}
    assert r.total == D("21.00")  # 12 + 8 - 2 + 3


def test_threshold_bonuses_are_inclusive_and_awarded_once():
    s = {"bonus_pass_yd_300": 3, "bonus_pass_yd_400": 2, "bonus_rush_yd_100": 3, "bonus_rec_yd_100": 3}
    assert pts({"pass_yd": 299}, s).total == 0
    assert pts({"pass_yd": 300}, s).total == 3
    assert pts({"pass_yd": 400}, s).total == 5  # both tiers stack when the league sets both
    assert pts({"rush_yd": 100}, s).total == 3
    assert pts({"rec_yd": 99}, s).total == 0 and pts({"rec_yd": 100}, s).total == 3


def test_ppr_variants_and_tight_end_premium():
    line = {"rec": 6, "rec_yd": 60}
    assert pts(line, eng.STANDARD).total == D("6.00")
    assert pts(line, eng.HALF_PPR).total == D("9.00")
    assert pts(line, eng.PPR).total == D("12.00")
    assert pts(line, eng.TE_PREMIUM_PPR, position="TE").total == D("15.00")  # +0.5 x 6
    assert pts(line, eng.TE_PREMIUM_PPR, position="WR").total == D("12.00")  # premium is TE only
    assert pts(line, eng.TE_PREMIUM_PPR).total == D("12.00")  # unknown position never gets it


def test_incompletions_derived_and_firsts_and_two_points_and_fumbles():
    s = {"pass_inc": -0.5, "pass_2pt": 2, "rush_2pt": 2, "rec_2pt": 2, "fum_lost": -2, "fum": -1, "rush_fd": 0.5}
    assert pts({"pass_att": 30, "pass_cmp": 20}, s).total == D("-5.00")
    st = {"pass_2pt": 1, "rush_2pt": 1, "rec_2pt": 1, "fum": 2, "fum_lost": 1, "rush_fd": 3}
    assert pts(st, s).total == D("6.00") - D("2") - D("2") + D("1.5")  # 6 - fumbles 2 - lost 2 + firsts 1.5 = 3.5


def test_kickers_by_distance_and_misses():
    k = {"fgm_40_49": 2, "fgm_50_59": 1, "fgm_60p": 1, "xpm": 4}
    assert pts(k, eng.KICKER_AND_DEFENSE).total == D("22.00")  # 8 + 5 + 5 + 4
    miss = {"fgm_50_59": 1, "fgm_40_49": 1, "fgmiss_50_59": 1, "xpm": 2}
    assert pts(miss, {**eng.KICKER_AND_DEFENSE, "fgmiss_50_59": -1}).total == D("10.00")
    assert pts(miss, eng.KICKER_AND_DEFENSE).total == D("11.00")  # a miss in an unset bucket is worth 0


@pytest.mark.parametrize("allowed,expected", [
    (0, 10), (1, 7), (6, 7), (7, 4), (13, 4), (14, 1), (20, 1), (21, 0), (27, 0), (28, -1), (34, -1), (35, -4), (60, -4),
])
def test_points_allowed_tier_boundaries(allowed, expected):
    assert pts({}, eng.KICKER_AND_DEFENSE, points_allowed=allowed).total == D(expected)


def test_unknown_points_allowed_is_not_a_shutout():
    assert pts({}, eng.KICKER_AND_DEFENSE, points_allowed=None).total == 0
    assert "pts_allow_0" not in pts({}, eng.KICKER_AND_DEFENSE).categories


def test_team_defense_and_return_scores():
    d = {"sack": 4, "int": 4, "fum_rec": 1, "def_td": 1, "def_st_td": 1, "safe": 1, "blk_kick": 1, "def_2pt": 1}
    # 4 + 8 + 2 + 6 + 6 + 2 + 2 = 30 (def_2pt unset in the preset), + 7 for allowing 3
    assert pts(d, eng.KICKER_AND_DEFENSE, points_allowed=3).total == D("37.00")
    assert pts({"st_td": 1}, eng.STANDARD).total == 6  # an individual returner's score


def test_idp_matches_existing_idp_scoring_module():
    settings = {"idp_tkl_solo": 1, "idp_tkl_ast": 0.5, "idp_sack": 4, "idp_int": 3, "idp_pass_def": 1.5,
                "idp_ff": 2, "idp_fum_rec": 2, "idp_def_td": 6, "idp_safe": 2, "bonus_tkl_10p": 3, "bonus_sack_2p": 2}
    row = {"idp_tkl_solo": 9, "idp_tkl_ast": 3, "idp_tkl": 12, "idp_sack": 2, "idp_int": 1, "idp_pass_def": 2,
           "idp_ff": 1, "idp_fum_rec": 1, "idp_def_td": 1, "idp_safe": 0}
    weights = idp_scoring.idp_scoring_weights(settings)
    old = idp_scoring.idp_weekly_points(row, weights)
    new = pts(row, settings)
    assert float(new.total) == pytest.approx(old, abs=1e-9)
    assert new.total == D("9") + D("1.5") + 8 + 3 + 3 + 2 + 2 + 6 + 3 + 2  # 39.5


def test_unsupported_settings_are_reported_not_dropped_silently():
    r = pts({"pass_yd": 100}, {"pass_yd": 0.04, "yds_allow_0_100": 5, "bonus_rec_td_40p": 2})
    assert r.unsupported_settings == ("bonus_rec_td_40p", "yds_allow_0_100")
    assert r.total == D("4.00")


def test_garbage_values_count_as_zero():
    assert pts({"pass_yd": None, "pass_td": "x", "rush_yd": float("nan")}, eng.STANDARD).total == 0
