"""Screens read the live injury overlay through the shared valued-player pool. No Supabase: fetch_live_rows is faked."""

from __future__ import annotations

import pandas as pd
import pytest

from modules import league_value_settings, live_injury, rankings


def _pool() -> pd.DataFrame:
    return pd.DataFrame(
        [
            {"player_id": "1", "position": "RB", "status": "Active", "injury_status": "", "dynasty_score": 1500},
            {"player_id": "2", "position": "WR", "status": "Active", "injury_status": "", "dynasty_score": 1400},
        ]
    )


@pytest.fixture(autouse=True)
def _clean(monkeypatch):
    live_injury.clear_overlay_cache()
    monkeypatch.setattr(league_value_settings, "_build_valued_players_frame_cached", lambda *a: _pool())
    monkeypatch.setattr(league_value_settings.swr_cache, "redis_swr_cache", lambda **kw: kw["compute"]())
    monkeypatch.setattr(league_value_settings, "_valued_players_inputs_fingerprint", lambda *a: "fp")
    yield
    live_injury.clear_overlay_cache()


def _frame():
    return league_value_settings.build_valued_players_frame_cached(league_id="L", lens="Dynasty", players_db_path="x.db")


def _ruled_out(frame, pid):
    row = frame[frame["player_id"] == pid].iloc[0]
    return rankings.is_ruled_out(str(row["status"]), str(row["injury_status"]))


def test_live_out_shows_as_ruled_out_on_the_shared_pool(monkeypatch):
    monkeypatch.setenv("LIVE_INJURY_TABLE", "1")
    monkeypatch.setattr(live_injury, "fetch_live_rows", lambda *a, **k: {"1": {"status": "Active", "injury_status": "Out"}})
    frame = _frame()
    assert _ruled_out(frame, "1") is True
    assert _ruled_out(frame, "2") is False
    assert list(frame["dynasty_score"]) == [1500, 1400]  # valuation untouched


def test_unreachable_table_matches_players_db(monkeypatch):
    monkeypatch.setenv("LIVE_INJURY_TABLE", "1")
    monkeypatch.setattr(live_injury, "fetch_live_rows", lambda *a, **k: None)
    pd.testing.assert_frame_equal(_frame()[_pool().columns], _pool())


def test_flag_off_is_unchanged(monkeypatch):
    monkeypatch.delenv("LIVE_INJURY_TABLE", raising=False)
    monkeypatch.setattr(live_injury, "fetch_live_rows", lambda *a, **k: pytest.fail("must not read"))
    pd.testing.assert_frame_equal(_frame()[_pool().columns], _pool())


def test_unreachable_table_is_not_refetched_every_request(monkeypatch):
    monkeypatch.setenv("LIVE_INJURY_TABLE", "1")
    calls = []
    monkeypatch.setattr(live_injury, "fetch_live_rows", lambda *a, **k: calls.append(k) or None)
    for _ in range(5):
        _frame()
    assert len(calls) == 1
    assert calls[0]["timeout"] == live_injury.OVERLAY_FETCH_TIMEOUT
