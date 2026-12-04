"""Evidence gaps in the ad API: workload evidence, real freshness timestamps, canonical identity
reasons and depth-chart snapshot observation times. Synthetic fixtures only; no network."""

from __future__ import annotations

import json
import sqlite3
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pandas as pd
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import external_ad_fixtures as F  # noqa: E402

from modules import depth_chart_history, external_ad_api as A, external_ad_evidence as EV, external_ad_workload as WL, player_rating_history as PRH  # noqa: E402

NOW = F.NOW
POOL = WL.ppg_pool(list(F.STAT_ROWS.values()))


def _wl(pid, table_as_of=F.TABLE_AS_OF, rows=None):
    rows = rows or F.STAT_ROWS
    return WL.build_workload_evidence(rows.get(pid), pool=WL.ppg_pool(list(rows.values())), table_as_of=table_as_of, now=NOW)


def _by_label(block):
    return {r["label"]: r for r in block["evidence"]}


# --- 1. workload evidence ----------------------------------------------------


def test_workload_full_row_has_source_and_as_of_on_every_row():
    block = _wl("101")
    assert block["status"] == "partial"  # usage shares are not stored anywhere
    for row in block["evidence"]:
        assert row["source"] and row["as_of"] == "2026-12-08T06:30:00+00:00"
        assert (row["value"] is None) == bool(row["unavailable_reason"])
    rows = _by_label(block)
    assert rows["season PPR points per game"]["value"] == {"ppg": 9.4, "games_played": 11, "season": 2026}
    assert rows["season offensive snap share"]["value"] == 0.62
    assert rows["season targets"]["value"] == {"total": 70, "per_game": 6.36, "games_played": 11}
    assert rows["last-4 usage trend"]["value"]["trend_vs_baseline"] == 0.333
    assert rows["usage shares (target / rush / opportunity / route participation)"]["unavailable_reason"] == "share_fields_not_stored_in_players_table"


def test_workload_ppg_rank_is_computed_from_stored_pool_only():
    # WR pool with >=4 games: 100 (15.2), 101 (9.4); 102 has 2 games and no ppg and is excluded
    assert _by_label(_wl("100"))["WR PPG rank (stored season)"]["value"]["rank"] == 1
    assert _by_label(_wl("101"))["WR PPG rank (stored season)"]["value"]["rank"] == 2
    assert _by_label(_wl("101"))["WR PPG rank (stored season)"]["value"]["of"] == 2


def test_workload_missing_fields_are_null_with_reason_never_zero():
    rows = _by_label(_wl("102"))
    assert rows["season PPR points per game"]["value"] is None and rows["season PPR points per game"]["unavailable_reason"] == "ppg_not_stored_for_player"
    assert rows["WR PPG rank (stored season)"]["value"] is None
    assert rows["season offensive snap share"]["value"] is None and rows["season targets"]["value"] is None
    assert _wl("102")["status"] == "unavailable" and _wl("102")["unavailable_reason"] == "no_workload_or_production_fields_stored_for_player"


def test_workload_short_sample_ranks_and_trends_are_withheld():
    rows = _by_label(_wl("104"))
    assert rows["last-4 usage trend"]["value"] is None and rows["last-4 usage trend"]["unavailable_reason"] == "fewer_than_4_usable_games"
    rec = dict(F.STAT_ROWS["103"], games_played=3)
    assert _by_label(_wl("103", rows={"103": rec}))["RB PPG rank (stored season)"]["unavailable_reason"] == "fewer_than_4_games_played"


def test_workload_position_specific_rows():
    rb = _by_label(_wl("103"))
    assert "season carries" in rb and "season targets" in rb and "season pass attempts" not in rb
    assert rb["season carries"]["value"]["total"] == 180
    qb = _by_label(_wl("x", rows={"x": {"player_id": "x", "position": "QB", "team": "A", "stats_season": 2026, "games_played": 10, "ppg": 18.0, "pass_attempts": 300}}))
    assert qb["season pass attempts"]["value"]["total"] == 300 and "season targets" not in qb


def test_workload_unknown_player_and_unloaded_source():
    block = WL.build_workload_evidence(None, pool=POOL, table_as_of=F.TABLE_AS_OF, now=NOW)
    assert block["status"] == "unavailable" and block["unavailable_reason"] == "player_not_in_players_table" and block["evidence"] == []
    assert A.WL_NOT_LOADED(NOW)["unavailable_reason"] == "workload_source_not_loaded"


