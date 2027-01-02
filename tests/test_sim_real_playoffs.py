"""The end of a real season: playoffs on NFL weeks 15 to 17, ties, moved games, byes, people who stop playing, corrections and the close.

Every season here is replayed from the 2025 fixtures with a fake clock; the source refuses to read a week's stats before that week settles.
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone

import pytest

from modules.sim import friend_trades as ft
from modules.sim import league_core as core
from modules.sim import real_clock, real_league, real_week
from modules.sim.game_eval import Evaluator
from modules.sim.game_state import GameState, apply_event
from modules.sim.real_data import FileSource
from tests.real_week_support import (GAMES, RETRIEVED, SEASON, START, STATS, Clock, GuardedSource, make_loader, new_real_league, replay, settle_at,
                                     start)
from tests.test_sim_real_waivers import League, cid, no_dashes

UTC = timezone.utc


@pytest.fixture(autouse=True)
def _fresh():
    core.clear_caches()
    yield
    core.clear_caches()


def log(store, lid):
    return [(e["type"], e["week"], e["payload"]) for e in store.load_events(lid, 0)]


def fold(store, lid):
    """The league rebuilt from its log alone, on a snapshot nobody has touched."""

    core.clear_caches()
    snap = store.get_snapshot(lid)
    state = GameState(snap)
    for ev in store.load_events(lid, 0):
        apply_event(state, snap, ev)
    return snap, state


# ------------------------------------------------------------------------------- a whole season, to a champion


@pytest.mark.parametrize("teams,field,rounds", [(8, 4, 2), (10, 6, 3), (12, 6, 3)])
def test_a_full_2025_season_ends_with_a_champion_closes_the_league_and_replays_to_the_same_fingerprint(teams, field, rounds):
    store, lid, source, clock, results = replay(teams=teams)
    row = store.get(lid)
    snap = core.get_snapshot(store, lid)
    state = store.load_state(lid, snap)
    assert snap.settings.playoff_teams == field and snap.settings.regular_weeks == 14 and snap.settings.playoff_weeks == rounds
    last = 14 + rounds
    assert last <= 17 and state.status == "complete" and state.week == last + 1  # week 18 is never used
    assert state.champion and state.champion in state.playoff["seeds"]
    assert row["status"] == "complete" and row["next_due_at"] is None and row["real_phase"] == "complete"
    scored = [e for e in store.load_events(lid, 0) if e["type"] == "week_scored"]
    assert [e["week"] for e in scored] == list(range(1, last + 1))
    assert [e["payload"]["kind"] for e in scored] == ["regular"] * 14 + ["playoff"] * rounds
    assert not [e for e in scored if e["week"] > 17]
    assert [len(e["payload"]["games"]) for e in scored[14:]] == {4: [2, 1], 6: [2, 2, 1]}[field]  # the top seeds skip the first round
    recap = state.recaps[str(last)]
    assert recap["champion"] == state.champion and recap["season_complete"] is True
    # standings, awards and history are there for the finished league
    assert len(recap["standings"]) == teams and state.awards
    # the log alone rebuilds the same league
    cold_snap, cold = fold(store, lid)
    assert cold.digest() == state.digest() and cold.champion == state.champion and cold.rosters == state.rosters and cold.points == state.points
    # a second run of the same season writes the same log
    core.clear_caches()
    again, lid2, *_ = replay(teams=teams)
    assert [t for t in log(again, lid2) if t[0] != "seat_join"] == [t for t in log(store, lid) if t[0] != "seat_join"]
    assert fold(again, lid2)[1].digest() == state.digest()


def test_the_closed_league_refuses_claims_lineups_and_trades_with_a_plain_reason_and_the_timer_leaves_it_alone():
    lg = League(trades=True, rules={"trade_deadline": 10})
    lg.play_to(15)
    assert lg.state().status == "playoffs"
    for w in (15, 16, 17):
        lg.settle(w)
    state = lg.state()
    assert state.status == "complete" and lg.store.get(lg.lid)["status"] == "complete"
    seq = state.seq
    ann = lg.tid("ann")
    for kind, body in (("claim", {"add": lg.free("WR"), "drop": state.rosters[ann][-1]}), ("lineup", {"slots": [list(r) for r in state.lineups[ann]]})):
        out = lg.cmd("ann", kind, datetime(2026, 1, 20, tzinfo=UTC), **body)
        assert out["reason"] == "season_over" and out["message"] == "The season is over, so claims, lineups and trades are closed." and no_dashes(out["message"])
    offer = ft.make_offer(lg.store, lg.lid, "ann", {"command_id": cid(), "expected_week": state.week, "partner": lg.tid("ben"),
                                                    "give": [state.rosters[ann][0]], "get": [state.rosters[lg.tid("ben")][0]]}, datetime(2026, 1, 20, tzinfo=UTC))
    assert offer["reason"] == "league_complete" and offer["message"] == "The season is over."
    assert real_week.claims_note(lg.store, lg.store.get(lg.lid), state) == {}
    got = core.run_pass(lg.store, datetime(2026, 2, 1, tzinfo=UTC), make_loader(lg.inner), real_on=True, real_source=lg.source)
    assert got["ticked"] == [] and got["errors"] == [] and lg.state().seq == seq  # the timer does not look at it again


# ------------------------------------------------------------------------------- ties, in words before and in the recap after


def test_the_rules_say_how_ties_moved_games_byes_absent_people_and_corrections_work_before_any_of_it_matters():
    layout = real_league.season_layout(12, 6)
    keys = [r["key"] for r in layout["rules"]]
    assert keys == ["ties", "postponed", "byes", "away", "corrections", "season_end"]
    text = " ".join(r["text"] for r in layout["rules"])
    assert "tied playoff game goes to the team with the better seed" in text and "never changes a finished week" in text and "never holds up the week" in text
    assert "Nobody is replaced during the playoffs (weeks 15 to 17)" in text and no_dashes(text)
    assert "Nothing is done for you except the draft" in text and "scores the lineup you last set" in text and "replaced by an AI GM" not in text  # a real league is manual unless the commissioner turns a switch on
    assert real_league.options()["layouts"]["12"]["6"]["rules"] == layout["rules"]  # the commissioner reads them while choosing, before the league exists


class _Team:
    def __init__(self, name):
        self.name = name


class _Snap:
    def team(self, tid):
        return _Team(f"Team {tid}")


class _State:
    playoff = {"seeds": ["3", "1", "2", "4"]}


def test_a_tied_playoff_game_goes_to_the_better_seed_and_the_recap_says_so_while_a_regular_season_tie_has_no_row():
    recap = {"kind": "playoff", "scores": [{"home": "1", "away": "4", "home_pts": 101.5, "away_pts": 101.5, "winner": "1"},
                                          {"home": "3", "away": "2", "home_pts": 99.0, "away_pts": 98.0, "winner": "3"}]}
    rows = real_week.tie_notes(_Snap(), _State(), recap)
    assert len(rows) == 1 and rows[0]["winner"] == "1"
    assert rows[0]["text"] == "Tied at 101.50: Team 1 (seed 2) goes through over Team 4 (seed 4) because a tied playoff game goes to the better seed." and no_dashes(rows[0]["text"])
    assert real_week.tie_notes(_Snap(), _State(), {**recap, "kind": "regular"}) == []


def test_the_engine_itself_gives_a_tied_playoff_game_to_the_better_seed():
    from modules.sim import game_engine

    # the rule the recap text describes is the one the engine plays: seeds.index(a) < seeds.index(b) wins a tie.
    # It lives in play_round now (one rule for the weekly run and the season's what-if answers); the weekly run must call it.
    import inspect
    assert "seeds.index(a) < seeds.index(b)" in inspect.getsource(game_engine.play_round)
    assert "play_round(" in inspect.getsource(game_engine._close_week)


# ------------------------------------------------------------------------------- moved games


def games_of(week):
    return [dict(g) for g in FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED).games(SEASON) if int(g["week"]) == week]


def test_a_game_moved_inside_the_week_moves_its_lock_and_the_settle_follows_the_last_kickoff():
    games = games_of(6)
    monday = max(games, key=lambda g: g["kickoff_at"])
    plain = real_clock.week_calendar(games, SEASON, 6)
    monday["kickoff_at"] = "2025-10-15T00:15:00Z"  # moved from Monday night to Tuesday night
    moved = real_clock.week_calendar(games, SEASON, 6)
    assert moved.last_kickoff == datetime(2025, 10, 15, 0, 15, tzinfo=UTC) and moved.settle_at > plain.settle_at and not moved.postponed
    from modules.sim.real_locks import Locks

    before = Locks.from_games(games, 6, datetime(2025, 10, 14, 12, 0, tzinfo=UTC))
    after = Locks.from_games(games, 6, datetime(2025, 10, 15, 0, 20, tzinfo=UTC))
    assert monday["home_team"] not in before.started and monday["home_team"] in after.started  # the lock is at the new kickoff, not the old one


def test_a_game_moved_out_of_the_week_does_not_hold_the_settle_and_its_players_score_zero_with_a_plain_note():
    games = games_of(6)
    thursday = min(games, key=lambda g: g["kickoff_at"])
    games = [g for g in games if g is not thursday]
    held = dict(thursday, status="scheduled", kickoff_at="2025-10-24T00:15:00Z", away_score=None, home_score=None)
    cal = real_clock.week_calendar([*games, held], SEASON, 6)
    assert [g["game_id"] for g in cal.postponed] == [thursday["game_id"]]
    assert cal.settle_at == real_clock.week_calendar(games, SEASON, 6).settle_at  # the week does not wait for it
    assert thursday["home_team"] not in cal.byes and thursday["away_team"] in cal.postponed_teams  # it is not a bye either
    note = cal.postponed_teams[thursday["home_team"]]
    assert "was moved to Thursday, October 23 at 8:15 PM Eastern" in note and no_dashes(note)
    ready = real_clock.readiness(cal, cal.settle_at + timedelta(hours=1), type("S", (), {"lines": {}})())
    assert not any(r.startswith("game_not_final") for r in ready.reasons)


def test_a_game_moved_to_a_later_week_is_in_that_week_only_and_a_cancelled_game_never_blocks_a_settle():
    all_games = [dict(g) for g in FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED).games(SEASON)]
    thursday = min((g for g in all_games if int(g["week"]) == 6), key=lambda g: g["kickoff_at"])
    moved = dict(thursday, week=7, kickoff_at="2025-10-18T17:00:00Z", status="scheduled")
    games = [g for g in all_games if g is not thursday] + [moved]
    six, seven = real_clock.week_calendar(games, SEASON, 6), real_clock.week_calendar(games, SEASON, 7)
    assert thursday["home_team"] in six.byes and thursday["home_team"] not in six.postponed_teams  # nothing of the game is left in week 6
    assert moved["game_id"] in [g["game_id"] for g in seven.games] and thursday["home_team"] not in seven.byes  # and it is in week 7 once
    assert sum(1 for w in range(1, 19) for g in real_clock.week_calendar(games, SEASON, w).games if g["game_id"] == moved["game_id"]) == 1
    # a cancelled game is not waited for
    called_off = [dict(g, status="cancelled", reason="Field not fit to play") if g is thursday else g for g in all_games]
    cal = real_clock.week_calendar(called_off, SEASON, 6)
    ready = real_clock.readiness(cal, cal.settle_at + timedelta(hours=1), type("S", (), {"lines": {}})())
    assert not any(r.startswith("game_not_final") for r in ready.reasons)
    assert thursday["home_team"] in cal.cancelled_teams


class MovedGame:
    """The file source with week 6's Thursday game moved two Thursdays on: not played by the settle, though the stats file still holds its lines."""

    def __init__(self, inner):
        self.inner = inner

    def games(self, season):
        games = [dict(g) for g in self.inner.games(season)]
        first = min((g for g in games if int(g["week"]) == 6), key=lambda g: g["kickoff_at"])
        first.update(status="scheduled", kickoff_at="2025-10-24T00:15:00Z")
        return games

    def week_snapshot(self, season, week):
        return self.inner.week_snapshot(season, week)


