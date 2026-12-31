"""Quick reactions between the two people in a shared league matchup (ranked and friend leagues).

A person picks one short, fixed reaction for the matchup they are in ("Good luck" before the game, "Nice win" after). The server owns the
list: any other id is refused, there is no free text. Reactions are display data only: they are NOT events in the league log, never
enter a digest, a result or a rank, and with ``SIM_REACTIONS_ENABLED`` off nothing here runs (routes answer 404, fields are absent).

* One row per (league, week, seat): the seat of the person who reacted. The row stays with the seat when that person leaves or their
  account is deleted, and is always shown under the seat's team name, never an account. No account id is ever in an answer.
* AI GMs never react and cannot be reacted to: both seats of the matchup must be held by a person who is still in the league.
* Taking a reaction back keeps the row (``reaction_id`` null) so the change counter survives; the counter and a short gap between
  changes are the rate limit.
* A person can mute reactions: they then see none, and cannot send any. The mute is one row in ``sim_reaction_prefs``.
* A missing table hides the feature (the league page keeps working).

See docs/fantasy-sim-api.md and docs/supabase_sim_reactions.sql.
"""

from __future__ import annotations

import os
from datetime import datetime
from typing import Any, Mapping

from modules.sim import league_chat
from modules.sim import league_views as views
from modules.sim.game_state import GameState
from modules.sim.game_types import GameSnapshot
from modules.sim.league_store import GONE, REACTION_PREFS as PREFS, REACTIONS, LeagueStore, _is_id, iso, parse_time
from modules.sim.store import CONFLICT, SimStoreError

ENV_FLAG = "SIM_REACTIONS_ENABLED"

# id, text, when it can be sent: "before" the game, "after" it, or any time.
OPTIONS: tuple[tuple[str, str, str], ...] = (
    ("good_luck", "Good luck", "before"),
    ("lets_go", "Let's go", "before"),
    ("good_game", "Good game", "after"),
    ("nice_win", "Nice win", "after"),
    ("ouch", "Ouch", "after"),
    ("lucky", "Lucky", "after"),
    ("rematch", "Rematch?", "after"),
)
TEXT = {rid: text for rid, text, _ in OPTIONS}
WHEN = {rid: when for rid, _, when in OPTIONS}
MIN_GAP_SECONDS = 2  # a different answer inside this gap is "slow down" (the same answer again is simply accepted)
MAX_CHANGES = 12  # per matchup, counting taking it back
MAX_WEEK = 60


def enabled(environ: Mapping[str, str] | None = None) -> bool:
    value = (environ if environ is not None else os.environ).get(ENV_FLAG, "")
    return str(value).strip().lower() in {"1", "true", "yes", "on"}


def say(reason: str = "", **extra: Any) -> dict[str, Any]:
    return {"ok": not reason, "reason": reason, **extra}


def options() -> list[dict[str, str]]:
    return [{"id": rid, "text": text, "when": when} for rid, text, when in OPTIONS]


# ------------------------------------------------------------------ storage


def _rows(store: LeagueStore, table: str, **kw: Any) -> list[dict[str, Any]]:
    rows, err = store.b.select(table, **kw)
    if err:
        raise SimStoreError(err)
    return rows


def is_muted(store: LeagueStore, user_id: str) -> bool:
    rows = _rows(store, PREFS, filters={"user_id": user_id}, limit=1)
    return bool(rows and rows[0].get("muted"))


def set_muted(store: LeagueStore, user_id: str, muted: bool, now: datetime) -> None:
    values = {"muted": bool(muted), "updated_at": iso(now)}
    rows, err = store.b.update(PREFS, filters={"user_id": user_id}, values=values)
    if err:
        raise SimStoreError(err)
    if rows:
        return
    ok, err = store.b.insert(PREFS, {"user_id": user_id, **values})
    if ok:
        return
    if err != CONFLICT:
        raise SimStoreError(err)
    _, err = store.b.update(PREFS, filters={"user_id": user_id}, values=values)  # a second device wrote first: the latest answer wins
    if err:
        raise SimStoreError(err)


def mute(store: LeagueStore, user_id: str, muted: bool, now: datetime) -> dict[str, Any]:
    set_muted(store, user_id, muted, now)
    return say(muted=muted)


def _week_rows(store: LeagueStore, league_id: str, weeks: list[int]) -> list[dict[str, Any]]:
    if not weeks:
        return []
    return _rows(store, REACTIONS, filters={"league_id": league_id, "week": f"in.({','.join(str(w) for w in sorted(set(weeks)))})"})


