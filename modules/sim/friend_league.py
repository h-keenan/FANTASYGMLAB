"""Friends leagues on the shared engine: one league everybody plays in, with settings the host chooses.

A friend lobby (modules/sim/lobby.py) used to give every member their own save of the same league. With ``SIM_FRIEND_SHARED_ENABLED`` on,
starting a lobby makes ONE shared league instead (modules/sim/league_core.py): the members hold the real seats, AI GMs hold the empty ones,
and everybody's real lineup decides the matchups. It is never ranked: no rank points, never on a leaderboard.

How a start works (every step can be repeated, so a double tap, a second device or a crash halfway is safe):

1. the lobby row is flipped to started (one atomic update, ``started_at is null``), which also fixes the seed and writes ``engine = shared``;
2. the league row is made with the SAME id as the lobby (a primary key, so a second try cannot make a second league), dormant
   (``next_due_at`` null), then every lobby member is copied over (primary key again), then the league is released (``next_due_at`` = now);
3. the league timer (modules/sim/league_worker.py) picks the released league up and runs ``league_core.start_league``: the seats are drawn
   by lot, the draft runs, week 1 opens. The draft is the ranked engine's: each person's saved queue, then the best public pick when the
   queue is empty or gone, AI GMs on their own taste. It happens at once and automatically; the engine has no live, pick-by-pick draft.

The change log (``sim_league_changes``) is one append-only list per league, keyed by the lobby's id (which is also the league's), so it
begins in the lobby and carries on in the league. It records settings changes and host changes, and every commissioner tool
(modules/sim/friend_commissioner.py: rename, week length, game time, extend, pause, remove a member, open a seat, transfer) writes its own line.
The playoff field and the draft order are league rules set in the lobby (modules/sim/friend_rules.py) and fixed at the draft.
"""

from __future__ import annotations

import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any, Mapping, Sequence

from modules.sim import crest_slots, draft_config, friend_rules
from modules.sim import friend_clock as clock
from modules.sim import friend_settings as fs
from modules.sim import league_core as core
from modules.sim.game_state import Emitter, clear_seat_prefs, switch_on
from modules.sim.game_types import new_game_flags
from modules.sim.game_store import GameConflict
from modules.sim.league_store import CHANGES, EPOCH, GONE, LEAGUES, LeagueStore, iso
from modules.sim.lobby import MIN_START_MEMBERS, UPSELL_HOST, LobbyStore, reply, seated
from modules.sim.store import CONFLICT, SimStoreError

ENV_FLAG = "SIM_FRIEND_SHARED_ENABLED"
ENGINE = "shared"
CHANGE_PAGE = 50
HOST_LEFT = "host_left"
ACCOUNT_REMOVED = "account_removed"
QUEUE_MAX = 60


def enabled(environ: Mapping[str, str] | None = None) -> bool:
    value = (environ if environ is not None else os.environ).get(ENV_FLAG, "")
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def is_shared(row: Mapping[str, Any]) -> bool:
    return row.get("engine") == ENGINE


# ------------------------------------------------------------------ the change log


def require_log(leagues: LeagueStore) -> None:
    """Raise ``SimStoreError`` (a plain "not available") when the change log table was never created."""

    leagues._rows(CHANGES, limit=1)


def append_change(leagues: LeagueStore, scope_id: str, kind: str, actor: str | None, payload: Mapping[str, Any], now: datetime) -> int:
    """Add one line to the log. ``(scope_id, seq)`` is the key, so two writers at once get two different lines, never one lost."""

    for _ in range(8):
        last = leagues._rows(CHANGES, filters={"league_id": scope_id}, order="seq.desc", limit=1)
        seq = int(last[0]["seq"]) + 1 if last else 1
        ok, err = leagues.b.insert(CHANGES, {"league_id": scope_id, "seq": seq, "kind": kind, "actor_user_id": actor, "payload": dict(payload),
                                             "created_at": iso(now)})
        if ok:
            return seq
        if err != CONFLICT:
            raise SimStoreError(err)
    raise SimStoreError("Could not write the league change log.")


def _name(m: Mapping[str, Any] | None, viewer: str) -> str | None:
    if m is None:
        return None
    mine = str(m["user_id"]) == viewer
    return "A manager" if m.get("name_review") == "hidden" and not mine else str(m["team_name"])


