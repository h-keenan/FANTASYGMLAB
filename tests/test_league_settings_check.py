"""Check your league settings: readers, answers, the one choke point, caches, API, import and sweeps.

No network, no data/players.db (frames are made up in memory), no real usernames, teams or league ids.
"""

from __future__ import annotations

import copy
import json
import re
import threading
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import Mock, patch
from urllib.parse import quote

import pandas as pd
import pytest

from modules import (
    dashboard_engine,
    external_leagues,
    fleaflicker_leagues,
    league_integrity_data,
    league_settings_check as lsc,
    league_value_settings as lvs,
    mfl_leagues,
    playoff_simulator,
    projection_calibration,
    redis_cache,
    rankings,
    sleeper,
    verdict_assumptions,
    yahoo_leagues,
)
from modules import player_eligibility, trade_outcome_results as tor
from modules.external_league_common import NormalizedLeague, build_snapshot

FIXTURES = Path(__file__).parent / "fixtures"
PLAYERS = pd.DataFrame([{"player_id": "S1", "name": "A B", "position": "RB", "team": "TEN"}])
MFL_KEY = "mfl:10015:2025"


def load(name: str):
    return json.loads((FIXTURES / name).read_text())


def _snapshot(platform: str, league: NormalizedLeague, key: str, **extra):
    return build_snapshot(
        platform, league, league_key=key, external_league_id=key.split(":")[1], default_name="Made Up League",
        df_players=PLAYERS, sleeper_players={}, crosswalk={}, **extra,
    )


def mfl_league(qb_limit: str | None = None) -> dict:
    league_json = copy.deepcopy(load("mfl/league.json"))
    if qb_limit:
        for position in league_json["league"]["starters"]["position"]:
            if position["name"] == "QB":
                position["limit"] = qb_limit
    normalized = mfl_leagues.normalize_league(
        league_json, load("mfl/rosters.json"), load("mfl/leagueStandings.json"), {}, 2025
    )
    return _snapshot("mfl", normalized, MFL_KEY)["league"]


def fleaflicker_league() -> dict:
    normalized = fleaflicker_leagues.normalize_league(
        load("fleaflicker/FetchLeagueRosters.json"), load("fleaflicker/FetchLeagueStandings.json"),
        load("fleaflicker/FetchLeagueRules.json"), 2025,
    )
    return _snapshot("fleaflicker", normalized, "fleaflicker:206154:2025")["league"]


def yahoo_league(drop_rec: bool = False) -> dict:
    settings = yahoo_leagues.flatten(load("yahoo/settings.json"))["fantasy_content"]["league"]["settings"]
    if drop_rec:
        settings = copy.deepcopy(settings)
        settings["stat_modifiers"]["stats"] = [
            s for s in settings["stat_modifiers"]["stats"] if str(s["stat"]["stat_id"]) != "11"
        ]
    scoring, provenance = yahoo_leagues.scoring_with_assumptions(settings)
    mfl = mfl_leagues.normalize_league(
        load("mfl/league.json"), load("mfl/rosters.json"), load("mfl/leagueStandings.json"), {}, 2025
    )
    normalized = NormalizedLeague(
        name="y", season=2026, teams=mfl.teams, roster_positions=yahoo_leagues.roster_positions_from_settings(settings),
        scoring_settings=scoring,
    )
    return _snapshot("yahoo", normalized, "yahoo:461.l.12345:2026", provenance=provenance)["league"]


def espn_league(keepers: int = 0) -> dict:
    from modules import espn_leagues

    settings = SimpleNamespace(
        name="Made Up", team_count=2, keeper_count=keepers, playoff_team_count=2,
        position_slot_counts={"QB": 1, "RB": 2, "WR": 2, "TE": 1, "RB/WR/TE": 1, "D/ST": 1, "K": 1, "BE": 7, "IR": 1, "OP": 0},
        scoring_format=[{"abbr": "REC", "points": 0.5}, {"abbr": "PTD", "points": 4.0}],
        _raw_scoring_settings={"scoringItems": []},
    )
    raw = SimpleNamespace(settings=settings, teams=[], year=2026, current_week=7)
    return espn_leagues.build_snapshot(
        raw, league_key="espn:42654852:2026", df_players=PLAYERS.copy(), sleeper_players={}, espn_crosswalk={}
    )["league"]


def sleeper_league(**overrides) -> dict:
    league = {
        "league_id": "900001", "name": "Made Up", "season": "2026", "status": "in_season", "total_rosters": 12,
        "settings": {"type": 2, "num_teams": 12},
        "scoring_settings": {"rec": 1.0, "pass_td": 4.0},
        "roster_positions": ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "BN", "BN"],
    }
    league.update(overrides)
    return league


# --------------------------------------------------------------------------- 1. readers


def test_mfl_qb_range_is_one_qb_plus_one_superflex_slot():
    league = mfl_league("1-2")
    assert league["roster_positions"][:6] == ["QB", "RB", "WR", "WR", "TE", "SUPER_FLEX"]
    assert lvs.detect_league_value_settings_from_payload(league)["qb_format"] == "Superflex"
    # A plain QB limit stays one QB.
    plain = mfl_league()
    assert "SUPER_FLEX" not in plain["roster_positions"]
    assert lvs.detect_league_value_settings_from_payload(plain)["qb_format"] == "1QB"


