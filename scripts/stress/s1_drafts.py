"""Scenario 1: many live drafts at once. People behave as the web client does (simLeagueDraft.ts): a light poll every 2 s, a full room read at least
every 20 s or when a poll says it needs one, one command id per pick that is reused on a retry, Try again after busy."""

from __future__ import annotations

import asyncio
import random
import time

from . import invariants as inv
from .core import Infra, Meter, Net, cid, client_constants
from .report import render
from .setup import humans_2_to_12, make_many

K = client_constants()
import os  # noqa: E402
NEW_CLIENT = os.environ.get("STRESS_CLIENT", "new") == "new"  # new: the client after perf/draft-load (own pick or clock pick -> room read; player list re-read every 6 s)


class Ctx:
    def __init__(self):
        self.stop = False
        self.done_leagues: set[str] = set()
        self.kills = 0
        self.picks_ok = 0
        self.dups = 0
        self.refused = __import__("collections").Counter()
        self.unsent = 0


async def person(net: Net, c: Ctx, lid: str, user: str, users: list[str], rng: random.Random, t_end: float) -> None:
    room: dict | None = None
    want_room, last_room, errors, my_tid, pending_n = True, -1e9, 0, None, -1
    changed_picks, last_players = False, -1e9
    afk = rng.random() < 0.03
    away_at = time.time() + rng.uniform(20, 200) if rng.random() < 0.15 else None  # a reconnect: the app goes to the background
    await asyncio.sleep(rng.uniform(0, 5))
    while not c.stop and time.time() < t_end and lid not in c.done_leagues:
        if away_at and time.time() > away_at:
            await asyncio.sleep(rng.uniform(20, 40))
            away_at, want_room = None, True
        t0 = time.time()
        if want_room or room is None:
            st, d, k = await net.call("GET", f"/v1/sim/leagues/{lid}/draft?page_size=25", user)
        else:
            st, d, k = await net.call("GET", f"/v1/sim/leagues/{lid}/draft/poll?since={room.get('seq') or 0}&have={len(room.get('picks') or [])}", user)
        if k != "ok" or not isinstance(d, dict) or d.get("ok") is False:
            errors += 1
            if k == "limited":
                await asyncio.sleep(max(K["POLL_LIMITED_MS"] / 1000, 5) * (1 + .15 * rng.random()))
            else:
                await asyncio.sleep(min(K["POLL_MAX_BACKOFF_MS"], 2000 * 2 ** (errors - 1)) / 1000 * (1 + .15 * rng.random()))
            continue
        errors = 0
        if want_room or room is None:
            room, want_room, last_room = d, False, t0
            my_tid = (d.get("you") or {}).get("team_id")
        else:
            need = d.get("state") != room.get("state")
            if d.get("changed"):
                have = room.get("picks") or []
                fr = d.get("picks_from") or 0
                fresh = d.get("picks") or []
                if fr > len(have) or (fr == 0 and len(have) > len(fresh)):
                    need = True
                room["picks"] = (fresh if fr == 0 else have[:fr] + fresh)
                if NEW_CLIENT:
                    teams = {t.get("team_id"): t for t in (room.get("teams") or [])}
                    made = lambda p: p.get("auto") and (p.get("team_id") not in teams or (not teams[p["team_id"]].get("is_ai") and not teams[p["team_id"]].get("auto")))  # noqa: E731
                    if any(made(p) or p.get("team_id") == my_tid for p in fresh):
                        need = True
                    changed_picks = True
                elif any(p.get("auto") or p.get("team_id") == my_tid for p in fresh):
                    need = True
            room.update(state=d.get("state"), seq=d.get("seq"), clock=d.get("clock"))
            want_room = need or t0 - last_room >= K["ROOM_READ_FULL_EVERY_MS"] / 1000
        if NEW_CLIENT and changed_picks and t0 - last_players >= 6:  # the player list's own re-read: at most every 6 s when picks changed
            last_players, changed_picks = t0, False
            asyncio.create_task(net.call("GET", f"/v1/sim/leagues/{lid}/draft?page=1&page_size=25&only=players", user))
        state = room.get("state")
        if state == "complete":
            c.done_leagues.add(lid)
            return
        clock = room.get("clock") or {}
        if state == "live" and my_tid and clock.get("team_id") == my_tid and pending_n != clock.get("pick") and not afk:
            pending_n = clock["pick"]
            asyncio.create_task(pick(net, c, lid, user, users, room, rng))
        gap = K["POLL_LIVE_MS"] if state == "live" else K["POLL_PAUSED_MS"]
        if state == "scheduled":
            gap = 2000
        await asyncio.sleep(max(0.05, gap / 1000 * (1 + .15 * rng.random()) - (time.time() - t0)) if not want_room else max(0.25, K["ROOM_READ_MIN_GAP_MS"] / 1000 - (time.time() - last_room)))