def present_changes(rows: list[dict[str, Any]], members: list[Mapping[str, Any]], viewer: str,
                    everyone: list[Mapping[str, Any]] | None = None) -> list[dict[str, Any]]:
    """The log as a member reads it: when, who (by team name, never an account), what. A hidden name shows as "A manager".
    A commissioner line that names a team carries ``{team}`` and the team id; the name is filled in here, for this reader, from ``everyone``
    (people who left or were removed included), so a name hidden after the line was written is hidden in it too."""

    by_user = {str(m["user_id"]): m for m in members}
    by_tid = {str(m["tid"]): m for m in (everyone if everyone is not None else members) if m.get("tid")}
    out = []
    for r in rows:
        pay = r.get("payload") or {}
        actor = str(r["actor_user_id"]) if r.get("actor_user_id") else ""
        who = _name(by_user.get(actor), viewer) or ("A former manager" if actor else None)
        entry: dict[str, Any] = {"seq": int(r["seq"]), "at": r["created_at"], "kind": r["kind"], "by": who, "by_you": bool(actor) and actor == viewer,
                                 "changes": list(pay.get("changes") or [])}
        if r["kind"] == "settings_changed":
            entry["summary"] = "The commissioner changed " + "; ".join(f"{c['label']} from {c['from_text']} to {c['to_text']}" for c in entry["changes"]) + "."
        elif r["kind"] == "host_changed":
            new = _name(by_user.get(str(pay.get("to_user") or "")), viewer) or "A manager"
            entry["summary"] = f"{new} is now the commissioner."
            entry["reason"] = pay.get("reason")
        else:
            entry["summary"] = str(pay.get("summary") or "The league was changed.")  # a commissioner tool writes its own line
            if pay.get("tid") is not None and "{team}" in entry["summary"]:
                holder = by_tid.get(str(pay["tid"]))
                entry["summary"] = entry["summary"].replace("{team}", (_name(holder, viewer) if holder else None) or str(pay.get("team_name") or "a team"))
            for slot in ("a", "b"):  # a trade line names two teams
                if pay.get(f"tid_{slot}") is not None and f"{{team_{slot}}}" in entry["summary"]:
                    holder = by_tid.get(str(pay[f"tid_{slot}"]))
                    entry["summary"] = entry["summary"].replace(f"{{team_{slot}}}", (_name(holder, viewer) if holder else None) or str(pay.get(f"team_name_{slot}") or "a team"))
        out.append(entry)
    return out


def read_changes(leagues: LeagueStore, scope_id: str, members: list[Mapping[str, Any]], viewer: str,
                 everyone: list[Mapping[str, Any]] | None = None) -> list[dict[str, Any]]:
    rows = leagues._rows(CHANGES, filters={"league_id": scope_id}, order="seq.desc", limit=CHANGE_PAGE)
    return present_changes(list(reversed(rows)), members, viewer, everyone)


# ---------------------------------------------------------------------- creating


def parse_create(raw: Mapping[str, Any], teams: int) -> dict[str, Any]:
    """The host's choices for a new lobby (``settings`` in the body; nothing sent means the defaults)."""

    sent = raw.get("settings")
    if sent is not None and not isinstance(sent, Mapping):
        raise ValueError("settings must be an object.")
    return fs.parse_host(sent, teams=teams)


def parse_create_draft(raw: Mapping[str, Any], teams: int, host: Mapping[str, Any], now: datetime, kickoff: datetime | None = None) -> dict[str, Any] | None:
    """The ``draft`` choice sent WITH the create call: the lobby's starting ``rules`` (only a live draft is stored), or None. A body with no ``draft``
    (an older client) keeps what it always meant: the automatic draft. Raises ValueError with a plain message for a bad choice."""

    if "draft" not in raw:
        return None
    new, _ = draft_config.edit({}, raw["draft"], teams=teams, host=host, now=now, kickoff=kickoff)
    return {"draft": new} if new is not None else None


# ----------------------------------------------------------------------- editing


def _hours(value: Any) -> int:
    if isinstance(value, bool) or value not in fs.WEEK_HOURS:
        raise ValueError("week_hours must be 24, 48 or 72.")
    return int(value)


CREATE_RULE_KEYS = tuple(k for k in ("playoff_teams", "draft_order", "trade_deadline", "trade_review", "waiver_mode", "waiver_budget")) + tuple(friend_rules.SWITCHES)


def unhandled_create_keys(raw: Mapping[str, Any]) -> list[str]:
    """The league rules a create call sent that a create call does not take (they are set after the league exists, with the settings). Naming them
    beats answering ok and leaving the league on its defaults."""

    return [k for k in CREATE_RULE_KEYS if k in raw]


EDIT_KEYS = frozenset({"settings", "teams", "week_hours", "playoff_teams", "draft_order", "trade_deadline", "trade_review", "waiver_mode", "waiver_budget", "draft"})
LOBBY_TOOL_KEYS = ("name", "visibility")  # changed by the commissioner tools (friend_commissioner.py), the one owner; the settings route only passes them on


def edit_settings(lobbies: LobbyStore, leagues: LeagueStore, row: Mapping[str, Any], user_id: str, body: Mapping[str, Any],
                  now: datetime, kickoff: datetime | None = None) -> dict[str, Any]:
    """The host changes settings, team count or week length until the lobby starts. Only what is sent changes. Everyone who can see the
    lobby sees the new settings at once; members also get a line in the change log (when, and what changed).

    A setting this cannot change is refused by name, never answered ``ok`` and ignored. The league name and who can join are changed by the
    commissioner tools (friend_commissioner.py); sent here they go to the same code."""

    unhandled = sorted(k for k in body if k not in EDIT_KEYS and k not in LOBBY_TOOL_KEYS and k not in friend_rules.SWITCHES)
    if unhandled:
        return reply("setting_not_available", message="That cannot be changed here: " + ", ".join(unhandled) + ".", fields=unhandled)
    sent_tools = [k for k in LOBBY_TOOL_KEYS if k in body]
    if not sent_tools:
        return _edit_settings(lobbies, leagues, row, user_id, body, now, kickoff)
    from modules.sim import friend_commissioner as tools  # late: it reads this module

    lid = str(row["id"])
    done: list[dict[str, Any]] = []
    for key in sent_tools:
        out = (tools.lobby_rename(lobbies, leagues, lid, user_id, {"name": body["name"]}, now) if key == "name"
               else tools.lobby_visibility(lobbies, leagues, lid, user_id, {"visibility": body["visibility"]}, now))
        if not out.get("ok"):
            return out
        if out.get("changed"):
            done.append({"field": key, "label": "League name" if key == "name" else "Who can join",
                         "from_text": "", "to_text": str(out.get("name") if key == "name" else out.get("visibility"))})
    rest = {k: v for k, v in body.items() if k not in LOBBY_TOOL_KEYS}
    fresh = lobbies.by_id(lid) or row
    out = _edit_settings(lobbies, leagues, fresh, user_id, rest, now, kickoff) if rest else reply(row=fresh, changed=[])
    if out.get("ok") and done:
        out = {**out, "changed": [*done, *(out.get("changed") or [])]}
    return out


