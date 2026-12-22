"""Raw-body readers refuse oversized bodies before buffering them."""

from __future__ import annotations

import pytest

pytest.importorskip("httpx")

from fastapi import FastAPI, Request
from fastapi.testclient import TestClient

from modules import request_limits


def _client():
    app = FastAPI()

    @app.post("/echo")
    async def echo(request: Request):
        body = await request_limits.read_body_limited(request, 100)
        return {"n": len(body)}

    return TestClient(app)


def test_small_body_is_read():
    assert _client().post("/echo", content=b"x" * 100).json() == {"n": 100}


def test_declared_oversize_is_rejected_with_413():
    assert _client().post("/echo", content=b"x" * 101).status_code == 413


def test_chunked_oversize_without_content_length_is_rejected():
    def gen():
        for _ in range(5):
            yield b"x" * 40

    assert _client().post("/echo", content=gen()).status_code == 413


def test_webhook_endpoints_use_the_bounded_reader():
    import inspect

    from services import revenuecat_webhook_service, stripe_webhook_service

    for module in (revenuecat_webhook_service, stripe_webhook_service):
        source = inspect.getsource(module)
        assert "request.body()" not in source
        assert "read_body_limited" in source
