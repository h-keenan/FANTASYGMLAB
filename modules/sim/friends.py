"""The friends list for FantasyDesk accounts (``FRIENDS_ENABLED``, default off, and ``USERNAMES_ENABLED`` must be on too). Server side only.

Off, nothing here runs: every route answers 404. On, the rules are:

* A person is found by their EXACT username (case ignored), never by a partial name, and there is no list of people. Somebody who turned requests off,
  somebody who blocked you (or you them) and somebody who does not exist all give the same ``user_not_found`` answer. Lookups are rate limited.
* Requests: send, accept, decline, cancel, remove. Two people asking each other become friends. A declined request is never announced to the
  sender (it keeps reading as waiting) and the same person can ask again only after 30 days. 200 friends, 20 requests waiting, a daily send limit.
* A personal link (``/friends/add/<token>``, resettable): whoever opens it signed in sees who it is and may tap to add them; that is accepted at once.
* Blocking reuses the ONE block table of the Sim (``sim_chat_blocks``); it ends the friendship, requests and invites both ways, silently.
* Everything needs the same 13+ age answer as chat (``age_check``), and sending, accepting, finding and inviting need a username.

How the database keeps the limits honest under two requests at once: every rule that counts (200 friends, 20 requests waiting) is "insert,
read the person's rows in the order of their ids, and take your row back out when it is not among the first N", the same way a league seat is
claimed. A pair is one row with the smaller id first, so two people accepting each other at once make exactly one friendship (unique key).
Rows name accounts, so nothing here ever returns an email or an account id: people are shown by username and a ``crest_seed`` made from it.

See docs/fantasy-sim-api.md and docs/supabase_friends.sql.
"""

from __future__ import annotations

import hashlib
import logging
import os
import re
import secrets
from datetime import datetime, timedelta
from typing import Any, Mapping, Sequence

from modules.sim import age_check, usernames
from modules.sim import username_rules as rules
from modules.sim.league_store import (
    CHAT_BLOCKS, FRIEND_HIDES, FRIEND_INVITES, FRIEND_PREFS, FRIEND_REQUESTS, FRIENDSHIPS, USERNAMES, LeagueStore, iso,
)
from modules.sim.store import CONFLICT, SimStoreError

ENV_FLAG = "FRIENDS_ENABLED"
MAX_FRIENDS = 200
MAX_OUT = 20
DECLINE_DAYS = 30
ROWS_MAX = 1000  # the most rows one read of a person's friends, requests or blocks asks for
# (scope, window in seconds, tries in the window). They use the username rate limit rows (``usernames.take_slot``), with scopes of their own.
FIND_LIMITS = (("friend_find", 60, 20), ("friend_find_day", 86400, 300))
SEND_LIMITS = (("friend_send", 60, 10), ("friend_send_day", 86400, 40))
LINK_TOKEN = re.compile(r"[A-Za-z0-9_-]{20,64}")
LINK_PATH = "/friends/add/"
CHUNK = 100  # ids in one ``in.(...)`` read
WAITING = "in.(open,declined)"  # what a sender reads as waiting; ``withdrawn`` is a declined request the sender then cancelled

MESSAGES = {
    age_check.UNDER_REASON: age_check.MESSAGES[age_check.UNDER_REASON],
    age_check.NEEDED: age_check.MESSAGES[age_check.NEEDED],
    age_check.INVALID: age_check.MESSAGES[age_check.INVALID],
    "needs_username": "Pick a username first.",
    "friends_unavailable": "Friends are not available yet.",
    "rate_limited": "Too many tries. Wait a minute and try again.",
    "user_not_found": "We could not find that username.",
    "link_not_found": "This link does not work anymore.",
    "cannot_add_self": "That is you.",
    "already_friends": "You are already friends.",
    "too_many_requests": f"You have {MAX_OUT} requests waiting. Cancel one to send another.",
    "friends_full": f"You have {MAX_FRIENDS} friends, the most we allow. Remove one to add another.",
    "friends_full_them": "That person cannot add more friends right now.",
    "request_not_found": "That request is not there anymore.",
    "not_friends": "You are not friends with that person.",
    "cannot_block_self": "You can't block yourself.",
    "block_not_found": "Block not found.",
    "lobby_not_found": "League not found.",
    "league_started": "That league already started.",
}


