"""Scenario 3: a normal evening. Many in-season leagues (copies of a played template), people doing what the screens let them do (league home,
lineup, claims, trades with counters, commissioner tools), a chat that people keep open, a few live drafts, and weeks settling under them.
Scenario 7 reuses ``evening`` with a store that is slow, failing or gone."""

from __future__ import annotations

import asyncio
import random
import time
from collections import Counter
from datetime import datetime, timedelta, timezone

from . import invariants as inv
from . import s1_drafts
from .core import Infra, Meter, Net, cid
from .report import render
from .s2_settle import build_template, clone, find_ids, league_states, set_due
from .setup import make_league


async def chatter(net: Net, lid: str, user: str, stop: asyncio.Event, rng: random.Random, c: Counter) -> None:
    await net.call("POST", "/v1/sim/chat/terms/accept", user, {"version": "2027-01", "birth_month": 6, "birth_year": 1990})
    last = 0
    n = 0
    while not stop.is_set():
        st, d, k = await net.call("GET", f"/v1/sim/leagues/{lid}/chat?since={last}", user)
        if isinstance(d, dict):
            ids = [m.get("id") for m in (d.get("messages") or []) if isinstance(m.get("id"), int)]
            last = max([last] + ids)
            if d.get("reason"):
                c["chat_" + str(d["reason"])] += 1
        if rng.random() < 0.2:  # about one message in 25 s at the fast poll
            n += 1
            st, d, k = await net.call("POST", f"/v1/sim/leagues/{lid}/chat", user, {"text": f"hello {n} from {user[-4:]}", "command_id": cid()})
            c["chat_sent" if isinstance(d, dict) and d.get("ok") else "chat_not_sent_" + str((d or {}).get("reason") if isinstance(d, dict) else k)] += 1
        await asyncio.sleep(5 * (1 + 0.15 * rng.random()))


async def player(net: Net, lid: str, user: str, host: bool, week: int, stop: asyncio.Event, rng: random.Random, c: Counter) -> None:
    await asyncio.sleep(rng.uniform(0, 20))
    base = f"/v1/sim/leagues/{lid}"
    while not stop.is_set():
        r = rng.random()
        if r < 0.30:
            await net.call("GET", base, user)
            await net.call("GET", f"{base}/game/home", user)
        elif r < 0.45:
            await net.call("GET", f"{base}/lineup", user)
            if rng.random() < 0.4:
                st, d, k = await net.call("POST", f"{base}/game/lineup/auto", user, {})
        elif r < 0.60:
            st, fa, k = await net.call("GET", f"{base}/free-agents", user)
            st, ln, k = await net.call("GET", f"{base}/lineup", user)
            adds, mine = find_ids(fa), find_ids(ln)
            if adds and len(mine) > 3 and rng.random() < 0.6:
                st, d, k = await net.call("POST", f"{base}/commands", user, {"kind": "claim", "command_id": cid(), "expected_week": week, "add": rng.choice(adds[:10]), "drop": rng.choice(mine[-4:])})
                c["claim_" + (str(d.get("reason") or "ok") if isinstance(d, dict) else k)] += 1
        elif r < 0.75:
            st, d, k = await net.call("GET", f"{base}/trades", user)
            parts = (d or {}).get("partners") or [] if isinstance(d, dict) else []
            if parts:
                ptid = str(rng.choice(parts).get("team_id") or rng.choice(parts).get("tid") or "")
                st, d, k = await net.call("GET", f"{base}/trades?partner={ptid}", user)
                mine = find_ids((d or {}).get("you", {}).get("roster", {})) if isinstance(d, dict) else []
                theirs = find_ids((d or {}).get("partner", {}).get("roster", {})) if isinstance(d, dict) else []
                if len(mine) > 3 and len(theirs) > 3:
                    st, d2, k = await net.call("POST", f"{base}/trades/offer", user, {"partner": ptid, "give": [mine[3]], "get": [theirs[3]], "command_id": cid(), "expected_week": week})
                    c["trade_offer_" + (str(d2.get("reason") or "ok") if isinstance(d2, dict) else k)] += 1
                    for tid in find_ids(d2, "id")[:1] if isinstance(d2, dict) and d2.get("ok") else []:
                        act = rng.choice(["cancel", "cancel", "decline"])
                        st, d3, k = await net.call("POST", f"{base}/trades/{tid}/{act}", user, {"command_id": cid(), "expected_week": week})
                        c["trade_" + act + "_" + (str(d3.get("reason") or "ok") if isinstance(d3, dict) else k)] += 1
        elif r < 0.85:
            await net.call("GET", f"{base}/transactions", user)
        elif r < 0.95:
            await net.call("GET", f"{base}/game/league", user)
        elif host:
            act = rng.choice(["pause", "resume", "rename"])
            body = {"name": f"Renamed {rng.randint(1, 99)}"} if act == "rename" else None
            st, d, k = await net.call("POST", f"{base}/commissioner/{act}", user, body)
            c["commish_" + act + "_" + (str(d.get("reason") or "ok") if isinstance(d, dict) else k)] += 1
        await asyncio.sleep(rng.uniform(8, 35))


