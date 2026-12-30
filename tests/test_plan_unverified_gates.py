"""A failed plan lookup is never Free: gated routes answer a retryable 503, not the paywall or a Free limit."""

from __future__ import annotations

import pytest
from fastapi import Depends
from fastapi.testclient import TestClient

from services import mobile_api_service as svc

ERROR = {"entitlement": "free", "sleeper_username": "", "status": "error"}
FREE = {"entitlement": "free", "sleeper_username": "x", "status": "ok"}
PRO = {"entitlement": "premium", "sleeper_username": "x", "status": "ok"}


def test_profile_is_pro_raises_on_a_failed_read_and_never_grants_pro():
    with pytest.raises(svc._GatePlanUnverified):
        svc._profile_is_pro(ERROR)
    assert svc._profile_is_pro(FREE) is False
    assert svc._profile_is_pro(PRO) is True
    # No signed-in id means no read was made: a plain Free caller, as before.
    assert svc._profile_is_pro({}) is False


def test_require_pro_follows_the_plan_and_raises_when_unknown(monkeypatch):
    user = {"id": "u1", "_access_token": "t"}
    monkeypatch.setattr(svc, "_fetch_profile_fields", lambda *a, **k: ERROR)
    with pytest.raises(svc._GatePlanUnverified):
        svc._require_pro(user)
    monkeypatch.setattr(svc, "_fetch_profile_fields", lambda *a, **k: FREE)
    assert svc._require_pro({"id": "u1"}) is False
    monkeypatch.setattr(svc, "_fetch_profile_fields", lambda *a, **k: PRO)
    assert svc._require_pro({"id": "u2"}) is True


def test_gated_routes_answer_a_retryable_503_with_a_plain_sentence(monkeypatch):
    monkeypatch.setattr(svc, "_fetch_profile_fields", lambda *a, **k: ERROR)
    probe = "/__test/plan-probe"

    @svc.app.get(probe)
    def _probe(user: dict = Depends(lambda: {"id": "u1", "_access_token": "t"})):
        return {"pro": svc._require_pro(user)}

    try:
        response = TestClient(svc.app, raise_server_exceptions=False).get(probe)
    finally:
        svc.app.router.routes = [r for r in svc.app.router.routes if getattr(r, "path", "") != probe]
    assert response.status_code == 503
    body = response.json()
    assert body["ok"] is False
    assert body["reason"] == "plan_unverified" and body["retryable"] is True
    assert body["error"] == svc.PLAN_UNVERIFIED_MESSAGE
    assert response.headers["Retry-After"] == "2"
    # Not the paywall: no upsell and no is_premium field for a client to render as a lock.
    assert "upsell" not in body and "is_premium" not in body


def test_message_is_short_plain_and_has_no_dash():
    assert "—" not in svc.PLAN_UNVERIFIED_MESSAGE
    assert "retry" not in svc.PLAN_UNVERIFIED_MESSAGE.lower()


def test_every_hard_gate_goes_through_the_shared_check():
    """No gated route may read the entitlement straight off a profile: the shared check is the only door."""

    import re
    from pathlib import Path

    src = Path(svc.__file__).read_text()
    direct = re.findall(r'premium\.is_at_least\(\s*profile\.get\("entitlement"\)', src)
    # The shared check itself, the league-cap helpers (fail open on purpose) and _caller_plan's own read.
    assert len(direct) <= 4, direct
