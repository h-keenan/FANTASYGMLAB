"""modules.web_push: flag/key gating, validation, and fail-soft delivery."""

from __future__ import annotations

import sys
from unittest.mock import patch

from modules import web_push

ENV_ON = {
    "DYNASTYGM_WEB_PUSH_V1": "1",
    "DYNASTYGM_VAPID_PUBLIC_KEY": "pub",
    "DYNASTYGM_VAPID_PRIVATE_KEY": "priv",
}
SUB = {"endpoint": "https://push.example/abc", "p256dh": "k", "auth": "a"}


def test_disabled_without_flag_or_keys(monkeypatch):
    for key in ENV_ON:
        monkeypatch.delenv(key, raising=False)
    assert not web_push.enabled()
    monkeypatch.setenv("DYNASTYGM_WEB_PUSH_V1", "1")
    assert not web_push.enabled()  # keys still missing
    assert web_push.register_subscription({}, "t", user_id="u", **{"endpoint": SUB["endpoint"], "p256dh": "k", "auth": "a"}) == (False, "disabled")
    assert web_push.send_web_push([SUB], title="t", body="b")["error"] == "disabled"


def test_enabled_with_flag_and_keys(monkeypatch):
    for key, value in ENV_ON.items():
        monkeypatch.setenv(key, value)
    assert web_push.enabled()
    assert web_push.public_key() == "pub"


def test_register_rejects_bad_subscription_without_network(monkeypatch):
    for key, value in ENV_ON.items():
        monkeypatch.setenv(key, value)
    with patch("modules.web_push.account_store.upsert_row") as upsert:
        assert web_push.register_subscription({}, "t", user_id="u", endpoint="http://x", p256dh="k", auth="a") == (False, "invalid_subscription")
        assert web_push.register_subscription({}, "t", user_id="u", endpoint=SUB["endpoint"], p256dh="", auth="a") == (False, "invalid_subscription")
        upsert.assert_not_called()
        upsert.return_value = (True, "")
        assert web_push.register_subscription({}, "t", user_id="u", endpoint=SUB["endpoint"], p256dh="k", auth="a") == (True, "")
        assert upsert.call_args.kwargs["on_conflict"] == "endpoint"


def test_send_reports_sender_not_installed(monkeypatch):
    for key, value in ENV_ON.items():
        monkeypatch.setenv(key, value)
    monkeypatch.setitem(sys.modules, "pywebpush", None)  # import raises
    result = web_push.send_web_push([SUB], title="t", body="b")
    assert result["ok"] is False and result["error"] == "sender_not_installed"


def test_send_collects_expired_endpoints(monkeypatch):
    for key, value in ENV_ON.items():
        monkeypatch.setenv(key, value)

    class FakeExc(Exception):
        def __init__(self, status):
            self.response = type("R", (), {"status_code": status})()

    calls = []

    def fake_webpush(subscription_info, **kwargs):
        calls.append(subscription_info["endpoint"])
        if subscription_info["endpoint"].endswith("gone"):
            raise FakeExc(410)

    fake_mod = type(sys)("pywebpush")
    fake_mod.WebPushException = FakeExc
    fake_mod.webpush = fake_webpush
    monkeypatch.setitem(sys.modules, "pywebpush", fake_mod)
    gone = {**SUB, "endpoint": "https://push.example/gone"}
    result = web_push.send_web_push([SUB, gone], title="t", body="b")
    assert result["sent"] == 1 and result["expired"] == [gone["endpoint"]] and result["ok"] is True


def test_api_endpoints_are_noops_when_disabled(monkeypatch):
    for key in ENV_ON:
        monkeypatch.delenv(key, raising=False)
    from services import mobile_api_service as svc

    user = {"id": "u", "_access_token": "t"}
    assert svc.web_push_config(user) == {"enabled": False, "public_key": ""}
    req = svc.WebPushRegisterRequest(endpoint=SUB["endpoint"], p256dh="k", auth="a")
    assert svc.register_web_push(req, user) == {"ok": False, "reason": "disabled"}
    assert svc.unregister_web_push(svc.WebPushUnregisterRequest(endpoint=SUB["endpoint"]), user)["reason"] == "disabled"