def test_mfl_qb_range_takes_its_slot_out_of_the_leftover_starters():
    league_json = {"league": {"starters": {"count": "3", "position": [
        {"name": "QB", "limit": "1-2"}, {"name": "RB", "limit": "1-2"}, {"name": "WR", "limit": "0-1"}]}}}
    slots = mfl_leagues.roster_positions_from_league(league_json["league"])
    assert slots == ["QB", "RB", "SUPER_FLEX"]  # 3 starters in all: the second QB slot is not an extra one on top


def test_sources_name_the_real_provider_never_sleeper_for_another_platform():
    for league in (mfl_league(), fleaflicker_league(), yahoo_league(), espn_league()):
        sources = lvs.detect_league_value_settings_from_payload(league)["_sources"]
        label = lsc.platform_label(None, league)
        assert "Sleeper" not in sources.values()
        assert label in sources.values()
    sleeper_sources = lvs.detect_league_value_settings_from_payload(sleeper_league())
    assert "Sleeper" in sleeper_sources["_sources"].values() and "_source_kinds" not in sleeper_sources


def test_source_kinds_say_read_guess_or_you():
    settings = lvs.detect_league_value_settings_from_payload(mfl_league())
    assert settings["_source_kinds"] == {
        "league_format": "guess", "scoring_format": "guess", "te_premium": "guess", "qb_format": "read",
    }
    answered = lvs.detect_league_value_settings_from_payload(lsc.apply_answers(mfl_league(), {"league_type": "redraft"}))
    assert answered["_source_kinds"]["league_format"] == "you" and answered["_sources"]["league_format"] == "you"


def test_yahoo_without_a_reception_line_values_and_projects_on_one_assumption_flagged_as_a_guess():
    league = yahoo_league(drop_rec=True)
    settings = lvs.detect_league_value_settings_from_payload(league)
    assert settings["scoring_format"] == "Standard"  # values
    row = {"receptions": 6, "receiving_yards": 60, "receiving_tds": 0, "rushing_yards": 0, "rushing_tds": 0,
           "passing_yards": 0, "passing_tds": 0, "passing_interceptions": 0, "fumbles_lost": 0}
    assert projection_calibration.game_scoring_delta(row, "WR", settings["_scoring_settings"]) == -6.0  # projections: same
    assert settings["_source_kinds"]["scoring_format"] == "guess"
    assert "points_per_catch" in lsc.needs_for(league)
    # With the reception line present it is read, not guessed.
    assert "points_per_catch" not in lsc.needs_for(yahoo_league())


def test_a_first_down_tight_end_bonus_is_not_a_tight_end_premium():
    assert lvs.detect_league_value_settings_from_payload({"scoring_settings": {"rec": 1, "bonus_fd_te": 0.5}})["te_premium"] is False
    assert lvs.detect_league_value_settings_from_payload({"scoring_settings": {"rec": 1, "te_fd_bonus": 0.5}})["te_premium"] is False
    assert lvs.detect_league_value_settings_from_payload({"scoring_settings": {"rec": 1, "bonus_rec_te": 0.5}})["te_premium"] is True


# --------------------------------------------------------------------------- needs per provider, from the repo's fixtures


def test_needs_per_provider():
    assert lsc.needs_for(mfl_league()) == ["league_type", "points_per_catch", "te_bonus"]
    assert lsc.needs_for(fleaflicker_league()) == ["league_type", "points_per_catch", "te_bonus"]
    assert lsc.needs_for(yahoo_league()) == ["league_type", "te_bonus"]
    assert lsc.needs_for(espn_league()) == ["league_type"]  # inferred from the keeper count
    assert lsc.needs_for(sleeper_league()) == []
    manual = {"platform": "manual", "settings": {"type": 0}, "scoring_settings": {"rec": 1}, "roster_positions": ["QB"]}
    assert lsc.needs_for(manual) == []


def test_sleeper_never_asks_because_of_an_odd_value():
    odd = sleeper_league(scoring_settings={"rec": 0.75, "pass_td": 6.0, "bonus_rec_te": 0.75})
    body = lsc.build_check(odd, league_key="900001")
    assert body["ask"] is False and body["needs"] == []
    assert {row["source"] for row in body["rows"]} == {"read"}
    assert [r["value_label"] for r in body["rows"] if r["key"] in ("points_per_catch", "te_bonus")] == ["0.75", "0.75"]


def test_missing_sleeper_type_is_a_guess_that_asks():
    league = sleeper_league(settings={"num_teams": 12})
    body = lsc.build_check(league, league_key="900001")
    assert body["needs"] == ["league_type"] and body["ask"] is True


# --------------------------------------------------------------------------- 2. answers


@pytest.mark.parametrize(
    "raw",
    [
        {"league_type": "bestball"}, {"league_type": 1}, {"points_per_catch": 0.75}, {"points_per_catch": "1"},
        {"points_per_catch": True}, {"te_bonus": 2}, {"te_bonus": "half"}, {"two_qbs": 1}, {"two_qbs": "yes"},
        {"surprise": 1}, ["league_type"],
    ],
)
def test_answers_are_validated_strictly(raw):
    with pytest.raises(lsc.AnswerError):
        lsc.clean_answers(raw)


def test_good_answers_and_nulls_pass():
    assert lsc.clean_answers({"league_type": "keeper", "points_per_catch": 0.5, "te_bonus": 1.0, "two_qbs": False}) == {
        "league_type": "keeper", "points_per_catch": 0.5, "te_bonus": 1, "two_qbs": False,
    }
    assert lsc.clean_answers({"league_type": None, "two_qbs": None}) == {"league_type": None, "two_qbs": None}
    assert lsc.clean_answers(None) == {}