def _edit_settings(lobbies: LobbyStore, leagues: LeagueStore, row: Mapping[str, Any], user_id: str, body: Mapping[str, Any],
                   now: datetime, kickoff: datetime | None = None) -> dict[str, Any]:

    lid = str(row["id"])
    if str(row["host_user_id"]) != user_id:
        return reply("not_host")
    require_log(leagues)
    if any(k in body for k in ("trade_deadline", "trade_review")) and not trades_ready(leagues):
        return reply("not_available", message="Trades between people are not open yet, so there is no trade deadline or review to set.")
    sent = body.get("settings")
    if sent is not None and not isinstance(sent, Mapping):
        raise ValueError("settings must be an object.")
    for _ in range(4):
        row = lobbies.by_id(lid)
        if row is None:
            return reply("lobby_not_found")
        if row.get("started_at"):
            return reply("lobby_started")
        old = fs.terms(row)
        teams = body.get("teams", old["teams"])
        hours = _hours(body.get("week_hours", old["week_hours"]))
        host = fs.parse_host({**{k: old[k] for k in fs.HOST_KEYS}, **dict(sent or {})}, teams=teams)  # the ONE validator: GameSettings.parse
        members = lobbies.members([lid])[lid]
        if teams < len(members):
            return reply("teams_below_members", message=f"{len(members)} people are already in, so the league needs at least {len(members)} teams.")
        new = {**host, "teams": teams, "week_hours": hours}
        changes = fs.diff(old, new)
        rules, rule_changes = _edit_rules(row, members, body, teams, host=host, now=now, kickoff=kickoff)
        changes += rule_changes
        if not changes:
            return reply(row=row, changed=[])
        values: dict[str, Any] = {"settings": host, "teams": teams, "week_hours": hours}
        if rule_changes or ("rules" in row and rules != friend_rules.stored(row)):
            kept = (row.get("rules") or {}).get("lobby")  # what the commissioner tools keep in the same JSON (who was removed) is never dropped by an edit
            slots = (row.get("rules") or {}).get(crest_slots.KEY)  # nor is anybody's crest slot
            values["rules"] = {**rules, **({"lobby": kept} if kept else {}), **({crest_slots.KEY: slots} if slots else {})}
        if lobbies.update_settings(lid, int(row.get("settings_rev") or 0), values):
            append_change(leagues, lid, "settings_changed", user_id, {"changes": changes}, now)
            return reply(row=lobbies.by_id(lid), changed=changes)
    return reply("busy")


def trades_ready(leagues: LeagueStore) -> bool:
    from modules.sim import friend_trades  # late: it reads this module

    return friend_trades.table_ready(leagues)