# ------------------------------------------------------------------ who and what


def _people(members: list[Mapping[str, Any]]) -> dict[str, Mapping[str, Any]]:
    """The seats held by a person who is in the league, by seat id. Everything else is an AI GM."""

    return {str(m["tid"]): m for m in members if m.get("tid") and m.get("status") not in GONE}


def _current_game(snap: GameSnapshot, state: GameState, tid: str, names: Mapping[str, str]) -> dict[str, str] | None:
    if state.status == "complete":
        return None
    if state.week <= snap.settings.regular_weeks:
        game = next(((h, a) for h, a in snap.schedule[state.week - 1] if tid in (h, a)), None)
        return {"home": game[0], "away": game[1]} if game else None
    tonight = views._tonight(snap, state, tid, names)
    if not tonight or tonight.get("kind") != "game":
        return None
    opp = tonight["opponent"]["team_id"]
    return {"home": tid, "away": opp} if tonight["home"] else {"home": opp, "away": tid}


def matchup(snap: GameSnapshot, state: GameState, tid: str, week: int, names: Mapping[str, str]) -> tuple[str, dict[str, str]] | None:
    """(``before`` or ``after``, the game) for this seat in this week, or None when there is no such game (a bye, a week not played yet)."""

    if week == state.week:
        game = _current_game(snap, state, tid, names)
        return ("before", game) if game else None
    played = next((h for h in state.history if int(h["week"]) == week), None)
    game = next((g for g in played["games"] if tid in (g["home"], g["away"])), None) if played else None
    return ("after", {"home": game["home"], "away": game["away"]}) if game else None


def names_for(store: LeagueStore, league_id: str, members: list[Mapping[str, Any]], viewer: str, snap: GameSnapshot) -> dict[str, str]:
    """Team names as this viewer reads them everywhere else (a hidden or reported name shows as "Team N")."""

    return views.team_names(snap, members, viewer, {str(r["tid"]) for r in store.reports(league_id, reporter_id=viewer)})


def _opponent(game: Mapping[str, str], tid: str) -> str:
    return game["away"] if game["home"] == tid else game["home"]


# ------------------------------------------------------------------ the answer


def block(store: LeagueStore, league_id: str, members: list[Mapping[str, Any]], viewer: str, snap: GameSnapshot, state: GameState,
          names: Mapping[str, str]) -> dict[str, Any]:
    """What the viewer sees: the fixed list, their mute, and one entry per game that can carry a reaction (their own game this week,
    and last week's games: everybody sees how many reactions a game got, only its two people see which). A muted person sees none."""

    muted = is_muted(store, viewer)
    out: dict[str, Any] = {"options": options(), "muted": muted, "matchups": []}
    if muted:
        return out
    people = _people(members)
    mine = next((str(m["tid"]) for m in members if str(m["user_id"]) == viewer and m.get("tid") and m.get("status") not in GONE), None)
    games: list[tuple[int, str, dict[str, str]]] = []
    if mine and (current := _current_game(snap, state, mine, names)):
        games.append((state.week, "before", current))
    if state.history:
        last = state.history[-1]
        games += [(int(last["week"]), "after", {"home": g["home"], "away": g["away"]}) for g in last["games"]]
    rows = _week_rows(store, league_id, [w for w, _, _ in games])
    blocked = _blocked(store, viewer)
    given = {(int(r["week"]), str(r["tid"])): r for r in rows if r.get("reaction_id") in TEXT and str(r.get("user_id") or "") not in blocked}
    for week, when, game in games:
        sides = (game["home"], game["away"])
        count = sum(1 for t in sides if (week, t) in given)
        you = mine in sides
        can = bool(you and mine in people and _opponent(game, mine) in people)
        if not count and not can:
            continue
        entry: dict[str, Any] = {"week": week, "when": when, "home": game["home"], "away": game["away"], "count": count,
                                 "you": you, "can_react": can}
        if can:
            entry["choices"] = [rid for rid, _, w in OPTIONS if w == when or w == "any"]
        if you:
            opp = _opponent(game, mine)
            own, theirs = given.get((week, mine)), given.get((week, opp))
            entry["mine"] = _shown(own["reaction_id"]) if own and str(own.get("user_id") or "") == viewer else None  # not the last manager's
            entry["theirs"] = {**_shown(theirs["reaction_id"]), "from": names[opp]} if theirs else None
        out["matchups"].append(entry)
    return out


def _blocked(store: LeagueStore, viewer: str) -> set[str]:
    """People who blocked the viewer or were blocked by them (league chat): what they sent is not shown. Nothing with chat off."""

    if not league_chat.enabled():
        return set()
    try:
        return league_chat.hidden_users(store, viewer)
    except SimStoreError:
        return set()


