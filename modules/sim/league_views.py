"""What a shared league tells each member. Every function here is the one place sealed data is stripped (design 2.10):

* another person's lineup, draft queue, waiver claims and offers are never in a response (the log and the state hold them; a view
  only ever reads the viewer's own rows);
* the league seed, user ids and raw events never leave the server;
* players carry a letter grade, never the hidden value, mean or spread.
"""

from __future__ import annotations

from datetime import timedelta
from typing import Any, Mapping

from modules.sim import game_grades, game_wire
from modules.sim import friend_clock, league_final, league_twists
from modules.sim.crest_slots import league_slots
from modules.sim.game_engine import standing_rows
from modules.sim.game_state import AUTOPILOT_AFTER, GameState, ai_runs, best_lineup_for, seat_pref, switch_on
from modules.sim.game_types import GameSnapshot, headshot_id
from modules.sim.league_core import CUTOFF_MINUTES, SEASON_DAYS, signup_order
from modules.sim.league_store import iso, parse_time


def summary(row: Mapping[str, Any], members: list[Mapping[str, Any]], user_id: str) -> dict[str, Any]:
    """A league in a list: who can join, when it starts, how many seats the AI GMs hold."""

    teams = int(row["teams"])
    mine = next((m for m in members if str(m["user_id"]) == user_id), None)
    return {
        "id": row["id"], "name": row["name"], "ranked": bool(row.get("ranked")), "status": row["status"], "teams": teams,
        "season_days": int(row.get("season_days") or SEASON_DAYS), "cadence_hours": int(row["cadence_hours"]),
        "people": len(members), "ai_seats": max(0, teams - len(members)), "seats_open": max(0, teams - len(members)),
        "opens_at": row.get("opens_at"), "starts_at": row.get("starts_at"), "game_time_utc": _game_time(row),
        "is_member": mine is not None, "team_name": mine["team_name"] if mine else None, "team_id": str(mine["tid"]) if mine and mine.get("tid") else None,
        "name_hidden": bool(mine and mine.get("name_review") == "hidden"),
        "day": int(row.get("tick_no") or 0), "next_due_at": row.get("next_due_at"),
        **_early_slot(row, members, mine),
        **_friend_summary(row), **_twist_part(row), **league_final.finish(row, members, user_id),
    }


def _early_slot(row: Mapping[str, Any], members: list[Mapping[str, Any]], mine: Mapping[str, Any] | None) -> dict[str, Any]:
    """A friends league that was made but has not dealt its seats yet (no team id): your crest slot, which is the team id you are about to get
    (modules/sim/crest_slots.py), so its row draws the colour the team will keep. Absent once there is a team id and for any other league."""

    if mine is None or mine.get("tid") or row.get("variant") != "private":
        return {}
    slot = (league_slots(row, list(members)) or {}).get(str(mine["user_id"]))
    return {"crest_slot": slot} if slot else {}


def _gaps_part(row: Mapping[str, Any], snap: GameSnapshot, state: GameState, tid: str | None, seat: Mapping[str, Any] | None) -> dict[str, Any]:
    """A person playing a friends league mid-season is told how many starting slots are empty or on a bye or hurt (only when there are some,
    so every other answer is unchanged). The Fantasy Sim home reads it to say "Set your lineup"."""

    if tid is None or seat is None or seat["mode"] != "human" or row.get("variant") != "private" or state.status not in ("in_season", "playoffs"):
        return {}
    if best_lineup_for(state, tid) and seat.get("manual_week") != state.week:  # the best lineup is set for them when the game runs: nothing to do
        return {}
    gaps = lineup_gaps(snap, state, tid)
    return {"lineup_gaps": gaps} if gaps else {}


def away_info(row: Mapping[str, Any], state: GameState, tid: str | None, seat: Mapping[str, Any] | None) -> dict[str, Any] | None:
    """A person in a friends league who has missed a week (or whose team an AI GM already runs) is told so, with what it means: how many weeks they have
    missed in a row, after how many an AI GM takes the team over, and whether the commissioner's "AI GM takes over" switch is on. Only then, so every
    other answer is unchanged. What counts as being here is any change a person makes (a lineup, a claim, a cut, a trade, or the "I'm here" tap, the
    ``check_in`` command); only looking at the league does not. Any of those puts ``missed`` back to 0 at once (``seat_set`` in game_state.py)."""

    if tid is None or seat is None or row.get("variant") != "private" or state.status not in ("in_season", "playoffs"):
        return None
    missed = int(seat.get("missed") or 0)
    if seat["mode"] == "human" and missed < 1:
        return None
    return {"missed": missed, "after": AUTOPILOT_AFTER, "takeover": switch_on(state, "ai_takeover") and seat_pref(state, tid, "ai_cover"), "ai_runs": ai_runs(state, tid),
            "taken_over": seat["mode"] == "autopilot"}