def test_a_postponed_games_players_score_zero_in_the_settle_and_the_recap_says_why():
    lg = League(source_factory=MovedGame)
    lg.play_to(6)
    ann = lg.tid("ann")
    seq = lg.state().seq
    lg.settle(6)
    scored = next(e for e in lg.events_after(seq) if e["type"] == "week_scored")
    real = scored["payload"]["real"]
    teams = {"PHI", "NYG"}
    moved = [p for p, o in real["players"].items() if o == "postponed"]
    assert moved and all(lg.snap.players[p].nfl_team in teams or real["teams"].get(p, {}).get("now") in teams for p in moved)
    assert all(scored["payload"]["points"].get(p, 0) == 0 for p in moved) and real["postponed"][0]["text"].startswith("The game was moved to")
    rc = lg.state().recaps["6"]
    assert rc["notes"] and "was not played this week, so its players scored 0" in rc["notes"][0] and no_dashes(rc["notes"][0])
    assert lg.state().week == 7  # and the week settled on time


# ------------------------------------------------------------------------------- byes


def test_a_starter_on_a_bye_is_a_warning_in_the_lineup_and_the_command_answer_and_nothing_is_changed():
    lg = League(rules={"best_lineup": True})
    lg.play_to(5)  # week 5: ATL, CHI, GB and PIT are on a bye
    ann = lg.tid("ann")
    state = lg.state()
    ev = Evaluator(lg.snap, state)
    bye = next(p for p in state.rosters[ann] if ev.on_bye(p, 5) and lg.snap.players[p].pos in ("RB", "WR", "TE", "QB"))
    slots = [list(r) for r in state.lineups[ann]]
    slot = next(i for i, (s, p) in enumerate(slots) if p and lg.snap.players[p].pos == lg.snap.players[bye].pos and s != "BN")
    slots[slot][1] = bye
    out = lg.cmd("ann", "lineup", lg.early(), slots=slots)
    assert out["ok"], out
    assert [w["player_id"] for w in out["bye_warnings"]] == [bye]
    assert out["bye_warnings"][0]["text"] == f"{lg.snap.players[bye].name} is on a bye in week 5, so he scores 0 unless you move him out of your lineup."
    after = lg.state()
    assert [list(r) for r in after.lineups[ann]] == slots  # nothing was moved for the person
    warn = real_week.bye_warnings(lg.snap, after, ann)
    assert [w["player_id"] for w in warn] == [bye] and no_dashes(warn[0]["text"])
    # the same warning on the lineup read
    from modules.sim import league_views as views
    assert views.lineup(lg.snap, after, ann)["slots"][slot]["player"]["id"] == bye


