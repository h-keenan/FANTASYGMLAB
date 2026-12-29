"""GET /v1/leagues/{id}/wrapped with the recap cards: flag off by default, extra requests bounded, failures contained."""

from __future__ import annotations

import pandas as pd
import pytest

from services import mobile_api_service as svc
from tests.test_wrapped_real_recap import NAMES, POS, base_spec, draft_data, mkweeks, pick, wtx

LEAGUE = {"league_id": "L1", "season": "2026", "status": "complete", "roster_positions": POS,
          "settings": {"waiver_type": 2, "waiver_budget": 100, "playoff_week_start": 15}}


@pytest.fixture
def wired(monkeypatch):
    calls = {"drafts": 0, "picks": 0, "tx": 0}
    weeks = mkweeks(base_spec())
    draft = draft_data([pick(1, 1, 12, 1), pick(2, 2, 14, 1), pick(3, 3, 16, 1)])["chosen"]
    picks = [pick(1, 1, 12, 1), pick(2, 2, 14, 1), pick(3, 3, 16, 1)]
    for rows in weeks:
        for r in rows:
            if r["roster_id"] == 1:
                r["players_points"] = {**(r["players_points"] or {}), "12": 20.0}
                r["starters"] = [*r["starters"], "12"]

    def tx(_lid, wk):
        calls["tx"] += 1
        return [wtx("12", leg=2, bid=7)] if wk == 2 else []

    def drafts(_lid):
        calls["drafts"] += 1
        return [draft]

    def dpicks(_did):
        calls["picks"] += 1
        return picks

    for fn in (tx, drafts, dpicks):
        fn.cache_clear = lambda: None  # the suite's autouse cache reset calls this on whatever is installed
    s = svc.sleeper
    monkeypatch.setattr(s, "get_league", lambda lid: dict(LEAGUE))
    monkeypatch.setattr(s, "get_matchups", lambda lid, wk: weeks[wk - 1] if wk <= len(weeks) else [])
    monkeypatch.setattr(s, "get_transactions_or_none", tx)
    monkeypatch.setattr(s, "get_league_drafts", drafts)
    monkeypatch.setattr(s, "get_draft_picks", dpicks)
    monkeypatch.setattr(s, "get_league_roster_profiles", lambda lid: {str(i): {"team_name": f"Team {i}"} for i in range(1, 5)})
    monkeypatch.setattr(s, "get_winners_bracket", lambda lid: [])
    monkeypatch.setattr(s, "get_losers_bracket", lambda lid: [])
    monkeypatch.setattr(svc, "_resolve_my_roster", lambda user, lid: ({"roster_id": 1}, ""))
    monkeypatch.setattr(svc.league_recaps, "league_history_window", lambda league: (1, 4, 4))
    monkeypatch.setattr(svc.league_recaps, "build_matchup_history_rows", lambda lid, mw, fetch_matchups: [])
    monkeypatch.setattr(svc.league_recaps, "completed_recap_week", lambda league, rows: 4)
    frame = pd.DataFrame([{"player_id": k, "name": v["name"], "position": v["position"], "team": v["team"], "age": 21} for k, v in NAMES.items()])
    monkeypatch.setattr(svc.league_value_settings, "build_valued_players_frame_cached", lambda **kw: frame)
    return calls


def call():
    return svc.get_league_wrapped(league_id="L1", _user={"user_id": "u"})


def test_switched_off_makes_no_extra_requests_and_old_cards_unchanged(monkeypatch, wired):
    monkeypatch.setenv("DGM_WRAPPED_RECAP_CARDS", "0")
    out = call()
    ids = {c["id"] for c in out["wrapped"]["cards"]}
    assert out["ok"] and "intro" in ids and not ids & {"trades", "waiver", "draft", "persona"}
    assert wired["drafts"] == 0 and wired["picks"] == 0
    assert not {"trades", "waiver", "draft", "persona"} & set(out["wrapped"].get("unavailable", {}))


def test_cards_are_built_by_default_with_two_added_requests(monkeypatch, wired):
    monkeypatch.delenv("DGM_WRAPPED_RECAP_CARDS", raising=False)
    out = call()
    cards = {c["id"]: c for c in out["wrapped"]["cards"]}
    assert wired["drafts"] == 1 and wired["picks"] == 1 and wired["tx"] == 4  # transactions are the ones the deck already fetched
    assert cards["waiver"]["data"]["faab"] == {"spent": 7, "budget": 100}
    assert cards["draft"]["data"]["best"]["player"]["id"] == "12"
    assert cards["persona"]["data"]["name"]
    assert out["wrapped"]["unavailable"]["trades"] == "You did not make a trade this season."


def test_draft_failure_does_not_break_deck(monkeypatch, wired):
    monkeypatch.setenv("DGM_WRAPPED_RECAP_CARDS", "1")

    def boom(_lid):
        raise RuntimeError("sleeper down")
    boom.cache_clear = lambda: None
    monkeypatch.setattr(svc.sleeper, "get_league_drafts", boom)
    out = call()
    ids = {c["id"] for c in out["wrapped"]["cards"]}
    assert {"intro", "waiver", "persona"} <= ids
    assert out["wrapped"]["unavailable"]["draft"] == "We could not read this league's draft right now."


def test_no_draft_this_season_is_a_plain_reason(monkeypatch, wired):
    monkeypatch.setenv("DGM_WRAPPED_RECAP_CARDS", "1")
    empty = lambda lid: []  # noqa: E731
    empty.cache_clear = lambda: None
    monkeypatch.setattr(svc.sleeper, "get_league_drafts", empty)
    assert "no draft recorded" in call()["wrapped"]["unavailable"]["draft"]
    assert wired["picks"] == 0


def test_imported_league_makes_no_draft_request(monkeypatch, wired):
    monkeypatch.setenv("DGM_WRAPPED_RECAP_CARDS", "1")
    assert svc._wrapped_draft_data("espn:1", {"season": "2026"}) is None
    assert wired["drafts"] == 0
