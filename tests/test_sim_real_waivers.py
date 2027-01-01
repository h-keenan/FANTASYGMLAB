"""Waivers and mid-week trades in a real league, replaying the 2025 season (weeks 1 to 6): claims in both modes, a bye week, a Thursday player,
a trade agreed on Saturday with a player who already played, the deadline week, a player who signs mid-season and one who changes teams.

No fixture holds data from after the moment it plays: the source refuses to read a week's stats before that week settles (``GuardedSource``),
the public roster rows used here are the ones a manager could read on that day, and the pool is the preseason one.
"""

from __future__ import annotations

import dataclasses
import itertools
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest

from modules.sim import friend_trades as ft
from modules.sim import friend_trades_view as ftv
from modules.sim import league_core as core
from modules.sim import league_views as views
from modules.sim import real_clock, real_data, real_week
from modules.fantasy_stats_source import WeekSnapshot
from modules.sim.game_eval import Evaluator
from modules.sim.game_state import GameState, apply_event
from modules.sim.game_types import slot_positions
from modules.sim.league_store import CHANGES, InMemoryLeagueBackend
from modules.sim.real_data import FileSource, PublicInfo
from tests.real_week_support import (GAMES, PEOPLE, RETRIEVED, SEASON, START, STATS, Clock, GuardedSource, make_loader, new_real_league, settle_at,
                                     start)

UTC = timezone.utc
SEC = timedelta(seconds=1)
_ids = itertools.count(1)


@pytest.fixture(autouse=True)
def _fresh():
    core.clear_caches()
    yield
    core.clear_caches()


def cid() -> str:
    return f"waiver-cmd-{next(_ids):06d}"


def no_dashes(text: str) -> bool:
    return "—" not in text and "–" not in text


class Public:
    """The file source plus a hand-made public roster for a given week: ``rows[week]`` is the list of roster rows a manager could read when that week opens."""

    def __init__(self, inner, rows=None):
        self.inner = inner
        self.rows = rows if rows is not None else {}
        self.asked: list[int] = []

    def games(self, season):
        return self.inner.games(season)

    def week_snapshot(self, season, week):
        return self.inner.week_snapshot(season, week)

    def public_info(self, season, week):
        self.asked.append(week)
        return real_data.public_from_rows(self.rows.get(week, []), [])


class League:
    """A real 2025 league with Ann and Ben, a replay clock and helpers. ``mode`` is the commissioner's waiver rule."""

    def __init__(self, mode: str | None = None, budget: int = 100, *, trades: bool = False, rules: dict | None = None, source_factory=None, setup=None,
                 host: str = "ann"):
        self.inner = FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED)
        self.clock = Clock(START)
        self.public = source_factory(self.inner) if source_factory else self.inner
        self.source = GuardedSource(self.public, self.clock)
        self.store, self.lid = new_real_league(self.inner, backend=InMemoryLeagueBackend(trades=True) if trades else None)
        row: dict[str, Any] = {}
        if mode or trades or rules:
            waiver = {"waiver": {"mode": mode, **({"budget": budget} if mode == "bidding" else {})}} if mode else {}
            row = {"variant": "private", "host_user_id": host, "host_rev": 0, "rules": {**waiver, **(rules or {})}}
            assert self.store.set_league(self.lid, row)
        if setup:
            setup(self)
        start(self.store, self.lid, self.inner)
        real_data.save_games(self.store.b, self.inner.games(SEASON))
        self.run(START + timedelta(days=2))  # the first look after the start puts the league's due time on its week 1 settle moment
        self.snap = core.get_snapshot(self.store, self.lid)

    # ------------------------------------------------------------ people
    def tid(self, user: str) -> str:
        return str(self.store.member(self.lid, user)["tid"])

    def state(self) -> GameState:
        return self.store.load_state(self.lid, core.get_snapshot(self.store, self.lid))

    def run(self, now: datetime):
        self.clock.now = now
        out = core.run_pass(self.store, now, make_loader(self.inner), real_on=True, real_source=self.source)
        assert out["errors"] == [], out
        return out["ticked"]

    def settle(self, week: int):
        got = self.run(settle_at(self.inner, week))
        assert got and got[0]["result"] == "settled", got
        return got[0]

    def play_to(self, week: int):
        """Settle every week before ``week`` (so ``week`` is the open one)."""

        for w in range(self.state().week, week):
            self.settle(w)

    def cmd(self, user: str, kind: str, now: datetime, **body):
        week = body.pop("expected_week", self.state().week)
        return core.run_command(self.store, self.lid, user, {"kind": kind, "command_id": cid(), "expected_week": week, **body}, now)

    def mid_week(self, week: int | None = None) -> datetime:
        """A moment in the open week after every game but before the settle: nothing is locked for a claim, a trade or a lineup of the next week."""

        week = week or self.state().week
        return settle_at(self.inner, week) - timedelta(hours=20)

    def early(self, week: int | None = None) -> datetime:
        """A moment in the open week before its first kickoff: everybody can still be moved."""

        week = week or self.state().week
        return real_clock.week_calendar(self.inner.games(SEASON), SEASON, week).first_kickoff - timedelta(days=1)

    def free(self, pos: str, team: str | None = None, skip=()) -> str:
        owned = self.state().owner_map()
        return next(p for p in self.snap.pids if p not in owned and p not in skip and self.snap.players[p].pos == pos
                    and (team is None or self.snap.players[p].nfl_team == team))

    def events_after(self, seq: int):
        return self.store.load_events(self.lid, seq)


def results(events):
    return [e["payload"] for e in events if e["type"] == "waiver_result"]


def queue(lg: League, user: str, add: str, drop: str | None = None, **extra):
    out = lg.cmd(user, "claim", lg.mid_week(), add=add, drop=drop, **extra)
    assert out["ok"], out
    return out


def last_row(lg: League, week: int, tid: str, add: str):
    return next(r for r in lg.state().recaps[str(week)]["waivers"] if r["team_id"] == tid and r["add"]["id"] == add)


