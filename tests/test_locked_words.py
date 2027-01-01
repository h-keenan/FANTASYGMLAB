"""Words of every Pro-locked body: one helper, decided by the person's own state and the platform asking."""

from __future__ import annotations

import itertools
import re

import pytest

from modules import locked_words as lw
from services import mobile_api_service as svc

ACTION_FREE = "unlock it"


def _words(state, platform):
    return lw.locked_words(state, platform, ACTION_FREE)


def test_matrix_state_by_platform():
    for state, platform in itertools.product(lw.STATES, lw.PLATFORMS):
        words = _words(state, platform)
        sentence = words["sentence"]
        assert sentence.endswith("unlock it.")
        has_trial_offer = "free trial to" in sentence
        # A trial is offered only to a new free account asking from the app.
        assert has_trial_offer == (state == lw.STATE_FREE_NEW and platform == lw.PLATFORM_APP), (state, platform, sentence)
        assert words["cta"] == (lw.CTA_TRIAL if has_trial_offer else words["cta"])


def test_web_and_unknown_never_promise_a_trial():
    for state in lw.STATES:
        for platform in (lw.PLATFORM_WEB, lw.PLATFORM_UNKNOWN):
            assert "start your free trial" not in _words(state, platform)["sentence"].lower()


def test_each_state_speaks_the_truth_about_itself():
    assert "free trial has ended" in _words(lw.STATE_TRIAL_USED, lw.PLATFORM_APP)["sentence"]
    assert "Pro plan has ended" in _words(lw.STATE_PRO_ENDED, lw.PLATFORM_WEB)["sentence"]
    assert _words(lw.STATE_PRO_ENDED, lw.PLATFORM_WEB)["cta"] == lw.CTA_RESUBSCRIBE
    assert "Create an account" in _words(lw.STATE_GUEST, lw.PLATFORM_APP)["sentence"]
    assert _words(lw.STATE_UNKNOWN, lw.PLATFORM_APP)["sentence"] == "Upgrade to Pro to unlock it."


def test_lock_state_from_profile():
    assert lw.lock_state(is_guest=True, profile={}, profile_ok=True) == lw.STATE_GUEST
    assert lw.lock_state(is_guest=False, profile=None, profile_ok=False) == lw.STATE_UNKNOWN
    assert lw.lock_state(is_guest=False, profile={}, profile_ok=True) == lw.STATE_FREE_NEW
    assert lw.lock_state(is_guest=False, profile={"trial_ends_at": "2026-01-01"}, profile_ok=True) == lw.STATE_TRIAL_USED
    assert lw.lock_state(is_guest=False, profile={"stripe_subscription_status": "canceled"}, profile_ok=True) == lw.STATE_PRO_ENDED
    assert lw.lock_state(is_guest=False, profile={"revenuecat_app_user_id": "rc_1"}, profile_ok=True) == lw.STATE_PRO_ENDED


def test_client_platform():
    origins = ["https://app.example.test"]
    assert lw.client_platform("app", "", origins) == "app"
    assert lw.client_platform("APP", None, origins) == "app"
    assert lw.client_platform("", "https://app.example.test/", origins) == "web"
    assert lw.client_platform("", "https://elsewhere.test", origins) == "unknown"
    assert lw.client_platform("", "", origins) == "unknown"
    assert lw.client_platform("bogus", "", origins) == "unknown"


def test_service_helper_reads_state_once_and_platform(monkeypatch):
    calls = []

    def fake_profile(user):
        calls.append(1)
        return {}, True

    monkeypatch.setattr(svc, "_fetch_trial_profile", fake_profile)
    user = {"id": "u1"}
    token = svc._CLIENT_PLATFORM.set("app")
    try:
        first = svc._locked_upsell(svc._PLAYOFF_ODDS_UPSELL, user)
        second = svc._locked_upsell(svc._DRAFT_CENTER_UPSELL, user)
    finally:
        svc._CLIENT_PLATFORM.reset(token)
    assert first["body"].endswith("Start your free trial to unlock it.")
    assert first["cta"] == lw.CTA_TRIAL
    assert second["body"].endswith("Start your free trial to unlock it.")
    assert len(calls) == 1

    web_token = svc._CLIENT_PLATFORM.set("web")
    try:
        web = svc._locked_upsell(svc._PLAYOFF_ODDS_UPSELL, {"id": "u1", "_lock_state": lw.STATE_FREE_NEW})
    finally:
        svc._CLIENT_PLATFORM.reset(web_token)
    assert "trial" not in web["body"].lower()


def test_guest_and_unreadable_profile(monkeypatch):
    monkeypatch.setattr(svc, "_fetch_trial_profile", lambda user: ({}, False))
    assert svc._locked_upsell(svc._COMMISSIONER_UPSELL, {"id": "u2"})["body"].endswith("Upgrade to Pro to unlock it.")
    guest = svc._locked_upsell(svc._COMMISSIONER_UPSELL, {"id": "u3", "is_anonymous": True})
    assert "Create an account" in guest["body"]
    assert svc._locked_upsell(svc._COMMISSIONER_UPSELL, None)["body"].endswith("Upgrade to Pro to unlock it.")


def test_free_league_cap_uses_its_own_action(monkeypatch):
    monkeypatch.setattr(svc, "_fetch_trial_profile", lambda user: ({"trial_ends_at": "2026-01-01"}, True))
    payload = svc.free_league_locked_payload("L1", {"id": "u4"})
    assert payload["upsell"]["body"].endswith("Your free trial has ended. Upgrade to Pro to use all of your leagues.")


def test_no_base_body_carries_its_own_closing_sentence():
    pattern = re.compile(r"free trial|to unlock|upgrade to pro|go pro", re.IGNORECASE)
    bases = {name: value for name, value in vars(svc).items() if name.endswith("_UPSELL") and isinstance(value, dict)}
    assert len(bases) >= 15
    for name, base in bases.items():
        assert not pattern.search(base["body"]), (name, base["body"])


def test_middleware_hands_the_platform_to_a_threadpool_endpoint():
    from fastapi import FastAPI
    from fastapi.testclient import TestClient

    mini = FastAPI()
    mini.add_middleware(svc._ClientPlatformMiddleware)

    @mini.get("/who")
    def who():  # sync: runs in the threadpool
        return {"platform": svc._CLIENT_PLATFORM.get()}

    client = TestClient(mini)
    assert client.get("/who", headers={"X-Dgm-Client": "app"}).json() == {"platform": "app"}
    assert client.get("/who", headers={"Origin": svc._WEB_APP_ORIGINS[-1]}).json() == {"platform": "web"}
    assert client.get("/who").json() == {"platform": "unknown"}
