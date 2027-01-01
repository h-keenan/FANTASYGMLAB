from __future__ import annotations

import json

from modules import onboarding_funnel as of

DAY = 86400.0
NOW = 1_800_000_000.0
D0 = NOW - (NOW % DAY)


def row(event, ts, anon="", acct="", platform="web", **props):
    return {
        "event": event,
        "ts": ts,
        "anon_id": anon,
        "user_key": acct,
        "account_hash": acct,
        "session_key": anon,
        "environment": "production",
        "props": {"platform": platform, **props},
    }


def steps(out):
    return {s["step"]: s for s in out["steps"]}


def test_sequential_funnel_stitches_guest_to_registered_and_requires_order():
    # Definition changed 2026-12-31: sign-up is measured beside the chain, not inside it.
    rows = [
        # p1: full path; guest (anon only) imports first, then registers (anon+acct row), then views a league as the account.
        row("page_view", D0 + 1, anon="a1", route="/", utm_source="tiktok"),
        row("feature_use", D0 + 2, anon="a1", feature="onboarding", action="step_viewed", step="value"),
        row("feature_use", D0 + 3, anon="a1", feature="onboarding", action="step_viewed", step="connect"),
        row("league_import_started", D0 + 4, anon="a1", provider="sleeper"),
        row("league_import_completed", D0 + 5, anon="a1", provider="sleeper"),
        row("signup_completed", D0 + 6, anon="a1", acct="acct_1", signup_method="google"),
        row("dashboard_reached", D0 + 7, acct="acct_1"),
        # p2: visits, starts import, fails, never recovers.
        row("page_view", D0 + 1, anon="a2", route="/"),
        row("league_import_started", D0 + 2, anon="a2", provider="espn"),
        row("league_import_failed", D0 + 3, anon="a2", provider="espn", reason="private_league"),
        # p3: views a league BEFORE signing up: still counts as viewed (sign-up is no longer a chain step).
        row("page_view", D0 + 1, anon="a3", route="/pricing"),
        row("league_import_started", D0 + 2, anon="a3", provider="sleeper"),
        row("league_import_completed", D0 + 3, anon="a3", provider="sleeper"),
        row("dashboard_reached", D0 + 4, anon="a3"),
        row("signup_completed", D0 + 9, anon="a3", acct="acct_3"),
    ]
    out = of.build_onboarding_conversion(rows, now=D0 + 100)
    s = steps(out)
    assert s["visit"]["persons"] == 3
    assert s["import_started"]["persons"] == 3
    assert s["import_completed"]["persons"] == 2
    assert s["signup_completed"]["persons"] == 2
    assert s["signup_completed"]["in_chain"] is False
    assert s["first_league_view"]["persons"] == 2  # p1 and p3 (p3 viewed before registering)
    assert s["first_league_view"]["ever_reached_any_order"] == 2
    branch = {b["step"]: b["persons"] for b in out["onboarding_branch"]}
    assert branch == {"onboarding_started": 1, "onboarding_connect": 1, "import_started": 1, "import_completed": 1}
    assert out["imports"]["by_provider"]["espn"]["stranded_persons"] == 1
    assert out["imports"]["by_provider"]["espn"]["failure_reasons"] == [{"key": "private_league", "count": 1}]
    assert out["imports"]["by_provider"]["sleeper"]["completed_persons"] == 2