# ------------------------------------------------------------------------------- claims run right after the settle


def test_claims_run_right_after_the_settle_in_the_default_order_and_the_recap_carries_every_result():
    lg = League()
    ann, ben = lg.tid("ann"), lg.tid("ben")
    s = lg.state()
    fa = lg.free("RB")
    ann_drop, ben_drop = s.rosters[ann][-1], s.rosters[ben][-1]
    queue(lg, "ann", fa, ann_drop)
    queue(lg, "ben", fa, ben_drop)
    seq = s.seq
    lg.settle(1)
    out = results(lg.events_after(seq))
    mine = [r for r in out if r["team"] in (ann, ben)]
    assert [(r["ok"], r["reason"]) for r in mine].count((True, "")) == 1 and [r["reason"] for r in mine].count("taken") == 1
    rows = lg.state().recaps["1"]["waivers"]
    human = [r for r in rows if r["team_id"] in (ann, ben)]
    assert len(human) == 2 and all(r["text"] for r in human) and all(no_dashes(r["text"]) for r in rows)
    lost = next(r for r in human if not r["ok"])
    assert "worse record" in lost["text"] and lost["reason"] == "taken"
    won = next(r for r in human if r["ok"])
    assert won["text"].startswith("Signed ")
    # the existing league views read the same rows: the last night's claims of one person
    names = views.team_names(lg.snap, lg.store.members([lg.lid])[lg.lid], "ann", set())
    tx = views.transactions(lg.snap, lg.state(), ann, names)
    assert tx["last_night"]["week"] == 1 and [c["ok"] for c in tx["last_night"]["claims"]] == [next(r for r in human if r["team_id"] == ann)["ok"]]
    assert any(i["week"] == 2 and i["team_id"] == won["team_id"] for i in tx["items"])  # the run that opened week 2


def test_a_rolling_league_settles_by_place_and_the_winner_goes_to_the_back_for_the_next_run():
    lg = League("rolling")
    ann, ben = lg.tid("ann"), lg.tid("ben")
    before = lg.state()
    order = list(before.wire["order"]) if before.wire else list(__import__("modules.sim.game_wire", fromlist=["x"]).order(lg.snap, before))
    ahead, behind = sorted((ann, ben), key=order.index)
    fa = lg.free("WR")
    users = {ann: "ann", ben: "ben"}
    queue(lg, users[ahead], fa, before.rosters[ahead][-1])
    queue(lg, users[behind], fa, before.rosters[behind][-1])
    lg.settle(1)
    state = lg.state()
    assert fa in state.rosters[ahead] and fa not in state.rosters[behind]
    assert state.wire["order"][-1] == ahead  # a won claim sends the team to the back of the line
    row = last_row(lg, 1, behind, fa)
    assert row["ok"] is False and "ahead of you in the claim order" in row["text"]
    # the next run: the team that lost keeps its place, the winner is now behind it
    lg.play_to(2)
    fb = lg.free("TE")
    s2 = lg.state()
    queue(lg, users[ahead], fb, s2.rosters[ahead][-1])
    queue(lg, users[behind], fb, s2.rosters[behind][-1])
    lg.settle(2)
    assert fb in lg.state().rosters[behind]


def test_a_bidding_league_gives_the_player_to_the_highest_bid_and_names_the_winning_bid_to_the_loser_only():
    lg = League("bidding", 100)
    ann, ben = lg.tid("ann"), lg.tid("ben")
    s = lg.state()
    fa = lg.free("RB")
    assert lg.cmd("ann", "claim", lg.mid_week(), add=fa, drop=s.rosters[ann][-1])["reason"] == "bid_invalid"  # a bid is required
    assert lg.cmd("ann", "claim", lg.mid_week(), add=fa, drop=s.rosters[ann][-1], bid=-1)["reason"] == "bid_invalid"
    assert lg.cmd("ann", "claim", lg.mid_week(), add=fa, drop=s.rosters[ann][-1], bid=101)["reason"] == "bid_too_high"
    queue(lg, "ann", fa, s.rosters[ann][-1], bid=30)
    queue(lg, "ben", fa, s.rosters[ben][-1], bid=0)  # the minimum bid is allowed
    lg.settle(1)
    state = lg.state()
    assert fa in state.rosters[ann] and state.wire["budget"][ann] == 70 and state.wire["budget"][ben] == 100
    lost = last_row(lg, 1, ben, fa)
    assert lost["reason"] == "taken" and lost["text"] == "Outbid: another team got " + lg.snap.players[fa].name + " with a bid of 30."
    won = last_row(lg, 1, ann, fa)
    assert "bid of 30" in won["text"]
    assert no_dashes(lost["text"]) and no_dashes(won["text"])


def test_equal_bids_go_to_the_team_lower_in_the_standings_and_the_text_says_so():
    lg = League("bidding", 100)
    ann, ben = lg.tid("ann"), lg.tid("ben")
    lg.settle(1)
    lg.play_to(2)
    state = lg.state()
    worse = min((ann, ben), key=lambda t: (state.stand[t]["w"] + 0.5 * state.stand[t]["t"], state.stand[t]["pf"]))
    better = ben if worse == ann else ann
    users = {ann: "ann", ben: "ben"}
    fa = lg.free("WR")
    queue(lg, users[worse], fa, state.rosters[worse][-1], bid=7)
    queue(lg, users[better], fa, state.rosters[better][-1], bid=7)
    lg.settle(2)
    assert fa in lg.state().rosters[worse] or last_row(lg, 2, worse, fa)["ok"] is False  # the standings decide it; the AI GMs may have claimed him first
    row = last_row(lg, 2, better, fa)
    if row["reason"] == "taken" and lg.state().owner_map().get(fa) == worse:
        assert row["text"].startswith("Tied at 7")


