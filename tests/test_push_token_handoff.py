"""Push token handoff: one owner per device token (docs/audits/2026-11-push-token-handoff.md)."""

from __future__ import annotations

from unittest.mock import Mock, patch
from tests.supabase_http_patch import patch_http

import pytest

from modules import experimental_graduation as eg
from modules import push_tokens

CFG = {"enabled": True, "url": "https://example.supabase.co", "anon_key": "anon"}
TOKEN = "ExponentPushToken[device1]"


_REAL_CURRENT_OWNER = push_tokens._current_owner


@pytest.fixture(autouse=True)
def _no_owner_lookup_and_fresh_limits(monkeypatch):
    """Keep the owner lookup off the network; tests that care patch it themselves."""

    monkeypatch.setattr(push_tokens, "_current_owner", lambda config, key, token: None)
    push_tokens._reset_reown_limits_for_tests()
    yield
    push_tokens._reset_reown_limits_for_tests()


def test_flag_registered_with_owner():
    row = eg.FLAG_REGISTRY[push_tokens.HANDOFF_FLAG]
    assert row["owner"] == "Zach" and row["default"] == "on"


def test_register_reowns_with_service_role_for_the_caller(monkeypatch):
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "svc")
    monkeypatch.delenv(push_tokens.HANDOFF_FLAG, raising=False)
    with patch_http("post", return_value=Mock(status_code=201)) as post:
        ok, _ = push_tokens.register_token(CFG, "jwt-b", user_id="user-b", expo_push_token=TOKEN, platform="ios")
    assert ok
    assert post.call_count == 1  # one atomic upsert, no delete-then-insert gap
    kwargs = post.call_args.kwargs
    assert kwargs["headers"]["Authorization"] == "Bearer svc"
    assert kwargs["json"]["user_id"] == "user-b"
    assert "on_conflict=expo_push_token" in post.call_args.args[0]


def test_register_flag_off_uses_user_jwt_only(monkeypatch):
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "svc")
    monkeypatch.setenv(push_tokens.HANDOFF_FLAG, "0")
    with patch_http("post", return_value=Mock(status_code=201)) as post:
        push_tokens.register_token(CFG, "jwt-b", user_id="user-b", expo_push_token=TOKEN)
    assert post.call_args.kwargs["headers"]["Authorization"] == "Bearer jwt-b"


def test_register_without_service_key_falls_back_to_jwt(monkeypatch):
    monkeypatch.delenv(push_tokens.HANDOFF_FLAG, raising=False)
    monkeypatch.setattr("modules.app_config.config_value", lambda key, **kw: "")
    with patch_http("post", return_value=Mock(status_code=201)) as post:
        ok, _ = push_tokens.register_token(CFG, "jwt-b", user_id="user-b", expo_push_token=TOKEN)
    assert ok and post.call_args.kwargs["headers"]["Authorization"] == "Bearer jwt-b"


def test_service_reown_retries_without_unapplied_timezone_column(monkeypatch):
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "svc")
    with patch_http("post", side_effect=[Mock(status_code=400), Mock(status_code=201)]) as post:
        ok, _ = push_tokens.register_token(CFG, "jwt", user_id="u", expo_push_token=TOKEN, timezone="America/Chicago")
    assert ok
    assert "timezone" in post.call_args_list[0].kwargs["json"]
    assert "timezone" not in post.call_args_list[1].kwargs["json"]


def test_unregister_is_scoped_to_the_caller_and_never_service_role(monkeypatch):
    # A unregistering B's token: the user_id filter plus delete RLS remove only rows A owns.
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "svc")
    with patch_http("delete", return_value=Mock(status_code=204)) as delete:
        push_tokens.unregister_token(CFG, "jwt-a", user_id="user-a", expo_push_token=TOKEN)
    url = delete.call_args.args[0]
    assert "user_id=eq.user-a" in url and "expo_push_token=eq.ExponentPushToken[device1]" in url
    assert delete.call_args.kwargs["headers"]["Authorization"] == "Bearer jwt-a"


def test_senders_drop_a_token_whose_owner_differs(monkeypatch):
    monkeypatch.delenv(push_tokens.HANDOFF_FLAG, raising=False)
    rows = [
        {"user_id": "user-a", "expo_push_token": TOKEN, "updated_at": "2026-11-01T00:00:00Z"},
        {"user_id": "user-b", "expo_push_token": TOKEN, "updated_at": "2026-11-02T00:00:00Z"},
        {"user_id": "user-a", "expo_push_token": "ExponentPushToken[other]", "updated_at": "2026-11-01T00:00:00Z"},
    ]
    out = push_tokens.owned_recipients(rows)
    assert out == {"user-b": [TOKEN], "user-a": ["ExponentPushToken[other]"]}


