"""Usernames for FantasyDesk accounts (``USERNAMES_ENABLED``, default off). Server side only; docs/supabase_usernames.sql.

One public handle per account, chosen by the person (never taken from an email, a Sleeper name or a team name). The rules of the name itself
are in ``username_rules``. This module is the storage and the flows: read mine, check a name, suggest names, set or change, report.

How the database keeps it honest (nothing here is "read, then write" for a name):

* ``sim_usernames`` has ONE row per name (primary key = the name without capitals, ``folded``) and at most one row per account (unique
  ``user_id``). A name is ``active`` (held by a person) or ``reserved`` (nobody holds it until ``reserved_until``). Claiming a name is an
  INSERT, so two people at once: exactly one insert wins and the other gets a conflict. A reserved name is claimed by one conditional
  UPDATE that names the exact reservation it saw, so that too has exactly one winner, and a name that is held or reserved cannot be inserted.
* A change first turns the person's own row into a reservation of the old name (90 days, kept for them), then claims the new name; if the
  new name is lost the old one is put back. The old name is therefore never free in between.
* Account deletion: ``user_id`` is ``on delete set null`` and a trigger turns the row into a reservation of 90 days with NO link to the
  account (no ``user_id``, no ``reserved_for``, no capitals, no dates). Nobody can take a deleted person's name at once.
* Rate limits are rows too: each try claims a numbered slot (unique key), so several API processes cannot hand out the same slot twice.

Nothing here ever returns an email or an account id. A missing table hides the feature (reads answer without the field).
"""

from __future__ import annotations

import os
import re
from datetime import datetime, timedelta
from typing import Any, Mapping, Sequence

from modules.sim import username_rules as rules
from modules.sim.league_store import GONE, USERNAME_LIMITS, USERNAME_REPORTS, USERNAMES, LeagueStore, iso, parse_time
from modules.sim.store import CONFLICT, SimStoreError

ENV_FLAG = "USERNAMES_ENABLED"
HIDDEN = "Player"  # what everybody but the owner reads for a hidden name
CHANGE_DAYS = 30
FREE_HOURS = 24
FREE_CORRECTIONS = 3
RESERVE_DAYS = 90
REPORTS_TO_HIDE = 3
MAX_IDS = 100  # one read covers this many people; the biggest answer (a leaderboard page and your own row) is 51
SUGGESTIONS = 3
PUBLIC_ID = re.compile(r"[A-Za-z0-9_-]{8,32}")
# (scope, window in seconds, tries in the window)
# Checking while typing, asking for ideas and saving each have their own count, so typing in the popup can never use up the tries to save.
CHECK_LIMITS = (("check", 60, 60), ("check_day", 86400, 1000))
SUGGEST_LIMITS = (("suggest", 60, 20), ("suggest_day", 86400, 200))
SAVE_LIMITS = (("save", 60, 10), ("save_day", 86400, 100))
REPORT_LIMITS = (("report", 3600, 10),)

MESSAGES = {
    **rules.MESSAGES,
    "account_required": "Create a free account first, then pick a username.",
    "rate_limited": "Too many tries. Wait a minute and try again.",
    "unavailable": "Usernames are not available yet.",
    "busy": "That did not go through. Try again.",
    "too_soon": "You can change your username once every 30 days.",
    "not_reportable": "That person has no username to report.",
    "not_found": "That person was not found.",
    "unchanged": "That is already your username.",
}


def enabled(environ: Mapping[str, str] | None = None) -> bool:
    value = (environ if environ is not None else os.environ).get(ENV_FLAG, "")
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def say(reason: str = "", **extra: Any) -> dict[str, Any]:
    out: dict[str, Any] = {"ok": not reason, "reason": reason}
    if reason:
        out["message"] = MESSAGES.get(reason, "That did not work.")
    out.update(extra)
    return out


# ------------------------------------------------------------------ storage


def _rows(store: LeagueStore, table: str, **kw: Any) -> list[dict[str, Any]]:
    rows, err = store.b.select(table, **kw)
    if err:
        raise SimStoreError(err)
    return rows


