"""The real-answer file the pages are tested with must be what the server answers today (scripts/sim_page_fixtures.py)."""

from __future__ import annotations

import importlib.util
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load_script():
    spec = importlib.util.spec_from_file_location("sim_page_fixtures", ROOT / "scripts" / "sim_page_fixtures.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_checked_in_answers_are_what_the_routes_answer_now():
    script = load_script()
    before = {k: os.environ.get(k) for k in script.FLAGS}
    text = script.generate()
    assert {k: os.environ.get(k) for k in script.FLAGS} == before  # the flags it turned on are put back
    for target in script.TARGETS:
        assert target.read_text() == text, f"{target.relative_to(ROOT)} is out of date: run python scripts/sim_page_fixtures.py"
    assert script.TARGETS[0].read_text() == script.TARGETS[1].read_text()  # the web and app copies are one file


def test_the_answers_cover_the_states_a_person_meets():
    script = load_script()
    text = script.TARGETS[0].read_text()
    for name in ("lobby_options", "lobby_started", "league_home_starting", "league_home_paused_host", "league_home_removed",
                 "league_home_handed_to_ai", "league_home_complete", "trades_countered", "trades_after_two_games",
                 "commissioner_pause", "league_claim_ok", "ranked_home_visitor", "ranked_home_complete", "reactions_send",
                 "ranked_rank_after_season", "ranked_leaderboard", "daily_takeover_before", "daily_rescue_finished", "daily_draft_left_and_back",
                 "daily_draft_pick_screen"):
        assert f"export const {name}:" in text, name


def test_no_real_person_or_secret_is_in_the_answers():
    text = load_script().TARGETS[0].read_text()
    for needle in ("@", "http://", "Bearer", "service_role", "sleeper.app"):
        assert needle not in text, needle
    assert "—" not in text and "–" not in text


def test_only_tests_read_the_real_answers_so_no_page_ships_them():
    readers = []
    for root in ("web-next/src", "mobile/src"):
        for path in (ROOT / root).rglob("*"):
            if path.suffix not in (".ts", ".tsx") or path.name.startswith("simServerAnswers.ts"):
                continue
            if "simServerAnswers" in path.read_text(errors="ignore") and ".test." not in path.name:
                readers.append(str(path.relative_to(ROOT)))
    assert readers == [], f"a page imports the test answers: {readers}"


def test_the_answers_stay_small_because_every_test_run_reads_them():
    size = load_script().TARGETS[0].stat().st_size
    assert size < 180_000, f"{size} bytes: drop repeated states (REPEATS in scripts/sim_page_fixtures.py) instead of growing the file"


def test_the_gauntlet_and_the_three_waiver_rules_are_covered():
    text = load_script().TARGETS[0].read_text()
    for name in ("gauntlet_none", "gauntlet_signup_in", "gauntlet_waiting_for_draw", "gauntlet_drawn", "gauntlet_pool_stage", "gauntlet_knockout",
                 "gauntlet_finished", "gauntlet_put_off", "gauntlet_night_board", "gauntlet_results", "waiver_lobby_bidding", "waiver_rolling_free_agents",
                 "waiver_bid_ann_ok", "waiver_log_loser", "waiver_log_host", "league_free_agents"):
        assert f"export const {name}:" in text, name
