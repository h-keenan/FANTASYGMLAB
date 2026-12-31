"""Stress harness core: processes (fake store, API processes, timer passes), the request meter, the client and the report. Localhost only."""

from __future__ import annotations

import asyncio
import atexit
import json
import os
import random
import re
import signal
import statistics
import subprocess
import sys
import time
from collections import Counter, defaultdict
from pathlib import Path
from typing import Any

import httpx

ROOT = Path(__file__).resolve().parents[2]
PY = os.environ.get("STRESS_PY", sys.executable)
FAKE_PORT, APP_PORT0 = 18800, 18801
FAKE = f"http://127.0.0.1:{FAKE_PORT}"
FLAGS = {"SIM_ENABLED": "1", "SIM_FRIEND_SHARED_ENABLED": "1", "SIM_REACTIONS_ENABLED": "1", "SIM_TWISTS_ENABLED": "1", "SIM_CHAT_ENABLED": "1",
         "SIM_GAUNTLET_ENABLED": "1"}
_MINE: list[subprocess.Popen] = []


def refuse_non_local(url: str) -> None:
    if not url.startswith(("http://127.0.0.1:", "http://localhost:")):
        raise SystemExit(f"stress harness: refusing non-local URL {url}")


def _spawn(args, env, **kw) -> subprocess.Popen:
    p = subprocess.Popen(args, cwd=ROOT, env=env, stdout=subprocess.DEVNULL, stderr=kw.pop("stderr", subprocess.DEVNULL), **kw)
    _MINE.append(p)
    return p


def kill_mine() -> None:
    for p in _MINE:
        if p.poll() is None:
            p.terminate()
    for p in _MINE:
        try:
            p.wait(5)
        except Exception:  # noqa: BLE001
            p.kill()


atexit.register(kill_mine)


def rss_mb(pid: int) -> float:
    try:
        return int(subprocess.run(["ps", "-o", "rss=", "-p", str(pid)], capture_output=True, text=True).stdout.strip() or 0) / 1024
    except Exception:  # noqa: BLE001
        return 0.0


def cpu_s(pid: int) -> float:
    try:
        t = subprocess.run(["ps", "-o", "cputime=", "-p", str(pid)], capture_output=True, text=True).stdout.strip()
        parts = [float(x) for x in t.replace(":", " ").split()]
        return parts[0] * 60 + parts[1] if len(parts) == 2 else sum(p * m for p, m in zip(reversed(parts), (1, 60, 3600)))
    except Exception:  # noqa: BLE001
        return 0.0


