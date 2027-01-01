"""Split the Python suite over several CI machines.

``PYTEST_SHARD=2/4`` keeps the tests whose id hashes to shard 2 of 4. The hash is stable (crc32, not ``hash()``), so every
test lands on exactly one shard on every machine. Unset means no split: a local run always runs everything.

The hash knows nothing about time, and one machine with three slow tests holds up the whole run. The tests in ``SLOW`` are
dealt out instead, slowest first, back and forth over the shards. Every CI run prints its 25 slowest tests
(``--durations``); add one here when it takes over about a minute and cannot be made cheaper.
"""

from __future__ import annotations

from zlib import crc32


def parse_shard(value: str | None) -> tuple[int, int] | None:
    text = (value or "").strip()
    if not text:
        return None
    index_text, _, total_text = text.partition("/")
    if not (index_text.isdigit() and total_text.isdigit()):
        raise ValueError(f"PYTEST_SHARD must look like 2/4, got {text!r}")
    index, total = int(index_text), int(total_text)
    if not 1 <= index <= total:
        raise ValueError(f"PYTEST_SHARD is out of range: {text!r}")
    return index, total


SLOW = (
    "tests/test_sim_my_settings.py::test_with_trades_off_a_covered_seat_never_trades_in_either_direction_while_claims_still_happen",
    "tests/test_sim_dynasty_long.py::test_twelve_seasons_hold_equilibrium",
    "tests/test_partner_context.py::test_realism_shift_stays_within_combined_budget_across_harness",
    "tests/test_sim_page_fixtures.py::test_the_checked_in_answers_are_what_the_routes_answer_now",
    "tests/test_sim_my_settings.py::test_with_trades_off_the_covered_seats_still_make_claims_over_many_weeks",
    "tests/test_sim_realism_update.py::test_an_offseason_update_waits_one_more_season",
    "tests/test_sim_realism_update.py::test_season_flags_reach_only_seasons_generated_after_the_event",
    "tests/test_sim_gauntlet.py::test_a_mid_size_field_with_ai_gms_in_the_field_counts_people_and_ai_honestly",
    "tests/test_sim_stability_v.py::test_a_stability_1_dynasty_upgrades_to_2_at_the_next_offseason_and_replays",
    "tests/test_sim_rookie_v.py::test_a_rookie_v_0_dynasty_upgrades_at_the_next_offseason_and_replays",
    "tests/test_sim_game_result_shapes.py::test_real_outcome_variety_across_seeds_includes_champion_or_deep_run_and_missed",
    "tests/test_sim_grades.py::test_calibration_harness_runs_every_draft_bot",
    "tests/test_sim_game_engine.py::test_user_out_of_the_playoffs_finishes_the_season_in_one_advance",
    "tests/test_sim_gauntlet.py::test_the_same_seed_and_people_always_crown_the_same_champion",
    "tests/test_sim_realism_update.py::test_an_aging_update_changes_who_retires_in_the_next_offseason",
    "tests/test_sim_game_engine.py::test_a_trade_spammer_does_not_beat_a_balanced_manager_by_more_than_a_set_margin",
)
_SLOW_PLACE = {nodeid: place for place, nodeid in enumerate(SLOW)}


def in_shard(nodeid: str, index: int, total: int) -> bool:
    place = _SLOW_PLACE.get(nodeid)
    if place is not None:
        lap, step = divmod(place, total)
        return (step if lap % 2 == 0 else total - 1 - step) == index - 1
    return crc32(nodeid.encode("utf-8")) % total == index - 1
