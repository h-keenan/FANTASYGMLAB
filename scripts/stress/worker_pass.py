"""One league-worker pass against the fake store, as the timer runs it (a fresh process each minute): prints one JSON line.
Test-only wrapper: it hands the product's ``league_worker.main`` the synthetic pool instead of the real one."""

from __future__ import annotations

import io
import json
import os
import sys
import time

STORE = os.environ.get("STRESS_STORE_URL", "")
if not STORE.startswith("http://127.0.0.1:"):
    raise SystemExit("worker pass: STRESS_STORE_URL must be http://127.0.0.1:<port>")

t0 = time.perf_counter()
from modules.sim import league_worker  # noqa: E402
from modules.sim.inputs import PlayerPool  # noqa: E402
from modules.sim.league_store import LeagueStore, ServiceRoleLeagueBackend  # noqa: E402
from modules.sim.synthetic import build_synthetic_pool  # noqa: E402

ROWS, BYES = build_synthetic_pool(7)
imported = time.perf_counter() - t0
buf = io.StringIO()
t1 = time.perf_counter()
def _now():
    from datetime import datetime, timedelta, timezone
    try:
        off = float(open(os.environ["STRESS_CLOCK_FILE"]).read().strip() or 0)
    except Exception:  # noqa: BLE001
        off = 0.0
    return datetime.now(timezone.utc) + timedelta(seconds=off)


code = league_worker.main([], environ=dict(os.environ), now=_now, store=LeagueStore(ServiceRoleLeagueBackend(STORE, "local")),
                          pool_loader=lambda settings: PlayerPool(ROWS, BYES), out=buf)
took = time.perf_counter() - t1
try:
    body = json.loads(buf.getvalue().strip().splitlines()[-1])
except Exception:  # noqa: BLE001
    body = {"raw": buf.getvalue()[-300:]}
body.update(exit=code, pass_s=round(took, 2), import_s=round(imported, 2))
print(json.dumps(body))