def away_part(row: Mapping[str, Any], state: GameState, tid: str | None, seat: Mapping[str, Any] | None) -> dict[str, Any]:
    found = away_info(row, state, tid, seat)
    return {"away": found} if found else {}


def _twist_part(row: Mapping[str, Any]) -> dict[str, Any]:
    """A ranked league frozen with a season twist says which one (id, name, one sentence). No twist, no key: every other answer is unchanged."""

    found = league_twists.view(row)
    return {"twist": found} if found else {}


def _game_time(row: Mapping[str, Any]) -> str:
    """The time of day games run: the hour the league started, unless its commissioner moved it (``game_time`` is only ever set on a friend league)."""

    return friend_clock.game_time(row)


def _friend_summary(row: Mapping[str, Any]) -> dict[str, Any]:
    """Friends leagues say what they are, how long a week is and whether they are paused; a ranked league's answer is unchanged."""

    if row.get("variant") == "gauntlet":  # a Gauntlet pool says what it is; the pool number is the end of its name
        return {"kind": "gauntlet"}
    if row.get("variant") != "private":
        return {}
    hours = int(row["cadence_hours"])
    if row.get("real_season") is not None:  # a league on the NFL's own weeks: no week length to name
        return {"kind": "friends", "real": True, "week_label": "", "paused": bool(row.get("paused_at"))}
    return {"kind": "friends", "week_label": {24: "Fast", 48: "Standard", 72: "Slow"}.get(hours, ""), "paused": bool(row.get("paused_at"))}


def _status(snap: GameSnapshot, state: GameState, pid: str) -> str:
    """``out``, ``bye`` or ``healthy`` for a player this week, the way every lineup row in a league says it."""

    real = bool(state.real_teams or state.real_out or state.real_opened)  # a real league: today's team and the public injury list, from the log
    team = state.real_teams[pid] if pid in state.real_teams else snap.players[pid].nfl_team  # empty when the NFL cut him: he shows as without a team
    return ("out" if pid in state.out or pid in state.real_out or state.no_team(pid) else "bye" if int(snap.bye_weeks.get(team, 0)) == state.week else "healthy") if real \
        else "out" if pid in state.out else "bye" if snap.bye_of(pid) == state.week else "healthy"


def lineup_gaps(snap: GameSnapshot, state: GameState, tid: str) -> int:
    """How many of a team's starting slots are empty or hold a hurt player or one on a bye: read from the state a home read already has."""

    return sum(1 for _slot, pid in state.lineups.get(tid, ()) if not pid or _status(snap, state, pid) != "healthy")


def _player(snap: GameSnapshot, state: GameState, pid: str) -> dict[str, Any]:
    p = snap.players[pid]
    team = state.real_teams[pid] if pid in state.real_teams else p.nfl_team
    status = _status(snap, state, pid)
    return {"id": pid, "headshot_id": headshot_id(pid), "name": p.name, "pos": p.pos, "team": team, "status": status,
            **({"weeks_out": state.out[pid]} if pid in state.out else {}), **({"injury": state.real_out[pid]} if pid in state.real_out else {}), **game_grades.grade_fields(snap, pid, state.view_no)}


def _phase(snap: GameSnapshot, state: GameState) -> str:
    if state.status == "complete":
        return "complete"
    return "regular" if state.week <= snap.settings.regular_weeks else "playoffs"


def team_names(snap: GameSnapshot, members: list[Mapping[str, Any]], viewer: str, reported: set[str]) -> dict[str, str]:
    """What this viewer sees each team called. A name hidden after reports (or reported by this viewer) shows as "Team 4"; people
    always see their own."""

    names = {t.tid: t.name for t in snap.teams}
    for m in members:
        tid = str(m.get("tid") or "")
        if tid in names and str(m["user_id"]) != viewer and (m.get("name_review") == "hidden" or tid in reported):
            names[tid] = f"Team {tid}"
    return names


