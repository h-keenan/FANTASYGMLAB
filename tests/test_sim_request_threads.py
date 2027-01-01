"""One process works on REQUEST_THREADS requests at once, and every one of them can hold an open database connection."""

from __future__ import annotations

from anyio.to_thread import current_default_thread_limiter
from fastapi import FastAPI
from fastapi.testclient import TestClient

from modules import supabase_http
from modules.sim import backend as sim_backend
from services import mobile_api_service as service


def test_the_server_starts_with_its_own_number_of_request_threads(monkeypatch):
    for name in ("_check_push_token_handoff_key", "_enable_background_sleeper_players_refresh", "_warm_players_cache_at_startup"):
        monkeypatch.setattr(service, name, lambda: None)
    for module in (service.stats_self_heal, service.league_prewarm, service.public_try_examples):
        monkeypatch.setattr(module, "start_background", lambda *a, **k: None)
    app = FastAPI(lifespan=service._lifespan)

    @app.get("/threads")
    async def threads():
        return current_default_thread_limiter().total_tokens

    with TestClient(app) as client:
        assert client.get("/threads").json() == service.REQUEST_THREADS == 100


def test_every_request_thread_can_keep_a_database_connection():
    for session in (supabase_http._session(), sim_backend._session()):
        assert session.get_adapter("https://db.example")._pool_maxsize >= service.REQUEST_THREADS