def _edit_rules(row: Mapping[str, Any], members: list[Mapping[str, Any]], body: Mapping[str, Any], teams: int, *, host: Mapping[str, Any] | None = None,
                now: datetime | None = None, kickoff: datetime | None = None) -> tuple[dict[str, Any], list[dict[str, Any]]]:
    """The league rules the host may change until the start (friend_rules.py): playoff field and draft order. Returns the rules the lobby will
    hold and what changed, in words. A playoff field that does not fit a new team count goes back to that size's default (and says so)."""

    old = friend_rules.stored(row)
    new = {"playoff_teams": old["playoff_teams"], "draft_order": dict(old["draft_order"]), "trade_deadline": old["trade_deadline"],
           "trade_review": old["trade_review"]}
    waiver_old = friend_rules.waiver_of(row)
    waiver_new = (friend_rules.parse_waiver(body.get("waiver_mode"), body.get("waiver_budget"), waiver_old)
                  if "waiver_mode" in body or "waiver_budget" in body else waiver_old)
    if waiver_new["mode"] != "worst":  # stored only when chosen: a lobby that never picked a waiver rule keeps the rules it had
        new["waiver"] = {k: v for k, v in waiver_new.items() if v is not None}
    refs = [friend_rules.member_ref(str(row["id"]), str(m["user_id"])) for m in members]
    if "playoff_teams" in body:
        new["playoff_teams"] = friend_rules.parse_playoff_teams(body["playoff_teams"], teams)
    elif new["playoff_teams"] not in friend_rules.playoff_choices(teams):
        new["playoff_teams"] = friend_rules.default_playoff_teams(teams)
    if "draft_order" in body:
        new["draft_order"] = friend_rules.parse_draft_order(body["draft_order"], refs)
    elif new["draft_order"]["mode"] == "set":
        new["draft_order"]["order"] = [r for r in new["draft_order"]["order"] if r in refs]  # somebody left the lobby: the rest keep their places
    if "trade_deadline" in body:
        new["trade_deadline"] = friend_rules.parse_trade_deadline(body["trade_deadline"], teams)
    elif new["trade_deadline"] not in friend_rules.trade_deadline_choices(teams):
        new["trade_deadline"] = friend_rules.default_trade_deadline(teams)
    if "trade_review" in body:
        new["trade_review"] = friend_rules.parse_trade_review(body["trade_review"])
    real = row.get("real_season") is not None
    switches_old = friend_rules.switches_of(row)
    switches_new = {k: (friend_rules.parse_switch(k, body[k], real=real) if k in body else switches_old[k]) for k in friend_rules.SWITCHES}
    for k in friend_rules.SWITCHES:
        if switches_new[k] != friend_rules.switch_default(row, k):  # stored only when it differs from the default (OFF for a friends league, ON for a switch a real league starts with OFF)
            new[k] = switches_new[k]
    draft_old = draft_config.stored_of(row)
    draft_new, draft_changed = draft_old, False
    if "draft" in body:
        draft_new, draft_changed = draft_config.edit(row, body["draft"], teams=teams, host=host or {}, now=now or datetime.now(timezone.utc), kickoff=kickoff)
    elif draft_old is not None and kickoff is not None:  # the team count or the settings moved under a live draft: it must still be able to finish in time
        start_at = (now or datetime.now(timezone.utc)) + timedelta(seconds=draft_config.MIN_LEAD_SECONDS) if draft_config.is_manual(draft_old) \
            else draft_config.parse_time(draft_old["start_at"])
        if draft_config.worst_case_end(start_at, teams, draft_config.rounds_of(host or {}, teams), draft_old["seconds"]) >= kickoff:
            raise ValueError(draft_config.MESSAGES["draft_too_late"])
    if draft_new is not None:
        new["draft"] = draft_new
    changes = []
    if new["playoff_teams"] != old["playoff_teams"]:
        changes.append({"field": "playoff_teams", "label": "Playoff teams", "from_text": friend_rules.say("playoff_teams", old["playoff_teams"]),
                        "to_text": friend_rules.say("playoff_teams", new["playoff_teams"])})
    live = [r for r in old["draft_order"]["order"] if r in refs]
    if new["draft_order"]["mode"] != old["draft_order"]["mode"] or new["draft_order"]["order"] != live:
        changes.append({"field": "draft_order", "label": "Draft order", "from_text": friend_rules.say("draft_order", old["draft_order"]),
                        "to_text": friend_rules.say("draft_order", new["draft_order"])})
    for key, label in (("trade_deadline", "Trade deadline"), ("trade_review", "Trade review")):
        if new[key] != old[key]:
            changes.append({"field": key, "label": label, "from_text": friend_rules.say(key, old[key]), "to_text": friend_rules.say(key, new[key])})
    for k in friend_rules.SWITCHES:
        if switches_new[k] != switches_old[k]:
            changes.append({"field": k, "label": friend_rules.switch_label(k), "from_text": friend_rules.switch_text(k, switches_old[k]),
                            "to_text": friend_rules.switch_text(k, switches_new[k])})
    if waiver_new != waiver_old:
        changes.append({"field": "waiver", "label": "Waiver rule", "from_text": friend_rules.waiver_text(waiver_old),
                        "to_text": friend_rules.waiver_text(waiver_new)})
    if draft_changed:
        changes.append(draft_config.change_line(draft_old, draft_new))
    return new, changes


# ---------------------------------------------------------------------- starting


def start(lobbies: LobbyStore, leagues: LeagueStore, row: Mapping[str, Any], user_id: str, *, pro: bool, game_store: Any, now: datetime,
          kickoff: datetime | None = None, time_zone: Any = None) -> dict[str, Any]:
    """The host starts the lobby on the shared engine (or repeats the call: every step below is safe to run again).
    Returns ``reply(row=<the started lobby row>)`` or a reason (``not_enough_members``, ``premium_required``)."""

    lid = str(row["id"])
    if not row.get("started_at"):
        if len(lobbies.members([lid])[lid]) < MIN_START_MEMBERS:
            return reply("not_enough_members")
        leagues.ready()  # plain "not available yet" before anything is claimed
        live = draft_config.stored_of(row)
        if live is not None:  # a live draft needs a start time that is still ahead (and, in a real league, before the kickoff) when the league starts
            t = fs.terms(row)
            rounds = draft_config.rounds_of(t, t["teams"])
            at = draft_config.concrete_start(now, teams=t["teams"], rounds=rounds, seconds=live["seconds"], kickoff=kickoff) if draft_config.is_manual(live) \
                else draft_config.parse_time(live["start_at"])  # no time chosen: the fallback the league will get
            why = draft_config.check_start(at, now=now, teams=t["teams"], rounds=rounds, seconds=live["seconds"], kickoff=kickoff, lead=1)
            if why:
                return reply(why, message=draft_config.MESSAGES[why])
        if not pro:
            # The free season belongs to the account and is claimed once, by the host only, with this league's id (a repeat finds its own claim).
            mine = lambda c: c is not None and str(c.get("game_id")) == lid  # noqa: E731
            claim = game_store.free_season_claim(user_id)
            if claim is not None and not mine(claim):
                return reply("premium_required", is_premium=False, upsell=UPSELL_HOST)
            if claim is None and not game_store.claim_free_season(user_id, lid) and not mine(game_store.free_season_claim(user_id)):
                return reply("premium_required", is_premium=False, upsell=UPSELL_HOST)
        lobbies.claim_start(lid, secrets.randbits(62), ENGINE, now)  # False = another call flipped it first: carry on as the repeat
    row = lobbies.by_id(lid) or dict(row)
    if not is_shared(row):
        return reply("lobby_started")  # started by the own-copy start (the flag was off): nothing to do here
    ensure_league(lobbies, leagues, row, now, kickoff, time_zone)
    return reply(row=lobbies.by_id(lid) or row)