def _tonight(snap: GameSnapshot, state: GameState, tid: str, names: Mapping[str, str]) -> dict[str, Any] | None:
    if state.status == "complete":
        return None
    if state.week <= snap.settings.regular_weeks:
        game = next(((h, a) for h, a in snap.schedule[state.week - 1] if tid in (h, a)), None)
    else:
        alive = list(state.playoff["alive"]) if state.playoff else []
        game = next(((alive[i], alive[i + 1]) for i in range(0, len(alive) - 1, 2)
                     if tid in (alive[i], alive[i + 1]) and None not in (alive[i], alive[i + 1])), None)
        if game is None:
            return {"kind": "bye" if tid in alive else "eliminated", "opponent": None}
    if game is None:
        return {"kind": "bye", "opponent": None}
    opp = game[1] if game[0] == tid else game[0]
    return {"kind": "game", "opponent": {"team_id": opp, "name": names[opp], "is_person": opp in state.seats}, "home": game[0] == tid}


def _last_result(state: GameState, tid: str, names: Mapping[str, str]) -> dict[str, Any] | None:
    if not state.history:
        return None
    last = state.history[-1]
    scores = [{"home": g["home"], "away": g["away"], "home_name": names[g["home"]], "away_name": names[g["away"]],
               "home_pts": g["home_pts"], "away_pts": g["away_pts"]} for g in last["games"]]
    mine = next((g for g in last["games"] if tid in (g["home"], g["away"])), None)
    you = None
    if mine is not None:
        home = mine["home"] == tid
        a, b = (mine["home_pts"], mine["away_pts"]) if home else (mine["away_pts"], mine["home_pts"])
        opp = mine["away"] if home else mine["home"]
        you = {"opponent": names[opp], "your_pts": a, "opp_pts": b, "result": "win" if a > b else "loss" if a < b else "tie"}
    return {"week": last["week"], "kind": last["kind"], "you": you, "scores": scores}


def home(row: Mapping[str, Any], members: list[Mapping[str, Any]], user_id: str, snap: GameSnapshot, state: GameState,
         reported: set[str] = frozenset()) -> dict[str, Any]:
    """League home for a member: day N of 17, the next game time, tonight's matchup, the table and last night's results."""

    mine = next((m for m in members if str(m["user_id"]) == user_id), None)
    tid = str(mine["tid"]) if mine and mine.get("tid") else None
    seat = state.seats.get(tid) if tid else None
    names = team_names(snap, members, user_id, reported)
    standings = [{"rank": r["rank"], "team_id": r["team_id"], "name": names[r["team_id"]], "wins": r["wins"], "losses": r["losses"],
                  "ties": r["ties"], "pf": r["pf"], "pa": r["pa"], "streak": r["streak"], "playoff_seed": r["seed"],
                  "playoff_status": r["playoff_status"], "is_you": r["team_id"] == tid, "is_person": r["team_id"] in state.seats}
                 for r in standing_rows(snap, state)]
    due = row.get("next_due_at")
    season_days = int(row.get("season_days") or SEASON_DAYS)  # the length of a week is data on the row (24, 48 or 72 hours), not a constant
    if row.get("variant") == "gauntlet":
        standings, phase, tonight = _gauntlet_pool(snap, state, standings, names, tid)
    else:
        phase, tonight = _phase(snap, state), _tonight(snap, state, tid, names) if tid else None
    return {
        "league": {"id": row["id"], "name": row["name"], "status": row["status"], "ranked": bool(row.get("ranked")),
                   "season_days": season_days, "day": min(season_days, max(1, state.week)), "week": state.week, "phase": phase,
                   **_friend_summary(row), **_twist_part(row), **({"cadence_hours": int(row["cadence_hours"]), "playoff_teams": int(snap.settings.playoff_teams)} if row.get("variant") == "private" else {}),
                   "game_time_utc": _game_time(row), "next_due_at": due,
                   "commands_close_at": iso(parse_time(due) - timedelta(minutes=CUTOFF_MINUTES)) if due else None,
                   "champion": names[state.champion] if state.champion and row.get("variant") != "gauntlet" else None,
                   "champion_team_id": state.champion or None if row.get("variant") != "gauntlet" else None},
        "you": {"team_id": tid, "team_name": mine["team_name"] if mine else None,
                "name_hidden": bool(mine and mine.get("name_review") == "hidden"),
                "mode": seat["mode"] if seat else None, "roster_size": len(state.rosters[tid]) if tid else 0,
                "record": next((s for s in standings if s["is_you"]), None),
                **_gaps_part(row, snap, state, tid, seat), **away_part(row, state, tid, seat)},
        "tonight": tonight,
        "last_result": _last_result(state, tid, names) if tid else None,
        "standings": standings,
    }