def _own(store: LeagueStore, user_id: str) -> dict[str, Any] | None:
    rows = _rows(store, USERNAMES, filters={"user_id": user_id, "status": "active"}, limit=1)
    return rows[0] if rows else None


def _by_name(store: LeagueStore, folded: str) -> dict[str, Any] | None:
    rows = _rows(store, USERNAMES, filters={"folded": folded}, limit=1)
    return rows[0] if rows else None


def _time(value: Any) -> datetime | None:
    try:
        return parse_time(value) if value else None
    except ValueError:
        return None


# ------------------------------------------------------------------ rate limit


def take_slot(store: LeagueStore, user_id: str, windows: Sequence[tuple[str, int, int]], now: datetime) -> bool:
    """Use one try in every window, or False when one is used up. A slot is a row with a unique key (person, window, bucket, number): the
    insert that gets a slot owns it, whichever API process made it, so the count can never be handed out twice."""

    for scope, seconds, cap in windows:
        bucket = int(now.timestamp()) // seconds
        used = len(_rows(store, USERNAME_LIMITS, filters={"user_id": user_id, "scope": scope, "bucket": bucket}, limit=cap))
        n = used + 1
        got = 0
        while n <= cap:
            ok, err = store.b.insert(USERNAME_LIMITS, {"user_id": user_id, "scope": scope, "bucket": bucket, "n": n})
            if ok:
                got = n
                break
            if err != CONFLICT:
                raise SimStoreError(err)
            n += 1
        if not got:
            return False
        if got == 1:
            store.b.delete(USERNAME_LIMITS, filters={"user_id": user_id, "scope": scope, "bucket": f"lt.{bucket}"})  # old windows; failing is harmless
    return True


# ------------------------------------------------------------------ who has what


def _state_of(row: Mapping[str, Any] | None, user_id: str, now: datetime) -> str:
    """``free``, ``yours`` (it is your own name) or ``taken`` (held, or reserved for somebody else; never says by whom)."""

    if row is None:
        return "free"
    if row.get("status") == "active":
        return "yours" if str(row.get("user_id") or "") == user_id else "taken"
    until = _time(row.get("reserved_until"))
    if until is None or until <= now:
        return "free"
    return "free" if row.get("reserved_for") and str(row["reserved_for"]) == user_id else "taken"


def view_me(store: LeagueStore, user_id: str, now: datetime) -> dict[str, Any]:
    """Your own username (never an id or an email), whether it is hidden, and when you can change it."""

    row = _own(store, user_id)
    hidden = bool(row and row.get("review") == "hidden")
    can_at = None
    free_until = None
    if row:
        changed, chosen = _time(row.get("changed_at")), _time(row.get("chosen_at"))
        if chosen and not changed and int(row.get("corrections") or 0) < FREE_CORRECTIONS and now < chosen + timedelta(hours=FREE_HOURS):
            free_until = iso(chosen + timedelta(hours=FREE_HOURS))
        if changed and not hidden and now < changed + timedelta(days=CHANGE_DAYS):
            can_at = iso(changed + timedelta(days=CHANGE_DAYS))
    can = bool(row and (hidden or free_until or can_at is None))
    return say(username=row["display"] if row else None, handle=f"@{row['display']}" if row else None, hidden=hidden,
               needs_username=row is None or hidden, can_change=can, can_change_at=can_at, free_correction_until=free_until,
               rules={"min": rules.MIN_LEN, "max": rules.MAX_LEN})


def needs_username(user: Mapping[str, Any], store: LeagueStore | None) -> bool:
    """True when this person should be asked to choose a username before a multiplayer or social action (joining or creating a league with
    other people, chat): the flag is on and they have none, or theirs was hidden. Never True with the flag off, with no storage, or when
    storage fails: a missing table never stops anybody. Single-player features must not call this."""

    if not enabled() or store is None:
        return False
    try:
        row = _own(store, str(user.get("id") or ""))
    except SimStoreError:
        return False
    return row is None or row.get("review") == "hidden"


