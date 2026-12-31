"""What the Friends page reads (``FRIENDS_ENABLED``; the rules are in friends.py and friend_invites.py).

* ``page``: requests in, league invites, friends (paged), requests out, my link, my "allow requests" setting and the badge count: ONE read.
* ``count``: the badge on the icon, from the same rows as the page (so they always agree), plus unread chat messages (``chat_unread``, ``total``).
* ``invite_sheet``: for one lobby, every friend with a ``state`` (``can_invite``, ``invited``, ``in``) and the suggestions.
* ``suggestions``: people you played a league with, at most 10.

A "sub line" under a person is made only from data both people already see: the leagues they are both in, or the rank on their public profile.
No answer here has an account id, an email, a team name or anything about a person's private settings. A constant number of reads, whatever the number
of friends, requests or leagues.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime
from typing import Any, Mapping, Sequence

from modules.sim import friend_invites, friends, social_chats
from modules.sim import username_rules as rules
from modules.sim.friends import Person
from modules.sim.league_store import CHAT_BLOCKS, EVENT_PAGE, FRIEND_HIDES, FRIEND_INVITES, FRIEND_REQUESTS, PROFILES, RESULTS, LeagueStore, iso, parse_time
from modules.sim.lobby import LobbyStore, normalize_code
from modules.sim.store import CONFLICT, SimStoreError

PAGE = 25
MAX_PAGE = 50
SHOWN_IN = 30  # requests in and league invites shown at once
SUGGESTIONS = 10
LEAGUES_LOOKED_AT = 60  # a person's most recent leagues are where "in a league with you" comes from


# ------------------------------------------------------------------ what two people have in common (public data only)


def shared_leagues(store: LeagueStore, user_id: str) -> dict[str, Any]:
    """``{"count": {person: leagues in common}, "latest": {person: name of the most recent}}`` over the person's latest leagues (friends leagues and
    ranked leagues; never a Gauntlet pool, whose members are strangers). Three reads."""

    mine = sorted(store.memberships(user_id), key=lambda m: str(m.get("joined_at") or ""), reverse=True)[:LEAGUES_LOOKED_AT]
    ids = [str(m["league_id"]) for m in mine]
    leagues = {str(r["id"]): r for r in store.by_ids(ids) if r.get("variant") != "gauntlet"}
    seats = store.members(list(leagues))
    count: Counter[str] = Counter()
    latest: dict[str, str] = {}
    for lid in ids:  # newest first
        if lid not in leagues:
            continue
        for m in seats.get(lid, []):
            other = str(m["user_id"])
            if other == user_id or m.get("status") in ("left", "removed"):
                continue
            count[other] += 1
            latest.setdefault(other, str(leagues[lid].get("name") or ""))
    return {"count": dict(count), "latest": latest}


def ranks_of(store: LeagueStore, user_ids: Sequence[str], now: datetime) -> dict[str, str]:
    """``{person: "Gold II"}`` for the people who have a public rank profile and at least one result. A few reads whatever the
    number of people (one more per 1000 results); nothing for the rest."""

    from modules.sim import league_core as core
    from modules.sim import league_ranks as ranks

    ids = list(dict.fromkeys(str(u) for u in user_ids if u))
    if not ids:
        return {}
    public = {str(r["user_id"]) for r in friends.read_in(store, PROFILES, "user_id", ids, limit=EVENT_PAGE)}
    if not public:
        return {}
    by_user: dict[str, list[dict[str, Any]]] = {}
    for part in friends.chunks(sorted(public)):
        cursor = 0
        while True:  # a daily season is a result a day, so a few people can fill a page: read on, or a rank would be made from old rows only
            found = friends.rows(store, RESULTS, filters={"user_id": f"in.({','.join(part)})", "id": f"gt.{cursor}"}, order="id.asc", limit=EVENT_PAGE)
            for r in found:
                by_user.setdefault(str(r["user_id"]), []).append(r)
            if len(found) < EVENT_PAGE:
                break
            cursor = int(found[-1]["id"])
    if not by_user:
        return {}
    calendar = ranks.season_of(core.week_start(now))
    active = {ranks.season_of(parse_time(r["opens_at"])) for r in store.active_ranked()}
    return {u: ranks.rank_of(ranks.fold_user(rs, calendar, active)["points"])["label"] for u, rs in by_user.items()}


def _plural(n: int, word: str) -> str:
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def sub_line(uid: str, shared: Mapping[str, Any], rank: Mapping[str, str], *, kind: str = "friend") -> str:
    """One plain line: the leagues you share, else their rank, else nothing. ``request`` names the league (``In Sunday Crew``)."""

    n = int(shared["count"].get(uid, 0))
    if n and kind == "request":
        return f"In {shared['latest'][uid]}" if shared["latest"].get(uid) else f"In {_plural(n, 'league')} with you"
    if n:
        return f"In {_plural(n, 'league')} with you"
    return rank.get(uid, "")


def _card(person: Person, uid: str, shared: Mapping[str, Any], ranked: Mapping[str, str], **extra: Any) -> dict[str, Any]:
    return {**person.card(), "sub": sub_line(uid, shared, ranked, kind=extra.pop("kind", "friend")), **extra}


# ------------------------------------------------------------------ requests in and league invites (the page and the count agree)


def incoming(store: LeagueStore, lobbies: LobbyStore | None, user_id: str) -> tuple[list[tuple[dict[str, Any], str]], list[dict[str, Any]], set[str] | None]:
    """``(requests, invites, blocked)``: open requests to this person as (row, sender) and the invites that still stand, without blocked pairs.
    ``blocked`` is None when nothing was waiting (two reads and no more)."""

    waiting = friends.rows(store, FRIEND_REQUESTS, filters={"to_id": user_id, "status": "open"}, order="id.desc", limit=SHOWN_IN)
    asked = friends.rows(store, FRIEND_INVITES, filters={"invitee_id": user_id}, order="id.desc", limit=SHOWN_IN)
    if not waiting and not asked:
        return [], [], None
    blocked = friends.blocked_with(store, user_id)
    invites = [e for e in friend_invites.live(store, lobbies, asked) if str(e["row"]["inviter_id"]) not in blocked]
    return ([(r, str(r["from_id"])) for r in waiting if str(r["from_id"]) not in blocked], invites, blocked)


def count(store: LeagueStore, lobbies: LobbyStore | None, user_id: str) -> dict[str, Any]:
    """The badge on the icon. Anybody under 13 or with no age on file has none (the page tells them why)."""

    if friends.gate(store, user_id, need_name=False):
        return friends.say(count=0, requests=0, league_invites=0, chat_unread=0, total=0)
    waiting, invites, _ = incoming(store, lobbies, user_id)
    people = friends.names_of(store, user_id, [s for _, s in waiting] + [str(e["row"]["inviter_id"]) for e in invites]) if waiting or invites else {}
    r = sum(1 for _, s in waiting if s in people)
    i = sum(1 for e in invites if str(e["row"]["inviter_id"]) in people)
    chat = social_chats.unread_total(store, user_id)  # 0 with chat off, with no chat table, or for a person who may not chat
    return friends.say(count=r + i, requests=r, league_invites=i, chat_unread=chat, total=r + i + chat)


# ------------------------------------------------------------------ the Friends page


def _clamp(value: Any, low: int, high: int, default: int) -> int:
    try:
        n = int(value)
    except (TypeError, ValueError):
        return default
    return max(low, min(high, n))


def page(store: LeagueStore, lobbies: LobbyStore | None, user_id: str, now: datetime, *, number: Any = 1, size: Any = PAGE) -> dict[str, Any]:
    reason = friends.gate(store, user_id, need_name=False)
    if reason:
        return friends.say(reason)
    number, size = _clamp(number, 1, 1000, 1), _clamp(size, 1, MAX_PAGE, PAGE)
    friends.expire_declined(store, user_id, now)
    prefs = friends.prefs_of(store, user_id, now, make_link=True)
    waiting, invites, blocked = incoming(store, lobbies, user_id)
    if blocked is None:
        blocked = friends.blocked_with(store, user_id)
    mine = [r for r in friends.friendship_rows(store, user_id) if str(r["b_id"] if str(r["a_id"]) == user_id else r["a_id"]) not in blocked]
    other = lambda r: str(r["b_id"] if str(r["a_id"]) == user_id else r["a_id"])  # noqa: E731
    out = [r for r in friends.out_rows(store, user_id)]
    inviters = [str(e["row"]["inviter_id"]) for e in invites]
    people = friends.names_of(store, user_id, [other(r) for r in mine] + [s for _, s in waiting] + inviters + [str(r["to_id"]) for r in out])
    shared = shared_leagues(store, user_id)
    visible = sorted((r for r in mine if other(r) in people), key=lambda r: (-int(shared["count"].get(other(r), 0)), -int(r["id"])))
    start = (number - 1) * size
    shown = visible[start:start + size]
    rank = ranks_of(store, [other(r) for r in shown] + [s for _, s in waiting] + [str(r["to_id"]) for r in out], now)
    requests_in = [_card(people[s], s, shared, rank, kind="request") for _, s in waiting if s in people]
    league_invites = [{**people[str(e["row"]["inviter_id"])].card(), "league": e["lobby"],
                       "sub": f"{e['lobby']['name']}, {e['lobby']['seats_filled']} of {e['lobby']['seats_total']} seats"}
                      for e in invites if str(e["row"]["inviter_id"]) in people]
    return friends.say(
        requests_in=requests_in, league_invites=league_invites,
        friends={"items": [_card(people[other(r)], other(r), shared, rank, leagues_together=int(shared["count"].get(other(r), 0)),
                                 rank=rank.get(other(r))) for r in shown],
                 "total": len(visible), "page": number, "page_size": size, "has_more": start + size < len(visible), "max": friends.MAX_FRIENDS},
        requests_out=[_card(people[str(r["to_id"])], str(r["to_id"]), shared, rank) for r in out if str(r["to_id"]) in people],
        link=friends.link_of(prefs), allow_requests=prefs.get("allow_requests") is not False,
        badge=len(requests_in) + len(league_invites), limits={"max_friends": friends.MAX_FRIENDS, "max_requests": friends.MAX_OUT})


# ------------------------------------------------------------------ suggestions


def suggest(store: LeagueStore, user_id: str, now: datetime, *, shared: Mapping[str, Any] | None = None, friend_set: set[str] | None = None) -> list[dict[str, Any]]:
    """Up to 10 people you finished or are playing a league with: not you, not blocked, not already friends, nobody you asked or who asked you,
    nobody you hid, and only people who allow requests and have a usable username. The ones you share the most leagues with first."""

    shared = shared if shared is not None else shared_leagues(store, user_id)
    if not shared["count"]:
        return []
    friend_set = friend_set if friend_set is not None else set(friends.friend_ids(store, user_id))
    skip = friend_set | friends.blocked_with(store, user_id) | {user_id}
    skip |= {str(r["to_id"]) for r in friends.out_rows(store, user_id)}
    skip |= {str(r["from_id"]) for r in friends.rows(store, FRIEND_REQUESTS, filters={"to_id": user_id}, limit=friends.ROWS_MAX)}
    skip |= {str(r["hidden_id"]) for r in friends.rows(store, FRIEND_HIDES, filters={"user_id": user_id}, limit=friends.ROWS_MAX)}
    pool = sorted((u for u in shared["count"] if u not in skip), key=lambda u: (-shared["count"][u], u))[:friends.CHUNK]
    off = friends.requests_off(store, pool)
    pool = [u for u in pool if u not in off]
    people = friends.names_of(store, user_id, pool)
    chosen = sorted((u for u in pool if u in people), key=lambda u: (-shared["count"][u], people[u].folded))[:SUGGESTIONS]
    rank = ranks_of(store, chosen, now)
    return [{**people[u].card(), "sub": (f"Played {_plural(shared['count'][u], 'league')} with you"), "leagues_together": shared["count"][u],
             **({"rank": rank[u]} if u in rank else {})} for u in chosen]


def suggestions(store: LeagueStore, user_id: str, now: datetime) -> dict[str, Any]:
    reason = friends.gate(store, user_id, need_name=False)
    return friends.say(reason) if reason else friends.say(suggestions=suggest(store, user_id, now))


def hide_suggestion(store: LeagueStore, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Stop suggesting one person. A name nobody holds answers the same and writes nothing."""

    target = friends.find_person(store, body.get("username"))
    if target is not None and target.user_id != user_id:
        ok, err = store.b.insert(FRIEND_HIDES, {"user_id": user_id, "hidden_id": target.user_id, "created_at": iso(now)})
        if not ok and err != CONFLICT:
            raise SimStoreError(err)
    return friends.say()


