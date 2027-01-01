"""The client-facing projection summary says so only when his chance to play really scaled the estimate."""

from services import mobile_api_service as svc


def _result(availability):
    return {
        "status": "ok",
        "point_estimate": 12.0,
        "mean_estimate": 12.5,
        "low": 6.0,
        "high": 19.0,
        "confidence": "medium",
        "opponent": "DET",
        "basis": {"availability": availability},
    }


def test_questionable_weighting_is_reported():
    out = svc._projection_summary_dict(_result({"applied": True, "multiplier": 0.7, "reason": "questionable", "injury_label": "Questionable"}))
    assert out["availability"] == {"applied": True, "chance": 0.7, "label": "Questionable"}


def test_nothing_reported_when_not_scaled():
    for adj in (
        {"applied": False, "multiplier": 1.0, "reason": None, "injury_label": None},
        {"applied": True, "multiplier": 0.0, "reason": "ruled_out", "injury_label": "Out"},
    ):
        assert "availability" not in svc._projection_summary_dict(_result(adj))


def test_no_block_without_a_projection():
    out = svc._projection_summary_dict({"status": "bye_week", "basis": {"availability": {"applied": True, "multiplier": 0.7}}})
    assert "availability" not in out
