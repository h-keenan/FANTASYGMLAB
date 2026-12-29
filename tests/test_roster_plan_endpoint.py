"""GET /v1/leagues/{id}/roster-plan: dark by default, auth, Pro gate, and the gather wiring.

Every collaborator is stubbed on the service module; nothing here reads players.db, Sleeper or Supabase."""

from __future__ import annotations

from types import SimpleNamespace

import pandas as pd
import pytest

from modules import roster_plan

LEAGUE = {
    "status": "in_season",
    "season": "2026",
    "scoring_settings": {"rec": 1.0},
    "settings": {"type": 2, "leg": 8, "playoff_week_start": 15, "trade_deadline": 11},
    "roster_positions": ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "BN", "BN", "BN"],
    "total_rosters": 12,
}
URL = "/v1/leagues/abc/roster-plan"


@pytest.fixture
def svc(monkeypatch):
    pytest.importorskip("httpx")
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    from services import mobile_api_service

    yield mobile_api_service
    mobile_api_service.app.dependency_overrides.clear()


def _client(svc, *, signed_in=True):
    from fastapi.testclient import TestClient

    if signed_in:
        svc.app.dependency_overrides[svc.require_user] = lambda: {"id": "user-1", "_access_token": "tok"}
    svc.app.dependency_overrides[svc.resolve_league_path_id] = lambda: "abc"
    return TestClient(svc.app)


# --- flag, auth, gate --------------------------------------------------------------------------------------------


def test_route_is_dark_when_the_flag_is_off(svc, monkeypatch):
    monkeypatch.delenv(roster_plan.ROSTER_PLAN_ENV_KEY, raising=False)
    boom = pytest.fail  # nothing behind the flag may run
    monkeypatch.setattr(svc, "_fetch_profile_fields", lambda *a, **k: boom("profile read with the flag off"))
    monkeypatch.setattr(svc, "_build_roster_plan_payload", lambda **k: boom("plan built with the flag off"))
    assert _client(svc).get(URL).status_code == 404
    assert _client(svc, signed_in=False).get(URL).status_code == 404


def test_route_requires_auth_when_the_flag_is_on(svc, monkeypatch):
    monkeypatch.setenv(roster_plan.ROSTER_PLAN_ENV_KEY, "1")
    svc.app.dependency_overrides.clear()
    from fastapi.testclient import TestClient

    assert TestClient(svc.app).get(URL).status_code == 401


def test_free_caller_gets_the_quiet_upsell_and_no_plan(svc, monkeypatch):
    monkeypatch.setenv(roster_plan.ROSTER_PLAN_ENV_KEY, "1")
    monkeypatch.setattr(svc, "_fetch_profile_fields", lambda *a, **k: {"entitlement": "free", "sleeper_username": "gm"})
    monkeypatch.setattr(svc, "_resolve_my_roster", lambda *a, **k: ({"roster_id": 1, "players": []}, ""))
    built = []
    monkeypatch.setattr(svc, "_build_roster_plan_payload", lambda **k: built.append(k) or {})
    body = _client(svc).get(URL).json()
    assert body["ok"] is True and body["quiet"] is True and body["is_premium"] is False
    assert body["plan"] is None and body["upsell"]["title"] == "Your roster roadmap"
    assert built == []  # the plan never runs for a Free caller


def test_unlinked_account_is_quiet_with_a_reason(svc, monkeypatch):
    monkeypatch.setenv(roster_plan.ROSTER_PLAN_ENV_KEY, "1")
    monkeypatch.setattr(svc, "_fetch_profile_fields", lambda *a, **k: {"entitlement": "pro", "sleeper_username": ""})
    monkeypatch.setattr(svc, "_resolve_my_roster", lambda *a, **k: (None, "no_sleeper_username_linked"))
    body = _client(svc).get(URL).json()
    assert body["quiet"] is True and body["reason"] == "no_sleeper_username_linked" and body["plan"] is None


