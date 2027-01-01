"""The season archive's top scorers count only the weeks a player was in the user's lineup (the definition Wrapped uses)."""

from __future__ import annotations

from modules.sim import game_dynasty as dyn
from modules.sim import game_engine as eng
from modules.sim.game_wrapped_data import player_lines, starter_totals
from tests.test_sim_autosub import new, user_of


def _season(seed=3, credit_v=1):
    snap, state, em = new(seed, 1, mode="dynasty", seasons=3, start_year=2026, rookie_rounds=2, teams=8, user_slot=3, credit_v=credit_v)
    for _ in range(snap.settings.regular_weeks):
        eng.run_week(em, snap, state, seed)
    return snap, state, em


def test_a_star_who_scored_for_another_team_is_not_credited_to_you():
    snap, state, em = _season()
    user = user_of(snap)
    owned = state.owner_map()
    star = next(p for p in snap.pids if p not in owned and snap.players[p].pos == "WR")
    state.points[star] = [50.0] * snap.settings.regular_weeks  # 50 a week for somebody else's team or the wire, never in your lineup
    state.rosters[user].append(star)  # he is on your roster now, at the end
    top = dyn.season_archive(snap, state)["you"]["top_scorers"]
    assert star not in {t["id"] for t in top}
    lines = {a["pid"]: a["pts"] for a in player_lines(snap, state)}
    assert [(t["id"], t["pts"]) for t in top] == [(p, round(lines[p], 1)) for p, _ in sorted(((p, lines[p]) for p in lines), key=lambda x: (-x[1], x[0]))[:3]]


def test_top_scorers_are_the_weeks_in_the_lineup():
    snap, state, _ = _season(5)
    top = dyn.season_archive(snap, state)["you"]["top_scorers"]
    totals = starter_totals(state)
    assert top and all(t["pts"] == round(totals[t["id"]]["pts"], 1) for t in top)
    assert [t["pts"] for t in top] == sorted((t["pts"] for t in top), reverse=True)


def test_a_save_from_before_the_rule_keeps_writing_its_archive_as_it_always_did():
    snap, state, _ = _season(credit_v=0)
    user = user_of(snap)
    owned = state.owner_map()
    star = next(p for p in snap.pids if p not in owned and snap.players[p].pos == "WR")
    state.points[star] = [50.0] * snap.settings.regular_weeks
    state.rosters[user].append(star)
    assert snap.settings.credit_v == 0
    assert dyn.season_archive(snap, state)["you"]["top_scorers"][0]["id"] == star