class Infra:
    def __init__(self, procs: int = 4, delay_ms: float = 40, jitter_ms: float = 20, flags: dict | None = None):
        refuse_non_local(FAKE)
        self.n, self.delay, self.jitter = procs, delay_ms, jitter_ms
        self.flags = {**FLAGS, **(flags or {})}
        self.app: list[subprocess.Popen | None] = [None] * procs
        self.up = [False] * procs
        self.fake: subprocess.Popen | None = None
        self.passes: list[dict] = []
        self.sync = httpx.Client(timeout=30)

    def env(self) -> dict:
        return {**os.environ, **self.flags, "STRESS_STORE_URL": FAKE, "STRESS_THREADS": os.environ.get("STRESS_THREADS", "100"), "PYTHONPATH": str(ROOT), "PYTHONUNBUFFERED": "1"}

    def port(self, i: int) -> int:
        return APP_PORT0 + i

    def start(self) -> None:
        self.fake = _spawn([PY, "-m", "scripts.stress.fake_supabase", "--port", str(FAKE_PORT), "--delay-ms", str(self.delay), "--jitter-ms", str(self.jitter)], self.env())
        for i in range(self.n):
            self.start_app(i, wait=False)
        for i in range(self.n):
            self._wait(i)

    def start_app(self, i: int, wait: bool = True) -> None:
        self.app[i] = _spawn([PY, "-m", "uvicorn", "scripts.stress.app_wrapper:app", "--port", str(self.port(i)), "--log-level", "error", "--no-access-log"],
                             self.env())
        if wait:
            self._wait(i)

    def _wait(self, i: int) -> None:
        for _ in range(120):
            try:
                if self.sync.get(f"http://127.0.0.1:{self.port(i)}/__stress/stats").status_code == 200:
                    self.up[i] = True
                    return
            except Exception:  # noqa: BLE001
                time.sleep(0.5)
        raise RuntimeError(f"app {i} did not start")

    def kill_app(self, i: int) -> None:
        self.up[i] = False
        p = self.app[i]
        if p and p.poll() is None:
            p.send_signal(signal.SIGKILL)
            p.wait()

    def ctl(self, **kw) -> None:
        self.sync.post(f"{FAKE}/__ctl", json=kw)

    def fake_stats(self) -> dict:
        s = self.sync.get(f"{FAKE}/__stats").json()
        if self.fake is not None:
            s["cpu_s"] = round(cpu_s(self.fake.pid), 1)
        return s

    def dump(self, table: str) -> list[dict]:
        return self.sync.get(f"{FAKE}/__dump/{table}", timeout=120).json()

    def reset(self) -> None:
        self.sync.post(f"{FAKE}/__reset_stats")
        for i in range(self.n):
            if self.up[i]:
                self.sync.post(f"http://127.0.0.1:{self.port(i)}/__stress/reset")

    def app_stats(self) -> list[dict]:
        if getattr(self, "_cache", None) is not None:
            return self._cache
        out = []
        for i in range(self.n):
            if self.up[i]:
                try:
                    s = self.sync.get(f"http://127.0.0.1:{self.port(i)}/__stress/stats").json()
                    s.update(rss_now=round(rss_mb(self.app[i].pid), 1), cpu_s=round(cpu_s(self.app[i].pid), 1), idx=i)
                    out.append(s)
                except Exception:  # noqa: BLE001
                    pass
        return out

    async def worker_pass(self, timeout: int = 300, extra_env: dict | None = None) -> dict:
        """One timer pass as a fresh process (what ``docker compose exec ... league_worker`` is). Killed at the unit's TimeoutStartSec (300 s)."""
        t0 = time.perf_counter()
        proc = await asyncio.create_subprocess_exec(PY, "-m", "scripts.stress.worker_pass", cwd=ROOT, env={**self.env(), **(extra_env or {})},
                                                    stdout=asyncio.subprocess.PIPE, stderr=asyncio.subprocess.PIPE)
        try:
            out, err = await asyncio.wait_for(proc.communicate(), timeout)
            took = time.perf_counter() - t0
            line = (out.decode().strip().splitlines() or ["{}"])[-1]
            try:
                res = json.loads(line)
            except ValueError:
                res = {"unparsed": line[:200], "stderr": err.decode()[-300:]}
        except asyncio.TimeoutError:
            proc.kill()
            res, took = {"killed_by_timeout": True}, time.perf_counter() - t0
        res["wall_s"] = round(took, 2)
        res["at"] = time.time()
        self.passes.append(res)
        return res

    def stop_apps(self) -> None:
        self._cache = self.app_stats()
        for i in range(self.n):
            self.kill_app(i)

    def stop(self) -> None:
        kill_mine()


_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def norm(method: str, path: str) -> str:
    p = path.split("?")[0]
    p = _UUID.sub("{id}", p)
    p = re.sub(r"/lobbies/(?!options|mine|preview)[A-Z0-9]{6}", "/lobbies/{code}", p)
    p = re.sub(r"/lobbies/preview/[A-Z0-9]{6}", "/lobbies/preview/{code}", p)
    p = re.sub(r"/(players|teams|trades|chat)/[^/]+", r"/\1/{x}", p)
    return f"{method} {p}"


def pct(xs: list[float], q: float) -> float:
    if not xs:
        return 0.0
    xs = sorted(xs)
    return xs[min(len(xs) - 1, int(q * len(xs)))]


class Meter:
    def __init__(self) -> None:
        self.t: dict[str, list[float]] = defaultdict(list)
        self.kinds: Counter = Counter()
        self.by_route_kind: dict[str, Counter] = defaultdict(Counter)
        self.people_reqs: Counter = Counter()
        self.t0 = time.time()

    def add(self, key: str, sec: float, kind: str, who: str = "") -> None:
        self.t[key].append(sec)
        self.kinds[kind] += 1
        self.by_route_kind[key][kind] += 1
        if who:
            self.people_reqs[who] += 1

    def total(self) -> int:
        return sum(len(v) for v in self.t.values())

    def rows(self) -> list[tuple]:
        out = []
        for k, v in sorted(self.t.items(), key=lambda kv: -len(kv[1])):
            bad = sum(c for kind, c in self.by_route_kind[k].items() if kind != "ok")
            out.append((k, len(v), round(pct(v, .5) * 1000), round(pct(v, .95) * 1000), round(pct(v, .99) * 1000), bad))
        return out

    def overall(self) -> tuple:
        allv = [x for v in self.t.values() for x in v]
        return (len(allv), round(pct(allv, .5) * 1000), round(pct(allv, .95) * 1000), round(pct(allv, .99) * 1000))