def test_invalid_lens_is_rejected(svc, monkeypatch):
    monkeypatch.setenv(roster_plan.ROSTER_PLAN_ENV_KEY, "1")
    assert _client(svc).get(URL + "?lens=Nope").status_code == 422


def test_pro_caller_gets_the_plan(svc, monkeypatch):
    monkeypatch.setenv(roster_plan.ROSTER_PLAN_ENV_KEY, "1")
    monkeypatch.setattr(svc, "_fetch_profile_fields", lambda *a, **k: {"entitlement": "pro", "sleeper_username": "gm"})
    monkeypatch.setattr(svc, "_resolve_my_roster", lambda *a, **k: ({"roster_id": 1, "players": ["q1"]}, ""))
    monkeypatch.setattr(svc.sleeper, "get_league", lambda *a, **k: LEAGUE)
    monkeypatch.setattr(svc, "_fetch_team_stance", lambda *a, **k: "rebuilding")
    seen = {}

    def fake(**kw):
        seen.update(kw)
        return {"plan": {"version": 1, "steps": []}, "trade_window": {"trade_deadline_passed": False}}

    monkeypatch.setattr(svc, "_build_roster_plan_payload", fake)
    body = _client(svc).get(URL).json()
    assert body["ok"] and not body["quiet"] and body["is_premium"] is True and body["upsell"] is None
    assert body["plan"] == {"version": 1, "steps": []}
    assert seen["declared_stance"] == "rebuilding" and seen["lens"] == "Dynasty" and seen["league_id"] == "abc"


def test_existing_gm_plan_and_desk_moves_routes_are_unchanged_by_the_flag(svc, monkeypatch):
    paths = {r.path for r in svc.app.routes}
    assert "/v1/leagues/{league_id}/gm-plan" in paths and "/v1/desk/moves" in paths
    assert "/v1/leagues/{league_id}/roster-plan" in paths


# --- the gather ---------------------------------------------------------------------------------------------------


def _frame():
    def row(pid, name, pos, age, score, **extra):
        return {"player_id": pid, "name": name, "position": pos, "age": age, "team": "KC", "status": "Active",
                "injury_status": "", "value_score": score, "dynasty_score": score, **extra}

    return pd.DataFrame([
        row("q1", "Quinn Back", "QB", 27, 9000), row("r1", "Rex Runner", "RB", 29, 6000), row("r2", "Ray Second", "RB", 24, 3000),
        row("w1", "Will Wide", "WR", 25, 7000), row("w2", "Walt Two", "WR", 26, 5000), row("t1", "Tim End", "TE", 28, 4000),
        row("w3", "Wes Three", "WR", 23, 2500), row("f1", "Free Agent", "RB", 23, 3500), row("x1", "Star Back", "RB", 24, 6500),
    ])


