"""A test must never leave a real news download running for the next test (see tests/conftest.py)."""

import threading

from modules import news


def _refresh_threads():
    return [t for t in threading.enumerate() if t.name == "dynastygm-news-cache-refresh"]


def test_refresh_never_starts_a_real_download_in_tests():
    assert news.schedule_news_cache_refresh(force=True) is False
    assert _refresh_threads() == []


def test_refresh_still_runs_when_a_test_supplies_the_feed(monkeypatch):
    done = threading.Event()
    monkeypatch.setattr(news, "_NEWS_REFRESH_THREAD", None)
    monkeypatch.setattr(news, "fetch_news", lambda **_kw: done.set())
    assert news.schedule_news_cache_refresh(force=True) is True
    assert done.wait(5)
    news._NEWS_REFRESH_THREAD.join(5)