def _ordinal(n: int) -> str:
    return f"{n}{'th' if 10 <= n % 100 <= 20 else {1: 'st', 2: 'nd', 3: 'rd'}.get(n % 10, 'th')}"


def wire_block(snap: GameSnapshot, state: GameState, tid: str) -> dict[str, Any] | None:
    """The viewer's own place in the waiver rule: their spot in a rolling order, or their budget left in a bidding league. None (so the key
    is left out of the answer) in a league that plays the default, which answers exactly as it always did. Never another team's bid."""

    mode = snap.settings.waiver_mode
    if mode == "rolling":
        order = game_wire.order(snap, state)
        place = order.index(tid) + 1 if tid in order else 0
        return {"mode": mode, "place": place, "of": len(order), "text": f"{_ordinal(place)} in the claim order" if place else ""}
    if mode == "bidding":
        total, have = snap.settings.waiver_budget, game_wire.left(snap, state, tid)
        return {"mode": mode, "budget_total": total, "budget_left": have, "text": f"{have} of {total} left"}
    return None


_RESULT_TEXT = {"taken": "Another team got him first", "drop_not_owned": "The player you were dropping is gone", "roster_full": "Your roster was full",
                "over_budget": "Your bid was more than your budget left"}


def transactions(snap: GameSnapshot, state: GameState, tid: str, names: Mapping[str, str], *, limit: int = 40) -> dict[str, Any]:
    """The league's waiver adds, newest first (the winning bid on each one in a bidding league), and what happened to the viewer's OWN claims
    in the last game. A claim that lost is never shown to anyone but its team, and no pending claim or bid is in here at all."""

    mode = snap.settings.waiver_mode
    rows = [t for t in state.transactions if t.get("type") == "waiver" and t.get("team") in names][::-1][:limit]
    items = [{"week": t["week"], "team_id": t["team"], "team_name": names[t["team"]], "is_you": t["team"] == tid,
              "add": _player(snap, state, t["add"]), "drop": _player(snap, state, t["drop"]) if t.get("drop") else None,
              **({"bid": t["bid"]} if mode == "bidding" and t.get("bid") is not None else {})} for t in rows]
    last = state.recaps.get(str(state.week - 1)) or {}
    mine = [{"add": _player(snap, state, r["add"]["id"]), "drop": _player(snap, state, r["drop"]["id"]) if r.get("drop") else None, "ok": bool(r["ok"]),
             "text": "" if r["ok"] else _RESULT_TEXT.get(r.get("reason") or "", "It did not go through"),
             **({"bid": r["bid"]} if mode == "bidding" and r.get("bid") is not None else {})}
            for r in last.get("waivers") or [] if r.get("team_id") == tid and r.get("add")]
    return {"week": state.week, "mode": mode, "you": wire_block(snap, state, tid), "last_night": {"week": state.week - 1, "claims": mine}, "items": items}


def _gauntlet_pool(snap: GameSnapshot, state: GameState, standings: list[dict[str, Any]], names: Mapping[str, str], tid: str | None):
    """(table, phase, tonight) of a Gauntlet pool. It never plays its own playoffs: the table is the pool's regular season (frozen after night 14), the
    top 2 go on, and the engine's weeks 15 to 17 are knockout nights across all pools (gauntlet.py), so nothing here shows the pool's own bracket."""

    from modules.sim.gauntlet_rules import ADVANCE_PER_POOL

    rows = [{**r, "playoff_seed": None, "playoff_status": "in" if r["rank"] <= ADVANCE_PER_POOL else "out"} for r in standings]
    knockout = state.week > snap.settings.regular_weeks
    phase = "complete" if state.status == "complete" else "knockout" if knockout else "regular"
    if tid is None or phase == "complete":
        return rows, phase, None
    return rows, phase, {"kind": "knockout", "opponent": None} if knockout else _tonight(snap, state, tid, names)