def test_apply_answers_corrects_a_copy_and_never_the_original():
    original = sleeper_league()
    frozen = copy.deepcopy(original)
    corrected = lsc.apply_answers(
        original, {"league_type": "redraft", "points_per_catch": 0.5, "te_bonus": 0.5, "two_qbs": True}
    )
    assert original == frozen
    assert corrected["settings"]["type"] == 0 and corrected["scoring_settings"]["rec"] == 0.5
    assert corrected["scoring_settings"]["bonus_rec_te"] == 0.5
    assert "SUPER_FLEX" in corrected["roster_positions"] and corrected["roster_positions"].count("FLEX") == 0
    settings = lvs.detect_league_value_settings_from_payload(corrected)
    assert (settings["league_format"], settings["scoring_format"], settings["te_premium"], settings["qb_format"]) == (
        "Redraft", "Half-PPR", True, "Superflex",
    )
    back = lsc.apply_answers(corrected, {"two_qbs": False, "te_bonus": 0})
    assert "SUPER_FLEX" not in back["roster_positions"]
    assert lvs.detect_league_value_settings_from_payload(back)["te_premium"] is False


def test_overlay_is_the_same_object_without_answers_and_a_copy_with_them():
    league = sleeper_league()
    assert lsc.overlay("900001", league) is league  # nothing bound
    with lsc.bound_answers({"900001": {"league_type": "redraft"}}):
        assert lsc.overlay("900002", league) is league  # another league
        mine = lsc.overlay("900001", league)
        assert mine is not league and mine["settings"]["type"] == 0 and league["settings"]["type"] == 2
    with lsc.bound_answers({}):
        assert lsc.overlay("900001", league) is league
    assert lsc.key_parts("900001") == ()
    with lsc.bound_answers({"900001": {"league_type": "redraft"}}):
        assert lsc.key_parts("900001") == ("answers", lsc.signature({"league_type": "redraft"}))
        assert lsc.key_parts("900002") == ()


def test_stored_entry_merge_and_clear():
    blob = {"keeper_round_penalty_by_league": {"1": 2}, "league_type_override_by_league": {"1": "guillotine"}}
    entry = lsc.merge_entry(lsc.stored_entry(blob, "1"), {"league_type": "redraft", "two_qbs": True}, later=False)
    blob = lsc.store_into(blob, "1", entry)
    assert blob["keeper_round_penalty_by_league"] == {"1": 2} and blob["league_type_override_by_league"] == {"1": "guillotine"}
    assert lsc.stored_entry(blob, "1")["answers"] == {"league_type": "redraft", "two_qbs": True}
    entry = lsc.merge_entry(lsc.stored_entry(blob, "1"), {"league_type": None, "two_qbs": None}, later=False)
    assert entry == {"answers": {}, "later": True}  # they have seen the question, so it is not asked again
    assert lsc.answers_by_league(lsc.store_into(blob, "1", entry)) == {}
    assert lsc.merge_entry(lsc.stored_entry({}, "1"), {}, later=False) is None
    blob = lsc.store_into(blob, "1", None)
    assert lsc.STORE_KEY not in blob and lsc.answers_by_league(blob) == {}
    assert lsc.stored_entry({lsc.STORE_KEY: {"1": "junk"}}, "1") == {"answers": {}, "later": False}


def test_a_changed_answer_wins_over_a_read_value_and_clearing_goes_back_to_what_we_read():
    league = sleeper_league()  # reads dynasty, PPR
    read = lsc.build_check(league, league_key="900001")
    assert [r["value"] for r in read["rows"][:4]] == ["dynasty", 1, 0, False]
    chose = lsc.build_check(league, league_key="900001", answers={"league_type": "redraft", "points_per_catch": 0.5})
    rows = {r["key"]: r for r in chose["rows"]}
    assert rows["league_type"]["value"] == "redraft" and rows["league_type"]["source"] == "you"
    assert rows["points_per_catch"]["value"] == 0.5 and rows["points_per_catch"]["source_text"] == "You chose this"
    assert rows["te_bonus"]["source"] == "read"
    assert lsc.build_check(league, league_key="900001", answers={}) == read


# --------------------------------------------------------------------------- the choke point and the caches


@pytest.fixture
def raw_leagues(monkeypatch):
    """sleeper.get_league serves made-up leagues from the shared (cached) layer, like the real one."""

    store = {"900001": sleeper_league()}

    def cached(league_id, _bucket):
        return store.get(league_id, {})

    cached.cache_clear = lambda: None  # the suite's cleanup clears this like the real lru_cache
    monkeypatch.setattr(sleeper, "_get_league_cached", cached)
    return store


def _frame():
    return pd.DataFrame(
        [
            {"player_id": "q1", "name": "Q", "position": "QB", "age": 27, "dynasty_score": 70, "value_score": 70, "rebuild_score": 60, "team": "KC"},
            {"player_id": "w1", "name": "W", "position": "WR", "age": 24, "dynasty_score": 70, "value_score": 70, "rebuild_score": 60, "team": "KC"},
            {"player_id": "t1", "name": "T", "position": "TE", "age": 27, "dynasty_score": 60, "value_score": 60, "rebuild_score": 55, "team": "KC"},
        ]
    )