async def pick(net: Net, c: Ctx, lid: str, user: str, users: list[str], room: dict, rng: random.Random) -> None:
    items = [p["id"] for p in ((room.get("best") or {}).get("items") or [])]
    taken = {p["player"]["id"] for p in room.get("picks") or []}
    items = [i for i in items if i not in taken] or items
    if not items:
        return
    pid = rng.choice(items[:4])
    await asyncio.sleep(rng.uniform(0.5, 2.5))  # thinking
    command = cid()
    tasks = []
    if rng.random() < 0.05:  # a double tap: two sends of the same command at once
        tasks.append(asyncio.create_task(net.call("POST", f"/v1/sim/leagues/{lid}/draft/pick", user, {"pid": pid, "command_id": command})))
    if rng.random() < 0.04 and len(users) > 1:  # somebody else taps the same player out of turn
        other = rng.choice([u for u in users if u != user])
        tasks.append(asyncio.create_task(net.call("POST", f"/v1/sim/leagues/{lid}/draft/pick", other, {"pid": pid, "command_id": cid()})))
    for attempt in range(5):  # Try again after busy / lost answer: the SAME command id
        st, d, k = await net.call("POST", f"/v1/sim/leagues/{lid}/draft/pick", user, {"pid": pid, "command_id": command})
        if k in ("ok",) and isinstance(d, dict):
            if d.get("ok") and d.get("duplicate"):
                c.dups += 1
            elif d.get("ok"):
                c.picks_ok += 1
            else:
                c.refused[d.get("reason")] += 1
            break
        c.unsent += 1
        await asyncio.sleep(rng.uniform(2, 4))
    if tasks:
        await asyncio.gather(*tasks)


class _Stub:
    def __init__(self, ports):
        self.ports, self.n, self.up = ports, len(ports), [True] * len(ports)

    def port(self, i):
        return self.ports[i]


def _child(ports, group, t_end, q) -> None:
    """One load-generator process (the people of some leagues). One Python process cannot drive 350+ people: its own event loop becomes the queue."""
    from .core import PARTS

    async def go():
        meter = Meter()
        net = Net(_Stub(ports), meter)
        c = Ctx()
        await asyncio.gather(*[person(net, c, m["lid"], u, m["users"], random.Random(hash((m["lid"], u)) & 0xffff), t_end) for m in group for u in m["users"]], return_exceptions=True)
        await asyncio.sleep(2)
        await net.http.aclose()
        return meter, c

    meter, c = asyncio.run(go())
    q.put(({k: v for k, v in meter.t.items()}, dict(meter.kinds), {k: dict(v) for k, v in meter.by_route_kind.items()}, dict(PARTS),
           (c.picks_ok, c.dups, dict(c.refused), c.unsent), time.process_time()))


def _run_children(infra, leagues, t_end, shards):
    import multiprocessing as mp
    ctx = mp.get_context("spawn")
    q = ctx.Queue()
    groups = [leagues[i::shards] for i in range(shards)]
    ps = [ctx.Process(target=_child, args=([infra.port(i) for i in range(infra.n)], g, t_end, q)) for g in groups if g]
    for p in ps:
        p.start()
    out = [q.get() for _ in ps]
    for p in ps:
        p.join()
    return out


