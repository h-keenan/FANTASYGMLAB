from __future__ import annotations

from datetime import datetime, timezone

import pytest

from modules import auth_account_census as c

NOW = datetime(2026, 12, 15, 12, 0, tzinfo=timezone.utc).timestamp()


def iso(offset_s: float) -> str:
    return datetime.fromtimestamp(NOW - offset_s, tz=timezone.utc).isoformat()


def user(uid, age, *, email="", provider="email", anon=False, ident_age=None, meta=None, app_meta=None, banned=None):
    ident_age = age if ident_age is None else ident_age
    idents = [] if anon else [{"provider": provider, "created_at": iso(ident_age)}]
    return {
        "id": uid,
        "email": email,
        "created_at": iso(age),
        "is_anonymous": anon,
        "identities": idents,
        "app_metadata": {"provider": provider, **(app_meta or {})},
        "user_metadata": meta or {},
        "banned_until": banned,
    }


USERS = [
    user("a", 600, email="a@real.io"),
    user("b", 3 * 86400, email="", provider="apple"),  # no email, still permanent
    user("c", 100, anon=True, provider="anonymous"),
    user("d", 2 * 86400, email="d@real.io", provider="google", ident_age=86400),  # guest upgraded 1 day ago
    user("e", 50, email="qa@example.com"),
    user("f", 50, email="x@yawcompany.com"),
    user("g", 50, email="t@real.io", app_meta={"test": True}),
    user("h", 40 * 86400, email="h@real.io"),
]


def fetcher_for(users):
    def fetch(page, per_page):
        return users[(page - 1) * per_page : page * per_page]

    return fetch


@pytest.fixture(autouse=True)
def _reset():
    c.reset_cache()


def test_missing_email_is_not_anonymous():
    rec = c.classify(USERS[1])
    assert rec["kind"] == "permanent" and rec["provider"] == "apple"
    assert c.classify(USERS[2])["kind"] == "anonymous"


def test_internal_rule():
    assert c.is_internal(USERS[4]) and c.is_internal(USERS[5]) and c.is_internal(USERS[6])
    assert not c.is_internal(USERS[0])


def test_census_counts_and_windows():
    census = c.get_census(now=NOW, fetcher=fetcher_for(USERS))
    assert census["available"] and census["accounts_read"] == 8
    assert census["total_permanent"] == 4  # a, b, d, h
    assert census["total_anonymous"] == 1
    assert census["excluded"]["internal_test_permanent"] == 3
    assert census["permanent_by_provider"] == {"email": 2, "google": 1, "apple": 1, "other": 0}
    w = census["windows"]
    assert w["1h"]["new_permanent"] == 1 and w["1h"]["new_anonymous"] == 1
    assert w["24h"]["new_permanent"] == 1
    assert w["7d"]["new_permanent"] == 3
    assert w["30d"]["new_permanent"] == 3 and w["30d"]["new_permanent_previous"] == 1
    assert w["24h"]["guest_conversions"] == 1 and census["total_guest_conversions"] == 1
    assert w["7d"]["new_permanent_by_provider"]["apple"] == 1
    assert len(census["daily_history"]) == 30
    assert sum(d["new_permanent"] for d in census["daily_history"]) == 3


def test_no_identifiers_in_output():
    text = repr(c.get_census(now=NOW, fetcher=fetcher_for(USERS)))
    for needle in ("@real.io", "a@", "qa@example.com"):
        assert needle not in text
    assert "example.com" in text  # only the configured domain list


def test_pagination_and_cache(monkeypatch):
    monkeypatch.setattr(c, "PAGE_SIZE", 3)
    calls = []

    def fetch(page, per_page):
        calls.append(page)
        return USERS[(page - 1) * per_page : page * per_page]

    first = c.get_census(now=NOW, fetcher=fetch)
    assert first["accounts_read"] == 8 and calls == [1, 2, 3]
    c.get_census(now=NOW + 10, fetcher=fetch)
    assert calls == [1, 2, 3]  # cached


def test_incremental_refresh_stops_early(monkeypatch):
    monkeypatch.setattr(c, "PAGE_SIZE", 2)
    newest_first = sorted(USERS, key=lambda u: c.parse_ts(u["created_at"]), reverse=True)
    calls = []

    def fetch(page, per_page):
        calls.append(page)
        return newest_first[(page - 1) * per_page : page * per_page]

    c.get_census(now=NOW, fetcher=fetch)
    calls.clear()
    new = user("z", 5, email="z@real.io")
    newest_first.insert(0, new)
    later = NOW + c.CACHE_TTL_S + 1
    census = c.get_census(now=later, fetcher=fetch)
    assert census["refresh_mode"] == "incremental" and census["accounts_read"] == 9
    assert len(calls) < 5  # never a full walk (9 users, page size 2)


def test_failure_is_soft():
    out = c.get_census(now=NOW, fetcher=lambda p, n: None)
    assert out["available"] is False


def test_reconcile():
    census = c.get_census(now=NOW, fetcher=fetcher_for(USERS))
    rec = c.reconcile_with_events(census, {"signup_events_distinct": 0, "accounts_created_registered": 1}, window_key="30d")
    assert rec["auth_permanent_accounts"] == 3 and rec["gap_vs_signup_events"] == 3 and rec["gap_vs_acquisition"] == 2


def test_backfill_rows_have_no_invented_fields():
    import importlib.util, pathlib

    spec = importlib.util.spec_from_file_location("bf", pathlib.Path(__file__).parents[1] / "scripts/backfill_account_acquisition_from_auth.py")
    bf = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(bf)
    rows = bf.build_rows(USERS)
    assert len(rows) == 8
    allowed = {"user_id", "is_guest", "signup_method", "platform", "account_created_at"}
    assert all(set(r) == allowed for r in rows)
    assert next(r for r in rows if r["user_id"] == "c")["signup_method"] == "guest"