def test_a_seat_on_automatic_never_starts_a_bye_player_when_another_can_start_in_his_place():
    lg = League(rules={"best_lineup": True, "ai_takeover": True})  # an AI GM plays a seat only when the commissioner turned "AI GM takes over" on
    lg.play_to(4)
    ann = lg.tid("ann")
    from modules.sim.game_state import Emitter

    state = lg.state()
    em = Emitter(state, lg.snap)
    em.emit(state.week, "engine", "seat_set", tid=ann, mode="autopilot")  # Ann's seat is played by an AI GM
    lg.store.append_events(lg.lid, em.events)
    lg.settle(4)  # week 5 opens: four teams are on a bye
    state = lg.state()
    ev = Evaluator(lg.snap, state)
    assert state.seats[ann]["mode"] == "autopilot"
    from modules.sim.game_types import slot_positions

    used = {p for _, p in state.lineups[ann] if p}
    for slot, pid in state.lineups[ann]:
        if pid and ev.on_bye(pid, 5):
            spare = [p for p in state.rosters[ann] if p not in used and lg.snap.players[p].pos in slot_positions(slot) and ev.status(p, 5) == "healthy"]
            assert not spare, (slot, lg.snap.players[pid].name)


# ------------------------------------------------------------------------------- people who stop playing


