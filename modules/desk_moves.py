"""The Desk's "best moves" list: one ranked list across every league, plus which ones were checked off.

FantasyDesk is read-only. A move is advice; "done" only marks it checked here and never touches a league.

Pure module. It takes what GET /v1/leagues-glance already computed per league (the glance record, waiver and trade
tiles, and the Desk extras: this week's matchup and the Dashboard's own lineup row from modules.this_week) and
returns one ordered list. It runs no engine and makes no upstream call, so it adds no cost beyond sorting a few rows.

How it is ranked (clear ordered tiers, no fake precise score)
-------------------------------------------------------------
The three kinds of advice come from three different engines and their numbers do not mean the same thing (a lineup
problem is "a starter scores zero", a waiver add is a value ranking, a trade is a value swap that needs another
manager to say yes). They are never added up or compared as raw numbers. They are put on one scale by how SURE
and how URGENT the advice is, as ordered tiers:

  1. lineup_sure    a starter who is out or on a bye, or an empty starting slot (the rule is certain)
  2. lineup_likely  a starter who is doubtful (he may or may not play)
  3. waiver         the waiver engine's top add (an action you control, but a ranking, not a certainty)
  4. trade          the trade engine's top idea (needs another manager to accept, so the least certain)

So a ruled-out or empty starter always ranks above any trade, and a trade never outranks a sure lineup fix.
Inside a tier the order is decided by, in this order:

  deadline  the soonest known kickoff first; moves with no known deadline come after those with one.
            Only the lineup move has a real deadline in the glance data. Waiver run times and trade deadlines are not
            in it, so they are left out (deadline is None), never guessed.
  stakes    how much the season or this matchup is at stake: a league on the playoff bubble first, then one holding a
            playoff seed, then unknown, then one outside the playoff line; a close projected matchup (the two
            projections within CLOSE_MATCHUP_POINTS) before one that is not.
  certainty (trades only) the trade engine's own confidence label: High, then Medium, then unlabelled, then Low.
  injury    leagues with more injured rostered players first (the glance's own injury count).
  stable    league id, kind, move id, so equal moves never change places between refreshes.

No expected-points or value number is output or compared: the glance carries none for lineup or waiver, and the trade
gain is in trade-value units that do not compare with anything else. Every move states its main ranking reason in
plain words (`rank_reason`) built only from factors that really applied.

Free and Pro
------------
Which kinds a plan may receive is decided in exactly one place: `FREE_MOVE_KINDS` / `PRO_MOVE_KINDS` /
`allowed_kinds`. Today's rule is kept: Free gets lineup moves (its glance already carries the lineup and matchup) and
no waiver or trade advice. Change the founders' decision there only.

Done state
----------
Stored in the account's user_settings JSON under "desk_moves_done" (same place as desk_layout; no migration):
{"version": 1, "items": {move_id: checked_at_epoch_ms}}. See `mark_done` / `done_ids`.

A move id is a hash of the league, the kind and what the advice actually says (the lineup problem and week, the
waiver player, the trade headline and partner), so it stays the same across refreshes while the advice is the same
and changes when the advice changes; a checked-off move then comes back as a new, undone move.
"""

from __future__ import annotations

import hashlib
import re
from datetime import datetime, timedelta, timezone
from typing import Any, Iterable, Mapping

from modules.canonical_recommendation_narrative import complete_sentence_text
from modules.player_names import short_player_name

# --- who gets what (the one place the founders' Free/Pro decision lives) -------------------------------------------
FREE_MOVE_KINDS: frozenset[str] = frozenset({"lineup"})
PRO_MOVE_KINDS: frozenset[str] = frozenset({"lineup", "waiver", "trade"})


def allowed_kinds(is_premium: bool) -> frozenset[str]:
    """The kinds of move this plan may receive."""

    return PRO_MOVE_KINDS if is_premium else FREE_MOVE_KINDS


