"""Live injury table: diff logic, event dedup keys, fallback, default-off, sync flow.

No network: requests and Sleeper are faked, no database is touched.
"""

from __future__ import annotations

import json
from datetime import datetime, timezone

import pandas as pd
import pytest

from modules import live_injury
from scripts import live_injury_sync as sync


def _build(pid, raw):
    status = raw.get("status", "")
    inj = raw.get("injury_status", "")
    return {"status": status, "injury_status": inj, "normalized_status": live_injury.normalized_key(status, inj)}


def _diff(existing, players):
    return live_injury.diff_players(existing, players, row_builder=_build)


def _row(status="Active", inj="", version=0):
    return {"status": status, "injury_status": inj, "normalized_status": live_injury.normalized_key(status, inj), "version": version}


def test_empty_table_seeds_baseline_without_events():
    upserts, events = _diff({}, {"1": {"status": "Active", "injury_status": "Out"}, "2": {"status": "Active"}})
    assert len(upserts) == 2 and events == []
    assert all(u["version"] == 0 for u in upserts)


def test_only_changed_rows_are_upserted_and_versioned():
    existing = {"1": _row(), "2": _row("Active", "Questionable", 3)}
    players = {
        "1": {"status": "Active", "injury_status": ""},  # unchanged
        "2": {"status": "Active", "injury_status": "Out"},  # changed
    }
    upserts, events = _diff(existing, players)
    assert [u["player_id"] for u in upserts] == ["2"]
    assert upserts[0]["version"] == 4
    assert events[0]["event_key"] == "2:4"
    assert events[0]["prev_normalized_status"] == "questionable"
    assert events[0]["normalized_status"] == "out"


def test_retry_after_partial_failure_regenerates_same_event_key():
    existing = {"2": _row("Active", "Questionable", 3)}
    players = {"2": {"status": "Active", "injury_status": "Out"}}
    assert _diff(existing, players)[1][0]["event_key"] == _diff(existing, players)[1][0]["event_key"] == "2:4"


def test_out_active_out_gets_distinct_event_keys():
    keys = []
    state = {"9": _row()}
    for inj in ("Out", "", "Out"):
        up, ev = _diff(state, {"9": {"status": "Active", "injury_status": inj}})
        keys += [e["event_key"] for e in ev]
        state = {"9": {**up[0]}}
    assert keys == ["9:1", "9:2", "9:3"]


def test_new_player_after_seed_only_events_when_unavailable():
    existing = {"1": _row()}
    upserts, events = _diff(existing, {"1": {"status": "Active"}, "7": {"status": "Active"}, "8": {"status": "Active", "injury_status": "Out"}})
    assert {u["player_id"] for u in upserts} == {"7", "8"}
    assert [e["player_id"] for e in events] == ["8"]


def test_push_worthy_matches_existing_classification():
    assert sync.is_push_worthy({"status": "Active", "injury_status": "Out"})
    assert sync.is_push_worthy({"status": "Injured Reserve", "injury_status": ""})
    assert not sync.is_push_worthy({"status": "Active", "injury_status": "Questionable"})
    assert not sync.is_push_worthy({"status": "Active", "injury_status": ""})


# ---- overlay / fallback / default off ------------------------------------------------


def _frame():
    return pd.DataFrame(
        {"player_id": ["1", "2"], "name": ["A", "B"], "status": ["Active", "Active"], "injury_status": ["", ""], "value": [10, 20]}
    )


ENV_ON = {"LIVE_INJURY_TABLE": "1", "SUPABASE_URL": "https://x.test", "SUPABASE_SERVICE_ROLE_KEY": "k"}


@pytest.fixture(autouse=True)
def _reset_cache():
    live_injury.clear_overlay_cache()
    yield
    live_injury.clear_overlay_cache()


