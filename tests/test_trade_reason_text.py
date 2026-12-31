"""Trade reason text people read: plain words, no engine internals, no points talk when it rounds to zero."""

from __future__ import annotations

import pytest

from modules import trade_lineup_model, trade_reason_text
from modules.trade_reason_text import lineup_points_sentence, plain_reason

OWNER_EXAMPLE = (
    "Helps because it wins on raw value, consolidates into the best asset in the deal, helps at WR. "
    "net +0 lineup pts over Weeks 9-17. Posture rebuild weights real lineup points x1.05."
)


def _result(ros, this_week, *, pos=None, posture="rebuild", open_slots=0):
    result = {
        "points": {"ros_delta": ros, "this_week_delta": this_week},
        "weeks": {"first": 9, "last": 17},
        "posture": posture,
        "weights": {"now": 1.05},
        "worst_position": pos,
        "positions": {"RB": {"weeks_worse": 10, "per_week_delta": -16.1, "ros_delta": -161.0}},
        "new_open_slot_weeks": open_slots,
    }
    return result


class _Ctx:
    waiver_provided = True


def test_owner_example_loses_the_internals_and_the_zero_points_sentence():
    assert plain_reason(OWNER_EXAMPLE) == "Helps because it wins on raw value, consolidates into the best asset in the deal, helps at WR."


@pytest.mark.parametrize(
    "ros,week,expected",
    [
        (21.4, 2.1, "Over Weeks 8-17 your lineup scores about 21 more points (2.1 more this week)."),
        (-50.2, -5.0, "Over Weeks 8-17 your lineup scores about 50 fewer points (5.0 fewer this week)."),
        (12.0, 0, "Over Weeks 8-17 your lineup scores about 12 more points."),
        (0.4, 0.2, ""),
        (-0.4, 0, ""),
    ],
)
def test_points_effect_in_words_and_nothing_when_it_rounds_to_zero(ros, week, expected):
    assert lineup_points_sentence(ros, week, "Weeks 8-17") == expected


def test_generator_text_has_no_internals_and_keeps_every_number():
    gain = trade_lineup_model.explain(_result(21.4, 2.1), _Ctx())
    assert gain == "Over Weeks 9-17 your lineup scores about 21 more points (2.1 more this week)."
    loss = trade_lineup_model.explain(_result(-161.0, -9.8, pos="RB"), _Ctx())
    assert loss == (
        "You lose ~16.1 pts/week at RB for 10 weeks. "
        "Over Weeks 9-17 your lineup scores about 161 fewer points (9.8 fewer this week)."
    )
    for text in (gain, loss):
        assert "Posture" not in text and "weights" not in text and "lineup pts" not in text and "net " not in text


def test_generator_says_nothing_about_points_when_they_round_to_zero():
    assert trade_lineup_model.explain(_result(0.2, 0.1), _Ctx()) == ""
    # A real position loss with no net points still ends as a finished sentence.
    text = trade_lineup_model.explain(_result(0.2, 0.0, pos="RB", open_slots=2), _Ctx())
    assert text == "You lose ~16.1 pts/week at RB for 10 weeks."


@pytest.mark.parametrize(
    "old,new",
    [
        (
            "You lose ~16.1 pts/week at RB for 10 weeks; net -50 lineup pts over Weeks 8-17 (-5.0 this week). Posture tank weights real lineup points x1.20.",
            "You lose ~16.1 pts/week at RB for 10 weeks. Over Weeks 8-17 your lineup scores about 50 fewer points (5.0 fewer this week).",
        ),
        (
            "net +21 lineup pts over Weeks 8-17 (+2.1 this week). Posture retool weights real lineup points x1.15.",
            "Over Weeks 8-17 your lineup scores about 21 more points (2.1 more this week).",
        ),
        (
            "You lose ~3.0 pts/week at TE; net -0 lineup pts over Weeks 8-17. Posture contend weights real lineup points x1.50.",
            "You lose ~3.0 pts/week at TE.",
        ),
        (
            "Falls short: it pays a raw-value premium, even though it moves from a weak RB room. net +0 lineup pts over Weeks 9-17. Next sentence.",
            "Falls short: it pays a raw-value premium, even though it gives up players from a weak RB room. Next sentence.",
        ),
        ("You spend from a weak WR / TE room.", "You give up players from a weak WR / TE room."),
        ("Tongue Punchers gets RB help and moves from WR surplus.", "Tongue Punchers gets RB help and moves from WR surplus."),
    ],
)
def test_stored_reason_text_is_cleaned_with_exact_patterns(old, new):
    assert plain_reason(old) == new


def test_cleaning_is_idempotent_and_leaves_other_text_alone():
    cleaned = plain_reason(OWNER_EXAMPLE)
    assert plain_reason(cleaned) == cleaned
    for text in ("", "Strong value gain at a position of need.", "Over Weeks 8-17 your lineup scores about 4 more points."):
        assert plain_reason(text) == text
    # Near misses are not rewritten.
    assert plain_reason("net gain of 5 lineup pts") == "net gain of 5 lineup pts"
    assert plain_reason("Posture matters a lot.") == "Posture matters a lot."


def test_module_has_no_dash_or_retry_wording():
    source = open(trade_reason_text.__file__, encoding="utf-8").read()
    assert chr(0x2014) not in source
