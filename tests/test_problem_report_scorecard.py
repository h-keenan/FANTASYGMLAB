"""'Report a problem' row building + endpoint, and the public verdict scorecard."""

from __future__ import annotations

from unittest.mock import Mock, patch
from tests.supabase_http_patch import patch_http

import pytest

from modules import problem_report as pr
from modules import verdict_scorecard as vs


def test_report_row_keeps_user_note_and_context():
    row = pr.build_report_row(
        user_id="u1", category="broken", message="  Lineup page froze  ", screen="Lineup", platform="ios", app_build="1.2.3"
    )
    assert row["user_id"] == "u1" and row["feedback_type"] == "problem_report"
    assert row["message"] == "Lineup page froze" and row["email"] == "" and row["can_contact"] is False
    assert row["context"] == {"screen": "Lineup", "platform": "ios"}


@pytest.mark.parametrize("category,message", [("nope", "text here"), ("broken", "  "), ("broken", "ab")])
def test_report_row_rejects_bad_input(category, message):
    assert pr.build_report_row(user_id="u1", category=category, message=message) is None
    assert pr.build_report_row(user_id="", category="broken", message="text here") is None


def _client(monkeypatch):
    pytest.importorskip("httpx")
    from fastapi.testclient import TestClient

    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_ANON_KEY", "anon-key-for-tests")
    from services import mobile_api_service

    return TestClient(mobile_api_service.app)


def test_report_endpoint_requires_auth_and_stores_own_row(monkeypatch):
    client = _client(monkeypatch)
    assert client.post("/v1/feedback/report", json={"category": "broken", "message": "it broke"}).status_code == 401
    auth = Mock(status_code=200)
    auth.json.return_value = {"id": "user-123", "email": "gm@example.com"}
    with patch_http("get", return_value=auth):
        bad = client.post(
            "/v1/feedback/report", json={"category": "zzz", "message": "it broke"}, headers={"Authorization": "Bearer t"}
        )
        assert bad.status_code == 422
        with patch_http("post", return_value=Mock(status_code=201)) as post:
            ok = client.post(
                "/v1/feedback/report",
                json={"category": "slow", "message": "Waivers takes forever", "screen": "Waivers", "platform": "web"},
                headers={"Authorization": "Bearer t"},
            )
        assert ok.json() == {"ok": True, "reason": ""}
        assert post.call_args.kwargs["json"]["user_id"] == "user-123"
        assert post.call_args.kwargs["json"]["category"] == "slow"
        with patch_http("post", return_value=Mock(status_code=404)):
            down = client.post(
                "/v1/feedback/report", json={"category": "slow", "message": "Waivers slow"}, headers={"Authorization": "Bearer t"}
            )
        assert down.json() == {"ok": False, "reason": "not_available"}


def _decision(kind, outcome, day="2026-10-05"):
    return {"kind": kind, "shown_at": f"{day}T12:00:00+00:00", "result": {"status": "ready", "outcome": outcome}}


def _trade(source="advice", per_week=5.0):
    return {
        "outcome": "yes",
        "trade_summary": {"source": source},
        "result_computed_at": "2026-11-20T00:00:00+00:00",
        "result_summary": {"status": "ready", "basis_version": 2, "production": {"net_points_ppr": 20, "avg_net_per_week": per_week}},
    }


def test_scorecard_withholds_rate_below_minimum_and_counts_honestly():
    rows = [_decision("waiver_add", "right")] * 4 + [_decision("start_sit", "right", "2026-09-01")] * 5 + [
        _decision("start_sit", "wrong", "2026-11-01")
    ] * 2 + [{"kind": "start_sit", "result": {"status": "insufficient_data"}}]
    card = vs.build_scorecard(rows, [_trade(), _trade("own")])
    by = {t["kind"]: t for t in card["types"]}
    assert by["waiver_add"]["n"] == 4 and by["waiver_add"]["hit_rate"] is None
    assert by["start_sit"]["n"] == 7 and by["start_sit"]["right"] == 5 and by["start_sit"]["hit_rate"] == round(5 / 7, 3)
    assert (by["start_sit"]["first_date"], by["start_sit"]["last_date"]) == ("2026-09-01", "2026-11-01")
    assert by["trade_idea"]["n"] == 1  # own-idea trades are not our verdicts
    assert card["overall"]["n"] == 12


def test_scorecard_empty_and_endpoint_fails_soft(monkeypatch):
    assert vs.build_scorecard([], [])["overall"]["hit_rate"] is None
    client = _client(monkeypatch)
    from services import mobile_api_service

    mobile_api_service._scorecard_cache.update(at=0.0, body=None)
    monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    res = client.get("/v1/public/verdict-scorecard")
    assert res.status_code == 200 and res.json()["ok"] is True and res.json()["overall"]["n"] == 0