def test_default_off_returns_identical_frame_and_never_calls_network(monkeypatch):
    def boom(*a, **k):
        raise AssertionError("network used while flag is off")

    monkeypatch.setattr(live_injury.supabase_http, "get", boom)
    df = _frame()
    assert live_injury.apply_live_overlay(df, environ={}) is df
    assert live_injury.apply_live_overlay(df, environ={"LIVE_INJURY_TABLE": "0"}) is df


def test_unreachable_table_falls_back_to_players_db_frame(monkeypatch):
    def down(*a, **k):
        raise __import__("requests").ConnectionError("down")

    monkeypatch.setattr(live_injury.supabase_http, "get", down)
    df = _frame()
    out = live_injury.apply_live_overlay(df, environ=ENV_ON, now=1.0)
    assert out is df


def test_overlay_applies_status_only_and_keeps_valuation(monkeypatch):
    rows = [{"player_id": "2", "status": "Active", "injury_status": "Out"}]

    class Resp:
        def raise_for_status(self):
            pass

        def json(self):
            return rows

    monkeypatch.setattr(live_injury.supabase_http, "get", lambda *a, **k: Resp())
    out = live_injury.apply_live_overlay(_frame(), environ=ENV_ON, now=1.0)
    assert list(out["injury_status"]) == ["", "Out"]
    assert list(out["value"]) == [10, 20]


def test_fetch_live_rows_returns_none_not_empty_on_error(monkeypatch):
    monkeypatch.setattr(live_injury.supabase_http, "get", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("x")))
    cfg = live_injury.load_config(ENV_ON)
    assert live_injury.fetch_live_rows(cfg) is None


# ---- sync flow -----------------------------------------------------------------------

T0 = datetime(2026, 12, 15, 17, 0, tzinfo=timezone.utc)


class FakeSupabase:
    def __init__(self, rows):
        self.rows = rows
        self.posts = []

    def install(self, monkeypatch):
        monkeypatch.setattr(sync.live_injury, "fetch_live_rows", lambda cfg, **k: self.rows)
        monkeypatch.setattr(sync, "_post", lambda cfg, table, rows, **k: self.posts.append((table, rows)))
        monkeypatch.setattr(sync, "mark_sweep_done", lambda *a, **k: None)
        monkeypatch.setattr(sync, "write_last_ok", lambda info: None)
        monkeypatch.setattr(sync.live_injury, "row_from_sleeper", _build)


def test_sync_writes_only_changes_and_triggers_one_sweep(monkeypatch):
    fake = FakeSupabase({"1": _row(), "2": _row()})
    fake.install(monkeypatch)
    calls = []
    code, summary = sync.run(
        environ=ENV_ON,
        fetch=lambda: {"1": {"status": "Active"}, "2": {"status": "Active", "injury_status": "Out"}},
        sweep=lambda: calls.append(1) or ({"briefing_sweep": {"pushes_sent": 1}}, 0),
        clock=lambda: T0,
    )
    assert code == 0 and summary["changed"] == 1 and summary["push_worthy"] == 1
    assert [t for t, _ in fake.posts] == [live_injury.EVENTS_TABLE, live_injury.STATUS_TABLE]
    assert len(calls) == 1 and summary["pushes_sent"] == 1


def test_sync_no_change_writes_nothing_and_skips_sweep(monkeypatch):
    fake = FakeSupabase({"1": _row()})
    fake.install(monkeypatch)
    code, summary = sync.run(environ=ENV_ON, fetch=lambda: {"1": {"status": "Active"}}, sweep=lambda: pytest.fail("no sweep"), clock=lambda: T0)
    assert code == 0 and fake.posts == [] and summary["changed"] == 0


def test_questionable_change_updates_table_but_does_not_sweep(monkeypatch):
    fake = FakeSupabase({"1": _row()})
    fake.install(monkeypatch)
    code, _ = sync.run(
        environ=ENV_ON,
        fetch=lambda: {"1": {"status": "Active", "injury_status": "Questionable"}},
        sweep=lambda: pytest.fail("not push worthy"),
        clock=lambda: T0,
    )
    assert code == 0 and len(fake.posts) == 2