# --- ranking tiers --------------------------------------------------------------------------------------------------
TIER_ORDER: tuple[str, ...] = ("lineup_sure", "lineup_likely", "waiver", "trade")
_TIER_CERTAINTY = {"lineup_sure": "certain", "lineup_likely": "likely", "waiver": "likely", "trade": "idea"}
_TIER_KIND = {"lineup_sure": "lineup", "lineup_likely": "lineup", "waiver": "waiver", "trade": "trade"}
_ROUTE = {"lineup": "matchup", "waiver": "waivers", "trade": "trade_hub"}
_ACTION = {"lineup": "Fix your lineup", "waiver": "Claim a waiver add", "trade": "Look at a trade"}

CLOSE_MATCHUP_POINTS = 10.0
_SURE_PROBLEMS = {"out", "bye", "empty_slot"}

# Plain-language labels for why a league is missing or partial.
_FAILURE_TEXT = {
    "timed_out": "This league took too long to load.",
    "not_available": "This league is not available to read right now.",
    "not_a_member_of_league": "You are not on a team in this league.",
    "no_sleeper_username_linked": "No Sleeper account is linked for this league.",
    "sleeper_user_not_found": "The linked Sleeper account was not found.",
    "empty_roster": "This roster has no players yet.",
}
_FAILURE_DEFAULT = "This league could not be read right now."

DONE_KEY = "desk_moves_done"
DONE_VERSION = 1
MAX_DONE = 200
_ID_RE = re.compile(r"^m_[0-9a-f]{12}$")
_MAX_FUTURE_MS = 24 * 3600 * 1000  # a timestamp further ahead than this is clock skew or junk


# --- small helpers ---------------------------------------------------------------------------------------------------
def _text(value: object) -> str:
    return " ".join(str(value).split()) if isinstance(value, (str, int)) and not isinstance(value, bool) else ""


def _parse_time(value: object) -> datetime | None:
    if not isinstance(value, str) or not value.strip():
        return None
    try:
        parsed = datetime.fromisoformat(value.strip())
    except ValueError:
        return None
    return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)


def move_id(league_id: str, kind: str, fingerprint: str) -> str:
    digest = hashlib.sha1(f"{league_id}|{kind}|{fingerprint}".encode("utf-8")).hexdigest()
    return f"m_{digest[:12]}"


def _stakes(glance: Mapping[str, Any], desk: Mapping[str, Any]) -> tuple[int, int, str]:
    """(season stakes 0 high..3 low, matchup closeness 0 close / 1 not, plain phrase of what applied or "")."""

    record = glance.get("record") if isinstance(glance.get("record"), Mapping) else {}
    status = _text(record.get("playoff_status")).casefold() if record.get("standings_available") else ""
    if status == "on the bubble":
        season, phrase = 0, "this league is on the playoff bubble"
    elif status.startswith("playoff seed"):
        season, phrase = 1, "you hold a playoff seed in this league"
    elif status.startswith("outside"):
        season, phrase = 3, ""
    else:
        season, phrase = 2, ""
    matchup = desk.get("matchup") if isinstance(desk.get("matchup"), Mapping) else {}
    mine, theirs = matchup.get("projected_points"), matchup.get("opponent_projected_points")
    close = 1
    if isinstance(mine, (int, float)) and isinstance(theirs, (int, float)) and abs(mine - theirs) <= CLOSE_MATCHUP_POINTS:
        close = 0
        phrase = (phrase + " and " if phrase else "") + "this week's matchup projects close"
    return season, close, phrase


def _injury_count(glance: Mapping[str, Any]) -> int:
    news = glance.get("news") if isinstance(glance.get("news"), Mapping) else {}
    count = news.get("injury_count")
    return count if isinstance(count, int) and not isinstance(count, bool) and count > 0 else 0


_CONFIDENCE_RANK = {"high": 0, "medium": 1, "": 2, "low": 3}


def _confidence_key(label: object) -> str:
    text = _text(label).casefold()
    for key in ("high", "medium", "low"):
        if text.startswith(key):
            return key
    return ""


