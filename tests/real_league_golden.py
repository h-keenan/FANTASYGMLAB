"""The existing lobby answers, normalised, so a test can prove they did not change when real leagues were added (flag off, and flag on)."""

from __future__ import annotations

import json
import re

CODE = re.compile(r"\b[A-Z2-9]{6}\b")
UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")
REF = re.compile(r"\"ref\": \"[0-9a-f]{12}\"")  # a hash of random ids: different every run
STAMP = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(\.\d+)?(\+00:00|Z)?")


def normal(obj) -> str:
    text = json.dumps(obj, sort_keys=True)
    text = UUID.sub("ID", text)
    text = REF.sub('"ref": "REF"', text)
    text = STAMP.sub("TIME", text)
    return CODE.sub("CODE", text)


def flow(env, friend: bool) -> list[str]:
    """The old lobby routes end to end on a test app from ``tests/test_sim_friend_leagues.make_app``."""

    from tests.test_sim_friend_leagues import code_of, create, edit, hdr, join, leave, start, view

    out = [normal(env.client.get("/v1/sim/lobbies/options", headers=hdr("host")).json())]
    made = create(env, week_hours=24, teams=8)
    out.append(normal(made))
    code = made["lobby"]["code"]
    out.append(normal(join(env, code, "ann", "Ann FC")))
    out.append(normal(join(env, code, "ann", "Ann FC")))
    out.append(normal(view(env, code, "ann")))
    out.append(normal(env.client.get("/v1/sim/lobbies/mine", headers=hdr("ann")).json()))
    out.append(normal(env.client.get("/v1/sim/lobbies", headers=hdr("ann")).json()))
    out.append(normal(env.client.get("/v1/sim/lobbies/ZZZZZZ", headers=hdr("ann")).json()))
    out.append(normal(env.client.get("/v1/sim/lobbies/ZZZZZZZZZZ", headers=hdr("ann")).json()))
    out.append(normal(leave(env, code, "ann")))
    out.append(normal(join(env, code, "ben", "Ben FC")))
    if friend:
        out.append(normal(edit(env, code, settings={"scoring": "std"}, playoff_teams=6)))
        out.append(normal(edit(env, code, week_hours=72)))
        out.append(normal(start(env, code)))
    out.append(normal(env.client.get("/v1/sim/friend-leagues/ABC", headers=hdr("ann")).json()))
    return out