def test_fetch_push_recipients_uses_owner_filter(monkeypatch):
    from modules import push_triggers

    cfg = push_triggers.PushTriggerConfig(url="https://example.supabase.co", service_role_key="svc")
    rows = [
        {"user_id": "user-a", "expo_push_token": TOKEN, "updated_at": "2026-11-01T00:00:00Z"},
        {"user_id": "user-b", "expo_push_token": TOKEN, "updated_at": "2026-11-02T00:00:00Z"},
    ]
    resp = Mock(status_code=200)
    resp.json.return_value = rows
    with patch_http("get", return_value=resp):
        assert push_triggers.fetch_push_recipients(cfg) == {"user-b": [TOKEN]}


def test_owner_filter_off_passes_rows_through(monkeypatch):
    monkeypatch.setenv(push_tokens.HANDOFF_FLAG, "0")
    rows = [
        {"user_id": "user-a", "expo_push_token": TOKEN},
        {"user_id": "user-b", "expo_push_token": TOKEN},
    ]
    assert push_tokens.owned_recipients(rows) == {"user-a": [TOKEN], "user-b": [TOKEN]}


def test_switching_accounts_on_one_device_still_works(monkeypatch):
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "svc")
    monkeypatch.setattr(push_tokens, "_current_owner", lambda config, key, token: "user-a")
    with patch_http("post", return_value=Mock(status_code=201)) as post:
        ok, _ = push_tokens.register_token(CFG, "jwt-b", user_id="user-b", expo_push_token=TOKEN)
    assert ok and post.call_args.kwargs["json"]["user_id"] == "user-b"


def test_reassignment_is_logged_without_raw_ids(monkeypatch, caplog):
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "svc")
    monkeypatch.setattr(push_tokens, "_current_owner", lambda config, key, token: "user-a")
    with caplog.at_level("INFO", logger="fantasygm.push_tokens"), patch_http("post", return_value=Mock(status_code=201)):
        push_tokens.register_token(CFG, "jwt-b", user_id="user-b", expo_push_token=TOKEN)
    text = " ".join(r.getMessage() for r in caplog.records)
    assert "push token reassigned" in text
    assert TOKEN not in text and "user-a" not in text and "user-b" not in text


def test_a_caller_cannot_take_over_tokens_in_bulk(monkeypatch):
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "svc")
    monkeypatch.setattr(push_tokens, "_current_owner", lambda config, key, token: "victim")
    results = []
    with patch_http("post", return_value=Mock(status_code=201)) as post:
        for i in range(push_tokens.REOWN_LIMIT + 2):
            results.append(
                push_tokens.register_token(CFG, "jwt", user_id="attacker", expo_push_token=f"ExponentPushToken[t{i}]")[0]
            )
    assert results[: push_tokens.REOWN_LIMIT] == [True] * push_tokens.REOWN_LIMIT
    assert results[push_tokens.REOWN_LIMIT:] == [False, False]
    assert post.call_count == push_tokens.REOWN_LIMIT  # blocked attempts never reach the upsert


def test_own_token_and_first_registration_are_never_limited(monkeypatch):
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "svc")
    with patch_http("post", return_value=Mock(status_code=201)):
        for owner in (None, "user-b"):
            monkeypatch.setattr(push_tokens, "_current_owner", lambda config, key, token, o=owner: o)
            for i in range(push_tokens.REOWN_LIMIT * 2):
                ok, _ = push_tokens.register_token(CFG, "jwt", user_id="user-b", expo_push_token=f"ExponentPushToken[t{i}]")
                assert ok


def test_reassignment_limit_window_expires():
    assert all(push_tokens._reown_allowed("c", now=100.0) for _ in range(push_tokens.REOWN_LIMIT))
    assert not push_tokens._reown_allowed("c", now=101.0)
    assert push_tokens._reown_allowed("c", now=100.0 + push_tokens.REOWN_WINDOW_SECONDS + 1)


def test_current_owner_lookup_fails_open():
    with patch_http("get", side_effect=Exception("down")):
        assert _REAL_CURRENT_OWNER(CFG, "svc", TOKEN) is None
    with patch_http("get", return_value=Mock(status_code=200, json=lambda: [{"user_id": "user-a"}])) as get:
        assert _REAL_CURRENT_OWNER(CFG, "svc", TOKEN) == "user-a"
    assert "expo_push_token=eq." in get.call_args.args[0]