# --- building the candidate moves ---------------------------------------------------------------------------------
def _lineup_candidate(league_id: str, desk: Mapping[str, Any], now: datetime) -> dict[str, Any] | None:
    row = desk.get("lineup_row")
    if not isinstance(row, Mapping) or row.get("tone") != "risk":
        return None
    headline, why = _text(row.get("headline")), complete_sentence_text(row.get("why"))
    if not headline or not why:
        return None
    matchup = desk.get("matchup") if isinstance(desk.get("matchup"), Mapping) else {}
    if matchup.get("status") in ("final", "bye"):
        return None  # nothing left to change this week
    problems = [p for p in (row.get("problems") or []) if isinstance(p, str)]
    sure = (not problems) or any(p in _SURE_PROBLEMS for p in problems)
    # No codes (an older cached row) means the Dashboard's own "risk" verdict with nothing softer to go on: sure.
    deadline = _parse_time(matchup.get("next_kickoff_at"))
    if deadline is not None and deadline <= now:
        deadline = None
    pid, name = _text(row.get("player_id")), short_player_name(row.get("player_name")) if row.get("player_name") else ""
    players = [{"player_id": pid, "name": name}] if pid else []
    week = matchup.get("week")
    return {
        "tier": "lineup_sure" if sure else "lineup_likely",
        "headline": headline,
        "reason": why,
        "players": players,
        "deadline": deadline,
        "fingerprint": f"{week if isinstance(week, int) else ''}|{headline}|{','.join(problems)}|{pid}",
    }


def _waiver_candidate(glance: Mapping[str, Any]) -> dict[str, Any] | None:
    waiver = glance.get("waiver")
    if not isinstance(waiver, Mapping):
        return None
    name, why = short_player_name(waiver.get("name")), complete_sentence_text(waiver.get("reason"))
    if not name or not why:
        return None
    pid = _text(waiver.get("player_id"))
    return {
        "tier": "waiver",
        "headline": f"Top add: {name}",
        "reason": why,
        "players": [{"player_id": pid, "name": name, "team": _text(waiver.get("team")), "position": _text(waiver.get("position"))}],
        "deadline": None,
        "fingerprint": pid or name,
    }


def _trade_candidate(glance: Mapping[str, Any]) -> dict[str, Any] | None:
    trade = glance.get("trade")
    if not isinstance(trade, Mapping):
        return None
    headline = _text(trade.get("headline"))
    if not headline:
        return None
    partner = _text(trade.get("partner_team_name"))
    why = complete_sentence_text(trade.get("reason"))
    if not why:
        # The engine named an idea but gave no reason: say only what is true rather than inventing one.
        why = f"The trade finder's top idea is with {partner}." if partner else "The trade finder's top idea for this league."
    return {
        "tier": "trade",
        "headline": headline,
        "reason": why,
        "players": [],
        "deadline": None,
        "confidence": _confidence_key(trade.get("confidence")),
        "fingerprint": f"{headline}|{partner}",
    }


def _rank_reason(candidate: Mapping[str, Any], season_phrase: str) -> str:
    tier = candidate["tier"]
    lead = {
        "lineup_sure": "A starter who can't play scores zero, and that is certain, so it comes before any waiver or trade",
        "lineup_likely": "A doubtful starter may score zero, so it comes before any waiver or trade",
        "waiver": "A waiver add is an action you control, so it comes before a trade that needs another manager to agree",
        "trade": "A trade needs another manager to agree, so it comes after your lineup and waiver moves",
    }[tier]
    also: list[str] = []
    if candidate.get("deadline") is not None:
        also.append("kickoff is the deadline")
    if season_phrase:
        also.append(season_phrase)
    if tier == "trade" and candidate.get("confidence"):
        also.append(f"the trade finder's confidence is {candidate['confidence']}")
    return lead + ("; also " + " and ".join(also) if also else "") + "."