def ensure_league(lobbies: LobbyStore, leagues: LeagueStore, row: Mapping[str, Any], now: datetime, kickoff: datetime | None = None, time_zone: Any = None) -> None:
    """Make the shared league for a started lobby, or finish making it. Idempotent at every step (the league's id is the lobby's).
    A live draft with no time gets its concrete start here (the lobby's start plus a day, see ``draft_config.concrete_start``), so the league never has a null one."""

    lid = str(row["id"])
    t = fs.terms(row)
    rules = friend_rules.stored(row)
    live = rules.get("draft")
    if live is not None and draft_config.is_manual(live):
        began = draft_config.parse_time(draft_config.iso_z(datetime.fromisoformat(str(row["started_at"]).replace("Z", "+00:00")))) if row.get("started_at") else now
        at = draft_config.concrete_start(began, teams=t["teams"], rounds=draft_config.rounds_of(t, t["teams"]), seconds=live["seconds"], kickoff=kickoff)
        rules = {**rules, "draft": {"type": "live", "start_at": draft_config.iso_z(at), "seconds": live["seconds"], "manual": True}}
    league_rules: dict[str, Any] | None = None  # the host's rules as before, with the final crest slots (= team ids) beside them; a lobby that set no rule carries only the slots
    if row.get("rules"):
        crest = crest_slots.for_start(row, seated(lobbies.members([lid])[lid], int(t["teams"])))
        league_rules = {crest_slots.KEY: crest} if set(row["rules"]) <= {crest_slots.KEY} else {**rules, crest_slots.KEY: crest}
    leagues.create_league({
        "id": lid, "name": str(row["name"])[:40], "variant": "private", "ranked": False, "status": "open", "cadence_hours": t["week_hours"],
        "teams": t["teams"], "season_days": friend_rules.season_weeks(t["teams"], rules["playoff_teams"]), "opens_at": iso(now), "starts_at": iso(now),
        "next_due_at": None, "locked_until": EPOCH, "tick_no": 0, "current_week": 0, "seed": int(row["seed"]), "created_at": iso(now),
        "host_user_id": str(row["host_user_id"]) if row.get("host_user_id") else None, "settings": {**{k: t[k] for k in fs.HOST_KEYS}, **new_game_flags(shared=True, real=row.get("real_season") is not None, live_draft=draft_config.stored_of(row) is not None, seats=True),  # one shared list of rules for every new game (game_types.new_game_flags)
                                                                                         **({"game_clock": zone} if row.get("real_season") is None and (zone := clock.chosen_clock(row) or clock.pending_clock(time_zone)) else {})},  # autosub: a NEW league only, never a real NFL league  # a NEW league's AI drafts ignore age; older rows replay as they did
        **({"rules": league_rules} if league_rules else {}),  # only a lobby whose host set a rule, or that stored crest slots, has the column to copy
        **({"real_season": int(row["real_season"]), "real_phase": "open"} if row.get("real_season") is not None else {}),  # a real NFL league (real_league.py)
    })
    for m in seated(lobbies.members([lid])[lid], int(t["teams"])):  # never more people than teams
        leagues.add_member({"league_id": lid, "user_id": str(m["user_id"]), "team_name": str(m["team_name"]), "tid": None, "status": "active",
                            "draft_queue": list(m.get("draft_queue") or []), "name_review": "none", "joined_at": str(m["joined_at"])})
    here = {str(m["user_id"]) for m in seated(lobbies.members([lid])[lid], int(t["teams"]))}
    for m in leagues.members([lid])[lid]:  # somebody left the lobby while it was being copied: they are not in the league
        if str(m["user_id"]) not in here and m.get("tid") is None:
            leagues.remove_member(lid, str(m["user_id"]))
    leagues.set_league(lid, {"next_due_at": iso(now)}, where={"status": "open", "next_due_at": "is.null"})  # release: the timer may start it now
    lobbies.set_league(lid, lid)


# ----------------------------------------------------------------- draft queue


def set_queue(lobbies: LobbyStore, row: Mapping[str, Any], user_id: str, pids: Any) -> dict[str, Any]:
    """A member's saved draft queue (the engine drafts from it at the start; an empty or taken queue falls back to the best public pick)."""

    if row.get("started_at"):
        return reply("lobby_started")
    lid = str(row["id"])
    if not any(str(m["user_id"]) == user_id for m in lobbies.members([lid])[lid]):
        return reply("not_member")
    if not isinstance(pids, list) or len(pids) > QUEUE_MAX or not all(isinstance(p, str) and 0 < len(p) <= 40 for p in pids):
        raise ValueError("pids must be a list of up to 60 player ids.")
    lobbies.set_member_queue(lid, user_id, list(dict.fromkeys(pids)))
    return reply(queued=len(set(pids)))


def read_queue(lobbies: LobbyStore, row: Mapping[str, Any], user_id: str) -> dict[str, Any]:
    """The caller's own saved draft queue, in order. A person can read only their own; nobody else's is ever sent."""

    lid = str(row["id"])
    mine = next((m for m in lobbies.members([lid])[lid] if str(m["user_id"]) == user_id), None)
    if mine is None:
        return reply("not_member")
    return reply(pids=[str(p) for p in (mine.get("draft_queue") or [])], locked=bool(row.get("started_at")))


# ---------------------------------------------------------------------- leaving


