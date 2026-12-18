"""Injury history from FantasyDesk's own status snapshots (IR players the official reports drop). Fixtures only."""

from __future__ import annotations

from pathlib import Path

from modules import injury_history as ih
from modules import nflverse_injury_reports as reports
from modules import player_injury_record as pir

ACHANE = "9226"
IR = {"status": "Inactive", "injury_status": "IR", "injury_body_part": "Knee"}


def _snap(week, pid, injury_status, body="Knee - ACL", status="Inactive", key=None, at=None):
    return {
        "snapshot_key": key or f"k{week}", "captured_at": at or f"2026-11-{week:02d}T12:00:00Z", "season": "2026", "week": str(week),
        "player_id": pid, "team": "MIA", "position": "RB", "status": status, "injury_status": injury_status,
        "body_part": body, "practice": "", "practice_desc": "", "source": "sleeper_snapshot",
    }


def _write(root: Path, weeks, rows):
    ih.append_rows(ih.snapshots_path(root, 2026), rows, ih.SNAPSHOT_COLUMNS)
    ih.append_rows(
        ih.index_path(root),
        [{"snapshot_key": f"k{w}", "captured_at": "x", "season": "2026", "week": str(w), "tracked_players": "1", "rows": "1"} for w in weeks],
        ih.INDEX_COLUMNS,
    )


def _record(root, pid=ACHANE, directory=IR, through=14):
    return pir.build_injury_record(pid, directory, root=root, current_season=2026, through_week=through)


def test_achane_like_ir_player_reports_weeks_10_to_14(tmp_path):
    _write(tmp_path, range(10, 15), [_snap(w, ACHANE, "IR") for w in range(10, 15)] + [_snap(10, "1", "Questionable", "Back", "Active")])
    rec = _record(tmp_path)
    assert rec["current_season_tracked"] is True
    assert rec["seasons"][0]["season"] == 2026 and rec["seasons"][0]["games_missed"] == 5
    assert rec["seasons"][0]["stints"][0]["start_week"] == 10 and rec["seasons"][0]["stints"][0]["end_week"] == 14
    assert rec["seasons"][0]["stints"][0]["injury"] == "Knee - ACL"
    snap = rec["current_season_snapshots"]
    assert [w["week"] for w in snap["missed_weeks"]] == [10, 11, 12, 13, 14]
    assert snap["covered_weeks"] == [10, 11, 12, 13, 14] and snap["unknown_weeks"] == list(range(1, 10))
    assert snap["expected_return"] is None
    assert rec["career_games_missed"] == 5


def test_gap_weeks_are_unknown_not_healthy(tmp_path):
    # Snapshots exist for weeks 10, 11 and 13 only; week 12 was never captured.
    _write(tmp_path, [10, 11, 13], [_snap(w, ACHANE, "IR") for w in (10, 11, 13)])
    snap = _record(tmp_path, through=13)["current_season_snapshots"]
    assert 12 in snap["unknown_weeks"] and 12 not in snap["covered_weeks"]
    assert [w["week"] for w in snap["missed_weeks"]] == [10, 11, 13]


def test_captured_week_without_the_player_is_healthy(tmp_path):
    _write(tmp_path, [10, 11, 12], [_snap(10, ACHANE, "IR"), _snap(11, "1", "Out", "Back"), _snap(12, ACHANE, "IR")])
    snap = _record(tmp_path, through=12)["current_season_snapshots"]
    assert [w["week"] for w in snap["missed_weeks"]] == [10, 12] and 11 in snap["covered_weeks"]


def test_questionable_never_counts_and_latest_snapshot_in_week_wins(tmp_path):
    rows = [
        _snap(10, "5", "Questionable", "Hamstring", "Active"),
        _snap(11, "5", "Doubtful", "Hamstring", "Active", key="k11a", at="2026-11-17T12:00:00Z"),
        _snap(11, "5", "Questionable", "Hamstring", "Active", key="k11b", at="2026-11-20T12:00:00Z"),
        _snap(12, "5", "Doubtful", "Hamstring", "Active"),
    ]
    _write(tmp_path, [10, 11, 12], rows)
    snap = _record(tmp_path, "5", {"injury_status": "Doubtful"}, through=12)["current_season_snapshots"]
    assert [(w["week"], w["status"]) for w in snap["missed_weeks"]] == [(12, "Doubtful")]


def test_healthy_player_has_no_missed_weeks_and_is_tracked(tmp_path):
    _write(tmp_path, [10, 11], [_snap(10, ACHANE, "IR"), _snap(11, ACHANE, "IR")])
    rec = _record(tmp_path, "777", {})
    assert rec["current_season_tracked"] is True and rec["seasons"] == []
    assert rec["current_season_snapshots"]["games_missed"] == 0


def test_ir_player_absent_from_snapshots_stays_untracked(tmp_path):
    _write(tmp_path, [10], [_snap(10, "1", "Out", "Back")])
    assert _record(tmp_path, "42")["current_season_tracked"] is False


def test_no_double_count_when_nflverse_and_snapshot_both_list_a_week(tmp_path):
    path = reports.report_path(tmp_path, 2026)
    path.parent.mkdir(parents=True, exist_ok=True)
    nfl = {
        "season": "2026", "season_type": "REG", "week": "11", "team": "MIA", "gsis_id": "g1", "sleeper_id": ACHANE, "position": "RB",
        "full_name": "X", "report_status": "Out", "report_primary_injury": "Knee", "report_secondary_injury": "",
        "practice_status": "", "practice_primary_injury": "", "practice_secondary_injury": "", "date_modified": "",
    }
    path.write_bytes(reports.serialize([nfl]))
    _write(tmp_path, range(10, 13), [_snap(w, ACHANE, "IR") for w in range(10, 13)])
    rec = _record(tmp_path, through=12)
    assert rec["seasons"][0]["games_missed"] == 3 and rec["career_games_missed"] == 3
    wk11 = [w for w in rec["current_season_snapshots"]["missed_weeks"] if w["week"] == 11][0]
    assert wk11["source"] == "nflverse+snapshot" and wk11["body_part"] == "Knee"


def test_week_in_progress_is_excluded(tmp_path):
    _write(tmp_path, [10, 11], [_snap(10, ACHANE, "IR"), _snap(11, ACHANE, "IR")])
    assert _record(tmp_path, through=10)["seasons"][0]["games_missed"] == 1


def test_id_mapping_uses_sleeper_id_not_gsis(tmp_path):
    _write(tmp_path, [10], [_snap(10, ACHANE, "IR")])
    rec = _record(tmp_path, "00-0039", {**IR, "gsis_id": ACHANE})
    assert rec["current_season_snapshots"]["games_missed"] == 0 and rec["current_season_tracked"] is False


def test_no_snapshot_file_leaves_response_unchanged(tmp_path):
    rec = _record(tmp_path)
    assert "current_season_snapshots" not in rec and rec["current_season_tracked"] is False and rec["method"] == pir.METHOD_NOTE