def lineup(snap: GameSnapshot, state: GameState, tid: str) -> dict[str, Any]:
    """The viewer's own lineup, bench, waiver claims and AI offers. Nobody else's rows are read."""

    slots = [{"slot": slot, "player": _player(snap, state, pid) if pid else None} for slot, pid in state.lineups[tid]]
    starting = {pid for _, pid in state.lineups[tid] if pid}
    return {
        "week": state.week, "slots": slots,
        "bench": [_player(snap, state, p) for p in state.rosters[tid] if p not in starting],
        "claims": [{"id": c["id"], "add": _player(snap, state, c["add"]), "drop": _player(snap, state, c["drop"]) if c.get("drop") else None,
                    "start_slot": c.get("start_slot"), **({"bid": c["bid"]} if "bid" in c else {})} for c in state.claims if c.get("team") == tid],
        "set_by_hand": bool(state.seats.get(tid, {}).get("manual_week") == state.week),
        **_wire(snap, state, tid),
    }


def _wire(snap: GameSnapshot, state: GameState, tid: str) -> dict[str, Any]:
    block = wire_block(snap, state, tid)
    return {} if block is None else {"wire": block}


FREE_AGENT_POSITIONS = ("QB", "RB", "WR", "TE", "K", "DEF")
FREE_AGENT_PAGE_MAX = 50


def lobby(row: Mapping[str, Any], members: list[Mapping[str, Any]], viewer: str) -> dict[str, Any]:
    """The seats of a league that has not started: each person in sign-up order (the order the teams are dealt), then the open seats an
    AI GM fills. A name hidden after reports shows as "Team N" to everyone but its owner. No user ids, no draft queues."""

    teams = int(row["teams"])
    seated = signup_order([dict(m) for m in members])[:teams]
    seats = []
    for i, m in enumerate(seated, start=1):
        mine = str(m["user_id"]) == viewer
        hidden = m.get("name_review") == "hidden" and not mine
        seats.append({"seat": i, "kind": "person", "name": f"Team {i}" if hidden else m["team_name"], "is_you": mine,
                      "name_hidden": bool(mine and m.get("name_review") == "hidden")})
    seats += [{"seat": i, "kind": "ai", "name": None, "is_you": False, "name_hidden": False} for i in range(len(seated) + 1, teams + 1)]
    return {"seats": seats, "people": len(seated), "ai_seats": teams - len(seated)}


def _roster_of(snap: GameSnapshot, state: GameState, tid: str) -> dict[str, Any]:
    starting = {pid for _, pid in state.lineups[tid] if pid}
    dropping = {c["drop"] for c in state.claims if c.get("team") == tid and c.get("drop")}
    return {"size": len(state.rosters[tid]), "limit": snap.settings.roster_limit,
            "drop_candidates": [{**_player(snap, state, p), "starting": p in starting, "being_dropped": p in dropping} for p in state.rosters[tid]]}


def free_agents(snap: GameSnapshot, state: GameState, tid: str, *, q: str = "", pos: str = "", page: int = 1, page_size: int = 25) -> dict[str, Any]:
    """Players nobody owns, best grade first (a coarse band, never the hidden value), with the viewer's own queued claims and
    the players they could drop. Other people's claims are not here: a player somebody else wants is simply still free."""

    pos = pos.upper()
    if pos and pos not in FREE_AGENT_POSITIONS:
        raise ValueError("pos must be one of " + ", ".join(FREE_AGENT_POSITIONS) + ".")
    needle = q.strip().lower()[:40]
    owned = state.owner_map()
    season = state.view_no
    pids = []
    for pid in snap.pids:
        p = snap.players[pid]
        if pid in owned or state.no_team(pid) or (pos and p.pos != pos):  # a player the NFL cut is not a free agent: nobody can claim a player with no team
            continue
        if needle and needle not in p.name.lower() and needle != p.nfl_team.lower():
            continue
        pids.append(pid)
    pids.sort(key=lambda pid: (-game_grades.sort_key(snap, pid, season), snap.players[pid].name.lower(), pid))
    page_size = max(1, min(FREE_AGENT_PAGE_MAX, page_size))
    page = max(1, page)
    chunk = pids[(page - 1) * page_size: page * page_size]
    mine = {c["add"] for c in state.claims if c.get("team") == tid}
    return {"week": state.week, "items": [{**_player(snap, state, p), "claim_queued": p in mine} for p in chunk], "total": len(pids),
            "page": page, "page_size": page_size, "roster": _roster_of(snap, state, tid), **_wire(snap, state, tid)}
