"""Projection status log: default-off, row shape, availability zero reason, idempotency, missing env.

No network: Sleeper, project_player_week and Supabase are all faked.
"""

from __future__ import annotations

from datetime import datetime, timezone

import pytest

from modules import projection_status_log as psl
from scripts import projection_status_snapshot as cli
from scripts import projection_status_score as scorer

NOW = datetime(2026, 12, 22, 14, 7, 5, tzinfo=timezone.utc)
ENV_ON = {psl.FLAG: "1", "SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "k"}


def _ok(point, *, reason=None, mult=1.0, base=10.0):
    return {"status": "ok", "position": "RB", "team": "NYJ", "point_estimate": point, "mean_estimate": point + 0.5,
            "low": 0.0, "high": point + 5, "confidence": "low", "opponent": "BUF", "game_id": "g1", "kickoff_at": "k",
            "basis": {"model_version": "v3.4-test", "recent_weighted_avg_ppr": base,
                      "availability": {"reason": reason, "multiplier": mult}}}


PLAYERS = {
    "1": {"position": "RB", "team": "NYJ", "status": "Active", "injury_status": "Questionable", "practice_participation": "Limited", "gsis_id": "00-1"},
    "2": {"position": "RB", "team": "NYJ", "status": "Injured Reserve", "injury_status": "IR", "injury_body_part": "Knee"},
    "3": {"position": "RB", "team": "NYJ", "status": "Active"},
    "4": {"position": "DEF", "team": "NYJ"},
    "5": {"position": "WR", "team": None},
}
RESULTS = {"1": _ok(12.3), "2": _ok(0.0, reason="reserve_list", mult=0.0, base=14.2), "3": _ok(2.0)}


def _project(pid, week, season, **kw):
    return RESULTS[pid]


def test_flag_default_off():
    assert psl.enabled(environ={}) is False
    assert psl.enabled(environ={psl.FLAG: "0"}) is False
    assert psl.enabled(environ={psl.FLAG: "1"}) is True


def test_collect_rows_matches_served_value_and_captures_zero_reason():
    rows = psl.collect_rows(2026, 15, captured_at=NOW, players=PLAYERS, weekly_stats={}, project=_project)
    by = {r["player_id"]: r for r in rows}
    assert set(by) == {"1", "2", "3"}  # DEF and team-less WR excluded
    assert by["1"]["point_estimate"] == RESULTS["1"]["point_estimate"] == 12.3
    assert (by["1"]["mean_estimate"], by["1"]["low"], by["1"]["high"]) == (12.8, 0.0, 17.3)
    assert by["1"]["model_version"] == "v3.4-test" and by["1"]["zero_reason"] is None
    assert by["1"]["sleeper_practice_participation"] == "Limited" and by["1"]["gsis_id"] == "00-1"
    assert by["2"]["zero_reason"] == "reserve_list" and by["2"]["point_estimate"] == 0.0
    assert by["2"]["sleeper_injury_status"] == "IR" and by["2"]["sleeper_injury_body_part"] == "Knee"
    assert by["2"]["pre_availability_estimate"] == 14.2
    assert by["1"]["capture_bucket"] == "2026-12-22T14:00:00+00:00"


def test_pool_is_bounded_and_keeps_zeroed_high_usage_player():
    rows = psl.collect_rows(2026, 15, captured_at=NOW, players=PLAYERS, weekly_stats={}, project=_project,
                            pool_sizes={"RB": 2})
    assert {r["player_id"] for r in rows} == {"2", "1"}  # zeroed player ranked by 14.2, bench RB dropped


def test_write_rows_posts_with_ignore_duplicates_and_conflict_key():
    calls = []

    class Resp:
        def raise_for_status(self):
            pass

    def post(url, **kw):
        calls.append((url, kw))
        return Resp()

    rows = psl.collect_rows(2026, 15, captured_at=NOW, players=PLAYERS, weekly_stats={}, project=_project)
    assert psl.write_rows(psl.Config("https://x.supabase.co/", "k"), rows, post=post) == 3
    url, kw = calls[0]
    assert url == "https://x.supabase.co/rest/v1/projection_status_snapshots"
    assert "ignore-duplicates" in kw["headers"]["Prefer"]
    assert kw["params"] == {"on_conflict": "capture_bucket,season,week,player_id"}
    # same hour -> identical conflict key, so a re-run cannot add rows
    again = psl.collect_rows(2026, 15, captured_at=NOW.replace(minute=50), players=PLAYERS, weekly_stats={}, project=_project)
    key = lambda r: (r["capture_bucket"], r["season"], r["week"], r["player_id"])  # noqa: E731
    assert sorted(map(key, rows)) == sorted(map(key, again))


def _fake_collect(season, week, captured_at=None):
    return [{"player_id": "1"}]


def test_cli_off_writes_nothing(capsys):
    def boom(*a, **k):
        raise AssertionError("must not collect or write")

    assert cli.main(["--season", "2026", "--week", "15"], environ={}, collect=boom, writer=boom) == 0
    assert "off" in capsys.readouterr().out


def test_cli_on_writes_rows():
    got = {}
    rc = cli.main(["--season", "2026", "--week", "15"], environ=ENV_ON, collect=_fake_collect,
                  writer=lambda cfg, rows: got.setdefault("n", len(rows)))
    assert rc == 0 and got["n"] == 1


def test_cli_on_missing_supabase_env_exits_nonzero(capsys):
    rc = cli.main(["--season", "2026", "--week", "15"], environ={psl.FLAG: "1", "SUPABASE_URL": "", "SUPABASE_SERVICE_ROLE_KEY": ""},
                  collect=_fake_collect, writer=lambda *a: pytest.fail("no write"))
    assert rc == 4 and "missing" in capsys.readouterr().err


def test_cli_write_failure_exit_code():
    def bad(cfg, rows):
        raise RuntimeError("down")

    assert cli.main(["--season", "2026", "--week", "15"], environ=ENV_ON, collect=_fake_collect, writer=bad) == 3


def test_scorer_false_zero_and_status_change():
    snaps = [
        {"season": "2026", "week": "15", "player_id": "2", "captured_at": "a", "zero_reason": "reserve_list", "sleeper_status": "IR", "sleeper_injury_status": ""},
        {"season": "2026", "week": "15", "player_id": "2", "captured_at": "b", "zero_reason": "", "sleeper_status": "Active", "sleeper_injury_status": ""},
        {"season": "2026", "week": "15", "player_id": "9", "captured_at": "a", "zero_reason": "ruled_out", "sleeper_status": "Active", "sleeper_injury_status": "Out"},
    ]
    actuals = [{"season": "2026", "week": "15", "player_id": "2", "played": "1"}, {"season": "2026", "week": "15", "player_id": "9", "played": "0"}]
    out = scorer.score(snaps, actuals)
    assert out["zero_snapshots_scored"] == 2 and out["false_zeros"] == 1 and out["false_zero_rate"] == 0.5
    assert out["players_with_two_snapshots"] == 1 and out["status_change_rate"] == 1.0


def test_logged_values_equal_the_served_external_payload():
    """The row is built from the same result dict the external endpoint shapes, so values match it."""

    from services import mobile_api_service as svc

    result = _ok(12.3, reason="questionable", mult=0.7)
    served = svc._external_projection_payload("1", 2026, 15, result)
    row = psl.build_row("1", PLAYERS["1"], result, season=2026, week=15, captured_at=NOW)
    assert row["point_estimate"] == served["projected_points"]
    assert (row["mean_estimate"], row["low"], row["high"], row["confidence"]) == (
        served["projected_points_mean"], served["low"], served["high"], served["confidence"])
    summary = svc._projection_summary_dict(result)
    assert (row["point_estimate"], row["mean_estimate"], row["low"], row["high"]) == (
        summary["point_estimate"], summary["mean_estimate"], summary["low"], summary["high"])
    assert row["zero_reason"] is None and row["availability_reason"] == "questionable"
