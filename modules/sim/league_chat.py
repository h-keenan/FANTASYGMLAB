"""League chat: short plain-text messages between the people of one shared league (``SIM_CHAT_ENABLED``, default off).

Off, nothing here runs: the routes answer 404 and no existing answer changes. On, the rules are:

* Only inside a league and only between its active members. No direct messages, links, images or contact details (``chat_text``).
  Friends leagues first; ranked leagues and Gauntlet pools are separate switches in ``KIND_ON``. AI GMs never write. A person who left or
  was removed cannot read or write and a stranger gets the same ``league_not_found`` as for a league that does not exist.
* Terms (a version and the date) and an age confirmation come before the first read or write. ``can_chat`` is the ONE place that says
  whether a person may chat; an age answer from an account can be added there later.
* Reports, blocks and fast removal: a reported message is hidden for the reporter at once and for everybody after reports from
  ``HIDE_AT`` different people, until a founder keeps or removes it. A block hides a person's messages and reactions from you and yours
  from them, in every league. The commissioner of a friend league can delete a message and mute a person there (logged in the change
  log, never the text and never able to read deleted text); in other leagues only founders (``league_chat_moderation``).
* Deleted text is gone from every answer; the row keeps its text for ``KEEP_DAYS`` days for moderation, then ``purge`` empties it.
* Rate limits (1 per 2 seconds, 20 per 10 minutes) live in one database row per person, changed only by a compare-and-set on its
  revision, so several API processes share them. A send carries a ``command_id`` and is idempotent.
* A constant number of reads whatever the number of members or messages. Message text never reaches a log, an error or an event.

See docs/fantasy-sim-api.md and docs/supabase_sim_chat.sql.
"""

from __future__ import annotations

import os
import re
from datetime import datetime, timedelta
from typing import Any, Mapping

from modules.sim import age_check, chat_text, usernames
from modules.sim.league_store import (
    CHAT_BLOCKS, CHAT_MESSAGES, CHAT_MUTES, CHAT_PREFS, CHAT_RATE, CHAT_REPORTS, CHAT_STATE, GONE, MEMBERS, LeagueStore, _is_id, iso, parse_time, together,
)
from modules.sim.name_flags import HIDDEN_NAME
from modules.sim.names import name_allowed
from modules.sim.store import CONFLICT, SimStoreError

ENV_FLAG = "SIM_CHAT_ENABLED"
TERMS_VERSION = "2027-01"
TERMS = (
    "Be kind. No abuse, hate, threats or harassment.",
    "No links, photos, phone numbers or emails.",
    "Only the people in your league can read your messages.",
    "You can report a message or block a person at any time.",
    "The commissioner and our team can remove messages and mute people.",
    "You must be at least 13 years old to chat.",
)
KIND_OF = {"private": "friend", "public": "ranked", "gauntlet": "gauntlet"}  # league variant -> kind
KIND_ON = {"friend": True, "ranked": False, "gauntlet": False}  # each kind is switched on here, apart from the flag
MIN_AGE = {"friend": 13, "ranked": 13, "gauntlet": 13}
AGE_CONFIRMED = 13  # what the terms button confirms: "I am at least 13"

GAP_MS = 2000  # one message per two seconds
WINDOW_MS = 10 * 60 * 1000
WINDOW_MAX = 20  # and twenty per ten minutes
PAGE = 30
MAX_PAGE = 50
UNREAD_MAX = 99
HIDE_AT = 3
KEEP_DAYS = 30
REPORT_REASONS = ("offensive", "sexual", "hate", "harassment", "threat", "spam", "other")
SLOT_TRIES = 6

MAX_MUTES = 200  # the most commissioner mutes one read lists (a league has far fewer teams)
MESSAGES = {
    **chat_text.REASONS,
    "league_not_found": "League not found.",
    "chat_not_available": "Chat is not available here.",
    "chat_unavailable": "Chat is not available yet.",
    "terms_needed": "Accept the chat terms first.",
    "terms_changed": "The chat terms changed. Read them again.",
    "chat_off": "Chat is turned off for you.",
    age_check.UNDER_REASON: age_check.MESSAGES[age_check.UNDER_REASON],
    age_check.NEEDED: age_check.MESSAGES[age_check.NEEDED],
    "muted": "You can't send messages here right now.",
    "slow_down": "Slow down a little.",
    "too_many": "You have sent a lot of messages. Try again in a few minutes.",
    "message_not_found": "Message not found.",
    "not_permitted": "You can't do that.",
    "not_commissioner": "Only the commissioner can do that.",
    "not_active_member": "That person is not an active manager in this league.",
    "cannot_mute_self": "You can't mute yourself.",
    "cannot_block_self": "You can't block yourself.",
    "muted_by_founders": "Our team muted this person. Only we can change that.",
    "bad_reason": "Pick a reason from the list.",
    "block_not_found": "Block not found.",
}

_COMMAND = re.compile(r"^[A-Za-z0-9_-]{8,64}$")