def touch(lg: League, user: str, now=None):
    """Any command counts as being here: set the lineup as it already is."""

    tid = lg.tid(user)
    slots = [list(r) for r in lg.state().lineups[tid]]
    out = lg.cmd(user, "lineup", now or lg.early(), slots=slots)
    assert out["ok"], out


def test_an_absent_person_is_replaced_after_two_weeks_in_a_row_and_takes_the_seat_back_with_any_command():
    lg = League()
    ann, ben = lg.tid("ann"), lg.tid("ben")
    touch(lg, "ann")
    touch(lg, "ben")
    lg.settle(1)
    assert lg.state().seats[ann]["mode"] == "human"
    touch(lg, "ben")  # Ann does nothing in week 2
    lg.settle(2)
    assert lg.state().seats[ann]["mode"] == "human" and lg.state().seats[ann]["missed"] == 1
    touch(lg, "ben")  # nor in week 3
    lg.settle(3)
    state = lg.state()
    assert state.seats[ann]["mode"] == "autopilot" and state.seats[ben]["mode"] == "human"
    touch(lg, "ann")  # back
    assert lg.state().seats[ann]["mode"] == "human"


def test_nobody_is_replaced_during_the_playoffs_for_being_away():
    lg = League()
    ann, ben = lg.tid("ann"), lg.tid("ben")
    for w in range(1, 15):
        touch(lg, "ann")
        touch(lg, "ben")
        lg.settle(w)
    assert lg.state().status == "playoffs" and lg.state().seats[ann]["mode"] == "human"
    count = lg.state().seats[ann]["missed"]
    for w in (15, 16):  # two playoff weeks with nothing from anybody
        lg.settle(w)
        assert lg.state().seats[ann]["mode"] == "human" and lg.state().seats[ben]["mode"] == "human"
        assert lg.state().seats[ann]["missed"] == count
    lg.settle(17)
    assert lg.state().status == "complete"