def test_workload_stale_table_is_flagged_with_reason_and_threshold():
    block = _wl("101", table_as_of=NOW - timedelta(hours=50))
    assert block["stale"] is True and block["stale_after_hours"] == 36.0
    assert "50.0h_old_older_than_36h" in block["stale_reason"]
    assert _wl("101", table_as_of=None)["stale"] is None and _wl("101", table_as_of=None)["as_of"] is None  # nothing manufactured
    assert all(r["as_of"] is None for r in _wl("101", table_as_of=None)["evidence"])


def test_value_changes_items_carry_workload_evidence(monkeypatch):
    items = A.build_value_changes(
        F.LATEST_RATINGS, F.BASELINE_RATINGS, F.BOARD, latest_date="2026-12-07", baseline_date="2026-11-30", now=NOW,
        workload=A.WorkloadSource(F.STAT_ROWS, POOL, F.TABLE_AS_OF),
    )
    assert items and all(i["workload_evidence"]["status"] in ("ok", "partial") for i in items)
    legacy = A.build_value_changes(F.LATEST_RATINGS, F.BASELINE_RATINGS, F.BOARD, latest_date="2026-12-07", baseline_date="2026-11-30", now=NOW)
    assert all(i["workload_evidence"]["unavailable_reason"] == "workload_source_not_loaded" for i in legacy)
    # existing fields unchanged and still first
    assert [k for k in items[0]][:12] == ["id", "kind", "timestamp", "headline", "evidence", "methodology", "confidence", "freshness", "relevance", "unavailable_reason", "direction", "player"]


def test_load_workload_reads_stored_columns_read_only(tmp_path):
    db = tmp_path / "p.db"
    with sqlite3.connect(db) as con:
        con.execute("create table players (player_id text, position text, team text, stats_season real, games_played real, ppg real, snap_share real)")
        con.execute("insert into players values ('1','WR','AAA',2026,10,12.5,0.7)")
        con.execute("insert into players values ('2','K','AAA',2026,10,5,0.1)")
    before = db.read_bytes()
    src = A.load_workload(str(db))
    assert set(src.rows) == {"1"} and src.rows["1"]["ppg"] == 12.5 and src.table_as_of is not None
    assert db.read_bytes() == before
    assert A.load_workload(str(tmp_path / "missing.db")) is None
    block = WL.build_workload_evidence(src.rows["1"], pool=src.pool, table_as_of=src.table_as_of, now=datetime.now(timezone.utc))
    assert _by_label(block)["season offensive snap share"]["value"] == 0.7
    assert _by_label(block)["season targets"]["unavailable_reason"] == "targets_not_stored_for_player"


# --- 2. freshness --------------------------------------------------------------


def test_freshness_uses_stored_computed_at_not_midnight():
    f = A.value_change_freshness("2026-12-07", F.RATINGS_COMPUTED_AT, F.BOARD_AS_OF, A.WorkloadSource({}, {}, F.TABLE_AS_OF), NOW)
    assert f["data_as_of"] == "2026-12-07T07:03:41+00:00" and f["as_of_kind"] == "snapshot_computed_at" and f["stale"] is False
    assert [c["name"] for c in f["components"]] == ["rating_snapshot", "value_board", "workload_stats"]


def test_freshness_stale_snapshot_says_why_and_threshold():
    later = NOW + timedelta(hours=10)
    f = A.value_change_freshness("2026-12-07", F.RATINGS_COMPUTED_AT, F.BOARD_AS_OF, None, later)
    assert f["stale"] is True and f["stale_after_hours"] == 36.0 and f["stale_reason"].startswith("rating_snapshot_41.9h_old")
    assert f["components"][2]["as_of"] is None and f["components"][2]["unavailable_reason"] == "timestamp_not_available"


def test_freshness_without_stored_timestamp_is_labelled_date_granular_never_exact():
    f = A.value_change_freshness("2026-12-07", None, None, None, NOW)
    assert f["as_of_kind"] == "snapshot_date_start_of_day_utc" and f["data_as_of"] == "2026-12-07T00:00:00+00:00"
    assert f["components"][1]["as_of"] is None and f["components"][1]["stale"] is None
    bad = A.value_change_freshness("2026-12-07", "not-a-date", None, None, NOW)
    assert bad["as_of_kind"] == "snapshot_date_start_of_day_utc"


def test_fetch_snapshot_computed_at_reads_store_value(monkeypatch):
    seen = {}

    def fake(config, params):
        seen.update(params)
        return [{"computed_at": "2026-12-07T07:03:41+00:00"}]

    monkeypatch.setattr(PRH, "_get_rows", fake)
    assert PRH.fetch_snapshot_computed_at(object(), "2026-12-07") == "2026-12-07T07:03:41+00:00"
    assert seen["snapshot_date"] == "eq.2026-12-07" and seen["order"] == "computed_at.desc"
    monkeypatch.setattr(PRH, "_get_rows", lambda c, p: None)
    assert PRH.fetch_snapshot_computed_at(object(), "2026-12-07") is None