def _child(ports, copies, chat_users, week, duration, q) -> None:
    """One load-generator process for some leagues (so the generator's own CPU cannot explain a slow tail)."""
    import time as _t
    from .core import PARTS
    from .s1_drafts import _Stub

    async def go():
        meter = Meter()
        net = Net(_Stub(ports), meter)
        stop = asyncio.Event()
        c: Counter = Counter()
        ts = [asyncio.create_task(player(net, cp["lid"], u, k == 0, week, stop, random.Random(hash(u) & 0xffff), c)) for cp in copies for k, u in enumerate(cp["users"])]
        ts += [asyncio.create_task(chatter(net, lid, u, stop, random.Random(hash(u) & 0xffff), c)) for lid, u in chat_users]
        await asyncio.sleep(duration)
        stop.set()
        await asyncio.gather(*ts, return_exceptions=True)
        await net.http.aclose()
        return meter, c

    meter, c = asyncio.run(go())
    q.put(({k: v for k, v in meter.t.items()}, dict(meter.kinds), {k: dict(v) for k, v in meter.by_route_kind.items()}, dict(PARTS), dict(c), _t.process_time()))


def _run_children(infra, copies, chat_users, week, duration, shards):
    import multiprocessing as mp
    ctx = mp.get_context("spawn")
    q = ctx.Queue()
    ps = []
    for i in range(shards):
        cps = copies[i::shards]
        keep = {cp["lid"] for cp in cps}
        ps.append(ctx.Process(target=_child, args=([infra.port(j) for j in range(infra.n)], cps, [x for x in chat_users if x[0] in keep], week, duration, q)))
    for p in ps:
        p.start()
    out = [q.get() for _ in ps]
    for p in ps:
        p.join()
    return out


