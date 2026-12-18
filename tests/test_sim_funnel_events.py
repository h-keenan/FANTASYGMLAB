"""Server-side practice-season funnel events: shape, idempotency, never blocking the game action."""

from modules import launch_analytics as la
from modules.sim import game_funnel_events as fe


def _capture(monkeypatch):
    calls = []
    monkeypatch.setattr(la, "_spawn_background", lambda fn: fn())
    monkeypatch.setattr(la, "track_event", lambda event, **kw: calls.append((event, kw)) or True)
    return calls


def test_started_event_shape_has_no_raw_identity(monkeypatch):
    calls = _capture(monkeypatch)
    fe.game_started("user-123", "g1")
    (event, kw), = calls
    props = kw["props"]
    assert event == "feature_use"
    assert props["feature"] == "sim_game" and props["action"] == "started"
    assert kw["once_key"] == "sim:g1:started"
    assert "user-123" not in repr(kw["state"].get(la.SESSION_ANON_KEY))
    assert kw["state"][la.SESSION_ANON_KEY] == la.hash_account_id("user-123")


def test_week_and_season_finished(monkeypatch):
    calls = _capture(monkeypatch)
    fe.weeks_played("u", "g1", 17, "playoffs", "offseason", 1)
    actions = [(c[1]["props"]["action"], c[1]["props"].get("week")) for c in calls]
    assert actions == [("week_advanced", 17), ("season_finished", 17)]


def test_no_finish_when_already_finished_or_still_playing(monkeypatch):
    calls = _capture(monkeypatch)
    fe.weeks_played("u", "g1", 5, "in_season", "in_season", 1)
    fe.weeks_played("u", "g1", 18, "complete", "complete", 1)
    assert [c[1]["props"]["action"] for c in calls] == ["week_advanced", "week_advanced"]


def test_same_week_has_same_once_key_so_retries_dedupe(monkeypatch):
    calls = _capture(monkeypatch)
    fe.weeks_played("u", "g1", 2, "in_season", "in_season", 1)
    fe.weeks_played("u", "g1", 2, "in_season", "in_season", 1)
    assert len({c[1]["once_key"] for c in calls}) == 1


def test_once_key_dedupes_through_real_track_event(monkeypatch, tmp_path):
    monkeypatch.setattr(la, "_spawn_background", lambda fn: fn())
    monkeypatch.setattr(la, "_writes_enabled", lambda: True)
    monkeypatch.setattr(la, "analytics_path", lambda: tmp_path / "a.jsonl")
    monkeypatch.setattr(la, "_queue_supabase_write", lambda payload: None)
    la.clear_emitted(prefix="")
    fe.game_started("u", "dedupe-g")
    fe.game_started("u", "dedupe-g")
    assert len((tmp_path / "a.jsonl").read_text().splitlines()) == 1


def test_failures_are_swallowed(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("down")

    monkeypatch.setattr(la, "_spawn_background", lambda fn: fn())
    monkeypatch.setattr(la, "track_event", boom)
    fe.game_started("u", "g")
    fe.weeks_played("u", "g", 1, "in_season", "complete", 1)
    monkeypatch.setattr(la, "_spawn_background", boom)
    fe.game_started("u", "g")


def test_blank_user_emits_nothing(monkeypatch):
    calls = _capture(monkeypatch)
    fe.game_started("", "g")
    assert calls == []