ANSWERS_A = {"league_type": "redraft", "te_bonus": 0.5, "two_qbs": True}


def test_get_league_gives_each_caller_their_own_view_and_never_touches_the_shared_object(raw_leagues):
    shared = raw_leagues["900001"]
    frozen = copy.deepcopy(shared)
    assert sleeper.get_league("900001") is shared
    with lsc.bound_answers({"900001": ANSWERS_A}):
        assert sleeper.get_league("900001")["settings"]["type"] == 0
    assert sleeper.get_league("900001") is shared and shared == frozen


def test_two_people_in_threads_never_see_each_others_answers(raw_leagues):
    seen: dict[str, list] = {"a": [], "b": []}
    gate = threading.Barrier(2)

    def work(name, answers):
        with lsc.bound_answers({"900001": answers} if answers else None):
            gate.wait()
            for _ in range(200):
                seen[name].append(sleeper.get_league("900001")["settings"]["type"])

    one = threading.Thread(target=work, args=("a", {"league_type": "redraft"}))
    two = threading.Thread(target=work, args=("b", None))
    one.start(); two.start(); one.join(); two.join()
    assert set(seen["a"]) == {0} and set(seen["b"]) == {2}


def test_carry_gives_pool_threads_the_callers_answers(raw_leagues):
    from concurrent.futures import ThreadPoolExecutor

    def read():
        return sleeper.get_league("900001")["settings"]["type"]

    with ThreadPoolExecutor(max_workers=2) as pool, lsc.bound_answers({"900001": {"league_type": "redraft"}}):
        assert pool.submit(read).result() == 2  # a plain submit loses the binding
        assert pool.submit(lsc.carry(read)).result() == 0
    with ThreadPoolExecutor(max_workers=2) as pool:
        assert pool.submit(lsc.carry(read)).result() == 2  # and carries nothing when nothing was bound


def test_valued_frame_cache_keeps_two_people_apart_and_leaves_no_answer_numbers_untouched(raw_leagues, monkeypatch):
    monkeypatch.setattr(rankings, "load_players", lambda _path: _frame())
    monkeypatch.setattr(player_eligibility, "filter_current_fantasy_players", lambda df, **_k: df)
    monkeypatch.setattr(rankings, "public_player_source_fingerprint", lambda _p: "p")
    monkeypatch.setattr(rankings, "reconciled_valuation_cache_versions", lambda: "v")

    def valued(answers):
        with lsc.bound_answers({"900001": answers} if answers else None):
            frame = lvs.build_valued_players_frame_cached(league_id="900001", lens="Dynasty", players_db_path="throwaway.db")
            lens = lvs.default_lens_for_league(sleeper.get_league("900001"))
            return frame, lens

    plain_a, lens_a = valued(None)
    mine_1, lens_mine = valued(ANSWERS_A)
    plain_b, _ = valued(None)  # interleaved: a cached entry for the answered person is in Redis now
    mine_2, _ = valued(ANSWERS_A)
    assert lens_a == "Dynasty" and lens_mine == "Non-Dynasty"
    assert list(plain_a["league_adj_te_premium"]) == [1.0, 1.0, 1.0] == list(plain_b["league_adj_te_premium"])
    assert list(plain_a["league_adj_qb_scarcity"]) == [1.0, 1.0, 1.0]
    assert list(mine_1["league_adj_te_premium"]) == list(mine_2["league_adj_te_premium"]) != [1.0, 1.0, 1.0]
    assert mine_1["league_adj_qb_scarcity"].iloc[0] > 1.0  # two QBs: quarterbacks are worth more
    # With no answers the fingerprint is the very one built before this feature existed.
    with lsc.bound_answers(None):
        before = lvs._valued_players_inputs_fingerprint("900001", "throwaway.db")
    with lsc.bound_answers({"900001": ANSWERS_A}):
        after = lvs._valued_players_inputs_fingerprint("900001", "throwaway.db")
    assert before == lvs._valued_players_inputs_fingerprint("900001", "throwaway.db") and before != after


def test_the_clock_bucket_fallback_still_tells_answers_apart(raw_leagues, monkeypatch):
    monkeypatch.setattr(rankings, "public_player_source_fingerprint", lambda _p: (_ for _ in ()).throw(RuntimeError("x")))
    plain = lvs._valued_players_inputs_fingerprint("900001", "throwaway.db")
    with lsc.bound_answers({"900001": ANSWERS_A}):
        answered = lvs._valued_players_inputs_fingerprint("900001", "throwaway.db")
    assert plain.startswith("bucket:") and answered.startswith(plain) and answered != plain


def test_league_summary_shared_entry_is_the_raw_league_and_answers_apply_on_the_way_out(raw_leagues):
    with lsc.bound_answers({"900001": {"league_type": "redraft"}}):
        mine = dashboard_engine._get_league_for_league_summary("900001")
    other = dashboard_engine._get_league_for_league_summary("900001")  # the entry the first call left in Redis
    with lsc.bound_answers({"900001": {"league_type": "keeper"}}):
        keeper = dashboard_engine._get_league_for_league_summary("900001")
    assert (mine["settings"]["type"], other["settings"]["type"], keeper["settings"]["type"]) == (0, 2, 1)


