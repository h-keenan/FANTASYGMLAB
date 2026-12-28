"""Hand-worked real cases from the 2025 nflverse stats (small fixtures), the source
interface, and rescoring after a correction. Fixture attribution:
tests/fixtures/fantasy_scoring/ATTRIBUTION.md (nflverse, CC BY 4.0).

Every expected number below was worked by hand from the raw box-score values
printed in the comments, not copied from the engine.
"""

from decimal import Decimal
from pathlib import Path

import pytest

from modules import fantasy_scoring_engine as eng
from modules.fantasy_rescore import rescore_week, score_week
from modules.fantasy_stats_source import NflverseSource, read_csv_bytes

FIX = Path(__file__).parent / "fixtures" / "fantasy_scoring"
D = Decimal


@pytest.fixture(scope="module")
def player_rows():
    return read_csv_bytes((FIX / "stats_player_2025_sample.csv").read_bytes())


@pytest.fixture(scope="module")
def source(player_rows):
    return NflverseSource(player_rows, read_csv_bytes((FIX / "games_2025_sample.csv").read_bytes()))


def line(source, week, name):
    snap = source.fetch_week(2025, week)
    return next(l for l in snap.lines.values() if l.name == name)


def test_source_is_not_sleeper_or_espn(source):
    snap = source.fetch_week(2025, 2)
    assert snap.source == "nflverse"
    with pytest.raises(ValueError):
        NflverseSource.download("https://api.sleeper.app/v1/stats/nfl/regular/2025/1", "/dev/null")


def test_passer_two_point_and_interceptions_aaron_rodgers_week_2(source):
    # 203 yds x .04 = 8.12; 1 TD = 4; 2 INT = -4; 1 two-point pass = 2; 3 rush yds x .1 = .3  -> 10.42
    # (nflverse's own column for the same row says 10.42; compared in scripts/scoring_proof.py)
    ln = line(source, 2, "Aaron Rodgers")
    res = eng.score_stats(ln.stats, eng.STANDARD, position=ln.position)
    assert res.total == D("10.42")
    assert res.breakdown()["pass_2pt"] == "2"


def test_receiver_two_point_only_darnell_washington_week_2(source):
    # no catches, one two-point catch = 2.00 in standard and PPR
    ln = line(source, 2, "Darnell Washington")
    assert eng.score_stats(ln.stats, eng.STANDARD).total == D("2.00")
    assert eng.score_stats(ln.stats, eng.PPR).total == D("2.00")


def test_runner_two_point_and_ppr_stevenson_week_2(source):
    # rush 54 x .1 = 5.4, rush 2pt = 2, rec 88 x .1 = 8.8 -> 16.2 standard; 5 catches add 5 -> 21.2 PPR
    ln = line(source, 2, "Rhamondre Stevenson")
    assert eng.score_stats(ln.stats, eng.STANDARD).total == D("16.20")
    assert eng.score_stats(ln.stats, eng.PPR).total == D("21.20")


def test_fumbles_lost_on_sacks_cam_ward_week_6(source):
    # 222 x .04 = 8.88; 1 TD = 4; 1 INT = -2; 2 fumbles lost on sacks = -4 -> 6.88
    ln = line(source, 6, "Cam Ward")
    res = eng.score_stats(ln.stats, eng.STANDARD)
    assert res.total == D("6.88") and res.breakdown()["fum_lost"] == "-4"


def test_kicker_with_a_64_yarder_brandon_aubrey_week_2(source):
    # FGs 51, 44, 64, 46 and 4 extra points: 44 and 46 = 2 x 4, 51 = 5, 64 = 5, 4 xp = 4 -> 22
    ln = line(source, 2, "Brandon Aubrey")
    assert eng.score_stats(ln.stats, eng.KICKER_AND_DEFENSE).total == D("22.00")


def test_kicker_miss_daniel_carlson_week_1(source):
    # made 51 and 40, missed 58, 2 xp. Made: 5 + 4 = 9, xp 2 -> 11; a league that charges -1 for a 50+ miss -> 10
    ln = line(source, 1, "Daniel Carlson")
    assert eng.score_stats(ln.stats, eng.KICKER_AND_DEFENSE).total == D("11.00")
    assert eng.score_stats(ln.stats, {**eng.KICKER_AND_DEFENSE, "fgmiss_50_59": -1}).total == D("10.00")


def test_team_defense_shutout_with_touchdown_seattle_week_13(source):
    # SEA beat MIN 26-0. Sacks 4 (MIN's QB was sacked 4 times), 4 interceptions, 1 fumble recovery,
    # 1 defensive TD (Ernest Jones). 4 + 8 + 2 + 6 + shutout 10 = 30
    d = source.fetch_week(2025, 13).lines["DEF:SEA"]
    assert d.points_allowed == 0 and d.opponent == "MIN"
    assert eng.score_stats(d.stats, eng.KICKER_AND_DEFENSE, points_allowed=d.points_allowed).total == D("30.00")


