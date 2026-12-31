"""Scenario 4: many people at one invite code, many leagues created at once, the last seat raced, the start tapped on two devices."""

from __future__ import annotations

import asyncio
import time
from collections import Counter

from .core import Infra, Meter, Net
from .report import render
from .setup import make_league


async def gather_n(coros):
    return await asyncio.gather(*coros)


async def run(size: int = 60, *, procs: int = 4, delay_ms: float = 40) -> str:
    infra = Infra(procs=procs, delay_ms=delay_ms, jitter_ms=delay_ms / 2)
    infra.start()
    meter = Meter()
    net = Net(infra, meter)
    notes, invs = [], []
    t0 = time.time()
    try:
        for seats in (True, False):
            infra.ctl(seats=seats)
            mode = "database seat rule ON" if seats else "seat rule OFF (SQL not run)"
            # A. many people join one code at once (12-team lobby: the host holds one seat, 11 are free)
            code = (await make_league(net, f"RA{int(seats)}", 1, live=False, start=False))["code"]
            res = await gather_n(net.call("POST", f"/v1/sim/lobbies/{code}/join", f"ra{int(seats)}_{i}", {"team_name": f"Team {i}"}) for i in range(size))
            ok = sum(1 for st, d, k in res if isinstance(d, dict) and d.get("ok"))
            reasons = Counter((d or {}).get("reason") for st, d, k in res if isinstance(d, dict) and not d.get("ok"))
            lobby = next(r for r in infra.dump("sim_lobbies") if r["code"] == code)
            mem = [r for r in infra.dump("sim_lobby_members") if r["lobby_id"] == lobby["id"]]
            users = [r["user_id"] for r in mem]
            invs.append(f"[{mode}] A. {size} people at one 12-seat code at once: {ok} joined, refused {dict(reasons)}; members stored {len(mem)} (limit 12), distinct people {len(set(users))}, distinct team names {len({r['team_name'] for r in mem})}: "
                        f"{'OK' if len(mem) <= 12 and len(set(users)) == len(users) else 'FAILED (seats oversold or a person twice)'}")
            # B. the last seat raced by 20
            m = await make_league(net, f"RB{int(seats)}", 11, live=False, start=False)
            res = await gather_n(net.call("POST", f"/v1/sim/lobbies/{m['code']}/join", f"rb{int(seats)}_late{i}", {"team_name": f"Late {i}"}) for i in range(20))
            wins = sum(1 for st, d, k in res if isinstance(d, dict) and d.get("ok"))
            lob = next(r for r in infra.dump("sim_lobbies") if r["code"] == m["code"])
            mem = [r for r in infra.dump("sim_lobby_members") if r["lobby_id"] == lob["id"]]
            invs.append(f"[{mode}] B. last seat raced by 20: {wins} won; members stored {len(mem)} of 12: {'OK' if wins == 1 and len(mem) == 12 else 'FAILED'}; losers told {dict(Counter((d or {}).get('reason') for st, d, k in res if isinstance(d, dict) and not d.get('ok')))}")
        # C. many leagues created at once
        n = size * 5
        res = await gather_n(make_league(net, f"RC{i:04d}", 1, live=False, start=False) for i in range(n))
        codes = [r["code"] for r in res if r and r.get("code")]
        errs = Counter(str(r.get("error"))[:70] for r in res if not r or r.get("error"))
        invs.append(f"C. {n} hosts create a lobby at the same moment: {len(codes)} made, {len(set(codes))} distinct codes, failures {dict(errs)}: {'OK' if len(codes) == len(set(codes)) and not errs else 'CHECK'}")
        # D. the host taps start on two devices (6 sends at once), then the timer runs; one league only
        m = await make_league(net, "RD", 4, live=False, start=False)
        res = await gather_n(net.call("POST", f"/v1/sim/lobbies/{m['code']}/start", m["host"], {}) for _ in range(6))
        await infra.worker_pass()
        lob = next(r for r in infra.dump("sim_lobbies") if r["code"] == m["code"])
        leagues = [r for r in infra.dump("sim_leagues") if r.get("id") == lob.get("league_id")]
        ids = {d["lobby"].get("league_id") for st, d, k in res if isinstance(d, dict) and d.get("ok")}
        invs.append(f"D. start tapped 6 times at once: answers carry {len(ids)} distinct league id(s); leagues in the store for this lobby {len(leagues)}, status {leagues[0]['status'] if leagues else None}: {'OK' if len(ids) == 1 and len(leagues) == 1 else 'FAILED'}")
        # E. late joiners after the start
        res = await gather_n(net.call("POST", f"/v1/sim/lobbies/{m['code']}/join", f"rd_late{i}", {"team_name": f"X{i}"}) for i in range(10))
        mem = [r for r in infra.dump("sim_lobby_members") if r["lobby_id"] == lob["id"]]
        invs.append(f"E. 10 people join right after the start: {sum(1 for st, d, k in res if isinstance(d, dict) and d.get('ok'))} got in; lobby members {len(mem)} (was 4): {'OK' if len(mem) == 4 else 'FAILED'}")
        return render(f"Scenario 4, joins and creates at once (size {size})", meter, infra, seconds=time.time() - t0, people=size + n + 40, invariants=invs, extra=notes)
    finally:
        await net.http.aclose()
        infra.stop()