def enabled(environ: Mapping[str, str] | None = None) -> bool:
    value = (environ if environ is not None else os.environ).get(ENV_FLAG, "")
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def say(reason: str = "", **extra: Any) -> dict[str, Any]:
    return {"ok": not reason, "reason": reason, **({"message": MESSAGES[reason]} if reason in MESSAGES else {}), **extra}


def kind_of(league: Mapping[str, Any]) -> str:
    return KIND_OF.get(str(league.get("variant") or ""), "")


def available(league: Mapping[str, Any]) -> bool:
    """Whether this league has chat at all (the flag is checked by the caller)."""

    return bool(KIND_ON.get(kind_of(league))) and league.get("status") in ("open", "playing", "complete")


def availability(league: Mapping[str, Any]) -> dict[str, Any]:
    """The one added field on the league home answer. No reads."""

    return {"available": available(league)}


# ------------------------------------------------------------------ storage


def _rows(store: LeagueStore, table: str, **kw: Any) -> list[dict[str, Any]]:
    rows, err = store.b.select(table, **kw)
    if err:
        raise SimStoreError(err)
    return rows


def _upsert(store: LeagueStore, table: str, filters: Mapping[str, Any], values: Mapping[str, Any]) -> None:
    rows, err = store.b.update(table, filters=dict(filters), values=dict(values))
    if err:
        raise SimStoreError(err)
    if rows:
        return
    ok, err = store.b.insert(table, {**filters, **values})
    if ok:
        return
    if err != CONFLICT:
        raise SimStoreError(err)
    _, err = store.b.update(table, filters=dict(filters), values=dict(values))  # a second device wrote first: the latest answer wins
    if err:
        raise SimStoreError(err)


def _prefs(store: LeagueStore, user_id: str) -> dict[str, Any]:
    """The person's chat settings plus ``age``: what the ONE age answer for the account says (``age_check``): "13_plus", "under_13" or None."""

    rows, age = together(lambda: _rows(store, CHAT_PREFS, filters={"user_id": user_id}, limit=1), lambda: age_check.stored(store.b, user_id))
    return {**(rows[0] if rows else {}), "age": age}


def _soft(read: Any) -> Any:
    """A read that hands back its failure instead of raising it: asked early with the reads a check needs, raised only if it turns out to be needed."""

    def run() -> Any:
        try:
            return read()
        except Exception as exc:  # noqa: BLE001
            return exc

    return run


def _need(value: Any) -> Any:
    if isinstance(value, Exception):
        raise value
    return value


def _state(store: LeagueStore, league_id: str, user_id: str) -> dict[str, Any]:
    rows = _rows(store, CHAT_STATE, filters={"league_id": league_id, "user_id": user_id}, limit=1)
    return rows[0] if rows else {}


def _standing(store: LeagueStore, league_id: str, user_id: str, *more: Any) -> list[Any]:
    """``[prefs, state, mute, *more]`` read side by side. ``mute`` (and each of ``more``) may be a failure handed back, to pass to ``_need`` only
    where the answer needs it, so a refusal is decided exactly as it was when those were read later."""

    rows, age, state, mute, *rest = together(
        lambda: _rows(store, CHAT_PREFS, filters={"user_id": user_id}, limit=1), lambda: age_check.stored(store.b, user_id),
        lambda: _state(store, league_id, user_id), _soft(lambda: _mute_row(store, league_id, user_id)), *(_soft(m) for m in more))
    return [{**(rows[0] if rows else {}), "age": age}, state, mute, *rest]


def _mute_row(store: LeagueStore, league_id: str, user_id: str) -> dict[str, Any] | None:
    rows = _rows(store, CHAT_MUTES, filters={"league_id": league_id, "user_id": user_id}, limit=1)
    return rows[0] if rows else None


def hidden_users(store: LeagueStore, viewer: str, *, commissioner: bool = False) -> set[str]:
    """People whose words the viewer does not see: those they blocked and those who blocked them. Two reads.
    The commissioner of a friend league still sees people who blocked THEM in that league (a block must not hide abuse from the person who
    moderates it): for them only their own blocks count, one read."""

    return _blocked_from(*together(*_block_reads(store, viewer, commissioner)))


def _block_reads(store: LeagueStore, viewer: str, commissioner: bool) -> list[Any]:
    reads = [lambda: _rows(store, CHAT_BLOCKS, filters={"blocker_id": viewer}, limit=500)]
    return reads if commissioner else [*reads, lambda: _rows(store, CHAT_BLOCKS, filters={"blocked_id": viewer}, limit=500)]


def _blocked_from(mine: list[dict[str, Any]], theirs: list[dict[str, Any]] | None = None) -> set[str]:
    return {str(r["blocked_id"]) for r in mine} | {str(r["blocker_id"]) for r in theirs or []}


def _in(ids: list[Any]) -> str:
    return f"in.({','.join(str(i) for i in ids)})"


# ------------------------------------------------------------------ who may chat


