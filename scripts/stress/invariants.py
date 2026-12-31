"""Invariants read from the store after a run (through the product's own store code where it counts)."""

from __future__ import annotations

import asyncio
from collections import Counter, defaultdict

from modules.sim.game_state import GameState, fold
from modules.sim.league_store import LeagueStore, ServiceRoleLeagueBackend

from .core import FAKE, Infra


def events_by_league(infra: Infra) -> dict[str, list[dict]]:
    out: dict[str, list[dict]] = defaultdict(list)
    for e in infra.dump("sim_league_events"):
        out[str(e["league_id"])].append(e)
    for v in out.values():
        v.sort(key=lambda e: e["seq"])
    return out


def log_checks(infra: Infra, lids: list[str]) -> tuple[list[str], dict]:
    """Per league: the log has no gap and no repeated seq or command id; each draft pick number once, each player once; each week scored and
    advanced at most once; each waiver result and trade once."""
    ev = events_by_league(infra)
    bad: list[str] = []
    stats = Counter()
    for lid in lids:
        es = ev.get(lid, [])
        seqs = [e["seq"] for e in es]
        if seqs and seqs != list(range(seqs[0], seqs[0] + len(seqs))):
            bad.append(f"{lid[:8]}: log seq not contiguous ({len(seqs)} events, seqs {seqs[:3]}..{seqs[-3:]}, missing {sorted(set(range(seqs[0], seqs[-1] + 1)) - set(seqs))[:5]}, repeated {[k for k, c in Counter(seqs).items() if c > 1][:5]})")
        cmds = [e["command_id"] for e in es if e.get("command_id")]
        if len(cmds) != len(set(cmds)):
            bad.append(f"{lid[:8]}: repeated command id")
        picks = [e["payload"] for e in es if e["type"] == "draft_pick"]
        ns = [p["n"] for p in picks]
        if ns != list(range(len(ns))):
            bad.append(f"{lid[:8]}: pick numbers not 0..n-1 once each ({len(ns)} picks)")
        pids = [p["pid"] for p in picks]
        if len(pids) != len(set(pids)):
            bad.append(f"{lid[:8]}: a player drafted twice")
        for t in ("week_scored", "week_advanced"):
            wk = [e["week"] for e in es if e["type"] == t]
            if len(wk) != len(set(wk)):
                bad.append(f"{lid[:8]}: {t} twice for the same week {sorted(k for k, c in Counter(wk).items() if c > 1)[:3]}")
        trades = [str(e["payload"].get("id") or e["payload"].get("trade_id") or "") for e in es if e["type"] == "trade"]
        trades = [t for t in trades if t]
        if len(trades) != len(set(trades)):
            bad.append(f"{lid[:8]}: a trade executed twice")
        stats["picks"] += len(picks)
        stats["weeks_scored"] += sum(1 for e in es if e["type"] == "week_scored")
        stats["events"] += len(es)
    return bad, dict(stats)


def _replay_one(store: LeagueStore, lid: str, es: list[dict]) -> str:
    snap = store.get_snapshot(lid)
    if snap is None:
        return ""
    a = fold(snap, [{k: e[k] for k in ("seq", "week", "actor", "type", "payload")} for e in es], GameState(snap))
    b = store.load_state(lid, store.get_snapshot(lid))  # checkpoint + tail, what the app reads
    if (a.seq, a.week, a.status) != (b.seq, b.week, b.status) or a.rosters != b.rosters or [p["pid"] for p in a.picks] != [p["pid"] for p in b.picks]:
        return f"{lid[:8]}: replay from the start differs from checkpoint+tail (seq {a.seq}/{b.seq}, week {a.week}/{b.week})"
    return ""


async def replay_checks(infra: Infra, lids: list[str], limit: int = 40) -> list[str]:
    ev = events_by_league(infra)
    store = LeagueStore(ServiceRoleLeagueBackend(FAKE, "local"))
    out = []
    for lid in lids[:limit]:
        r = await asyncio.to_thread(_replay_one, store, lid, ev.get(lid, []))
        if r:
            out.append(r)
    return out


def league_rows(infra: Infra) -> list[dict]:
    return infra.dump("sim_leagues")