# Plain answers a scenario provokes on purpose (races, clocks, rules); anything else that says ok:false is counted as a failure.
EXPECTED_REFUSALS = {"not_your_turn", "time_ran_out", "player_taken", "position_limit", "lineup_needs", "lobby_full", "lobby_started", "already_joined",
                     "week_locked", "draft_paused", "draft_not_live", "draft_over", "team_name_taken", "rate_limited", "not_everyone_here", "already_paused", "not_paused"}
GEN: dict = {"lag": []}
PARTS: dict = defaultdict(list)  # where a request's time went on the client side


class Net:
    """The client side of one run: picks an API process per request (what the proxy does), applies the app's 30 s timeout, classifies the answer."""

    def __init__(self, infra: Infra, meter: Meter, conns: int = 600):
        self.infra, self.meter = infra, meter
        self.http = httpx.AsyncClient(timeout=30, limits=httpx.Limits(max_connections=conns, max_keepalive_connections=conns))
        self.lag = GEN["lag"] = []
        self._t = asyncio.get_event_loop().create_task(self._probe())

    async def _probe(self):
        """How late this load generator's own loop ran a 100 ms tick: if it is large the generator, not the product, is the limit."""
        while True:
            t = time.perf_counter()
            await asyncio.sleep(0.1)
            self.lag.append((time.perf_counter() - t - 0.1) * 1000)

    async def call(self, method: str, path: str, user: str, body: Any = None, *, kind_tag: str = "") -> tuple[int, Any, str]:
        key = norm(method, path)
        t0 = time.perf_counter()
        status, data, kind = 0, None, "ok"
        for attempt in range(3):  # a proxy that cannot connect to one worker sends the request to another
            live = [i for i in range(self.infra.n) if self.infra.up[i]] or list(range(self.infra.n))
            i = random.choice(live)
            try:
                marks: dict = {}

                async def trace(event, info, _m=marks):
                    _m.setdefault(event, time.perf_counter())

                r = await self.http.request(method, f"http://127.0.0.1:{self.infra.port(i)}{path}", headers={"Authorization": f"u-{user}"}, json=body,
                                            extensions={"trace": trace})
                if "http11.send_request_headers.started" in marks and "http11.receive_response_headers.complete" in marks:
                    PARTS["pool_wait"].append(marks["http11.send_request_headers.started"] - t0)
                    PARTS["connect"].append(marks.get("connection.connect_tcp.complete", 0) - marks.get("connection.connect_tcp.started", 0))
                    PARTS["server"].append(marks["http11.receive_response_headers.complete"] - marks["http11.send_request_headers.started"])
                    PARTS["body_done"].append(time.perf_counter() - marks["http11.receive_response_headers.complete"])
                status = r.status_code
                try:
                    data = r.json()
                except ValueError:
                    data = None
                break
            except httpx.ConnectError:
                kind = "conn"
                await asyncio.sleep(0.05)
                continue
            except httpx.TimeoutException:
                status, kind = 0, "timeout"
                break
            except httpx.TransportError:
                status, kind = 0, "conn"
                break
        else:
            status, kind = 0, "conn"
        if kind == "ok":
            reason = data.get("reason") if isinstance(data, dict) else None
            if status == 503 and reason == "sim_busy":
                kind = "busy"
            elif status == 429:
                kind = "limited"
            elif status >= 500:
                kind = "http_5xx"
            elif status >= 400:
                kind = "http_4xx"
            elif reason == "sim_storage_unavailable":
                kind = "storage"
            elif isinstance(data, dict) and data.get("ok") is False and reason and reason not in EXPECTED_REFUSALS:
                kind = "refused:" + str(reason)  # an answer the scenario did not expect counts as a failure, not as ok
        self.meter.add(key, time.perf_counter() - t0, kind, user)
        return status, data, kind


# ------------------------------------------------------------------------------------------------ the real client's constants


def client_constants() -> dict:
    """The draft client's polling numbers, read from the real client file so the people here behave as it does."""
    text = (ROOT / "web-next/src/lib/simLeagueDraft.ts").read_text()
    out = {}
    for name in ("POLL_LIVE_MS", "POLL_PAUSED_MS", "POLL_MAX_BACKOFF_MS", "POLL_LIMITED_MS", "ROOM_READ_MIN_GAP_MS", "ROOM_READ_FULL_EVERY_MS"):
        m = re.search(rf"export const {name} = ([0-9_]+);", text)
        out[name] = int(m.group(1).replace("_", "")) if m else None
    return out


def cid() -> str:
    return "c" + "".join(random.choices("abcdefghijklmnopqrstuvwxyz0123456789", k=14))
