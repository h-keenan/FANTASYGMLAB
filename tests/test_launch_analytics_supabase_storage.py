"""Durable Supabase storage migration for launch analytics.

Covers the write-through (modules.launch_analytics.track_event -> Supabase,
best-effort, never blocking / never raising) and the read-through
(modules.launch_analytics.read_events_with_source /
modules.founder_analytics.build_report -> Supabase-first, local JSONL
fallback). Mocks `requests` — never a real network call — matching the
convention already used for modules/push_triggers.py's own Supabase tests.
"""

from __future__ import annotations

import json
from unittest.mock import Mock, patch

import pytest

from modules import founder_analytics
from modules import launch_analytics as la


def _config() -> la.AnalyticsSupabaseConfig:
    return la.AnalyticsSupabaseConfig(url="https://example.supabase.co", service_role_key="service-role-key")


def _run_inline(monkeypatch) -> None:
    """Make the fire-and-forget write-through run synchronously for tests."""
    monkeypatch.setattr(la, "_spawn_background", lambda fn: fn())


# --- config -----------------------------------------------------------------


def test_load_analytics_supabase_config_reads_expected_env_vars():
    config = la.load_analytics_supabase_config(
        environ={"SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "srk"}
    )
    assert config.configured
    assert config.url == "https://x.supabase.co"
    assert config.service_role_key == "srk"


def test_load_analytics_supabase_config_not_configured_without_service_role_key():
    config = la.load_analytics_supabase_config(environ={"SUPABASE_URL": "https://x.supabase.co"})
    assert not config.configured


def test_analytics_supabase_config_not_configured_when_empty():
    assert not la.AnalyticsSupabaseConfig().configured


# --- row mapping --------------------------------------------------------------


def test_supabase_row_from_payload_maps_fields_and_derives_occurred_at():
    payload = {
        "event": "pqv_opened",
        "event_version": 2,
        "ts": 1_700_000_000.0,
        "build": "abc123",
        "environment": "production",
        "session_key": "anon_a",
        "anon_id": "anon_a",
        "user_key": "acct_1",
        "account_hash": "acct_1",
        "props": {"route": "pqv"},
    }
    row = la._supabase_row_from_payload(payload)
    assert row["event"] == "pqv_opened"
    assert row["ts"] == 1_700_000_000.0
    assert row["props"] == {"route": "pqv"}
    assert row["user_key"] == "acct_1"
    assert row["occurred_at"].startswith("2023-")


def test_supabase_row_from_payload_tolerates_bad_ts():
    row = la._supabase_row_from_payload({"event": "pqv_opened", "ts": "not-a-number"})
    assert "occurred_at" not in row


# --- write-through ------------------------------------------------------------


def test_write_event_supabase_posts_row_and_returns_true_on_success():
    response = Mock(status_code=200)
    with patch("requests.post", return_value=response) as mock_post:
        ok = la._write_event_supabase(_config(), {"event": "pqv_opened", "ts": 1.0})
    assert ok is True
    args, kwargs = mock_post.call_args
    assert args[0] == "https://example.supabase.co/rest/v1/analytics_events"
    assert kwargs["headers"]["apikey"] == "service-role-key"
    assert kwargs["headers"]["Authorization"] == "Bearer service-role-key"
    assert kwargs["json"] == {"event": "pqv_opened", "ts": 1.0}


def test_write_event_supabase_returns_false_on_http_error():
    response = Mock(status_code=500)
    with patch("requests.post", return_value=response):
        ok = la._write_event_supabase(_config(), {"event": "pqv_opened"})
    assert ok is False


def test_write_event_supabase_returns_false_on_exception_never_raises():
    with patch("requests.post", side_effect=Exception("network down")):
        ok = la._write_event_supabase(_config(), {"event": "pqv_opened"})
    assert ok is False


def test_write_event_supabase_returns_false_when_not_configured():
    with patch("requests.post") as mock_post:
        ok = la._write_event_supabase(la.AnalyticsSupabaseConfig(), {"event": "pqv_opened"})
    assert ok is False
    mock_post.assert_not_called()


def test_track_event_writes_local_jsonl_and_queues_supabase_write(tmp_path, monkeypatch):
    path = tmp_path / "analytics.jsonl"
    monkeypatch.setattr(la, "ENABLED", True)
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(path))
    monkeypatch.setattr(la, "load_analytics_supabase_config", lambda: _config())
    _run_inline(monkeypatch)
    la.clear_emitted()

    response = Mock(status_code=200)
    with patch("requests.post", return_value=response) as mock_post:
        ok = la.track_event("pqv_opened", props={}, state={})

    assert ok is True
    assert path.is_file()
    line = json.loads(path.read_text(encoding="utf-8").strip())
    assert line["event"] == "pqv_opened"

    mock_post.assert_called_once()
    _args, kwargs = mock_post.call_args
    assert kwargs["json"]["event"] == "pqv_opened"