def test_sleeper_failure_keeps_state_and_exits_2(monkeypatch):
    fake = FakeSupabase({"1": _row()})
    fake.install(monkeypatch)
    code, _ = sync.run(environ=ENV_ON, fetch=lambda: None, clock=lambda: T0)
    assert code == sync.EXIT_SLEEPER and fake.posts == []


def test_unreachable_table_writes_nothing_and_exits_3(monkeypatch):
    fake = FakeSupabase(None)
    fake.install(monkeypatch)
    code, _ = sync.run(environ=ENV_ON, fetch=lambda: {"1": {"status": "Active"}}, clock=lambda: T0)
    assert code == sync.EXIT_SUPABASE and fake.posts == []


def test_write_failure_exits_3_and_skips_sweep(monkeypatch):
    fake = FakeSupabase({"1": _row()})
    fake.install(monkeypatch)
    monkeypatch.setattr(sync, "_post", lambda *a, **k: (_ for _ in ()).throw(RuntimeError("boom")))
    code, _ = sync.run(
        environ=ENV_ON, fetch=lambda: {"1": {"status": "Active", "injury_status": "Out"}}, sweep=lambda: pytest.fail("no sweep"), clock=lambda: T0
    )
    assert code == sync.EXIT_SUPABASE


def test_dry_run_writes_nothing(monkeypatch):
    fake = FakeSupabase({"1": _row()})
    fake.install(monkeypatch)
    code, summary = sync.run(
        dry_run=True, environ=ENV_ON, fetch=lambda: {"1": {"status": "Active", "injury_status": "Out"}}, sweep=lambda: pytest.fail("no sweep"), clock=lambda: T0
    )
    assert code == 0 and fake.posts == [] and summary["would_write"][0]["to"] == "out"


def test_unconfigured_exits_4():
    code, _ = sync.run(environ={"SUPABASE_URL": "", "SUPABASE_SERVICE_ROLE_KEY": ""}, fetch=lambda: pytest.fail("no fetch"))
    assert code == sync.EXIT_CONFIG


def test_sweep_lock_is_non_overlapping(tmp_path, monkeypatch):
    from scripts import run_push_trigger_sweep as sweep_script

    monkeypatch.setenv(sweep_script.LOCK_PATH_ENV, str(tmp_path / "lock"))

    def inner():
        with pytest.raises(sweep_script.SweepLocked):
            sweep_script.run_locked(runner=lambda: ({}, 0))
        return {"ok": 1}, 0

    assert sweep_script.run_locked(runner=inner) == ({"ok": 1}, 0)
    # released afterwards
    assert sweep_script.run_locked(runner=lambda: ({}, 0)) == ({}, 0)


# ---- watchdog ------------------------------------------------------------------------


def test_watchdog_fresh_stale_missing_and_throttle(tmp_path, monkeypatch):
    from scripts import live_injury_watchdog as wd

    monkeypatch.setenv(sync.STATE_DIR_ENV, str(tmp_path))
    sent = []
    env = {"OPS_ALERT_WEBHOOK_URL": "https://hook.test"}
    notify = lambda url, text: sent.append(text)  # noqa: E731

    assert wd.check(now=1000.0, environ=env, notify=notify)[0] == 1  # no heartbeat
    assert len(sent) == 1
    assert wd.check(now=1060.0, environ=env, notify=notify)[0] == 1
    assert len(sent) == 1  # throttled

    sync.state_path().write_text(json.dumps({"epoch": 1100.0}))
    assert wd.check(now=1200.0, environ=env, notify=notify)[0] == 0
    assert "recovered" in sent[-1]

    assert wd.check(now=1500.0, environ=env, notify=notify)[0] == 1  # 400s old > 300s
    assert "STALE" in sent[-1]
