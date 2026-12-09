"""modules.sleeper._load_cached_season_stats: the never-fetching read behind cached_season_player_weekly.

`/matchup` is never response-cached (it is live) and called this reader about a dozen times per request, re-parsing the
5 MB season aggregate each time (about 33 ms apiece, most of Today's hero read). The parsed aggregate is now memoised
by (path, mtime_ns, size). These tests pin: one parse per real file change, invalidation when the file changes, callers
cannot edit the shared object, and the in-memory fallback is still used when there is no file.
"""

from __future__ import annotations

import json
import os
from unittest.mock import patch

import pytest

from modules import sleeper


@pytest.fixture(autouse=True)
def _reset_parse_memo():
    sleeper._SEASON_STATS_PARSE_MEMO.clear()
    yield
    sleeper._SEASON_STATS_PARSE_MEMO.clear()


def _write(path, weekly):
    path.write_text(json.dumps({"p1": {"weekly": weekly}}), encoding="utf-8")


def test_parses_once_per_file_version(tmp_path):
    path = tmp_path / "stats.json"
    _write(path, [{"week": 1, "fantasy_points_ppr": 10.0}])
    real_load = json.load
    with patch.object(sleeper.json, "load", side_effect=real_load) as load:
        first = sleeper._load_cached_season_stats(str(path))
        second = sleeper._load_cached_season_stats(str(path))
        third = sleeper._load_cached_season_stats(str(path))
    assert load.call_count == 1
    assert first == second == third == {"p1": {"weekly": [{"week": 1, "fantasy_points_ppr": 10.0}]}}


def test_reparses_when_the_file_changes(tmp_path):
    path = tmp_path / "stats.json"
    _write(path, [{"week": 1, "fantasy_points_ppr": 10.0}])
    assert sleeper._load_cached_season_stats(str(path))["p1"]["weekly"][0]["fantasy_points_ppr"] == 10.0
    _write(path, [{"week": 1, "fantasy_points_ppr": 99.0}, {"week": 2, "fantasy_points_ppr": 1.0}])
    stat = os.stat(path)
    os.utime(path, ns=(stat.st_atime_ns, stat.st_mtime_ns + 5_000_000))  # a distinct mtime even on a coarse clock
    fresh = sleeper._load_cached_season_stats(str(path))
    assert [row["fantasy_points_ppr"] for row in fresh["p1"]["weekly"]] == [99.0, 1.0]


def test_callers_cannot_edit_the_shared_aggregate(monkeypatch, tmp_path):
    path = tmp_path / "stats_{season}.json"
    monkeypatch.setattr(sleeper, "PLAYER_STATS_CACHE_TEMPLATE", str(path))
    _write(tmp_path / "stats_2026.json", [{"week": 1, "fantasy_points_ppr": 10.0}])
    rows = sleeper.cached_season_player_weekly("p1", 2026)
    rows[0]["fantasy_points_ppr"] = -1
    rows[0]["injected"] = True
    rows.append({"week": 99})
    again = sleeper.cached_season_player_weekly("p1", 2026)
    assert again == [{"week": 1, "fantasy_points_ppr": 10.0}]
    weekly_map = sleeper._weekly_map_from_aggregate(sleeper._load_cached_season_stats(str(tmp_path / "stats_2026.json")))
    weekly_map["p1"][0]["injected"] = True
    assert "injected" not in sleeper._load_cached_season_stats(str(tmp_path / "stats_2026.json"))["p1"]["weekly"][0]


def test_unreadable_file_falls_back_like_before(tmp_path):
    path = tmp_path / "stats.json"
    path.write_text("{not json", encoding="utf-8")
    with patch.object(sleeper, "_season_stats_fallback_peek", return_value=(0.0, {"p1": {"weekly": []}})):
        assert sleeper._load_cached_season_stats(str(path)) == {"p1": {"weekly": []}}
    with patch.object(sleeper, "_season_stats_fallback_peek", return_value=None):
        assert sleeper._load_cached_season_stats(str(tmp_path / "missing.json")) is None
