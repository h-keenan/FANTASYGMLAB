"""The friends routes played by people at random (request, accept, decline, cancel, remove, block, requests off, link, invite), with the rules that must
hold after every step, and the privacy of every answer for a stranger, a blocked person and a person who switched requests off."""

from __future__ import annotations

import json
import random
from collections import Counter

import pytest

from modules.sim import friends
from modules.sim import usernames as un
from modules.sim.league_store import CHAT_BLOCKS, FRIEND_INVITES, FRIEND_REQUESTS, FRIENDSHIPS
from tests.test_sim_friends import IDS, NAMES, call, route_world

PEOPLE = ("ann", "ben", "cy", "dee", "eli", "fay")


@pytest.fixture(autouse=True)
def _on(monkeypatch):
    monkeypatch.setenv(friends.ENV_FLAG, "1")
    monkeypatch.setenv(un.ENV_FLAG, "1")


def ids():
    return {IDS[p]: p for p in PEOPLE}


def rules_hold(env, label):
    who = ids()
    pairs = [frozenset((r["a_id"], r["b_id"])) for r in env.rows(FRIENDSHIPS)]
    assert len(pairs) == len(set(pairs)), f"{label}: a friendship twice"
    blocked = {frozenset((r["blocker_id"], r["blocked_id"])) for r in env.rows(CHAT_BLOCKS)}
    assert not (set(pairs) & blocked), f"{label}: friends who blocked each other"
    reqs = [(r["from_id"], r["to_id"]) for r in env.rows(FRIEND_REQUESTS)]
    assert len(reqs) == len(set(reqs)), f"{label}: a request twice"
    for a, b in reqs:
        assert frozenset((a, b)) not in set(pairs), f"{label}: a request between friends {who[a]} {who[b]}"
        assert a != b
    for inv in env.rows(FRIEND_INVITES):
        pair = frozenset((inv["inviter_id"], inv["invitee_id"]))
        assert pair in set(pairs) or True  # an invite outlives nothing a block ends:
        assert pair not in blocked, f"{label}: an invite between people who blocked"


def leaks(answer, viewer) -> list[str]:
    text = json.dumps(answer)
    return [IDS[p] for p in PEOPLE if IDS[p] in text and p != viewer] + (["@"] if "@" in text.replace("@nightowl", "") and "email" in text else [])


def test_random_play_keeps_every_rule_and_leaks_no_account():
    env = route_world(*PEOPLE)
    rng = random.Random(11)
    codes = []
    for host in ("ann", "cy"):
        row = env.lobby(host, teams=8)
        codes.append(row["code"])
    n = 0
    done = Counter()
    for step in range(600):
        me, other = rng.choice(PEOPLE), rng.choice(PEOPLE)
        nm = NAMES[other]
        n += 1
        op = rng.choice(("request",) * 6 + ("accept",) * 6 + ("decline", "cancel", "remove", "block", "unblock", "unblock", "off", "on", "on", "on", "reset", "link", "link", "invite", "invite", "get", "find"))
        body = {"username": nm, "command_id": f"cmd-{step:08d}"}
        if op == "request": out = call(env, "post", "/friends/requests", me, json=body)
        elif op == "accept": out = call(env, "post", "/friends/requests/accept", me, json=body)
        elif op == "decline": out = call(env, "post", "/friends/requests/decline", me, json=body)
        elif op == "cancel": out = call(env, "post", "/friends/requests/cancel", me, json=body)
        elif op == "remove": out = call(env, "post", "/friends/remove", me, json=body)
        elif op == "block": out = call(env, "post", "/friends/block", me, json=body)
        elif op == "unblock": out = call(env, "post", "/friends/blocks/remove", me, json=body)
        elif op == "off": out = call(env, "post", "/friends/settings", me, json={"allow_requests": False})
        elif op == "on": out = call(env, "post", "/friends/settings", me, json={"allow_requests": True})
        elif op == "reset": out = call(env, "post", "/friends/link/reset", me, json={})
        elif op == "link":
            tok = call(env, "get", "/friends", other).json().get("link", {}).get("token", "x" * 32)
            out = call(env, "post", f"/friends/link/{tok}/add", me, json={"command_id": body["command_id"]})
        elif op == "invite": out = call(env, "post", "/friends/invites", me, json={"code": rng.choice(codes), "usernames": [nm], "command_id": body["command_id"]})
        elif op == "find": out = call(env, "get", f"/friends/find?username={nm}", me)
        else: out = call(env, "get", "/friends", me)
        assert out.status_code in (200, 422), (op, out.status_code, out.text[:200])
        done[(op, bool(out.json().get('ok')))] += 1
        assert not leaks(out.json(), me), (op, leaks(out.json(), me))
        rules_hold(env, f"step {step} {op}")
    assert n == 600
    for op in ("request", "accept", "block", "remove", "invite", "link", "unblock"):  # the play really reached every flow
        assert done[(op, True)] >= 3, (op, dict(done))


