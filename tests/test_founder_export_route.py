"""FOUNDER_EXPORT_KEY: the desktop exporter's read-only credential."""

from __future__ import annotations

import json
from unittest.mock import patch

import pytest

pytest.importorskip("httpx")
from fastapi.testclient import TestClient

KEY = "k" * 40


@pytest.fixture
def client(monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    from services import mobile_api_service as svc

    svc._FOUNDER_EXPORT_CACHE.clear()
    svc._FOUNDER_EXPORT_LOCAL_HITS.clear()
    svc._rate_limiter.reset()
    return TestClient(svc.app)


REPORT = {
    "window_key": "30d",
    "window_label": "Last 30 days",
    "measured": True,
    "event_count": 3,
    "audience": {"mau": 2},
    "onboarding_conversion": {"steps": [], "who": {"email": "leak@example.com", "anon_id": "anon_x", "n": 1}},
    "premium": [{"secret_internal": 1}],
    "storage": {"path": "/srv/data/analytics.jsonl"},
}


def _get(client, key=KEY, path="/v1/founder/export/analytics", **kw):
    headers = {"Authorization": f"Bearer {key}"} if key is not None else {}
    return client.get(path, headers=headers, **kw)


def test_fails_closed_when_unset_or_weak(client, monkeypatch):
    monkeypatch.delenv("FOUNDER_EXPORT_KEY", raising=False)
    assert _get(client, key="").status_code == 503
    assert _get(client, key="anything").status_code == 503
    monkeypatch.setenv("FOUNDER_EXPORT_KEY", "short")
    assert _get(client, key="short").status_code == 503


def test_rejects_missing_wrong_and_non_bearer(client, monkeypatch):
    monkeypatch.setenv("FOUNDER_EXPORT_KEY", KEY)
    assert _get(client, key=None).status_code == 401
    assert _get(client, key="wrong" * 10).status_code == 401
    assert client.get("/v1/founder/export/analytics", headers={"Authorization": KEY}).status_code == 401


def test_serves_allowlisted_aggregates_only_and_scrubs_identifiers(client, monkeypatch):
    monkeypatch.setenv("FOUNDER_EXPORT_KEY", KEY)
    with patch("services.mobile_api_service.founder_analytics.build_report", return_value=REPORT) as build:
        resp = _get(client, params={"window": "30d"})
    assert resp.status_code == 200
    body = resp.json()
    assert body["ok"] is True and body["export_schema_version"] == 2
    report = body["report"]
    assert set(report) <= set(__import__("services.mobile_api_service", fromlist=["x"])._FOUNDER_EXPORT_SAFE_KEYS)
    assert "premium" not in report and "storage" not in report
    blob = json.dumps(body)
    assert "leak@example.com" not in blob and "anon_x" not in blob
    build.assert_called_once_with(window_key="30d")


def test_unknown_window_is_a_400_and_a_valid_one_is_cached(client, monkeypatch):
    # Changed 2026-12-31: an unknown window used to be answered as 30d, so a typo in the sheet showed the wrong period.
    monkeypatch.setenv("FOUNDER_EXPORT_KEY", KEY)
    with patch("services.mobile_api_service.founder_analytics.build_report", return_value=REPORT) as build:
        for bad in ("banana", "24H", "7"):
            assert _get(client, params={"window": bad}).status_code == 400
        assert _get(client, params={"window": "30d"}).status_code == 200
        assert _get(client, params={"window": "30d"}).status_code == 200
    build.assert_called_once_with(window_key="30d")


def test_export_carries_read_source_and_a_failed_read_is_not_available_and_not_cached(client, monkeypatch):
    monkeypatch.setenv("FOUNDER_EXPORT_KEY", KEY)
    failed = {"window_key": "30d", "available": False, "read_failed": True, "read_source": "unavailable", "event_count": None,
              "audience": {"available": False, "reason": "x"}, "onboarding_conversion": {"available": False, "reason": "x"},
              "premium": [{"event": "subscribed", "label": "Subscribed", "count": None, "available": False}]}
    with patch("services.mobile_api_service.founder_analytics.build_report", return_value=failed) as build:
        body = _get(client, params={"window": "30d"}).json()
        _get(client, params={"window": "30d"})
    assert body["available"] is False and body["read_source"] == "unavailable"
    assert body["report"]["event_count"] is None and body["report"]["audience"]["available"] is False
    assert body["report"]["premium"] == [{"event": "subscribed", "label": "Subscribed", "available": False}]
    assert build.call_count == 2  # a failed read is retried, not cached
    good = {**REPORT, "available": True, "read_source": "supabase"}
    with patch("services.mobile_api_service.founder_analytics.build_report", return_value=good):
        ok = _get(client, params={"window": "7d"}).json()
    assert ok["available"] is True and ok["read_source"] == "supabase" and ok["window_key"] == "7d"


def test_bad_key_attempts_are_throttled(client, monkeypatch):
    monkeypatch.setenv("FOUNDER_EXPORT_KEY", KEY)
    codes = [_get(client, key="x" * 40).status_code for _ in range(12)]
    assert codes[0] == 401 and 429 in codes
    # Once throttled, even the right key is refused for the window by the shared per-IP bucket? No: only bad attempts
    # count against the bad bucket, so the right key still works until the general bucket is spent.
    with patch("services.mobile_api_service.founder_analytics.build_report", return_value=REPORT):
        assert _get(client).status_code == 200


def test_general_rate_limit(client, monkeypatch):
    monkeypatch.setenv("FOUNDER_EXPORT_KEY", KEY)
    with patch("services.mobile_api_service.founder_analytics.build_report", return_value=REPORT):
        codes = [_get(client).status_code for _ in range(33)]
    assert codes[:30] == [200] * 30 and codes[30:] == [429] * 3


def test_the_export_key_is_not_a_user_credential_anywhere_else(client, monkeypatch):
    monkeypatch.setenv("FOUNDER_EXPORT_KEY", KEY)
    with patch("modules.auth_supabase.fetch_auth_user_cached", return_value=(None, "Invalid or expired session.")):
        assert _get(client, path="/v1/founder/analytics").status_code == 401
        assert _get(client, path="/v1/me").status_code == 401


def test_export_carries_fix_release_marker_and_build(client, monkeypatch):
    from modules import founder_analytics as fa

    monkeypatch.setenv("FOUNDER_EXPORT_KEY", KEY)
    monkeypatch.setenv("DYNASTYGM_BUILD", "abc123def456")
    report = {**REPORT, "fix_release": dict(fa.FIX_RELEASE), "current_build": "abc123def456", "events_by_build": {"abc123def456": 3}}
    with patch("services.mobile_api_service.founder_analytics.build_report", return_value=report):
        body = _get(client, params={"window": "7d"}).json()["report"]
    assert body["fix_release"]["date"] == "2026-12-15"
    assert body["fix_release"]["first_commit"].startswith("53388dc8")
    assert body["events_by_build"] == {"abc123def456": 3}


def test_report_and_event_stamp_share_the_health_build(tmp_path, monkeypatch):
    from modules import build_identity, founder_analytics as fa, launch_analytics as la

    monkeypatch.setenv("DYNASTYGM_BUILD", "e91354677260")
    monkeypatch.setenv("LAUNCH_ANALYTICS_PATH", str(tmp_path / "a.jsonl"))
    rows = [{"event": "landing_viewed", "build": "old1"}, {"event": "x", "build": "e91354677260"}, {"event": "y"}]
    assert fa._events_by_build(rows) == {"e91354677260": 1, "old1": 1, "unknown": 1}
    assert build_identity.resolve_build_identity().revision == "e91354677260"
    report = fa.build_report(path=tmp_path / "a.jsonl", window_key="7d")
    assert report["current_build"] == "e91354677260"
    assert report["fix_release"]["id"] == "onboarding-fixes-2026-12-15"
    assert report["events_by_build"] == {}


def test_export_includes_account_census_aggregates(client, monkeypatch):
    monkeypatch.setenv("FOUNDER_EXPORT_KEY", KEY)
    rep = {**REPORT, "account_census": {"available": True, "total_permanent": 4, "windows": {"24h": {"new_permanent": 1}}}}
    with patch("services.mobile_api_service.founder_analytics.build_report", return_value=rep):
        body = _get(client, params={"window": "30d"}).json()
    assert body["report"]["account_census"]["total_permanent"] == 4


def test_export_allowlist_includes_data_freshness_and_auth_signups(client, monkeypatch):
    monkeypatch.setenv("FOUNDER_EXPORT_KEY", KEY)
    report = {
        **REPORT,
        "data_freshness": {"event_saving_enabled": True, "overall": {"newest_event_at": "2026-12-27T00:00:00Z"}},
        "onboarding_conversion": {"auth_signups": {"available": False, "reason": "x", "new_permanent_accounts": None}},
    }
    with patch("services.mobile_api_service.founder_analytics.build_report", return_value=report):
        body = _get(client).json()
    assert body["export_schema_version"] == 2
    assert body["report"]["data_freshness"]["event_saving_enabled"] is True
    assert body["report"]["onboarding_conversion"]["auth_signups"]["new_permanent_accounts"] is None


def test_export_carries_feature_adoption_and_premium_counts_only(client, monkeypatch):
    monkeypatch.setenv("FOUNDER_EXPORT_KEY", KEY)
    rep = {
        **REPORT,
        "product_modules": [
            {"module": "trade_hub", "users": 2, "sessions": 3, "views": 5, "meaningful_interactions": 1, "user_key": "acct_x"}
        ],
        "premium": [{"event": "paywall_viewed", "label": "Paywall viewed", "count": 4, "secret_internal": 1}, {"count": 9}],
    }
    with patch("services.mobile_api_service.founder_analytics.build_report", return_value=rep):
        report = _get(client, params={"window": "30d"}).json()["report"]
    assert report["product_modules"] == [
        {"module": "trade_hub", "users": 2, "sessions": 3, "views": 5, "meaningful_interactions": 1}
    ]
    assert report["premium"] == [{"event": "paywall_viewed", "label": "Paywall viewed", "count": 4}]


def test_real_report_rows_match_the_exported_count_fields(tmp_path):
    from modules import founder_analytics as fa
    from services import mobile_api_service as svc

    report = fa.build_report(path=tmp_path / "none.jsonl", window_key="30d")
    out = svc._founder_export_count_tables(report)
    for table, (name_key, count_keys) in svc._FOUNDER_EXPORT_COUNT_TABLES.items():
        assert out[table] and set(count_keys) | {name_key} <= set(out[table][0])


def test_saving_note_only_when_saving_is_off(tmp_path):
    from modules import founder_analytics as fa

    def notes(on):
        rep = fa.build_report(path=tmp_path / "none.jsonl", window_key="7d", writes_enabled=on)
        return [n for n in rep["partial_notes"] if "DYNASTYGM_LAUNCH_ANALYTICS" in n]

    assert notes(True) == [] and len(notes(False)) == 1