def _shown(reaction_id: Any) -> dict[str, str]:
    return {"id": str(reaction_id), "text": TEXT[str(reaction_id)]}


def attach(out: dict[str, Any], store: LeagueStore, league_id: str, members: list[Mapping[str, Any]], viewer: str, snap: GameSnapshot,
           state: GameState) -> None:
    """Add ``reactions`` to a league home answer when the feature is on and its tables exist; otherwise leave the answer untouched."""

    if not enabled():
        return
    try:
        out["reactions"] = block(store, league_id, members, viewer, snap, state, names_for(store, league_id, members, viewer, snap))
    except SimStoreError:
        pass  # the tables are not set up: the feature stays hidden and the league page is exactly what it was


# ------------------------------------------------------------------ sending


def react(store: LeagueStore, league_id: str, viewer: str, week: Any, reaction_id: Any, now: datetime) -> dict[str, Any]:
    """Set (or, with ``reaction_id`` null, take back) the viewer's reaction to their matchup in ``week``. Answers with the new block."""

    from modules.sim import league_core as core

    if isinstance(week, bool) or not isinstance(week, int) or not 1 <= week <= MAX_WEEK:
        raise ValueError("week must be a whole number.")
    if reaction_id is not None and (not isinstance(reaction_id, str) or reaction_id not in TEXT):
        raise ValueError("Unknown reaction.")
    row = store.get(league_id) if _is_id(league_id) else None
    members = store.members([league_id])[league_id] if row is not None else []
    me = next((m for m in members if str(m["user_id"]) == viewer and m.get("status") not in GONE), None)
    if row is None or me is None:
        return say("not_member")
    tid = str(me.get("tid") or "")
    if not tid or row["status"] not in ("playing", "complete"):
        return say("league_not_playing")
    if is_muted(store, viewer):
        return say("reactions_off")
    snap = core.get_snapshot(store, league_id)
    state = store.load_state(league_id, snap)
    names = names_for(store, league_id, members, viewer, snap)
    found = matchup(snap, state, tid, week, names)
    if found is None:
        return say("no_matchup")
    when, game = found
    if _opponent(game, tid) not in _people(members):
        return say("opponent_is_ai")
    if reaction_id is not None and WHEN[reaction_id] not in (when, "any"):
        return say("not_now")
    existing = _rows(store, REACTIONS, filters={"league_id": league_id, "week": week, "tid": tid}, limit=1)
    if existing:
        row0 = existing[0]
        if row0.get("reaction_id") == reaction_id and (reaction_id is None or str(row0.get("user_id") or "") == viewer):
            return say(reactions=block(store, league_id, members, viewer, snap, state, names))  # the same answer again: nothing to do
        if int(row0.get("changes") or 0) >= MAX_CHANGES:
            return say("too_many_changes")
        if (now - parse_time(row0["updated_at"])).total_seconds() < MIN_GAP_SECONDS:
            return say("slow_down")
        _, err = store.b.update(REACTIONS, filters={"league_id": league_id, "week": week, "tid": tid},
                                values={"reaction_id": reaction_id, "user_id": viewer, "changes": int(row0.get("changes") or 0) + 1,
                                        "updated_at": iso(now)})
        if err:
            raise SimStoreError(err)
    elif reaction_id is not None:
        ok, err = store.b.insert(REACTIONS, {"league_id": league_id, "week": week, "tid": tid, "user_id": viewer,
                                             "reaction_id": reaction_id, "changes": 1, "updated_at": iso(now)})
        if not ok and err != CONFLICT:  # a conflict is a second device that wrote first: its answer stands and is shown below
            raise SimStoreError(err)
    return say(reactions=block(store, league_id, members, viewer, snap, state, names))


def current_block(store: LeagueStore, league_id: str, viewer: str) -> dict[str, Any]:
    """The same block, for a refresh."""

    from modules.sim import league_core as core

    row = store.get(league_id) if _is_id(league_id) else None
    members = store.members([league_id])[league_id] if row is not None else []
    if row is None or not any(str(m["user_id"]) == viewer and m.get("status") not in GONE for m in members):
        return say("league_not_found")
    if row["status"] not in ("playing", "complete"):
        return say("league_not_playing")
    snap = core.get_snapshot(store, league_id)
    state = store.load_state(league_id, snap)
    return say(reactions=block(store, league_id, members, viewer, snap, state, names_for(store, league_id, members, viewer, snap)))