# ------------------------------------------------------------------ reading names for other people


def lookup(store: LeagueStore, viewer: str, user_ids: Sequence[str]) -> dict[str, str]:
    """``{account: name as this viewer reads it}`` for the people who have a username, in ONE read of ``sim_usernames`` (plus one small read of
    the viewer's own reports, only when somebody was found), whatever the number of people. A name hidden for everybody, or reported by this
    viewer, reads ``Player``; your own name always reads as it is. Empty with the flag off or when storage fails, so a caller serves its
    answer without usernames. Chat uses this too."""

    ids = list(dict.fromkeys(str(u) for u in user_ids if u))[:MAX_IDS]
    if not enabled() or not ids:
        return {}
    try:
        rows = _rows(store, USERNAMES, filters={"user_id": f"in.({','.join(ids)})", "status": "active"}, limit=len(ids))
        if not rows:
            return {}
        reported = {str(r["folded"]) for r in _rows(store, USERNAME_REPORTS, filters={"reporter_id": viewer}, limit=500)} if viewer else set()
    except SimStoreError:
        return {}
    out: dict[str, str] = {}
    for r in rows:
        uid = str(r["user_id"])
        if uid == viewer:
            out[uid] = str(r["display"])
        elif r.get("review") == "hidden" or str(r["folded"]) in reported:
            out[uid] = HIDDEN
        else:
            out[uid] = str(r["display"])
    return out


usernames_for = lookup


def stamp(found: Mapping[str, str], pairs: Sequence[tuple[str, dict[str, Any]]]) -> None:
    """Put ``username`` on each row whose person has one. ``pairs`` is (account, row)."""

    for uid, row in pairs:
        if row is not None and uid in found:
            row["username"] = found[uid]


def attach_league(store: LeagueStore, viewer: str, members: Sequence[Mapping[str, Any]], out: dict[str, Any], *, teams: int = 0,
                  friend: Mapping[str, Any] | None = None) -> None:
    """Add ``username`` to the member and seat rows of a league answer: the lobby seats, the standings and the commissioner seat list. One read."""

    if not enabled():
        return
    active = [m for m in members if m.get("status", "active") not in GONE]
    found = lookup(store, viewer, [str(m["user_id"]) for m in active])
    if not found:
        return
    by_tid = {str(m["tid"]): str(m["user_id"]) for m in active if m.get("tid")}
    for row in out.get("standings") or []:
        if row.get("is_person") and str(row.get("team_id")) in by_tid:
            stamp(found, [(by_tid[str(row["team_id"])], row)])
    if out.get("seats") and teams:
        from modules.sim.league_core import signup_order  # late: league_core reads the league store

        seated = signup_order([dict(m) for m in members])[:teams]
        people = [s for s in out["seats"] if s.get("kind") == "person"]
        stamp(found, [(str(m["user_id"]), seat) for m, seat in zip(seated, people)])
    seats = ((friend or {}).get("commissioner") or {}).get("seats") or []
    stamp(found, [(by_tid[str(s["team_id"])], s) for s in seats if s.get("state") == "person" and str(s.get("team_id")) in by_tid])


# ------------------------------------------------------------------ checking and suggesting


def _free_names(store: LeagueStore, user_id: str, names: Sequence[str], now: datetime) -> list[str]:
    """Which of these names are free for this person: ONE read for all of them."""

    if not names:
        return []
    rows = {str(r["folded"]): r for r in _rows(store, USERNAMES, filters={"folded": f"in.({','.join(rules.fold(n) for n in names)})"}, limit=len(names))}
    return [n for n in names if _state_of(rows.get(rules.fold(n)), user_id, now) == "free"]


def suggest(store: LeagueStore, user_id: str, now: datetime) -> list[str]:
    found = _free_names(store, user_id, rules.candidates(12), now)
    return found[:SUGGESTIONS]