def _recorded_keys(monkeypatch, module):
    keys: list[str] = []

    def fake(*, cache_key, **_kwargs):
        keys.append(cache_key)
        return {}

    monkeypatch.setattr(module.redis_cache, "redis_single_flight_cache", fake)
    return keys


def test_playoff_odds_and_integrity_keys_carry_the_answers_and_are_unchanged_without_them(monkeypatch):
    keys = _recorded_keys(monkeypatch, playoff_simulator)
    call = lambda: playoff_simulator.build_league_playoff_odds_cached(league_id="900001", players_db_path="x.db")
    call()
    with lsc.bound_answers({"900001": ANSWERS_A}):
        call()
    with lsc.bound_answers({"900001": {"league_type": "keeper"}}):
        call()
    call()
    bucket = playoff_simulator._playoff_odds_cache_bucket()
    baseline = redis_cache.build_cache_key("playoff_odds", "900001", "Dynasty", "x.db", playoff_simulator.DEFAULT_TRIALS, bucket)
    assert keys[0] == keys[3] == baseline and len({keys[0], keys[1], keys[2]}) == 3

    keys = _recorded_keys(monkeypatch, league_integrity_data)
    call = lambda: league_integrity_data.build_cached("900001", "unknown", "x.db")
    call()
    with lsc.bound_answers({"900001": ANSWERS_A}):
        call()
    call()
    assert keys[0] == keys[2] != keys[1]


# --------------------------------------------------------------------------- verdict wording


def test_verdict_line_claims_only_what_was_read_or_chosen():
    def line(league):
        return verdict_assumptions._format_value(lvs.detect_league_value_settings_from_payload(league))

    assert line(sleeper_league())[1] == "your league settings"  # a Sleeper league is unchanged
    guessed = line(mfl_league())
    assert guessed[1] == "your league settings; league type, scoring and tight end bonus assumed"
    chosen = lsc.apply_answers(mfl_league(), {"league_type": "redraft", "points_per_catch": 1, "te_bonus": 0})
    assert line(chosen)[1] == "your league settings"
    nothing = lsc.apply_answers(mfl_league(), {})
    nothing["roster_positions"] = []
    assert line(nothing)[1] == "defaults (settings not detected)"


# --------------------------------------------------------------------------- the check body


def test_the_exact_check_for_an_mfl_league():
    body = lsc.build_check(mfl_league(), league_key=MFL_KEY)
    assert body["ok"] is True and body["league_id"] == MFL_KEY and body["platform_label"] == "MFL"
    assert body["ask"] is True and body["needs"] == ["league_type", "points_per_catch", "te_bonus"]
    assert [r["label"] for r in body["rows"]] == [
        "League type", "Points per catch", "Tight end bonus", "Quarterbacks you start", "Teams", "Starters",
    ]
    by_key = {r["key"]: r for r in body["rows"]}
    assert by_key["league_type"]["options"] == [
        {"value": "redraft", "label": "One season"}, {"value": "keeper", "label": "Keeper"}, {"value": "dynasty", "label": "Dynasty"},
    ]
    assert by_key["two_qbs"]["options"] == [{"value": False, "label": "No"}, {"value": True, "label": "Yes"}]
    assert by_key["two_qbs"]["question"] == "Can you start two QBs?"
    assert by_key["teams"]["options"] is None and by_key["starters"]["options"] is None and "question" not in by_key["teams"]
    assert by_key["league_type"]["source_text"] == "Our guess" and by_key["two_qbs"]["source_text"] == "Read from MFL"
    assert by_key["two_qbs"]["help"] is None and by_key["league_type"]["help"]
    assert "\u2014" not in json.dumps(body, ensure_ascii=False)  # no em-dash in what the screens show


def test_ask_is_true_only_while_a_guess_is_unanswered_and_not_put_off():
    raw = mfl_league()
    assert lsc.build_check(raw, league_key=MFL_KEY)["ask"] is True
    assert lsc.build_check(raw, league_key=MFL_KEY, later=True)["ask"] is False
    assert lsc.build_check(raw, league_key=MFL_KEY, answers={"te_bonus": 0})["ask"] is False


def test_a_typed_in_team_shows_what_was_typed_and_never_asks():
    manual = {"platform": "manual", "settings": {"type": 0, "num_teams": 10}, "scoring_settings": {"rec": 0.5},
              "roster_positions": ["QB", "RB", "WR", "TE", "BN"], "total_rosters": 10}
    body = lsc.build_check(manual, league_key="manual:abc")
    assert body["ask"] is False and body["needs"] == [] and {r["source"] for r in body["rows"]} == {"you"}
    assert body["platform_label"] == "Typed-in team"


def test_preview_payloads_carry_the_check_without_a_league_id():
    snapshot = _snapshot("mfl", mfl_leagues.normalize_league(
        load("mfl/league.json"), load("mfl/rosters.json"), load("mfl/leagueStandings.json"), {}, 2025), MFL_KEY)
    check = mfl_leagues.preview_payload(snapshot)["settings_check"]
    assert "league_id" not in check and check["platform_label"] == "MFL" and check["needs"] == ["league_type", "points_per_catch", "te_bonus"]


# --------------------------------------------------------------------------- API


TOKENS = {"tok-a": "user-a", "tok-b": "user-b", "tok-free": "user-free"}
ENTITLEMENT = {"user-a": "pro", "user-b": "pro", "user-free": "free"}


