"""Practice-season funnel events: sim-side hooks (pure, injected emitter) and the real emitter."""

from modules import launch_analytics as la
from modules import practice_funnel_emitter as em
from modules.sim import game_funnel_events as fe


def _capture(monkeypatch):
    calls = []
    monkeypatch.setattr(la, "_spawn_background", lambda fn: fn())
    monkeypatch.setattr(la, "track_event", lambda event, **kw: calls.append((event, kw)) or True)
    return calls


def test_sim_hooks_call_injected_emitter():
    seen = []
    emit = lambda *a: seen.append(a)  # noqa: E731
    fe.game_started(emit, "u", "g1")
    fe.weeks_played(emit, "u", "g1", 17, "playoffs", "offseason", 1)
    assert [(a[2], a[3]) for a in seen] == [("started", None), ("week_advanced", 17), ("season_finished", 17)]


def test_no_finish_when_already_finished_or_still_playing():
    seen = []
    emit = lambda *a: seen.append(a)  # noqa: E731
    fe.weeks_played(emit, "u", "g1", 5, "in_season", "in_season", 1)
    fe.weeks_played(emit, "u", "g1", 18, "complete", "complete", 1)
    assert [a[2] for a in seen] == ["week_advanced", "week_advanced"]


def test_none_or_raising_emitter_never_breaks_the_game_action():
    fe.game_started(None, "u", "g")
    fe.weeks_played(None, "u", "g", 1, "in_season", "complete", 1)

    def boom(*a):
        raise RuntimeError("down")

    fe.game_started(boom, "u", "g")
    fe.weeks_played(boom, "u", "g", 1, "in_season", "complete", 1)


def test_emitter_event_shape_has_no_raw_identity(monkeypatch):
    calls = _capture(monkeypatch)
    em.emit("user-123", "g1", "started", None, "started")
    (event, kw), = calls
    props = kw["props"]
    assert event == "feature_use"
    assert props["feature"] == "sim_game" and props["action"] == "started"
    assert kw["once_key"] == "sim:g1:started"
    assert kw["state"][la.SESSION_ANON_KEY] == la.hash_account_id("user-123")
    assert "user-123" not in repr(props)


def test_emitter_carries_week(monkeypatch):
    calls = _capture(monkeypatch)
    em.emit("u", "g1", "week_advanced", 3, "week:1:3")
    assert calls[0][1]["props"]["week"] == 3


def test_once_key_dedupes_through_real_track_event(monkeypatch, tmp_path):
    monkeypatch.setattr(la, "_spawn_background", lambda fn: fn())
    monkeypatch.setattr(la, "_writes_enabled", lambda: True)
    monkeypatch.setattr(la, "analytics_path", lambda: tmp_path / "a.jsonl")
    monkeypatch.setattr(la, "_queue_supabase_write", lambda payload: None)
    la.clear_emitted(prefix="")
    em.emit("u", "dedupe-g", "started", None, "started")
    em.emit("u", "dedupe-g", "started", None, "started")
    assert len((tmp_path / "a.jsonl").read_text().splitlines()) == 1


def test_emitter_failures_are_swallowed(monkeypatch):
    def boom(*a, **k):
        raise RuntimeError("down")

    monkeypatch.setattr(la, "_spawn_background", lambda fn: fn())
    monkeypatch.setattr(la, "track_event", boom)
    em.emit("u", "g", "started", None, "started")
    monkeypatch.setattr(la, "_spawn_background", boom)
    em.emit("u", "g", "started", None, "started")


def test_blank_user_emits_nothing(monkeypatch):
    calls = _capture(monkeypatch)
    em.emit("", "g", "started", None, "started")
    assert calls == []
