"""Platform id -> Sleeper id crosswalks (modules.espn_player_crosswalk). No network."""

from __future__ import annotations

import pytest

from modules import espn_player_crosswalk as crosswalk
from modules import player_id_map as M

def _use_map(monkeypatch, rows):
    monkeypatch.setattr(M, "read_map", lambda p=None: {r["sleeper_id"]: r for r in rows})


def _row(sid, **ids):
    return {"sleeper_id": sid, "name": f"P{sid}", "team": "AAA", "position": "WR", **ids}


def test_espn_crosswalk_merges_map_and_live_dump_and_drops_conflicts(monkeypatch):
    _use_map(monkeypatch, [_row("9226", espn_id="4429160"), _row("9493", espn_id="4426515")])
    sleeper_players = {
        "4881": {"full_name": "Lamar Jackson", "espn_id": 3916387},
        "9226": {"full_name": "De'Von Achane", "espn_id": None},
        # the live dump disagrees with the map for 4426515: dropped, caller name-matches
        "1111": {"full_name": "Wrong Row", "espn_id": "4426515"},
    }
    assert crosswalk.load_espn_crosswalk(sleeper_players) == {"3916387": "4881", "4429160": "9226"}


def test_missing_map_is_fail_neutral(monkeypatch):
    _use_map(monkeypatch, [])  # absent/unreadable map -> no rows
    assert crosswalk.load_espn_crosswalk({"4881": {"espn_id": "3916387"}}) == {"3916387": "4881"}
    assert crosswalk.load_platform_crosswalk("yahoo_id") == {}


def test_yahoo_crosswalk_comes_from_the_map(monkeypatch):
    _use_map(monkeypatch, [_row("1", yahoo_id="31000"), _row("2", yahoo_id="31001"), _row("3")])
    assert crosswalk.load_platform_crosswalk("yahoo_id") == {"31000": "1", "31001": "2"}


def test_build_crosswalk_drops_ids_claimed_by_two_sleeper_ids():
    assert crosswalk.build_crosswalk([("999", "700")], [("999", "701"), ("5", "6")]) == {"5": "6"}


@pytest.mark.parametrize("field", ["mfl_id", "fleaflicker_id", "fantasypros_id"])
def test_ids_our_sources_do_not_carry_give_no_crosswalk(field):
    assert crosswalk.load_platform_crosswalk(field) == {}
