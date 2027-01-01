"""Autosub: a starter who does not play his game is replaced by an eligible bench player who did, and the sub's points count.

Where it runs: ``game_engine.run_week`` calls ``apply_autosubs`` once the week's games are played and before ``_close_week`` scores the teams. Nothing else
creates a swap, so a real NFL league (``real_week`` calls ``_close_week`` directly) never gets one. The swaps are written as one ``autosub`` event per team
(before ``week_scored``); a replay only folds that event, it never works a swap out again, so a week already played never changes when a rule or a
projection does.

Who did not play: a lineup slot whose player is not in ``played`` (out, on a bye, suspended, no team, inactive, a benched quarterback), and an empty slot.
A starter who is hurt DURING the game is in ``played`` and keeps his spot and his points.

The choice never reads the points scored. It reads only what a manager knows at kickoff: the pre-game projections, the positions a slot takes, and
whether a bench player played at all.

The switch: ``settings.autosub_v`` (a league or game made with it, or a solo game that took the Realism update), the league's ``autosub`` switch and the
person's own choice in a friends league, the solo game's own ``autosub`` switch. AI teams follow the league.
"""

from __future__ import annotations

from typing import Any, Collection, Mapping

from modules.sim.game_eval import Evaluator
from modules.sim.game_state import Emitter, GameState, apply_swaps, seat_pref, switch_on, team_of
from modules.sim.game_types import GameError, GameSnapshot, slot_positions

REASONS = ("out", "bye", "suspended", "no_team", "inactive", "empty")


def available(snap: GameSnapshot, state: GameState) -> bool:
    """Does this game or league have autosub at all (made with it, updated to it, or a commissioner who turned it on in a league that predates it)?"""

    return bool(snap.settings.autosub_v) or "autosub" in state.switches


def is_real_league(state: GameState) -> bool:
    """A real NFL league (its log carries what the public NFL feeds said). It never gets a sub."""

    return bool(getattr(state, "real_league", False) or state.real_teams or state.real_opened or state.real_locked or state.real_out or state.real_added or state.real_seen is not None)


def league_on(snap: GameSnapshot, state: GameState) -> bool:
    """The league-wide answer: a friends league's commissioner switch (a solo game has no such switch, its own is read in ``team_on``)."""

    return bool(snap.settings.autosub_v or "autosub" in state.switches) and switch_on(state, "autosub", snap)


def team_on(snap: GameSnapshot, state: GameState, tid: str) -> bool:
    """Does the step run for ``tid`` this week? False in every real NFL league, and in every game that never had autosub."""

    if is_real_league(state):
        return False
    if state.seats:  # a friends league: the commissioner's switch, and the person's own choice for their seat (an AI GM's team follows the league)
        if not league_on(snap, state):
            return False
        return seat_pref(state, tid, "autosub") if tid in state.seats else True
    if not snap.settings.autosub_v:
        return False
    if tid == snap.user_team.tid:
        return state.autosub is not False
    return True


def by_commissioner(snap: GameSnapshot, state: GameState) -> bool:
    """A friends league whose commissioner has autosub off (so no seat can turn it on)."""

    return bool(state.seats) and not league_on(snap, state)


def out_reason(state: GameState, ev: Evaluator, pid: str, week: int) -> str:
    """Why a starter who did not play was not in the game: a plain code, read from what was known before kickoff (and ``inactive`` when nothing was)."""

    if not team_of(state, ev.snap, pid):  # the NFL let him go (a real league) or the pool shows no team: nothing to play for
        return "no_team"
    status = ev.status(pid, week)
    if status == "out":
        return "suspended" if state.out_kind.get(pid) == "suspension" else "out"
    if status == "bye":
        return "bye"
    return "inactive"


def reason_text(state: GameState, pid: str, reason: str) -> str:
    """The same reason in plain words (for a box score line)."""

    if reason == "out":
        kind = state.out_kind.get(pid)
        return f"Out ({kind})" if kind else "Out (hurt)"
    return {"bye": "On a bye", "suspended": "Suspended", "no_team": "Has no team", "inactive": "Did not play", "empty": "Empty spot"}.get(reason, "Did not play")


def _eligible(snap: GameSnapshot, slot: str, pid: str) -> bool:
    return snap.players[pid].pos in slot_positions(slot)