def _aged(prefs: Mapping[str, Any], kind: str) -> bool:
    """Old enough: the account's one answer (``age_check``) says 13 or older. Nothing on file, or under 13, is not."""

    return prefs.get("age") == age_check.OK


def terms_accepted(prefs: Mapping[str, Any], kind: str) -> bool:
    return prefs.get("terms_version") == TERMS_VERSION and _aged(prefs, kind)


def can_chat(league: Mapping[str, Any], prefs: Mapping[str, Any], state: Mapping[str, Any], *, muted: bool = False, sending: bool = False) -> str:
    """THE check for whether a person may chat in a league: ``""`` or the reason. The league is one they are an active member of.
    Age lives here: the account's one answer in ``age_check``."""

    kind = kind_of(league)
    if not enabled() or not available(league):
        return "chat_not_available"
    if prefs.get("age") == age_check.UNDER:
        return age_check.UNDER_REASON
    if not terms_accepted(prefs, kind):
        return "terms_changed" if prefs.get("terms_version") and _aged(prefs, kind) else "terms_needed"
    if prefs.get("off_all") or state.get("off"):
        return "chat_off"
    if sending and muted:
        return "muted"
    return ""


def _gate(store: LeagueStore, league_id: str, user_id: str):
    """``(league, members, me, None)`` for an active member, else ``(None, None, None, the reply)``. Strangers, people who left and ids that
    are not leagues all get ``league_not_found``."""

    league = store.get(league_id) if _is_id(league_id) else None
    members = store.members([league_id])[league_id] if league is not None else []
    me = next((m for m in members if str(m["user_id"]) == user_id and m.get("status", "active") not in GONE), None)
    if league is None or me is None:
        return None, None, None, say("league_not_found")
    return league, members, me, None


def _is_commissioner(league: Mapping[str, Any], user_id: str) -> bool:
    return league.get("variant") == "private" and bool(league.get("host_user_id")) and str(league["host_user_id"]) == user_id


# ------------------------------------------------------------------ terms and settings


def terms(store: LeagueStore, user_id: str) -> dict[str, Any]:
    prefs = _prefs(store, user_id)
    have = prefs.get("age")
    return say(version=TERMS_VERSION, points=list(TERMS), age_min=AGE_CONFIRMED, accepted=terms_accepted(prefs, "friend"),
               off=bool(prefs.get("off_all")),
               age={"status": {age_check.OK: "ok", age_check.UNDER: "under_13"}.get(have, "needed"), "min_age": age_check.MIN_AGE,
                    "fields": [] if have else ["birth_month", "birth_year"], **({"message": age_check.MESSAGES[age_check.UNDER_REASON]} if have == age_check.UNDER else {})})