def _sort_key(item: Mapping[str, Any]) -> tuple:
    deadline = item["deadline"]
    return (
        TIER_ORDER.index(item["tier"]),
        0 if deadline is not None else 1,
        deadline.timestamp() if deadline is not None else 0.0,
        item["season_stakes"],
        item["close"],
        _CONFIDENCE_RANK.get(item.get("confidence", ""), 2) if item["tier"] == "trade" else 0,
        -item["injuries"],
        item["league_id"],
        item["kind"],
        item["id"],
    )


def _missing_entry(league_id: str, league_name: str, code: str, detail: str) -> dict[str, str]:
    return {"league_id": league_id, "league_name": league_name, "reason": code, "detail": detail}


def build_moves(
    results: Iterable[Mapping[str, Any]],
    *,
    now: datetime | None = None,
    is_premium: bool = False,
    in_season: bool | None = None,
    done: Mapping[str, int] | None = None,
    live: bool = False,
) -> dict[str, Any]:
    """The ranked list of moves for the caller's leagues.

    `results` are the per-league rows GET /v1/leagues-glance already builds:
    `{"status": "ok", "league_id", "league_name", "glance", "desk", "external"?}` or
    `{"status": "failed", "league_id", "league_name", "reason"}` (rows with status "skip" are ignored).
    `done` is `done_ids(...)`. `in_season` is the calendar's answer (None when unknown)."""

    now = now or datetime.now(timezone.utc)
    allowed = allowed_kinds(is_premium)
    done = done or {}
    rows = [r for r in results if isinstance(r, Mapping) and r.get("status") != "skip"]
    candidates: list[dict[str, Any]] = []
    missing: list[dict[str, str]] = []
    leagues_read = 0

    for row in rows:
        league_id = _text(row.get("league_id"))
        league_name = _text(row.get("league_name")) or league_id
        if row.get("status") != "ok":
            code = _text(row.get("reason")) or "unavailable"
            missing.append(_missing_entry(league_id, league_name, code, _FAILURE_TEXT.get(code, _FAILURE_DEFAULT)))
            continue
        leagues_read += 1
        glance = row.get("glance") if isinstance(row.get("glance"), Mapping) else {}
        desk = row.get("desk") if isinstance(row.get("desk"), Mapping) else {}
        if row.get("external"):
            missing.append(
                _missing_entry(
                    league_id,
                    league_name,
                    "imported_league",
                    "Only the record and score can be read for this league, so no moves are suggested for it.",
                )
            )
            continue
        has_lineup_data = bool(desk.get("matchup")) or desk.get("lineup_row") is not None
        if in_season is True and "lineup" in allowed and not has_lineup_data:
            missing.append(
                _missing_entry(league_id, league_name, "lineup_unavailable", "This week's lineup could not be read.")
            )
        season, close, phrase = _stakes(glance, desk)
        injuries = _injury_count(glance)
        per_kind = (
            ("lineup", _lineup_candidate(league_id, desk, now) if "lineup" in allowed else None),
            ("waiver", _waiver_candidate(glance) if "waiver" in allowed else None),
            ("trade", _trade_candidate(glance) if "trade" in allowed else None),
        )
        for kind, cand in per_kind:
            if cand is None:
                continue
            cand.update(
                kind=kind,
                league_id=league_id,
                league_name=league_name,
                season_stakes=season,
                close=close,
                injuries=injuries,
                season_phrase=phrase,
            )
            cand["id"] = move_id(league_id, kind, cand["fingerprint"])
            candidates.append(cand)

    candidates.sort(key=_sort_key)

    open_moves: list[dict[str, Any]] = []
    done_moves: list[dict[str, Any]] = []
    for cand in candidates:
        checked_at = done.get(cand["id"])
        deadline = cand["deadline"]
        move = {
            "id": cand["id"],
            "league_id": cand["league_id"],
            "league_name": cand["league_name"],
            "kind": cand["kind"],
            "action": _ACTION[cand["kind"]],
            "headline": cand["headline"],
            "reason": cand["reason"],
            "players": cand["players"],
            "deadline": {"at": deadline.isoformat(timespec="seconds"), "kind": "kickoff"} if deadline else None,
            "route": _ROUTE[cand["kind"]],
            "priority": cand["tier"],
            "certainty": _TIER_CERTAINTY[cand["tier"]],
            "rank_reason": _rank_reason(cand, cand["season_phrase"]),
            "done": checked_at is not None,
            "done_at": checked_at,
        }
        (done_moves if checked_at is not None else open_moves).append(move)
    for index, move in enumerate(open_moves, start=1):
        move["rank"] = index
    for move in done_moves:
        move["rank"] = None

    locked = sorted(PRO_MOVE_KINDS - allowed)
    if not rows:
        state, message = "no_leagues", "Add a league to see your best moves."
    elif leagues_read == 0:
        state, message = "unavailable", "Your leagues could not be read right now. Try again in a minute."
    elif open_moves:
        state, message = "moves", None
    elif done_moves:
        state, message = "all_done", "You have checked off every move for now."
    elif in_season is False:
        state, message = "off_season", "The season is not underway, so there is no lineup to set. New moves show up when it starts."
    else:
        message = "Nothing needs you right now" + (
            " in the leagues we could read." if missing else "."
        )
        if locked:
            message += " Waiver and trade checks are part of Pro."
        state = "all_clear"

    return {
        "state": state,
        "message": message,
        "moves": open_moves + done_moves,
        "open_count": len(open_moves),
        "done_count": len(done_moves),
        "missing_leagues": missing,
        "locked_kinds": locked,
        "live": bool(live),
        "read_only": True,
    }


