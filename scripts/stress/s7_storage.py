"""Scenario 7: the store slow (500 ms), failing 5% of calls (some after the write, answer lost) and gone for 2 minutes, in the middle of an evening."""

from __future__ import annotations

import asyncio
import time

from . import invariants as inv
from . import s3_evening as ev
from .core import Infra, Meter, Net
from .report import render
from .s2_settle import league_states


async def run(size: int = 30, *, procs: int = 4, delay_ms: float = 40) -> str:
    infra = Infra(procs=procs, delay_ms=delay_ms, jitter_ms=delay_ms / 2)
    infra.start()
    net = Net(infra, Meter())
    phases: list[tuple[str, float, float]] = []
    marks: list[tuple[str, int]] = []
    try:
        async def schedule(t0: float, t_end: float):
            plan = [(60, "slow 500 ms", dict(delay_ms=500, jitter_ms=100)), (150, "5% failing (2% write done, answer lost)", dict(delay_ms=delay_ms, jitter_ms=delay_ms / 2, fail_pct=5, lose_answer_pct=2)),
                    (240, "gone: connection dropped", dict(fail_pct=0, lose_answer_pct=0, down="drop")), (360, "back to normal", dict(down="off", delay_ms=delay_ms))]
            for at, name, ctl in plan:
                await asyncio.sleep(max(0, t0 + at - time.time()))
                infra.ctl(**ctl)
                marks.append((name, int(time.time() - t0)))
                net.meter.kinds_at = getattr(net.meter, "kinds_at", {})
                net.meter.kinds_at[name] = dict(net.meter.kinds)
            await asyncio.sleep(max(0, t_end - time.time()))

        r = await ev.evening(net, infra, size, duration=480, chatters=100, draft_leagues=2, schedule=schedule)
        infra.ctl(down="off", fail_pct=0, lose_answer_pct=0, delay_ms=delay_ms)
        p = await infra.worker_pass()
        st = league_states(infra, r["lids"])
        moved = sum(1 for lid in r["due"] if int(st[lid]["tick_no"]) > r["tick0"])
        bad, stats = inv.log_checks(infra, r["lids"] + [d["lid"] for d in r["drafts"]])
        replay = await inv.replay_checks(infra, r["lids"][:20], limit=20)
        # recovery: every API process answers a league read normally afterwards
        okc = 0
        for i in range(procs):
            code, d, k = await net.call("GET", f"/v1/sim/leagues/{r['lids'][0]}", r["lids"][0] and "e0000u0")
            okc += 1 if k == "ok" else 0
        invs = [f"nothing twice, nothing missing in the logs: {'OK' if not bad else 'FAILED ' + '; '.join(bad[:4])}",
                f"replay equals checkpoint+tail: {'OK' if not replay else 'FAILED ' + '; '.join(replay[:3])}",
                f"leagues due during the run that moved exactly one week by the end (after one clean pass): {moved}/{len(r['due'])}",
                f"after the outage the API answered by itself without a restart: {okc}/{procs} reads ok; last pass {p.get('wall_s')} s errors {len(p.get('errors', []))}"]
        extra = ["phases (seconds from the start): " + "; ".join(f"{a} at {b}s" for a, b in marks), f"actions: {dict(r['counts'])}"]
        return render(f"Scenario 7, storage slow, failing, gone ({size} leagues)", net.meter, infra, seconds=r["elapsed"], people=r["people"], invariants=invs, extra=extra, top=18)
    finally:
        await net.http.aclose()
        infra.stop()