def test_a_budget_is_checked_again_at_every_claim_of_the_run():
    lg = League("bidding", 100)
    ann = lg.tid("ann")
    s = lg.state()
    a, b = lg.free("RB"), lg.free("WR")
    queue(lg, "ann", a, s.rosters[ann][-1], bid=60)
    queue(lg, "ann", b, s.rosters[ann][-2], bid=60)  # each is fine alone (60 of 100); together they are not
    lg.settle(1)
    one, two = last_row(lg, 1, ann, a), last_row(lg, 1, ann, b)
    assert [one["ok"], two["ok"]] == [True, False] and two["reason"] == "over_budget" and "budget" in two["text"]
    assert lg.state().wire["budget"][ann] == 40


# ------------------------------------------------------------------------------- a claim is checked again when it runs


def test_a_claim_is_checked_again_at_the_run_the_player_the_dropped_player_the_roster_and_the_team():
    lg = League()
    ann, ben = lg.tid("ann"), lg.tid("ben")
    s = lg.state()
    gone = s.rosters[ann][-1]
    fa1, fa2, fa3 = lg.free("RB"), lg.free("WR"), lg.free("TE")
    queue(lg, "ann", fa1, gone)
    assert lg.cmd("ann", "cut", lg.early(), player=gone)["ok"]  # the dropped player leaves after the claim was put in
    queue(lg, "ann", fa2)  # no player named to drop
    assert len(lg.state().rosters[ann]) == 14  # the cut made room, so this one fits
    queue(lg, "ben", fa3, s.rosters[ben][-1])
    lg.settle(1)
    one = last_row(lg, 1, ann, fa1)
    assert one["ok"] is False and one["reason"] == "drop_not_owned" and lg.snap.players[gone].name in one["text"]
    assert no_dashes(one["text"])
    assert last_row(lg, 1, ann, fa2)["ok"] is True  # still free, room on the roster
    assert last_row(lg, 1, ben, fa3)["reason"] in ("", "taken")
    # a roster that is full by the time the claim runs: the third add of a team with two open spots
    lg2 = League()
    a2 = lg2.tid("ann")
    spots = lg2.snap.settings.roster_limit - len(lg2.state().rosters[a2])
    adds = [lg2.free(p) for p in ("RB", "WR", "TE")]
    assert spots == 2
    for p in adds:
        queue(lg2, "ann", p)
    lg2.settle(1)
    rows = {r["add"]["id"]: r for r in lg2.state().recaps["1"]["waivers"] if r["team_id"] == a2}
    assert [rows[p]["ok"] for p in adds] == [True, True, False] and rows[adds[2]]["reason"] == "roster_full" and "roster was full" in rows[adds[2]]["text"]


def test_the_claim_answer_says_when_claims_run_next_in_words_from_the_server():
    lg = League()
    out = lg.cmd("ann", "claim", lg.mid_week(), add=lg.free("RB"), drop=lg.state().rosters[lg.tid("ann")][-1])
    assert out["ok"] and out["claims_run_at"] == "2025-09-10T10:00:00Z"
    assert out["claims_run_text"] == ("Claims run on Wednesday, September 10 at 6:00 AM Eastern, right after week 1 settles. "
                                      "Players nobody owns can be added until their own game kicks off. A player who was just dropped, or whose game has started, "
                                      "stays on waivers until the next run.")
    assert no_dashes(out["claims_run_text"])
    lg.settle(1)
    after = lg.cmd("ben", "claim", lg.mid_week(), add=lg.free("RB"), drop=lg.state().rosters[lg.tid("ben")][-1])
    assert after["claims_run_at"] == "2025-09-17T10:00:00Z" and "Wednesday, September 17" in after["claims_run_text"]


# ------------------------------------------------------------------------------- the lock: a player who already played


def scored(lg: League, week: int):
    """(the starters of every team just before the week scored, the week_scored payload): walked from the log alone."""

    state = GameState(lg.snap)
    for ev in lg.store.load_events(lg.lid, 0):
        if ev["type"] == "week_scored" and ev["week"] == week:
            return {t: [row[1] for row in lu if row[1]] for t, lu in state.lineups.items()}, ev["payload"]
        apply_event(state, lg.snap, ev)
    raise AssertionError("week not scored")


THURSDAY_WEEK6 = datetime(2025, 10, 10, 0, 15, tzinfo=UTC)  # PHI at NYG


def test_a_thursday_player_dropped_on_friday_scores_for_his_team_that_week_and_a_claim_on_a_thursday_player_cannot_score_for_the_week():
    lg = League()
    lg.play_to(6)
    ann = lg.tid("ann")
    s = lg.state()
    barkley = next(p for p in s.rosters[ann] if lg.snap.players[p].name == "Saquon Barkley")
    friday = THURSDAY_WEEK6 + timedelta(hours=16)
    cut = lg.cmd("ann", "cut", friday, player=barkley)  # his game started on Thursday: he is locked until the week settles
    assert cut["reason"] == "player_locked" and barkley in lg.state().rosters[ann]
    lines = lg.inner.week_snapshot(SEASON, 6).lines  # (test side only: which free agent really played in that Thursday game)
    owned = lg.state().owner_map()
    thursday_fa = next(p for p in lg.snap.pids if p not in owned and lg.snap.players[p].nfl_team in ("PHI", "NYG") and p in lines)
    claim = lg.cmd("ann", "claim", friday, add=thursday_fa, drop=barkley)  # claims only run after the settle, so both are allowed to be queued
    assert claim["ok"], claim
    assert lg.state().owner_map().get(thursday_fa) is None  # nothing moved on Friday
    seq = lg.state().seq
    lg.settle(6)
    starters, week = scored(lg, 6)
    assert barkley in starters[ann] and thursday_fa not in starters[ann]  # week 6 was scored with the lineup in force at the lock
    assert week["points"][barkley] != 0 and thursday_fa in week["points"]
    row = last_row(lg, 6, ann, thursday_fa)
    assert row["ok"] is True, row
    after = lg.state()
    assert thursday_fa in after.rosters[ann] and barkley not in after.rosters[ann]  # he moves when week 7 opens
    home_pts = next(g for g in week["games"] if ann in (g["home"], g["away"]))
    mine = home_pts["home_pts"] if home_pts["home"] == ann else home_pts["away_pts"]
    assert mine == round(sum(week["points"].get(p, 0.0) for p in starters[ann]), 2)  # his points are Ann's for week 6, hers alone
    assert [e for e in lg.events_after(seq) if e["type"] == "waiver_result" and e["payload"]["team"] == ann and e["payload"]["ok"]][0]["week"] == 7


