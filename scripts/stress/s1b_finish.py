"""Scenario 1b: a few drafts played to the end by the timer alone (nobody taps), then into the season and past the first week. A shared clock offset
file moves time forward (fast clock), the real worker pass runs between jumps."""

from __future__ import annotations

import os
import tempfile
import time
from collections import Counter
from datetime import datetime, timezone

from . import invariants as inv
from .core import Infra, Meter, Net
from .report import render
from .setup import make_league


async def run(size: int = 3, *, procs: int = 2, delay_ms: float = 40) -> str:
    clock = os.path.join(tempfile.mkdtemp(prefix="stress_clock_"), "offset")
    os.environ["STRESS_CLOCK_FILE"] = clock
    off = [0.0]

    def jump(sec: float) -> None:
        off[0] += sec
        open(clock, "w").write(str(off[0]))

    jump(0)
    infra = Infra(procs=procs, delay_ms=delay_ms, jitter_ms=delay_ms / 2)
    infra.start()
    net = Net(infra, Meter())
    t0 = time.time()
    log = []
    try:
        leagues = [await make_league(net, f"FN{i}", 3 + i, seconds=30) for i in range(size)]
        await infra.worker_pass()  # the opening pass: the draft room opens
        for m in leagues:
            st0, d0, k0 = await net.call("POST", f"/v1/sim/leagues/{m['lid']}/draft/start", m["host"], {"anyway": True})
            log.append(f"draft/start answer: {st0} {str(d0)[:160]}")
        lids = [m["lid"] for m in leagues]
        passes = []
        done_at = None
        for step in range(1, 90):
            jump(40)  # one pick clock plus a little per round of the timer
            p = await infra.worker_pass()
            passes.append(p.get("wall_s"))
            rows = {r["id"]: r for r in inv.league_rows(infra)}
            picks = inv.log_checks(infra, lids)[1].get("picks", 0)
            if step in (1, 2, 5):
                log.append(f"step {step}: picks {picks}, passes' draft results: {str({k: v for k, v in p.items() if 'draft' in k})[:200]}")
            if all(rows[l].get("status") == "playing" and int(rows[l].get("tick_no", 0)) >= 0 for l in lids) and picks >= 108 * len(lids):
                done_at = step
                break
            if time.time() - t0 > 500:
                break
        rows = {r["id"]: r for r in inv.league_rows(infra)}
        log.append(f"draft stage: {len(passes)} timer passes, each jump 40 s of league time; all {len(lids)} leagues full of picks and playing: {done_at is not None}; statuses {dict(Counter(rows[l]['status'] for l in lids))}")
        bad, st = inv.log_checks(infra, lids)
        log.append(f"picks in the logs {st.get('picks', 0)} of {108 * len(lids)}")
        r0 = rows[lids[0]]
        evs = inv.events_by_league(infra).get(lids[0], [])
        log.append(f"league row: { {k: r0.get(k) for k in ('status','tick_no','next_due_at','paused_at')} }; event types {dict(Counter(e.get('type') for e in evs))}")
        before = {l: int(rows[l]["tick_no"]) for l in lids}
        for _ in range(3):  # past the first week: a day and a bit per jump
            due = max(datetime.strptime(r["next_due_at"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc) for r in inv.league_rows(infra) if r["id"] in lids)
            off[0] = (due - datetime.now(timezone.utc)).total_seconds() + 30  # just after the week is due, as the minute timer would meet it
            open(clock, "w").write(str(off[0]))
            pp = await infra.worker_pass()
            log.append(f"day pass: {str({k: (v if not isinstance(v, list) else len(v)) for k, v in pp.items()})[:300]}")
        rows = {r["id"]: r for r in inv.league_rows(infra)}
        log.append(f"after: {[(r['status'], r['tick_no'], r['next_due_at']) for r in rows.values()][:3]}; now offset {off[0]:.0f}s")
        moved = {l: int(rows[l]["tick_no"]) - before[l] for l in lids}
        log.append(f"after three days of league time and three timer passes, weeks moved per league: {moved}")
        bad, st = inv.log_checks(infra, lids)
        replay = await inv.replay_checks(infra, lids)
        invs = [f"log checks: {'OK' if not bad else 'FAILED ' + '; '.join(bad[:4])} ({st.get('picks', 0)} picks)",
                f"replay equals checkpoint+tail: {'OK' if not replay else 'FAILED ' + '; '.join(replay[:3])}",
                f"every league finished its draft and settled weeks by the timer alone: {'OK' if done_at and all(v >= 1 for v in moved.values()) else 'NOT SHOWN'}"]
        infra.passes = infra.passes
        return render(f"Scenario 1b, {size} drafts finished by the timer alone", net.meter, infra, seconds=time.time() - t0, people=sum(len(m['users']) for m in leagues), invariants=invs, extra=log)
    finally:
        await net.http.aclose()
        infra.stop()