# --- done state ------------------------------------------------------------------------------------------------------
def week_end_ms(checked_at_ms: int) -> int:
    """When a check-off stops counting: the next Tuesday 12:00 UTC after it was made (the NFL week rolls over then)."""

    at = datetime.fromtimestamp(checked_at_ms / 1000, tz=timezone.utc)
    days = (1 - at.weekday()) % 7
    end = (at + timedelta(days=days)).replace(hour=12, minute=0, second=0, microsecond=0)
    if end <= at:
        end += timedelta(days=7)
    return int(end.timestamp() * 1000)


def _clean_items(stored: Any, now_ms: int) -> dict[str, int]:
    items = stored.get("items") if isinstance(stored, Mapping) else None
    out: dict[str, int] = {}
    if not isinstance(items, Mapping):
        return out
    for key, value in items.items():
        if not isinstance(key, str) or not _ID_RE.match(key):
            continue
        if isinstance(value, bool) or not isinstance(value, (int, float)) or value != value:
            continue
        at = int(value)
        if at <= 0 or at > now_ms + _MAX_FUTURE_MS or week_end_ms(at) <= now_ms:
            continue
        out[key] = at
    if len(out) > MAX_DONE:  # keep the newest
        out = dict(sorted(out.items(), key=lambda kv: kv[1], reverse=True)[:MAX_DONE])
    return out


def done_ids(stored: Any, *, now_ms: int) -> dict[str, int]:
    """Move id -> checked-at (epoch ms) for check-offs that are valid and not expired. Junk is ignored."""

    return _clean_items(stored, now_ms)


def mark_done(stored: Any, move: object, *, done: bool = True, now_ms: int) -> dict[str, Any]:
    """The new value to store after checking (or un-checking) one move.

    Starts from the stored value as just read, changes only this move, and drops expired, malformed and surplus
    entries, so two devices checking different moves keep both (unless their writes interleave within one read-modify-
    write) and checking the same move twice changes nothing. Raises ValueError for an id that is not a move id."""

    if not isinstance(move, str) or not _ID_RE.match(move):
        raise ValueError("not a move id")
    items = _clean_items(stored, now_ms)
    if done:
        items.setdefault(move, now_ms)
    else:
        items.pop(move, None)
    if len(items) > MAX_DONE:
        items = dict(sorted(items.items(), key=lambda kv: kv[1], reverse=True)[:MAX_DONE])
    return {"version": DONE_VERSION, "items": items}
