"""One delivery per person across phone and browser (modules.push_delivery)."""

from __future__ import annotations

from modules import push_delivery as pd

SUB = {"endpoint": "https://push.example.test/1", "p256dh": "k", "auth": "a"}


def _expo(ok=True, sent=1, ticket_errors=None, error=""):
    return lambda tokens, **kw: {"ok": ok, "sent": sent, "ticket_errors": ticket_errors or [], "error": error, "invalid_tokens": []}


def _web(sent=1, expired=None):
    return lambda subs, **kw: {"ok": sent > 0, "sent": sent, "expired": expired or [], "error": "" if sent else "delivery_failed"}


def _go(tokens, subs, expo, web):
    return pd.deliver(tokens, subs, title="t", body="b", data={}, send_expo=expo, send_web=web)


def test_phone_only_is_exactly_the_old_answer():
    result = _go(["tok"], [], _expo(sent=2, ticket_errors=[{"x": 1}]), _web())
    assert result["ok"] and result["accepted"] == 1
    assert (result["phone"], result["browser"]) == ("accepted", "none")


def test_all_tickets_rejected_is_not_a_delivery():
    result = _go(["tok"], [], _expo(sent=1, ticket_errors=[{"x": 1}]), _web())
    assert not result["ok"] and result["accepted"] == 0 and result["phone"] == "failed"


def test_browser_accepted_while_phone_failed_still_counts_as_reached():
    result = _go(["tok"], [SUB], _expo(ok=False, sent=0, error="expo down"), _web(sent=1))
    assert result["ok"] and result["accepted"] == 1
    assert (result["phone"], result["browser"]) == ("failed", "accepted")
    assert result["phone_error"] == "expo down" and result["error"] == ""


def test_browser_only_person_never_calls_expo():
    def boom(*a, **k):
        raise AssertionError("Expo must not be called without a token")

    result = _go([], [SUB], boom, _web())
    assert result["ok"] and result["phone"] == "none"


def test_every_channel_failing_reports_why_and_logs_nothing_reached():
    result = _go(["tok"], [SUB], _expo(ok=False, sent=0, error="expo down"), _web(sent=0))
    assert not result["ok"] and result["error"] == "expo down"
    assert _go([], [SUB], _expo(), _web(sent=0))["error"] == "delivery_failed"
    assert _go([], [], _expo(), _web())["error"] == "no registered device"


def test_expired_endpoints_are_passed_back():
    assert _go([], [SUB], _expo(), _web(sent=0, expired=[SUB["endpoint"]]))["expired_endpoints"] == [SUB["endpoint"]]
