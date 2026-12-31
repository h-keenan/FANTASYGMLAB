import unittest

import pandas as pd

from modules import model_status
from modules.roster_needs import (
    assessment_from_model,
    classify_shallow_position_rooms,
    room_records,
    select_need_headline,
    true_shallow_position_needs,
)
from tests.need_model_fixtures import room, team_needs


def player(
    player_id,
    position,
    *,
    age,
    years_exp,
    value,
    role="Flex",
    tier="Contributor",
    opportunity="",
    status="Active",
    injury_status="",
):
    return {
        "player_id": player_id,
        "name": player_id,
        "position": position,
        "team": "DAL",
        "age": age,
        "years_exp": years_exp,
        "value_score": value,
        "market_score": value,
        "role": role,
        "player_tier": tier,
        "opportunity_label": opportunity,
        "status": status,
        "injury_status": injury_status,
    }


class TestAssessmentFromModel(unittest.TestCase):
    """The need model's result, reshaped for the Dashboard / My Team ladder."""

    def test_primary_and_secondary_rooms_are_short_term_needs_in_model_order(self):
        result = team_needs(
            room("RB", "primary", slot="RB1", rank=12),
            room("WR", "secondary", slot="WR3", rank=10),
            room("QB", "covered"),
            room("TE", "watch", rank=7),
        )
        assessment = assessment_from_model(result)

        self.assertEqual(assessment.true_needs, ("RB", "WR"))
        self.assertEqual(assessment.for_position("RB").classification, "short_term_need")
        self.assertEqual(assessment.for_position("RB").severity, 1.0)
        self.assertEqual(assessment.for_position("WR").severity, 0.8)
        self.assertEqual(assessment.for_position("QB").classification, "covered")
        self.assertFalse(assessment.model_status["degraded"])

    def test_watch_room_trailing_the_league_is_an_upgrade_opportunity_not_a_need(self):
        assessment = assessment_from_model(team_needs(room("TE", "watch", rank=7), room("QB", "covered")))

        self.assertEqual(assessment.true_needs, ())
        self.assertEqual(assessment.upgrade_opportunities, ("TE",))
        self.assertEqual(select_need_headline(assessment)["category"], "upgrade")
        self.assertEqual(select_need_headline(assessment)["value"], "TE")

    def test_aging_starters_without_young_cover_are_a_future_risk(self):
        assessment = assessment_from_model(team_needs(room("QB", "watch", rank=3, future_gap=True)))

        self.assertEqual(assessment.future_risks, ("QB",))
        self.assertEqual(assessment.for_position("QB").classification, "future_risk")
        self.assertEqual(select_need_headline(assessment)["category"], "future_risk")

    def test_an_injured_starter_is_injury_pressure_ahead_of_the_need_headline(self):
        assessment = assessment_from_model(team_needs(room("RB", "secondary", rank=10, injured=["Hurt RB"])))

        self.assertEqual(assessment.true_needs, ("RB",))
        self.assertEqual(assessment.temporary_injury_pressures, ("RB",))
        # A need that is only an injury blip headlines as injury pressure, as before.
        self.assertEqual(select_need_headline(assessment)["category"], "injury_pressure")

    def test_a_covered_roster_headlines_balanced(self):
        assessment = assessment_from_model(team_needs(room("QB", "covered"), room("RB", "covered")))

        self.assertEqual(select_need_headline(assessment)["category"], "balanced")

    def test_no_result_is_degraded_never_covered(self):
        assessment = assessment_from_model(None)

        self.assertEqual(assessment.true_needs, ())
        self.assertEqual(model_status.codes(assessment.model_status), ["need_model_unavailable"])
        self.assertTrue(all(item.data_quality == "missing" for item in assessment.positions))
        self.assertEqual(assessment.for_position("RB").reason_codes, ("need_model_unavailable",))

    def test_an_empty_result_is_not_degraded(self):
        # A reference roster with no league to rank against has no needs; that
        # is an answer, not a failure.
        assessment = assessment_from_model({})

        self.assertEqual(assessment.true_needs, ())
        self.assertFalse(assessment.model_status["degraded"])

    def test_room_records_carry_the_label_the_trade_copy_reads(self):
        rooms = room_records(
            team_needs(room("RB", "secondary", slot="RB1", rank=10), room("WR", "covered", surplus_ids=["w9"]))
        )

        self.assertEqual(rooms["RB"]["need_type"], "short-term starter coverage")
        self.assertTrue(rooms["RB"]["true_need"])
        self.assertTrue(rooms["WR"]["surplus"])
        self.assertEqual(rooms["RB"]["weakest_slot"]["rank"], 10)
        self.assertEqual(room_records(None), {})


