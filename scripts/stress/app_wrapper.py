"""Test-only API app for the stress harness (nothing here is product code). Run: uvicorn scripts.stress.app_wrapper:app --port N

The REAL sim router is mounted (``modules.sim.api.mount``) with the real store code: the only things replaced are sign-in (the header
``Authorization: u-<name>`` is the person), the plan (everybody is Pro) and the player pool (the synthetic one). The league, lobby and per-user
backends are the product's own PostgREST classes, pointed at the fake Supabase on 127.0.0.1 (anything else is refused at start).
Per request it records route, status, time and the number of store calls, and serves them at /__stress/stats.
"""

from __future__ import annotations

import contextvars
import os
import resource
import threading
import time

from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import JSONResponse

STORE = os.environ.get("STRESS_STORE_URL", "")
if not STORE.startswith("http://127.0.0.1:"):
    raise SystemExit("stress app: STRESS_STORE_URL must be http://127.0.0.1:<port> (localhost only)")

os.environ.setdefault("SIM_ENABLED", "1")

import requests  # noqa: E402

from modules.sim import api as sim_api  # noqa: E402
from modules.sim.inputs import PlayerPool  # noqa: E402
from modules.sim.synthetic import build_synthetic_pool  # noqa: E402

ROWS, BYES = build_synthetic_pool(7)


class PoolInputs:
    def league_snapshot(self, *a, **k):  # pragma: no cover
        raise AssertionError("not used")

    def player_pool(self, scoring):
        return PlayerPool(ROWS, BYES)


def require_user(authorization: str | None = Header(default=None)):
    if not authorization or not authorization.startswith("u-"):
        raise HTTPException(status_code=401, detail="no")
    return {"id": authorization, "_access_token": "tok"}


def shifted_now():
    """The league clock, moved by the seconds in STRESS_CLOCK_FILE (shared by every process and the timer pass), so the Gauntlet's and the real
    leagues' calendars can be walked without waiting. Unset: the real clock."""
    from datetime import datetime, timedelta, timezone
    try:
        off = float(open(os.environ["STRESS_CLOCK_FILE"]).read().strip() or 0)
    except Exception:  # noqa: BLE001
        off = 0.0
    return datetime.now(timezone.utc) + timedelta(seconds=off)


STORE_MS: list = []  # how long each store call took as the app saw it
LAG: list = []
LIM: list = []  # (threads in use, requests waiting for a thread) of the 40-thread limiter, every 100 ms  # how late the event loop ran a 100 ms tick


async def _lag_probe():
    import asyncio
    while True:
        t = time.perf_counter()
        await asyncio.sleep(0.1)
        LAG.append(round((time.perf_counter() - t - 0.1) * 1000, 1))
        try:
            import anyio.to_thread
            st = anyio.to_thread.current_default_thread_limiter().statistics()
            LIM.append((st.borrowed_tokens, st.tasks_waiting))
        except Exception:  # noqa: BLE001
            pass


CALLS: contextvars.ContextVar = contextvars.ContextVar("stress_calls", default=None)
_orig = requests.Session.request


def _counting(self, method, url, *a, **k):
    if not url.startswith("http://127.0.0.1:"):
        raise RuntimeError("stress harness: refusing a non-local URL")
    box = CALLS.get()
    if box is not None:
        box[0] += 1
    t0 = time.perf_counter()
    try:
        return _orig(self, method, url, *a, **k)
    finally:
        STORE_MS.append(round((time.perf_counter() - t0) * 1000, 1))


requests.Session.request = _counting

app = FastAPI()
sim_api.mount(app, sim_api.SimApiDeps(
    require_user=require_user, is_pro=lambda u: True, sleeper_username=lambda u: "",
    supabase_config=lambda: {"enabled": True, "url": STORE, "anon_key": "local"},
    lobby_service_role=lambda: {"url": STORE, "service_role_key": "local"}, inputs=PoolInputs(),
    **({"league_now": shifted_now} if os.environ.get("STRESS_CLOCK_FILE") else {}),
))

LOCK = threading.Lock()
REC: dict[str, list] = {}  # route template -> [(seconds, status, store_calls)]
STARTED = time.time()


def _route_of(scope) -> str:
    r = scope.get("route")
    return f"{scope.get('method')} {getattr(r, 'path', scope.get('path'))}"


class Recorder:
    """Pure ASGI middleware: times the request and counts the store calls its handler thread made (a contextvar travels into the threadpool)."""

    def __init__(self, inner):
        self.inner = inner

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"].startswith("/__stress"):
            return await self.inner(scope, receive, send)
        box = [0]
        CALLS.set(box)
        status = [0]
        t0 = time.perf_counter()

        async def snd(msg):
            if msg["type"] == "http.response.start":
                status[0] = msg["status"]
            await send(msg)

        try:
            await self.inner(scope, receive, snd)
        finally:
            key = _route_of(scope) if scope.get("route") else f"{scope.get('method')} {scope.get('path')}"
            with LOCK:
                REC.setdefault(key, []).append((time.perf_counter() - t0, status[0], box[0]))


app.add_middleware(Recorder)


@app.get("/__stress/stats")
def stats():
    with LOCK:
        out = {k: v[:] for k, v in REC.items()}
    rss = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / (1024 * 1024)  # macOS reports bytes
    sm, lg = sorted(STORE_MS), sorted(LAG)
    q = lambda xs, f: xs[min(len(xs) - 1, int(f * len(xs)))] if xs else 0  # noqa: E731
    return JSONResponse({"pid": os.getpid(), "rss_mb_peak": round(rss, 1), "routes": out,
                         "store_ms": [q(sm, .5), q(sm, .95), q(sm, .99)], "thread_limiter": [max([x[0] for x in LIM] or [0]), max([x[1] for x in LIM] or [0]), round(sum(x[1] for x in LIM) / max(len(LIM), 1), 1)], "loop_lag_ms": [q(lg, .5), q(lg, .95), q(lg, .99), lg[-1] if lg else 0]})


@app.post("/__stress/reset")
def reset():
    with LOCK:
        REC.clear()
    STORE_MS.clear()
    LAG.clear()
    LIM.clear()
    return {"ok": True}


@app.on_event("startup")
async def _start_probe():
    import asyncio
    import anyio.to_thread
    n = int(os.environ.get("STRESS_THREADS", "0") or 0)  # the product sets its own number in services/mobile_api_service.py; the wrapper has its own app
    if n:
        anyio.to_thread.current_default_thread_limiter().total_tokens = n
    asyncio.get_event_loop().create_task(_lag_probe())