def test_endpoint_wires_computed_at_board_and_workload(monkeypatch):
    monkeypatch.setattr(A, "load_board", lambda db, fmt: (F.BOARD, F.BOARD_AS_OF))
    monkeypatch.setattr(A, "load_rating_snapshots", lambda days: {"latest": F.LATEST_RATINGS, "baseline": F.BASELINE_RATINGS, "latest_date": "2026-12-07",
                                                                  "baseline_date": "2026-11-30", "latest_computed_at": F.RATINGS_COMPUTED_AT})
    monkeypatch.setattr(A, "load_workload", lambda db: A.WorkloadSource(F.STAT_ROWS, POOL, F.TABLE_AS_OF))
    out = A.endpoint_value_changes(db_path="x", fmt="superflex", days=7, limit=5, now=NOW)
    assert out["items"] and all(i["freshness"]["as_of_kind"] == "snapshot_computed_at" and i["workload_evidence"]["as_of"] for i in out["items"])


# --- 3. identity ---------------------------------------------------------------


def _resolver(dump=None, rows=None, reason=None):
    return EV.IdentityResolver(dump or {}, rows or {}, id_map_unavailable_reason=reason)


def test_canonical_identity_mapped_player():
    c = _resolver(F.ID_DUMP, F.ID_MAP_ROWS).resolve("100")["canonical"]
    assert c["id"] == "00-0034001" and c["status"] == "mapped" and c["unavailable_reason"] is None and c["fallback_join_key"] is None


def test_canonical_identity_unmapped_gives_exact_reason_and_sleeper_fallback():
    c = _resolver(F.ID_DUMP, F.ID_MAP_ROWS).resolve("101")["canonical"]
    assert c["id"] is None and c["status"] == "unmapped"
    assert c["unavailable_reason"] == "player_id_map:no_id_in_sources" and "nflverse" in c["unavailable_detail"]
    assert c["fallback_join_key"] == {"namespace": "sleeper", "id": "101"}


def test_canonical_identity_conflict_is_nulled_not_picked():
    rows = {"9": {"sleeper_id": "9", "gsis_id": "", "null_reasons": "gsis_id=linked_records_disagree"}}
    c = _resolver({"9": {"player_id": "9"}}, rows).resolve("9")["canonical"]
    assert c["id"] is None and c["unavailable_reason"] == "player_id_map:linked_records_disagree" and "disagree" in c["unavailable_detail"]
    clash = _resolver({"1": {"player_id": "1", "gsis_id": "00-0000001"}, "2": {"player_id": "2", "gsis_id": "00-0000001"}})
    assert clash.resolve("1")["canonical"]["unavailable_reason"] == "id_shared_by_multiple_players"
    disagree = _resolver({"3": {"player_id": "3", "gsis_id": "00-0000003"}}, {"3": {"sleeper_id": "3", "gsis_id": "00-0000004"}}).resolve("3")["canonical"]
    assert disagree["id"] is None and disagree["unavailable_reason"] == "sources_disagree"


def test_canonical_identity_unknown_player_and_missing_id():
    assert _resolver().resolve("77")["canonical"]["unavailable_reason"] == "player_not_in_crosswalk_sources"
    c = _resolver().resolve(None)["canonical"]
    assert c["status"] == "unmapped" and c["fallback_join_key"] is None


def test_existing_identity_keys_unchanged_and_canonical_is_last():
    ident = _resolver(F.ID_DUMP, F.ID_MAP_ROWS).resolve("100", name="Alex Hurt", team="AAA", position="WR")
    assert list(ident)[:8] == ["player_id", "id_namespace", "name", "team", "position", "ids", "id_sources", "ids_unavailable_reasons"]
    assert list(ident)[-1] == "canonical"


# --- 4. depth chart snapshots --------------------------------------------------


def _depth(meta, now=NOW):
    return A.build_depth_chart_changes(F.DEPTH_SNAPSHOTS, F.BOARD, now=now, snapshot_meta=meta)


def test_depth_items_expose_real_observation_time_and_are_publishable_when_fresh():
    item = _depth(F.DEPTH_META)[0]
    f = item["freshness"]
    assert f["data_as_of"] == "2026-12-08T06:30:00+00:00" and f["age_hours"] == 8.5 and f["stale"] is False
    assert f["snapshot_weeks"] == ["2026-W48", "2026-W49"] and f["previous_snapshot_unavailable_reason"] == "snapshot_observation_time_not_recorded"
    assert item["auto_publish_eligible"] is True and item["auto_publish_blockers"] == []
    assert item["evidence"][1]["as_of"] == f["data_as_of"] and item["evidence"][0]["as_of"] is None


