from __future__ import annotations

import gzip
import pytest

from modules import nflverse_injury_reports as nir

HEADER = "season,season_type,game_type,team,week,gsis_id,position,full_name,first_name,last_name,report_primary_injury,report_secondary_injury,report_status,practice_primary_injury,practice_secondary_injury,practice_status\n"


def _csv(n=3, season=2025):
    rows = [f"{season},REG,REG,KC,{w},00-000000{w},WR,Name {w},A,B,Knee,,Out,Knee,,Did Not Participate In Practice\n" for w in range(1, n + 1)]
    rows.append(f"{season - 1},REG,REG,KC,1,00-0000099,WR,Old,A,B,,,,,,\n")  # other season dropped
    return HEADER + "".join(rows)


def test_parse_filters_season_sorts_and_maps_sleeper_ids():
    rows = nir.parse_reports(_csv(3), 2025, sleeper_id_for_gsis=lambda g, *a: "S" + g[-1] if g.endswith("1") else None)
    assert [r["week"] for r in rows] == ["1", "2", "3"]
    assert rows[0]["sleeper_id"] == "S1" and rows[1]["sleeper_id"] == ""
    assert rows[0]["practice_status"].startswith("Did Not")


def test_parse_rejects_missing_columns():
    with pytest.raises(nir.InjuryReportError):
        nir.parse_reports("season,week\n2025,1\n", 2025)


def test_serialize_is_deterministic_gzip():
    rows = nir.parse_reports(_csv(3), 2025)
    a, b = nir.serialize(rows), nir.serialize(rows)
    assert a == b
    assert gzip.decompress(a).decode().startswith("season,season_type")


def test_seasons_to_sync_backfills_missing_then_current(tmp_path):
    assert nir.seasons_to_sync(tmp_path, 2024) == [2021, 2022, 2023, 2024]
    nir.report_path(tmp_path, 2022).parent.mkdir(parents=True)
    nir.report_path(tmp_path, 2022).write_bytes(b"x")
    assert nir.seasons_to_sync(tmp_path, 2024) == [2021, 2023, 2024]


def test_sync_season_writes_once_then_noop(tmp_path):
    fetch = lambda s: _csv(3, s)
    r1 = nir.sync_season(tmp_path, 2026, current_season=2026, fetch=fetch)
    assert r1["changed"] and r1["rows"] == 3
    r2 = nir.sync_season(tmp_path, 2026, current_season=2026, fetch=fetch)
    assert not r2["changed"]


def test_sync_season_dry_run_writes_nothing(tmp_path):
    r = nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: _csv(3, s), dry_run=True)
    assert r["changed"] and not nir.report_path(tmp_path, 2026).exists()


def test_unpublished_current_is_quiet_but_past_is_an_error(tmp_path):
    def missing(s):
        raise nir.NotPublished("404")

    assert nir.sync_season(tmp_path, 2026, current_season=2026, fetch=missing)["status"] == "not_published_yet"
    with pytest.raises(nir.NotPublished):
        nir.sync_season(tmp_path, 2022, current_season=2026, fetch=missing)


def test_completed_season_too_small_and_shrink_guard(tmp_path):
    with pytest.raises(nir.InjuryReportError):
        nir.sync_season(tmp_path, 2022, current_season=2026, fetch=lambda s: _csv(3, s))
    nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: _csv(10, s))
    with pytest.raises(nir.InjuryReportError):
        nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: _csv(2, s))


# --- first-seen log + check status ------------------------------------------

from datetime import datetime, timezone  # noqa: E402

T1 = datetime(2026, 12, 4, 14, 0, tzinfo=timezone.utc)
T2 = datetime(2026, 12, 5, 14, 0, tzinfo=timezone.utc)


def _read(tmp_path, season=2026):
    return {(r["week"], r["gsis_id"], r["report_status"]): r["first_seen_at"] for r in nir.read_existing(nir.report_path(tmp_path, season))}


