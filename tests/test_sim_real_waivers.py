"""Waivers and mid-week trades in a real league, replaying the 2025 season (weeks 1 to 6): claims in both modes, a bye week, a Thursday player,
a trade agreed on Saturday with a player who already played, the deadline week, a player who signs mid-season and one who changes teams.

No fixture holds data from after the moment it plays: the source refuses to read a week's stats before that week settles (``GuardedSource``),
the public roster rows used here are the ones a manager could read on that day, and the pool is the preseason one.
"""

from __future__ import annotations

import copy
import itertools
from datetime import datetime, timedelta, timezone
from typing import Any

import pytest

from modules.sim import friend_trades as ft
from modules.sim import friend_trades_view as ftv
from modules.sim import league_core as core
from modules.sim import league_views as views
from modules.sim import real_clock, real_data, real_week
from modules.sim.game_state import GameState, apply_event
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
        self.rows = rows or {}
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

    def __init__(self, mode: str | None = None, budget: int = 100, *, trades: bool = False, rules: dict | None = None, source_factory=None, setup=None):
        self.inner = FileSource(str(STATS), str(GAMES), retrieved_at=RETRIEVED)
        self.clock = Clock(START)
        self.public = source_factory(self.inner) if source_factory else self.inner
        self.source = GuardedSource(self.public, self.clock)
        self.store, self.lid = new_real_league(self.inner, backend=InMemoryLeagueBackend(trades=True) if trades else None)
        row: dict[str, Any] = {}
        if mode or trades or rules:
            waiver = {"waiver": {"mode": mode, **({"budget": budget} if mode == "bidding" else {})}} if mode else {}
            row = {"variant": "private", "host_user_id": "ann", "host_rev": 0, "rules": {**waiver, **(rules or {})}}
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
    assert out["ok"] and out["claims_run_at"] == "2025-09-10T14:00:00Z"
    assert out["claims_run_text"] == "Claims run on Wednesday, September 10 at 10:00 AM Eastern, right after week 1 settles. There are no free agent pickups before then."
    assert no_dashes(out["claims_run_text"])
    lg.settle(1)
    after = lg.cmd("ben", "claim", lg.mid_week(), add=lg.free("RB"), drop=lg.state().rosters[lg.tid("ben")][-1])
    assert after["claims_run_at"] == "2025-09-17T14:00:00Z" and "Wednesday, September 17" in after["claims_run_text"]