def test_depth_stale_snapshot_is_marked_and_excluded_from_auto_publish():
    item = _depth(F.DEPTH_META, now=NOW + timedelta(hours=40))[0]
    assert item["freshness"]["stale"] is True and item["freshness"]["stale_after_hours"] == 36.0
    assert "older_than_36h" in item["freshness"]["stale_reason"]
    assert item["auto_publish_eligible"] is False and item["auto_publish_blockers"] == ["snapshot_older_than_freshness_window"]


def test_depth_missing_observation_time_is_unknown_never_fresh():
    for meta in (None, {}, {"2026-W48": F.DEPTH_META["2026-W49"]}, {"2026-W49": {"last_observed_at": "garbage"}}):
        item = _depth(meta)[0]
        assert item["freshness"]["data_as_of"] is None and item["freshness"]["stale"] is None
        assert item["freshness"]["unavailable_reason"] == "snapshot_observation_time_not_recorded"
        assert item["auto_publish_eligible"] is False and item["auto_publish_blockers"] == ["snapshot_observation_time_not_recorded"]


def test_depth_future_observation_time_blocks_publish():
    item = _depth({"2026-W49": {"last_observed_at": (NOW + timedelta(days=1)).isoformat()}})[0]
    assert item["auto_publish_eligible"] is False and item["freshness"]["unavailable_reason"] == "snapshot_observation_time_in_future"


def test_depth_existing_fields_unchanged_and_order_kept():
    item = _depth(F.DEPTH_META)[0]
    assert list(item)[:10] == ["id", "kind", "timestamp", "headline", "evidence", "methodology", "confidence", "freshness", "relevance", "unavailable_reason"]
    assert list(item["freshness"])[:5] == ["data_as_of", "age_hours", "stale", "source", "snapshot_weeks"]
    assert (item["previous_order"], item["current_order"], item["direction"]) == (2, 1, "up")


def test_depth_endpoint_loads_meta(monkeypatch):
    monkeypatch.setattr(A, "load_board", lambda db, fmt: (F.BOARD, F.BOARD_AS_OF))
    monkeypatch.setattr(A, "load_depth_snapshots", lambda: F.DEPTH_SNAPSHOTS)
    monkeypatch.setattr(A, "load_depth_snapshot_meta", lambda: F.DEPTH_META)
    out = A.endpoint_changes(db_path="x", fmt="superflex", limit=5, now=NOW)
    assert out["items"][0]["freshness"]["data_as_of"] == "2026-12-08T06:30:00+00:00"


def test_record_snapshot_writes_observation_sidecar_without_changing_snapshot_shape(tmp_path):
    path = str(tmp_path / "depth_chart_snapshots.json")
    df = pd.DataFrame([{"player_id": "p1", "depth_chart_order": 1}, {"player_id": "p2", "depth_chart_order": 2}])
    t1 = datetime(2026, 12, 8, 6, 0, tzinfo=timezone.utc)
    t2 = datetime(2026, 12, 8, 18, 0, tzinfo=timezone.utc)
    depth_chart_history.record_depth_chart_snapshot(df, path=path, week_key="2026-W49", observed_at=t1)
    depth_chart_history.record_depth_chart_snapshot(df, path=path, week_key="2026-W49", observed_at=t2)
    assert depth_chart_history.load_depth_chart_snapshots(path) == {"2026-W49": {"p1": 1, "p2": 2}}
    meta = depth_chart_history.load_depth_chart_meta(depth_chart_history.meta_path_for(path))
    assert meta == {"2026-W49": {"first_observed_at": t1.isoformat(), "last_observed_at": t2.isoformat(), "players": 2}}
    assert depth_chart_history.meta_path_for(path).endswith("depth_chart_snapshots.meta.json")


def test_record_snapshot_empty_frame_records_no_observation(tmp_path):
    path = str(tmp_path / "s.json")
    depth_chart_history.record_depth_chart_snapshot(pd.DataFrame(), path=path, week_key="2026-W49")
    assert not Path(depth_chart_history.meta_path_for(path)).exists()


def test_meta_loader_fails_soft(tmp_path):
    p = tmp_path / "m.json"
    assert depth_chart_history.load_depth_chart_meta(str(p)) == {}
    p.write_text("{not json")
    assert depth_chart_history.load_depth_chart_meta(str(p)) == {}
    p.write_text(json.dumps(["x"]))
    assert depth_chart_history.load_depth_chart_meta(str(p)) == {}


def test_refresh_job_commits_the_observation_sidecar():
    from scripts import refresh_and_commit_players_db as R

    names = {p.name for p in R.DEFAULT_SIBLING_PATHS}
    assert {"depth_chart_snapshots.json", "depth_chart_snapshots.meta.json"} <= names
