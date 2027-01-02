"""Scenario B: a real NFL league (last season's games and stats, the flag on) played start to finish through the HTTP routes.

    PYTHONPATH=. FANTASYDESK_RANDOM_LEAGUES=1 python -m scripts.e2e.run real --seeds 1 2

The clock is a fake one that moves between kickoffs and settle moments of the 2025 fixture. Rules checked on top of the friends checks:
nothing is automatic except the draft (a person who does nothing keeps what they set; the commissioner switch "Best lineup every week" is off by
default and a hand set lineup always wins), per-player kickoff locks, waivers, trades between people only, settling, standings and the end.
"""

from __future__ import annotations

import io
import os
from datetime import timedelta

from modules.sim import league_core as core
from modules.sim import league_worker, real_clock, real_league
from modules.sim.game_types import slot_positions
from tests import test_sim_end_to_end_friends as friends
from tests import test_sim_end_to_end_kit as kit

ADULT = {"birth_month": 3, "birth_year": 1990}


class _Sink(io.StringIO):
    pass


class RealRun(friends.Run):
    def __init__(self, seed: int, *, teams: int | None = None, humans: int | None = None, verbose: bool = False, fast: bool = False, **_ignored) -> None:
        os.environ["REAL_LEAGUES_ENABLED"] = "1"
        from tests import test_real_league_create as rc

        real_league.SEASONS = (rc.SEASON,)
        self.rc = rc
        super().__init__(seed, teams=teams or 0 or None, humans=humans, draft="auto", verbose=verbose, fast=fast)
        self.teams = teams or self.rng.choice((8, 10, 12))
        self.humans = humans or self.rng.randint(3, min(6, self.teams - 1))
        from modules.sim.league_store import InMemoryLeagueBackend

        self.env = rc.make_app(league_backend=InMemoryLeagueBackend(trades=True))
        self.users = ["host"] + [f"r{seed}u{i}" for i in range(1, self.humans)] + ["late", "stranger"]
        self.api = kit.Api(self.env.client, self.rec, self.users)
        self.clock = rc.Clock(rc.T0) if hasattr(rc, "Clock") else None
        from tests.real_week_support import Clock, GuardedSource

        self.clock = Clock(rc.T0)
        self.source = GuardedSource(self.env.source, self.clock)
        self.real = True
        self.base = "/v1/sim/real-leagues"
        self.join_extra = dict(ADULT)
        self.quiet: str | None = None
        self.away_off = self.rng.random() < 0.5  # the commissioner turns off "AI GM takes over" and "Best lineup every week" before week 1
        self.locked_refusals = 0
        self.locked_accepted = 0

    # ---------------------------------------------------------------- the timer
    def timer(self, moment) -> None:
        self.env.clock[0] = moment
        self.clock.now = moment
        out = _Sink()
        code = league_worker.main([], environ={"REAL_LEAGUES_ENABLED": "1"}, store=self.env.store, pool_loader=self.rc.make_loader(self.env.source),
                                  now=lambda: moment, out=out, real_source=self.source)
        if code != 0:
            self.rec.bad(f"timer pass failed at {moment}: {out.getvalue()[-200:]}")

    # ---------------------------------------------------------------- lobby
    def lobby(self) -> None:
        env, api, rc = self.env, self.api, self.rc
        api.get("/v1/sim/real-leagues/options", "host", where="real options")
        api.get("/v1/sim/real-leagues/draft-options", "host", where="real draft options")
        body = {"name": "Sunday Scaries", "teams": self.teams, "team_name": "Host FC", **ADULT}
        st, out = api.post("/v1/sim/real-leagues", "host", body, where="create real league", expect_ok=True)
        self.code = out["real_league"]["code"]
        C = f"/v1/sim/real-leagues/{self.code}"
        api.get(f"{C}", "stranger", where="real league as stranger")
        api.post("/v1/sim/real-leagues/ZZZZZZ/join", "stranger", {"team_name": "Nope", **ADULT}, where="join wrong code")
        api.post(f"{C}/join", "stranger", {"team_name": "Kid FC", "birth_month": 1, "birth_year": 2020}, where="join under 13")
        for u in self.users[1:self.humans]:
            st, out = api.post(f"{C}/join", u, {"team_name": f"{u} FC"[:24], **ADULT}, where="join real", expect_ok=True)
            if self.rng.random() < 0.3:
                api.post(f"{C}/join", u, {"team_name": f"{u} FC"[:24], **ADULT}, where="join real double tap")
                self.stats.doubles += 1
        api.post(f"{C}/settings", "host", {"scoring": self.rng.choice(["ppr", "half", "std"])}, where="real settings")
        api.post(f"{C}/settings", self.users[1], {"scoring": "std"}, where="real settings as member")
        st, out = api.post(f"{C}/start", "host", where="start real", expect_ok=True)
        self.lid = out["real_league"]["league_id"]
        st, again = api.post(f"{C}/start", "host", where="start real double tap")
        self.stats.doubles += 1
        if not again.get("ok") or again["real_league"]["league_id"] != self.lid:
            self.rec.bad("a second tap on Start did not answer the same real league")
        self.timer(rc.T0)
        if self.row()["status"] != "playing":
            self.rec.bad(f"real league is {self.row()['status']} after the start pass")

    def run_draft(self) -> None:
        pass  # the draft is the one automatic thing in a real league; it ran in the start pass

    # ---------------------------------------------------------------- the season
    def cal(self, week: int):
        return real_clock.week_calendar(self.env.source.games(self.rc.SEASON), self.rc.SEASON, week)

    def seat_quiet_check(self, where: str) -> None:
        """Nothing is automatic: a person who never acted has no seat switched to an AI GM, and the log holds no lineup or claim for their team."""

        if not self.quiet or not self.away_off:
            return  # with the defaults (AI GM takes over: on) an AI GM does run a team whose person is away; see the report
        snap, state = self.state()
        tid = self.tid(self.quiet)
        seat = state.seats.get(tid)
        from modules.sim.game_state import ai_runs

        if seat is None or ai_runs(state, tid):
            self.rec.bad(f"{where}: an AI GM runs the team of a person who did nothing in a real league, with the switch off ({seat})")
        acted = [e for e in self.env.store.load_events(self.lid, 0) if e["actor"] == tid and e["type"] not in ("seat_join", "draft_pick", "draft_queue")]
        if acted:
            self.rec.bad(f"{where}: the log has things done for the person who did nothing: {sorted({e['type'] for e in acted})}")

    def lock_probe(self, u: str, week: int) -> None:
        """After the first kickoff: moving a player whose game has started is refused with words; moving one who has not kicked off goes through."""

        snap, state = self.state()
        tid = self.tid(u)
        if not tid:
            return
        locks = self.locks(week)
        st, lu = self.api.get(self.L("/lineup"), u, where="lineup after kickoff")
        slots = lu.get("slots") or []
        if not slots:
            return
        cur = [[s["slot"], (s.get("player") or {}).get("id")] for s in slots]
        bench = lu.get("bench") or []
        for i, (slot, pid) in enumerate(cur):
            if pid is None:
                continue
            locked_out = locks.player_locked(snap, pid)
            for b in bench:
                if b.get("pos") not in slot_positions(slot):
                    continue
                locked_in = locks.player_locked(snap, b["id"])
                tryp = [list(r) for r in cur]
                tryp[i][1] = b["id"]
                st, out = self.cmd(u, "lineup", week=week, slots=tryp)
                must_refuse = locked_out or locked_in
                if must_refuse and (out.get("ok", True) and not out.get("reason")) and st == 200:
                    self.rec.bad(f"week {week}: a lineup move involving a player whose game had started was accepted ({pid} -> {b['id']})")
                if must_refuse and out.get("reason"):
                    self.locked_refusals += 1
                    if not out.get("message"):
                        self.rec.bad(f"week {week}: the lock refusal '{out.get('reason')}' has no words")
                if not must_refuse and out.get("reason") and out["reason"] not in ("duplicate",):
                    self.rec.bad(f"week {week}: a lineup move between two players who had not kicked off was refused: {out.get('reason')} {out.get('message')}")
                if not must_refuse and not out.get("reason"):
                    self.locked_accepted += 1
                return

    def locks(self, week: int):
        from modules.sim import real_locks

        return real_locks.load(self.env.store, self.row(), week, self.env.clock[0], state=self.state()[1])

    def season(self) -> None:
        env, api, rc = self.env, self.api, self.rc
        humans = [u for u in self.members() if self.tid(u) and u != "host"]
        self.quiet = humans[0] if humans else None
        active = [u for u in self.members() if self.tid(u) and u != self.quiet]
        self.persona = {u: "active" for u in active}
        others = [u for u in humans if u != self.quiet]
        leaver = others[0] if len(others) > 1 else None
        kicked = others[1] if len(others) > 2 else None
        heir = others[-1] if len(others) > 3 else None
        if self.quiet:
            self.persona[self.quiet] = "quiet"
        C = f"/v1/sim/real-leagues/{self.code}"
        weeks = 0
        for week in range(1, 19):
            row = self.row()
            if row["status"] != "playing":
                break
            state = self.state()[1]
            if state.week != week:
                self.rec.bad(f"the league is at week {state.week} when the calendar is at week {week}")
                break
            cal = self.cal(week)
            if cal is None or cal.first_kickoff is None:
                break
            before = cal.first_kickoff - timedelta(hours=3)
            if before <= env.clock[0]:
                before = env.clock[0] + timedelta(minutes=5)
            self.timer(before)  # the worker runs all the time: a pass between the settle and the actions
            if week == 1:
                if self.away_off:
                    api.post(self.L("/commissioner/rules"), self.host, {"ai_takeover": False, "best_lineup": False}, where="switches off", expect_ok=True)
                self.screens("real week 1")
            # people-only trades: an offer to an AI team is refused with words, between people it works
            if week in (2, 3):
                snap, st0 = self.state()
                ai = self.ai_tid()
                me = next((u for u in active if self.tid(u)), None)
                if ai and me:
                    body = {"command_id": self.next_id(me), "expected_week": st0.week, "partner": ai, "give": [st0.rosters[self.tid(me)][0]], "get": [st0.rosters[ai][0]]}
                    s2, out = api.post(self.L("/trades/offer"), me, body, where="offer to an AI team in a real league")
                    if out.get("ok"):
                        self.rec.bad("a real league accepted a trade offer to an AI team")
            if week == 5:
                s2, out = api.post(self.L("/commissioner/rules"), self.host, {"best_lineup": True}, where="switch best lineup on", expect_ok=True)
            if week == 7:
                s2, out = api.post(self.L("/commissioner/rules"), self.host, {"best_lineup": False}, where="switch best lineup off", expect_ok=True)
            if week == 9:
                s2, out = api.post(self.L("/commissioner/rules"), self.host, {"best_lineup": bool(self.rng.random() < 0.5), "free_pickups": True}, where="switch pickups on", expect_ok=True)
            self.mid_season(week, leaver, kicked, heir)
            self.week_actions(week)
            self.check(f"real week {week} before kickoff")
            # after the first kickoff: the lock
            self.timer(cal.first_kickoff + timedelta(hours=1))
            for u in [x for x in self.persona if self.persona[x] == "active"][:2]:
                self.lock_probe(u, week)
            self.timer_due(week, cal)
            weeks += 1
            self.stats.weeks += 1
            self.check(f"real week {week} settled", replay=(weeks % 6 == 0))
            self.seat_quiet_check(f"week {week}")
            if weeks % (8 if self.fast else 4) == 0:
                self.screens(f"real after week {week}")
        self.screens("real season end")
        self.check("real season end", replay=True)
        for p in kit.hand_set_problems(env.store, self.lid, "real"):
            self.rec.bad(p)
        self.stats.seasons = 1

    def timer_due(self, week: int, cal) -> None:
        due = cal.settle_at
        self.timer(due)
        # a pass at the same moment again changes nothing (nothing is settled twice)
        before = len(self.env.store.load_events(self.lid, 0))
        self.timer(due)
        after = len(self.env.store.load_events(self.lid, 0))
        if after != before and self.row()["status"] == "playing":
            self.rec.bad(f"week {week}: a second timer pass at the same moment wrote {after - before} more events")

    def step_time(self) -> bool:  # the friends loop is not used here
        return False

    def epilogue(self) -> None:
        row = self.row()
        if row["status"] != "complete":
            self.rec.bad(f"the real season did not end: status {row['status']} at week {row['current_week']}")
            return
        snap, state = self.state()
        if not state.champion:
            self.rec.bad("real season complete and no champion")
        for u in self.members() + ["stranger"]:
            for p in ("/game/result", "/game/wrapped", "/game/recap", "", "/game/league"):
                st, out = self.api.get(self.L(p), u, where="after the real season")
                if u != "stranger" and out.get("reason") in friends.UNEXPECTED:
                    self.rec.bad(f"{p} after the real season answered {out.get('reason')} to {u}")
        C = f"/v1/sim/real-leagues/{self.code}"
        self.api.get(C, "host", where="real league page after the season")
        self.api.get("/v1/sim/real-leagues/mine", "host", where="real mine")
        self.api.post(f"{C}/leave", self.users[1], where="leave real after the season")
        self.api.delete(C, "host", where="delete real after the season")

    def summary(self) -> dict:
        out = super().summary()
        out["lock_refusals"] = self.locked_refusals
        out["lock_moves_ok"] = self.locked_accepted
        return out


def play(seed: int, **kw):
    r = RealRun(seed, **kw)
    out = r.play()
    return out, r.rec
