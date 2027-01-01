"""The founders hear soon about a new report (modules/sim/moderation_alert.py): one line per period, counts only, never in the way."""

from __future__ import annotations

import io
import json
from datetime import timedelta

import pytest
from test_sim_chat import LID, SECRET, T0, at, ready, say

from modules.sim import league_chat as chat
from modules.sim import league_worker, moderation_alert
from modules.sim.league_store import InMemoryLeagueBackend, LeagueStore, iso

HOOK = "https://hooks.example/secret-token"


@pytest.fixture(autouse=True)
def _on(monkeypatch):
    monkeypatch.setenv(chat.ENV_FLAG, "1")
    monkeypatch.setitem(chat.KIND_ON, "friend", True)
    monkeypatch.setitem(chat.KIND_ON, "ranked", False)
    monkeypatch.setitem(chat.KIND_ON, "gauntlet", False)


def env(tmp_path, **extra):
    return {"OPS_ALERT_WEBHOOK_URL": HOOK, "SIM_MODERATION_ALERT_STATE": str(tmp_path / "state.json"), "SIM_FRIEND_SHARED_ENABLED": "1", "SIM_CHAT_ENABLED": "1", **extra}


class Hook:
    def __init__(self, fail=False):
        self.sent, self.fail = [], fail

    def __call__(self, url, message):
        self.sent.append((url, message))
        if self.fail:
            raise OSError("webhook down")


def report_one(store, when, text="rude thing", reporter="ben"):
    mid = say(store, "ann", text, when)["message"]["id"]
    assert chat.report(store, LID, reporter, mid, "spam", when)["reported"]
    return mid


def test_a_new_report_is_alerted_once_with_counts_only(tmp_path):
    _, store = ready()
    report_one(store, at(60), SECRET)
    hook = Hook()
    now = at(120)
    result = moderation_alert.run(store, now, env(tmp_path), notify=hook)
    assert result == {"alert": "sent", "chat": 1, "names": 0, "usernames": 0}
    (url, message), = hook.sent
    assert url == HOOK and "1 new report" in message and "chat messages 1" in message
    assert "league_moderation chat list" in message
    for private in (SECRET, LID, "ann", "ben", "Ann FC", HOOK):
        assert private not in message


def test_at_most_one_alert_per_period_then_the_next_one_counts_what_is_new(tmp_path):
    _, store = ready()
    report_one(store, at(10))
    hook, e = Hook(), env(tmp_path)
    assert moderation_alert.run(store, at(60), e, notify=hook)["alert"] == "sent"
    report_one(store, at(120), "another", reporter="cy")
    assert moderation_alert.run(store, at(600), e, notify=hook) is None  # inside the period: nothing sent, nothing read
    later = at(60) + timedelta(minutes=31)
    result = moderation_alert.run(store, later, e, notify=hook)
    assert result["chat"] == 1 and len(hook.sent) == 2  # only the report since the last alert
    assert moderation_alert.run(store, later + timedelta(minutes=31), e, notify=hook) is None  # nothing new: no alert


def test_a_name_report_counts_too(tmp_path):
    _, store = ready()
    assert store.add_report({"league_id": LID, "tid": "2", "team_name": "Ann FC", "reporter_id": "ben", "reason": "offensive", "created_at": iso(at(30))})
    hook = Hook()
    result = moderation_alert.run(store, at(90), env(tmp_path), notify=hook)
    assert result["names"] == 1 and "team names 1" in hook.sent[0][1]
    assert "Ann FC" not in hook.sent[0][1]


def test_a_failing_webhook_never_raises_and_is_tried_once_per_period_not_once_per_minute(tmp_path):
    _, store = ready()
    report_one(store, at(10))
    hook, e = Hook(fail=True), env(tmp_path)
    assert moderation_alert.run(store, at(60), e, notify=hook)["alert"] == "failed"
    assert moderation_alert.run(store, at(120), e, notify=hook) is None
    assert len(hook.sent) == 1


def test_nothing_new_or_no_webhook_does_nothing_and_reads_nothing(tmp_path):
    class Boom(LeagueStore):
        def _rows(self, *a, **k):  # pragma: no cover - must not be reached
            raise AssertionError("read")

    backend = InMemoryLeagueBackend()
    assert moderation_alert.run(LeagueStore(backend), at(60), {"SIM_MODERATION_ALERT_STATE": str(tmp_path / "s.json")}, notify=Hook()) is None
    assert moderation_alert.run(LeagueStore(backend), at(60), env(tmp_path), notify=Hook()) is None  # a quiet league
    assert not (tmp_path / "state.json").exists()
    assert moderation_alert.run(Boom(backend), at(60), {}, notify=Hook()) is None


def test_the_worker_pass_reports_the_alert_and_a_dead_webhook_does_not_fail_it(tmp_path, monkeypatch):
    _, store = ready()
    report_one(store, at(10))
    monkeypatch.setattr(moderation_alert, "post_webhook", Hook(fail=True))
    out = io.StringIO()
    code = league_worker.main([], environ=env(tmp_path), store=store, now=lambda: at(600), out=out, pool_loader=lambda s: None)
    line = json.loads(out.getvalue())
    assert code == 0 and line["moderation_alert"]["alert"] == "failed"
    assert "chat_reports" in line  # the rest of the pass is as before


def test_the_worker_line_is_unchanged_without_a_webhook(tmp_path):
    _, store = ready()
    report_one(store, at(10))
    out = io.StringIO()
    league_worker.main([], environ={"SIM_FRIEND_SHARED_ENABLED": "1"}, store=store, now=lambda: at(3600), out=out, pool_loader=lambda s: None)
    assert "moderation_alert" not in json.loads(out.getvalue())