@pytest.fixture
def world(monkeypatch):
    pytest.importorskip("httpx")
    from fastapi import Header, HTTPException
    from fastapi.testclient import TestClient

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    from services import mobile_api_service as svc

    settings: dict[str, dict] = {}
    saved: dict[str, list[dict]] = {}

    def owner(token):
        return TOKENS.get(token, "")

    def fake_user(authorization: str | None = Header(default=None)):
        token = (authorization or "").replace("Bearer ", "").strip()
        if token not in TOKENS:
            raise HTTPException(status_code=401, detail="Invalid or expired session.")
        return {"id": TOKENS[token], "email": f"{TOKENS[token]}@example.com", "_access_token": token}

    monkeypatch.setitem(svc.app.dependency_overrides, svc.require_user, fake_user)
    monkeypatch.setattr(svc, "_resolve_manual_login", lambda token: (TOKENS[token], token) if token in TOKENS else None)
    monkeypatch.setattr(
        svc, "_fetch_profile_fields",
        lambda config, user_id, token, *a, **k: {"entitlement": ENTITLEMENT.get(user_id, "free"), "sleeper_username": "", "status": "ok"},
    )

    def fetch_user_settings(config, access_token, *, user_id):
        return {"user_id": owner(access_token), "settings": copy.deepcopy(settings.get(owner(access_token), {}))}, ""

    def upsert_user_settings(config, access_token, payload):
        settings[owner(access_token)] = copy.deepcopy(payload["settings"])
        return True, ""

    monkeypatch.setattr(svc.account_store, "fetch_user_settings", fetch_user_settings)
    monkeypatch.setattr(svc.account_store, "upsert_user_settings", upsert_user_settings)
    monkeypatch.setattr(svc.account_store, "fetch_rows", lambda config, token, table, *, user_id, **k: ([dict(r) for r in saved.get(owner(token), [])], ""))
    monkeypatch.setattr(svc, "_fetch_saved_leagues_cached", lambda config, token, user_id, include_archived=False: ([dict(r) for r in saved.get(owner(token), [])], ""))
    monkeypatch.setattr(svc, "_forget_saved_leagues_cache", lambda user_id: None)
    monkeypatch.setattr(svc.free_tier_ledger, "release_league_claims", lambda user_id: None)

    def upsert_saved_league(config, token, payload):
        saved.setdefault(owner(token), []).append(dict(payload))
        return True, ""

    monkeypatch.setattr(svc.account_store, "upsert_saved_league", upsert_saved_league)
    monkeypatch.setattr(svc, "_start_league_warmup", lambda *a, **k: False)
    svc._LEAGUE_ANSWERS_MEMO.clear()
    svc.external_leagues.clear_snapshot_caches()
    snapshot = _snapshot("mfl", mfl_leagues.normalize_league(
        load("mfl/league.json"), load("mfl/rosters.json"), load("mfl/leagueStandings.json"), {}, 2025), MFL_KEY)
    mfl_leagues.store_snapshot(MFL_KEY, snapshot)
    client = TestClient(svc.app)

    def call(method, path, token="tok-a", **kwargs):
        return client.request(method, path, headers={"Authorization": f"Bearer {token}"}, **kwargs)

    yield SimpleNamespace(call=call, settings=settings, saved=saved, svc=svc, snapshot=snapshot)
    svc._LEAGUE_ANSWERS_MEMO.clear()
    svc.external_leagues.clear_snapshot_caches()


def path(key=MFL_KEY, suffix="/settings-check"):
    return f"/v1/leagues/{quote(key, safe='')}{suffix}"


def rows(response):
    return {r["key"]: r for r in response.json()["rows"]}


def test_get_reads_the_league_and_asks(world):
    response = world.call("GET", path())
    assert response.status_code == 200
    body = response.json()
    assert body["ask"] is True and body["needs"] == ["league_type", "points_per_catch", "te_bonus"]
    assert rows(response)["two_qbs"]["source"] == "read"


def test_post_saves_per_person_returns_the_fresh_body_and_clears_with_null(world):
    world.settings["user-a"] = {"keeper_round_penalty_by_league": {MFL_KEY: 2}, "league_type_override_by_league": {MFL_KEY: "guillotine"}}
    response = world.call("POST", path(), json={"answers": {"league_type": "redraft", "points_per_catch": 0.5}})
    assert response.status_code == 200 and response.json()["ask"] is False
    assert rows(response)["league_type"]["source"] == "you" and rows(response)["points_per_catch"]["value"] == 0.5
    stored = world.settings["user-a"]
    assert stored[lsc.STORE_KEY][MFL_KEY]["answers"] == {"league_type": "redraft", "points_per_catch": 0.5}
    assert stored["keeper_round_penalty_by_league"] == {MFL_KEY: 2} and stored["league_type_override_by_league"] == {MFL_KEY: "guillotine"}
    assert world.call("GET", path()).json() == response.json()
    assert world.call("GET", path(), "tok-b").json()["rows"][0]["source"] == "guess"  # nobody else's answers

    cleared = world.call("POST", path(), json={"answers": {"league_type": None, "points_per_catch": None}})
    assert cleared.status_code == 200 and cleared.json()["ask"] is False  # back to the guess, not asked again
    assert rows(cleared)["league_type"]["source"] == "guess"
    assert world.settings["user-a"][lsc.STORE_KEY][MFL_KEY] == {"answers": {}, "later": True}