def test_gather_hands_the_existing_surfaces_outputs_to_the_builder(svc, monkeypatch):
    valued = _frame()
    my_roster = {"roster_id": 1, "players": ["q1", "r1", "r2", "w1", "w2", "t1", "w3"], "starters": ["q1", "r1", "r2", "w1", "w2", "t1", "0"]}
    other = {"roster_id": 2, "players": ["x1"]}
    needs = {"positions": [{"position": "RB", "tier": "primary", "need_type": "starter", "starters": 2, "wire_verdict": "marginal",
                            "weakest_slot": {"slot": "RB2", "rank": 11, "of": 12, "pct": 0.9}, "upgrade": {"ppw": 0.0},
                            "future_gap": False, "aging_starters": [], "injured_starters": []}]}
    posture = {"key": "contender", "group": "contender", "label": "Contender", "source": "declared", "confidence": 1.0,
               "rank": 2, "league_size": 12, "record": "5-2", "why": "You set this in Team Situation"}
    card = {
        "partner_team_name": "Rivals", "trade_gain": 900, "send_score": 2500, "receive_score": 6500, "posture": {"label": "Contender"},
        "package": {"send": [{"asset_type": "player", "player_id": "w3", "name": "Wes Three", "position": "WR", "age": 23, "score": 2500}],
                    "receive": [{"asset_type": "player", "player_id": "x1", "name": "Star Back", "position": "RB", "age": 24, "score": 6500}]},
    }
    calls = {}
    monkeypatch.setattr(svc.league_value_settings, "build_valued_players_frame_cached", lambda **k: valued)
    monkeypatch.setattr(svc.sleeper, "get_rosters", lambda *a, **k: [my_roster, other])
    monkeypatch.setattr(svc.league_rankings, "build_league_rankings_frame_cached", lambda **k: pd.DataFrame())
    monkeypatch.setattr(svc, "_resolve_trade_posture", lambda *a, **k: posture)
    monkeypatch.setattr(svc.team_profile_module, "league_team_profiles_cached",
                        lambda **k: {"teams": {"1": {"age": {"core_avg": 26.0, "league_rank": 3, "cliff_ids": [], "rising_ids": []},
                                                      "picks": {"assets": [], "count": 0, "capital": 0, "firsts": 0, "tier": "middle"}}}})
    monkeypatch.setattr(svc.roster_value_model, "league_needs",
                        lambda **k: calls.setdefault("needs_kwargs", k) and SimpleNamespace(for_roster=lambda rid: needs))
    monkeypatch.setattr(svc.waivers_logic, "shared_waiver_adds",
                        lambda *a, **k: calls.setdefault("waiver_kwargs", k) and valued[valued["player_id"] == "f1"])
    monkeypatch.setattr(svc.bye_cover, "build_bye_cover_tile", lambda **k: None)
    monkeypatch.setattr(svc.trade_hub_engine, "generate_trade_idea_records_cached", lambda **k: [card])
    monkeypatch.setattr(svc, "_fetch_gm_target_player_ids", lambda *a, **k: ((), ()))
    monkeypatch.setattr(svc, "_trade_idea_keeper_round_penalty", lambda *a, **k: 0)
    monkeypatch.setattr(svc, "_is_pro_caller", lambda *a, **k: True)
    monkeypatch.setattr(svc, "_shared_playoff_odds_row", lambda *a, **k: {"playoff_probability": 72.0, "eliminated": False})
    monkeypatch.setattr(svc.playoff_bracket, "roster_bracket_status", lambda *a, **k: {"status": "unknown"})
    monkeypatch.setattr(svc.derived_cache, "derive_frame_key", lambda base, derived, *a, **k: derived)
    # This week's lineup inputs (My Team's own: projections, byes, started games) reach the builder; nothing reads the network here.
    monkeypatch.setattr(svc, "_roster_plan_week_context", lambda *a, **k: {
        "week": 8, "weekly_points": {"t1": 9.0}, "bye_ids": [], "started_ids": ["q1"], "kickoff_by_player": {"t1": "2026-12-28T18:00:00+00:00"}})
    drop_calls = []
    monkeypatch.setattr(svc, "_roster_plan_drop_suggestions", lambda **k: drop_calls.append(k) or {
        "f1": {"drop": {"player_id": "w3", "name": "Wes Three", "action": "drop", "reasons": ["bench depth"], "effect": {"lineup_points_ros": 0.0, "weeks": 3}},
               "alternatives": [], "no_good_drop": False}})
    seen_teams = []
    monkeypatch.setattr(svc, "_roster_plan_game_lines", lambda league, teams: seen_teams.extend(teams) or {
        "KC": {"week": 8, "opponent": "LV", "is_home": True, "spread_line": -3.0, "total_line": 47.0}})

    out = svc._build_roster_plan_payload(
        user={"id": "user-1", "_access_token": "tok"}, config=None, league_id="abc", lens="Dynasty", league=LEAGUE,
        my_roster=my_roster, declared_stance="competing",
    )
    plan = out["plan"]
    assert plan["goal"]["posture"]["source"] == "declared"
    assert plan["roster"]["size"]["active_limit"] == 10
    # The need model and the waiver ranker were given the SAME need table inputs: one answer, not two.
    assert calls["waiver_kwargs"]["needs_model"] is needs
    assert calls["waiver_kwargs"]["bracket_out"] is False  # the plan ranks adds the way the Waivers page does for a roster out of the bracket
    assert calls["needs_kwargs"]["only_roster_ids"] == ["1"]
    trade = [s for s in plan["steps"] if s["kind"] == "trade"]
    waiver = [s for s in plan["steps"] if s["kind"] == "waiver"]
    # The waiver and the trade both fill the primary RB need; one step keeps the hole, the other is rejected and audited.
    assert len(trade) + len(waiver) == 1
    assert [r["reason"] for r in plan["rejected"]] == [roster_plan.R_HOLE_ALREADY_FILLED]
    assert out["trade_window"]["trade_deadline_passed"] is False
    assert [a["player_id"] for a in drop_calls[0]["adds"]] == ["f1"]  # the same drop engine as the Waivers page is asked for each add
    assert "KC" in seen_teams and "game_lines_unavailable" not in plan["missing"]  # the roster's and the add's teams were asked for
    assert plan["week_state"]["locked_count"] == 1 and plan["week_state"]["next_kickoff_at"] == "2026-12-28T18:00:00+00:00"