def check(store: LeagueStore, user_id: str, raw: object, now: datetime) -> dict[str, Any]:
    """Can this person take this name? ``available`` true, or a plain reason. Taken never says by whom; a taken name carries free alternatives."""

    if not take_slot(store, user_id, CHECK_LIMITS, now):
        return say("rate_limited", available=False)
    name, reason = rules.validate(raw)
    if reason:
        return say(reason, available=False)
    state = _state_of(_by_name(store, rules.fold(name)), user_id, now)
    if state == "yours":
        return say("unchanged", available=False)
    if state == "taken":
        return say("taken", available=False, suggestions=suggest(store, user_id, now))
    return say(available=True, username=name)


def suggestions(store: LeagueStore, user_id: str, now: datetime) -> dict[str, Any]:
    if not take_slot(store, user_id, SUGGEST_LIMITS, now):
        return say("rate_limited", suggestions=[])
    return say(suggestions=suggest(store, user_id, now))


# ------------------------------------------------------------------ choosing and changing


def _active_values(user_id: str, name: str, now: datetime, *, chosen: Any, changed: Any, corrections: int) -> dict[str, Any]:
    return {"status": "active", "user_id": user_id, "display": name, "reserved_for": None, "reserved_until": None, "chosen_at": chosen,
            "changed_at": changed, "corrections": corrections, "review": "none", "updated_at": iso(now)}


def _drop_reports(store: LeagueStore, folded: str) -> None:
    store.b.delete(USERNAME_REPORTS, filters={"folded": folded})  # votes against a name that is no longer held; failing is harmless


def set_username(store: LeagueStore, user_id: str, raw: object, now: datetime) -> dict[str, Any]:
    """Choose the first username, change it, correct it (free within 24 hours of the first choice), or take an old name back."""

    if not take_slot(store, user_id, SAVE_LIMITS, now):
        return say("rate_limited")
    name, reason = rules.validate(raw)
    if reason:
        return say(reason)
    folded = rules.fold(name)
    mine = _own(store, user_id)
    if mine is None:
        return _claim(store, user_id, name, folded, now, chosen=iso(now), changed=None, corrections=0, old=None)
    hidden = mine.get("review") == "hidden"
    if str(mine["folded"]) == folded:
        if str(mine["display"]) == name:
            return say("unchanged")
        _, err = store.b.update(USERNAMES, filters={"folded": folded, "user_id": user_id, "status": "active"}, values={"display": name, "updated_at": iso(now)})
        if err:
            raise SimStoreError(err)
        return view_me(store, user_id, now)  # only the capitals changed: nothing to reserve, no clock
    chosen, changed = _time(mine.get("chosen_at")), _time(mine.get("changed_at"))
    corrections = int(mine.get("corrections") or 0)
    free = bool(not hidden and chosen and not changed and corrections < FREE_CORRECTIONS and now < chosen + timedelta(hours=FREE_HOURS))
    if not hidden and not free and changed and now < changed + timedelta(days=CHANGE_DAYS):
        return say("too_soon", can_change_at=iso(changed + timedelta(days=CHANGE_DAYS)))
    return _claim(store, user_id, name, folded, now, chosen=mine.get("chosen_at"), corrections=corrections + (1 if free else 0),
                  changed=mine.get("changed_at") if (free or hidden) else iso(now), old=mine)


