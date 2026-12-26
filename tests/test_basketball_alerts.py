"""Basketball push alerts: detectors, read layer, push gating, and sweep dedupe (all with fakes)."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from modules import notification_decider, push_tokens, push_triggers
from modules.nba import alerts
from modules.nba.types import Game, GameLog, Pick, Player

NOW = datetime(2027, 1, 12, 18, 0, tzinfo=timezone.utc)
START = NOW - timedelta(hours=5)
ENV_ON = {"BASKETBALL_ENABLED": "1"}


def pick(pid="p1", game="g1", state="open", **kw):
    return Pick("u1", "w1", pid, game, "auto", state=state, **kw)


def run(picks, games, avail=None, logs=None, squad=("u1",), now=NOW, start=START, names=None):
    names = names or {"p1": "Dario Tesfaye", "p2": "Mo Okafor"}
    players = {i: Player(i, "T1" if i == "p1" else "T2", n) for i, n in names.items()}
    return alerts.build_items(period_id="w1", games=games, picks_by_user={"u1": picks}, players=players,
                              availability=avail or {}, logs=logs or {}, squad_users=squad,
                              period_start=start, now=now)


def by_cat(items, cat):
    return [i for i in items.get("u1", []) if i["category"] == cat]


def test_late_scratch_with_games_left_says_choose_another():
    games = [Game("g1", "T1", "T9", NOW + timedelta(hours=3)), Game("g2", "T1", "T8", NOW + timedelta(days=2))]
    [item] = by_cat(run([pick()], games, avail={"p1": "out"}), alerts.PICK_VOIDED)
    assert item["headline"] == ("D. Tesfaye was ruled out before tip-off, so that game does not count. "
                                "Choose another game this week.")
    assert item["recommendation_id"] == "bb_pick_voided:w1:p1:g1"
    assert item["league_id"] == ""


def test_late_scratch_with_no_games_left_scores_zero():
    games = [Game("g1", "T1", "T9", NOW + timedelta(hours=3))]
    [item] = by_cat(run([pick()], games, avail={"p1": "out"}), alerts.PICK_VOIDED)
    assert item["headline"].endswith("No games are left this week, so this pick scores 0.")


def test_dnp_voids_and_branches_on_games_left():
    done = Game("g1", "T1", "T9", NOW - timedelta(hours=4), "final")
    logs = {("g1", "p1"): GameLog("g1", "p1", 0, None, True, True)}
    [none_left] = by_cat(run([pick(state="locked")], [done], logs=logs), alerts.PICK_VOIDED)
    assert "did not play" in none_left["headline"] and "scores 0" in none_left["headline"]
    later = Game("g2", "T1", "T8", NOW + timedelta(days=1))
    [left] = by_cat(run([pick(state="locked")], [done, later], logs=logs), alerts.PICK_VOIDED)
    assert left["headline"].endswith("Choose another game this week.")


def test_copy_has_no_em_dash_or_ellipsis_and_uses_short_names():
    games = [Game("g1", "T1", "T9", NOW + timedelta(hours=3))]
    for avail in ({"p1": "out"},):
        text = run([pick()], games, avail=avail)["u1"][0]["headline"]
        assert "—" not in text and "…" not in text and "..." not in text
    assert "—" not in alerts.WEEK_READY_COPY and "—" not in alerts.lock_soon_copy("A B")
    assert alerts.lock_soon_copy("Dario Tesfaye").startswith("D. Tesfaye's game")


def test_already_voided_without_a_known_reason_never_alerts():
    games = [Game("g1", "T1", "T9", NOW + timedelta(hours=3))]
    assert not by_cat(run([pick(state="voided", void_reason="cancelled")], games), alerts.PICK_VOIDED)


def test_lock_soon_only_inside_window_and_only_when_open():
    def at(minutes, **kw):
        return by_cat(run([pick(**kw)], [Game("g1", "T1", "T9", NOW + timedelta(minutes=minutes))]), alerts.LOCK_SOON)

    assert len(at(60)) == 1 and len(at(89)) == 1 and len(at(31)) == 1
    assert not at(20) and not at(120) and not at(1000)
    assert not at(-5)  # already tipped: locked, not "locks soon"
    [item] = at(60)
    assert item["recommendation_id"] == "bb_lock_soon:w1:p1:g1"


def test_lock_soon_ignores_a_pick_whose_game_is_unknown_or_moved_off_schedule():
    g = Game("g1", "T1", "T9", NOW + timedelta(minutes=60), "postponed")
    assert not by_cat(run([pick()], [g]), alerts.LOCK_SOON)
    assert not by_cat(run([pick(game=None)], []), alerts.LOCK_SOON)


def test_week_ready_for_squads_at_week_start_only():
    games = [Game("g1", "T1", "T9", NOW + timedelta(hours=3))]
    [item] = by_cat(run([], games), alerts.WEEK_READY)
    assert item["recommendation_id"] == "bb_week_ready:w1"
    assert not by_cat(run([], games, start=NOW - timedelta(hours=60)), alerts.WEEK_READY)
    assert not by_cat(run([], games, start=NOW + timedelta(hours=1)), alerts.WEEK_READY)
    assert not run([], games, squad=())


class FakeDb:
    def __init__(self, period_kind="week"):
        self.calls = []
        self.tables = {
            "bb_period": [{"period_id": "w1", "season": "2027", "kind": period_kind,
                           "start_utc": START.isoformat(), "end_utc": (NOW + timedelta(days=6)).isoformat()}],
            "bb_game": [{"game_id": "g1", "home_team_id": "T1", "away_team_id": "T9",
                         "tip_utc": (NOW + timedelta(minutes=60)).isoformat(), "status": "scheduled"}],
            "bb_pick": [{"user_id": "u1", "period_id": "w1", "player_id": "p1", "game_id": "g1", "source": "auto",
                         "state": "open"}],
            "bb_squad": [{"user_id": "u1"}],
            "bb_player": [{"player_id": "p1", "team_id": "T1", "name": "Dario Tesfaye", "status": "available"}],
            "bb_game_log": [],
        }

    def get(self, table, params):
        self.calls.append((table, dict(params)))
        return self.tables[table]


def test_fetch_is_off_unless_the_flag_is_on():
    db = FakeDb()
    assert alerts.fetch_basketball_items(db.get, ["u1"], NOW, environ={}) == {}
    assert alerts.fetch_basketball_items(db.get, ["u1"], NOW, environ={"BASKETBALL_ENABLED": "0"}) == {}
    assert db.calls == []  # no storage touched while off


def test_fetch_builds_items_for_opted_in_users_only_and_scopes_every_user_read():
    db = FakeDb()
    out = alerts.fetch_basketball_items(db.get, ["u1"], NOW, environ=ENV_ON)
    assert {i["category"] for i in out["u1"]} == {alerts.LOCK_SOON, alerts.WEEK_READY}
    for table in ("bb_pick", "bb_squad"):
        [(_t, params)] = [c for c in db.calls if c[0] == table]
        assert params["user_id"] == "in.(u1)"


@pytest.mark.parametrize("kind,break_table", [("skip", None), ("week", "bb_pick"), ("week", "bb_game")])
def test_fetch_fails_closed(kind, break_table):
    db = FakeDb(kind)
    real = db.get
    db.get = lambda t, p: None if t == break_table else real(t, p)
    assert alerts.fetch_basketball_items(db.get, ["u1"], NOW, environ=ENV_ON) == {}


def test_basketball_alerts_follow_the_opt_in_fantasy_sim_toggle():
    for cat in alerts.BASKETBALL_CATEGORIES:
        assert push_triggers.PREFERENCE_KEY_BY_CATEGORY[cat] == "sim_week_ready"
        assert push_triggers.push_item_allowed({}, user_id="u", category=cat) is False
        assert push_triggers.push_item_allowed({"u": {"sim_week_ready": False}}, user_id="u", category=cat) is False
        assert push_triggers.push_item_allowed({"u": {"sim_week_ready": True}}, user_id="u", category=cat) is True
        assert notification_decider.deep_link_for({"category": cat}) == "/basketball"
        assert cat in push_triggers.PUSH_TITLE_BY_CATEGORY and cat in push_triggers.PUSH_PRIORITY_ORDER


@pytest.fixture
def sweep(monkeypatch):
    """A sweep over one user with every network boundary faked; returns (run, sent, log)."""
    sent, log = [], set()
    state = {"prefs": {"u1": {"sim_week_ready": True}}, "items": {}}
    monkeypatch.setattr(push_triggers, "league_team_profiles_for_sweep", lambda *a, **k: None)
    monkeypatch.setattr(push_triggers, "fetch_push_recipients", lambda c: {"u1": ["ExponentPushToken[a]"]})
    monkeypatch.setattr(push_triggers, "fetch_sleeper_usernames", lambda c, ids: {})
    monkeypatch.setattr(push_triggers, "fetch_archived_league_ids", lambda c, ids: {})
    monkeypatch.setattr(push_triggers, "fetch_push_settings", lambda c, ids: (state["prefs"], {}))
    monkeypatch.setattr(push_triggers, "fetch_push_timezones", lambda c: {})
    monkeypatch.setattr(push_triggers, "fetch_gm_stance_leagues", lambda c, ids: {})
    monkeypatch.setattr(push_triggers, "fetch_gm_targets_untouchable_ids", lambda c, ids: {})
    monkeypatch.setattr(push_triggers, "fetch_sim_week_items", lambda c, ids, **k: {})
    monkeypatch.setattr(push_triggers, "fetch_basketball_items",
                        lambda c, ids, **k: {u: v for u, v in state["items"].items() if u in ids})
    monkeypatch.setattr(push_triggers, "count_recent_pushes", lambda *a, **k: 0)
    monkeypatch.setattr(push_triggers, "count_pushes_today", lambda *a, **k: 0)
    monkeypatch.setattr(push_triggers, "_utcnow", lambda: NOW)  # 1pm New York
    monkeypatch.setattr(push_triggers, "fan_out_web_push", lambda *a, **k: None)
    monkeypatch.setattr(push_triggers, "already_notified_batch",
                        lambda c, user_id, recommendation_ids: {r for r in recommendation_ids if (user_id, r) in log})
    monkeypatch.setattr(push_triggers, "record_notifications",
                        lambda c, user_id, entries: log.update((user_id, r) for r, _l in entries))
    monkeypatch.setattr(push_tokens, "send_expo_push_notifications",
                        lambda tokens, title, body, data: sent.append((title, body, data)) or
                        {"ok": True, "sent": 1, "ticket_errors": [], "ticket_ids": []})
    env = {"SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "srk"}

    def go():
        return push_triggers.run_push_trigger_sweep(environ=env)

    return go, sent, log, state


def items_for(*cats):
    games = [Game("g1", "T1", "T9", NOW + timedelta(hours=3))]
    out = run([pick()], games, avail={"p1": "out"})
    return {"u1": [i for i in out["u1"] if i["category"] in cats]}


def test_sweep_pushes_once_then_dedupes_across_runs(sweep):
    go, sent, log, state = sweep
    state["items"] = items_for(alerts.PICK_VOIDED, alerts.WEEK_READY)
    first = go()
    assert first["pushes_sent"] == 1 and len(sent) == 1
    title, body, data = sent[0]
    assert title == "Pick voided" and body.startswith("D. Tesfaye was ruled out")
    assert data["category"] == alerts.PICK_VOIDED and data["url"] == "/basketball"
    assert ("u1", "bb_pick_voided:w1:p1:g1") in log and ("u1", "bb_week_ready:w1") in log
    second = go()
    assert second["pushes_sent"] == 0 and len(sent) == 1  # the same alerts never go out twice


def test_sweep_sends_a_later_new_alert_but_not_the_old_one(sweep):
    go, sent, log, state = sweep
    state["items"] = items_for(alerts.WEEK_READY)
    go()
    state["items"] = items_for(alerts.WEEK_READY, alerts.PICK_VOIDED)
    go()
    assert len(sent) == 2 and sent[1][0] == "Pick voided"


def test_sweep_sends_nothing_when_the_user_has_not_opted_in(sweep):
    go, sent, log, state = sweep
    state["prefs"] = {"u1": {"sim_week_ready": False}}
    state["items"] = items_for(alerts.PICK_VOIDED)
    assert go()["pushes_sent"] == 0 and not sent and not log
    state["prefs"] = {}
    assert go()["pushes_sent"] == 0 and not sent


def test_sweep_holds_basketball_alerts_in_quiet_hours_without_logging(sweep, monkeypatch):
    go, sent, log, state = sweep
    monkeypatch.setattr(push_triggers, "_utcnow", lambda: datetime(2027, 1, 12, 7, 0, tzinfo=timezone.utc))  # 2am ET
    state["items"] = items_for(alerts.PICK_VOIDED)
    result = go()
    assert result["pushes_sent"] == 0 and result["held_quiet_hours"] == 1 and not log