def settle_host(leagues: LeagueStore, league: Mapping[str, Any], now: datetime, reason: str = HOST_LEFT) -> str | None:
    """Keep a started friend league's host a person who is still in it. When the host is gone (left, or the account was deleted) the role
    passes to the member who has been in the league the longest, and the change is logged. Returns the host after the call."""

    lid = str(league["id"])
    members = [m for m in leagues.members([lid])[lid] if m.get("status", "active") not in GONE]
    host = str(league["host_user_id"]) if league.get("host_user_id") else ""
    if host and any(str(m["user_id"]) == host for m in members):
        return host
    if not members:
        return None
    new = sorted(members, key=lambda m: (str(m["joined_at"]), str(m["user_id"])))[0]
    where = {"host_user_id": host} if host else {"host_user_id": "is.null"}
    if leagues.set_league(lid, {"host_user_id": str(new["user_id"])}, where=where):
        try:
            append_change(leagues, lid, "host_changed", None, {"from_user": host or None, "to_user": str(new["user_id"]), "reason": reason}, now)
        except SimStoreError:
            pass  # the host change stands; the log line is missing only when its table is
    return str(new["user_id"])


def settle_hosts(leagues: LeagueStore, now: datetime) -> int:
    """Timer step: friend leagues whose host account no longer exists (the row says ``null``) get their next host. Returns how many."""

    n = 0
    for league in leagues._rows(LEAGUES, filters={"variant": "private", "host_user_id": "is.null", "status": "in.(open,playing)"}):
        if settle_host(leagues, league, now, ACCOUNT_REMOVED):
            n += 1
    return n


def settle_lobby_hosts(leagues: LeagueStore, now: datetime) -> int:
    """Timer step: lobbies whose commissioner's account was deleted (docs/supabase_sim_host_deleted.sql keeps the row, with no commissioner).
    A started league's lobby takes the league's commissioner (the league has its own, ``settle_hosts``). A lobby that has not started goes to
    the member who has been in it longest and the change is logged, the same rule a commissioner who leaves a started league follows. With nobody
    left in it the lobby is closed (there is no member to hand it to or to tell). Returns how many lobbies this changed."""

    lobbies = LobbyStore(leagues.b)
    n = 0
    for row in lobbies.without_host():
        lid = str(row["id"])
        if row.get("started_at") and is_shared(row):
            league = leagues.get(lid)
            host = str(league.get("host_user_id") or "") if league else ""
            if host and lobbies.set_host(lid, host):
                n += 1
            continue  # a league that has no commissioner yet gets one from settle_hosts first; this runs again next minute
        members = lobbies.members([lid])[lid]
        if not members:
            if not row.get("started_at"):
                lobbies.delete_lobby(lid)
                n += 1
            continue
        new = str(sorted(members, key=lambda m: (str(m["joined_at"]), str(m["user_id"])))[0]["user_id"])
        if lobbies.set_host(lid, new):
            n += 1
            try:
                append_change(leagues, lid, "host_changed", None, {"from_user": None, "to_user": new, "reason": ACCOUNT_REMOVED}, now)
            except SimStoreError:
                pass
    return n


def leave_started(leagues: LeagueStore, league_id: str, user_id: str, now: datetime) -> dict[str, Any]:
    """A member leaves a friend league that has started: an AI GM takes the seat and the league goes on. If it was the host, the role
    passes on. Repeating the call is harmless. (Before the start, leaving is the lobby's own, unchanged ``leave``.)"""

    league = leagues.get(league_id)
    member = leagues.member(league_id, user_id) if league is not None else None
    if league is None or member is None:
        return reply("not_member")
    tid = str(member["tid"]) if member.get("tid") else ""
    if tid and league["status"] == "playing":
        snap = core.get_snapshot(leagues, league_id)
        for _ in range(core.MAX_RETRIES):
            state = leagues.load_state(league_id, snap)
            seat = state.seats.get(tid)
            if seat is None or (seat["mode"] == "autopilot" and not seat.get("prefs")):
                break
            em = Emitter(state, snap)
            clear_seat_prefs(em, state, tid)  # the person's own choices leave with them
            if seat["mode"] != "autopilot":
                em.emit(state.week, "engine", "seat_set", tid=tid, mode="autopilot")
            try:
                leagues.append_events(league_id, em.events)
                break
            except GameConflict:
                continue
    if tid or league["status"] != "open":
        leagues.set_member(league_id, user_id, {"status": "left"})
        if tid and league["status"] == "playing":  # "AI GM takes over" is off: nobody runs the team now, so it is open for a new manager as it stands
            from modules.sim import friend_commissioner  # late: it reads this module

            friend_commissioner.keep_open_if_untouched(leagues, league_id, tid)
    else:  # the seats are not dealt yet (the timer has not run the start): the person is simply not in it
        leagues.remove_member(league_id, user_id)
    settle_host(leagues, league, now)
    return reply()


# ------------------------------------------------------------------------- views