def enabled(environ: Mapping[str, str] | None = None) -> bool:
    """Friends are on only with their own flag AND usernames (people are found and shown by username)."""

    value = (environ if environ is not None else os.environ).get(ENV_FLAG, "")
    return str(value).strip().lower() in {"1", "true", "yes", "on"} and usernames.enabled(environ)


def say(reason: str = "", **extra: Any) -> dict[str, Any]:
    out: dict[str, Any] = {"ok": not reason, "reason": reason}
    if reason:
        out["message"] = MESSAGES.get(reason, "That did not work.")
    out.update(extra)
    return out


def command_id(body: Mapping[str, Any]) -> str:
    from modules.sim.league_core import COMMAND_ID

    value = str(body.get("command_id") or "")
    if not COMMAND_ID.fullmatch(value):
        raise ValueError("command_id must be 8 to 64 letters, numbers, - or _.")
    return value


# ------------------------------------------------------------------ storage


def rows(store: LeagueStore, table: str, **kw: Any) -> list[dict[str, Any]]:
    found, err = store.b.select(table, **kw)
    if err:
        raise SimStoreError(err)
    return found


def write(result: tuple[Any, str]) -> Any:
    value, err = result
    if err:
        raise SimStoreError(err)
    return value


def chunks(ids: Sequence[str]) -> list[list[str]]:
    ids = list(dict.fromkeys(str(i) for i in ids if i))
    return [ids[i:i + CHUNK] for i in range(0, len(ids), CHUNK)]


def read_in(store: LeagueStore, table: str, column: str, ids: Sequence[str], **kw: Any) -> list[dict[str, Any]]:
    """Rows whose ``column`` is one of the ids: one read per 100 ids."""

    out: list[dict[str, Any]] = []
    for part in chunks(ids):
        out.extend(rows(store, table, **{**kw, "filters": {**(kw.get("filters") or {}), column: f"in.({','.join(part)})"}}))
    return out


def crest_seed(folded: str) -> str:
    """A short stable seed for a person's crest, made from the username alone (no id), so the same name always draws the same crest."""

    return hashlib.sha256(f"crest:{folded}".encode()).hexdigest()[:10]


def _alert(hook: str, *args: Any) -> None:
    """Tell the person (a push and a list row) when ``SIM_ALERTS_ENABLED``: after the write, never stops it (modules/sim/league_alerts.py)."""

    try:
        from modules.sim import league_alerts

        if league_alerts.enabled():
            getattr(league_alerts, hook)(*args)
    except Exception:  # noqa: BLE001 - an alert never breaks a friend request
        logging.getLogger(__name__).exception("friend alert %s failed", hook)


def pair(a: str, b: str) -> tuple[str, str]:
    return (a, b) if a < b else (b, a)


def gate(store: LeagueStore, user_id: str, *, need_name: bool = True) -> str:
    """THE check for whether a person may use friends: ``""`` or the reason. 13 or older on file (``age_check``), then a username that is not hidden."""

    have = age_check.stored(store.b, user_id)
    if have == age_check.UNDER:
        return age_check.UNDER_REASON
    if have != age_check.OK:
        return age_check.NEEDED
    if need_name:
        mine = usernames._own(store, user_id)
        if mine is None or mine.get("review") == "hidden":
            return "needs_username"
    return ""


def throttle(store: LeagueStore, user_id: str, windows: Sequence[tuple[str, int, int]], now: datetime) -> bool:
    return usernames.take_slot(store, user_id, windows, now)


# ------------------------------------------------------------------ people


class Person:
    __slots__ = ("user_id", "folded", "display")

    def __init__(self, user_id: str, folded: str, display: str) -> None:
        self.user_id, self.folded, self.display = user_id, folded, display

    def card(self) -> dict[str, Any]:
        return {"username": self.display, "crest_seed": crest_seed(self.folded)}


def find_person(store: LeagueStore, raw: object) -> Person | None:
    """The person who holds exactly this username (with or without a leading ``@``, any capitals). Names hidden by review, reserved names and
    names nobody holds are all ``None``: a name is never partly matched."""

    text = str(raw or "").strip()
    name, reason = rules.check_shape(text[1:] if text.startswith("@") else text)
    if reason:
        return None
    row = usernames._by_name(store, rules.fold(name))
    if row is None or row.get("status") != "active" or row.get("review") == "hidden" or not row.get("user_id"):
        return None
    return Person(str(row["user_id"]), str(row["folded"]), str(row["display"]))