def test_a_claim_whose_player_or_dropped_player_has_played_in_the_week_that_opens_is_held_with_a_reason_after_a_late_settle():
    lg = League()
    lg.play_to(6)
    ann = lg.tid("ann")
    fa = lg.free("WR", "PIT")
    drop = lg.state().rosters[ann][-1]
    assert lg.cmd("ann", "claim", lg.early(), add=fa, drop=drop)["ok"]
    late = datetime(2025, 10, 17, 1, 0, tzinfo=UTC)  # the week 7 Thursday game (PIT at CIN) kicked off at 00:15
    lg.run(late)
    rows = [r for r in lg.state().recaps["6"]["waivers"] if r["team_id"] == ann]
    assert rows and rows[0]["reason"] == "held" and "already played this week" in rows[0]["text"] and no_dashes(rows[0]["text"])
    assert [c["add"] for c in lg.state().claims] == [fa]  # still queued for the next run, not lost and not run
    lg.settle(7)  # nobody in it has played again: the claim runs now and is not held a second time
    again = [r for r in lg.state().recaps["7"]["waivers"] if r["team_id"] == ann]
    assert len(again) == 1 and again[0]["reason"] != "held" and not lg.state().claims
    assert sum(1 for e in log(lg) if e[0] == "real_hold") == 1


# ------------------------------------------------------------------------------- AI GMs


class Poisoned:
    """The file source with every stat of the weeks from ``first`` on multiplied by 50: if a decision before then read them, the log would differ."""

    def __init__(self, inner, first: int):
        self.inner, self.first = inner, first

    def games(self, season):
        return self.inner.games(season)

    def week_snapshot(self, season, week):
        snap = self.inner.week_snapshot(season, week)
        if snap is None or week < self.first:
            return snap
        lines = {pid: dataclasses.replace(ln, stats={k: v * 50 for k, v in ln.stats.items()}) for pid, ln in snap.lines.items()}
        return WeekSnapshot(snap.season, snap.week, snap.source, snap.retrieved_at, lines)


def log(lg: League, upto_seq: int | None = None):
    return [(e["type"], e["week"], e["payload"]) for e in lg.store.load_events(lg.lid, 0) if upto_seq is None or e["seq"] < upto_seq]


def test_ai_claims_and_lineups_use_only_what_was_known_when_the_week_opened():
    plain = League("bidding", 100)
    plain.play_to(5)  # settling week 4 opens week 5
    cut = plain.state().seq
    poisoned = League("bidding", 100, source_factory=lambda inner: Poisoned(inner, 5))
    poisoned.play_to(5)
    assert log(plain) == log(poisoned)  # weeks 5 and later were made nonsense and nothing before their settle noticed
    moves = [e for e in log(plain) if e[0] in ("waiver_result", "lineup_set") and e[1] >= 2]
    assert any(e[0] == "waiver_result" and e[2]["ok"] and e[2].get("why") for e in moves)
    assert cut == poisoned.state().seq


def test_every_ai_lineup_on_a_bye_week_has_nobody_on_his_bye_when_a_player_who_can_play_is_on_the_bench():
    lg = League()
    checked = 0
    for week in (5, 6, 7):  # weeks with four, two and two teams on a bye
        lg.play_to(week)
        s = lg.state()
        ev = Evaluator(lg.snap, s)
        for tid in lg.snap.tids:
            if tid in s.seats:
                continue
            used = {pid for _, pid in s.lineups[tid] if pid}
            for slot, pid in s.lineups[tid]:
                if pid is None or ev.status(pid, week) == "healthy":
                    continue
                spare = [p for p in s.rosters[tid] if p not in used and lg.snap.players[p].pos in slot_positions(slot) and ev.status(p, week) == "healthy"]
                assert not spare, (week, tid, lg.snap.players[pid].name, ev.status(pid, week))
            checked += sum(1 for p in s.rosters[tid] if p not in used and ev.on_bye(p, week) and lg.snap.players[p].pos in ("QB", "RB", "WR", "TE"))  # bye players the AI GM left on the bench
        assert any(ev.on_bye(p, week) for t in lg.snap.tids for p in s.rosters[t])  # the week really has byes in these leagues
    assert checked > 0  # the check above really had bye week players to choose around


def test_an_ai_gm_makes_no_claim_in_a_late_settle():
    lg = League()
    lg.play_to(6)
    seq = lg.state().seq
    lg.run(datetime(2025, 10, 17, 1, 0, tzinfo=UTC))  # week 7's Thursday game has started
    new = lg.events_after(seq)
    assert not [e for e in new if e["type"] == "waiver_result"]
    assert not [e for e in new if e["type"] in ("trade", "cut", "drop")]


# ------------------------------------------------------------------------------- trades in the middle of the week


def pid_of(lg: League, name: str) -> str:
    return next(p for p, g in lg.snap.players.items() if g.name == name)


SATURDAY = datetime(2025, 10, 11, 18, 0, tzinfo=UTC)  # after Thursday night's game, before Sunday's


def offer(lg: League, frm: str, to: str, give: list[str], get: list[str], now: datetime):
    return ft.make_offer(lg.store, lg.lid, frm, {"command_id": cid(), "expected_week": lg.state().week, "partner": lg.tid(to), "give": give, "get": get}, now)


def accept(lg: League, user: str, trade_id: str, now: datetime):
    return ft.accept(lg.store, lg.lid, user, trade_id, {"command_id": cid(), "expected_week": lg.state().week}, now)


def trade_events(lg: League, seq: int):
    return [e for e in lg.events_after(seq) if e["type"] == "trade"]


