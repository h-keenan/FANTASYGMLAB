"""Overlapping account-settings writes keep each other's keys; the lock fails open when Redis is down."""

from __future__ import annotations

import threading
import time

from modules import account_store, manual_leagues, redis_cache


class _DownRedis:
    def set(self, *a, **k):
        raise redis_cache.RedisError("down")


def test_overlapping_read_modify_write_keeps_both_keys(monkeypatch):
    store = {"settings": {}}

    def fetch(config, token, *, user_id):
        snapshot = dict(store["settings"])
        time.sleep(0.05)
        return {"settings": snapshot}, ""

    def upsert(config, token, payload):
        store["settings"] = dict(payload["settings"])
        return True, ""

    def writer(key):
        with account_store.user_settings_write_lock("u1"):
            current, _ = fetch({}, "", user_id="u1")
            settings = dict(current["settings"])
            settings[key] = True
            upsert({}, "", {"settings": settings})

    threads = [threading.Thread(target=writer, args=(k,)) for k in ("a", "b", "c")]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert set(store["settings"]) == {"a", "b", "c"}


def test_lock_fails_open_when_redis_is_down():
    redis_cache.set_redis_client_for_testing(_DownRedis())
    try:
        ran = []
        with account_store.user_settings_write_lock("u2"):
            ran.append(True)
        assert ran == [True]
    finally:
        redis_cache.reset_redis_client_for_testing()


def test_lock_key_is_released_after_the_write(monkeypatch):
    import fakeredis

    fake = fakeredis.FakeRedis(server=fakeredis.FakeServer())
    redis_cache.set_redis_client_for_testing(fake)
    try:
        with account_store.user_settings_write_lock("u3"):
            assert fake.exists("lock:user_settings:u3")
        assert not fake.exists("lock:user_settings:u3")
    finally:
        redis_cache.reset_redis_client_for_testing()


def _settings_store(monkeypatch, settings):
    store = {"settings": dict(settings)}

    def fetch(config, token, *, user_id):
        snapshot = dict(store["settings"])
        time.sleep(0.03)
        return {"settings": snapshot}, ""

    def upsert(config, token, payload):
        store["settings"] = dict(payload["settings"])
        return True, ""

    monkeypatch.setattr(account_store, "fetch_user_settings", fetch)
    monkeypatch.setattr(account_store, "upsert_user_settings", upsert)
    return store


def test_two_typed_in_teams_saved_at_once_are_both_kept_with_the_other_settings(monkeypatch):
    store = _settings_store(monkeypatch, {"theme_mode": "dark"})
    threads = [
        threading.Thread(target=manual_leagues.store_record, args=({}, "", "u4", key, {"name": key})) for key in ("m1", "m2")
    ]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert set(store["settings"][manual_leagues.SETTINGS_KEY]) == {"m1", "m2"}
    assert store["settings"]["theme_mode"] == "dark"


def test_store_record_refuses_a_team_over_the_limit_and_never_brings_a_deleted_one_back(monkeypatch):
    full = {f"m{i}": {"name": "x"} for i in range(manual_leagues.MAX_MANUAL_LEAGUES)}
    store = _settings_store(monkeypatch, {manual_leagues.SETTINGS_KEY: full})
    assert manual_leagues.store_record({}, "", "u5", "new", {"name": "n"}) == (False, "too_many")
    assert manual_leagues.store_record({}, "", "u5", "m0", None) == (True, "")
    assert manual_leagues.store_record({}, "", "u5", "m0", {"name": "n"}, must_exist=True) == (False, "not_found")
    assert "m0" not in store["settings"][manual_leagues.SETTINGS_KEY]