# ------------------------------------------------------------------ the invite sheet


def invite_sheet(store: LeagueStore, lobbies: LobbyStore | None, user_id: str, code: object, now: datetime) -> dict[str, Any]:
    """Every friend with a ``state`` for one lobby the caller is in: ``can_invite``, ``invited`` (anybody's invite stands) or ``in``; plus suggestions."""

    if lobbies is None:
        return friends.say("friends_unavailable")
    reason = friends.gate(store, user_id)
    if reason:
        return friends.say(reason)
    lobby, seats = friend_invites._lobby_of_member(lobbies, user_id, code)
    if lobby is None:
        return friends.say("lobby_not_found")
    if lobby.get("started_at"):
        return friends.say("league_started")
    lid = str(lobby["id"])
    inside = {str(m["user_id"]) for m in seats}
    standing = {str(e["row"]["invitee_id"]) for e in friend_invites.live(store, lobbies, friends.rows(store, FRIEND_INVITES, filters={"lobby_id": lid}, limit=friends.ROWS_MAX))}
    blocked = friends.blocked_with(store, user_id)
    mine = friends.friendship_rows(store, user_id)
    ids = [str(r["b_id"] if str(r["a_id"]) == user_id else r["a_id"]) for r in mine]
    ids = [i for i in ids if i not in blocked]
    people = friends.names_of(store, user_id, ids)
    shared = shared_leagues(store, user_id)
    chosen = sorted((i for i in ids if i in people), key=lambda i: (i in inside, -int(shared["count"].get(i, 0)), people[i].folded))
    rank = ranks_of(store, chosen, now)
    items = []
    for i in chosen:
        state = "in" if i in inside else "invited" if i in standing else "can_invite"
        sub = "Already in this league" if state == "in" else sub_line(i, shared, rank)
        items.append({**people[i].card(), "state": state, "sub": sub})
    return friends.say(lobby=friend_invites.lobby_view(lobby, seats), friends=items, suggestions=suggest(store, user_id, now, shared=shared, friend_set=set(ids)))


