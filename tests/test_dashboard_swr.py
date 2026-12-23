"""User-keyed SWR cache of the finished dashboard briefing (modules.dashboard_swr + the endpoint wiring).

tests/conftest.py points modules.redis_cache at a fresh fakeredis per test. The heavy briefing compute is replaced by a counting
stub; the endpoint prologue (profile, roster resolution) and the Free-tier ledger are stubbed so the per-request behaviour
(side effects outside the cache, gating per request) is what is under test."""

from __future__ import annotations

import pytest

from modules import dashboard_swr, swr_cache
from services import mobile_api_service as svc


class Clock:
    def __init__(self) -> None:
        self.now = 2_000_000.0

    def __call__(self) -> float:
        return self.now


@pytest.fixture()
def refreshes(monkeypatch):
    queued: list = []
    monkeypatch.setattr(swr_cache, "_spawn_refresh", queued.append)
    swr_cache._inflight.clear()
    swr_cache._failed_until.clear()
    return queued


def _serve(clock, calls, *, user="u1", fp="fp1", league="L1", lens="Dynasty", defer=False, ent="free"):
    def compute(f):
        calls.append((user, f))
        return {"a": {"who": user, "n": len(calls)}, "fingerprint": f}

    return dashboard_swr.serve(
        user_id=user, league_id=league, roster_id="1", lens=lens, defer_trade_ideas=defer, entitlement=ent,
        fingerprint=fp, compute=compute, clock=clock,
    )


def test_hit_serves_cached_bundle_without_recompute(refreshes):
    clock, calls = Clock(), []
    first, stale = _serve(clock, calls)
    clock.now += 30
    second, stale2 = _serve(clock, calls)
    assert first == second and stale is None and stale2 is None
    assert len(calls) == 1 and refreshes == []


def test_stale_entry_served_instantly_and_refreshed_in_background(refreshes):
    clock, calls = Clock(), []
    _serve(clock, calls)
    clock.now += dashboard_swr.FRESH_TTL_SECONDS + 5
    served, stale_as_of = _serve(clock, calls)
    assert served["a"]["n"] == 1 and stale_as_of is None  # same fingerprint: served as is, no marker
    assert len(calls) == 1 and len(refreshes) == 1
    refreshes.pop()()
    assert len(calls) == 2
    assert _serve(clock, calls)[0]["a"]["n"] == 2


def test_single_flight_one_refresh_for_concurrent_stale_requests(refreshes):
    clock, calls = Clock(), []
    _serve(clock, calls)
    clock.now += dashboard_swr.FRESH_TTL_SECONDS + 5
    for _ in range(5):
        _serve(clock, calls)
    assert len(refreshes) == 1 and len(calls) == 1


def test_user_isolation_never_serves_another_users_briefing(refreshes):
    clock, calls = Clock(), []
    a, _ = _serve(clock, calls, user="alice")
    b, _ = _serve(clock, calls, user="bob")
    assert a["a"]["who"] == "alice" and b["a"]["who"] == "bob"
    assert [c[0] for c in calls] == ["alice", "bob"]
    assert _serve(clock, calls, user="alice")[0]["a"]["who"] == "alice"
    assert len(calls) == 2


def test_key_separates_lens_defer_flag_entitlement_and_league(refreshes):
    clock, calls = Clock(), []
    _serve(clock, calls)
    _serve(clock, calls, lens="Redraft")
    _serve(clock, calls, defer=True)
    _serve(clock, calls, ent="pro")
    _serve(clock, calls, league="L2")
    assert len(calls) == 5


def test_fingerprint_change_serves_previous_marked_stale_and_refreshes(refreshes):
    clock, calls = Clock(), []
    _serve(clock, calls, fp="fp1")
    served, stale_as_of = _serve(clock, calls, fp="fp2")
    assert served["a"]["n"] == 1  # the previous briefing, instantly
    assert stale_as_of and stale_as_of.endswith("+00:00")
    assert len(refreshes) == 1
    refreshes.pop()()
    fresh, marker = _serve(clock, calls, fp="fp2")
    assert marker is None and fresh["fingerprint"] == "fp2"


def test_write_endpoint_version_bump_invalidates(monkeypatch, refreshes):
    monkeypatch.setenv("DASHBOARD_SWR_CACHE", "1")
    clock, calls = Clock(), []
    _serve(clock, calls)
    dashboard_swr.bump_version("u1", "L1")
    _serve(clock, calls)
    assert len(calls) == 2  # synchronous recompute, not the pre-write briefing
    dashboard_swr.bump_version("other", "L1")
    _serve(clock, calls)
    assert len(calls) == 2


def test_flag_default_off(monkeypatch):
    monkeypatch.delenv("DASHBOARD_SWR_CACHE", raising=False)
    assert dashboard_swr.enabled() is False
    for v in ("1", "true", "On"):
        monkeypatch.setenv("DASHBOARD_SWR_CACHE", v)
        assert dashboard_swr.enabled() is True
    monkeypatch.setenv("DASHBOARD_SWR_CACHE", "0")
    assert dashboard_swr.enabled() is False


# --- endpoint wiring -------------------------------------------------------------------------------------------------