def _claim(store: LeagueStore, user_id: str, name: str, folded: str, now: datetime, *, chosen: Any, changed: Any, corrections: int,
           old: Mapping[str, Any] | None) -> dict[str, Any]:
    until = iso(now + timedelta(days=RESERVE_DAYS))
    if old is not None:
        # Step 1: the old name becomes a reservation (kept for this person unless it was hidden: nobody takes a hidden name back).
        hidden = old.get("review") == "hidden"
        rows, err = store.b.update(USERNAMES, filters={"folded": old["folded"], "user_id": user_id, "status": "active"}, values={
            "status": "reserved", "user_id": None, "display": None, "reserved_for": None if hidden else user_id, "reserved_until": until,
            "chosen_at": None, "changed_at": None, "corrections": 0, "review": "none", "updated_at": iso(now)})
        if err:
            raise SimStoreError(err)
        if not rows:
            return say("busy")  # a second request of the same person got there first

    def put_back() -> None:
        if old is not None:
            store.b.update(USERNAMES, filters={"folded": old["folded"], "status": "reserved", "reserved_until": until}, values={
                **_active_values(user_id, str(old["display"]), now, chosen=old.get("chosen_at"), changed=old.get("changed_at"),
                                 corrections=int(old.get("corrections") or 0)), "review": old.get("review") or "none"})

    values = _active_values(user_id, name, now, chosen=chosen, changed=changed, corrections=corrections)
    ok, err = store.b.insert(USERNAMES, {"folded": folded, **values})
    if not ok and err != CONFLICT:
        put_back()
        raise SimStoreError(err)
    if not ok:
        existing = _by_name(store, folded)
        if existing is not None and existing.get("status") == "reserved" and _state_of(existing, user_id, now) == "free":
            # An expired reservation, or one kept for this very person: one conditional update that names the reservation it saw.
            rows, err = store.b.update(USERNAMES, filters={"folded": folded, "status": "reserved",
                                                           "reserved_until": existing.get("reserved_until"),
                                                           "reserved_for": existing.get("reserved_for") or "is.null"}, values=values)
            if err and err != CONFLICT:
                put_back()
                raise SimStoreError(err)
            ok = bool(rows) and not err
        if not ok:
            put_back()
            again = _own(store, user_id)
            if existing is None and again is not None and str(again["folded"]) == folded:
                return view_me(store, user_id, now)  # this person's own twin request won: same name, same answer
            return say("taken" if existing is not None else "busy", **({"suggestions": suggest(store, user_id, now)} if existing is not None else {}))
    if old is not None:
        _drop_reports(store, str(old["folded"]))
    return view_me(store, user_id, now)


# ------------------------------------------------------------------ account deletion


def on_account_deleted(store: LeagueStore, user_id: str, now: datetime) -> None:
    """What the database does when an account is deleted (the trigger in docs/supabase_usernames.sql, written out here so it is tested): the
    username row stops being the person's and becomes a 90 day reservation with no link to them. Their reports, reservations kept for them
    and rate limit rows go. Nothing is left that names the account."""

    row = _own(store, user_id)
    if row is not None:
        store.b.update(USERNAMES, filters={"folded": row["folded"], "status": "active"}, values={
            "status": "reserved", "user_id": None, "display": None, "reserved_for": None, "reserved_until": iso(now + timedelta(days=RESERVE_DAYS)),
            "chosen_at": None, "changed_at": None, "corrections": 0, "review": "none", "updated_at": iso(now)})
        _drop_reports(store, str(row["folded"]))
    store.b.update(USERNAMES, filters={"reserved_for": user_id}, values={"reserved_for": None})
    store.b.delete(USERNAME_REPORTS, filters={"reporter_id": user_id})
    store.b.delete(USERNAME_LIMITS, filters={"user_id": user_id})


# ------------------------------------------------------------------ reports


def find_person(store: LeagueStore, viewer: str, body: Mapping[str, Any]) -> str | None:
    """The account behind a report target: a public id (profile, leaderboard, Daily board) or a team in a league the viewer is in."""

    from modules.sim.league_store import _is_id

    public_id = str(body.get("public_id") or "")
    if public_id:
        profile = store.profile_by_public(public_id) if PUBLIC_ID.fullmatch(public_id) else None
        return str(profile["user_id"]) if profile else None
    league_id, tid = str(body.get("league_id") or ""), str(body.get("team_id") or "")
    if not league_id or not tid or not _is_id(league_id):
        return None
    members = store.members([league_id]).get(league_id, [])
    if not any(str(m["user_id"]) == viewer and m.get("status") not in GONE for m in members):
        return None
    target = next((m for m in members if str(m.get("tid") or "") == tid and m.get("status") not in GONE), None)
    return str(target["user_id"]) if target else None