def test_big_play_points_are_kept_apart_per_answers():
    from modules import live_big_plays

    plain = live_big_plays.state_key("900001", 3, ["1", "2"])
    with lsc.bound_answers({"900001": {"points_per_catch": 0}}):
        assert live_big_plays.state_key("900001", 3, ["1", "2"]) != plain
        assert live_big_plays.state_key("900002", 3, ["1", "2"]) == live_big_plays.state_key("900002", 3, ["2", "1"])
    assert live_big_plays.state_key("900001", 3, ["1", "2"]) == plain


def test_answers_for_many_people_are_read_in_pages(monkeypatch):
    from modules import supabase_http

    asked = []

    class Response:
        status_code = 200

        def __init__(self, ids):
            self._ids = ids

        def json(self):
            return [{"user_id": i, "settings": {lsc.STORE_KEY: {"1": {"answers": {"two_qbs": True}}}}} for i in self._ids]

    def get(url, headers=None, params=None, timeout=None):
        ids = params["user_id"][4:-1].split(",")
        asked.append(len(ids))
        return Response(ids)

    monkeypatch.setattr(supabase_http, "get", get)
    found = lsc.fetch_answers_for_users("https://db.example", {}, [f"u{i}" for i in range(250)])
    assert asked == [100, 100, 50] and len(found) == 250


def test_later_puts_the_question_off(world):
    response = world.call("POST", path(), json={"answers": {}, "later": True})
    assert response.json()["ask"] is False and response.json()["needs"] == ["league_type", "points_per_catch", "te_bonus"]
    assert world.call("GET", path()).json()["ask"] is False


@pytest.mark.parametrize(
    "body",
    [{"answers": {"league_type": "bestball"}}, {"answers": {"points_per_catch": 0.75}}, {"answers": {"two_qbs": "yes"}},
     {"answers": {"nope": 1}}, {"answers": {}, "later": "soon"}],
)
def test_post_refuses_bad_answers(world, body):
    assert world.call("POST", path(), json=body).status_code == 422
    assert world.settings == {}


def test_two_people_get_their_own_league_through_the_routes(world):
    world.call("POST", path(), "tok-a", json={"answers": {"league_type": "redraft", "two_qbs": True}})
    world.call("POST", path(), "tok-b", json={"answers": {"league_type": "keeper"}})
    for _ in range(2):  # interleaved, twice
        a = world.call("GET", path(suffix="")).json()
        b = world.call("GET", path(suffix=""), "tok-b").json()
        free = world.call("GET", path(suffix=""), "tok-free").json()
        assert (a["league"]["settings"]["type"], a["default_lens"]) == (0, "Non-Dynasty")
        assert (b["league"]["settings"]["type"], b["default_lens"]) == (1, "Dynasty")
        assert (free["league"]["settings"].get("type"), free["default_lens"]) == (None, "Dynasty")
        assert "SUPER_FLEX" in a["league"]["roster_positions"] and "SUPER_FLEX" not in b["league"]["roster_positions"]


def test_settings_without_answers_leave_the_league_payload_as_it_was(world):
    body = world.call("GET", path(suffix="")).json()
    assert body["league"] == world.snapshot["league"]  # same payload, no extra marker
    assert "settings_provenance" not in body["league"]


def test_a_free_account_follows_the_free_league_rule(world):
    world.saved["user-free"] = [{"league_id": "mfl:77:2025", "league_name": "another"}]
    locked = world.call("GET", path(), "tok-free")
    assert locked.status_code == 200 and locked.json()["reason"] == "free_league_cap" and "rows" not in locked.json()
    world.saved["user-free"] = [{"league_id": MFL_KEY, "league_name": "x"}]
    assert world.call("GET", path(), "tok-free").json()["ask"] is True


def test_a_typed_in_team_shows_its_rows_and_refuses_answers(world, monkeypatch):
    from modules import manual_leagues

    manual_key = "manual:0123456789abcdef"
    manual = {"platform": "manual", "league_id": manual_key, "settings": {"type": 0, "num_teams": 10}, "scoring_settings": {"rec": 1.0},
              "roster_positions": ["QB", "RB", "WR", "TE", "BN"], "total_rosters": 10}
    monkeypatch.setattr(sleeper, "get_league", lambda lid, *_a: manual if lid == manual_key else {})
    monkeypatch.setattr(world.svc, "_league_access_allowed", lambda user, league_id: True)
    response = world.call("GET", path(manual_key))
    assert response.status_code == 200 and response.json()["ask"] is False
    assert {r["source"] for r in response.json()["rows"]} == {"you"}
    assert world.call("POST", path(manual_key), json={"answers": {"two_qbs": True}}).status_code == 422
    assert manual_leagues.MANUAL_PLATFORM == "manual"


def test_import_preview_carries_the_check(world, monkeypatch):
    monkeypatch.setattr(mfl_leagues, "load_league_snapshot", lambda key: world.snapshot)
    response = world.call("POST", "/v1/import/preview", json={"platform": "mfl", "league_id": "10015", "season": 2025})
    check = response.json()["settings_check"]
    assert check["needs"] == ["league_type", "points_per_catch", "te_bonus"] and "league_id" not in check