def test_gather_reports_failed_reads_as_unavailable_not_empty(svc, monkeypatch):
    valued = _frame()
    my_roster = {"roster_id": 1, "players": ["q1", "r1", "r2", "w1", "w2", "t1", "w3"], "starters": []}

    def boom(*a, **k):
        raise RuntimeError("down")

    monkeypatch.setattr(svc.league_value_settings, "build_valued_players_frame_cached", lambda **k: valued)
    monkeypatch.setattr(svc.sleeper, "get_rosters", lambda *a, **k: [my_roster])
    monkeypatch.setattr(svc.league_rankings, "build_league_rankings_frame_cached", lambda **k: pd.DataFrame())
    monkeypatch.setattr(svc, "_resolve_trade_posture", lambda *a, **k: {"key": "retool", "group": "retool", "label": "Retool", "source": "client"})
    monkeypatch.setattr(svc.team_profile_module, "league_team_profiles_cached", boom)
    monkeypatch.setattr(svc.roster_value_model, "league_needs", boom)
    monkeypatch.setattr(svc.waivers_logic, "shared_waiver_adds", boom)
    monkeypatch.setattr(svc.bye_cover, "build_bye_cover_tile", boom)
    monkeypatch.setattr(svc.trade_hub_engine, "generate_trade_idea_records_cached", lambda **k: (_ for _ in ()).throw(ValueError("bad")))
    monkeypatch.setattr(svc, "_fetch_gm_target_player_ids", lambda *a, **k: ((), ()))
    monkeypatch.setattr(svc, "_trade_idea_keeper_round_penalty", lambda *a, **k: 0)
    monkeypatch.setattr(svc, "_is_pro_caller", lambda *a, **k: True)
    monkeypatch.setattr(svc, "_shared_playoff_odds_row", boom)
    monkeypatch.setattr(svc.playoff_bracket, "roster_bracket_status", lambda *a, **k: {"status": "unknown"})
    monkeypatch.setattr(svc.derived_cache, "derive_frame_key", lambda base, derived, *a, **k: derived)
    monkeypatch.setattr(svc, "_roster_plan_week_context", boom)  # a failed week-inputs read must not take the plan down
    monkeypatch.setattr(svc, "_roster_plan_game_lines", boom)
    monkeypatch.setattr(svc, "_roster_plan_drop_suggestions", boom)

    plan = svc._build_roster_plan_payload(
        user={"id": "user-1", "_access_token": "tok"}, config=None, league_id="abc", lens="Dynasty", league=LEAGUE,
        my_roster=my_roster, declared_stance="",
    )["plan"]
    assert plan["status"] == "partial"
    for code in ("team_profile_missing", "roster_needs_missing", "waivers_unavailable", "bye_cover_unavailable",
                 "trades_unavailable", "playoff_odds_unavailable", "game_lines_unavailable"):
        assert code in plan["missing"], code
    assert plan["steps"] == [] or all(s["kind"] in ("hold", "lineup") for s in plan["steps"])