def test_abandoned_recovered_and_unknown_provider_buckets():
    rows = [
        row("league_import_started", D0 + 1, anon="a1", provider="sleeper"),  # abandoned
        row("league_import_started", D0 + 1, anon="a2", provider="sleeper"),
        row("league_import_failed", D0 + 2, anon="a2", provider="sleeper", reason="user_not_found", error_class="http_401"),
        row("league_import_completed", D0 + 3, anon="a2", provider="espn"),  # recovered via another provider
        row("league_import_failed", D0 + 2, anon="a3", reason="exception"),  # legacy row with no provider
        row("feature_use", D0 + 2, anon="a4", feature="league_connect", action="completed", source_surface="espn", platform="ios"),
    ]
    out = of.build_onboarding_conversion(rows, now=D0 + 100)
    sleeper = out["imports"]["by_provider"]["sleeper"]
    assert sleeper["abandoned_after_start_persons"] == 1
    assert sleeper["recovered_after_failure_persons"] == 1
    assert out["imports"]["by_provider"]["unknown"]["stranded_persons"] == 1
    assert sleeper["failure_error_classes"] == [{"key": "http_401", "count": 1}]
    assert out["imports"]["by_provider"]["espn"]["completed_persons"] == 2  # new event + legacy mobile league_connect


def test_pages_attribution_platform_coverage_and_diagnostics():
    rows = [
        row("page_view", D0 + 1, anon="a1", route="/try/trade", utm_source="tiktok", utm_campaign="c1"),
        row("page_view", D0 + 2, anon="a1", route="/connect-league"),
        row("page_view", D0 + 1, anon="a2", route="/", referrer_host="google.com"),
        row("session_started", D0 + 1, anon="m1", platform="ios", source_surface="app_open"),
    ]
    out = of.build_onboarding_conversion(rows, now=D0 + 100, excluded={"test_environment_rows": 4}, accounts_available=False)
    assert {"key": "/try/trade", "count": 1} in out["pages"]["entry"]
    assert {"key": "/connect-league", "count": 1} in out["pages"]["last_observed"]
    channels = {c["channel"]: c for c in out["attribution"]["by_channel"]}
    assert channels["tiktok"]["persons"] == 1 and channels["referrer:google.com"]["persons"] == 1
    assert out["platforms"]["ios"]["events"] == 1 and out["platforms"]["ios"]["diagnosis"] == "events_present"
    assert out["platforms"]["android"]["diagnosis"].startswith("no_events_in_window")
    diag = out["diagnostics"]
    assert diag["excluded"]["test_environment_rows"] == 4 and diag["account_acquisition_available"] is False
    assert "signup_completed" in diag["expected_events_with_zero_rows"]


def test_output_is_aggregates_only():
    rows = [
        row("page_view", D0 + 1, anon="anon_SECRET_ID", acct="acct_SECRET_KEY", route="/"),
        row("league_import_failed", D0 + 2, anon="anon_SECRET_ID", provider="sleeper", reason="user_not_found"),
    ]
    blob = json.dumps(of.build_onboarding_conversion(rows, now=D0 + 100))
    assert "SECRET" not in blob


# ---- sign-ups: order-independent view and the Auth census (2026-12 zero-signup fix) -------------------------------

from modules import auth_account_census as census_mod  # noqa: E402


def _census(users, now=NOW):
    return {**census_mod.build_census([census_mod.classify(u) for u in users], now=now), "available": True,
            "source": "supabase_auth_admin", "generated_at": "2026-12-27T00:00:00Z"}


