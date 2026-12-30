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
    for name in ("lobby_options", "lobby_started", "league_home_starting", "league_home_week1_host", "league_home_paused_host", "league_home_removed",
                 "league_home_handed_to_ai", "league_home_playoffs", "league_home_complete", "trades_in", "trades_countered", "trades_after_two_games",
                 "commissioner_pause", "league_claim_ok", "ranked_home_visitor", "ranked_home_day1", "ranked_home_complete", "reactions_send",
                 "ranked_rank_after_season", "ranked_leaderboard", "daily_takeover_before", "daily_rescue_finished", "daily_draft_left_and_back",
                 "daily_draft_pick_screen"):
        assert f"export const {name}:" in text, name


def test_no_real_person_or_secret_is_in_the_answers():
    text = load_script().TARGETS[0].read_text()
    for needle in ("@", "http://", "Bearer", "service_role", "sleeper.app"):
        assert needle not in text, needle
    assert "—" not in text and "–" not in text
