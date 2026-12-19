"""End to end emission contract: the exact request bodies the web and mobile clients send -> POST /v1/e -> stored row.

Why: a 30-day reconciliation found ZERO signup_completed rows and no league_import provider/platform split. These tests
drive the real FastAPI handler (real allow-lists, bot filter, account_kind derivation, server dedupe) with the bodies the
clients produce, and read back what would be stored (the local JSONL row and the Supabase row mapping). Only the network
(GoTrue user lookup, Supabase insert) is faked.
"""

from __future__ import annotations

import json
from unittest.mock import patch

import pytest

pytest.importorskip("httpx")

from fastapi.testclient import TestClient

from modules import account_acquisition, auth_supabase, launch_analytics as la

WEB_UA = (
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) "
    "Version/17.5 Mobile/15E148 Safari/604.1"
)


@pytest.fixture
def api(tmp_path, monkeypatch):
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    monkeypatch.setattr(la, "ENABLED", True)
    path = tmp_path / "events.jsonl"
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(path))
    la.clear_emitted()
    auth_supabase.clear_auth_user_cache()
    account_acquisition.reset_cache()
    stored_supabase: list[dict] = []
    monkeypatch.setattr(la, "_queue_supabase_write", lambda payload: stored_supabase.append(la._supabase_row_from_payload(payload)))
    monkeypatch.setattr(account_acquisition, "record_account_acquisition", lambda user, props: False)
    from services import mobile_api_service

    client = TestClient(mobile_api_service.app)
    client.rows = lambda: [json.loads(line) for line in path.read_text(encoding="utf-8").splitlines()] if path.exists() else []
    client.supabase_rows = stored_supabase
    return client


def _post(client, body, *, ua=WEB_UA, user=None):
    headers = {"User-Agent": ua}
    ctx = patch.object(auth_supabase, "fetch_auth_user_cached", return_value=(user, "" if user else "no"))
    if user:
        headers["Authorization"] = "Bearer tok"
    with ctx, patch("services.mobile_api_service._fetch_profile_fields", return_value={"entitlement": "free"}):
        return client.post("/v1/e", json=body, headers=headers)


GOOGLE_USER = {
    "id": "11111111-2222-3333-4444-555555555555",
    "is_anonymous": False,
    "app_metadata": {"provider": "google"},
    "email": "person@example.com",
}
GUEST_USER = {"id": "99999999-2222-3333-4444-555555555555", "is_anonymous": True}


def test_signup_completed_from_web_is_stored_with_method_kind_and_hashed_identity(api):
    # Body exactly as web-next lib/analytics.ts postEvent builds it for AuthContext's signup_completed.
    body = {
        "event": "signup_completed",
        "props": {"platform": "web", "signup_method": "google", "utm_source": "tiktok", "lt_utm_source": "tiktok"},
        "anon_id": "anon_0123456789abcdef",
        "session_id": "sess_0123456789abcdef",
    }
    assert _post(api, body, user=GOOGLE_USER).json() == {"ok": True}
    (row,) = api.rows()
    assert row["event"] == "signup_completed"
    assert row["props"]["signup_method"] == "google"
    assert row["props"]["account_kind"] == "registered"
    assert row["props"]["platform"] == "web"
    assert row["props"]["utm_source"] == "tiktok"
    # Privacy: no raw user id or email anywhere in the stored row; identity is a keyed hash.
    blob = json.dumps(row)
    assert GOOGLE_USER["id"] not in blob and "person@example.com" not in blob
    assert row["user_key"] and row["user_key"] == row["account_hash"]
    assert api.supabase_rows[0]["event"] == "signup_completed"
    assert api.supabase_rows[0]["props"]["signup_method"] == "google"


def test_two_signups_are_not_deduped_against_each_other_and_a_repeat_is_stored(api):
    # dedupe:false on the client => no once_key => the server must not suppress anything. (Per-person dedupe is the
    # metrics layer's job.)
    body = {"event": "signup_completed", "props": {"signup_method": "email"}, "anon_id": "anon_a"}
    other = {**GOOGLE_USER, "id": "aaaaaaaa-2222-3333-4444-555555555555", "app_metadata": {"provider": "email"}}
    for user in (GOOGLE_USER, other, GOOGLE_USER):
        assert _post(api, body, user=user).json() == {"ok": True}
    assert [r["event"] for r in api.rows()] == ["signup_completed"] * 3


def test_a_client_cannot_forge_account_kind(api):
    body = {"event": "signup_completed", "props": {"account_kind": "registered", "signup_method": "email"}, "anon_id": "anon_a"}
    assert _post(api, body, user=GUEST_USER).json() == {"ok": True}
    assert api.rows()[0]["props"]["account_kind"] == "guest"


def test_guest_session_started_is_stored_as_guest(api):
    body = {"event": "guest_session_started", "props": {"platform": "web"}, "anon_id": "anon_a"}
    assert _post(api, body, user=GUEST_USER).json() == {"ok": True}
    assert api.rows()[0]["props"]["account_kind"] == "guest"