def test_save_with_and_without_answers(world, monkeypatch):
    monkeypatch.setattr(world.svc.external_leagues, "mapping_blocks_import", lambda snapshot: False)
    roster_id = str(world.snapshot["rosters"][0]["roster_id"])
    plain = world.call("POST", "/v1/leagues/save", json={"league_id": MFL_KEY, "roster_id": roster_id})
    assert plain.status_code == 200 and plain.json()["ok"] is True and "settings_answers_saved" not in plain.json()
    assert lsc.STORE_KEY not in world.settings.get("user-a", {})
    answered = world.call(
        "POST", "/v1/leagues/save",
        json={"league_id": MFL_KEY, "roster_id": roster_id, "settings_answers": {"league_type": "redraft", "te_bonus": 0.5}}, token="tok-b",
    )
    assert answered.json()["ok"] is True and answered.json()["settings_answers_saved"] is True
    assert world.settings["user-b"][lsc.STORE_KEY][MFL_KEY]["answers"] == {"league_type": "redraft", "te_bonus": 0.5}
    bad = world.call("POST", "/v1/leagues/save", json={"league_id": MFL_KEY, "roster_id": roster_id, "settings_answers": {"league_type": "x"}})
    assert bad.status_code == 422


# --------------------------------------------------------------------------- sweeps


def test_trade_outcome_sweep_grades_each_person_on_their_own_answers(raw_leagues, monkeypatch):
    env = {"SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "srk"}

    def row(outcome_id, user):
        return {
            "id": outcome_id, "user_id": user, "league_id": "900001",
            "trade_summary": {"send": [{"name": "A", "position": "RB", "player_id": "1", "value_score": 1000.0}],
                              "receive": [{"name": "B", "position": "WR", "player_id": "2", "value_score": 1000.0}]},
            "outcome_recorded_at": "2027-01-15T12:00:00+00:00",
        }

    seen: list[tuple[str, bool]] = []

    def load_valued(lens, settings):
        seen.append((lens, bool(settings.get("te_premium"))))
        return pd.DataFrame({"player_id": ["1", "2"], "dynasty_score": [900.0, 1400.0], "value_score": [900.0, 1400.0]}), "dynasty_score"

    games = lambda pts: {"weekly": [{"week": 1, "fantasy_points_ppr": pts}, {"week": 2, "fantasy_points_ppr": pts}]}
    with patch.object(tor, "fetch_pending_trade_outcome_results", return_value=[row("o1", "user-a"), row("o2", "user-b"), row("o3", "user-a")]), \
         patch.object(lsc, "fetch_answers_for_users", return_value={"user-a": {"900001": ANSWERS_A}}), \
         patch.object(tor, "store_trade_outcome_result") as store, \
         patch("modules.season_clock.current_season", return_value=2027), \
         patch("modules.sleeper.get_season_player_stats", return_value={"1": games(2.0), "2": games(20.0)}), \
         patch.object(tor, "load_valued_players_for_result", side_effect=load_valued):
        stats = tor.run_trade_outcome_result_sweep(environ=env)
    assert stats["results_computed"] == 3 and not stats["errors"] and store.call_count == 3
    # user-a (redraft, TE premium) and user-b (what the provider says) are valued apart; user-a's two rows share one load.
    assert sorted(seen) == [("Dynasty", False), ("Non-Dynasty", True)] or sorted(seen) == [("Non-Dynasty", True), ("Dynasty", False)]


def test_trade_outcome_sweep_stops_when_answers_cannot_be_read(monkeypatch):
    env = {"SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "srk"}
    pending = [{"id": "o1", "user_id": "user-a", "league_id": "900001", "trade_summary": {}, "outcome_recorded_at": "2027-01-15T12:00:00+00:00"}]
    with patch.object(tor, "fetch_pending_trade_outcome_results", return_value=pending), \
         patch.object(lsc, "fetch_answers_for_users", return_value=None), \
         patch.object(tor, "store_trade_outcome_result") as store:
        stats = tor.run_trade_outcome_result_sweep(environ=env)
    assert stats["ok"] is False and stats["results_computed"] == 0 and not store.called


def test_push_sweep_read_collects_each_persons_answers_from_the_same_settings_read():
    from modules import push_triggers

    config = push_triggers.PushTriggerConfig(url="https://x.supabase.co", service_role_key="srk")
    response = Mock(status_code=200)
    response.json.return_value = [
        {"user_id": "user-a", "settings": {lsc.STORE_KEY: {"900001": {"answers": {"league_type": "redraft"}, "later": False}}}},
        {"user_id": "user-b", "settings": {}},
    ]
    with patch("modules.push_triggers.supabase_http.get", return_value=response):
        assert push_triggers.fetch_push_settings(config, ["user-a", "user-b"]) is not None
    assert push_triggers.answers_from_last_settings_read() == {"user-a": {"900001": {"league_type": "redraft"}}}


def test_a_request_resolves_the_answers_once_for_all_its_league_threads(monkeypatch):
    import threading
    import time
    from concurrent.futures import ThreadPoolExecutor

    from services import mobile_api_service as svc

    reads = []

    def slow(token, on_row=None):
        reads.append(threading.get_ident())
        time.sleep(0.05)
        on_row({"user_id": "u1", "settings": {}})
        return {"1": {"two_qbs": True}}

    monkeypatch.setattr(svc, "_answers_by_league_for_token", slow)
    lookup = svc._RequestLeagueAnswers("t")
    with ThreadPoolExecutor(8) as pool:
        assert list(pool.map(lookup, ["1"] * 8)) == [{"two_qbs": True}] * 8
    assert len(reads) == 1 and lookup.row == {"user_id": "u1", "settings": {}}