def plan_swaps(snap: GameSnapshot, state: GameState, ev: Evaluator, tid: str, played: Collection[str], week: int) -> list[list[Any]]:
    """The swaps for one team, [[slot, out, in, reason], ...] in lineup order. Pure: it reads the lineup, the roster, the chosen backups, the projections
    and the set of players who played, never the points."""

    lineup = state.lineups[tid]
    roster = state.rosters[tid]  # the active roster only: injured reserve and taxi players are never subs
    gone = [(i, slot, pid) for i, (slot, pid) in enumerate(lineup) if not pid or pid not in played]
    if not gone:
        return []
    used = {pid for _, pid in lineup if pid}  # a starter is never a sub, and one bench player fills one spot
    bench = [p for p in roster if p not in used and p in played]
    if not bench:
        return []
    filled: dict[int, tuple[str, str]] = {}
    chosen = state.backups.get(tid) or {}
    # pass 1: the backups the person chose, in lineup order (one who is used, ineligible or did not play is skipped)
    for i, slot, pid in gone:
        b = chosen.get(pid) if pid else None
        if b and b in bench and b not in used and _eligible(snap, slot, b):
            filled[i] = (b, "empty" if not pid else out_reason(state, ev, pid, week))
            used.add(b)
    # pass 2: the best eligible bench player for every slot still open, the narrowest slot first so a flex never takes the only bench player a
    # single-position slot needs. Ties in the projection break by the rest-of-season mean, then by player id (as ``fill_empty_slots`` does).
    rest = sorted((g for g in gone if g[0] not in filled), key=lambda g: (len(slot_positions(g[1])), g[0]))
    for i, slot, pid in rest:
        cands = sorted((p for p in bench if p not in used and _eligible(snap, slot, p)), key=lambda p: (-ev.proj(p, week), -ev.ros_mean(p), p))
        if cands:
            filled[i] = (cands[0], "empty" if not pid else out_reason(state, ev, pid, week))
            used.add(cands[0])
    out = []
    for i, slot, pid in gone:
        if i in filled:
            b, reason = filled[i]
            out.append([slot, pid, b, reason])
    return out


def take_swap(swaps: list[list[Any]], slot: str, pid: Any) -> list[Any] | None:
    """The swap for this lineup row, taken out of ``swaps``: two empty spots of one position are two rows, and one sub fills only one of them."""

    for i, row in enumerate(swaps):
        if row[0] == slot and row[1] == pid:
            return swaps.pop(i)
    return None


def stale_backups(state: GameState, tid: str) -> list[str]:
    """The starters whose chosen backup (or who himself) is no longer on the active roster: traded, dropped, cut or on injured reserve."""

    roster = set(state.rosters[tid])
    return sorted(s for s, b in (state.backups.get(tid) or {}).items() if s not in roster or b not in roster)


def apply_autosubs(em: Emitter, snap: GameSnapshot, state: GameState, ev: Evaluator, played: Mapping[str, Any]) -> dict[str, list[list[Any]]]:
    """The week's sub step (``run_week`` only). Emits a stale backup's clearing and one ``autosub`` event for each team with a swap, and returns
    {tid: swaps} for every team the step ran for (an empty list where nobody had to be replaced), so the recap can say who had no sub."""

    week = state.week
    ran: dict[str, list[list[Any]]] = {}
    if not (snap.settings.autosub_v or "autosub" in state.switches):
        return ran
    for tid in snap.tids:
        if not team_on(snap, state, tid):
            continue
        for starter in stale_backups(state, tid):  # traded or dropped between the pick and the game: ignored, and cleaned up
            em.emit(week, "engine", "backup_set", team=tid, starter=starter, backup=None)
        swaps = plan_swaps(snap, state, ev, tid, played, week)
        ran[tid] = swaps
        if swaps:
            em.emit(week, "engine", "autosub", team=tid, swaps=swaps)
    return ran


class SubMarks:
    """What a recap row says about autosub for one team: {sub pid: (the starter he replaced or None, reason)}, the starters who did not play and got no
    sub, and the words for a reason. Display only."""

    def __init__(self, state: GameState, subs: dict[str, tuple[Any, str]], none: set[str]) -> None:
        self.subs, self.none, self._state = subs, none, state

    def note(self, was: str | None, reason: str) -> str:
        return reason_text(self._state, was, reason) if was else reason_text(self._state, "", "empty")


def recap_marks(state: GameState, ran: Mapping[str, list[list[Any]]], played: Collection[str], week: int) -> dict[str, SubMarks]:
    """For each team the step ran for, the marks its recap rows carry (subs, and starters who did not play and had nobody to replace them)."""

    out: dict[str, SubMarks] = {}
    for tid, swaps in ran.items():
        subs = {b: (was, reason) for _slot, was, b, reason in swaps}
        swapped = {r[1] for r in swaps}
        none = {pid for _s, pid in state.lineups[tid] if pid and pid not in played and pid not in swapped}
        out[tid] = SubMarks(state, subs, none)
    return out


# ----------------------------------------------------------------------------------- the person's choice


def set_backup(em: Emitter, tid: str, starter: str, backup: str | None) -> dict[str, Any]:
    """Pick (or clear, with ``backup`` None) the bench player who fills in for ``starter`` if he does not play. The starter is in the lineup now, the backup is on
    the active roster, not starting, and takes the starter's slot. Nothing is written when it is already so."""

    state, snap = em.state, em.snap
    if state.status in ("drafting", "complete", "offseason"):
        raise GameError("wrong_phase", "Backups can be picked during the season.")
    if not available(snap, state):
        raise GameError("not_available", "Autosub is not on in this game.")
    lineup = state.lineups[tid]
    slot = next((s for s, p in lineup if p == starter), None)
    if slot is None:
        raise GameError("not_a_starter", "Pick a backup for a player in your starting lineup.")
    if backup:
        if backup not in state.rosters[tid] or backup in {p for _, p in lineup if p}:
            raise GameError("bad_backup", "A backup is a player on your bench.")
        if not _eligible(snap, slot, backup):
            raise GameError("bad_backup", f"{snap.players[backup].name} cannot play {slot}.")
    if (state.backups.get(tid) or {}).get(starter) == (backup or None):
        return {"changed": False}
    em.emit(state.week, "user", "backup_set", team=tid, starter=starter, backup=backup or None)
    return {"changed": True}


