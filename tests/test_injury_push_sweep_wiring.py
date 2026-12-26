"""End-to-end sweep wiring for the expanded injury push body.

run_push_trigger_sweep must hand the roster's starters and IR/taxi slots to
injury_status_push_items, and the pushed body must carry lineup detail only when
that data really exists. Supabase, Sleeper and Expo are faked at the boundary;
no network and nothing under data/ is read or written.
"""

from __future__ import annotations

from datetime import datetime, timezone
from unittest.mock import Mock, patch

import pandas as pd
import pytest

from modules import notification_events, push_tokens, push_triggers

ENV = {"SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "srk"}
NOON_NY = datetime(2026, 10, 21, 17, 0, tzinfo=timezone.utc)


@pytest.fixture(autouse=True)
def _base(monkeypatch):
    notification_events.reset_for_tests()
    monkeypatch.setenv("DYNASTYGM_PARTNER_CONTEXT_DASHBOARD_V1", "0")
    monkeypatch.setattr(push_triggers, "fetch_push_timezones", lambda config: {})
    monkeypatch.setattr(push_triggers, "count_recent_pushes", lambda config, user_id, now=None: 0)
    monkeypatch.setattr(push_triggers, "count_pushes_today", lambda config, user_id, now=None: 0)
    monkeypatch.setattr(push_triggers, "_utcnow", lambda: NOON_NY)
    from modules import trade_hub_engine

    monkeypatch.setattr(trade_hub_engine, "roster_posture", lambda **kw: {"key": "retool"})
    yield
    notification_events.reset_for_tests()


def _sweep(roster, *, injured="p1", status="Out", body_part=""):
    """Run one sweep for user u1 whose Sleeper roster is `roster`.
    Returns (stats, expo_messages, calls_to_injury_status_push_items)."""

    players_df = pd.DataFrame(
        [
            {
                "player_id": injured,
                "name": "Hurt Guy",
                "position": "RB",
                "dynasty_score": 50,
                "injury_status": status,
                "injury_body_part": body_part,
            },
            {"player_id": "p9", "name": "Healthy Guy", "position": "WR", "dynasty_score": 40},
        ]
    )
    tables = {
        "push_tokens": [{"user_id": "u1", "expo_push_token": "ExponentPushToken[u1]"}],
        "profiles": [{"user_id": "u1", "sleeper_username": "gm_u1"}],
        "user_settings": [],
        "gm_targets": [],
        "team_stance": [{"user_id": "u1", "league_id": "league-1"}],
        "push_notification_log": [],
    }

    def fake_get(url, **kwargs):
        return Mock(status_code=200, json=lambda: tables.get(url.rsplit("/", 1)[-1], []))

    posts: list[tuple[str, object]] = []

    def fake_post(url, **kwargs):
        posts.append((url, kwargs.get("json")))
        if url == push_tokens.EXPO_PUSH_API_URL:
            return Mock(status_code=200, json=lambda: {"data": [{"status": "ok", "id": "tk"} for _ in kwargs["json"]]})
        return Mock(status_code=201)

    calls: list[dict] = []
    real = push_triggers.injury_status_push_items

    def spy(**kwargs):
        calls.append(kwargs)
        return real(**kwargs)

    full_roster = {"roster_id": 1, "owner_id": "su", **roster}
    with patch("modules.push_triggers.load_valued_players", return_value=(players_df, "dynasty_score")), patch(
        "modules.sleeper_leagues.resolve_sleeper_user_id", return_value="su"
    ), patch("modules.sleeper_leagues.get_user_leagues", return_value=[{"league_id": "league-1"}]), patch(
        "modules.sleeper.get_league", return_value={"name": "Secret"}
    ), patch("modules.sleeper.get_rosters", return_value=[full_roster]), patch(
        "modules.dashboard_engine.compose_next_move_briefing", return_value=Mock(items=[])
    ), patch("modules.push_triggers.recap_push_item", return_value=None), patch(
        "modules.push_triggers.injury_status_push_items", side_effect=spy
    ), patch("requests.get", side_effect=fake_get), patch("requests.post", side_effect=fake_post), patch(
        "requests.delete"
    ):
        stats = push_triggers.run_push_trigger_sweep(environ=ENV)
    msgs = [m for url, payload in posts if url == push_tokens.EXPO_PUSH_API_URL for m in payload]
    return stats, msgs, calls


FULL_LINEUP = {
    "players": ["p1", "p2", "p3", "p4", "p5", "p6"],
    "starters": ["p1", "p2", "0", "p3"],
    "reserve": ["p5"],
    "taxi": ["p6"],
}


def test_starter_gets_lineup_detail_and_sweep_passes_slot_sets():
    stats, msgs, calls = _sweep(FULL_LINEUP, body_part="Hamstring - strain")
    assert len(calls) == 1
    assert calls[0]["starter_ids"] == {"p1", "p2", "p3"}  # the "0" empty slot is dropped
    assert calls[0]["other_slot_ids"] == {"p5", "p6"}
    assert calls[0]["roster_player_ids"] == set(FULL_LINEUP["players"])
    assert [m["body"] for m in msgs] == [
        "Hurt Guy is now Out (hamstring)\nInjury: hamstring (strain)\nIn your starting lineup."
    ]
    assert not stats["errors"]


def test_bench_player_is_told_bench():
    roster = {**FULL_LINEUP, "starters": ["p2", "p3"]}
    _, msgs, calls = _sweep(roster)
    assert calls[0]["starter_ids"] == {"p2", "p3"}
    assert [m["body"] for m in msgs] == ["Hurt Guy is now Out\nOn your bench."]


@pytest.mark.parametrize("slot", ["reserve", "taxi"])
def test_ir_or_taxi_player_is_not_called_bench_or_starter(slot):
    roster = {"players": ["p1", "p2"], "starters": ["p2"], "reserve": [], "taxi": [], slot: ["p1"]}
    _, msgs, _ = _sweep(roster)
    assert [m["body"] for m in msgs] == ["Hurt Guy is now Out"]


def test_player_not_on_roster_is_not_pushed_and_has_no_detail():
    roster = {"players": ["p2", "p3"], "starters": ["p2"], "reserve": [], "taxi": []}
    stats, msgs, calls = _sweep(roster, injured="p1")
    assert len(calls) == 1 and calls[0]["roster_player_ids"] == {"p2", "p3"}
    assert msgs == []
    assert not stats["errors"]


@pytest.mark.parametrize(
    "roster",
    [
        {"players": ["p1", "p2"]},  # no lineup keys at all
        {"players": ["p1", "p2"], "starters": None, "reserve": None, "taxi": None},
        {"players": ["p1", "p2"], "starters": [], "reserve": [], "taxi": []},
        {"players": ["p1", "p2"], "starters": ["0", "0"]},  # every slot empty
    ],
)
def test_missing_lineup_degrades_to_single_line_without_claiming_detail(roster):
    stats, msgs, calls = _sweep(roster)
    assert calls[0]["starter_ids"] is None
    assert [m["body"] for m in msgs] == ["Hurt Guy is now Out"]
    body = msgs[0]["body"]
    assert "starting lineup" not in body and "bench" not in body
    assert not stats["errors"]


def test_roster_with_players_none_does_not_crash_the_sweep():
    stats, msgs, _ = _sweep({"players": None, "starters": None})
    assert msgs == []
    assert not stats["errors"]