# ------------------------------------------------------------------------------- corrections


def test_a_stat_correction_after_the_settle_never_changes_a_finished_week():
    class Corrected:
        """After week 3 settled, the provider 'corrects' its stats: every line of weeks 1 to 3 doubles."""

        def __init__(self, inner):
            self.inner, self.read = inner, {}

        def games(self, season):
            return self.inner.games(season)

        def week_snapshot(self, season, week):
            self.read[week] = self.read.get(week, 0) + 1
            snap = self.inner.week_snapshot(season, week)
            if snap is None or week > 3 or self.read[week] == 1:
                return snap
            import dataclasses

            from modules.fantasy_stats_source import WeekSnapshot
            lines = {pid: dataclasses.replace(ln, stats={k: v * 2 for k, v in ln.stats.items()}) for pid, ln in snap.lines.items()}
            return WeekSnapshot(snap.season, snap.week, snap.source, snap.retrieved_at, lines)

    holder = {}

    def factory(inner):
        holder["src"] = Corrected(inner)
        return holder["src"]

    store, lid, source, clock, results = replay(factory, weeks=range(1, 8))
    assert all(holder["src"].read.get(w, 0) == 1 for w in range(1, 8))  # a settled week is read once, so a later correction is never seen
    plain = replay(weeks=range(1, 8))
    assert log(store, lid) == log(plain[0], plain[1])  # the later "corrections" were never looked at


# ------------------------------------------------------------------------------- a crash and a restart at every playoff settle


def run_season(crash_week=None, teams=10):
    inner = FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED)
    clock = Clock(START)
    source = GuardedSource(inner, clock)
    store, lid = new_real_league(inner, teams=teams)
    start(store, lid, inner)
    real_bookkeep = real_week._bookkeep
    for week in range(1, 18):
        clock.now = settle_at(inner, week)
        if week == crash_week:
            def boom(*a, **k):
                raise RuntimeError("the runner died between the log and the league row")

            real_week._bookkeep = boom
            try:
                out = core.run_pass(store, clock.now, make_loader(inner), real_on=True, real_source=source)
            finally:
                real_week._bookkeep = real_bookkeep
            assert out["errors"], out
            clock.now += timedelta(minutes=20)  # the restart: the lease ran out
        out = core.run_pass(store, clock.now, make_loader(inner), real_on=True, real_source=source)
        assert out["errors"] == [], out
        if week == crash_week:
            assert out["ticked"][0]["result"] == "reconciled"
    return store, lid


@pytest.mark.parametrize("crash_week", [15, 16, 17])
def test_a_crash_and_restart_at_a_playoff_settle_gives_the_same_season_as_no_crash(crash_week):
    clean, clean_lid = run_season()
    crashed, lid = run_season(crash_week)
    assert [t for t in log(crashed, lid) if t[0] != "seat_join"] == [t for t in log(clean, clean_lid) if t[0] != "seat_join"]
    state = crashed.load_state(lid, core.get_snapshot(crashed, lid))
    assert state.status == "complete" and state.champion and crashed.get(lid)["status"] == "complete"