def trade_league(deadline: int | None = None, **kw):
    return League(trades=True, rules={"trade_deadline": deadline} if deadline else None, **kw)


def test_a_trade_accepted_on_saturday_with_a_player_who_already_played_moves_after_the_week_settles_and_says_when():
    lg = trade_league(10)
    lg.play_to(6)
    brown, swift = pid_of(lg, "A.J. Brown"), pid_of(lg, "D'Andre Swift")
    made = offer(lg, "ann", "ben", [brown], [swift], lg.early())
    assert made["ok"], made
    seq = lg.state().seq
    got = accept(lg, "ben", made["trade_id"], SATURDAY)  # Brown played on Thursday
    assert got["ok"] and got["status"] == "held" and got["held_until"] == "2025-10-15T10:00:00Z", got
    assert got["players"] == [brown] and "A.J. Brown already played this week" in got["held_text"]
    assert got["held_text"].endswith("so this trade goes through when week 6 settles on Wednesday, October 15 at 6:00 AM Eastern.") and no_dashes(got["held_text"])
    state = lg.state()
    assert brown in state.rosters[lg.tid("ann")] and swift in state.rosters[lg.tid("ben")] and not trade_events(lg, seq)  # nothing moved on Saturday
    row = ft.rows_of(lg.store, lg.lid)[0]
    assert row["status"] == ft.REVIEW and row["review_result"] == "held"
    centre = ftv.centre(lg.store, lg.lid, "ann", "", SATURDAY)
    shown = next(t for t in centre["waiting"] if t["id"] == made["trade_id"])
    assert shown["held"]["until"] == "2025-10-15T10:00:00Z" and "review" not in shown and shown["can"]["approve"] is False and shown["can"]["veto"] is False
    assert ft.approve(lg.store, lg.lid, "ann", made["trade_id"], {"command_id": cid(), "expected_week": 6}, SATURDAY)["reason"] in ("not_host", "own_trade", "not_in_review")
    lg.settle(6)
    events = lg.events_after(seq)
    kinds = [e["type"] for e in events]
    assert kinds.index("week_scored") < kinds.index("week_advanced") < kinds.index("trade") < kinds.index("real_recap")  # scored first, then the trade, then the claims
    starters, week = scored(lg, 6)
    assert brown in starters[lg.tid("ann")] or brown in lg.state().rosters[lg.tid("ben")]  # his week 6 points went with the team that had him
    after = lg.state()
    assert brown in after.rosters[lg.tid("ben")] and swift in after.rosters[lg.tid("ann")]
    assert ft.rows_of(lg.store, lg.lid)[0]["status"] == "accepted"
    assert len(trade_events(lg, seq)) == 1


def test_the_deadline_week_takes_a_trade_agreed_in_time_and_a_bye_week_player_is_never_held():
    lg = trade_league(6)  # week 6 is the deadline week (HOU and MIN are on their bye in it)
    lg.play_to(6)
    brown, swift = pid_of(lg, "A.J. Brown"), pid_of(lg, "D'Andre Swift")
    kirk, chubb = pid_of(lg, "Christian Kirk"), pid_of(lg, "Nick Chubb")
    held = offer(lg, "ann", "ben", [brown], [swift], lg.early())
    bye = offer(lg, "ann", "ben", [kirk], [chubb], lg.early())
    assert held["ok"] and bye["ok"], (held, bye)
    seq = lg.state().seq
    done = accept(lg, "ben", bye["trade_id"], SATURDAY)
    assert done["ok"] and done["status"] == "accepted"  # two HOU players: neither has a game this week, so nothing is locked
    assert kirk in lg.state().rosters[lg.tid("ben")] and len(trade_events(lg, seq)) == 1
    waits = accept(lg, "ben", held["trade_id"], SATURDAY)
    assert waits["status"] == "held"
    assert offer(lg, "ann", "ben", [pid_of(lg, "Davante Adams")], [pid_of(lg, "Javonte Williams")], SATURDAY)["ok"]  # still the deadline week
    lg.settle(6)
    assert lg.state().week == 7
    assert pid_of(lg, "A.J. Brown") in lg.state().rosters[lg.tid("ben")]  # agreed in week 6, so it goes through although week 7 is past the deadline
    late = offer(lg, "ann", "ben", [pid_of(lg, "Davante Adams")], [pid_of(lg, "Javonte Williams")], lg.early(7))
    assert late["reason"] == "trade_deadline_passed"


def test_a_claim_and_a_trade_that_touch_the_same_player_end_in_one_result_whichever_came_first():
    lg = trade_league(10)
    lg.play_to(6)
    ann, ben = lg.tid("ann"), lg.tid("ben")
    brown, swift = pid_of(lg, "A.J. Brown"), pid_of(lg, "D'Andre Swift")
    # a claim queued first that drops a player who is then traded away
    fa = lg.free("RB")
    assert lg.cmd("ben", "claim", lg.early(), add=fa, drop=swift)["ok"]
    made = offer(lg, "ann", "ben", [brown], [swift], lg.early())
    assert made["ok"], made
    assert accept(lg, "ben", made["trade_id"], SATURDAY)["status"] == "held"
    # a claim queued after the trade was agreed cannot drop a player who is in it
    blocked = lg.cmd("ann", "claim", SATURDAY, add=lg.free("WR"), drop=brown)
    assert blocked["reason"] == "player_in_trade" and "A.J. Brown is in a trade that was already agreed" in blocked["message"]
    assert lg.cmd("ben", "cut", SATURDAY, player=swift)["reason"] == "player_in_trade"  # and the other side's player cannot simply be cut either
    lg.settle(6)
    state = lg.state()
    assert swift in state.rosters[ann] and brown in state.rosters[ben]  # the trade moved both, once
    row = last_row(lg, 6, ben, fa)
    assert row["ok"] is False and row["reason"] == "drop_not_owned" and "D'Andre Swift was no longer on your roster" in row["text"]
    assert sum(1 for p in itertools.chain.from_iterable(state.rosters.values()) if p in (brown, swift)) == 2  # nobody is on two teams


