"""Commissioner tools for a friend league that has started (``/v1/sim/leagues/{id}/commissioner/*``). Behind SIM_FRIEND_SHARED_ENABLED.

The commissioner is the league's host (``sim_leagues.host_user_id``). Every tool is one conditional write, so two devices, a double tap and the
league timer running at the same moment cannot corrupt the league, move a game twice or lose a change:

* clock tools (week length, game time, extend, pause, resume) are conditional on the row's ``host_rev``, on the game they were read for and on
  nobody holding the timer's lease (modules/sim/friend_clock.py). A tool that loses answers ``busy`` and nothing changed.
* a person leaves a seat with one conditional update of their membership row (``status`` was still ``active``); only then is the seat handed to an
  AI GM with a ``seat_set`` event in the league log, which the timer's own event write is gated against (a tick replays if one lands first).
* a replacement takes a seat with ONE insert or update of a membership row; the database allows one ACTIVE holder per seat
  (docs/supabase_sim_commissioner.sql), so two people racing for a seat cannot both get it.
* every tool writes one plain line to the change log (``append_change``, its own ``kind``, ``payload.summary``) that all members can read.

What the engine cannot change after the draft, and so is not a tool here: scoring and lineup settings, the playoff field, the draft order and the
waiver rule are fixed at the draft: they are set in the lobby (modules/sim/friend_league.py) and listed here as locked. Trades between two people
(modules/sim/friend_trades.py) have their own routes; their deadline and review are lobby rules too, and ``not_available`` lists trades only until
``docs/supabase_sim_trades.sql`` is applied.
"""

from __future__ import annotations

import logging
from datetime import datetime, timedelta, timezone
from typing import Any, Mapping

from modules.sim import friend_clock as clock
from modules.sim import friend_league as fl
from modules.sim import friend_rules
from modules.sim import friend_settings as fs
from modules.sim import league_core as core
from modules.sim import real_locks
from modules.sim.game_state import Emitter, ai_runs, clear_seat_prefs, switch_on, untouched
from modules.sim.game_store import GameConflict
from modules.sim.league_store import GONE, LeagueStore, iso, parse_time
from modules.sim.lobby import NAME_MAX, TEAM_NAME_MAX, VISIBILITIES, LobbyStore, new_code, reply
from modules.sim.names import TEAM_NAME_TAKEN, clean_name, name_key

TRIES = 4
EVENT_TRIES = 6
LOBBIES = "sim_lobbies"

MESSAGES = {
    "league_not_found": "That league was not found.",
    "not_host": "Only the commissioner can do that.",
    "not_started": "The league is still drafting. This works once the season starts.",
    "league_complete": "The season is over.",
    "paused": "The league is paused. Resume it first.",
    "not_paused": "The league is not paused.",
    "too_late": "The next game is about to run. Try again after it.",
    "stale": "The league changed since you last looked. Check the new time and try again.",
    "busy": "A game is being played right now. Try again in a minute.",
    "limit_reached": "The next game was already pushed back as far as it can go.",
    "seat_not_found": "There is no one on that team.",
    "cannot_remove_self": "You cannot remove yourself. Hand the commissioner role to someone, or leave the league.",
    "person_in_seat": "A person runs that team. Remove them first.",
    "seat_taken": "Someone else took that seat first.",
    "no_open_seats": "This league has no open teams. Ask the commissioner to open one.",
    "removed_from_league": "You were removed from this league. The commissioner can invite you back.",
    "left_league": "You are not in this league now. An AI GM runs your old team.",
    "left_league_ended": "You are not in this league now. The season is over.",
    "not_active_member": "That person is not an active manager in this league.",
    "cannot_transfer_self": "You are already the commissioner.",
    "commissioner_unavailable": "Commissioner tools are not set up yet.",
    "friend_leagues_unavailable": "Friends leagues are not available.",
    "lobby_not_found": "That league was not found.",
    "lobby_started": "This league has already started.",
    "team_name_taken": TEAM_NAME_TAKEN,
    "nfl_calendar": "This league plays on the NFL calendar: weeks start and settle with the real games, so the commissioner cannot pause it, add time, "
                    "or change the week length or game time. Rename, remove, hand a team to an AI GM and invite back still work.",
}


def say(reason: str, **extra: Any) -> dict[str, Any]:
    return reply(reason, **({"message": MESSAGES[reason]} if reason in MESSAGES else {}), **extra)


def say_gone(member_status: str | None, league: Mapping[str, Any] | None) -> dict[str, Any]:
    """What somebody who is no longer in a league is told: removed, or left. An AI GM runs the old team only while the season is on."""

    if member_status == "removed":
        return say("removed_from_league")
    ended = league is not None and league.get("status") == "complete"
    return reply("left_league", message=MESSAGES["left_league_ended" if ended else "left_league"])


# ------------------------------------------------------------------ shared pieces


def _holder(members: list[Mapping[str, Any]], tid: str) -> Mapping[str, Any] | None:
    return next((m for m in members if str(m.get("tid") or "") == tid and m.get("status", "active") not in GONE), None)


def _team_name(snap: Any, tid: str) -> str:
    return str(snap.team(tid).name)


def _gate(leagues: LeagueStore, league_id: str, user_id: str, *, host: bool = True):
    """(league, members, None) for the commissioner, or (None, None, the reply). A stranger, and a person who left or was removed, get the
    same ``league_not_found`` as for a league that does not exist."""

    league = leagues.get(league_id)
    if league is None or league.get("variant") != "private":
        return None, None, say("league_not_found")
    members = leagues.members([league_id])[league_id]
    me = next((m for m in members if str(m["user_id"]) == user_id and m.get("status", "active") not in GONE), None)
    if me is None:
        return None, None, say("league_not_found")
    if not clock.available(league):
        return None, None, say("commissioner_unavailable")
    if host and str(league.get("host_user_id") or "") != user_id:
        return None, None, say("not_host")
    return league, members, None


def _season_on(league: Mapping[str, Any]) -> dict[str, Any] | None:
    """The reply when the season is not running (still drafting, or over), else None."""

    if league["status"] == "playing":
        return None
    return say("not_started" if league["status"] == "open" else "league_complete")


def _write(leagues: LeagueStore, league: Mapping[str, Any], values: Mapping[str, Any], where: Mapping[str, str] | None = None) -> bool:
    """One conditional write to the league row that also bumps ``host_rev`` (so every other tool that read the old row loses)."""

    return leagues.set_league(str(league["id"]), {**values, "host_rev": clock.rev_of(league) + 1}, where={**clock.rev_where(league), **(where or {})})


def _log(leagues: LeagueStore, league_id: str, kind: str, actor: str | None, summary: str, now: datetime, **payload: Any) -> None:
    fl.append_change(leagues, league_id, kind, actor, {"summary": summary, **payload}, now)


def _fresh(leagues: LeagueStore, league_id: str) -> Mapping[str, Any] | None:
    return leagues.get(league_id)


