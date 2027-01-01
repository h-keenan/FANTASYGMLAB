"""The age check for features that put people together (real leagues now, league chat later): 13 and older, decided on the server.

One function does the work: ``decide(backend, user_id, birth_month, birth_year, now)``. It answers ``Decision(allowed, reason, message, stored)``
and never raises for a refusal, so a caller can just ``if not d.allowed: return reply(d.reason, message=d.message)``.

What is kept, and what is not:

* The birth month and year are read, turned into one answer ("13_plus" or "under_13") and dropped. They are not stored, not logged and not
  returned. The only things stored are that answer, the UTC date it was given and the version of this rule (``RULE_VERSION``).
* "under_13" is sticky. Once an account has it, every later call is refused WITHOUT looking at any date that comes with it, so the answer
  cannot be shopped around by trying another date. (Two calls racing with different dates end on "under_13" too.)
* "13_plus" is final until the rule version changes: a person who passed is not asked again.
* The month rule is conservative: a person counts as 13 only once the whole month of their 13th birthday is over, because the day is never asked.
  The calendar date is the UTC date of ``now``, so the answer does not depend on the server's or the phone's time zone.

The table is ``sim_age_checks`` (docs/supabase_real_leagues.sql). ``backend`` is anything with the lobby backend's ``select``, ``insert`` and
``update`` (the service role in production, ``lobby.InMemoryLobbyBackend`` in tests).
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import date, datetime, timezone
from typing import Any, Mapping

from modules.sim.store import CONFLICT, SimStoreError

TABLE = "sim_age_checks"
MIN_AGE = 13
RULE_VERSION = 1
OK, UNDER = "13_plus", "under_13"

NEEDED = "age_needed"
UNDER_REASON = "under_13"
INVALID = "age_invalid"

MESSAGES = {
    NEEDED: "Tell us your birth month and year to go on. We only keep whether you are 13 or older, never your birthday.",
    INVALID: "Enter a real birth month and year.",
    UNDER_REASON: "Thanks for telling us. Leagues with other people are for ages 13 and up, so this is not open for your account.",
}


@dataclass(frozen=True)
class Decision:
    allowed: bool
    reason: str = ""
    message: str = ""
    stored: str | None = None  # "13_plus" or "under_13" once the account has an answer on file


def _utc_date(now: datetime | None) -> date:
    if now is None:
        return datetime.now(timezone.utc).date()
    if now.tzinfo is None:
        raise ValueError("now must carry a time zone.")
    return now.astimezone(timezone.utc).date()


def result_for(birth_month: Any, birth_year: Any, today: date) -> str:
    """"13_plus" or "under_13" from a month and year alone. ValueError for anything that is not a possible date."""

    for v in (birth_month, birth_year):
        if isinstance(v, bool) or not isinstance(v, int):
            raise ValueError(MESSAGES[INVALID])
    if not 1 <= birth_month <= 12 or not 1900 <= birth_year <= today.year:
        raise ValueError(MESSAGES[INVALID])
    months = (today.year * 12 + today.month) - (birth_year * 12 + birth_month)
    if months < 0:
        raise ValueError(MESSAGES[INVALID])
    return OK if months > MIN_AGE * 12 else UNDER


def _row(backend: Any, user_id: str) -> dict[str, Any] | None:
    rows, err = backend.select(TABLE, filters={"user_id": user_id}, limit=1)
    if err:
        raise SimStoreError(err)
    return rows[0] if rows else None


def stored(backend: Any, user_id: str) -> str | None:
    """What is on file for the account: "13_plus", "under_13" or None. A "13_plus" from an older rule version counts as not asked yet."""

    row = _row(backend, user_id)
    if row is None:
        return None
    if row["result"] == OK and int(row.get("rule_version") or 0) < RULE_VERSION:
        return None
    return str(row["result"])


def _write(backend: Any, user_id: str, result: str, today: date) -> str:
    """Store the answer. Only ever moves toward "under_13": a racing second call cannot undo it. The update is conditional on the very row that was
    read (its answer and rule version), so a row that changed in between is read again instead of overwritten. Returns what is on file afterwards."""

    values = {"result": result, "checked_on": today.isoformat(), "rule_version": RULE_VERSION}
    for _ in range(5):
        row = _row(backend, user_id)
        if row is None:
            ok, err = backend.insert(TABLE, {"user_id": user_id, **values})
            if ok:
                return result
            if err != CONFLICT:
                raise SimStoreError(err)
            continue
        if row["result"] == UNDER or result == row["result"] and int(row.get("rule_version") or 0) >= RULE_VERSION:
            return str(row["result"])
        changed, err = backend.update(TABLE, filters={"user_id": user_id, "result": str(row["result"]), "rule_version": str(int(row.get("rule_version") or 0))},
                                      values=values)
        if err:
            raise SimStoreError(err)
        if changed:
            return result
    raise SimStoreError("Could not save the age answer.")


def decide(backend: Any, user_id: str, birth_month: Any = None, birth_year: Any = None, now: datetime | None = None) -> Decision:
    """Is this account 13 or older? Nothing but the answer is stored, and it is stored before this returns.

    * an under 13 answer on file: refused, the dates sent (if any) are not read;
    * a 13 and older answer on file: allowed, no date needed;
    * nothing on file and no date sent: ``age_needed`` (the caller shows the month and year form);
    * nothing on file and a date: the answer is worked out, stored and acted on. An impossible date raises ValueError (HTTP 422)."""

    today = _utc_date(now)
    have = stored(backend, user_id)
    if have == UNDER:
        return Decision(False, UNDER_REASON, MESSAGES[UNDER_REASON], UNDER)
    if have == OK:
        return Decision(True, stored=OK)
    if birth_month is None and birth_year is None:
        return Decision(False, NEEDED, MESSAGES[NEEDED], None)
    result = result_for(birth_month, birth_year, today)
    final = _write(backend, user_id, result, today)
    if final == UNDER:
        return Decision(False, UNDER_REASON, MESSAGES[UNDER_REASON], UNDER)
    return Decision(True, stored=OK)


SUPPORT_FIELD = "age_supported"


def supports_answer(body: Mapping[str, Any] | None) -> bool:
    """True when the client says it can show the birth step (``age_supported: true``). App builds from before this field cannot, so they never get ``age_needed``."""

    return isinstance(body, Mapping) and body.get(SUPPORT_FIELD) is True


def gate(backend: Any, user_id: str, body: Mapping[str, Any] | None, now: datetime | None = None) -> Decision:
    """THE check for putting a person in a league with other people (a friends lobby: create, join, a seat taken in a running league; a public league join).

    * under 13 on file: always refused, whatever the client is or sends;
    * 13 or older on file: allowed;
    * nothing on file: a client that says it supports the question (``supports_answer``) gets ``age_needed`` (or its date is read and stored, as ``decide``
      does); a client that does not say so cannot answer, so it is let through as before and nothing is stored."""

    month, year = from_body(body)
    if month is None and year is None and not supports_answer(body):
        have = stored(backend, user_id)
        if have == UNDER:
            return Decision(False, UNDER_REASON, MESSAGES[UNDER_REASON], UNDER)
        return Decision(True, stored=have)
    return decide(backend, user_id, month, year, now)


def from_body(body: Mapping[str, Any] | None) -> tuple[Any, Any]:
    """The month and year a request carries (``birth_month``, ``birth_year``). Nothing else of the body is read."""

    raw = body or {}
    return raw.get("birth_month"), raw.get("birth_year")


__all__ = ["SUPPORT_FIELD", "gate", "supports_answer", "MIN_AGE", "RULE_VERSION", "TABLE", "Decision", "decide", "result_for", "stored", "from_body", "MESSAGES", "NEEDED", "UNDER_REASON", "INVALID"]
