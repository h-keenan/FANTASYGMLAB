"""The four real user flows from the 2026-12-31 analytics audit, through the real POST /v1/e handler to the final report number.

Flows: registers first, guest then registers, returning user, app only. Only the network (auth lookup, Supabase insert) is faked.
"""

from __future__ import annotations

import json
import time
from unittest.mock import patch

import pytest

pytest.importorskip("httpx")

from fastapi.testclient import TestClient

from modules import account_acquisition, auth_supabase, founder_analytics, launch_analytics as la

WEB_UA = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) "
    "Version/17.5 Mobile/15E148 Safari/604.1"
)
APP_UA = "FantasyDesk/1.0 CFNetwork/1410.0.3 Darwin/22.6.0"
USER = {"id": "11111111-2222-3333-4444-555555555555", "is_anonymous": False, "app_metadata": {"provider": "google"}}
GUEST = {"id": "11111111-2222-3333-4444-555555555555", "is_anonymous": True}


@pytest.fixture
def api(tmp_path, monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    monkeypatch.setattr(la, "ENABLED", True)
    monkeypatch.setenv("DYNASTYGM_ANALYTICS_ENV", "production")
    path = tmp_path / "events.jsonl"
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(path))
    la.clear_emitted()
    auth_supabase.clear_auth_user_cache()
    monkeypatch.setattr(la, "_queue_supabase_write", lambda payload: None)
    monkeypatch.setattr(account_acquisition, "record_account_acquisition", lambda user, props: False)
    from services import mobile_api_service

    client = TestClient(mobile_api_service.app)
    client.path = path
    return client


def send(client, event, *, anon, user=None, ua=WEB_UA, platform="web", **props):
    body = {"event": event, "props": {"platform": platform, **props}, "anon_id": anon, "session_id": "sess_" + anon}
    headers = {"User-Agent": ua}
    if user:
        headers["Authorization"] = "Bearer tok"
    with patch.object(auth_supabase, "fetch_auth_user_cached", return_value=(user, "" if user else "no")), patch(
        "services.mobile_api_service._fetch_profile_fields", return_value={"entitlement": "free"}
    ):
        assert client.post("/v1/e", json=body, headers=headers).json() == {"ok": True}


def report(client):
    return founder_analytics.build_report(window_key="all", path=client.path, now=time.time() + 60, writes_enabled=True)


def steps(rep):
    return {s["step"]: s for s in rep["onboarding_conversion"]["steps"]}


def connect_and_view(client, *, anon, user, platform="web", ua=WEB_UA, view_route="/dashboard/:id"):
    send(client, "page_view", anon=anon, user=user, ua=ua, platform=platform, route="/" if platform == "web" else "mobile/Home")
    send(client, "league_import_started", anon=anon, user=user, ua=ua, platform=platform, provider="sleeper")
    send(client, "league_import_completed", anon=anon, user=user, ua=ua, platform=platform, provider="sleeper")
    send(client, "page_view", anon=anon, user=user, ua=ua, platform=platform, route=view_route)


def test_flow_registers_first_then_connects_and_views(api):
    send(api, "signup_completed", anon="anon_a", user=USER, signup_method="google")
    connect_and_view(api, anon="anon_a", user=USER)
    s = steps(report(api))
    assert [s[k]["persons"] for k in ("visit", "import_started", "import_completed", "first_league_view")] == [1, 1, 1, 1]
    assert s["signup_completed"]["persons"] == 1 and s["signup_completed"]["in_chain"] is False


def test_flow_guest_connects_and_views_then_registers(api):
    connect_and_view(api, anon="anon_b", user=GUEST)
    send(api, "signup_completed", anon="anon_b", user=USER, signup_method="email")
    rep = report(api)
    s = steps(rep)
    assert s["first_league_view"]["persons"] == 1  # the view came before the sign-up and still counts
    assert s["signup_completed"]["persons"] == 1
    assert rep["onboarding_conversion"]["signups_any_order"]["signed_up_after_import"] == 1


def test_flow_returning_user_views_today_without_importing_and_repeats_count_once(api):
    for _ in range(3):
        send(api, "page_view", anon="anon_c", user=USER, route="/dashboard/:id")
    # A restart or a second API process has an empty once-marker: the stored repeat must still count once.
    la.clear_emitted()
    send(api, "page_view", anon="anon_c", user=USER, route="/dashboard/:id")
    rows = [json.loads(line) for line in api.path.read_text().splitlines()]
    assert sum(1 for r in rows if r["event"] == "dashboard_reached") == 2  # one per process-lifetime marker
    rep = report(api)
    views = rep["onboarding_conversion"]["league_views"]
    assert views["persons"] == 1 and views["returning_without_import_in_window"] == 1
    assert steps(rep)["first_league_view"]["persons"] == 0  # the chain needs an import in the window
    assert rep["onboarding_conversion"]["diagnostics"]["excluded"]["daily_repeats_collapsed"] == 1
    assert {m["event"]: m["count"] for m in rep["decision_engagement"]}.get("dashboard_reached") is None


def test_flow_app_only_dashboard_screen_counts_as_viewing_a_league(api):
    connect_and_view(api, anon="anon_d", user=USER, platform="ios", ua=APP_UA, view_route="mobile/Dashboard")
    rep = report(api)
    assert steps(rep)["first_league_view"]["persons"] == 1
    views = rep["onboarding_conversion"]["league_views"]
    assert views["by_platform"] == {"android": 0, "ios": 1, "web": 0}
    assert rep["onboarding_conversion"]["platforms"]["ios"]["persons"] == 1
    rows = [json.loads(line) for line in api.path.read_text().splitlines()]
    (view,) = [r for r in rows if r["event"] == "dashboard_reached"]
    assert view["props"]["platform"] == "ios"


def test_other_app_screens_do_not_count_as_viewing_a_league(api):
    send(api, "page_view", anon="anon_e", user=USER, ua=APP_UA, platform="ios", route="mobile/Players")
    assert steps(report(api))["first_league_view"]["ever_reached_any_order"] == 0


def test_once_marker_is_per_utc_day_and_repeats_collapse_across_processes(api, monkeypatch):
    days = iter(["2027-01-01", "2027-01-01", "2027-01-02"])
    monkeypatch.setattr(la, "_utc_day", lambda ts=None: next(days))
    assert la._claim_daily_marker("dashboard_reached:p:l:dashboard") is True
    assert la._claim_daily_marker("dashboard_reached:p:l:dashboard") is False  # same person, event, day
    assert la._claim_daily_marker("dashboard_reached:p:l:dashboard") is True  # next UTC day