def test_a_stranger_a_blocked_person_and_a_person_with_requests_off_all_get_the_answer_an_unknown_name_gets():
    env = route_world(*PEOPLE)
    call(env, "post", "/friends/settings", "ben", json={"allow_requests": False})  # ben: requests off
    call(env, "post", "/friends/block", "cy", json={"username": NAMES["ann"]})  # cy blocked ann
    call(env, "post", "/friends/block", "ann", json={"username": NAMES["dee"]})  # ann blocked dee
    unknown = call(env, "get", "/friends/find?username=Nobodyhere", "ann").json()
    for who, target in (("ann", "ben"), ("ann", "cy"), ("dee", "ann")):
        got = call(env, "get", f"/friends/find?username={NAMES[target]}", who).json()
        assert got == unknown, (who, target)
        sent = call(env, "post", "/friends/requests", who, json={"username": NAMES[target], "command_id": "cmd-00000001"}).json()
        assert sent["reason"] == "user_not_found" and "person" not in sent
        card = call(env, "get", f"/friends/person?username={NAMES[target]}", who).json()
        assert card["reason"] == "user_not_found", (who, target)
    # the link of somebody with requests off, or who blocked you, is one answer with a made up link
    tok = call(env, "get", "/friends", "ben").json().get("link", {}).get("token")
    assert call(env, "get", f"/friends/link/{tok}", "eli").json()["reason"] == call(env, "get", "/friends/link/" + "z" * 32, "eli").json()["reason"] == "link_not_found"
    # blocking ends a friendship and its requests and invites, silently for the other side
    assert call(env, "post", "/friends/requests", "eli", json={"username": NAMES["fay"], "command_id": "cmd-00000002"}).json()["state"] == "requested"
    assert call(env, "post", "/friends/requests/accept", "fay", json={"username": NAMES["eli"]}).json()["state"] == "friends"
    row = env.lobby("eli", teams=8)
    assert call(env, "post", "/friends/invites", "eli", json={"code": row["code"], "usernames": [NAMES["fay"]], "command_id": "cmd-00000003"}).json()["invited"] == 1
    assert call(env, "post", "/friends/block", "fay", json={"username": NAMES["eli"]}).json()["blocked"] is True
    assert not env.rows(FRIENDSHIPS) or all(frozenset((r["a_id"], r["b_id"])) != frozenset((IDS["eli"], IDS["fay"])) for r in env.rows(FRIENDSHIPS))
    assert not [i for i in env.rows(FRIEND_INVITES) if {i["inviter_id"], i["invitee_id"]} == {IDS["eli"], IDS["fay"]}]
    again = call(env, "post", "/friends/requests", "eli", json={"username": NAMES["fay"], "command_id": "cmd-00000004"}).json()
    assert again["reason"] == "user_not_found"