def _clock_write(leagues: LeagueStore, league: Mapping[str, Any], values: Mapping[str, Any], now: datetime) -> tuple[bool, str]:
    """A clock change: conditional on the revision, on the game being the one read, and on the timer not holding its lease.
    Returns (done, why not): ``busy`` while a game is being played, ``stale`` when the row changed and the caller should read it again."""

    where = {"next_due_at": str(league["next_due_at"]), "status": "playing", "locked_until": f"lt.{iso(now)}"}
    if _write(leagues, league, values, where):
        return True, ""
    fresh = _fresh(leagues, str(league["id"]))
    if fresh is not None and fresh["status"] == "playing" and str(fresh.get("locked_until") or "") >= iso(now):
        return False, "busy"
    return False, "stale"


def _clock_ready(league: Mapping[str, Any]) -> dict[str, Any] | None:
    if (off := _season_on(league)) is not None:
        return off
    if league.get("paused_at"):
        return say("paused")
    if not league.get("next_due_at"):
        return say("busy")
    return None


# ----------------------------------------------------------------------- rename


def rename(leagues: LeagueStore, lobby_backend: Any, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Rename the league (the same name filter a lobby name has). Works in every state, a finished league included."""

    league, _, err = _gate(leagues, league_id, user_id)
    if err:
        return err
    name = clean_name(body.get("name"), NAME_MAX, field="name")
    if not name:
        raise ValueError("name is required.")
    fl.require_log(leagues)
    for _ in range(TRIES):
        league = _fresh(leagues, league_id) or league
        old = str(league["name"])
        if old == name:
            return reply(changed=False, name=name)
        if _write(leagues, league, {"name": name}, {"name": old}):
            if lobby_backend is not None:  # the lobby page shows the lobby's own copy of the name; best effort, the league is the truth
                lobby_backend.update(LOBBIES, filters={"id": league_id}, values={"name": name})
            _log(leagues, league_id, "league_renamed", user_id, f"The commissioner renamed the league from {old} to {name}.", now,
                 changes=[{"field": "name", "label": "League name", "from_text": old, "to_text": name}])
            return reply(changed=True, name=name)
    return say("busy")


# --------------------------------------------------------------------- switches


WHEN = {"ai_takeover": "It counts from the next game that runs.", "best_lineup": "It counts from the next game that runs.",
        "ai_team_trades": "It counts from the next game that runs.", "autosub": "It counts from the next week that runs. Weeks already played stay as they were.",
        "free_pickups": "It counts right away."}


def set_switches(leagues: LeagueStore, lobby_backend: Any, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Turn the league's switches (``ai_takeover``, ``best_lineup``, and in a real league ``free_pickups``) on or off after the start. Only what is sent
    changes. Each change is one ``league_switch`` event in the league log, which is what every later decision reads, so a game already played never
    changes and a replay gives the same league. The change counts from the next game that runs (free pickups: right away), and says so in the change log."""

    asked = {k: body[k] for k in friend_rules.SWITCHES if k in body}
    if not asked:
        raise ValueError("Send at least one of: " + ", ".join(friend_rules.SWITCHES) + ".")
    league, _, err = _gate(leagues, league_id, user_id)
    if err:
        return err
    if (off := _season_on(league)) is not None:
        return off
    real = real_locks.is_real(league)
    want = {k: friend_rules.parse_switch(k, v, real=real) for k, v in asked.items()}
    fl.require_log(leagues)
    snap = core.get_snapshot(leagues, league_id)
    changed: dict[str, tuple[bool, bool]] = {}
    for _ in range(EVENT_TRIES):
        state = leagues.load_state(league_id, snap)
        changed = {k: (switch_on(state, k, snap), v) for k, v in want.items() if switch_on(state, k, snap) != v}
        if not changed:
            break
        em = Emitter(state, snap)
        for k, (_, v) in changed.items():
            em.emit(state.week, "commissioner", "league_switch", key=k, value=v)
        try:
            leagues.append_events(league_id, em.events)
            break
        except GameConflict:
            changed = {}
            continue
    else:
        return say("busy")
    state = leagues.load_state(league_id, snap)
    current = {k: switch_on(state, k, snap) for k in friend_rules.SWITCHES}
    if changed:
        _store_switches(leagues, lobby_backend, league_id, current)
        if "ai_takeover" in changed and not changed["ai_takeover"][1]:  # now off: every team an AI GM was running for a person who is gone is an open team
            held = {str(m["tid"]) for m in leagues.members([league_id])[league_id] if m.get("tid") and m.get("status", "active") not in GONE}
            for tid, seat in sorted(state.seats.items()):
                if tid not in held and untouched(state, tid):
                    _set_open(leagues, league_id, tid, add=True)
        for k, (old, new) in changed.items():
            label = friend_rules.switch_label(k)
            _log(leagues, league_id, "switch_changed", user_id,
                 f"The commissioner turned {label} {'on' if new else 'off'}. {WHEN[k]}", now,
                 changes=[{"field": k, "label": label, "from_text": friend_rules.switch_text(k, old), "to_text": friend_rules.switch_text(k, new)}])
    return reply(changed=bool(changed), switches={k: v for k, v in current.items() if (real or k not in friend_rules.REAL_ONLY_SWITCHES) and not (real and k in friend_rules.NOT_REAL_SWITCHES)},
                 takes_effect={k: WHEN[k] for k in changed})


def _store_switches(leagues: LeagueStore, lobby_backend: Any, league_id: str, current: Mapping[str, bool]) -> None:
    """Keep the rows' copy of the rules in step with the log (the log is the truth; the rows are what a lobby page and a preview read)."""

    def merged(rules: Mapping[str, Any] | None, row: Mapping[str, Any]) -> dict[str, Any]:
        out = {k: v for k, v in (rules or {}).items() if k not in friend_rules.SWITCHES}
        out.update({k: on for k, on in current.items() if on != friend_rules.switch_default(row, k)})  # only what differs from the default: OFF, or autosub ON in a league that never had it
        return out

    for _ in range(TRIES):
        league = _fresh(leagues, league_id)
        if league is None:
            return
        if _write(leagues, league, {"rules": merged(league.get("rules"), league)}):
            break
    if lobby_backend is not None:
        rows, err = lobby_backend.select(LOBBIES, filters={"id": league_id})
        if not err and rows:
            lobby_backend.update(LOBBIES, filters={"id": league_id}, values={"rules": merged(rows[0].get("rules"), rows[0])})


# ------------------------------------------------------------------------ clock


def _week_text(hours: int) -> str:
    return f"{hours} hours ({fs.WEEK_LABELS.get(hours, 'Custom')})"


def week_length(leagues: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Change the week length (24, 48 or 72 hours). It applies from the next game that is not already inside its cutoff, and a game never
    moves earlier than members were told without 24 hours' notice (``friend_clock.plan_week_length``)."""

    hours = body.get("week_hours")
    if isinstance(hours, bool) or hours not in fs.WEEK_HOURS:
        raise ValueError("week_hours must be 24, 48 or 72.")
    league, _, err = _gate(leagues, league_id, user_id)
    if err:
        return err
    if real_locks.is_real(league):
        return say("nfl_calendar")
    fl.require_log(leagues)
    for _ in range(TRIES):
        league = _fresh(leagues, league_id) or league
        if (off := _clock_ready(league)) is not None:
            return off
        old = int(league["cadence_hours"])
        if hours == old:
            return reply(changed=False, next_due_at=league["next_due_at"])
        due, note = clock.plan_week_length(league, hours, now)
        values: dict[str, Any] = {"cadence_hours": hours}
        if iso(due) != league["next_due_at"]:
            values["next_due_at"] = iso(due)
        done, why = _clock_write(leagues, league, values, now)
        if done:
            _log(leagues, league_id, "week_length_changed", user_id,
                 f"The commissioner changed the week length from {_week_text(old)} to {_week_text(hours)}." + (f" {note}" if note else ""), now,
                 changes=[{"field": "week_hours", "label": "Week length", "from_text": _week_text(old), "to_text": _week_text(hours)}],
                 next_due_at=iso(due))
            return reply(changed=True, week_hours=hours, next_due_at=iso(due), moved=iso(due) != league["next_due_at"], note=note)
        if why == "busy":
            return say("busy")
    return say("busy")


def game_time(leagues: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Change the time of day (on the hour in UTC, as the person's own picker sends it) games run. Same promises as the week length.

    An optional ``time_zone`` (an IANA name such as ``America/New_York``) makes it a wall-clock time in that zone from now on, so it stays the
    same time of day across daylight saving. No zone, or a name that is not one, keeps the league on UTC exactly as before."""

    hour = body.get("game_hour")
    if isinstance(hour, bool) or not isinstance(hour, int) or hour not in clock.GAME_HOURS:
        raise ValueError("game_hour must be a whole hour from 0 to 23 (UTC).")
    hhmm = f"{hour:02d}:00"
    zone = clock.zone_info(body.get("time_zone"))
    local = clock.local_from_utc_hour(hour, zone, now) if zone is not None else None
    league, _, err = _gate(leagues, league_id, user_id)
    if err:
        return err
    if real_locks.is_real(league):
        return say("nfl_calendar")
    fl.require_log(leagues)
    for _ in range(TRIES):
        league = _fresh(leagues, league_id) or league
        if (off := _clock_ready(league)) is not None:
            return off
        old = clock.game_time(league, now)
        current = clock.zoned_clock(league)
        if zone is not None:
            unchanged = current is not None and current[0].key == zone.key and current[1] == local
        else:
            unchanged = current is None and hhmm == old
        if unchanged:
            return reply(changed=False, next_due_at=league["next_due_at"])
        due, note = clock.plan_game_time(league, hhmm, now, zone, local)
        settings = {k: v for k, v in (league.get("settings") or {}).items() if k != "game_clock"}
        if zone is not None:
            settings["game_clock"] = {"tz": zone.key, "local": local}
        values: dict[str, Any] = {"game_time": hhmm, "settings": settings}
        if iso(due) != league["next_due_at"]:
            values["next_due_at"] = iso(due)
        done, why = _clock_write(leagues, league, values, now)
        if done:
            _log(leagues, league_id, "game_time_changed", user_id,  # the UTC form is what the apps rewrite into the reader's own zone
                 f"The commissioner moved game time from {old} to {hhmm} UTC." + (f" {note}" if note else ""), now,
                 changes=[{"field": "game_time", "label": "Game time", "from_text": f"{old} UTC", "to_text": f"{hhmm} UTC"}], next_due_at=iso(due))
            return reply(changed=True, game_time_utc=hhmm, next_due_at=iso(due), moved=iso(due) != league["next_due_at"], note=note)
        if why == "busy":
            return say("busy")
    return say("busy")


def extend(leagues: LeagueStore, league_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Give everyone more time: push the next game back 24 or 48 hours (48 in total for one game). Never inside the cutoff."""

    hours = body.get("hours")
    if isinstance(hours, bool) or hours not in clock.EXTEND_CHOICES:
        raise ValueError("hours must be 24 or 48.")
    expected = body.get("expected_next_due_at")
    if not isinstance(expected, str) or not expected:
        raise ValueError("expected_next_due_at is required: the next game time you are looking at. A second tap, or a second device, then cannot push the game twice.")
    league, _, err = _gate(leagues, league_id, user_id)
    if err:
        return err
    if real_locks.is_real(league):
        return say("nfl_calendar")
    fl.require_log(leagues)
    for _ in range(TRIES):
        league = _fresh(leagues, league_id) or league
        if (off := _clock_ready(league)) is not None:
            return off
        if str(league["next_due_at"]) != expected:
            return say("stale", next_due_at=league["next_due_at"])
        due = parse_time(league["next_due_at"])
        if now >= due - clock.core_cutoff():
            return say("too_late")
        used = int(league.get("extended_hours") or 0)
        if used + hours > clock.EXTEND_MAX_HOURS:
            return say("limit_reached", extended_hours=used)
        new = due + timedelta(hours=hours)
        done, why = _clock_write(leagues, league, {"next_due_at": iso(new), "extended_hours": used + hours}, now)
        if done:
            _log(leagues, league_id, "game_pushed_back", user_id, f"The commissioner gave everyone {hours} more hours before the next game.", now,
                 hours=hours, next_due_at=iso(new))
            return reply(changed=True, next_due_at=iso(new), extended_hours=used + hours)
        if why == "busy":
            return say("busy")
    return say("busy")


def pause(leagues: LeagueStore, league_id: str, user_id: str, now: datetime) -> dict[str, Any]:
    """Freeze the clock exactly where it is: the time left until the next game is stored and the game no longer has a time. It resumes
    on its own after ``PAUSE_MAX_HOURS``. Refused while a game is being played (the timer holds the league)."""

    league, _, err = _gate(leagues, league_id, user_id)
    if err:
        return err
    if real_locks.is_real(league):
        return say("nfl_calendar")
    fl.require_log(leagues)
    for _ in range(TRIES):
        league = _fresh(leagues, league_id) or league
        if (off := _season_on(league)) is not None:
            return off
        if league.get("paused_at"):
            return reply(changed=False, paused=True, paused_at=league["paused_at"])
        if not league.get("next_due_at"):
            return say("busy")
        if clock.pause_left_s(league) <= 0:  # the season's pause budget is spent (checked again by the write below through host_rev)
            return reply("limit_reached", message=PAUSE_SPENT, days_left=0)
        left = max(0, int((parse_time(league["next_due_at"]) - now).total_seconds()))
        done, why = _clock_write(leagues, league, {"paused_at": iso(now), "pause_remaining_s": left, "next_due_at": None}, now)
        if done:
            cap = clock.pause_cap_s(league)
            _log(leagues, league_id, "league_paused", user_id, f"The commissioner paused the league. It starts again by itself after {_span(cap)}.", now,
                 remaining_s=left)
            return reply(changed=True, paused=True, paused_at=iso(now), resumes_by=clock.pause_ends_by({**league, "paused_at": iso(now)}),
                         days_left=round((clock.pause_left_s(league)) / 86400, 1))
        if why == "busy":
            return say("busy")
    return say("busy")


def resume_league(leagues: LeagueStore, league: Mapping[str, Any], user_id: str | None, now: datetime, *, reason: str = "") -> dict[str, Any]:
    """Start the clock again with exactly the time that was left. Used by the host and, with ``user_id`` None, by the timer after the maximum."""

    lid = str(league["id"])
    for _ in range(TRIES):
        league = _fresh(leagues, lid) or league
        if (off := _season_on(league)) is not None:
            return off
        if not league.get("paused_at"):
            return say("not_paused")
        due = now + timedelta(seconds=clock.pause_remaining(league))
        spent = min(max(0, int((now - parse_time(league["paused_at"])).total_seconds())), clock.pause_cap_s(league))  # counts against the season's budget
        if _write(leagues, league, {"paused_at": None, "pause_remaining_s": None, "next_due_at": iso(due), "pause_used_s": clock.pause_used(league) + spent},
                  {"paused_at": str(league["paused_at"])}):
            text = (f"The pause ended by itself after {_span(clock.pause_cap_s(league))}." if reason == "pause_limit" else "The commissioner started the league again.")
            _log(leagues, lid, "league_resumed", user_id, text, now, reason=reason or "commissioner", next_due_at=iso(due))
            return reply(changed=True, paused=False, next_due_at=iso(due))
    return say("busy")


def resume(leagues: LeagueStore, league_id: str, user_id: str, now: datetime) -> dict[str, Any]:
    league, _, err = _gate(leagues, league_id, user_id)
    if err:
        return err
    fl.require_log(leagues)
    return resume_league(leagues, league, user_id, now)


# ---------------------------------------------------------------------- members


def _autopilot(leagues: LeagueStore, league_id: str, tid: str, *, explicit: bool = False) -> bool:
    """An AI GM takes the seat (a ``seat_set`` event). The timer's event write is gated on the log's next number, so a week that is being
    played replays if this lands first, and plays on the old seat if it lands second: the log decides, never the clock.

    While "AI GM takes over" is OFF nobody moves a seat whose person left (it stays as it is), unless the commissioner ``explicit``ly hands it to an
    AI GM: then the event says so (``hand``) and that AI GM runs it whatever the switch says."""

    snap = core.get_snapshot(leagues, league_id)
    for _ in range(EVENT_TRIES):
        state = leagues.load_state(league_id, snap)
        seat = state.seats.get(tid)
        hand = explicit and not switch_on(state, "ai_takeover")
        if seat is None or (seat["mode"] == "autopilot" and not (hand and not seat.get("hand")) and not seat.get("prefs")):
            return True
        em = Emitter(state, snap)
        clear_seat_prefs(em, state, tid)  # the person's own choices end with their seat: an AI GM may run it as the league's switches say
        if not (seat["mode"] == "autopilot" and not (hand and not seat.get("hand"))):
            em.emit(state.week, "engine", "seat_set", tid=tid, mode="autopilot", **({"hand": True} if hand else {}))
        try:
            leagues.append_events(league_id, em.events)
            return True
        except GameConflict:
            continue
    return False


def keep_open_if_untouched(leagues: LeagueStore, league_id: str, tid: str) -> bool:
    """A seat whose person is gone and that no AI GM runs (the switch is off) is an open team: a new manager can take it as it stands. True when it is."""

    snap = core.get_snapshot(leagues, league_id)
    if not untouched(leagues.load_state(league_id, snap), tid):
        return False
    _set_open(leagues, league_id, tid, add=True)
    return True


def _human(leagues: LeagueStore, league_id: str, tid: str) -> bool:
    """A person takes the team as it stands: ``seat_join`` for a team no person ever ran, then ``seat_set human`` (this week counts as here)."""

    snap = core.get_snapshot(leagues, league_id)
    for _ in range(EVENT_TRIES):
        state = leagues.load_state(league_id, snap)
        em = Emitter(state, snap)
        if tid not in state.seats:
            em.emit(state.week, tid, "seat_join", tid=tid)
        clear_seat_prefs(em, state, tid)  # a new manager starts from the defaults
        em.emit(state.week, tid, "seat_set", tid=tid, mode="human")
        try:
            leagues.append_events(league_id, em.events)
            return True
        except GameConflict:
            continue
    return False


def _name_for(member: Mapping[str, Any]) -> str:
    return "A manager" if member.get("name_review") == "hidden" else str(member["team_name"])


def release_member(leagues: LeagueStore, league_id: str, user_id: str, tid: str, now: datetime, *, bar: bool) -> dict[str, Any]:
    """Take a person off their team; an AI GM runs it from the next game. ``bar`` (remove): they cannot come back to an open seat unless the
    commissioner invites them again. Without it (hand the seat to an AI GM): they are simply out, and may take an open seat later."""

    league, members, err = _gate(leagues, league_id, user_id)
    if err:
        return err
    if (off := _season_on(league)) is not None:
        return off
    target = _holder(members, str(tid))
    if target is None:
        return say("seat_not_found")
    if str(target["user_id"]) == user_id:
        return say("cannot_remove_self")
    fl.require_log(leagues)
    # The membership first: from here the person's own commands answer "not found", so nothing of theirs can land after the AI GM takes over.
    if not leagues.set_member_if(league_id, str(target["user_id"]), {"status": "active"}, {"status": "removed" if bar else "left"}):
        return say("seat_not_found")
    _autopilot(leagues, league_id, str(tid), explicit=not bar)
    held = keep_open_if_untouched(leagues, league_id, str(tid))
    if held:
        text = "The commissioner removed the manager of {team}. The team stays as it is and is open for a new manager, until the commissioner hands it to an AI GM."
    else:
        text = "The commissioner removed the manager of {team}. An AI GM runs it now." if bar else "The commissioner handed {team} to an AI GM."
    _log(leagues, league_id, "member_removed" if bar else "seat_to_ai", user_id, text, now, tid=str(tid), team_name=_name_for(target))
    return reply(team_id=str(tid), barred=bar, untouched=held)


def _open_list(league: Mapping[str, Any]) -> list[str]:
    return [str(t) for t in (league.get("open_seats") or [])]


def _set_open(leagues: LeagueStore, league_id: str, tid: str, *, add: bool) -> bool | None:
    """Add or drop ``tid`` in the league's open seats. True when this call changed the list, False when it was already so, None when the
    league kept changing under us."""

    for _ in range(TRIES):
        league = _fresh(leagues, league_id)
        if league is None:
            return None
        cur = _open_list(league)
        if (tid in cur) == add:
            return False
        new = sorted(set(cur) | {tid}, key=lambda t: (len(t), t)) if add else [t for t in cur if t != tid]
        if _write(leagues, league, {"open_seats": new}):
            return True
    return None


def open_seat(leagues: LeagueStore, league_id: str, user_id: str, tid: str, now: datetime) -> dict[str, Any]:
    """Open a seat an AI GM runs, so a new person can join with the league's code and take the team over as it stands."""

    league, members, err = _gate(leagues, league_id, user_id)
    if err:
        return err
    if (off := _season_on(league)) is not None:
        return off
    snap = core.get_snapshot(leagues, league_id)
    if str(tid) not in snap.tids:
        return say("seat_not_found")
    if _holder(members, str(tid)) is not None:
        return say("person_in_seat")
    fl.require_log(leagues)
    changed = _set_open(leagues, league_id, str(tid), add=True)
    if changed is None:
        return say("busy")
    if _holder(leagues.members([league_id])[league_id], str(tid)) is not None:  # somebody took the seat while it was being opened: it is theirs
        _set_open(leagues, league_id, str(tid), add=False)
        return say("seat_taken")
    if changed:
        _log(leagues, league_id, "seat_opened", user_id, "The commissioner opened {team} for a new manager.", now, tid=str(tid), team_name=_team_name(snap, str(tid)))
    return reply(changed=bool(changed), team_id=str(tid))


def close_seat(leagues: LeagueStore, league_id: str, user_id: str, tid: str, now: datetime) -> dict[str, Any]:
    """Close an open seat: an AI GM keeps the team. For a team nobody runs because "AI GM takes over" is off, this is how the commissioner hands it to an AI GM."""

    league, _, err = _gate(leagues, league_id, user_id)
    if err:
        return err
    if (off := _season_on(league)) is not None:
        return off
    snap = core.get_snapshot(leagues, league_id)
    if str(tid) not in snap.tids:
        return say("seat_not_found")
    fl.require_log(leagues)
    changed = _set_open(leagues, league_id, str(tid), add=False)
    if changed is None:
        return say("busy")
    if untouched(leagues.load_state(league_id, snap), str(tid), league_only=True):
        _autopilot(leagues, league_id, str(tid), explicit=True)
        changed = True
    if changed:
        _log(leagues, league_id, "seat_closed", user_id, "The commissioner closed {team}. An AI GM keeps it.", now, tid=str(tid), team_name=_team_name(snap, str(tid)))
    return reply(changed=bool(changed), team_id=str(tid))


def invite_back(leagues: LeagueStore, league_id: str, user_id: str, tid: str, now: datetime) -> dict[str, Any]:
    """Let the person who was removed from this team (and has not been replaced) take an open seat again, and open the seat."""

    league, members, err = _gate(leagues, league_id, user_id)
    if err:
        return err
    if (off := _season_on(league)) is not None:
        return off
    gone = next((m for m in members if str(m.get("tid") or "") == str(tid) and m.get("status") == "removed"), None)
    if gone is None or _holder(members, str(tid)) is not None:
        return say("seat_not_found")
    fl.require_log(leagues)
    leagues.set_member_if(league_id, str(gone["user_id"]), {"status": "removed"}, {"status": "left"})
    if _set_open(leagues, league_id, str(tid), add=True) is None:
        return say("busy")
    snap = core.get_snapshot(leagues, league_id)
    _log(leagues, league_id, "member_invited_back", user_id, "The commissioner invited the old manager of {team} back and opened the seat.", now,
         tid=str(tid), team_name=_team_name(snap, str(tid)))
    return reply(team_id=str(tid))


def open_seat_count(leagues: LeagueStore, row: Mapping[str, Any]) -> int:
    """How many seats a person with the code could take right now in this started league (0 when it is not playing)."""

    league = leagues.get(str(row["id"]))
    if league is None or not clock.available(league) or league["status"] != "playing":
        return 0
    members = leagues.members([str(row["id"])])[str(row["id"])]
    return len([t for t in _open_list(league) if _holder(members, t) is None])


def take_open_seat(leagues: LeagueStore, row: Mapping[str, Any], user_id: str, body: Mapping[str, Any] | None, now: datetime) -> dict[str, Any]:
    """A new person joins a started friend league with its code: they take an open seat over as it stands (the roster, the record, the name).
    ``seat`` (a team id) picks one when several are open, else the lowest. One insert or update decides who gets a seat. Repeating the call
    for the same person is harmless."""

    lid = str(row["id"])
    league = leagues.get(lid)
    if league is None or not clock.available(league) or league["status"] != "playing":
        return reply("lobby_started")  # not drafted yet, or over, or the tools are not set up: a seat cannot be taken
    members = leagues.members([lid])[lid]
    mine = next((m for m in members if str(m["user_id"]) == user_id), None)
    if mine is not None and mine.get("status", "active") not in GONE:
        return reply("already_joined")
    if mine is not None and mine.get("status") == "removed":
        return say("removed_from_league")
    snap = core.get_snapshot(leagues, lid)
    open_now = [t for t in _open_list(league) if t in snap.tids and _holder(members, t) is None]
    if not open_now:
        return say("no_open_seats")
    wanted = (body or {}).get("seat")
    if wanted is not None and str(wanted) not in open_now:
        return say("seat_taken")
    tid = str(wanted) if wanted is not None else sorted(open_now, key=lambda t: (len(t), t))[0]
    fl.require_log(leagues)
    team = _team_name(snap, tid)
    joined = str(mine["joined_at"]) if mine else iso(now)
    if mine is None:
        won = leagues.add_member({"league_id": lid, "user_id": user_id, "team_name": team, "tid": tid, "status": "active", "draft_queue": [],
                                  "name_review": "none", "joined_at": joined})
    else:  # somebody who left comes back to a seat: one conditional update of their own row
        won = leagues.set_member_if(lid, user_id, {"status": "left"}, {"status": "active", "tid": tid, "team_name": team, "name_review": "none"})
    if not won:
        return say("seat_taken")
    for old in leagues.members([lid])[lid]:  # people who used to run this team no longer own its number
        if str(old["user_id"]) != user_id and str(old.get("tid") or "") == tid and old.get("status") in GONE:
            leagues.set_member(lid, str(old["user_id"]), {"tid": None})
    _human(leagues, lid, tid)
    _set_open(leagues, lid, tid, add=False)
    _log(leagues, lid, "seat_filled", user_id, "A new manager took over {team}.", now, tid=tid, team_name=team)
    try:
        from modules.sim import league_alerts  # SIM_ALERTS_ENABLED: tell the commissioner (after the write, never raises)

        if league_alerts.enabled():
            league_alerts.after_seat_taken(leagues, league, user_id, tid, team, now)
    except Exception:  # noqa: BLE001 - a seat is never undone by an alert
        logging.getLogger(__name__).exception("seat alert failed")
    return reply(team_id=tid)


# --------------------------------------------------------------------- transfer


def transfer(leagues: LeagueStore, league_id: str, user_id: str, tid: str, now: datetime) -> dict[str, Any]:
    """Hand the commissioner role to an active manager. One update conditional on the host still being the caller, so a host who leaves
    at the same moment, or two transfers, cannot both win."""

    league, members, err = _gate(leagues, league_id, user_id)
    if err:
        return err
    target = _holder(members, str(tid))
    if target is None:
        return say("not_active_member")
    if str(target["user_id"]) == user_id:
        return say("cannot_transfer_self")
    fl.require_log(leagues)
    if not _write(leagues, league, {"host_user_id": str(target["user_id"])}, {"host_user_id": user_id}):
        league = _fresh(leagues, league_id)
        if league is None or str(league.get("host_user_id") or "") != user_id:
            return say("not_host")
        return say("busy")
    fl.append_change(leagues, league_id, "host_changed", user_id, {"from_user": user_id, "to_user": str(target["user_id"]), "reason": "transferred"}, now)
    new = fl.settle_host(leagues, _fresh(leagues, league_id) or league, now)  # the new host left in the meantime: the role goes on to the longest-standing member
    return reply(team_id=str(tid), is_host=new == user_id)


# ------------------------------------------------------------------------ views


def seats(league: Mapping[str, Any], members: list[Mapping[str, Any]], viewer: str, snap: Any, state: Any, names: Mapping[str, str]) -> list[dict[str, Any]]:
    """Every team in the league and who runs it: a ``person`` (``you`` for the viewer), an ``ai`` GM, or an ``open`` seat. Team ids and names
    only, never an account."""

    host = str(league.get("host_user_id") or "")
    opened = set(_open_list(league))
    out = []
    for tid in snap.tids:
        holder = _holder(members, tid)
        seat = state.seats.get(tid)
        kind = "person" if holder is not None else "open" if tid in opened else "ai"
        idle = untouched(state, tid, league_only=True)  # (a person's own cover choice is theirs alone, never listed) nobody moves this team ("AI GM takes over" is off and its person is away or gone)
        out.append({"team_id": tid, "team_name": names.get(tid, _team_name(snap, tid)), "state": kind,
                    "is_you": bool(holder and str(holder["user_id"]) == viewer), "is_host": bool(holder and str(holder["user_id"]) == host),
                    "ai_running": not idle if kind != "person" else ai_runs(state, tid, league_only=True), "untouched": idle})
    return out


def _tool(available: bool, reason: str = "", message: str | None = None, **extra: Any) -> dict[str, Any]:
    return {"available": available, "reason": "" if available else reason,
            "message": "" if available else (message if message is not None else MESSAGES.get(reason, "")), **extra}


def _span(seconds: int) -> str:
    """A length of pause in plain words: whole days when it is, else hours (rounded up)."""

    return f"{seconds // 86400} days" if seconds % 86400 == 0 else f"{-(-seconds // 3600)} hours"


PAUSE_SPENT = "This league has used all of its pause time for the season."


def tools(league: Mapping[str, Any], members: list[Mapping[str, Any]], viewer: str, rows: list[dict[str, Any]], now: datetime) -> dict[str, Any]:
    """What the commissioner can do right now, and for each thing that is not possible, the reason and a plain message. Values and choices ride along."""

    status = league["status"]
    why = "" if status == "playing" else "not_started" if status == "open" else "league_complete"
    paused = bool(league.get("paused_at"))
    due = parse_time(league["next_due_at"]) if league.get("next_due_at") else None
    running = due is not None and str(league.get("locked_until") or "") >= iso(now)
    clock_why = why or ("paused" if paused else "busy" if running or due is None else "")
    inside = due is not None and now >= due - clock.core_cutoff()
    used = int(league.get("extended_hours") or 0)
    people = [r for r in rows if r["state"] == "person" and not r["is_you"]]
    ai = [r for r in rows if r["state"] == "ai"]
    gone = [m for m in members if m.get("status") == "removed" and m.get("tid")]
    held = {str(m["tid"]) for m in members if m.get("tid") and m.get("status", "active") not in GONE}
    cur = int(league["cadence_hours"])
    t = {
        "rename": _tool(True, current=str(league["name"]), max_length=NAME_MAX),
        "week_length": _tool(not clock_why, clock_why, current=cur, choices=[{"hours": h, "label": fs.WEEK_LABELS[h]} for h in fs.WEEK_HOURS]),
        "game_time": _tool(not clock_why, clock_why, current=clock.game_time(league, now), unit="UTC", choices=[f"{h:02d}:00" for h in clock.GAME_HOURS]),
        "extend": _tool(not clock_why and not inside and used < clock.EXTEND_MAX_HOURS, clock_why or ("too_late" if inside else "limit_reached"),
                        choices=[h for h in clock.EXTEND_CHOICES if used + h <= clock.EXTEND_MAX_HOURS], extended_hours=used),
        "pause": _tool(not why and not paused and not running and due is not None and clock.pause_left_s(league) > 0,
                       why or ("paused" if paused else "busy" if running or due is None else "limit_reached"),
                       message=PAUSE_SPENT if not why and not paused and clock.pause_left_s(league) <= 0 else None,
                       days_left=round(clock.pause_left_s(league) / 86400, 1), longest_days=round(clock.pause_cap_s(league) / 86400, 1)),
        "resume": _tool(not why and paused, why or "not_paused"),
        "remove_member": _tool(not why and bool(people), why or "seat_not_found", teams=[r["team_id"] for r in people]),
        "hand_to_ai": _tool(not why and bool(people), why or "seat_not_found", teams=[r["team_id"] for r in people]),
        "open_seat": _tool(not why and bool(ai), why or "seat_not_found", teams=[r["team_id"] for r in ai]),
        "close_seat": _tool(not why and any(r["state"] == "open" for r in rows), why or "seat_not_found", teams=[r["team_id"] for r in rows if r["state"] == "open"]),
        "invite_back": _tool(not why and any(str(m["tid"]) not in held for m in gone), why or "seat_not_found",
                             teams=sorted({str(m["tid"]) for m in gone if str(m["tid"]) not in held})),
        "transfer": _tool(not why and bool(people), why or "not_active_member", teams=[r["team_id"] for r in people]),
        "rules": _tool(not why, why, keys=[k for k in friend_rules.SWITCHES if (real_locks.is_real(league) or k not in friend_rules.REAL_ONLY_SWITCHES) and not (real_locks.is_real(league) and k in friend_rules.NOT_REAL_SWITCHES)]),
    }
    t["rename"]["available"] = True
    if real_locks.is_real(league):  # the NFL calendar owns time: these four make no sense, and the answer says so
        for name in ("pause", "resume", "extend", "week_length", "game_time"):
            t[name] = _tool(False, "nfl_calendar")
    return t


LOCKED = {
    "scoring_and_lineup": {"locked": True, "reason": "locked_at_draft", "message": "Scoring and lineup settings were fixed at the draft and never change."},
    "playoff_teams": {"locked": True, "reason": "locked_at_draft", "message": "The playoff field was fixed at the draft. The schedule and bracket are built from it."},
    "draft_order": {"locked": True, "reason": "locked_at_draft", "message": "The draft has been played."},
}
NOT_AVAILABLE = {
    "trades": {"available": False, "reason": "not_available",
               "message": "Trades between people are not open yet, so there is no trade deadline or trade approval to set. Trades with AI GMs follow the league's fixed deadline."},
}


def block(league: Mapping[str, Any], members: list[Mapping[str, Any]], viewer: str, snap: Any, state: Any, names: Mapping[str, str], now: datetime,
          *, trades_on: bool = False) -> dict[str, Any]:
    """The ``friend`` block's part for the commissioner tools: seats, clock, pause and (for the commissioner only) which tools work now.
    ``trades_on`` (the trades table exists, docs/supabase_sim_trades.sql) takes trades off the list of things the engine cannot do."""

    rows = seats(league, members, viewer, snap, state, names)
    host = str(league.get("host_user_id") or "") == viewer
    paused = bool(league.get("paused_at"))
    return {
        "is_commissioner": host, "available": clock.available(league),
        "seats": rows,
        "switches": friend_rules.switch_view(league, editable=host and league["status"] == "playing", current={k: switch_on(state, k, snap) for k in friend_rules.SWITCHES}),
        "clock": {"week_hours": int(league["cadence_hours"]), "week_label": fs.WEEK_LABELS.get(int(league["cadence_hours"]), ""),
                  "game_time_utc": clock.game_time(league, now), "next_due_at": league.get("next_due_at"), "extended_hours": int(league.get("extended_hours") or 0)},
        "pause": {"paused": paused, "since": league.get("paused_at"), "resumes_by": clock.pause_ends_by(league),
                  "max_hours": clock.PAUSE_MAX_HOURS, "budget_hours": clock.PAUSE_BUDGET_HOURS,
                  "days_left": round(clock.pause_left_s(league) / 86400, 1), "remaining_seconds": clock.pause_remaining(league) if paused else None},
        "tools": tools(league, members, viewer, rows, now) if host and clock.available(league) else None,
        **({"real": {"calendar": "nfl", "tools_that_apply": [n for n in real_locks.TOOLS_THAT_APPLY], "tools_that_do_not": list(real_locks.TOOLS_THAT_DO_NOT),
                     "message": MESSAGES["nfl_calendar"]}} if real_locks.is_real(league) else {}),
        "locked": LOCKED, "not_available": {k: v for k, v in NOT_AVAILABLE.items() if not (trades_on and k == "trades")},
    }


# ------------------------------------------------------------ a lobby that has not started
#
# The same commissioner, the same tools and the same words, before the first game: rename the league, make a new code, switch invite and public,
# remove a person, hand the role over, invite a removed person back. A lobby has no league row yet, so each tool is one conditional write of the
# LOBBY row (``LobbyStore.update_settings``: it holds only while the lobby has not started and nobody changed it since it was read), and the
# change log is the lobby's own (its id is the league's id). What a lobby needs to remember that has no column of its own (who was removed, as an opaque ref and never an account id) lives in
# the lobby's existing ``rules`` JSON under ``LOBBY_KEY``; friend_rules never reads it and the start does not copy it.

LOBBY_KEY = "lobby"


def lobby_extra(row: Mapping[str, Any]) -> dict[str, Any]:
    raw = (row.get("rules") or {}).get(LOBBY_KEY)
    return dict(raw) if isinstance(raw, Mapping) else {}


def lobby_removed(row: Mapping[str, Any], user_id: str) -> bool:
    """True when the commissioner removed this person from the lobby (they cannot join again with the code until invited back)."""

    ref = friend_rules.member_ref(str(row["id"]), user_id)
    return any(str(r.get("ref")) == ref for r in lobby_extra(row).get("removed") or [])


def _lobby_gate(lobbies: LobbyStore, lobby_id: str, user_id: str, *, host: bool = True):
    """(row, members, None) for the commissioner of a lobby that has not started (any member when ``host`` is False), or (None, None, reply)."""

    row = lobbies.by_id(lobby_id)
    if row is None:
        return None, None, say("lobby_not_found")
    members = lobbies.members([lobby_id])[lobby_id]
    if not any(str(m["user_id"]) == user_id for m in members):
        return None, None, say("lobby_not_found")  # a stranger and a removed person get what a code that does not exist gets
    if row.get("started_at"):
        return None, None, say("lobby_started")
    if host and str(row.get("host_user_id") or "") != user_id:
        return None, None, say("not_host")
    return row, members, None


def _lobby_change(lobbies: LobbyStore, leagues: LeagueStore, lobby_id: str, user_id: str, make, now: datetime, *, kind: str, summary: str,
                  changes: list[dict[str, Any]] | None = None, **payload: Any) -> dict[str, Any]:
    """Read the lobby, let ``make(row, members)`` answer the values to write (or a reply to send instead), write them conditional on the row
    not having changed, and log one plain line. Tries again when somebody else changed the lobby in between."""

    fl.require_log(leagues)
    for _ in range(TRIES):
        row, members, err = _lobby_gate(lobbies, lobby_id, user_id)
        if err:
            return err
        made = make(row, members)
        if "reason" in made:
            return made
        values, out = made["values"], made["reply"]
        if not values:
            return reply(changed=False, **out)
        if lobbies.update_settings(lobby_id, int(row.get("settings_rev") or 0), values):
            fl.append_change(leagues, lobby_id, kind, user_id, {"summary": summary, **({"changes": changes} if changes else {}), **payload}, now)
            return reply(changed=True, **out)
    return say("busy")


def _with_extra(row: Mapping[str, Any], **extra: Any) -> dict[str, Any]:
    rules = dict(row.get("rules") or {})
    rules[LOBBY_KEY] = {**lobby_extra(row), **extra}
    return {"rules": rules}


def lobby_rename(lobbies: LobbyStore, leagues: LeagueStore, lobby_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    name = clean_name(body.get("name"), NAME_MAX, field="name")
    if not name:
        raise ValueError("name is required.")
    old = {"v": ""}

    def make(row, _members):
        old["v"] = str(row["name"])
        return {"values": {"name": name} if old["v"] != name else {}, "reply": {"name": name}}

    return _lobby_change(lobbies, leagues, lobby_id, user_id, make, now, kind="league_renamed",
                         summary="The commissioner renamed the league.", changes=[{"field": "name", "label": "League name", "from_text": "", "to_text": name}])


def lobby_visibility(lobbies: LobbyStore, leagues: LeagueStore, lobby_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    want = body.get("visibility")
    if want not in VISIBILITIES:
        raise ValueError("visibility must be invite or public.")

    def make(row, _members):
        return {"values": {"visibility": want} if row["visibility"] != want else {}, "reply": {"visibility": want}}

    word = {"invite": "invite only", "public": "public"}[want]
    return _lobby_change(lobbies, leagues, lobby_id, user_id, make, now, kind="visibility_changed", summary=f"The commissioner made the league {word}.")


def lobby_new_code(lobbies: LobbyStore, leagues: LeagueStore, lobby_id: str, user_id: str, now: datetime) -> dict[str, Any]:
    """A new six letter code. The old code stops working at once, so an old link goes nowhere; people already in stay in."""

    fresh = {"code": ""}

    def make(_row, _members):
        for _ in range(8):
            code = new_code()
            if lobbies.by_code(code) is None:
                fresh["code"] = code
                return {"values": {"code": code}, "reply": {"code": code}}
        return say("busy")

    return _lobby_change(lobbies, leagues, lobby_id, user_id, make, now, kind="code_changed",
                         summary="The commissioner made a new league code. The old code no longer works.")


def _by_ref(lobby_id: str, members: list[Mapping[str, Any]], ref: str) -> Mapping[str, Any] | None:
    return next((m for m in members if friend_rules.member_ref(lobby_id, str(m["user_id"])) == str(ref)), None)


def lobby_remove(lobbies: LobbyStore, leagues: LeagueStore, lobby_id: str, user_id: str, ref: str, now: datetime) -> dict[str, Any]:
    """Remove a person from the lobby. They are told what a removed manager is told in a running league, and cannot join with the code again
    unless the commissioner invites them back. The record is written first, so there is no moment they could slip back in."""

    who: dict[str, Any] = {}

    def make(row, members):
        target = _by_ref(lobby_id, members, ref)
        if target is None:
            return say("seat_not_found")
        if str(target["user_id"]) == user_id:
            return say("cannot_remove_self")
        who.update(target)
        removed = [r for r in lobby_extra(row).get("removed") or [] if str(r.get("ref")) != str(ref)]
        removed.append({"ref": str(ref), "team_name": str(target["team_name"])[:TEAM_NAME_MAX]})
        return {"values": _with_extra(row, removed=removed), "reply": {"team_id": ref}}

    out = _lobby_change(lobbies, leagues, lobby_id, user_id, make, now, kind="member_removed", summary="The commissioner removed a manager.")
    if out.get("ok") and who:
        lobbies.remove_member(lobby_id, str(who["user_id"]))
    return out


def lobby_invite_back(lobbies: LobbyStore, leagues: LeagueStore, lobby_id: str, user_id: str, ref: str, now: datetime) -> dict[str, Any]:
    def make(row, _members):
        removed = lobby_extra(row).get("removed") or []
        keep = [r for r in removed if str(r.get("ref")) != str(ref)]
        if len(keep) == len(removed):
            return say("seat_not_found")
        return {"values": _with_extra(row, removed=keep), "reply": {"team_id": ref}}

    return _lobby_change(lobbies, leagues, lobby_id, user_id, make, now, kind="member_invited_back",
                         summary="The commissioner invited a removed manager back. They can join with the code again.")


def lobby_transfer(lobbies: LobbyStore, leagues: LeagueStore, lobby_id: str, user_id: str, ref: str, now: datetime) -> dict[str, Any]:
    """Hand the commissioner role to another person in the lobby. One update conditional on the commissioner still being the caller."""

    fl.require_log(leagues)
    row, members, err = _lobby_gate(lobbies, lobby_id, user_id)
    if err:
        return err
    target = _by_ref(lobby_id, members, ref)
    if target is None:
        return say("not_active_member")
    if str(target["user_id"]) == user_id:
        return say("cannot_transfer_self")
    if not lobbies.set_host(lobby_id, str(target["user_id"]), was=user_id):
        return say("not_host")
    fl.append_change(leagues, lobby_id, "host_changed", user_id, {"from_user": user_id, "to_user": str(target["user_id"]), "reason": "transferred"}, now)
    return reply(team_id=ref, is_host=True)


def lobby_team_name(lobbies: LobbyStore, lobby_id: str, user_id: str, body: Mapping[str, Any]) -> dict[str, Any]:
    """Any person in the lobby, the commissioner too, changes their own team name. Two people never hold the same name."""

    name = clean_name(body.get("team_name"), TEAM_NAME_MAX, field="team_name")
    if not name:
        raise ValueError("team_name is required.")
    row, members, err = _lobby_gate(lobbies, lobby_id, user_id, host=False)
    if err:
        return err
    if any(str(m["user_id"]) != user_id and name_key(m["team_name"]) == name_key(name) for m in members):
        return say("team_name_taken")
    lobbies.set_member_name(lobby_id, user_id, name)
    return reply(changed=True, team_name=name)


def lobby_game_time(lobbies: LobbyStore, leagues: LeagueStore, lobby_id: str, user_id: str, body: Mapping[str, Any], now: datetime) -> dict[str, Any]:
    """Pick the time of day games run before the start (the running league's game time control, same body). It is kept as a wall clock in the
    person's zone (UTC when the device sent none) and the first game then runs at it. A lobby that never picks one starts as it always has."""

    hour = body.get("game_hour")
    if isinstance(hour, bool) or not isinstance(hour, int) or hour not in clock.GAME_HOURS:
        raise ValueError("game_hour must be a whole hour from 0 to 23 (UTC).")
    zone = clock.zone_info(body.get("time_zone")) or clock.zone_info("UTC")
    chosen = {"tz": zone.key, "local": clock.local_from_utc_hour(hour, zone, now)}
    hhmm = f"{hour:02d}:00"

    def make(row, _members):
        return {"values": _with_extra(row, game_clock=chosen) if clock.chosen_clock(row) != chosen else {}, "reply": {"game_time_utc": hhmm}}

    return _lobby_change(lobbies, leagues, lobby_id, user_id, make, now, kind="game_time_changed",
                         summary=f"The commissioner set game time to {hhmm} UTC.",  # the apps rewrite the UTC form into the reader's own zone
                         changes=[{"field": "game_time", "label": "Game time", "from_text": "", "to_text": f"{hhmm} UTC"}])


def lobby_game_time_utc(row: Mapping[str, Any], now: datetime) -> str:
    """The picked game time as a UTC ``HH:MM`` on the day of ``now``, or "" when none was picked."""

    chosen = clock.chosen_clock(row)
    if chosen is None:
        return ""
    return clock.game_time({"settings": {"game_clock": chosen}, "starts_at": iso(now)}, now)


def lobby_tools(row: Mapping[str, Any], members: list[Mapping[str, Any]], viewer: str, now: datetime | None = None) -> dict[str, Any]:
    """The tools a lobby's commissioner has now, in the shape the running league sends (the ones that make no sense before the start are off)."""

    lid = str(row["id"])
    others = [friend_rules.member_ref(lid, str(m["user_id"])) for m in members if str(m["user_id"]) != viewer]
    removed = [str(r.get("ref")) for r in lobby_extra(row).get("removed") or []]
    off = lambda: _tool(False, "not_started", message="")  # noqa: E731
    return {
        "rename": _tool(True, current=str(row["name"]), max_length=NAME_MAX),
        "week_length": off(), "game_time": _tool(True, current=lobby_game_time_utc(row, now or datetime.now(timezone.utc)), unit="UTC", choices=[f"{h:02d}:00" for h in clock.GAME_HOURS]),
        "extend": off(), "pause": off(), "resume": off(), "hand_to_ai": off(), "open_seat": off(), "close_seat": off(),
        "remove_member": _tool(bool(others), "seat_not_found", teams=others),
        "transfer": _tool(bool(others), "not_active_member", teams=others),
        "invite_back": _tool(bool(removed), "seat_not_found", teams=removed),
        "visibility": _tool(True, current=str(row["visibility"])),
        "new_code": _tool(True, code=str(row["code"])),
    }


def lobby_block(row: Mapping[str, Any], members: list[Mapping[str, Any]], viewer: str, now: datetime | None = None) -> dict[str, Any]:
    """The ``commissioner`` block of a lobby that has not started: the same shape a running league sends, so one page draws both. ``stage`` says which.
    People are listed by an opaque ``ref`` (the ``team_id`` of a seat), removed people last."""

    lid = str(row["id"])
    host = str(row.get("host_user_id") or "")
    seats_out = [{"team_id": friend_rules.member_ref(lid, str(m["user_id"])), "team_name": str(m["team_name"]), "state": "person", "is_you": str(m["user_id"]) == viewer,
                  "is_host": str(m["user_id"]) == host, "ai_running": False, "untouched": False} for m in members]
    if host == viewer:
        seats_out += [{"team_id": str(r.get("ref")), "team_name": str(r.get("team_name") or "A manager"), "state": "removed",
                       "is_you": False, "is_host": False, "ai_running": False, "untouched": False} for r in lobby_extra(row).get("removed") or []]
    hours = int(row["week_hours"])
    return {"stage": "lobby", "is_commissioner": host == viewer, "available": True, "seats": seats_out,
            "clock": {"week_hours": hours, "week_label": fs.WEEK_LABELS.get(hours, ""), "game_time_utc": lobby_game_time_utc(row, now or datetime.now(timezone.utc)), "next_due_at": None, "extended_hours": 0},
            "pause": {"paused": False, "since": None, "resumes_by": None, "max_hours": 0, "budget_hours": 0, "days_left": 0, "remaining_seconds": None},
            "tools": lobby_tools(row, members, viewer, now) if host == viewer else None, "locked": {}, "not_available": {}}
