import logging

import pytest
from fastapi import FastAPI, HTTPException
from fastapi.testclient import TestClient

from modules import api_request_timing as art


class Clock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t


def _lines(caplog, prefix="api_timing"):
    return [r.getMessage() for r in caplog.records if r.getMessage().startswith(prefix)]


def test_percentiles():
    vals = [float(i) for i in range(1, 101)]
    assert art.percentile(vals, 50) == 50.0
    assert art.percentile(vals, 95) == 95.0
    assert art.percentile(vals, 99) == 99.0
    assert art.percentile([7.0], 99) == 7.0


def test_window_rollover_emits_one_line_per_route_and_resets(caplog):
    caplog.set_level(logging.INFO, logger="fantasygm.api_timing")
    clk = Clock()
    agg = art.TimingAggregator(window_s=60, slow_ms=0, clock=clk)
    for i in range(1, 11):
        agg.record("GET", "/v1/a/{x}", 200, float(i))
    agg.record("GET", "/v1/a/{x}", 404, 5.0)
    agg.record("POST", "/v1/b", 500, 5.0)
    assert not _lines(caplog, "api_timing pid")
    clk.t = 61
    agg.record("GET", "/v1/a/{x}", 200, 1.0)  # triggers flush of the closed window (this one included)
    out = _lines(caplog, "api_timing pid")
    assert len(out) == 2
    a = next(l for l in out if "route=/v1/a/{x}" in l)
    assert "n=12" in a and "c4xx=1" in a and "c5xx=0" in a and "max=10.0" in a
    b = next(l for l in out if "route=/v1/b" in l)
    assert "c5xx=1" in b
    caplog.clear()
    clk.t = 200
    agg.record("GET", "/v1/a/{x}", 200, 3.0)
    out = _lines(caplog, "api_timing pid")
    assert len(out) == 1 and "n=1 " in out[0]


def test_route_cap_and_unknown_method_bounded():
    agg = art.TimingAggregator(max_routes=3, slow_ms=0)
    for i in range(50):
        agg.record("GET", f"/r{i}", 200, 1.0)
    agg.record("BREW", "/x", 200, 1.0)
    assert len(agg._stats) <= 5
    assert ("GET", art.OVERFLOW) in agg._stats
    assert any(m == "OTHER" for m, _ in agg._stats)


def test_event_rate_limit_and_health_quiet(caplog):
    caplog.set_level(logging.INFO, logger="fantasygm.api_timing")
    agg = art.TimingAggregator(slow_ms=100, max_events=2)
    for _ in range(10):
        agg.record("GET", "/v1/s", 200, 500.0)
    assert len(_lines(caplog, "api_timing_event")) == 2
    assert agg._stats[("GET", "/v1/s")].suppressed == 8
    caplog.clear()
    for _ in range(5):
        agg.record("GET", "/health", 503, 5000.0)
    assert not _lines(caplog, "api_timing_event")
    assert agg._stats[("GET", "/health")].c5 == 5


@pytest.fixture
def client(monkeypatch):
    from services import mobile_api_service as svc

    monkeypatch.setattr(art, "_aggregator", art.TimingAggregator(window_s=0.0, slow_ms=0))
    app = FastAPI()

    @app.get("/v1/dash/{league_id}")
    def dash(league_id: str):
        return {"ok": True}

    @app.get("/boom/{item}")
    def boom(item: str):
        raise RuntimeError("kaboom")

    @app.get("/teapot")
    def teapot():
        raise HTTPException(status_code=503, detail="down")

    app.add_middleware(svc._ServerTimingMiddleware)
    return TestClient(app, raise_server_exceptions=False)


def test_middleware_logs_template_only_and_no_request_content(client, caplog, monkeypatch):
    caplog.set_level(logging.INFO, logger="fantasygm.api_timing")
    res = client.get(
        "/v1/dash/SENTINEL_LEAGUE_123?token=SENTINEL_QUERY",
        headers={"Authorization": "Bearer SENTINEL_HEADER", "Cookie": "s=SENTINEL_COOKIE", "X-Forwarded-For": "9.9.9.9"},
    )
    assert res.status_code == 200
    client.get("/nope/SENTINEL_SCANNER?x=SENTINEL_QUERY")
    text = "\n".join(r.getMessage() for r in caplog.records if r.name == "fantasygm.api_timing")
    assert "route=/v1/dash/{league_id}" in text
    assert "route=<unmatched>" in text
    for s in ("SENTINEL_LEAGUE", "SENTINEL_QUERY", "SENTINEL_HEADER", "SENTINEL_COOKIE", "SENTINEL_SCANNER", "9.9.9.9", "testclient"):
        assert s not in text


def test_5xx_counted_and_exception_behavior_unchanged(client, caplog):
    caplog.set_level(logging.INFO, logger="fantasygm.api_timing")
    assert client.get("/boom/abc").status_code == 500
    assert client.get("/teapot").status_code == 503
    text = "\n".join(_lines(caplog, "api_timing"))
    assert "route=/boom/{item}" in text and "status=500" in text
    assert "route=/teapot" in text and "status=503" in text
    assert "kaboom" not in text and "abc" not in text.replace("api_timing", "")
    # an unhandled error still propagates when the test client is told to raise
    from services import mobile_api_service as svc  # noqa: F401
    strict = TestClient(client.app, raise_server_exceptions=True)
    with pytest.raises(RuntimeError):
        strict.get("/boom/abc")


def test_flag_off_emits_nothing(client, caplog, monkeypatch):
    monkeypatch.setenv("API_REQUEST_TIMING", "0")
    caplog.set_level(logging.INFO, logger="fantasygm.api_timing")
    assert client.get("/v1/dash/x").status_code == 200
    assert client.get("/boom/x").status_code == 500
    assert not _lines(caplog, "api_timing")


def test_timer_exception_does_not_affect_response(client, monkeypatch):
    def explode(*a, **k):
        raise RuntimeError("timer bug")

    monkeypatch.setattr(art, "get_aggregator", explode)
    res = client.get("/v1/dash/x")
    assert res.status_code == 200 and res.json() == {"ok": True}
    monkeypatch.setattr(art, "route_template", explode)
    assert client.get("/v1/dash/x").status_code == 200