class TestShallowPositionRooms(unittest.TestCase):
    """K/DEF get their own, simpler binary coverage check (see
    roster_needs.classify_shallow_position_rooms): a league starts one of each,
    so the lineup / league-rank need model that prices QB/RB/WR/TE
    (modules.roster_value_model) does not apply.
    """

    def test_one_startable_kicker_is_covered_not_a_need(self):
        roster = pd.DataFrame([player("k1", "K", age=28, years_exp=5, value=10)])

        rooms = classify_shallow_position_rooms(roster, {})
        needs, _ = true_shallow_position_needs(roster, {})

        self.assertFalse(rooms["K"]["true_need"])
        self.assertNotIn("K", needs)

    def test_one_startable_defense_is_covered_not_a_need(self):
        roster = pd.DataFrame([player("def1", "DEF", age=0, years_exp=0, value=8)])

        rooms = classify_shallow_position_rooms(roster, {})
        needs, _ = true_shallow_position_needs(roster, {})

        self.assertFalse(rooms["DEF"]["true_need"])
        self.assertNotIn("DEF", needs)

    def test_no_rostered_kicker_is_a_true_need(self):
        roster = pd.DataFrame([player("rb1", "RB", age=24, years_exp=2, value=50)])

        rooms = classify_shallow_position_rooms(roster, {})
        needs, _ = true_shallow_position_needs(roster, {})

        self.assertTrue(rooms["K"]["true_need"])
        self.assertTrue(rooms["DEF"]["true_need"])
        self.assertIn("K", needs)
        self.assertIn("DEF", needs)

    def test_rostered_kicker_on_ir_does_not_count_as_covered(self):
        roster = pd.DataFrame(
            [
                player(
                    "k1",
                    "K",
                    age=28,
                    years_exp=5,
                    value=10,
                    status="IR",
                    injury_status="out",
                ),
                player("def1", "DEF", age=0, years_exp=0, value=8),
            ]
        )

        rooms = classify_shallow_position_rooms(roster, {})
        needs, _ = true_shallow_position_needs(roster, {})

        self.assertTrue(rooms["K"]["true_need"])
        self.assertIn("K", needs)
        self.assertFalse(rooms["DEF"]["true_need"])
        self.assertNotIn("DEF", needs)

    def test_empty_roster_needs_both_shallow_positions(self):
        roster = pd.DataFrame(columns=["player_id", "position", "status", "injury_status"])

        needs, rooms = true_shallow_position_needs(roster, {})

        self.assertEqual(sorted(needs), ["DEF", "K"])
        self.assertTrue(rooms["K"]["true_need"])
        self.assertTrue(rooms["DEF"]["true_need"])