def find_people(store: LeagueStore, raws: Sequence[object]) -> dict[str, Person]:
    """``find_person`` for several typed names in ONE read. Keyed by the name without capitals; names nobody holds are simply absent."""

    wanted: dict[str, None] = {}
    for raw in raws:
        text = str(raw or "").strip()
        name, reason = rules.check_shape(text[1:] if text.startswith("@") else text)
        if not reason:
            wanted[rules.fold(name)] = None
    if not wanted:
        return {}
    out: dict[str, Person] = {}
    for row in read_in(store, USERNAMES, "folded", list(wanted), filters={"status": "active"}, limit=CHUNK):
        if row.get("review") != "hidden" and row.get("user_id"):
            out[str(row["folded"])] = Person(str(row["user_id"]), str(row["folded"]), str(row["display"]))
    return out


def names_of(store: LeagueStore, viewer: str, user_ids: Sequence[str]) -> dict[str, Person]:
    """Who these accounts are, as the viewer reads them. People without a username, with a name hidden by review or reported by the viewer are left
    out (``usernames.lookup`` reads those as ``Player``, a name nobody can hold). One read per 100 people."""

    out: dict[str, Person] = {}
    for part in chunks(user_ids):
        for uid, shown in usernames.lookup(store, viewer, part).items():
            if shown != usernames.HIDDEN:
                out[uid] = Person(uid, rules.fold(shown), shown)
    return out


def blocked_with(store: LeagueStore, user_id: str) -> set[str]:
    """People this person blocked and people who blocked them (``sim_chat_blocks``, the ONE block list): two reads."""

    mine = rows(store, CHAT_BLOCKS, filters={"blocker_id": user_id}, limit=ROWS_MAX)
    theirs = rows(store, CHAT_BLOCKS, filters={"blocked_id": user_id}, limit=ROWS_MAX)
    return {str(r["blocked_id"]) for r in mine} | {str(r["blocker_id"]) for r in theirs}


def is_blocked(store: LeagueStore, a: str, b: str) -> bool:
    for x, y in ((a, b), (b, a)):
        if rows(store, CHAT_BLOCKS, filters={"blocker_id": x, "blocked_id": y}, limit=1):
            return True
    return False


def requests_off(store: LeagueStore, user_ids: Sequence[str]) -> set[str]:
    """Which of these people turned "allow requests" off."""

    return {str(r["user_id"]) for r in read_in(store, FRIEND_PREFS, "user_id", user_ids, filters={"allow_requests": "false"}, limit=CHUNK)}


# ------------------------------------------------------------------ friendships and requests


def friendship_rows(store: LeagueStore, user_id: str) -> list[dict[str, Any]]:
    """This person's friendships, oldest first (the order that decides who gets the last of 200 places). Two reads."""

    found = rows(store, FRIENDSHIPS, filters={"a_id": user_id}, order="id.asc", limit=ROWS_MAX) + \
        rows(store, FRIENDSHIPS, filters={"b_id": user_id}, order="id.asc", limit=ROWS_MAX)
    return sorted(found, key=lambda r: int(r["id"]))


def friend_ids(store: LeagueStore, user_id: str) -> list[str]:
    return [str(r["b_id"] if str(r["a_id"]) == user_id else r["a_id"]) for r in friendship_rows(store, user_id)]


def friendship(store: LeagueStore, a: str, b: str) -> dict[str, Any] | None:
    lo, hi = pair(a, b)
    found = rows(store, FRIENDSHIPS, filters={"a_id": lo, "b_id": hi}, limit=1)
    return found[0] if found else None


def request_row(store: LeagueStore, sender: str, receiver: str) -> dict[str, Any] | None:
    """The request the sender sees as waiting (open, or declined without their knowing). One they cancelled is not there any more."""

    found = rows(store, FRIEND_REQUESTS, filters={"from_id": sender, "to_id": receiver, "status": WAITING}, limit=1)
    return found[0] if found else None