def test_failed_drop_suggestions_are_reported_and_the_adds_are_not_offered_on_a_full_roster(svc, monkeypatch):
    valued = _frame()
    full = ["q1", "r1", "r2", "w1", "w2", "t1", "w3"]
    my_roster = {"roster_id": 1, "players": full, "starters": []}
    small = {**LEAGUE, "roster_positions": ["QB", "RB", "RB", "WR", "WR", "TE", "FLEX"]}  # seven active spots: the roster is full

    def boom(*a, **k):
        raise RuntimeError("down")

    monkeypatch.setattr(svc.league_value_settings, "build_valued_players_frame_cached", lambda **k: valued)
    monkeypatch.setattr(svc.sleeper, "get_rosters", lambda *a, **k: [my_roster])
    monkeypatch.setattr(svc.league_rankings, "build_league_rankings_frame_cached", lambda **k: pd.DataFrame())
    monkeypatch.setattr(svc, "_resolve_trade_posture", lambda *a, **k: {"key": "retool", "group": "retool", "label": "Retool", "source": "auto"})
    monkeypatch.setattr(svc.team_profile_module, "league_team_profiles_cached", lambda **k: {"teams": {"1": {"age": {}, "picks": {"assets": [], "count": 0}}}})
    monkeypatch.setattr(svc.roster_value_model, "league_needs", lambda **k: SimpleNamespace(for_roster=lambda rid: {"positions": [
        {"position": "RB", "tier": "primary", "need_type": "starter", "starters": 2, "wire_verdict": "upgrade", "weakest_slot": {"slot": "RB2", "rank": 11, "of": 12},
         "upgrade": {"ppw": 1.0}, "future_gap": False, "aging_starters": [], "injured_starters": []}]}))
    monkeypatch.setattr(svc.waivers_logic, "shared_waiver_adds", lambda *a, **k: valued[valued["player_id"] == "f1"])
    monkeypatch.setattr(svc.bye_cover, "build_bye_cover_tile", lambda **k: None)
    monkeypatch.setattr(svc.trade_hub_engine, "generate_trade_idea_records_cached", lambda **k: [])
    monkeypatch.setattr(svc, "_fetch_gm_target_player_ids", lambda *a, **k: ((), ()))
    monkeypatch.setattr(svc, "_trade_idea_keeper_round_penalty", lambda *a, **k: 0)
    monkeypatch.setattr(svc, "_is_pro_caller", lambda *a, **k: True)
    monkeypatch.setattr(svc, "_shared_playoff_odds_row", lambda *a, **k: {"playoff_probability": 50.0, "eliminated": False})
    monkeypatch.setattr(svc.playoff_bracket, "roster_bracket_status", lambda *a, **k: {"status": "unknown"})
    monkeypatch.setattr(svc.derived_cache, "derive_frame_key", lambda base, derived, *a, **k: derived)
    monkeypatch.setattr(svc, "_roster_plan_week_context", lambda *a, **k: None)
    monkeypatch.setattr(svc, "_roster_plan_game_lines", lambda *a, **k: {})
    monkeypatch.setattr(svc, "_roster_plan_drop_suggestions", boom)

    plan = svc._build_roster_plan_payload(
        user={"id": "user-1", "_access_token": "tok"}, config=None, league_id="abc", lens="Dynasty", league=small,
        my_roster=my_roster, declared_stance="",
    )["plan"]
    assert "waiver_drops_unavailable" in plan["missing"] and plan["status"] == "partial"
    assert [s for s in plan["steps"] if s["kind"] == "waiver"] == []
    assert [r["reason"] for r in plan["rejected"] if r["kind"] == "waiver"] == [roster_plan.R_ROSTER_FULL_NO_DROP]