def test_track_event_never_raises_when_supabase_write_fails(tmp_path, monkeypatch):
    path = tmp_path / "analytics.jsonl"
    monkeypatch.setattr(la, "ENABLED", True)
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(path))
    monkeypatch.setattr(la, "load_analytics_supabase_config", lambda: _config())
    _run_inline(monkeypatch)
    la.clear_emitted()

    with patch("requests.post", side_effect=Exception("network down")):
        ok = la.track_event("pqv_opened", props={}, state={})

    # Local write still succeeded; Supabase outage never surfaces here.
    assert ok is True
    assert path.is_file()


def test_track_event_skips_supabase_entirely_when_not_configured(tmp_path, monkeypatch):
    path = tmp_path / "analytics.jsonl"
    monkeypatch.setattr(la, "ENABLED", True)
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(path))
    monkeypatch.setattr(la, "load_analytics_supabase_config", lambda: la.AnalyticsSupabaseConfig())
    _run_inline(monkeypatch)
    la.clear_emitted()

    with patch("requests.post") as mock_post:
        ok = la.track_event("pqv_opened", props={}, state={})

    assert ok is True
    mock_post.assert_not_called()


def test_track_event_never_raises_when_config_loader_itself_fails(tmp_path, monkeypatch):
    path = tmp_path / "analytics.jsonl"
    monkeypatch.setattr(la, "ENABLED", True)
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(path))

    def _boom():
        raise RuntimeError("secrets backend unavailable")

    monkeypatch.setattr(la, "load_analytics_supabase_config", _boom)
    la.clear_emitted()

    ok = la.track_event("pqv_opened", props={}, state={})
    assert ok is True
    assert path.is_file()


# --- read-through --------------------------------------------------------------


def test_fetch_events_supabase_returns_rows_and_ok_true():
    response = Mock(status_code=200)
    response.json.return_value = [
        {"event": "pqv_opened", "ts": 10.0, "anon_id": "anon_a", "session_key": "anon_a", "props": {}},
    ]
    with patch("requests.get", return_value=response) as mock_get:
        rows, ok = la._fetch_events_supabase(_config(), since_ts=5.0)
    assert ok is True
    assert rows[0]["event"] == "pqv_opened"
    _args, kwargs = mock_get.call_args
    assert kwargs["params"]["ts"] == "gte.5.0"


def test_fetch_events_supabase_fails_open_on_http_error():
    response = Mock(status_code=503)
    with patch("requests.get", return_value=response):
        rows, ok = la._fetch_events_supabase(_config())
    assert rows == []
    assert ok is False


def test_fetch_events_supabase_fails_open_on_exception():
    with patch("requests.get", side_effect=Exception("network down")):
        rows, ok = la._fetch_events_supabase(_config())
    assert rows == []
    assert ok is False


def test_fetch_events_supabase_not_configured_returns_ok_false():
    rows, ok = la._fetch_events_supabase(la.AnalyticsSupabaseConfig())
    assert rows == []
    assert ok is False


def test_read_events_with_source_uses_supabase_when_configured(monkeypatch):
    monkeypatch.setattr(la, "load_analytics_supabase_config", lambda: _config())
    fake_rows = [{"event": "pqv_opened", "ts": 10.0}]
    with patch("requests.get") as mock_get:
        response = Mock(status_code=200)
        response.json.return_value = fake_rows
        mock_get.return_value = response
        rows, source = la.read_events_with_source(path=None, since_ts=5.0)
    assert source == "supabase"
    assert rows == fake_rows


def test_read_events_with_source_falls_back_to_local_jsonl_on_supabase_failure(tmp_path, monkeypatch):
    path = tmp_path / "analytics.jsonl"
    path.write_text(json.dumps({"event": "pqv_opened", "ts": 10.0}) + "\n", encoding="utf-8")
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(path))
    monkeypatch.setattr(la, "load_analytics_supabase_config", lambda: _config())
    with patch("requests.get", side_effect=Exception("network down")):
        rows, source = la.read_events_with_source(path=None)
    assert source == "local_jsonl"
    assert rows[0]["event"] == "pqv_opened"


def test_read_events_with_source_skips_supabase_when_path_explicit(tmp_path, monkeypatch):
    path = tmp_path / "analytics.jsonl"
    path.write_text(json.dumps({"event": "pqv_opened", "ts": 10.0}) + "\n", encoding="utf-8")
    monkeypatch.setattr(la, "load_analytics_supabase_config", lambda: _config())
    with patch("requests.get") as mock_get:
        rows, source = la.read_events_with_source(path=path)
    mock_get.assert_not_called()
    assert source == "local_jsonl"
    assert rows[0]["event"] == "pqv_opened"