def expire_declined(store: LeagueStore, sender: str, now: datetime) -> None:
    """A declined request is forgotten 30 days after it was declined: the sender may ask again, and it stops counting as waiting."""

    cut = iso(now - timedelta(days=DECLINE_DAYS))
    write(store.b.delete(FRIEND_REQUESTS, filters={"from_id": sender, "status": "in.(declined,withdrawn)", "declined_at": f"lt.{cut}"}))


def out_rows(store: LeagueStore, sender: str) -> list[dict[str, Any]]:
    """Requests this person sent that still count as waiting (a declined one counts too: they are not told), oldest first."""

    return rows(store, FRIEND_REQUESTS, filters={"from_id": sender, "status": WAITING}, order="id.asc", limit=ROWS_MAX)


def clear_requests(store: LeagueStore, a: str, b: str) -> None:
    write(store.b.delete(FRIEND_REQUESTS, filters={"from_id": a, "to_id": b}))
    write(store.b.delete(FRIEND_REQUESTS, filters={"from_id": b, "to_id": a}))


def clear_invites(store: LeagueStore, a: str, b: str) -> None:
    write(store.b.delete(FRIEND_INVITES, filters={"inviter_id": a, "invitee_id": b}))
    write(store.b.delete(FRIEND_INVITES, filters={"inviter_id": b, "invitee_id": a}))


def befriend(store: LeagueStore, actor: str, other: str, now: datetime) -> str:
    """Make two people friends: ``""`` or ``friends_full`` (the actor has 200) / ``friends_full_them``. Their open requests of each other go.

    One row for the pair, so two people at once make one friendship. The new row is then read back among each person's friendships in order:
    when it is not within the first 200 of either, it is taken out again (the same way a league seat is given back when lost)."""

    lo, hi = pair(actor, other)
    for person, reason in ((actor, "friends_full"), (other, "friends_full_them")):
        if len(friendship_rows(store, person)) >= MAX_FRIENDS and friendship(store, actor, other) is None:
            return reason
    ok, err = store.b.insert(FRIENDSHIPS, {"a_id": lo, "b_id": hi, "created_at": iso(now)})
    if not ok and err != CONFLICT:
        raise SimStoreError(err)
    if not ok and friendship(store, actor, other) is None:
        return "friends_full"  # the database's own limit refused it (docs/supabase_friends.sql): another friendship landed first
    if ok:
        mine = friendship(store, actor, other)
        for person, reason in ((actor, "friends_full"), (other, "friends_full_them")):
            first = [int(r["id"]) for r in friendship_rows(store, person)[:MAX_FRIENDS]]
            if mine is None or int(mine["id"]) not in first:
                write(store.b.delete(FRIENDSHIPS, filters={"a_id": lo, "b_id": hi}))
                return reason
    clear_requests(store, actor, other)
    return ""