def report(store: LeagueStore, viewer: str, target: str | None, reason: str, now: datetime) -> dict[str, Any]:
    """Report somebody's username. The viewer stops seeing it at once (it reads ``Player``); ``REPORTS_TO_HIDE`` different people hide it for
    everybody until a founder decides. A name a founder kept is never hidden by reports."""

    from modules.sim.league_core import REPORT_REASONS

    if reason not in REPORT_REASONS:
        raise ValueError("Pick a reason.")
    if not take_slot(store, viewer, REPORT_LIMITS, now):
        return say("rate_limited")
    row = _own(store, target) if target else None
    if row is None or target == viewer:
        return say("not_reportable" if target else "not_found")
    folded = str(row["folded"])
    ok, err = store.b.insert(USERNAME_REPORTS, {"folded": folded, "reporter_id": viewer, "reason": reason, "created_at": iso(now)})
    if not ok and err != CONFLICT:
        raise SimStoreError(err)
    people = {str(r["reporter_id"]) for r in _rows(store, USERNAME_REPORTS, filters={"folded": folded}, limit=REPORTS_TO_HIDE + 1)}
    if len(people) >= REPORTS_TO_HIDE:
        _, err = store.b.update(USERNAMES, filters={"folded": folded, "status": "active", "review": "none"}, values={"review": "hidden", "updated_at": iso(now)})
        if err:
            raise SimStoreError(err)
    return say()


# ------------------------------------------------------------------ founders (league_moderation)


def moderation_rows(store: LeagueStore) -> list[dict[str, Any]]:
    """One row per reported username, the ones nobody decided on first, then the most reported. Names and counts only: never an account."""

    reports = _rows(store, USERNAME_REPORTS, limit=1000)
    names = sorted({str(r["folded"]) for r in reports})
    held = {str(r["folded"]): r for r in _rows(store, USERNAMES, filters={"folded": f"in.({','.join(names)})", "status": "active"}, limit=len(names))} if names else {}
    out = []
    for folded in names:
        mine = [r for r in reports if str(r["folded"]) == folded]
        row = held.get(folded)
        out.append({"name": str(row["display"]) if row else folded, "folded": folded, "reports": len({str(r["reporter_id"]) for r in mine}),
                    "status": str(row.get("review") or "none") if row else "gone", "reasons": sorted({str(r["reason"]) for r in mine}),
                    "first": min(str(r["created_at"]) for r in mine)})
    return sorted(out, key=lambda r: (r["status"] in ("ok", "gone"), -r["reports"], r["first"]))


def decide(store: LeagueStore, name: str, action: str, now: datetime) -> bool:
    """``hide`` hides the name for everybody (its owner must pick another); ``keep`` puts it back and later reports no longer hide it."""

    folded = rules.fold(name.lstrip("@").strip())
    review = {"hide": "hidden", "keep": "ok"}[action]
    rows, err = store.b.update(USERNAMES, filters={"folded": folded, "status": "active"}, values={"review": review, "updated_at": iso(now)})
    if err:
        raise SimStoreError(err)
    return bool(rows)


def cli(args: Sequence[str], store: LeagueStore, out: Any, now: datetime) -> int:
    """``username list`` or ``username hide|keep <name>`` (the arguments after the word ``username``)."""

    try:
        if list(args) == ["list"]:
            found = moderation_rows(store)
            for r in found:
                print(f"@{r['name']}  {r['reports']} reports ({', '.join(r['reasons'])})  {r['status']}", file=out)
            if not found:
                print("No reported usernames.", file=out)
            return 0
        if len(args) == 2 and args[0] in ("hide", "keep"):
            ok = decide(store, args[1], args[0], now)
            print("Done." if ok else "No such username.", file=out)
            return 0 if ok else 1
    except SimStoreError:
        print("The username tables are not available.", file=out)
        return 1
    print("python -m modules.sim.league_moderation username list|hide <name>|keep <name>", file=out)
    return 2


__all__ = ["ENV_FLAG", "HIDDEN", "attach_league", "check", "cli", "enabled", "find_person", "lookup", "needs_username", "on_account_deleted",
           "report", "say", "set_username", "stamp", "suggestions", "usernames_for", "view_me"]