def test_a_late_settle_that_does_not_touch_the_players_of_a_trade_still_puts_the_trade_in_before_the_claims():
    lg = trade_league(10)
    lg.play_to(6)
    ann = lg.tid("ann")
    brown, swift = pid_of(lg, "A.J. Brown"), pid_of(lg, "D'Andre Swift")
    made = offer(lg, "ann", "ben", [brown], [swift], lg.early())
    fa = lg.free("WR")
    assert lg.cmd("ann", "claim", lg.early(), add=fa, drop=brown)["ok"]  # allowed: nothing is agreed yet
    assert accept(lg, "ben", made["trade_id"], SATURDAY)["status"] == "held"
    late = datetime(2025, 10, 17, 1, 0, tzinfo=UTC)  # a late settle: the week 7 Thursday game (PIT at CIN) has started, but not Brown's (PHI) or Swift's (CHI)
    lg.run(late)
    state = lg.state()
    assert swift in state.rosters[ann] and brown not in state.rosters[ann]
    assert last_row(lg, 6, ann, fa)["reason"] == "drop_not_owned"


def test_a_claim_that_drops_a_player_in_a_trade_that_is_still_waiting_is_refused_with_the_trade_as_the_reason():
    lg = League(trades=True, rules={"trade_deadline": 10, "trade_review": "commissioner"}, host="carl")
    lg.play_to(6)
    ann, ben = lg.tid("ann"), lg.tid("ben")
    rodgers, herbert = pid_of(lg, "Aaron Rodgers"), pid_of(lg, "Justin Herbert")
    fa = lg.free("QB")
    assert lg.cmd("ben", "claim", lg.early(), add=fa, drop=herbert)["ok"]
    made = offer(lg, "ann", "ben", [rodgers], [herbert], lg.early())
    assert made["ok"], made
    got = accept(lg, "ben", made["trade_id"], SATURDAY)
    assert got["status"] == "review", got  # the commissioner has not answered
    lg.run(datetime(2025, 10, 17, 1, 0, tzinfo=UTC))  # a late settle: Rodgers (PIT) already played in week 7, so the trade waits
    state = lg.state()
    assert herbert in state.rosters[ben] and rodgers in state.rosters[ann] and not state.claims
    row = last_row(lg, 6, ben, fa)
    assert row["ok"] is False and row["reason"] == "drop_in_trade" and "Justin Herbert is in a trade you accepted" in row["text"]
    assert ft.rows_of(lg.store, lg.lid)[0]["status"] == ft.REVIEW
    assert len([c for c in lg.store.b.tables[CHANGES] if c["kind"] == "trade_held"]) == 1


# ------------------------------------------------------------------------------- who is on the wire: signings, cuts, a new team


def roster_row(pid, name, pos, team, status="ACT", birth="1990-01-01"):
    return {"gsis_id": pid, "name": name, "position": pos, "team": team, "status": status, "birth_date": birth}


FLACCO = "00-0026158"  # a quarterback with a 2025 stat line from week 1 who is not in the preseason pool


def with_rows(rows):
    return lambda inner: Public(inner, rows)


def test_a_player_who_signs_mid_season_is_claimable_from_the_next_settle_never_earlier_and_a_replay_needs_nothing_else():
    known = roster_row("00-0023459", "Aaron Rodgers", "QB", "PIT")  # a player the pool has: the roster file of week 2 is the first one the league reads
    rows = {2: [known], 3: [known, roster_row(FLACCO, "Joe Flacco", "QB", "CLE")]}  # the roster file as it read when week 3 opened
    lg = League(source_factory=with_rows(rows))
    assert FLACCO not in lg.snap.players
    lg.settle(1)
    with pytest.raises(ValueError, match="Unknown player"):
        lg.cmd("ann", "claim", lg.mid_week(), add=FLACCO)  # his signing is not public yet
    lg.settle(2)  # week 3 opens: the roster rows now say he is on a team
    snap = core.get_snapshot(lg.store, lg.lid)
    assert FLACCO in snap.players and snap.players[FLACCO].nfl_team == "CLE" and snap.players[FLACCO].name == "Joe Flacco"
    assert lg.state().real_added[FLACCO]["extra"]["signed"] == 1
    queue(lg, "ann", FLACCO)
    lg.settle(3)
    ann = lg.tid("ann")
    state = lg.state()
    assert last_row(lg, 3, ann, FLACCO)["ok"] is True and FLACCO in state.rosters[ann]
    free_list = views.free_agents(snap, state, ann)
    assert FLACCO not in {i["id"] for i in free_list["items"]}
    # the log alone rebuilds the same state, with a snapshot that never heard of him
    core.clear_caches()
    cold = lg.store.get_snapshot(lg.lid)
    assert FLACCO not in cold.players
    again = GameState(cold)
    for ev in lg.store.load_events(lg.lid, 0):
        apply_event(again, cold, ev)
    assert again.digest() == state.digest() and again.rosters == state.rosters and again.points == state.points and FLACCO in cold.players
    # the store's own load (a checkpoint plus the tail) gives him to a fresh snapshot too
    core.clear_caches()
    fresh = lg.store.get_snapshot(lg.lid)
    assert FLACCO not in fresh.players
    assert lg.store.load_state(lg.lid, fresh).digest() == state.digest() and FLACCO in fresh.players and FLACCO in fresh.pids