def send_request(store: LeagueStore, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Ask somebody, by exact username, to be friends. ``state`` is ``requested`` or, when they had asked you too, ``friends``."""

    reason = gate(store, user_id)
    if reason:
        return say(reason)
    command = command_id(body)
    if not throttle(store, user_id, SEND_LIMITS, now):
        return say("rate_limited")
    target = find_person(store, body.get("username"))
    if target is None:
        return say("user_not_found")
    if target.user_id == user_id:
        return say("cannot_add_self")
    if target.user_id in blocked_with(store, user_id):
        return say("user_not_found")
    if friendship(store, user_id, target.user_id) is not None:
        return say("already_friends", state="friends")
    theirs = request_row(store, target.user_id, user_id)
    if theirs is not None:  # they asked first: asking back makes you friends
        reason = befriend(store, user_id, target.user_id, now)
        if not reason:
            _alert("after_friend_accepted", store, user_id, target.user_id, str(theirs.get("created_at") or ""), now)
        return say(reason) if reason else say(state="friends", person=target.card())
    expire_declined(store, user_id, now)
    mine = request_row(store, user_id, target.user_id)
    if mine is not None:  # waiting already (also when they declined: the sender is never told)
        return say(state="requested", person=target.card(), duplicate=True)
    if target.user_id in requests_off(store, [target.user_id]):
        return say("user_not_found")
    if len(out_rows(store, user_id)) >= MAX_OUT:
        return say("too_many_requests")
    if write(store.b.update(FRIEND_REQUESTS, filters={"from_id": user_id, "to_id": target.user_id, "status": "withdrawn"}, values={"status": "declined"})):
        return say(state="requested", person=target.card())  # declined less than 30 days ago, cancelled, asked again: it stays declined and says nothing
    ok, err = store.b.insert(FRIEND_REQUESTS, {"from_id": user_id, "to_id": target.user_id, "status": "open", "command_id": command,
                                               "created_at": iso(now), "declined_at": None})
    if not ok and err != CONFLICT:
        raise SimStoreError(err)
    if not ok:
        if request_row(store, user_id, target.user_id) is None:
            return say("too_many_requests")  # the database's own limit refused it (docs/supabase_friends.sql)
        return say(state="requested", person=target.card(), duplicate=True)  # the same person's twin request won
    waiting = out_rows(store, user_id)[:MAX_OUT]
    if not any(str(r["to_id"]) == target.user_id for r in waiting):  # two requests at once went past the limit: this one is given back
        write(store.b.delete(FRIEND_REQUESTS, filters={"from_id": user_id, "to_id": target.user_id}))
        return say("too_many_requests")
    if request_row(store, target.user_id, user_id) is not None:  # they asked you at the same moment
        reason = befriend(store, user_id, target.user_id, now)
        return say(reason) if reason else say(state="friends", person=target.card())
    _alert("after_friend_request", store, user_id, target.user_id, iso(now), now)
    return say(state="requested", person=target.card())


def _open_from(store: LeagueStore, sender: str, receiver: str) -> dict[str, Any] | None:
    found = rows(store, FRIEND_REQUESTS, filters={"from_id": sender, "to_id": receiver, "status": "open"}, limit=1)
    return found[0] if found else None


def accept_request(store: LeagueStore, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    reason = gate(store, user_id)
    if reason:
        return say(reason)
    sender = find_person(store, body.get("username"))
    asked = _open_from(store, sender.user_id, user_id) if sender is not None else None
    if sender is None or asked is None or sender.user_id in blocked_with(store, user_id):
        return say("request_not_found")
    reason = befriend(store, user_id, sender.user_id, now)
    if not reason:
        _alert("after_friend_accepted", store, user_id, sender.user_id, str(asked.get("created_at") or ""), now)
    return say(reason) if reason else say(state="friends", person=sender.card())


def decline_request(store: LeagueStore, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Decline quietly: the request is kept as declined (for the 30 days) and the sender keeps seeing it as waiting."""

    sender = find_person(store, body.get("username"))
    if sender is None:
        return say("request_not_found")
    changed = write(store.b.update(FRIEND_REQUESTS, filters={"from_id": sender.user_id, "to_id": user_id, "status": "open"},
                                    values={"status": "declined", "declined_at": iso(now)}))
    return say() if changed else say("request_not_found")


def cancel_request(store: LeagueStore, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Take a request back. One that was declined is kept as ``withdrawn`` for its 30 days, so cancelling is not a way to ask again sooner."""

    target = find_person(store, body.get("username"))
    if target is None or request_row(store, user_id, target.user_id) is None:
        return say("request_not_found")
    pair_of = {"from_id": user_id, "to_id": target.user_id}
    write(store.b.delete(FRIEND_REQUESTS, filters={**pair_of, "status": "open"}))
    write(store.b.update(FRIEND_REQUESTS, filters={**pair_of, "status": "declined"}, values={"status": "withdrawn"}))
    return say()


def remove_friend(store: LeagueStore, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    target = find_person(store, body.get("username"))
    if target is None or friendship(store, user_id, target.user_id) is None:
        return say("not_friends")
    lo, hi = pair(user_id, target.user_id)
    write(store.b.delete(FRIENDSHIPS, filters={"a_id": lo, "b_id": hi}))
    clear_invites(store, user_id, target.user_id)
    return say()


# ------------------------------------------------------------------ blocking


def end_ties(store: LeagueStore, a: str, b: str) -> None:
    """The friendship, the requests and the league invites between two people, both ways. Silent: nobody is told."""

    lo, hi = pair(a, b)
    write(store.b.delete(FRIENDSHIPS, filters={"a_id": lo, "b_id": hi}))
    clear_requests(store, a, b)
    clear_invites(store, a, b)
    write(store.b.delete(FRIEND_HIDES, filters={"user_id": a, "hidden_id": b}))
    write(store.b.delete(FRIEND_HIDES, filters={"user_id": b, "hidden_id": a}))


def on_blocked(store: LeagueStore, blocker: str, blocked: str) -> None:
    """Called when somebody blocks somebody anywhere (chat does, after writing the block). Best effort: a failure here never undoes the block."""

    try:
        end_ties(store, blocker, blocked)
    except SimStoreError:
        pass


def block(store: LeagueStore, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Block somebody by exact username with the ONE block table. A name nobody holds answers exactly as a real one does (and writes nothing)."""

    target = find_person(store, body.get("username"))
    if target is not None and target.user_id == user_id:
        return say("cannot_block_self")
    if target is not None:
        ok, err = store.b.insert(CHAT_BLOCKS, {"blocker_id": user_id, "blocked_id": target.user_id, "created_at": iso(now)})
        if not ok and err != CONFLICT:
            raise SimStoreError(err)
        end_ties(store, user_id, target.user_id)
    return say(blocked=True)


# ------------------------------------------------------------------ finding people


def relation(store: LeagueStore, user_id: str, other: str) -> str:
    """``friends``, ``requested`` (you asked, or they declined and you are not told), ``requested_you`` or ``none``."""

    if friendship(store, user_id, other) is not None:
        return "friends"
    if request_row(store, user_id, other) is not None:
        return "requested"
    if _open_from(store, other, user_id) is not None:
        return "requested_you"
    return "none"


def find(store: LeagueStore, user_id: str, raw: object, now: datetime) -> dict[str, Any]:
    """Look one person up by exact username. Blocked, requests turned off, hidden and unknown are one answer."""

    reason = gate(store, user_id)
    if reason:
        return say(reason)
    if not throttle(store, user_id, FIND_LIMITS, now):
        return say("rate_limited")
    target = find_person(store, raw)
    if target is None:
        return say("user_not_found")
    if target.user_id == user_id:
        return say(person={**target.card(), "state": "you"})
    if target.user_id in blocked_with(store, user_id):
        return say("user_not_found")
    state = relation(store, user_id, target.user_id)
    if state == "none" and target.user_id in requests_off(store, [target.user_id]):
        return say("user_not_found")
    return say(person={**target.card(), "state": state})


# ------------------------------------------------------------------ my settings and my link


def _new_token() -> str:
    return secrets.token_urlsafe(24)  # 32 characters, 192 random bits: never the account id


def _upsert_prefs(store: LeagueStore, user_id: str, values: Mapping[str, Any], now: datetime) -> None:
    values = {**values, "updated_at": iso(now)}
    changed = write(store.b.update(FRIEND_PREFS, filters={"user_id": user_id}, values=values))
    if changed:
        return
    ok, err = store.b.insert(FRIEND_PREFS, {"user_id": user_id, "allow_requests": True, "link_token": None, **values})
    if ok:
        return
    if err != CONFLICT:
        raise SimStoreError(err)
    write(store.b.update(FRIEND_PREFS, filters={"user_id": user_id}, values=values))  # a second device wrote first


def prefs_of(store: LeagueStore, user_id: str, now: datetime, *, make_link: bool = False) -> dict[str, Any]:
    """The person's settings row (``allow_requests``, ``link_token``); with ``make_link`` the link is made when they have none yet."""

    found = rows(store, FRIEND_PREFS, filters={"user_id": user_id}, limit=1)
    row = found[0] if found else {}
    if make_link and not row.get("link_token"):
        token = _new_token()
        if row:
            write(store.b.update(FRIEND_PREFS, filters={"user_id": user_id, "link_token": "is.null"}, values={"link_token": token, "updated_at": iso(now)}))
        else:
            ok, err = store.b.insert(FRIEND_PREFS, {"user_id": user_id, "allow_requests": True, "link_token": token, "updated_at": iso(now)})
            if not ok and err != CONFLICT:
                raise SimStoreError(err)
            if not ok:  # a second device made the row first: it still needs a link
                write(store.b.update(FRIEND_PREFS, filters={"user_id": user_id, "link_token": "is.null"}, values={"link_token": token, "updated_at": iso(now)}))
        found = rows(store, FRIEND_PREFS, filters={"user_id": user_id}, limit=1)
        row = found[0] if found else row
    return row


def link_of(row: Mapping[str, Any]) -> dict[str, Any] | None:
    token = row.get("link_token")
    return {"token": str(token), "path": f"{LINK_PATH}{token}"} if token else None


def set_allow_requests(store: LeagueStore, user_id: str, allow: Any, now: datetime) -> dict[str, Any]:
    if not isinstance(allow, bool):
        raise ValueError("allow_requests must be true or false.")
    _upsert_prefs(store, user_id, {"allow_requests": allow}, now)
    return say(allow_requests=allow)


def reset_link(store: LeagueStore, user_id: str, now: datetime) -> dict[str, Any]:
    """A new token; the old link stops working at once."""

    _upsert_prefs(store, user_id, {"link_token": _new_token()}, now)
    return say(link=link_of(prefs_of(store, user_id, now)))


def _link_owner(store: LeagueStore, user_id: str, token: str) -> Person | None:
    """Who a link belongs to, or ``None`` when it does not work: no such token, requests turned off, a blocked pair, or no usable username."""

    if not LINK_TOKEN.fullmatch(token or ""):
        return None
    found = rows(store, FRIEND_PREFS, filters={"link_token": token}, limit=1)
    if not found or found[0].get("allow_requests") is False:
        return None
    owner = str(found[0]["user_id"])
    people = names_of(store, user_id, [owner])
    if owner not in people or (owner != user_id and owner in blocked_with(store, user_id)):
        return None
    return people[owner]


def open_link(store: LeagueStore, user_id: str, token: str, now: datetime) -> dict[str, Any]:
    """Who a friend link belongs to and what the opener can do (``state``: ``none`` can add, ``friends``, ``requested``, ``requested_you``, ``you``)."""

    reason = gate(store, user_id)
    if reason:
        return say(reason)
    if not throttle(store, user_id, FIND_LIMITS, now):
        return say("rate_limited")
    owner = _link_owner(store, user_id, token)
    if owner is None:
        return say("link_not_found")
    state = "you" if owner.user_id == user_id else relation(store, user_id, owner.user_id)
    return say(person={**owner.card(), "state": state})


def add_by_link(store: LeagueStore, user_id: str, token: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """The opener tapped "Add": friends at once (the owner shared the link), unless a limit is hit. Needs the opener's own tap, so it is a POST."""

    reason = gate(store, user_id)
    if reason:
        return say(reason)
    command_id(body)
    if not throttle(store, user_id, SEND_LIMITS, now):
        return say("rate_limited")
    owner = _link_owner(store, user_id, token)
    if owner is None:
        return say("link_not_found")
    if owner.user_id == user_id:
        return say("cannot_add_self")
    if friendship(store, user_id, owner.user_id) is not None:
        return say("already_friends", state="friends")
    reason = befriend(store, user_id, owner.user_id, now)
    return say(reason) if reason else say(state="friends", person=owner.card())


# ------------------------------------------------------------------ age and account deletion


def set_age(store: LeagueStore, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Give the birth month and year once (only the 13+ answer is kept, exactly as chat does it): the same one answer for every feature."""

    month, year = age_check.from_body(body)
    decision = age_check.decide(store.b, user_id, month, year, now)
    return say() if decision.allowed else say(decision.reason)


def on_account_deleted(store: LeagueStore, user_id: str, now: datetime) -> None:
    """What the database does when an account is deleted (every key below is ``on delete cascade`` in docs/supabase_friends.sql, written out here
    so it is tested): every row that names the person goes, whoever else is named on it."""

    store.b.delete(FRIEND_PREFS, filters={"user_id": user_id})
    for column in ("a_id", "b_id"):
        store.b.delete(FRIENDSHIPS, filters={column: user_id})
    for column in ("from_id", "to_id"):
        store.b.delete(FRIEND_REQUESTS, filters={column: user_id})
    for column in ("inviter_id", "invitee_id"):
        store.b.delete(FRIEND_INVITES, filters={column: user_id})
    for column in ("user_id", "hidden_id"):
        store.b.delete(FRIEND_HIDES, filters={column: user_id})


__all__ = ["ENV_FLAG", "MESSAGES", "accept_request", "add_by_link", "block", "cancel_request", "decline_request", "enabled", "find", "on_account_deleted",
           "on_blocked", "open_link", "remove_friend", "reset_link", "say", "send_request", "set_age", "set_allow_requests"]