def accept_terms(store: LeagueStore, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Accept the terms. The age comes from the account's one answer (``age_check``): under 13 on file never gets in, even with the box ticked; 13 or
    older on file needs no box and no date; a birth month and year in the body are checked and stored that way (and an impossible date is a 422).
    With nothing on file and no date it answers ``age_needed`` and stores nothing."""

    have = age_check.stored(store.b, user_id)
    if have == age_check.UNDER:
        return say(age_check.UNDER_REASON, version=TERMS_VERSION)
    month, year = age_check.from_body(body)
    if month is not None or year is not None:
        decision = age_check.decide(store.b, user_id, month, year, now)
        if not decision.allowed:
            return say(decision.reason, version=TERMS_VERSION)
        have = age_check.OK
    if have != age_check.OK:
        return say(age_check.NEEDED, version=TERMS_VERSION)
    if body.get("version") != TERMS_VERSION:
        return say("terms_changed", version=TERMS_VERSION)
    _upsert(store, CHAT_PREFS, {"user_id": user_id}, {"terms_version": TERMS_VERSION, "terms_at": iso(now), "age_confirmed": AGE_CONFIRMED, "updated_at": iso(now)})
    return terms(store, user_id)


def set_off_everywhere(store: LeagueStore, user_id: str, off: Any, now: datetime) -> dict[str, Any]:
    if not isinstance(off, bool):
        raise ValueError("off must be true or false.")
    _upsert(store, CHAT_PREFS, {"user_id": user_id}, {"off_all": off, "updated_at": iso(now)})
    return say(off=off)


def set_off_here(store: LeagueStore, league_id: str, user_id: str, off: Any, now: datetime) -> dict[str, Any]:
    if not isinstance(off, bool):
        raise ValueError("off must be true or false.")
    league, _, _, err = _gate(store, league_id, user_id)
    if err:
        return err
    if not available(league):
        return say("chat_not_available")
    _upsert(store, CHAT_STATE, {"league_id": league_id, "user_id": user_id}, {"off": off, "updated_at": iso(now)})
    return say(off=off)


# ------------------------------------------------------------------ names and what a viewer sees


def _author_name(row: Mapping[str, Any], member: Mapping[str, Any] | None, viewer: str, reported_tids: set[str]) -> str:
    """The team name as this viewer reads it everywhere else: a hidden, reported or no longer allowed name is "Team N"."""

    tid = str((member or {}).get("tid") or row.get("tid") or "")
    name = str((member or {}).get("team_name") or row.get("team_name") or "")
    if str(row["user_id"]) == viewer:
        return name
    hidden = (member or {}).get("name_review") == "hidden" or tid in reported_tids or not name or not name_allowed(name)
    return (f"Team {tid}" if tid else HIDDEN_NAME) if hidden else name


def _reporters(reports: list[dict[str, Any]]) -> dict[int, set[str]]:
    out: dict[int, set[str]] = {}
    for r in reports:
        out.setdefault(int(r["message_id"]), set()).add(str(r["reporter_id"]))
    return out


def hidden_for_all(row: Mapping[str, Any], reporters: set[str]) -> bool:
    return len(reporters) >= HIDE_AT and row.get("review") != "ok"


def _shown(rows: list[dict[str, Any]], viewer: str, blocked: set[str], reports: list[dict[str, Any]], members: list[Mapping[str, Any]],
           reported_tids: set[str]) -> list[dict[str, Any]]:
    by_user = {str(m["user_id"]): m for m in members}
    who = _reporters(reports)
    out = []
    for r in rows:
        if str(r["user_id"]) in blocked:
            continue
        reporters = who.get(int(r["id"]), set())
        if r.get("deleted_at"):
            out.append({"id": int(r["id"]), "deleted": True, "at": r["created_at"]})
            continue
        if viewer in reporters or hidden_for_all(r, reporters):
            continue
        out.append({"id": int(r["id"]), "deleted": False, "text": str(r["body"]), "at": r["created_at"], "you": str(r["user_id"]) == viewer,
                    "from": {"team_id": str(r.get("tid") or "") or None, "team_name": _author_name(r, by_user.get(str(r["user_id"])), viewer, reported_tids)}})
    return out


def _with_names(store: LeagueStore, viewer: str, seen: Mapping[int, Mapping[str, Any]], *lists: list[dict[str, Any]] | None) -> None:
    """Add ``username`` (as ``usernames.lookup`` says this viewer reads it: hidden or reported names read ``Player``) and ``public_id`` (when the
    person has a public profile) to the ``from`` of every shown message, with ONE username read and ONE profile read for the whole page. Nothing at all
    (and no read) with usernames off, or when storage fails: the answer is then exactly what it was."""

    if not usernames.enabled():
        return
    shown = [m for chunk in lists for m in (chunk or []) if not m.get("deleted") and isinstance(m.get("from"), dict)]
    people = {int(m["id"]): str(seen[int(m["id"])]["user_id"]) for m in shown if int(m["id"]) in seen}
    ids = sorted(set(people.values()))
    if not ids:
        return
    found = usernames.lookup(store, viewer, ids)
    try:
        profiles = store.profiles_of(ids)
    except SimStoreError:
        profiles = {}
    for m in shown:
        uid = people.get(int(m["id"]))
        if uid is None:
            continue
        if uid in found:
            m["from"]["username"] = found[uid]
        if uid in profiles and uid != viewer:
            m["from"]["public_id"] = profiles[uid].get("public_id")


def _count(value: Any, default: int, low: int, high: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        return default
    return max(low, min(high, value))


WINDOW = 50  # the newest messages every read looks at again, so it can say which ones to take off the screen
RECENT = 10  # and, for a poll, the newest few it repeats so a message that committed late is not missed


def read(store: LeagueStore, league_id: str, viewer: str, *, before: Any = None, since: Any = None, limit: Any = None) -> dict[str, Any]:
    """The newest page (``before`` pages back with the cursor it gave), or what is new after ``since`` (a cheap poll). Messages come oldest first
    within the page. A person who turned chat off, or has not accepted the terms, gets none.

    Every answer also carries ``gone``: the ids among the newest ``WINDOW`` messages that this viewer must no longer show (deleted, hidden by
    reports, or by a block), and a poll carries ``recent``: the newest few shown messages again. Clients merge ``messages`` and ``recent`` by id
    and drop every id in ``gone``, so a message that committed late with a lower id than one already read is picked up and removed abuse leaves
    the screen without a reload."""

    league, members, _, err = _gate(store, league_id, viewer)
    if err:
        return err
    prefs, state, mute_got = _standing(store, league_id, viewer)
    if (why := can_chat(league, prefs, state)) not in ("", "chat_off"):
        return say(why, **({"terms": {"version": TERMS_VERSION, "points": list(TERMS)}} if why.startswith("terms") else {}))
    mute = _need(mute_got)
    mine = next((m for m in members if str(m["user_id"]) == viewer and m.get("tid")), None)  # your own team: the header's crest is this team's, the colour it has on every page
    base = {"can_send": can_chat(league, prefs, state, muted=mute is not None, sending=True) == "", "muted": mute is not None, "off": why == "chat_off",
            "max_chars": chat_text.MAX_CHARS,
            "league": {"name": str(league.get("name") or ""), "status": league.get("status"), "commissioner": _is_commissioner(league, viewer),
                       **({"team_id": str(mine["tid"]), "team_name": str(mine.get("team_name") or "")} if mine else {})}}  # what the screen's header needs
    if why == "chat_off":
        return say(messages=[], gone=[], recent=[], unread=0, unread_more=False, has_more=False, next_before=None, latest=0, **base)
    page = _count(limit, PAGE, 1, MAX_PAGE)
    after = since if isinstance(since, int) and not isinstance(since, bool) and since >= 0 else None
    commissioner = _is_commissioner(league, viewer)
    paging: dict[str, Any] = {"league_id": league_id}
    if after is None and isinstance(before, int) and not isinstance(before, bool) and before > 0:
        paging["id"] = f"lt.{before}"
    newest = after is None and "id" not in paging and page + 1 <= WINDOW  # the newest page is the top of the window just read: one read for both
    blocks = _block_reads(store, viewer, commissioner)
    wants_muted = after is None and commissioner
    reads = [lambda: _rows(store, CHAT_MESSAGES, filters={"league_id": league_id}, order="id.desc", limit=WINDOW), *blocks,
             _soft(lambda: {str(r["tid"]) for r in store.reports(league_id, reporter_id=viewer)})]
    if after is not None:
        reads.append(lambda: _rows(store, CHAT_MESSAGES, filters={"league_id": league_id, "id": f"gt.{after}"}, order="id.asc", limit=page + 1))
    elif not newest:
        reads.append(lambda: _rows(store, CHAT_MESSAGES, filters=paging, order="id.desc", limit=page + 1))
    if wants_muted:
        reads.append(lambda: _rows(store, CHAT_MUTES, filters={"league_id": league_id, "by_role": "commissioner"}, limit=MAX_MUTES))
    if after is None:  # a poll that brings nothing new never needs it, so only a full read asks early
        reads.append(lambda: _unread_rows(store, league_id, state))
    got = together(*reads)
    window, block_rows, tids_got = got[0], got[1:1 + len(blocks)], got[1 + len(blocks)]
    rest = got[2 + len(blocks):]
    if after is not None:
        raw = rest.pop(0)
        has_more, raw = len(raw) > page, raw[:page]
        latest, cursor = (int(raw[-1]["id"]) if raw else after), None
    else:
        raw = window[:page + 1] if newest else rest.pop(0)
        has_more, raw = len(raw) > page, raw[:page]
        raw = list(reversed(raw))
        latest = int(raw[-1]["id"]) if raw else 0
        cursor = int(raw[0]["id"]) if raw and has_more else None
    by_me_rows = rest.pop(0) if wants_muted else []
    fresh = [r for r in rest.pop(0) if str(r["user_id"]) != viewer and not r.get("deleted_at")] if after is None else None
    seen = {int(r["id"]): r for r in [*window, *raw]}
    blocked = _blocked_from(*block_rows)
    second = ([lambda: _rows(store, CHAT_REPORTS, filters={"message_id": _in(sorted(seen))}, limit=2000)] if seen else []) + (
        [lambda: _rows(store, CHAT_REPORTS, filters={"message_id": _in([r["id"] for r in fresh])}, limit=1000)] if fresh else [])
    later = together(*second)  # the reports of what is shown and of what is new to this person, side by side
    reports = later.pop(0) if seen else []
    fresh_reports = later.pop(0) if fresh else ([] if fresh is not None else None)
    reported_tids = _need(tids_got) if (raw or window) else set()  # what the reader reported, asked for early and raised only where it is used
    live = {int(m["id"]) for m in _shown(window, viewer, blocked, reports, members, reported_tids) if not m["deleted"]}
    gone = sorted(int(r["id"]) for r in window if int(r["id"]) not in live)
    out = dict(gone=gone, has_more=has_more, next_before=cursor, latest=latest, **base)
    if wants_muted:
        # Only the commissioner is told who they muted (the teams, never the people), so the menu offers Mute or Let them chat again, not both.
        by_me = {str(r["user_id"]) for r in by_me_rows}
        out["muted_teams"] = sorted(str(m["tid"]) for m in members if m.get("tid") and str(m["user_id"]) in by_me)
    if after is not None:
        tail = sorted(window, key=lambda r: int(r["id"]))[-RECENT:]
        out["recent"] = [m for m in _shown(tail, viewer, blocked, reports, members, reported_tids) if not m["deleted"]]
        if not raw:
            _with_names(store, viewer, seen, out["recent"])
            return say(messages=[], unchanged=True, **out)
    shown = _shown(raw, viewer, blocked, reports, members, reported_tids)
    _with_names(store, viewer, seen, shown, out.get("recent"))
    unread, more = _unread(store, league_id, viewer, state, blocked, members, reported_tids, fresh, fresh_reports)
    return say(messages=shown, unread=unread, unread_more=more, **out)


def _unread_rows(store: LeagueStore, league_id: str, state: Mapping[str, Any]) -> list[dict[str, Any]]:
    last = int(state.get("last_read_id") or 0)
    return _rows(store, CHAT_MESSAGES, filters={"league_id": league_id, "id": f"gt.{last}"}, order="id.desc", limit=UNREAD_MAX + 1)


def _unread(store: LeagueStore, league_id: str, viewer: str, state: Mapping[str, Any], blocked: set[str], members: list[Mapping[str, Any]],
            reported_tids: set[str], rows: list[dict[str, Any]] | None = None, reports: list[dict[str, Any]] | None = None) -> tuple[int, bool]:
    """How many messages are new to this person. ``rows`` (and their ``reports``) are given when the read already asked for them."""

    rows = _unread_rows(store, league_id, state) if rows is None else rows
    rows = [r for r in rows if str(r["user_id"]) != viewer and not r.get("deleted_at")]
    if reports is None:
        reports = _rows(store, CHAT_REPORTS, filters={"message_id": _in([r["id"] for r in rows])}, limit=1000) if rows else []
    count = sum(1 for m in _shown(rows, viewer, blocked, reports, members, reported_tids))
    return min(count, UNREAD_MAX), count > UNREAD_MAX or len(rows) > UNREAD_MAX


def mark_read(store: LeagueStore, league_id: str, viewer: str, up_to: Any, now: datetime) -> dict[str, Any]:
    if isinstance(up_to, bool) or not isinstance(up_to, int) or up_to < 0:
        raise ValueError("up_to must be a message number.")
    league, _, _, err = _gate(store, league_id, viewer)
    if err:
        return err
    if not available(league):
        return say("chat_not_available")
    newest = _rows(store, CHAT_MESSAGES, filters={"league_id": league_id}, order="id.desc", limit=1)
    point = min(up_to, int(newest[0]["id"]) if newest else 0)
    state = _state(store, league_id, viewer)
    if point > int(state.get("last_read_id") or 0):  # the read point only moves forward
        _upsert(store, CHAT_STATE, {"league_id": league_id, "user_id": viewer}, {"last_read_id": point, "updated_at": iso(now)})
    return say(last_read=max(point, int(state.get("last_read_id") or 0)))


# ------------------------------------------------------------------ sending


def _take_slot(store: LeagueStore, user_id: str, now: datetime) -> str:
    """Claim one place in this person's rate window. The whole state is one row changed by a compare-and-set on ``rev``, so any number of
    API processes agree: the loser of a race reads again and is judged on the winner's row."""

    ms = int(now.timestamp() * 1000)
    for _ in range(SLOT_TRIES):
        rows = _rows(store, CHAT_RATE, filters={"user_id": user_id}, limit=1)
        if not rows:
            ok, err = store.b.insert(CHAT_RATE, {"user_id": user_id, "rev": 1, "recent": [ms], "updated_at": iso(now)})
            if ok:
                return ""
            if err != CONFLICT:
                raise SimStoreError(err)
            continue
        row = rows[0]
        recent = [int(t) for t in (row.get("recent") or []) if ms - int(t) < WINDOW_MS]
        if recent and ms - recent[-1] < GAP_MS:
            return "slow_down"
        if len(recent) >= WINDOW_MAX:
            return "too_many"
        won, err = store.b.update(CHAT_RATE, filters={"user_id": user_id, "rev": str(int(row["rev"]))},
                                  values={"rev": int(row["rev"]) + 1, "recent": [*recent, ms], "updated_at": iso(now)})
        if err:
            raise SimStoreError(err)
        if won:
            return ""
    return "slow_down"


def _command_id(value: Any) -> str:
    if not isinstance(value, str) or not _COMMAND.match(value):
        raise ValueError("command_id must be 8 to 64 letters, digits, - or _.")
    return value


def _one(store: LeagueStore, league_id: str, user_id: str, command_id: str) -> dict[str, Any] | None:
    rows = _rows(store, CHAT_MESSAGES, filters={"league_id": league_id, "user_id": user_id, "command_id": command_id}, limit=1)
    return rows[0] if rows else None


def _mine(row: Mapping[str, Any], member: Mapping[str, Any]) -> dict[str, Any]:
    return {"id": int(row["id"]), "deleted": False, "text": str(row["body"]), "at": row["created_at"], "you": True,
            "from": {"team_id": str(row.get("tid") or "") or None, "team_name": str(member.get("team_name") or row.get("team_name") or "")}}


def send(store: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    command_id = _command_id(body.get("command_id"))
    league, _, me, err = _gate(store, league_id, user_id)
    if err:
        return err
    prefs, state, mute, earlier = _standing(store, league_id, user_id, lambda: _one(store, league_id, user_id, command_id))
    mute = _need(mute)
    if why := can_chat(league, prefs, state, muted=mute is not None, sending=True):
        return say(why)
    if (again := _need(earlier)) is not None:  # a double tap or a retry: the first answer, nothing sent twice
        return say(message=_mine(again, me), duplicate=True)
    text, why = chat_text.check(body.get("text"))
    if why:
        return say(why)
    if why := _take_slot(store, user_id, now):
        if (again := _one(store, league_id, user_id, command_id)) is not None:  # the same command from another process won the place and stored it
            return say(message=_mine(again, me), duplicate=True)
        return say(why)
    ok, err = store.b.insert(CHAT_MESSAGES, {"league_id": league_id, "user_id": user_id, "tid": me.get("tid"), "team_name": str(me.get("team_name") or "")[:40],
                                             "command_id": command_id, "body": text, "created_at": iso(now), "deleted_at": None, "deleted_by": None,
                                             "review": None, "purged_at": None})
    if not ok and err != CONFLICT:
        raise SimStoreError(err)
    row = _one(store, league_id, user_id, command_id)
    if row is None:
        raise SimStoreError("message not stored")
    return say(message=_mine(row, me), duplicate=not ok)


# ------------------------------------------------------------------ removing, muting, reporting, blocking


def _message(store: LeagueStore, league_id: str, message_id: Any) -> dict[str, Any] | None:
    if isinstance(message_id, bool) or not isinstance(message_id, int):
        return None
    rows = _rows(store, CHAT_MESSAGES, filters={"id": message_id, "league_id": league_id}, limit=1)
    return rows[0] if rows else None


def delete_message(store: LeagueStore, league_id: str, user_id: str, message_id: Any, now: datetime) -> dict[str, Any]:
    """Your own message, or any message when you are the commissioner of a friend league. Answers never carry the text."""

    from modules.sim import friend_league as fl

    league, _, _, err = _gate(store, league_id, user_id)
    if err:
        return err
    row = _message(store, league_id, message_id)
    if row is None:
        return say("message_not_found")
    if row.get("deleted_at"):
        return say(deleted=True, id=int(row["id"]))
    mine = str(row["user_id"]) == user_id
    if not mine and not _is_commissioner(league, user_id):
        return say("not_permitted")
    if not mine:
        fl.require_log(store)
    _, err = store.b.update(CHAT_MESSAGES, filters={"id": int(row["id"]), "deleted_at": "is.null"},
                            values={"deleted_at": iso(now), "deleted_by": "self" if mine else "commissioner"})
    if err:
        raise SimStoreError(err)
    if not mine:
        holder = next((m for m in store.members([league_id])[league_id] if str(m["user_id"]) == str(row["user_id"])), None)
        fl.append_change(store, league_id, "chat_message_removed", user_id,
                         {"summary": "The commissioner removed a chat message by {team}.", "tid": str(row.get("tid") or ""),
                          "team_name": str((holder or {}).get("team_name") or row.get("team_name") or "")}, now)
    return say(deleted=True, id=int(row["id"]))


def mute(store: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """The commissioner of a friend league mutes (or unmutes) a manager of that league. A muted person can still read."""

    from modules.sim import friend_league as fl

    muted = body.get("muted", True)
    if not isinstance(muted, bool):
        raise ValueError("muted must be true or false.")
    league, members, _, err = _gate(store, league_id, user_id)
    if err:
        return err
    if not _is_commissioner(league, user_id):
        return say("not_commissioner")
    target = next((m for m in members if str(m.get("tid") or "") == str(body.get("team_id") or "") and m.get("tid") and m.get("status", "active") not in GONE), None)
    if target is None:
        return say("not_active_member")
    if str(target["user_id"]) == user_id:
        return say("cannot_mute_self")
    fl.require_log(store)
    existing = _mute_row(store, league_id, str(target["user_id"]))
    if existing is not None and existing.get("by_role") == "founder":
        return say("muted_by_founders")
    if muted == (existing is not None):
        return say(muted=muted, team_id=str(target["tid"]))
    if muted:
        ok, err = store.b.insert(CHAT_MUTES, {"league_id": league_id, "user_id": str(target["user_id"]), "by_role": "commissioner", "by_user_id": user_id, "created_at": iso(now)})
        if not ok and err != CONFLICT:
            raise SimStoreError(err)
    else:
        ok, err = store.b.delete(CHAT_MUTES, filters={"league_id": league_id, "user_id": str(target["user_id"]), "by_role": "commissioner"})
        if not ok:
            raise SimStoreError(err)
    fl.append_change(store, league_id, "chat_muted" if muted else "chat_unmuted", user_id,
                     {"summary": ("The commissioner muted chat for {team}." if muted else "The commissioner let {team} chat again."), "tid": str(target["tid"]),
                      "team_name": str(target["team_name"])}, now)
    return say(muted=muted, team_id=str(target["tid"]))


def report(store: LeagueStore, league_id: str, user_id: str, message_id: Any, reason: Any, now: datetime) -> dict[str, Any]:
    league, _, _, err = _gate(store, league_id, user_id)
    if err:
        return err
    row = _message(store, league_id, message_id)
    if row is None or row.get("deleted_at") or str(row["user_id"]) == user_id or str(row["user_id"]) in hidden_users(store, user_id):
        return say("message_not_found")
    if reason not in REPORT_REASONS:
        return say("bad_reason", reasons=list(REPORT_REASONS))
    ok, err = store.b.insert(CHAT_REPORTS, {"message_id": int(row["id"]), "reporter_id": user_id, "league_id": league_id, "reason": reason, "created_at": iso(now)})
    if not ok and err != CONFLICT:
        raise SimStoreError(err)
    return say(reported=True, id=int(row["id"]))


def block(store: LeagueStore, league_id: str, user_id: str, message_id: Any, now: datetime) -> dict[str, Any]:
    _, _, _, err = _gate(store, league_id, user_id)
    if err:
        return err
    row = _message(store, league_id, message_id)
    if row is None:
        return say("message_not_found")
    if str(row["user_id"]) == user_id:
        return say("cannot_block_self")
    ok, err = store.b.insert(CHAT_BLOCKS, {"blocker_id": user_id, "blocked_id": str(row["user_id"]), "created_at": iso(now)})
    if not ok and err != CONFLICT:
        raise SimStoreError(err)
    from modules.sim import friends  # late: friends reads the same block table

    if friends.enabled():  # a block ends the friendship, requests and league invites both ways (silently; a failure never undoes the block)
        friends.on_blocked(store, user_id, str(row["user_id"]))
    return say(blocked=True)


def blocks(store: LeagueStore, user_id: str) -> dict[str, Any]:
    """The people you blocked, by their latest team name (as a stranger would read it). No account id."""

    mine = _rows(store, CHAT_BLOCKS, filters={"blocker_id": user_id}, order="id.asc", limit=500)
    seats = _rows(store, MEMBERS, filters={"user_id": _in([r["blocked_id"] for r in mine])}, order="joined_at.asc", limit=1000) if mine else []
    latest = {str(m["user_id"]): m for m in seats}
    out = []
    for r in mine:
        m = latest.get(str(r["blocked_id"]))
        name = str((m or {}).get("team_name") or "")
        shown = name if m and m.get("name_review") != "hidden" and name_allowed(name) else HIDDEN_NAME
        out.append({"id": int(r["id"]), "name": shown, "at": r["created_at"], "_user": str(r["blocked_id"])})
    found = usernames.lookup(store, user_id, [r["_user"] for r in out]) if out and usernames.enabled() else {}  # ONE read for the whole list
    for r in out:
        who = r.pop("_user")
        if who in found:
            r["username"] = found[who]
    return say(blocks=out)


def unblock(store: LeagueStore, user_id: str, block_id: Any) -> dict[str, Any]:
    if isinstance(block_id, bool) or not isinstance(block_id, int):
        return say("block_not_found")
    rows = _rows(store, CHAT_BLOCKS, filters={"id": block_id, "blocker_id": user_id}, limit=1)
    if not rows:
        return say("block_not_found")
    ok, err = store.b.delete(CHAT_BLOCKS, filters={"id": block_id, "blocker_id": user_id})
    if not ok:
        raise SimStoreError(err)
    return say(unblocked=True)


# ------------------------------------------------------------------ what founders have waiting


def waiting_reports(store: LeagueStore) -> list[dict[str, Any]]:
    """The reports (oldest first) on messages nobody has decided on: not deleted, not kept."""

    reports = _rows(store, CHAT_REPORTS, order="created_at.asc", limit=2000)
    ids = sorted({int(r["message_id"]) for r in reports})
    undecided: set[int] = set()
    for i in range(0, len(ids), 100):
        for m in _rows(store, CHAT_MESSAGES, filters={"id": _in(ids[i:i + 100])}, limit=100):
            if not m.get("deleted_at") and m.get("review") is None:
                undecided.add(int(m["id"]))
    return [r for r in reports if int(r["message_id"]) in undecided]


def open_reports(store: LeagueStore, now: datetime) -> dict[str, Any]:
    """Reports on messages nobody has decided on (not deleted, not kept): how many, and how many hours the oldest has waited. For the worker's line."""

    waiting = waiting_reports(store)
    oldest = round((now - parse_time(waiting[0]["created_at"])).total_seconds() / 3600, 1) if waiting else 0.0
    return {"open": len(waiting), "oldest_hours": max(oldest, 0.0)}


# ------------------------------------------------------------------ retention


def purge(store: LeagueStore, now: datetime) -> int:
    """Empty the text of messages deleted more than ``KEEP_DAYS`` days ago, for good. One conditional update; safe to run twice."""

    rows, err = store.b.update(CHAT_MESSAGES, filters={"deleted_at": f"lte.{iso(now - timedelta(days=KEEP_DAYS))}", "purged_at": "is.null"},
                               values={"body": "", "purged_at": iso(now)})
    if err:
        raise SimStoreError(err)
    return len(rows)


__all__ = ["ENV_FLAG", "KIND_ON", "available", "availability", "can_chat", "enabled", "hidden_users", "purge", "read", "say", "send"]