def _auth_user(created, provider="email", anonymous=False):
    iso = __import__("datetime").datetime.fromtimestamp(created, tz=__import__("datetime").timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    user = {"id": f"id{created}", "created_at": iso, "email": "x@gmail.com",
            "app_metadata": {"provider": provider, "providers": [provider]},
            "identities": [{"provider": provider, "created_at": iso}]}
    if anonymous:
        user.update({"is_anonymous": True, "email": "", "identities": [], "app_metadata": {"provider": "anonymous"}})
    return user


def test_signup_before_import_is_counted_on_its_own_and_any_order():
    rows = [
        row("page_view", D0 + 1, anon="a1", route="/"),
        row("signup_completed", D0 + 2, anon="a1", acct="acct_1", signup_method="email"),
        row("league_import_started", D0 + 3, acct="acct_1", provider="sleeper"),
        row("league_import_completed", D0 + 4, acct="acct_1", provider="sleeper"),
    ]
    out = of.build_onboarding_conversion(rows, now=D0 + 100, window_key="all")
    assert steps(out)["signup_completed"]["persons"] == 1  # measured on its own (definition change 2026-12-31)
    assert steps(out)["signup_completed"]["ever_reached_any_order"] == 1
    assert out["signups_any_order"]["signed_up_before_import"] == 1
    assert out["signups_any_order"]["persons_total"] == 1


def test_signup_without_import_counts_as_never_imported():
    rows = [
        row("page_view", D0 + 1, anon="a1", route="/"),
        row("signup_completed", D0 + 2, anon="a1", acct="acct_1", signup_method="google"),
    ]
    out = of.build_onboarding_conversion(rows, now=D0 + 100, window_key="all")
    assert steps(out)["signup_completed"]["persons"] == 1
    assert out["signups_any_order"] == {**out["signups_any_order"], "signed_up_never_imported": 1,
                                        "signed_up_before_import": 0, "signed_up_after_import": 0}


def test_guest_upgrade_imports_as_guest_then_signs_up_is_after_import():
    rows = [
        row("page_view", D0 + 1, anon="a1", route="/"),
        row("league_import_started", D0 + 2, anon="a1", provider="sleeper"),
        row("league_import_completed", D0 + 3, anon="a1", provider="sleeper"),
        row("signup_completed", D0 + 4, anon="a1", acct="acct_1", signup_method="apple"),
    ]
    out = of.build_onboarding_conversion(rows, now=D0 + 100, window_key="all")
    assert steps(out)["signup_completed"]["persons"] == 1
    assert out["signups_any_order"]["signed_up_after_import"] == 1
    assert out["signups_any_order"]["persons_total"] == 1  # one stitched person, not two


def test_auth_signups_from_census_by_creation_time_guests_separate():
    users = [_auth_user(NOW - 100), _auth_user(NOW - 200, "google"), _auth_user(NOW - 300, anonymous=True),
             _auth_user(NOW - 3 * DAY)]
    out = of.build_onboarding_conversion([], now=NOW, window_key="24h", account_census=_census(users))
    auth = out["auth_signups"]
    assert auth["available"] is True and auth["source"] == "supabase_auth_admin"
    assert auth["new_permanent_accounts"] == 2 and auth["new_guest_accounts"] == 1
    sign_step = steps(out)["signup_completed"]
    assert sign_step["auth_new_permanent_accounts"] == 2 and sign_step["auth_source"] == "supabase_auth_admin"
    wk = of.build_onboarding_conversion([], now=NOW, window_key="7d", account_census=_census(users))
    assert wk["auth_signups"]["new_permanent_accounts"] == 3
    allw = of.build_onboarding_conversion([], now=NOW, window_key="all", account_census=_census(users))
    assert allw["auth_signups"]["new_permanent_accounts"] == 3


def test_auth_unavailable_is_unavailable_never_zero():
    for census in (None, {"available": False, "reason": "Supabase Auth admin listing failed."}):
        out = of.build_onboarding_conversion([], now=NOW, window_key="7d", account_census=census)
        assert out["auth_signups"]["available"] is False
        assert out["auth_signups"]["new_permanent_accounts"] is None
        assert out["auth_signups"]["reason"]
        assert steps(out)["signup_completed"]["auth_new_permanent_accounts"] is None


def test_auth_signups_and_any_order_carry_no_identifiers():
    rows = [row("signup_completed", D0 + 1, anon="anon_SECRET_ID", acct="acct_SECRET_KEY", signup_method="email")]
    users = [_auth_user(NOW - 10)]
    blob = json.dumps(of.build_onboarding_conversion(rows, now=NOW, window_key="24h", account_census=_census(users)))
    for needle in ("SECRET", "x@gmail.com", f"id{int(NOW - 10)}"):
        assert needle not in blob