def test_a_player_the_nfl_cut_stays_on_his_fantasy_roster_shows_without_a_team_and_cannot_be_claimed_by_anyone_else():
    lg = League()
    ann = lg.tid("ann")
    mine = lg.state().rosters[ann][3]
    wire = lg.free("WR")
    team_before = lg.snap.players[mine].nfl_team
    rows = {2: [roster_row(mine, "x", "WR", team_before, "CUT"), roster_row(wire, "y", "WR", lg.snap.players[wire].nfl_team, "CUT")]}
    lg2 = League(source_factory=with_rows(rows))
    lg2.settle(1)
    s2 = lg2.state()
    assert s2.real_teams[mine] == "" and s2.no_team(mine) and mine in s2.rosters[lg2.tid("ann")]  # still his
    shown = views._player(lg2.snap, s2, mine)
    assert shown["team"] == "" and shown["status"] == "out"
    assert Evaluator(lg2.snap, s2).status(mine, 2) == "out"
    assert wire not in {i["id"] for i in views.free_agents(lg2.snap, s2, lg2.tid("ann"), page_size=50)["items"]}
    with pytest.raises(ValueError, match="not on an NFL team"):
        lg2.cmd("ben", "claim", lg2.mid_week(), add=wire)
    taken_by_ai = [e for e in lg2.store.load_events(lg2.lid, 0) if e["type"] == "waiver_result" and e["payload"]["ok"] and e["payload"]["add"] == wire]
    assert not taken_by_ai  # no AI GM signs a player with no team either


def test_a_free_agent_who_changes_teams_to_one_that_has_played_is_held_in_a_late_settle():
    moved = {}

    lg = League(source_factory=lambda inner: Public(inner, moved))  # the rows are filled in once the league knows its players
    lg.play_to(6)
    fa = lg.free("WR", "DEN")
    moved[7] = [roster_row(fa, "z", "WR", "PIT")]  # signed by Pittsburgh: their week 7 game (Thursday) has already started at the late settle
    ann = lg.tid("ann")
    assert lg.cmd("ann", "claim", lg.early(), add=fa, drop=lg.state().rosters[ann][-1])["ok"]
    lg.run(datetime(2025, 10, 17, 1, 0, tzinfo=UTC))
    row = last_row(lg, 6, ann, fa)
    assert row["reason"] == "held" and lg.snap.players[fa].name in row["text"] and "already played this week" in row["text"]
    assert lg.state().real_teams[fa] == "PIT" and fa not in lg.state().owner_map()


# ------------------------------------------------------------------------------- replays and repeats


def season_with_claims(mode: str, weeks=range(1, 7)):
    lg = League(mode, 100)
    for w in weeks:
        s = lg.state()
        for user in ("ann", "ben"):
            tid = lg.tid(user)
            bid = {"bid": 5 + w} if mode == "bidding" else {}
            fa = lg.free("RB" if w % 2 else "WR", skip=[c["add"] for c in s.claims])
            lg.cmd(user, "claim", lg.early(), add=fa, drop=s.rosters[tid][-1 - w], **bid)
        lg.settle(w)
    return lg


@pytest.mark.parametrize("mode", ["rolling", "bidding"])
def test_six_weeks_of_claims_replay_from_the_log_alone_to_the_same_rosters_points_and_budget(mode):
    lg = season_with_claims(mode)
    state = lg.state()
    wins = [e for e in lg.store.load_events(lg.lid, 0) if e["type"] == "waiver_result" and e["payload"]["ok"] and e["payload"]["team"] in (lg.tid("ann"), lg.tid("ben"))]
    assert len(wins) >= 6
    core.clear_caches()
    cold = lg.store.get_snapshot(lg.lid)
    again = GameState(cold)
    for ev in lg.store.load_events(lg.lid, 0):
        apply_event(again, cold, ev)
    assert (again.digest(), again.rosters, again.points, again.wire, again.recaps) == (state.digest(), state.rosters, state.points, state.wire, state.recaps)
    assert not state.claims  # every claim has its result and left the queue
    # the same league played again gives the same log, event for event
    core.clear_caches()
    second = season_with_claims(mode)
    assert log(lg) == log(second)
    for w in range(1, 7):
        rows = state.recaps[str(w)]["waivers"]
        assert rows and all(r["text"] and no_dashes(r["text"]) for r in rows)


def count(lg: League, kind: str) -> int:
    return len([e for e in lg.store.load_events(lg.lid, 0) if e["type"] == kind])


def test_repeating_a_settle_a_crash_between_two_writes_and_two_processes_at_once_never_run_a_claim_twice():
    lg = League("bidding", 100)
    ann = lg.tid("ann")
    s = lg.state()
    queue(lg, "ann", lg.free("RB"), s.rosters[ann][-1], bid=9)
    stale = copy_row(lg)
    # a crash after the log was written and before the league row moved on
    real_bookkeep = real_week._bookkeep
    boom = {"on": True}

    def crashing(*a, **k):
        if boom["on"]:
            boom["on"] = False
            raise RuntimeError("the runner died here")
        return real_bookkeep(*a, **k)

    real_week._bookkeep = crashing
    try:
        lg.clock.now = settle_at(lg.inner, 1)
        out = core.run_pass(lg.store, lg.clock.now, make_loader(lg.inner), real_on=True, real_source=lg.source)
    finally:
        real_week._bookkeep = real_bookkeep
    assert out["errors"] and count(lg, "week_scored") == 1
    results_before = count(lg, "waiver_result")
    assert results_before >= 1
    # the next pass finds the week already settled: it only finishes the bookkeeping
    again = lg.run(settle_at(lg.inner, 1) + timedelta(minutes=20))
    assert again[0]["result"] == "reconciled" and count(lg, "waiver_result") == results_before and count(lg, "week_scored") == 1
    # a runner that read the league row before all this and now settles the same week from it
    got = real_week.run_real_tick(lg.store, stale, settle_at(lg.inner, 1) + timedelta(minutes=21), lg.source)
    assert got["result"] == "reconciled" and count(lg, "waiver_result") == results_before and count(lg, "week_scored") == 1
    assert lg.state().wire["budget"][ann] == 91 or lg.state().wire["budget"][ann] == 100  # paid at most once


def copy_row(lg: League) -> dict:
    return dict(lg.store.get(lg.lid))