def test_ios_and_android_app_events_are_accepted_with_their_http_client_user_agents(api):
    ios = {"event": "session_started", "props": {"platform": "ios", "source_surface": "app_open"}, "anon_id": "anon_ios"}
    android = {"event": "session_started", "props": {"platform": "android", "source_surface": "app_open"}, "anon_id": "anon_and"}
    assert _post(api, ios, ua="FantasyDesk/1.0 CFNetwork/1494.0.7 Darwin/23.4.0").json() == {"ok": True}
    assert _post(api, android, ua="okhttp/4.12.0").json() == {"ok": True}
    assert [r["props"]["platform"] for r in api.rows()] == ["ios", "android"]


def test_a_web_event_with_a_scripted_ua_is_still_dropped_and_okhttp_cannot_claim_web(api):
    body = {"event": "session_started", "props": {"platform": "web"}, "anon_id": "anon_x"}
    assert _post(api, body, ua="okhttp/4.12.0").json() == {"ok": False}
    assert _post(api, {**body, "props": {"platform": "ios"}}, ua="python-requests/2.31").json() == {"ok": False}
    assert api.rows() == []


@pytest.mark.parametrize("provider", ["espn", "yahoo", "mfl", "fleaflicker"])
def test_old_clients_that_sent_the_league_provider_as_platform_keep_it_as_provider(api, provider):
    body = {"event": "league_import_failed", "props": {"platform": provider, "reason": "private_league"}, "anon_id": "anon_a"}
    assert _post(api, body, user=GUEST_USER).json() == {"ok": True}
    props = api.rows()[0]["props"]
    assert props["provider"] == provider and props["platform"] == "web" and props["reason"] == "private_league"


def test_new_clients_send_provider_reason_and_error_class_and_nothing_sensitive(api):
    body = {
        "event": "league_import_failed",
        "props": {
            "platform": "web",
            "provider": "sleeper",
            "reason": "user_not_found",
            "error_class": "http_401",
            "username": "someone",
            "league_name": "My League",
        },
        "anon_id": "anon_a",
    }
    assert _post(api, body, user=GUEST_USER).json() == {"ok": True}
    props = api.rows()[0]["props"]
    assert props["provider"] == "sleeper" and props["reason"] == "user_not_found" and props["error_class"] == "http_401"
    assert "username" not in props and "league_name" not in props


def test_mobile_import_events_carry_provider_and_ios_platform(api):
    body = {"event": "league_import_completed", "props": {"platform": "ios", "provider": "espn", "league_id": "espn:123:2026"}, "anon_id": "anon_ios"}
    assert _post(api, body, ua="FantasyDesk/1.0 CFNetwork/1494.0.7 Darwin/23.4.0", user=GOOGLE_USER).json() == {"ok": True}
    props = api.rows()[0]["props"]
    assert props["platform"] == "ios" and props["provider"] == "espn"
    assert "league_id" not in props and props.get("league_key")


def test_sim_game_funnel_events_keep_feature_action_and_week_but_drop_personal_props(api):
    for action, extra in (("started", {"source_surface": "quickstart_link"}), ("week_advanced", {"week": 3}), ("season_finished", {"week": 17})):
        body = {"event": "feature_use", "props": {"feature": "sim_game", "action": action, "platform": "ios", "email": "a@b.c", **extra}, "anon_id": "anon_sim"}
        assert _post(api, body, ua="FantasyDesk/1.0 CFNetwork/1494.0.7 Darwin/23.4.0", user=GUEST_USER).json() == {"ok": True}
    rows = [r["props"] for r in api.rows()]
    assert [p["action"] for p in rows] == ["started", "week_advanced", "season_finished"]
    assert all(p["feature"] == "sim_game" and p["platform"] == "ios" and "email" not in p for p in rows)
    assert rows[0]["source_surface"] == "quickstart_link" and rows[1]["week"] == 3 and rows[2]["week"] == 17


@pytest.mark.parametrize("provider", ["sleeper", "espn", "yahoo"])
def test_first_league_guide_events_are_allowlisted_and_keep_the_league_platform_as_provider(api, provider):
    viewed = {"event": "feature_use", "props": {"feature": "first_league_guide", "action": "viewed"}, "anon_id": "anon_g"}
    click = {"event": "feature_use", "props": {"feature": "first_league_guide", "action": "platform_clicked", "platform": provider}, "anon_id": "anon_g"}
    assert _post(api, viewed, user=GUEST_USER).json() == {"ok": True}
    assert _post(api, click, user=GUEST_USER).json() == {"ok": True}
    first, second = (r["props"] for r in api.rows())
    assert first["action"] == "viewed" and first["platform"] == "web"
    assert second["action"] == "platform_clicked" and second["provider"] == provider and second["platform"] == "web"


@pytest.mark.parametrize("event", ["guide_viewed", "guide_step_opened", "guide_connect_clicked", "guide_practice_clicked"])
def test_first_league_guide_named_events_are_allowlisted(event):
    from modules import launch_analytics as la

    assert event in la.TRACKED_EVENTS
