"""Making leagues the way people do: a host creates an invite lobby, friends join with the code, the host starts it."""

from __future__ import annotations

import asyncio
import random

from .core import Net


async def make_league(net: Net, tag: str, humans: int, *, live: bool = True, seconds: int = 30, week_hours: int = 24, start: bool = True,
                      settings: dict | None = None, draft: dict | None = None) -> dict | None:
    host = f"{tag}h"
    body = {"name": f"Stress {tag}", "visibility": "invite", "week_hours": week_hours, "teams": 12, "team_name": f"{tag} H",
            "settings": {"bench": 4, "include_k": False, **(settings or {})}}
    if live:
        body["draft"] = draft or {"type": "live", "when": "manual", "seconds": seconds}
    st, d, k = await net.call("POST", "/v1/sim/lobbies", host, body)
    if not isinstance(d, dict) or not d.get("ok"):
        return {"tag": tag, "error": f"create: {k} {st} {str(d)[:120]}"}
    code = d["lobby"]["code"]
    users = [host] + [f"{tag}p{i}" for i in range(1, humans)]
    for u in users[1:]:
        st, d, k = await net.call("POST", f"/v1/sim/lobbies/{code}/join", u, {"team_name": f"{tag} {u[-2:]}"})
        if not (isinstance(d, dict) and d.get("ok")):
            return {"tag": tag, "error": f"join {u}: {k} {st} {str(d)[:120]}"}
    out = {"tag": tag, "code": code, "host": host, "users": users, "lid": None}
    if start:
        st, d, k = await net.call("POST", f"/v1/sim/lobbies/{code}/start", host, {})
        if not (isinstance(d, dict) and d.get("ok")):
            return {**out, "error": f"start: {k} {st} {str(d)[:120]}"}
        out["lid"] = d["lobby"].get("league_id")
    return out


async def make_many(net: Net, n: int, humans_of, conc: int = 24, **kw) -> list[dict]:
    sem = asyncio.Semaphore(conc)

    async def one(i):
        async with sem:
            return await make_league(net, f"L{i:04d}", humans_of(i), **kw)

    return await asyncio.gather(*(one(i) for i in range(n)))


def humans_2_to_12(seed: int = 1):
    rng = random.Random(seed)
    sizes = [rng.randint(2, 12) for _ in range(5000)]
    return lambda i: sizes[i]