async def run(size: int, *, window: int = 330, procs: int = 4, delay_ms: float = 40, kill_server: bool = True, shards: int = 3, out_dir=None) -> str:
    infra = Infra(procs=procs, delay_ms=delay_ms, jitter_ms=delay_ms / 2)
    infra.start()
    meter = Meter()
    net = Net(infra, meter)
    try:
        humans = humans_2_to_12(size)
        t_setup = time.time()
        made = await make_many(net, size, humans)
        bad = [m for m in made if m.get("error")]
        leagues = [m for m in made if m.get("lid")]
        setup_s = time.time() - t_setup
        # the minute the timer comes: opens every room (one pass may open only a batch; passes repeat until all are open)
        opened_passes = []
        for _ in range(8):
            opened_passes.append(await infra.worker_pass())
            rooms = {str(e["league_id"]) for e in infra.dump("sim_league_events") if e["type"] == "draft_open"}
            if all(m["lid"] in rooms for m in leagues):
                break
        infra.passes = []  # the passes of the run itself start here
        infra.reset()
        meter = net.meter = Meter()
        c = Ctx()
        t0 = time.time()
        t_end = t0 + window
        rng = random.Random(7)

        async def host_start(m):
            await asyncio.sleep(rng.uniform(0, 2))
            for _ in range(4):
                st, d, k = await net.call("POST", f"/v1/sim/leagues/{m['lid']}/draft/start", m["host"], {"anyway": True})
                if k == "ok":
                    return

        async def timer():  # the systemd timer: every minute; a pass still running means the next trigger does nothing
            nxt = t0 + 5
            running = None
            while time.time() < t_end:
                await asyncio.sleep(max(0, nxt - time.time()))
                nxt += 60
                if running is None or running.done():
                    running = asyncio.create_task(infra.worker_pass())

        async def killer():
            await asyncio.sleep(window * 0.5)
            await asyncio.to_thread(infra.kill_app, 0)
            c.kills += 1
            await asyncio.sleep(4)
            await asyncio.to_thread(infra.start_app, 0)

        people = [asyncio.create_task(asyncio.to_thread(_run_children, infra, leagues, t_end, shards))]
        side = [asyncio.create_task(host_start(m)) for m in leagues] + [asyncio.create_task(timer())]
        if kill_server and procs > 1:
            side.append(asyncio.create_task(killer()))
        results = (await asyncio.gather(*people))[0]
        from .core import GEN, PARTS
        for t, kinds, brk, parts, (ok, dups, refused, unsent), cpu in results:
            for k, v in t.items():
                meter.t[k].extend(v)
            meter.kinds.update(kinds)
            for k, v in brk.items():
                meter.by_route_kind[k].update(v)
            for k, v in parts.items():
                PARTS[k].extend(v)
            c.picks_ok += ok
            c.dups += dups
            c.refused.update(refused)
            c.unsent += unsent
            GEN["child_cpu"] = GEN.get("child_cpu", 0) + cpu
        c.stop = True
        await asyncio.gather(*side, return_exceptions=True)
        elapsed = time.time() - t0
        await infra.worker_pass()  # a last pass, so what the clock owed is written
        await asyncio.to_thread(infra.stop_apps)  # nothing may move the logs while they are checked
        lids = [m["lid"] for m in leagues]
        bad_logs, st = inv.log_checks(infra, lids)
        replay = await inv.replay_checks(infra, lids)
        complete = sum(1 for lg in inv.league_rows(infra) if lg.get("status") == "playing")
        n_people = sum(len(m["users"]) for m in leagues)
        invs = [f"log checks (no gap, each pick number once, no player twice, command ids unique): {'OK' if not bad_logs else 'FAILED ' + '; '.join(bad_logs[:5])} over {len(lids)} leagues, {st.get('picks', 0)} picks",
                f"replay from the start equals checkpoint+tail: {'OK' if not replay else 'FAILED ' + '; '.join(replay[:5])}",
                f"setup problems: {len(bad)} {[b['error'] for b in bad[:2]]}"]
        extra = [f"{len(leagues)} leagues of 12 ({n_people} people, 2 to 12 each), 30 s pick clock, window {elapsed:.0f} s; drafts finished and season started: {complete}/{len(leagues)}",
                 f"picks in the logs at the end: {st.get('picks', 0)} of {len(leagues) * 108} ({st.get('picks', 0) / max(elapsed, 1):.1f} picks/s overall; one league alone needs 3 s per AI pick)",
                 f"picks accepted {c.picks_ok}, duplicates answered {c.dups}, refused {dict(c.refused)}, sends that got no usable answer and were retried {c.unsent}",
                 f"server process 0 killed (SIGKILL) at the half and restarted 4 s later: {c.kills}",
                 f"setup of {size} lobbies took {setup_s:.0f} s; opening passes (s): {[p.get('wall_s') for p in opened_passes]}",
                 f"client poll constants read from web-next simLeagueDraft.ts: {K}"]
        return render(f"Scenario 1, {size} live drafts at once", meter, infra, seconds=elapsed, people=n_people, invariants=invs, extra=extra)
    finally:
        await net.http.aclose()
        infra.stop()