def set_solo_switch(em: Emitter, on: bool) -> None:
    """A solo game's own autosub switch (an event, so replay and undo see it)."""

    if not (em.snap.settings.autosub_v and not em.state.seats):
        raise GameError("not_available", "Autosub is not on in this game. Take the Realism update to get it.")
    if em.state.autosub is not False and bool(on):
        return
    em.emit(em.state.week, "user", "autosub_set", on=bool(on))


def alert_sentence(snap: GameSnapshot, state: GameState, tid: str) -> str:
    """One plain sentence for a game alert about the last week played: "Autosub put Keller in for Ross." (empty when nobody was swapped in)."""

    rows = ((state.history[-1].get("subs") or {}).get(tid) or []) if state.history else []
    parts = []
    for _slot, out, inn, _reason in rows:
        if out:
            parts.append(f"{snap.players[inn].name} in for {snap.players[out].name}")
        else:
            parts.append(f"{snap.players[inn].name} in an empty spot")
    if not parts:
        return ""
    return "Autosub put " + (parts[0] if len(parts) == 1 else ", ".join(parts[:-1]) + " and " + parts[-1]) + "."


# ----------------------------------------------------------------------------------- what the lineup page reads


def in_now(state: GameState, ev: Evaluator, tid: str, week: int) -> set[str]:
    """The players known to be in before kickoff: a player already out, on a bye, without a team or a quarterback behind the one who plays is not."""

    return {p for p in state.rosters[tid] if ev.status(p, week) == "healthy" and not state.no_team(p) and not ev.sits_behind(p, week)}


def open_warnings(snap: GameSnapshot, state: GameState, ev: Evaluator, tid: str, week: int) -> list[dict[str, Any]]:
    """The lineup spots that still need the person: out, on a bye or empty, and nobody on the bench to step in. With autosub off (or absent) that is every
    such spot, as before. The ONE answer for the lineup page, the header count, the week's checklist, the alerts and the "sim to" stop."""

    from modules.sim.game_actions import lineup_warnings
    from modules.sim.game_lineup_plan import auto_sets, planned_lineup

    if auto_sets(snap, state, tid, week):  # the game sets this week's lineup itself: only a hole it cannot fill is a warning, never last week's lineup
        return lineup_warnings(ev, planned_lineup(snap, state, ev, tid, week), week)
    warnings = lineup_warnings(ev, state.lineups[tid], week)
    if not warnings or not team_on(snap, state, tid):
        return warnings
    covered = plan_swaps(snap, state, ev, tid, in_now(state, ev, tid, week), week)
    return [w for w in warnings if not take_swap(covered, w["slot"], w["player_id"])]


def lineup_block(snap: GameSnapshot, state: GameState, ev: Evaluator, tid: str, week: int, lineup: list[list[Any]] | None = None) -> dict[str, Any] | None:
    """The additive part of the lineup read: ``autosub`` (None when the game has none) and, per starting slot, the chosen backup and the sub who would play now.
    Projections only: a player who is already out or on a bye counts as not playing, and nobody else is judged before the game."""

    if is_real_league(state) or not available(snap, state):
        return None
    on = team_on(snap, state, tid)
    roster = state.rosters[tid]
    chosen = state.backups.get(tid) or {}
    lineup = state.lineups[tid] if lineup is None else lineup  # the page passes the lineup it shows (the week's best one when the game sets it)
    rows: list[dict[str, Any]] = []
    for slot, pid in lineup:
        b = chosen.get(pid) if pid else None
        rows.append({"slot": slot, "backup": b if b in roster else None})
    # who would play now: the same two passes over the players known to be in (a starter already out, on a bye or missing)
    swaps = plan_swaps(snap, state, ev, tid, in_now(state, ev, tid, week), week) if on else []
    for row, (slot, pid) in zip(rows, lineup):
        hit = take_swap(swaps, slot, pid)
        row["sub"] = {"id": hit[2], "reason": hit[3], "note": reason_text(state, pid, hit[3]) if pid else reason_text(state, "", "empty"), "for": pid} if hit else None
    return {"autosub": {"on": on, "by_commissioner": by_commissioner(snap, state)}, "slots": rows}


__all__ = ["available", "team_on", "league_on", "by_commissioner", "is_real_league", "plan_swaps", "apply_autosubs", "recap_marks", "SubMarks", "set_backup",
           "set_solo_switch", "alert_sentence", "lineup_block", "open_warnings", "in_now", "out_reason", "reason_text", "stale_backups", "take_swap", "REASONS"]