def preload(leagues: LeagueStore, rows: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """The league rows and seats of every started shared league in ``rows``, in two reads however many there are (a list page passes this to
    ``decorate`` so it costs the same for one league as for eight)."""

    ids = [str(r["id"]) for r in rows if r.get("started_at") and is_shared(r)]
    return {"leagues": {str(l["id"]): l for l in leagues.by_ids(ids)}, "members": leagues.members(ids)} if ids else {"leagues": {}, "members": {}}


def decorate(view: dict[str, Any], row: Mapping[str, Any], lobby_members: list[dict[str, Any]], user_id: str, leagues: LeagueStore | None,
             loaded: Mapping[str, Any] | None = None) -> dict[str, Any]:
    """A lobby view with the friend-league parts added (only called with the flag on). Settings are in the preview anyone with the code
    sees; the change log, and the league id, only a member gets. With ``loaded`` (see ``preload``) the league and its seats are not read
    again and the change log is left empty: a list does not show it, the lobby page does."""

    out = dict(view)
    slots = crest_slots.resolve(row, lobby_members)  # one crest slot per person from the lobby on (a running league's slot is the team id, set below)
    out["members"] = [{**m, "crest_slot": slots.get(str(src["user_id"]))} for m, src in zip(view["members"], lobby_members)]
    out["crest_slot"] = slots.get(user_id)
    t = fs.terms(row)
    out["settings"] = {**fs.summary(t), "current": t, "editable": bool(view["is_host"] and not view["started"])}
    rules = friend_rules.stored(row)
    out["season_weeks"] = friend_rules.season_weeks(t["teams"], rules["playoff_teams"])  # the lobby's own season_days assumes 17 weeks, which is a 12 team league
    editable = bool(view["is_host"] and not view["started"])
    refs = [friend_rules.member_ref(str(row["id"]), str(m["user_id"])) for m in lobby_members]
    names = {r: str(m["team_name"]) for r, m in zip(refs, lobby_members)}
    out["rules"] = {
        "playoff_teams": {"current": rules["playoff_teams"], "text": friend_rules.say("playoff_teams", rules["playoff_teams"]), "editable": editable,
                          "choices": friend_rules.options(t["teams"])["playoff_teams"]["choices"]},
        "draft_order": {"current": rules["draft_order"]["mode"], "text": friend_rules.say("draft_order", rules["draft_order"]),
                        "order": [r for r in rules["draft_order"]["order"] if r in names], "editable": editable,
                        "choices": friend_rules.options(t["teams"])["draft_order"]["choices"]},
        "trade_deadline": {"current": rules["trade_deadline"], "text": friend_rules.say("trade_deadline", rules["trade_deadline"]), "editable": editable,
                           "choices": friend_rules.options(t["teams"])["trade_deadline"]["choices"]},
        "trade_review": {"current": rules["trade_review"], "text": friend_rules.say("trade_review", rules["trade_review"]), "editable": editable,
                         "choices": friend_rules.options(t["teams"])["trade_review"]["choices"]},
        "waiver": _waiver_view(row, editable=editable),
        **friend_rules.switch_view(row, editable=editable),
        "locked": bool(view["started"]),
    }
    if draft_config.is_live(row):  # only a lobby whose commissioner chose a live draft says so; every other answer is unchanged (a page reads a missing draft as automatic)
        out["rules"]["draft"] = draft_config.view(row, editable=editable)
    if not row.get("started_at") and (picked := clock.chosen_clock(row)) is not None:  # only a lobby whose commissioner picked a game time says so (every other answer is unchanged)
        today = datetime.now(timezone.utc)
        shaped = {"settings": {"game_clock": picked}, "starts_at": iso(today)}
        out["game_time_utc"] = clock.game_time(shaped, today)
        if not draft_config.is_live(row):  # a live draft's first game waits for the draft to end: the page says so
            out["first_game_at"] = iso(clock.snap_first_game(shaped, today + timedelta(hours=int(t["week_hours"]))))
    if not row.get("started_at"):  # an opaque id per person, so a page can order people before the seats exist
        out["members"] = [{**m, "ref": ref} for m, ref in zip(out["members"], refs)]
    out["season_days"] = round(out["season_weeks"] * t["week_hours"] / 24)
    out["shared"] = is_shared(row) or not row.get("started_at")
    out["league_id"] = None
    out["changes"] = []
    lid = str(row["id"])
    if not (row.get("started_at") and is_shared(row)):
        if view["is_member"] and leagues is not None and loaded is None:
            try:
                out["changes"] = read_changes(leagues, lid, lobby_members, user_id)
            except SimStoreError:
                out["changes"] = []
        return out
    if leagues is None:
        return out
    league = loaded["leagues"].get(lid) if loaded is not None else leagues.get(lid)
    everyone = loaded["members"].get(lid, []) if loaded is not None else leagues.members([lid])[lid]
    members = [m for m in everyone if m.get("status", "active") not in GONE]
    gone = any(str(m["user_id"]) == user_id and m.get("status") in GONE for m in everyone)
    host = str(league["host_user_id"]) if league and league.get("host_user_id") else ""
    mine = next((m for m in members if str(m["user_id"]) == user_id), None)
    open_ids = [t for t in ((league or {}).get("open_seats") or []) if not any(str(m.get("tid") or "") == str(t) for m in members)]
    kept = (crest_slots.league_slots(league, members) if league else None) or {}  # the moment between the start and the team ids: the slot the team is about to get
    out.update({
        "members": [{"team_name": _name(m, user_id) or "A manager", "is_host": str(m["user_id"]) == host, "is_you": str(m["user_id"]) == user_id,
                     "team_id": str(m["tid"]) if m.get("tid") else None, "crest_slot": _slot_of(m.get("tid")) or kept.get(str(m["user_id"]))} for m in members],
        "seats_filled": len(members), "seats_open": len(open_ids), "ai_seats": max(0, int(row["teams"]) - len(members)), "can_start": False,
        "open_seats": _open_seats(leagues, lid, open_ids, league) if open_ids else [],
        "removed": any(str(m["user_id"]) == user_id and m.get("status") == "removed" for m in everyone),
        "is_host": host == user_id, "is_member": mine is not None, "left": gone, "game_id": None,
        "league_id": lid if mine is not None else None,
        "league_status": ({"open": "drafting"}.get(league["status"], league["status"]) if league else "starting"),
    })
    if mine is None and league and league["status"] == "complete" and any(str(m["user_id"]) == user_id and m.get("status") in GONE and m.get("tid") for m in everyone):
        out["result_league_id"] = lid  # somebody who left or was removed can still read their old team's season once the league has ended (never while it runs)
    if mine is not None and loaded is None:
        try:
            out["changes"] = read_changes(leagues, lid, members, user_id, everyone)
        except SimStoreError:
            out["changes"] = []
    return out


def _slot_of(tid: Any) -> int | None:
    """A running league's crest slot is its team id (modules/sim/crest_slots.py)."""

    return int(tid) if tid is not None and str(tid).isdigit() and int(tid) >= 1 else None


def _open_seats(leagues: LeagueStore, league_id: str, open_ids: list[Any], league: Mapping[str, Any] | None) -> list[dict[str, Any]]:
    """The seats a new person could take with the code: team id and team name only."""

    if not open_ids or league is None or league.get("status") != "playing":
        return []
    try:
        snap = core.get_snapshot(leagues, league_id)
    except SimStoreError:
        return []
    return [{"team_id": str(t), "crest_slot": _slot_of(t), "team_name": snap.team(str(t)).name} for t in sorted(open_ids, key=lambda t: (len(str(t)), str(t))) if str(t) in snap.tids]


def _waiver_view(row: Mapping[str, Any], *, editable: bool | None = None) -> dict[str, Any]:
    """The waiver rule as a page reads it: ``current`` (worst | rolling | bidding), ``budget`` (bidding only), one line of ``text`` and, in a
    lobby, the ``choices`` and ``budgets`` the commissioner may pick from."""

    w = friend_rules.waiver_of(row)
    out = {"current": w["mode"], "budget": w["budget"], "text": friend_rules.waiver_text(w)}
    if editable is None:
        return {**out, "locked": True}
    opts = friend_rules.options(int(row["teams"]))["waiver"]
    return {**out, "editable": editable, "choices": opts["choices"], "budgets": opts["budgets"]}


def rules_view(league: Mapping[str, Any], state: Any = None, *, editable: bool = False, snap: Any = None) -> dict[str, Any]:
    r = friend_rules.stored(league)
    live = {k: switch_on(state, k, snap) for k in friend_rules.SWITCHES} if state is not None else None
    return {"waiver": _waiver_view(league), **friend_rules.switch_view(league, editable=editable, current=live), "playoff_teams": {"current": r["playoff_teams"], "text": friend_rules.say("playoff_teams", r["playoff_teams"]), "locked": True},
            "draft_order": {"current": r["draft_order"]["mode"], "text": friend_rules.say("draft_order", r["draft_order"]), "locked": True},
            "trade_deadline": {"current": r["trade_deadline"], "text": friend_rules.say("trade_deadline", r["trade_deadline"]), "locked": True},
            "trade_review": {"current": r["trade_review"], "text": friend_rules.say("trade_review", r["trade_review"]), "locked": True}}


def league_extras(league: Mapping[str, Any], members: list[Mapping[str, Any]], user_id: str, leagues: LeagueStore, *, snap: Any = None,
                  state: Any = None, names: Mapping[str, str] | None = None, now: datetime | None = None) -> dict[str, Any]:
    """What a friend league's home adds for its members: the settings in words, who hosts, the change log, and the commissioner tools
    (seats, clock, pause, and for the commissioner which tools work now). ``snap`` and ``state`` are there once the season has been drafted."""

    lid = str(league["id"])
    t = fs.terms(league, hours=int(league["cadence_hours"]))
    active = [m for m in members if m.get("status", "active") not in GONE]
    host = str(league["host_user_id"]) if league.get("host_user_id") else ""
    host_row = next((m for m in active if str(m["user_id"]) == host), None)
    try:
        changes = read_changes(leagues, lid, active, user_id, members)
    except SimStoreError:
        changes = []
    out = {"kind": "friends", "is_host": host == user_id, "host_team": _name(host_row, user_id),
           "settings": {**fs.summary(t), "current": t, "editable": False}, "changes": changes,
           "rules": rules_view(league, state, editable=host == user_id and league.get("status") == "playing", snap=snap)}
    if league.get("real_season") is not None:  # the NFL's own weeks: the sim's week length is not a setting of this league
        shown = out["settings"]
        out["settings"] = {**shown, "items": [i for i in shown["items"] if i["key"] != "week_hours"], "headline": shown["headline"].replace(f"{t['week_hours']}-hour weeks", "NFL weeks"),
                           "current": {k: v for k, v in t.items() if k != "week_hours"}}
    if snap is not None and state is not None and now is not None:
        from modules.sim import friend_commissioner  # late: it reads this module

        out["commissioner"] = friend_commissioner.block(league, members, user_id, snap, state, names or {}, now, trades_on=trades_ready(leagues))
    return out


__all__ = ["enabled", "is_shared", "start", "edit_settings", "leave_started", "decorate", "league_extras", "settle_host", "settle_hosts", "settle_lobby_hosts",
           "set_queue", "read_queue", "parse_create", "append_change", "read_changes", "require_log", "ENGINE", "ENV_FLAG"]
