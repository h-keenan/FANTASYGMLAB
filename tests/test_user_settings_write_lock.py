"""Overlapping account-settings writes keep each other's keys; the lock fails open when Redis is down."""

from __future__ import annotations

import threading
import time

from modules import account_store, redis_cache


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