async def evening(net: Net, infra: Infra, size: int, *, duration: int, chatters: int = 200, draft_leagues: int = 3, schedule=None, tpl=None, shards: int = 1) -> dict:
    tpl = tpl or await build_template(net, infra)
    base = {r["id"]: r for r in infra.dump("sim_leagues")}[tpl["lid"]]
    tick0 = int(base["tick_no"])
    week = tick0 + 1
    now = datetime.now(timezone.utc)
    copies = clone(infra, tpl["lid"], size, "e", now + timedelta(days=2))
    lids = [c["lid"] for c in copies]
    rng = random.Random(11)
    due = rng.sample(lids, max(1, size // 4))  # a quarter of the leagues settle during the evening, spread over the middle of it
    for lid in due:
        set_due(infra, lid, now + timedelta(seconds=rng.uniform(duration * 0.2, duration * 0.8)))
    drafts = await asyncio.gather(*[make_league(net, f"ED{i:03d}", rng.randint(4, 12), seconds=30) for i in range(draft_leagues)])
    drafts = [d for d in drafts if d.get("lid")]
    if drafts:
        await infra.worker_pass()
    infra.passes = []
    infra.reset()
    meter = net.meter = Meter()
    stop = asyncio.Event()
    c: Counter = Counter()
    t0 = time.time()
    tasks = []
    chat_users = [(cp["lid"], u) for cp in copies for u in cp["users"][:5]][:chatters]
    if shards > 1:
        tasks.append(asyncio.create_task(asyncio.to_thread(_run_children, infra, copies, chat_users, week, duration, shards)))
    else:
        for cp in copies:
            for k, u in enumerate(cp["users"]):
                tasks.append(asyncio.create_task(player(net, cp["lid"], u, k == 0, week, stop, random.Random(hash(u) & 0xffff), c)))
        for lid, u in chat_users:
            tasks.append(asyncio.create_task(chatter(net, lid, u, stop, random.Random(hash(u) & 0xffff), c)))
    dctx = s1_drafts.Ctx()
    t_end = t0 + duration
    for m in drafts:
        for u in m["users"]:
            tasks.append(asyncio.create_task(s1_drafts.person(net, dctx, m["lid"], u, m["users"], random.Random(hash(u) & 0xffff), t_end)))
        tasks.append(asyncio.create_task(net.call("POST", f"/v1/sim/leagues/{m['lid']}/draft/start", m["host"], {"anyway": True})))

    async def timer():
        nxt = t0 + 10
        running = None
        while time.time() < t_end:
            await asyncio.sleep(max(0, nxt - time.time()))
            nxt += 60
            if running is None or running.done():
                running = asyncio.create_task(infra.worker_pass())
        if running:
            await running

    side = [asyncio.create_task(timer())] + ([asyncio.create_task(schedule(t0, t_end))] if schedule else [])
    await asyncio.sleep(duration)
    stop.set()
    dctx.stop = True
    res = await asyncio.gather(*tasks, return_exceptions=True)
    await asyncio.gather(*side, return_exceptions=True)
    if shards > 1:
        from .core import GEN, PARTS
        for t, kinds, brk, parts, cc, cpu in res[0]:
            for k, v in t.items():
                meter.t[k].extend(v)
            meter.kinds.update(kinds)
            for k, v in brk.items():
                meter.by_route_kind[k].update(v)
            for k, v in parts.items():
                PARTS[k].extend(v)
            c.update(cc)
            GEN["child_cpu"] = GEN.get("child_cpu", 0) + cpu
    return {"lids": lids, "drafts": drafts, "due": due, "tick0": tick0, "t0": t0, "elapsed": time.time() - t0, "counts": c, "people": sum(len(cp["users"]) for cp in copies) + sum(len(d["users"]) for d in drafts), "tpl": tpl, "draft_ctx": dctx}


async def run(size: int, *, duration: int = 300, procs: int = 4, delay_ms: float = 40, chatters: int = 200, shards: int = 2) -> str:
    infra = Infra(procs=procs, delay_ms=delay_ms, jitter_ms=delay_ms / 2)
    infra.start()
    net = Net(infra, Meter())
    try:
        r = await evening(net, infra, size, duration=duration, chatters=chatters, shards=shards)
        await infra.worker_pass()
        st = league_states(infra, r["lids"])
        moved = sum(1 for lid in r["due"] if int(st[lid]["tick_no"]) > r["tick0"])
        bad, stats = inv.log_checks(infra, r["lids"] + [d["lid"] for d in r["drafts"]])
        replay = await inv.replay_checks(infra, r["lids"][:20], limit=20)
        invs = [f"each pick, week, trade once; no player twice; no gap: {'OK' if not bad else 'FAILED ' + '; '.join(bad[:4])} ({stats.get('events', 0)} events)",
                f"leagues that were due during the evening and moved one week: {moved}/{len(r['due'])}",
                f"replay from the start equals checkpoint+tail (first 20): {'OK' if not replay else 'FAILED ' + '; '.join(replay[:3])}"]
        extra = [f"{size} in-season leagues of 12 (6 people each), {len(r['drafts'])} live drafts, {chatters} people in chat; actions: {dict(r['counts'])}"]
        return render(f"Scenario 3, a normal evening ({size} leagues)", net.meter, infra, seconds=r["elapsed"], people=r["people"], invariants=invs, extra=extra, top=22)
    finally:
        await net.http.aclose()
        infra.stop()