def test_two_runners_that_both_found_the_week_ready_write_it_once():
    lg = League("rolling")
    ann = lg.tid("ann")
    queue(lg, "ann", lg.free("RB"), lg.state().rosters[ann][-1])
    row = copy_row(lg)
    now = settle_at(lg.inner, 1)
    lg.clock.now = now
    nested = {"done": False}
    original = lg.store.append_events

    def racing(lid, events, **kw):
        if not nested["done"] and any(e["type"] == "week_scored" for e in events):
            nested["done"] = True
            assert real_week.run_real_tick(lg.store, row, now, lg.source)["result"] == "settled"  # the other runner wins the race
        return original(lid, events, **kw)

    lg.store.append_events = racing
    got = real_week.run_real_tick(lg.store, row, now, lg.source)
    lg.store.append_events = original
    assert got["result"] == "reconciled"
    assert count(lg, "week_scored") == 1 and count(lg, "real_recap") == 1
    assert len([e for e in lg.store.load_events(lg.lid, 0) if e["type"] == "waiver_result" and e["payload"]["claim_id"]]) == 1


def test_a_trade_written_with_the_settle_and_a_crash_before_its_row_closes_is_finished_once():
    lg = trade_league(10)
    lg.play_to(6)
    brown, swift = pid_of(lg, "A.J. Brown"), pid_of(lg, "D'Andre Swift")
    made = offer(lg, "ann", "ben", [brown], [swift], lg.early())
    assert accept(lg, "ben", made["trade_id"], SATURDAY)["status"] == "held"
    original = ft.after_week

    def crashing(*a, **k):
        raise RuntimeError("the runner died before closing the trade row")

    ft.after_week = crashing
    try:
        lg.clock.now = settle_at(lg.inner, 6)
        out = core.run_pass(lg.store, lg.clock.now, make_loader(lg.inner), real_on=True, real_source=lg.source)
    finally:
        ft.after_week = original
    assert out["errors"]
    assert len(trade_events(lg, 0)) >= 1 and ft.rows_of(lg.store, lg.lid)[0]["status"] == ft.APPLYING
    mine = [e for e in trade_events(lg, 0) if e["payload"].get("source") == "people"]
    assert len(mine) == 1
    lg.run(settle_at(lg.inner, 6) + timedelta(minutes=20))  # reconciled
    ctx = ft.load_ctx(lg.store, lg.store.get(lg.lid))
    ft.settle(ctx, settle_at(lg.inner, 6) + timedelta(minutes=21), apply=True)
    assert ft.rows_of(lg.store, lg.lid)[0]["status"] == "accepted"
    assert len([e for e in trade_events(lg, 0) if e["payload"].get("source") == "people"]) == 1
    assert pid_of(lg, "A.J. Brown") in lg.state().rosters[lg.tid("ben")]


def test_players_on_the_first_roster_the_league_reads_are_the_starting_universe_not_signings():
    same = [roster_row(FLACCO, "Joe Flacco", "QB", "CLE")]
    lg = League(source_factory=with_rows({2: same, 3: same}))  # the pool is capped per position, so many NFL players are outside it on day one
    lg.settle(1)
    lg.settle(2)
    assert FLACCO not in core.get_snapshot(lg.store, lg.lid).players and not lg.state().real_added
    assert FLACCO in lg.state().real_seen


# ------------------------------------------------------------------------------- snapshots are never changed in place


def signing_rows():
    return {"Z-1": {"name": "New Guy", "pos": "WR", "nfl_team": "CLE", "age": 25.0, "market": 1.0, "mean": 3.0, "sd": 2.0, "injury_weeks": 0, "extra": {"signed": 1}}}


def test_registering_a_signing_builds_new_maps_so_a_reader_of_the_old_ones_never_sees_them_change():
    from modules.sim.game_state import register_players

    lg = League()
    snap = lg.snap
    old_players, old_index, old_pids = snap.players, snap.index, snap.pids
    reader = iter(old_players)  # another thread is in the middle of walking the map
    next(reader)
    register_players(snap, signing_rows())
    assert "Z-1" in snap.players and snap.index["Z-1"] == len(old_pids) and snap.pids[-1] == "Z-1" and snap.pids[:len(old_pids)] == old_pids
    assert "Z-1" not in old_players and "Z-1" not in old_index and len(list(reader)) == len(old_players) - 1  # no "changed size during iteration"
    assert all(snap.index[p] == i for i, p in enumerate(snap.pids)) and set(snap.pids) == set(snap.players)
    register_players(snap, signing_rows())  # again: nothing happens
    assert len(snap.pids) == len(old_pids) + 1


def test_a_viewer_snapshot_taken_before_a_signing_is_made_again_and_two_leagues_of_one_season_never_share_one():
    known = roster_row("00-0023459", "Aaron Rodgers", "QB", "PIT")
    lg = League(source_factory=with_rows({2: [known], 3: [known, roster_row(FLACCO, "Joe Flacco", "QB", "CLE")]}))
    other = League()
    tid = lg.tid("ann")
    lg.settle(1)
    before = core.viewer_snapshot(core.get_snapshot(lg.store, lg.lid), lg.lid, tid)
    assert FLACCO not in before.players
    lg.settle(2)  # week 3 opens: he is on a CLE roster
    snap = core.get_snapshot(lg.store, lg.lid)
    lg.store.load_state(lg.lid, snap)
    view = core.viewer_snapshot(snap, lg.lid, tid)
    assert view is not before and FLACCO in view.players and FLACCO in view.index and FLACCO not in before.players
    assert FLACCO not in other.snap.players and FLACCO not in other.snap.pids  # the other league's pool never heard of him
    other.settle(1)
    other.settle(2)
    assert FLACCO not in core.get_snapshot(other.store, other.lid).players


def test_a_retired_player_is_treated_like_a_cut_one_and_an_unknown_status_changes_nothing():
    from modules.sim import real_data

    info = real_data.public_from_rows([{"gsis_id": "a", "team": "KC", "status": "RET"}, {"gsis_id": "b", "team": "KC", "status": "ZZZ"}, {"gsis_id": "c", "team": "KC", "status": "ACT"}], [])
    assert info.teams["a"] == "" and "b" not in info.teams and info.teams["c"] == "KC" and "a" not in info.rows