# ------------------------------------------------------------------ the person card and the people you blocked


def _seasons_played(store: LeagueStore, user_id: str, now: datetime) -> int | None:
    """How many seasons a person with a public rank profile has results in. Nothing for a person without one: this is public data only."""

    from modules.sim import league_core as core
    from modules.sim import league_ranks as ranks

    found = friends.rows(store, RESULTS, filters={"user_id": user_id}, order="id.asc", limit=EVENT_PAGE)
    if not found:
        return None
    done = ranks.fold_user(found, ranks.season_of(core.week_start(now)), set())
    return len(done["seasons"]) or None


def person(store: LeagueStore, lobbies: LobbyStore | None, user_id: str, username: object, now: datetime) -> dict[str, Any]:
    """The card behind a name that was tapped (a friend, a chat message, a lobby seat, a suggestion). Only people you already know: friends,
    requests either way, people you blocked, and people who share a league with you. Anybody else, a person who blocked you and a name nobody
    holds are ONE answer (``user_not_found``), so this is never a way to look people up. A constant number of reads.

    ``state`` is ``you``, ``friends``, ``requested``, ``requested_you``, ``blocked`` (you blocked them) or ``none``. ``facts`` holds only what the server
    really knows: ``leagues_together`` (your latest leagues), ``seasons_played`` (only with a public rank profile). ``public_id`` is set only when a public
    profile exists. ``trade_leagues`` are the friends leagues you share that are still running (where an offer can be made)."""

    reason = friends.gate(store, user_id)
    if reason:
        return friends.say(reason)
    target = friends.find_person(store, username)
    if target is None:
        return friends.say("user_not_found")
    other = target.user_id
    if other == user_id:
        return friends.say(person={**target.card(), "state": "you", "facts": {"leagues_together": 0}, "rank": None, "public_id": None, "trade_leagues": []})
    mine = friends.rows(store, CHAT_BLOCKS, filters={"blocker_id": user_id, "blocked_id": other}, limit=1)
    if not mine and friends.is_blocked(store, other, user_id):
        return friends.say("user_not_found")
    shared = shared_leagues(store, user_id)
    together = int(shared["count"].get(other, 0))
    state = "blocked" if mine else friends.relation(store, user_id, other)
    if state == "none" and not together:
        return friends.say("user_not_found")
    rank = ranks_of(store, [other], now).get(other)
    profile = store.profiles_of([other]).get(other)
    facts: dict[str, Any] = {"leagues_together": together}
    seasons = _seasons_played(store, other, now) if profile else None
    if seasons:
        facts["seasons_played"] = seasons
    trade = []
    if together and state != "blocked":
        mine_ids = [str(m["league_id"]) for m in sorted(store.memberships(user_id), key=lambda m: str(m.get("joined_at") or ""), reverse=True)[:LEAGUES_LOOKED_AT]]
        theirs = {str(m["league_id"]) for m in store.memberships(other)}
        running = [r for r in store.by_ids([i for i in mine_ids if i in theirs]) if r.get("variant") == "private" and r.get("status") == "playing"]
        trade = [{"id": str(r["id"]), "name": str(r.get("name") or "")} for r in running[:5]]
    return friends.say(person={**target.card(), "state": state, "facts": facts, "rank": rank, "public_id": (profile or {}).get("public_id") or None,
                               "trade_leagues": trade})


