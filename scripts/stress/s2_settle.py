"""Scenario 2: the same minute everything is due. A played template league is copied N times (fake_supabase.clone_league) and all copies fall due
at once; timer passes run at minute starts as the systemd timer does (a still-running pass means the next trigger does nothing; 300 s kills it)."""

from __future__ import annotations

import asyncio
import random
import time
from collections import Counter
from datetime import datetime, timedelta, timezone

from . import invariants as inv
from .core import FAKE, Infra, Meter, Net, cid
from .report import render
from .setup import make_league

EPOCH = "1970-01-01T00:00:00Z"


def iso(t: datetime) -> str:
    return t.astimezone(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def find_ids(obj, key="id"):
    out = []
    if isinstance(obj, dict):
        if key in obj and isinstance(obj[key], str):
            out.append(obj[key])
        for v in obj.values():
            out += find_ids(v, key)
    elif isinstance(obj, list):
        for v in obj:
            out += find_ids(v, key)
    return out


def set_due(infra: Infra, lid: str, when: datetime) -> None:
    infra.sync.patch(f"{FAKE}/rest/v1/sim_leagues?id=eq.{lid}", json={"next_due_at": iso(when), "locked_until": EPOCH})


async def activity(net: Net, lid: str, users: list[str], week: int, rng: random.Random) -> Counter:
    """What a league's people leave behind before a week settles: a waiver claim each, one trade offer to a team, a lineup set; the last person does nothing."""
    out: Counter = Counter()
    for u in users[:-1]:
        st, fa, k = await net.call("GET", f"/v1/sim/leagues/{lid}/free-agents", u)
        ids = find_ids(fa, "id") if isinstance(fa, dict) else []
        st, ln, k = await net.call("GET", f"/v1/sim/leagues/{lid}/lineup", u)
        mine = [p for p in find_ids(ln, "id")]
        if ids and len(mine) > 3:
            st, d, k = await net.call("POST", f"/v1/sim/leagues/{lid}/commands", u, {"kind": "claim", "command_id": cid(), "expected_week": week, "add": ids[0], "drop": mine[-1]})
            out["claim_" + str((d or {}).get("reason") or "ok")] += 1
    return out


async def build_template(net: Net, infra: Infra, humans: int = 6) -> dict:
    """One real league through the real routes: lobby, start, the timer's draft pass, two settled weeks with claims, so it has a checkpoint, AI offers and a takeover."""
    m = await make_league(net, "T000", humans, live=False)
    assert m and m.get("lid"), m
    lid = m["lid"]
    await infra.worker_pass()
    rng = random.Random(3)
    notes = Counter()
    for wk in (1, 2):
        notes += await activity(net, lid, m["users"], wk, rng)
        set_due(infra, lid, datetime.now(timezone.utc) - timedelta(seconds=1))
        await infra.worker_pass()
    m["notes"] = dict(notes)
    return m


def clone(infra: Infra, src: str, n: int, prefix: str, due: datetime, full: int = 20) -> list[dict]:
    r = infra.sync.post(f"{FAKE}/__clone", json={"src": src, "n": n, "prefix": prefix, "due_at": iso(due), "full_logs": full}, timeout=300)
    return r.json()


def league_states(infra: Infra, lids: list[str]) -> dict[str, dict]:
    rows = {r["id"]: r for r in infra.dump("sim_leagues")}
    return {lid: rows[lid] for lid in lids if lid in rows}


async def run(size: int, *, passes: int = 8, procs: int = 2, delay_ms: float = 40, overlap_test: bool = True) -> str:
    infra = Infra(procs=procs, delay_ms=delay_ms, jitter_ms=delay_ms / 2)
    infra.start()
    meter = Meter()
    net = Net(infra, meter)
    try:
        tpl = await build_template(net, infra)
        infra.ctl(delay_ms=delay_ms)
        base = {r["id"]: r for r in infra.dump("sim_leagues")}[tpl["lid"]]
        tick0 = int(base["tick_no"])
        copies = clone(infra, tpl["lid"], size, "c", datetime.now(timezone.utc))
        lids = [c["lid"] for c in copies]
        infra.passes = []
        infra.reset()
        t0 = time.time()
        started: list[tuple[float, dict]] = []
        running = None
        nxt = time.time()
        first_cover = None
        timeline = []
        for i in range(passes):
            await asyncio.sleep(max(0, nxt - time.time()))
            nxt = (int(time.time() // 60) + 1) * 60  # the next minute boundary
            if running is not None and not running.done():
                timeline.append((round(time.time() - t0), "trigger skipped: previous pass still running"))
                continue
            running = asyncio.create_task(infra.worker_pass())
            if i == 1 and overlap_test:  # a second pass started on top of the first (an orphaned docker exec after a unit timeout)
                await asyncio.sleep(3)
                extra = asyncio.create_task(infra.worker_pass())
                await extra
                timeline.append((round(time.time() - t0), "overlapping pass finished"))
            await running
            st = league_states(infra, lids)
            ran = sum(1 for r in st.values() if int(r["tick_no"]) > tick0)
            timeline.append((round(time.time() - t0), f"pass {i + 1}: {ran}/{len(lids)} leagues moved one week"))
            if ran == len(lids):
                break
        st = league_states(infra, lids)
        moved = Counter(int(r["tick_no"]) - tick0 for r in st.values())
        shifted = sum(1 for r in st.values() if int(r["tick_no"]) == tick0 and r["next_due_at"] > iso(datetime.now(timezone.utc) - timedelta(minutes=1)) and r["next_due_at"] > iso(datetime.now(timezone.utc)))
        bad, stats = inv.log_checks(infra, lids)
        replay = await inv.replay_checks(infra, lids[:20], limit=20)
        invs = [f"each week scored/advanced once, no gap, no player twice: {'OK' if not bad else 'FAILED ' + '; '.join(bad[:5])} ({stats.get('weeks_scored', 0)} week_scored events over {len(lids)} leagues)",
                f"weeks moved per league (0 = skipped so far): {dict(moved)}; leagues still waiting with a pushed-out time (shifted by a late runner): {shifted}",
                f"replay from the start equals checkpoint+tail (first 20 full logs): {'OK' if not replay else 'FAILED ' + '; '.join(replay[:3])}"]
        extra = [f"{size} leagues of 12 (template had 6 people, claims in, one absent) all due at {iso(datetime.now(timezone.utc))[:16]}; template notes {tpl['notes']}",
                 "timeline: " + "; ".join(f"{a}s {b}" for a, b in timeline),
                 "pass results: " + "; ".join(f"ticked {len(p.get('ticked', []))} ({dict(Counter(t.get('result') for t in p.get('ticked', [])))}) errors {len(p.get('errors', []))} deferred {p.get('deferred', False)}" for p in infra.passes)]
        return render(f"Scenario 2, {size} leagues due in one minute", meter, infra, seconds=time.time() - t0, people=1, invariants=invs, extra=extra)
    finally:
        await net.http.aclose()
        infra.stop()