def test_team_defense_safety_and_a_tier_tampa_bay_week_4(source):
    # TB lost 25-31 to PHI. Sacks 2, safety 1 (= 2), allowed 31 -> tier 28-34 = -1. 2 + 2 - 1 = 3
    d = source.fetch_week(2025, 4).lines["DEF:TB"]
    assert d.points_allowed == 31
    assert eng.score_stats(d.stats, eng.KICKER_AND_DEFENSE, points_allowed=31).total == D("3.00")


def test_team_defense_return_score_and_blocked_kick_philadelphia_week_4(source):
    # PHI won 31-25: sacks 2, 1 interception (2), 1 fumble recovery (2), blocked punt (2), kick return
    # TD by Sydney Brown (6), allowed 25 -> tier 21-27 = 0. 2 + 2 + 2 + 2 + 6 = 14
    d = source.fetch_week(2025, 4).lines["DEF:PHI"]
    assert d.points_allowed == 25
    assert eng.score_stats(d.stats, eng.KICKER_AND_DEFENSE, points_allowed=25).total == D("14.00")


def test_player_who_changed_teams_jakobi_meyers_weeks_9_and_10(source):
    # Week 9 on LV: 4 catches, 23 yds -> 2.3 std / 6.3 ppr. Week 10 on JAX: 3 catches, 41 yds -> 4.1 / 7.1.
    w9, w10 = line(source, 9, "Jakobi Meyers"), line(source, 10, "Jakobi Meyers")
    assert (w9.team, w10.team) == ("LV", "JAX")
    assert eng.score_stats(w9.stats, eng.PPR).total == D("6.30")
    assert eng.score_stats(w10.stats, eng.PPR).total == D("7.10")
    assert eng.score_stats(w9.stats, eng.STANDARD).total + eng.score_stats(w10.stats, eng.STANDARD).total == D("6.40")


def test_fumble_recovery_touchdown_is_a_league_choice_tyler_lockett_week_5(source):
    # 1 catch, 6 yds = 0.6 (PPR 1.6) plus a recovered-fumble TD. nflverse's own fantasy column leaves the
    # TD out (0.6); a league that scores it gets 6.6. Both are right for their settings.
    ln = line(source, 5, "Tyler Lockett")
    assert eng.score_stats(ln.stats, {**eng.STANDARD, "fum_rec_td": 0}).total == D("0.60")
    assert eng.score_stats(ln.stats, eng.STANDARD).total == D("6.60")


def test_stat_correction_is_rescored_and_explained(player_rows):
    games = read_csv_bytes((FIX / "games_2025_sample.csv").read_bytes())
    before = NflverseSource(player_rows, games).fetch_week(2025, 10)
    first = score_week(eng.PPR, before)
    # SYNTHETIC correction (nflverse files are single snapshots, so no real historical correction is
    # available offline): Meyers' 41 yards become 47 and one catch is taken away.
    fixed = []
    for r in player_rows:
        r = dict(r)
        if r["player_display_name"] == "Jakobi Meyers" and r["week"] == "10":
            r["receiving_yards"], r["receptions"] = "47", "2"
        fixed.append(r)
    after = NflverseSource(fixed, games).fetch_week(2025, 10)
    report = rescore_week(eng.PPR, first, after)
    assert not report.unchanged_data
    assert [c.name for c in report.changes] == ["Jakobi Meyers"]
    ch = report.changes[0]
    # PPR before 7.1 = 3 + 4.1; after 2 catches + 4.7 yds = 6.7
    assert (ch.before, ch.after, ch.delta) == (D("7.10"), D("6.70"), D("-0.40"))
    assert ch.category_deltas == {"rec": D("-1"), "rec_yd": D("0.6")}


def test_rescoring_same_data_is_repeatable_and_empty(source):
    snap = source.fetch_week(2025, 13)
    first = score_week(eng.PPR, snap)
    again = rescore_week(eng.PPR, first, source.fetch_week(2025, 13))
    assert again.unchanged_data and again.changes == []
    assert {k: v.total for k, v in first.scores.items()} == {k: v.total for k, v in again.new_scores.scores.items()}


def test_rescore_rejects_a_different_week(source):
    first = score_week(eng.PPR, source.fetch_week(2025, 13))
    with pytest.raises(ValueError):
        rescore_week(eng.PPR, first, source.fetch_week(2025, 4))


def test_unplayed_game_never_looks_like_a_shutout(player_rows):
    source = NflverseSource(player_rows, [])  # no final scores available
    d = source.fetch_week(2025, 13).lines["DEF:SEA"]
    assert d.points_allowed is None
    assert "pts_allow_0" not in eng.score_stats(d.stats, eng.KICKER_AND_DEFENSE, points_allowed=d.points_allowed).categories