def test_read_events_with_source_local_jsonl_when_supabase_unconfigured(tmp_path, monkeypatch):
    path = tmp_path / "analytics.jsonl"
    path.write_text(json.dumps({"event": "pqv_opened", "ts": 10.0}) + "\n", encoding="utf-8")
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(path))
    monkeypatch.setattr(la, "load_analytics_supabase_config", lambda: la.AnalyticsSupabaseConfig())
    rows, source = la.read_events_with_source(path=None)
    assert source == "local_jsonl"
    assert rows[0]["event"] == "pqv_opened"


# --- founder_analytics.build_report ---------------------------------------------


def test_build_report_uses_supabase_rows_and_labels_storage(monkeypatch):
    now = 1_700_000_000.0
    supabase_rows = [
        {"event": "pqv_opened", "ts": now - 10, "anon_id": "anon_a", "session_key": "anon_a", "props": {}},
        {"event": "checkout_started", "ts": now - 5, "anon_id": "anon_a", "session_key": "anon_a", "props": {"interval": "monthly"}},
    ]
    monkeypatch.setattr(la, "load_analytics_supabase_config", lambda: _config())
    response = Mock(status_code=200)
    response.json.return_value = supabase_rows
    with patch("requests.get", return_value=response):
        report = founder_analytics.build_report(window_key="all", now=now, writes_enabled=True)

    assert report["event_count"] == 2
    assert report["storage"]["kind"] == "supabase"
    assert "all app instances" in report["storage"]["scope_label"].casefold()
    assert report["checkout_intervals"]["monthly"] == 1


def test_build_report_labels_the_local_file_when_supabase_is_not_configured(tmp_path, monkeypatch):
    # Changed 2026-12-31: a configured-but-failing durable read no longer falls back silently (see the test at the end of
    # this file); the local file is shown only when no durable log is configured, and it is labelled as host-local.
    path = tmp_path / "e.jsonl"
    now = 1_700_000_000.0
    rows = [
        {"event": "pqv_opened", "ts": now - 10, "anon_id": "anon_a", "session_key": "anon_a", "props": {}},
    ]
    path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(path))
    monkeypatch.setattr(la, "load_analytics_supabase_config", lambda: la.AnalyticsSupabaseConfig())
    report = founder_analytics.build_report(window_key="all", now=now, writes_enabled=True)

    assert report["event_count"] == 1
    assert report["storage"]["kind"] == "host_local_jsonl"
    assert report["read_source"] == "local_jsonl"
    assert report["available"] is True