def report_name(store: LeagueStore, lobbies: LobbyStore | None, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Report a username from the person card. Only a person the card would show can be reported (a stranger is ``user_not_found``); the rest is
    the same report ``POST /usernames/report`` takes (same reasons, same limits, same hiding)."""

    from modules.sim import usernames

    card = person(store, lobbies, user_id, body.get("username"), now)
    if not card["ok"]:
        return card
    target = friends.find_person(store, body.get("username"))
    return usernames.report(store, user_id, target.user_id if target else None, str(body.get("reason") or ""), now)


def blocked_list(store: LeagueStore, user_id: str) -> dict[str, Any]:
    """The people you blocked (the ONE block table), by username where they have one, else by their latest team name as a stranger reads it."""

    from modules.sim import league_chat

    reason = friends.gate(store, user_id, need_name=False)
    if reason:
        return friends.say(reason)
    out = league_chat.blocks(store, user_id)["blocks"]
    return friends.say(blocks=[{"id": b["id"], "name": b.get("username") or b["name"], "at": b["at"],
                                **({"crest_seed": friends.crest_seed(rules.fold(b["username"]))} if b.get("username") else {})} for b in out])


def unblock(store: LeagueStore, user_id: str, body: Mapping[str, Any]) -> dict[str, Any]:
    """Take somebody off your block list, by the id the list gave or by exact username. The same row chat's unblock removes."""

    from modules.sim import league_chat

    reason = friends.gate(store, user_id, need_name=False)
    if reason:
        return friends.say(reason)
    if body.get("id") is not None:
        done = league_chat.unblock(store, user_id, body.get("id"))
        return friends.say("block_not_found") if not done["ok"] else friends.say(unblocked=True)
    target = friends.find_person(store, body.get("username"))
    if target is not None:
        found = friends.rows(store, CHAT_BLOCKS, filters={"blocker_id": user_id, "blocked_id": target.user_id}, limit=1)
        if found:
            ok, err = store.b.delete(CHAT_BLOCKS, filters={"id": found[0]["id"], "blocker_id": user_id})
            if not ok:
                raise SimStoreError(err)
    return friends.say(unblocked=True)