class TestContextualNeedHeadline(unittest.TestCase):
    """Posture and weeks left weigh in on the headline, and the note says why."""

    def _hurts_on_ir(self):
        # QB1 on IR, one semi-consistent starter and a streamer: 10th of 12 at QB.
        qb = room("QB", "secondary", slot="QB", rank=10, ir=["Jalen Hurts"])
        te = room("TE", "watch", rank=7, future_gap=True)
        te["aging_starters"] = ["Travis Kelce"]
        return team_needs(qb, room("RB", "covered", rank=4), te, room("WR", "covered", rank=3))

    def _headline(self, needs):
        return select_need_headline(assessment_from_model(needs))

    def test_rebuilding_with_three_weeks_left_looks_ahead_instead_of_patching_qb(self):
        from modules.roster_needs import contextual_need_headline

        needs = self._hurts_on_ir()
        base = self._headline(needs)
        self.assertEqual((base["category"], base["value"]), ("true_need", "QB"))
        out = contextual_need_headline(base, needs, strategy="rebuild", weeks_remaining=3)
        self.assertEqual(out["framing"], "offseason")
        self.assertEqual(out["label"], "Offseason Target")
        self.assertEqual(out["value"], "TE")
        self.assertEqual(out["note"], "3 weeks left while rebuilding: aging starter Travis Kelce with no young cover.")

    def test_rebuilding_with_no_long_term_signal_keeps_the_room_but_frames_it_as_offseason(self):
        from modules.roster_needs import contextual_need_headline

        needs = team_needs(room("QB", "secondary", slot="QB", rank=10, ir=["Jalen Hurts"]), room("RB", "covered"))
        out = contextual_need_headline(self._headline(needs), needs, strategy="tank", weeks_remaining=3)
        self.assertEqual((out["framing"], out["value"]), ("offseason", "QB"))
        self.assertEqual(out["note"], "3 weeks left while rebuilding: Jalen Hurts is on IR; QB ranks 10th of 12 in the league.")

    def test_contender_with_the_same_roster_still_gets_the_current_need_and_reason(self):
        from modules.roster_needs import contextual_need_headline

        needs = self._hurts_on_ir()
        out = contextual_need_headline(self._headline(needs), needs, strategy="contender", weeks_remaining=3)
        self.assertEqual((out["framing"], out["label"], out["value"]), ("current", "Biggest Team Need", "QB"))
        self.assertEqual(out["note"], "Jalen Hurts is on IR; QB ranks 10th of 12 in the league.")

    def test_rebuilding_early_in_the_season_keeps_the_current_need(self):
        from modules.roster_needs import contextual_need_headline

        needs = self._hurts_on_ir()
        out = contextual_need_headline(self._headline(needs), needs, strategy="rebuild", weeks_remaining=10)
        self.assertEqual((out["framing"], out["value"]), ("current", "QB"))

    def test_offseason_never_triggers_the_look_ahead(self):
        from modules.roster_needs import contextual_need_headline

        needs = self._hurts_on_ir()
        out = contextual_need_headline(self._headline(needs), needs, strategy="rebuild", weeks_remaining=3, in_season=False)
        self.assertEqual(out["framing"], "current")


def test_a_finished_league_never_counts_weeks_left_while_rebuilding(monkeypatch):
    """Sleeper keeps leg at the last week after the season: the offseason answer applies, not "1 week left"."""

    from unittest import mock

    from datetime import date

    from modules import roster_needs, season_clock

    monkeypatch.setenv(season_clock.OFFLINE_ENV, "1")
    monkeypatch.setattr(season_clock, "_clock_today", lambda now=None: date(2027, 2, 15))
    season_clock.reset_cache()
    room = {"position": "RB", "future_gap": True, "aging_starters": ["x"], "label": "RB"}
    needs = {"positions": [room]}
    head = {"category": "true_need", "value": "RB", "label": "Biggest Team Need"}
    notes = {}
    for status in ("in_season", "complete"):
        league = {"status": status, "settings": {"leg": 17}}
        with mock.patch.object(roster_needs, "select_need_headline", return_value=dict(head)), mock.patch.object(
            roster_needs, "_long_term_why", return_value="aging RBs"
        ):
            notes[status] = roster_needs.team_need_headline(
                object(), needs, strategy="rebuild", league=league, settings={"playoff_week_start": 15, "playoff_teams": 6}
            )
    season_clock.reset_cache()
    assert "1 week left" in notes["in_season"]["note"]
    assert "week left" not in notes["complete"].get("note", "") and "weeks left" not in notes["complete"].get("note", "")
    assert notes["complete"]["label"] == "Biggest Team Need" and notes["complete"]["framing"] == "current"