def test_build_report_with_explicit_path_never_contacts_supabase(tmp_path, monkeypatch):
    path = tmp_path / "e.jsonl"
    now = 1_700_000_000.0
    path.write_text(
        json.dumps({"event": "pqv_opened", "ts": now - 10, "anon_id": "anon_a"}) + "\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(la, "load_analytics_supabase_config", lambda: _config())
    with patch("requests.get") as mock_get:
        report = founder_analytics.build_report(window_key="all", path=path, now=now, writes_enabled=True)
    mock_get.assert_not_called()
    assert report["storage"]["kind"] == "host_local_jsonl"
    assert report["event_count"] == 1


def test_fetch_events_supabase_paginates_past_postgrest_max_rows():
    page1 = Mock(status_code=200)
    page1.json.return_value = [{"event": "page_view", "ts": 5000.0 - i} for i in range(la.SUPABASE_PAGE_SIZE)]
    page2 = Mock(status_code=200)
    page2.json.return_value = [{"event": "page_view", "ts": 1.0}]
    with patch("requests.get", side_effect=[page1, page2]) as mock_get:
        rows, ok = la._fetch_events_supabase(_config())
    assert ok is True
    assert len(rows) == la.SUPABASE_PAGE_SIZE + 1
    assert mock_get.call_count == 2
    # Keyset paging (2026-12-31): the next page is "older than the last row seen", never an offset that live inserts shift.
    second = mock_get.call_args_list[1].kwargs["params"]
    assert "offset" not in second
    assert second["and"] == f"(ts.lt.{5000.0 - (la.SUPABASE_PAGE_SIZE - 1)})"
    # Newest-first fetch (so a capped window drops the OLDEST rows), returned ascending.
    assert mock_get.call_args_list[0].kwargs["params"]["order"] == "ts.desc,id.desc"
    assert rows[0]["ts"] == 1.0
    assert rows[-1]["ts"] == 5000.0


def test_fetch_events_supabase_cap_keeps_newest_rows():
    page = Mock(status_code=200)
    page.json.return_value = [{"event": "page_view", "ts": float(t)} for t in (9, 8, 7)]
    with patch("requests.get", return_value=page):
        rows, ok = la._fetch_events_supabase(_config(), limit=3)
    assert ok is True
    assert [r["ts"] for r in rows] == [7.0, 8.0, 9.0]


def test_canonical_route_slug_maps_dashboard_only():
    assert la.canonical_route_slug("/dashboard/:id") == "dashboard"
    assert la.canonical_route_slug("/my-team/:id") == "/my-team/:id"
    assert la.ROUTE_EVENT_MAP[la.canonical_route_slug("/dashboard/:id")] == "dashboard_reached"
    assert "onboarding_completed" in la.TRACKED_EVENTS


def test_track_page_view_dedupe_false_does_not_use_server_memory(monkeypatch):
    calls = []
    monkeypatch.setattr(la, "track_event", lambda *a, **k: calls.append(k.get("once_key")) or True)
    la.track_page_view("/news", state={}, dedupe=False)
    assert calls == [""]


def test_write_event_supabase_retries_once_on_5xx(monkeypatch):
    monkeypatch.setattr(la, "_WRITE_RETRY_DELAY_S", 0)
    with patch("requests.post", side_effect=[Mock(status_code=503), Mock(status_code=201)]) as mock_post:
        assert la._write_event_supabase(_config(), {"event": "pqv_opened"}) is True
    assert mock_post.call_count == 2
    with patch("requests.post", return_value=Mock(status_code=400)) as mock_post:
        assert la._write_event_supabase(_config(), {"event": "pqv_opened"}) is False
    assert mock_post.call_count == 1


def test_push_permission_os_result_prop_is_allowlisted():
    assert la._safe_props({"feature": "push_permission", "os_result": "granted"})["os_result"] == "granted"


def test_keyset_paging_uses_ts_and_id_cursor_and_drops_repeated_ids():
    page1 = Mock(status_code=200)
    page1.json.return_value = [{"id": 100 - i, "event": "page_view", "ts": 50.0} for i in range(la.SUPABASE_PAGE_SIZE)]
    # A misbehaving page that repeats the last id of page 1 must not add a duplicate row.
    last_id = 100 - (la.SUPABASE_PAGE_SIZE - 1)
    page2 = Mock(status_code=200)
    page2.json.return_value = [{"id": last_id, "event": "page_view", "ts": 50.0}, {"id": last_id - 1, "event": "page_view", "ts": 49.0}]
    with patch("requests.get", side_effect=[page1, page2]) as mock_get:
        rows, ok = la._fetch_events_supabase(_config())
    assert ok is True
    assert len(rows) == la.SUPABASE_PAGE_SIZE + 1
    assert all("id" not in r for r in rows)
    cursor = mock_get.call_args_list[1].kwargs["params"]["or"]
    assert cursor == f"(ts.lt.50.0,and(ts.eq.50.0,id.lt.{last_id}))"


def test_failed_page_half_way_returns_no_partial_rows_and_a_reason():
    page1 = Mock(status_code=200)
    page1.json.return_value = [{"id": i, "event": "page_view", "ts": 50.0 - i} for i in range(la.SUPABASE_PAGE_SIZE)]
    boom = Mock(status_code=503)
    with patch("requests.get", side_effect=[page1, boom]):
        rows, ok = la._fetch_events_supabase(_config())
    assert (rows, ok) == ([], False)
    assert la.last_fetch_error() == "http_503"


def test_read_meta_flags_a_failed_durable_read_even_though_the_local_fallback_is_returned(tmp_path, monkeypatch):
    path = tmp_path / "analytics.jsonl"
    path.write_text(json.dumps({"event": "pqv_opened", "ts": 10.0}) + "\n", encoding="utf-8")
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(path))
    monkeypatch.setattr(la, "load_analytics_supabase_config", lambda: _config())
    with patch("requests.get", side_effect=Exception("network down")):
        rows, source, meta = la.read_events_with_meta(path=None)
    assert source == "local_jsonl" and len(rows) == 1
    assert meta["durable_read_failed"] is True and meta["read_error"] == "network"


def test_build_report_says_the_source_failed_instead_of_showing_the_local_file_as_all_users(tmp_path, monkeypatch):
    path = tmp_path / "e.jsonl"
    now = 1_700_000_000.0
    path.write_text(json.dumps({"event": "pqv_opened", "ts": now - 10, "anon_id": "anon_a", "props": {}}) + "\n", encoding="utf-8")
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(path))
    monkeypatch.setattr(la, "load_analytics_supabase_config", lambda: _config())
    with patch("requests.get", side_effect=Exception("network down")):
        report = founder_analytics.build_report(window_key="all", now=now, writes_enabled=True)
    assert report["available"] is False and report["read_failed"] is True
    assert report["read_source"] == "unavailable"
    assert report["event_count"] is None
    assert report["audience"]["available"] is False
    assert report["onboarding_conversion"]["available"] is False
    assert report["data_freshness"]["read_source"] == "unavailable"
    assert any("not available" in n.casefold() for n in report["partial_notes"])
