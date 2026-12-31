"""Scenario 5: the Gauntlet. People sign up over the API, the clock (a shared offset file) walks the calendar: draw, pool drafts spread over minutes,
14 nights, the cut, three knockout nights, the finish. Passes are the real worker, one per simulated minute or night."""

from __future__ import annotations

import asyncio
import os
import tempfile
import time
from collections import Counter
from datetime import datetime, timedelta, timezone

from . import invariants as inv
from .core import Infra, Meter, Net
from .report import render
from .s2_settle import iso

START = datetime(2027, 1, 4, 6, 0, tzinfo=timezone.utc)  # a Monday: sign-up has just opened for the first rank season


async def run(size: int = 200, *, procs: int = 2, delay_ms: float = 40, max_nights: int = 20) -> str:
    clock = os.path.join(tempfile.mkdtemp(prefix="stress_clock_"), "offset")
    os.environ["STRESS_CLOCK_FILE"] = clock

    def set_now(t: datetime) -> None:
        open(clock, "w").write(str((t - datetime.now(timezone.utc)).total_seconds()))

    set_now(START)
    infra = Infra(procs=procs, delay_ms=delay_ms, jitter_ms=delay_ms / 2, flags={"STRESS_CLOCK_FILE": clock})
    infra.start()
    net = Net(infra, Meter())
    log: list[str] = []
    t0 = time.time()
    try:
        p = await infra.worker_pass()
        log.append(f"opening pass {p.get('wall_s')} s: {str(p.get('gauntlet'))[:160]}")
        res = await asyncio.gather(*[net.call("POST", "/v1/sim/gauntlet/enter", f"g{i:04d}", {"team_name": f"Gauntlet Team {i}"}) for i in range(size)])
        ok = sum(1 for st, d, k in res if isinstance(d, dict) and d.get("ok") and d.get("entered"))
        why = Counter(str((d or {}).get("reason") or k) for st, d, k in res if not (isinstance(d, dict) and d.get("entered")))
        log.append(f"{ok}/{size} signed up at once; others: {dict(why)}")
        gs = infra.dump("sim_gauntlets")
        if not gs:
            return "Gauntlet: no row after the opening pass; " + "; ".join(log)
        closes = datetime.strptime(gs[-1]["closes_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        starts = closes + timedelta(hours=2)
        now = closes + timedelta(minutes=1)
        set_now(now)
        draw_passes = []
        for _ in range(8):  # the draw, then the pool drafts, 20 a minute
            draw_passes.append(await infra.worker_pass())
            now += timedelta(minutes=1)
            set_now(now)
            pools = [r for r in infra.dump("sim_leagues") if r.get("variant") == "gauntlet"]
            if pools and all(r["status"] != "open" for r in pools):
                break
        pools = [r for r in infra.dump("sim_leagues") if r.get("variant") == "gauntlet"]
        log.append(f"pools drawn: {len(pools)} of 10 teams; statuses {dict(Counter(r['status'] for r in pools))}; draw/start passes {[p.get('wall_s') for p in draw_passes]} s")
        night_passes = []
        for n in range(1, max_nights):
            set_now(starts + timedelta(days=n, minutes=5))
            night_passes.append(await infra.worker_pass())
            if n == 15:  # the cut of night 14 and a knockout night: an overlapping pass on top of the first
                night_passes.append(await asyncio.gather(infra.worker_pass(), infra.worker_pass()))
            if time.time() - t0 > 540:
                log.append(f"stopped at night {n}: the 10 minute limit")
                break
        pools = [r for r in infra.dump("sim_leagues") if r.get("variant") == "gauntlet"]
        states = Counter(r["status"] for r in pools)
        lids = [r["id"] for r in pools]
        bad, st = inv.log_checks(infra, lids)
        cuts = infra.dump("sim_gauntlet_cuts")
        results = infra.dump("sim_gauntlet_results")
        ticks = Counter(int(r["tick_no"]) for r in pools)
        invs = [f"pool logs: each week once, no gap: {'OK' if not bad else 'FAILED ' + '; '.join(bad[:3])}",
                f"cuts written {len(cuts)} (nights {sorted(c['night'] for c in cuts)}), distinct {len({c['night'] for c in cuts})}: {'OK' if len(cuts) == len({c['night'] for c in cuts}) else 'FAILED twice'}",
                f"results rows {len(results)}, one per person: {'OK' if len(results) == len({r['user_id'] for r in results}) else 'FAILED'}; pool states {dict(states)}; tick numbers {dict(ticks)}"]
        passes = [x for x in night_passes if isinstance(x, dict)]
        extra = log + [f"night passes (s): {[p.get('wall_s') for p in passes]}; errors in passes: {sum(len(p.get('errors', [])) for p in passes)}"]
        infra.passes = passes
        return render(f"Scenario 5, The Gauntlet with {size} people", net.meter, infra, seconds=time.time() - t0, people=size, invariants=invs, extra=extra)
    finally:
        await net.http.aclose()
        infra.stop()