def test_first_download_is_unknown_then_new_rows_are_stamped_and_old_ones_keep_their_stamp(tmp_path):
    r1 = nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: _csv(2, s), now=T1)
    assert r1["new_rows"] == 0 and set(_read(tmp_path).values()) == {""}  # cannot know when these appeared
    r2 = nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: _csv(3, s), now=T2)
    assert r2["new_rows"] == 1 and r2["latest_week"] == 3
    seen = _read(tmp_path)
    assert seen[("3", "00-0000003", "Out")] == "2026-12-05T14:00:00Z"
    assert seen[("1", "00-0000001", "Out")] == "" and seen[("2", "00-0000002", "Out")] == ""
    r3 = nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: _csv(3, s), now=datetime(2026, 12, 9, tzinfo=timezone.utc))
    assert r3["new_rows"] == 0 and not r3["changed"]
    assert _read(tmp_path)[("3", "00-0000003", "Out")] == "2026-12-05T14:00:00Z"  # first sighting is never overwritten


def test_changed_designation_is_a_new_observation(tmp_path):
    nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: _csv(1, s), now=T1)
    changed = _csv(1, 2026).replace(",Out,", ",Questionable,")
    r = nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: changed, now=T2)
    assert r["new_rows"] == 1
    assert _read(tmp_path) == {("1", "00-0000001", "Questionable"): "2026-12-05T14:00:00Z"}


def test_old_format_file_without_first_seen_column_is_upgraded_without_inventing_times(tmp_path):
    rows = nir.parse_reports(_csv(2, 2026), 2026)
    path = nir.report_path(tmp_path, 2026)
    path.parent.mkdir(parents=True)
    import csv, io
    buf = io.StringIO()
    cols = [c for c in nir.OUTPUT_COLUMNS if c != "first_seen_at"]
    w = csv.DictWriter(buf, fieldnames=cols, lineterminator="\n")
    w.writeheader()
    for r in rows:
        w.writerow({c: r[c] for c in cols})
    path.write_bytes(gzip.compress(buf.getvalue().encode()))
    r = nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: _csv(3, s), now=T1)
    # even the genuinely new week-3 row stays unknown: the old file may be days behind upstream
    assert r["new_rows"] == 0 and set(_read(tmp_path).values()) == {""}


def test_long_gap_since_last_check_blocks_stamping_new_rows(tmp_path):
    nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: _csv(1, s), now=T1)
    nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: _csv(2, s), now=T2, stamp_new_rows=False)
    assert _read(tmp_path)[("2", "00-0000002", "Out")] == ""
    nir.update_status(tmp_path, [{"season": 2026, "status": "ok"}], current_season=2026, now=T1)
    assert nir.check_gap_ok(tmp_path, datetime(2026, 12, 5, 0, 0, tzinfo=timezone.utc)) is True
    assert nir.check_gap_ok(tmp_path, datetime(2026, 12, 8, 0, 0, tzinfo=timezone.utc)) is False
    assert nir.check_gap_ok(tmp_path / "none", T2) is False


def test_status_records_check_time_and_last_new_rows(tmp_path):
    res = [nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: _csv(2, s), now=T1)]
    nir.update_status(tmp_path, res, current_season=2026, now=T1)
    res = [nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: _csv(3, s), now=T2)]
    nir.update_status(tmp_path, res, current_season=2026, now=T2)
    res = [nir.sync_season(tmp_path, 2026, current_season=2026, fetch=lambda s: _csv(3, s), now=datetime(2026, 12, 6, tzinfo=timezone.utc))]
    nir.update_status(tmp_path, res, current_season=2026, now=datetime(2026, 12, 6, tzinfo=timezone.utc))
    status = nir.read_status(nir.status_path(tmp_path))
    assert status["checked_at"] == "2026-12-06T00:00:00Z"
    assert status["last_new_rows_at"] == "2026-12-05T14:00:00Z" and status["latest_week_loaded"] == 3
    assert "not an NFL publish time" in status["meaning"]
    assert nir.update_status(tmp_path, [], current_season=2026, now=T1) is None