class Endpoint:
    def __init__(self, monkeypatch, entitlement="free"):
        self.computes = []
        self.claims = []
        self.touches = []
        self.profile_calls = 0
        self.fp = "fp1"
        self.allowed = True
        self.entitlement = entitlement
        mp = monkeypatch
        mp.setattr(svc.auth_supabase, "get_supabase_config", lambda: {})
        mp.setattr(svc.league_prewarm, "touch", lambda *a, **k: self.touches.append(a))
        mp.setattr(svc, "_fetch_profile_fields", self._profile)
        mp.setattr(svc, "_resolve_my_roster", lambda *a, **k: ({"roster_id": 1, "players": ["p1"]}, ""))
        mp.setattr(svc.league_value_settings, "league_state_fingerprint", lambda *a, **k: self.fp)
        mp.setattr(svc, "_compute_dashboard_body", self._body)
        mp.setattr(svc, "_free_trade_idea_cap", lambda uid, **k: (0, 1))
        mp.setattr(svc.free_tier_ledger, "claim_trade_ideas", self._claim)

    def _profile(self, *a, **k):
        self.profile_calls += 1
        return {"entitlement": self.entitlement}

    def _claim(self, user_id, ids, cap):
        self.claims.append((user_id, tuple(ids)))
        return list(ids) if self.allowed else []

    def _body(self, *, variants, is_premium, **kw):
        self.computes.append(variants)
        if not variants:
            return {"plain": True, "premium": is_premium}
        return {
            "a": {"items": ["trade", "waiver"], "entitlement": {"is_premium": is_premium}},
            "b": None if is_premium else {"items": ["waiver"], "entitlement": {"is_premium": False}},
            "headline_id": "" if is_premium else "idea-1",
        }

    def call(self, user="u1"):
        return svc.get_league_dashboard(league_id="L1", lens="Dynasty", defer_trade_ideas=False, user={"id": user})


def test_flag_off_runs_the_plain_path_and_never_touches_redis(monkeypatch):
    monkeypatch.delenv("DASHBOARD_SWR_CACHE", raising=False)
    ep = Endpoint(monkeypatch)
    monkeypatch.setattr(dashboard_swr, "serve", lambda **k: pytest.fail("cache used with flag off"))
    assert ep.call() == {"plain": True, "premium": False}
    assert ep.computes == [False]


def test_side_effects_run_per_request_on_a_cache_hit(monkeypatch, refreshes):
    monkeypatch.setenv("DASHBOARD_SWR_CACHE", "1")
    ep = Endpoint(monkeypatch)
    r1, r2, r3 = ep.call(), ep.call(), ep.call()
    assert ep.computes == [True]  # one compute, three requests
    assert len(ep.claims) == 3 and len(ep.touches) == 3 and ep.profile_calls == 3
    assert r1 == r2 == r3 and "stale_as_of" not in r1


def test_free_gating_is_decided_per_request_not_cached(monkeypatch, refreshes):
    monkeypatch.setenv("DASHBOARD_SWR_CACHE", "1")
    ep = Endpoint(monkeypatch)
    assert ep.call()["items"] == ["trade", "waiver"]
    ep.allowed = False  # the ledger pool is now exhausted
    assert ep.call()["items"] == ["waiver"]
    ep.allowed = True
    assert ep.call()["items"] == ["trade", "waiver"]
    assert len(ep.computes) == 1


def test_premium_never_claims_and_entitlement_change_is_a_different_key(monkeypatch, refreshes):
    monkeypatch.setenv("DASHBOARD_SWR_CACHE", "1")
    ep = Endpoint(monkeypatch, entitlement="free")
    ep.call()
    ep.entitlement = "pro"
    ep.claims.clear()
    out = ep.call()
    assert out["entitlement"]["is_premium"] is True and ep.claims == []
    assert ep.computes == [True, True]  # the upgrade did not reuse the Free entry


def test_endpoint_marks_previous_briefing_when_league_changed(monkeypatch, refreshes):
    monkeypatch.setenv("DASHBOARD_SWR_CACHE", "1")
    ep = Endpoint(monkeypatch)
    ep.call()
    ep.fp = "fp2"  # roster move
    out = ep.call()
    assert out["stale_as_of"] and len(refreshes) == 1
    refreshes.pop()()
    assert "stale_as_of" not in ep.call()


def test_endpoint_user_isolation(monkeypatch, refreshes):
    monkeypatch.setenv("DASHBOARD_SWR_CACHE", "1")
    ep = Endpoint(monkeypatch)
    ep.call("alice")
    ep.call("bob")
    assert ep.computes == [True, True]


def test_early_empty_response_is_returned_not_cached(monkeypatch, refreshes):
    monkeypatch.setenv("DASHBOARD_SWR_CACHE", "1")
    ep = Endpoint(monkeypatch)

    def body(*, variants, empty_response, **kw):
        ep.computes.append(variants)
        raise svc._EarlyDashboard(empty_response("no_player_data"))

    monkeypatch.setattr(svc, "_compute_dashboard_body", body)
    for _ in range(2):
        out = ep.call()
        assert out["reason"] == "no_player_data" and out["items"] == []
    assert len(ep.computes) == 2  # recomputed each time
