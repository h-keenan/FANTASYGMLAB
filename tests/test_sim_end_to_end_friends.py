"""Scenario A: a friends league (Fantasy Sim) played start to finish through the HTTP routes, by people who behave like people.

    PYTHONPATH=. FANTASYDESK_RANDOM_LEAGUES=1 python -m scripts.e2e.run friends --seeds 3

One call plays one league: lobby, invite, joins (with double taps), settings, start, draft (auto or live), every week of the season with lineups,
waivers, trades between people and with AI teams, people who go quiet, leave, are removed, join late, commissioner handover, playoffs,
champion; then leaving and deleting. After every step the invariants in ``kit`` are checked and every screen a person can reach is asked for.
"""

from __future__ import annotations

import random
import json
import threading
from datetime import timedelta
from types import SimpleNamespace

from modules.sim import draft_room
from modules.sim.game_types import slot_positions
from modules.sim import league_core as core
from modules.sim.league_store import InMemoryLeagueBackend, parse_time
from tests import test_sim_end_to_end_kit as kit
from tests import test_sim_friend_leagues as fl
from tests.test_sim_friend_leagues import hdr

TEAM_CHOICES = (8, 8, 10, 12, 14)
# Screens the navigation offers a member of a started league. A screen answering ok false with one of these reasons is a defect.
SCREENS = ("", "/game", "/game/home", "/game/lineup", "/lineup", "/free-agents", "/transactions", "/game/league", "/game/league/rosters", "/game/recap",
           "/game/players", "/trades", "/game/inbox", "/game/block", "/game/picks")
UNEXPECTED = {"wrong_phase", "internal_error", "error", "unavailable"}
# Reasons a screen may answer with at a phase, because the page itself says so (for example a result before the end).
EXPECTED = {"no_recap", "not_complete", "not_dynasty", "draft_not_available", "not_drafting", "dynasty_only"}


class Run:
    def __init__(self, seed: int, *, teams: int | None = None, humans: int | None = None, draft: str | None = None, verbose: bool = False, fast: bool = False) -> None:
        self.seed = seed
        self.fast = fast
        self._checks = 0
        self.rng = random.Random(seed)
        self.teams = teams or self.rng.choice(TEAM_CHOICES)
        self.humans = humans or self.rng.randint(3, min(7, self.teams - 1))
        self.draft = draft or self.rng.choice(["auto", "live"])
        self.week_hours = self.rng.choice([24, 24, 48])
        self.env = fl.make_app(pro=("host",), league_backend=InMemoryLeagueBackend(trades=True))
        self.rec = kit.Recorder()
        self.users = ["host"] + [f"p{seed}u{i}" for i in range(1, self.humans)] + ["late", "stranger"]
        self.api = kit.Api(self.env.client, self.rec, self.users)
        self.code = ""
        self.lid = ""
        self.cid = 0
        self.stats = SimpleNamespace(leagues=1, seasons=0, weeks=0, trades=0, claims=0, lineups=0, doubles=0, races=0, screens=0)
        self.verbose = verbose
        self.persona: dict[str, str] = {}
        self.host = "host"
        self.real = False
        self.bidding = False
        self.join_extra: dict = {}
        self.base = "/v1/sim/lobbies"  # (a real league keeps its people under /real-leagues)

    # ---------------------------------------------------------------- plumbing
    def log(self, *a) -> None:
        if self.verbose:
            print(*a)

    def next_id(self, user: str) -> str:
        self.cid += 1
        return f"e2e-{self.seed}-{self.cid:06d}-{user}"[:64]

    def L(self, path: str = "") -> str:
        return f"/v1/sim/leagues/{self.lid}{path}"

    def state(self):
        snap = core.get_snapshot(self.env.store, self.lid)
        return snap, self.env.store.load_state(self.lid, snap)

    def row(self):
        return self.env.store.get(self.lid)

    def tid(self, user: str) -> str | None:
        m = self.env.store.member(self.lid, user)
        return str(m["tid"]) if m and m.get("tid") else None

    def check(self, where: str, *, replay: bool = False, agree: bool = True) -> None:
        for p in kit.league_problems(self.env.store, self.lid, where, replay=replay):
            self.rec.bad(p)
        self._checks += 1
        if agree and not (self.fast and self._checks % 4):  # fast (the pytest): the screens are compared every fourth check
            snap, state = self.state()
            viewer = next((u for u in self.members() if self.tid(u)), None)
            if viewer:
                for p in kit.agreement_problems(self.api, self.L(), viewer, state, snap, where):
                    self.rec.bad(p)
                for p in kit.more_agreement_problems(self.api, self.L(), viewer, self.tid(viewer), state, snap, where, self.rng):
                    self.rec.bad(p)

    def members(self) -> list[str]:
        return [u for u in self.users if self.env.store.member(self.lid, u)]

    def ok(self, method: str, path: str, user: str, body=None, where: str = ""):
        return self.api.call(method, path, user, body, where=where or f"{method} {path}", expect_ok=True)

    def cmd(self, user: str, kind: str, *, command_id: str | None = None, week: int | None = None, **args):
        snap, state = (None, None)
        if week is None:
            week = self.row()["current_week"] if False else self.state()[1].week
        body = {"kind": kind, "command_id": command_id or self.next_id(user), "expected_week": week, **args}
        return self.api.post(self.L("/commands"), user, body, where=f"command {kind}")

    # ---------------------------------------------------------------- lobby
    def lobby(self) -> None:
        env, api, rng = self.env, self.api, self.rng
        body = {"name": "Sunday Scaries", "visibility": "invite", "week_hours": self.week_hours, "teams": self.teams, "team_name": "Host FC"}
        st, out = api.post("/v1/sim/lobbies", "host", body, where="create lobby", expect_ok=True)
        self.code = out["lobby"]["code"]
        C = f"/v1/sim/lobbies/{self.code}"
        api.get("/v1/sim/lobbies/options", "host", where="lobby options")
        # a stranger with a wrong code, and with the right one (the invite link card)
        api.get("/v1/sim/lobbies/preview/ZZZZZZ", "stranger", where="preview wrong code")
        api.get(f"/v1/sim/lobbies/preview/{self.code}", "stranger", where="invite card")
        api.post("/v1/sim/lobbies/ZZZZZZ/join", "stranger", {"team_name": "Nope"}, where="join wrong code")
        for u in self.users[1:self.humans]:
            st, out = api.post(f"{C}/join", u, {"team_name": f"{u} FC"[:24]}, where="join", expect_ok=True)
            if rng.random() < 0.3:  # a double tap: the same person joins again, and is not seated twice
                st, again = api.post(f"{C}/join", u, {"team_name": f"{u} FC"[:24]}, where="join double tap")
                self.stats.doubles += 1
                if again.get("ok") and len(view_members(api, C, "host")) != len({m['team_name'] for m in view_members(api, C, "host")}):
                    self.rec.bad("double tap on join seated a person twice")
        api.get(C, "stranger", where="lobby as stranger")
        api.get("/v1/sim/lobbies/mine", "host", where="lobby mine")
        api.get(f"{C}/commissioner", "host", where="lobby commissioner")
        api.get(f"{C}/commissioner", self.users[1], where="lobby commissioner as member")
        api.get(f"{C}/draft-queue", self.users[1], where="draft queue")
        # a member leaves and comes back before the start; the host renames the league; a member renames their team
        u = self.users[1]
        api.post(f"{C}/leave", u, where="leave lobby", expect_ok=True)
        api.post(f"{C}/join", u, {"team_name": f"{u} Back"[:24]}, where="rejoin lobby", expect_ok=True)
        api.post(f"{C}/commissioner/rename", "host", {"name": "Friday Night Lights"}, where="lobby rename", expect_ok=True)
        api.post(f"{C}/team-name", u, {"team_name": f"{u} Again"[:24]}, where="team name", expect_ok=True)
        st, got = api.post(f"{C}/settings", self.host, {"scoring": rng.choice(["ppr", "half", "std"])}, where="lobby settings")
        api.post(f"{C}/settings", u, {"scoring": "std"}, where="lobby settings as member")
        if rng.random() < 0.7:
            C = self.churn(C)
        if self.draft == "live":
            st, got = api.post(f"{C}/settings", self.host, {"draft": {"type": "live", "start_at": "2027-01-04T14:00:00Z", "seconds": 60}}, where="live draft settings", expect_ok=True)
        st, out = api.post(f"{C}/start", self.host, where="start", expect_ok=True)
        self.lid = out["lobby"]["league_id"]
        st, again = api.post(f"{C}/start", self.host, where="start double tap")
        self.stats.doubles += 1
        if not again.get("ok") or again["lobby"]["league_id"] != self.lid:
            self.rec.bad(f"a second tap on Start did not answer the same league: {again.get('reason')}")
        api.post(f"{C}/join", "late", {"team_name": "Late FC"}, where="join after start")  # an open seat or a plain refusal
        r = core.run_pass(env.store, env.clock[0], fl.loader, open_weekly=False)
        if r["errors"]:
            self.rec.bad(f"start pass errors {r['errors']}")

    def random_rules(self) -> dict:
        """A different league each time: scoring and lineup choices, playoff size, trade deadline and review, the waiver rule."""

        rng = self.rng
        from modules.sim import friend_rules

        body: dict = {"settings": {"scoring": rng.choice(["ppr", "half", "std"]), "te_premium": rng.choice([0.0, 0.5, 1.0]), "superflex": rng.random() < 0.3,
                                   "wr_slots": rng.choice([2, 3]), "flex_type": rng.choice(["flex", "rb_wr"]), "include_k": rng.random() < 0.8,
                                   "include_def": rng.random() < 0.4, "tiebreaker": rng.choice(["points_for", "head_to_head"]), "bench": rng.choice([4, 6, 8, 10])},
                      "playoff_teams": rng.choice(friend_rules.PLAYOFF_CHOICES[self.teams]), "trade_deadline": rng.choice([*friend_rules.TRADE_DEADLINE_WEEKS, "none"]),
                      "trade_review": rng.choice(list(friend_rules.TRADE_REVIEWS)), "waiver_mode": rng.choice(["worst", "rolling", "bidding"])}
        if body["waiver_mode"] == "bidding":
            body["waiver_budget"] = rng.choice([100, 200])
        self.bidding = body["waiver_mode"] == "bidding"
        return body

    def churn(self, C: str) -> str:
        """Commissioner tools before the start: public or private, a new code, remove and invite back, game time, hand the role over. Returns the lobby path in use."""

        api, rng = self.api, self.rng
        u1, u2 = self.users[1], self.users[min(2, self.humans - 1)]
        st, blk = api.get(f"{C}/commissioner", "host", where="lobby commissioner block", expect_ok=True)
        seats = {x["team_name"]: x["team_id"] for x in (blk.get("commissioner") or {}).get("seats", [])}
        api.post(f"{C}/commissioner/visibility", "host", {"visibility": "public"}, where="lobby public", expect_ok=True)
        st, pub = api.get("/v1/sim/lobbies", "stranger", where="public lobbies")
        if not any(l.get("code") == self.code for l in pub.get("lobbies") or []):
            self.rec.bad("a lobby made public is not in the public list")
        api.post(f"{C}/commissioner/visibility", "host", {"visibility": "invite"}, where="lobby invite only", expect_ok=True)
        st, pub = api.get("/v1/sim/lobbies", "stranger", where="public lobbies after")
        if any(l.get("code") == self.code for l in pub.get("lobbies") or []):
            self.rec.bad("a lobby turned back to invite only is still in the public list")
        api.post(f"{C}/commissioner/game-time", "host", {"game_hour": 18}, where="lobby game time")
        if u2 != u1 and u2 in [m for m in self.users]:
            tid2 = next((v for k, v in seats.items() if k.startswith(u2)), None)
            if tid2:
                api.post(f"{C}/commissioner/teams/{tid2}/remove", "host", where="lobby remove", expect_ok=True)
                st, out = api.post(f"{C}/join", u2, {"team_name": "Sneaky FC"}, where="removed person joins again")
                if out.get("ok"):
                    self.rec.bad("a person the commissioner removed rejoined without an invite")
                elif not out.get("message"):
                    self.rec.bad(f"removed person refused without words: {out.get('reason')}")
                api.get(f"/v1/sim/lobbies/{self.code}", u2, where="removed person views the lobby")
                api.post(f"{C}/commissioner/teams/{tid2}/invite-back", "host", where="lobby invite back")
                api.post(f"{C}/join", u2, {"team_name": f"{u2} Again"[:24]}, where="joins after invite back", expect_ok=True)
        st, out = api.post(f"{C}/commissioner/new-code", "host", where="lobby new code", expect_ok=True)
        new = (out.get("lobby") or {}).get("code") or out.get("code")
        if new and new != self.code:
            st, old = api.post(f"/v1/sim/lobbies/{self.code}/join", "stranger", {"team_name": "Old Link"}, where="join with the old code")
            if old.get("ok"):
                self.rec.bad("the old code still lets people in after a new code was made")
            self.code = new
            C = f"/v1/sim/lobbies/{new}"
        if rng.random() < 0.5:
            tid1 = next((m["team_id"] for m in (api.get(f"{C}/commissioner", "host", where="seats")[1].get("commissioner") or {}).get("seats", []) if m["team_name"].startswith(u1)), None)
            if tid1:
                api.post(f"{C}/commissioner/teams/{tid1}/make-commissioner", "host", where="lobby hand over", expect_ok=True)
                st, out = api.post(f"{C}/settings", "host", {"scoring": "std"}, where="settings by the old host")
                if out.get("ok"):
                    self.rec.bad("the old host could still change settings after handing the league over")
                self.host = u1
        return C

    # ---------------------------------------------------------------- draft
    def run_draft(self) -> None:
        env = self.env
        row = self.row()
        if self.draft != "live":
            return
        from tests import test_sim_live_draft as ld

        people = [u for u in self.members() if self.tid(u)]
        snap, state = self.state()
        self.persona = {u: ("quiet" if i % 4 == 3 else "active") for i, u in enumerate(people)}
        self.screens("before the draft starts")
        env.clock[0] = ld.GO + timedelta(seconds=5)
        total = snap.settings.teams * snap.settings.rounds
        paused = False
        guard = 0
        n = 0
        while state.status == "drafting" and guard < total * 3:
            guard += 1
            snap, state = self.state()
            if state.status != "drafting" or (state.room or {}).get("state") == "complete":
                break
            poll = self.api.get(self.L("/draft/poll"), self.host, where="draft poll")[1]
            for u in (people[:1] if self.fast else people):
                self.api.get(self.L("/draft"), u, where="draft room")
            if n == 3:
                self.screens("during the draft")
            if n == 4 or (n == 14 and not self.fast):
                self.draft_trades(people, n)
            if n == 24:
                self.settle_draft_trades()
            if n == 6 and not paused:  # the host pauses, a pick during the pause is refused, then resumes
                st, out = self.api.post(self.L("/draft/pause"), self.host, where="draft pause", expect_ok=True)
                paused = True
                who = next((u for u in people if self.tid(u) == (poll.get("clock") or {}).get("team_id")), None)
                if who:
                    st, refused = self.api.post(self.L("/draft/pick"), who, {"command_id": self.next_id(who), "pid": ld.best_fit(env, self.lid, who)}, where="pick while paused")
                    if refused.get("ok"):
                        self.rec.bad("a pick was accepted while the draft was paused")
                    elif not refused.get("message"):
                        self.rec.bad(f"pick while paused refused without words: {refused.get('reason')}")
                env.clock[0] += timedelta(seconds=30)
                self.api.post(self.L("/draft/resume"), self.host, where="draft resume", expect_ok=True)
                self.api.post(self.L("/draft/add-time"), self.host, {"seconds": 30}, where="draft add time")
                continue
            clock = poll.get("clock") or {}
            who = next((u for u in people if self.tid(u) == clock.get("team_id")), None)
            if who and self.persona.get(who) == "active":
                pid = ld.best_fit(env, self.lid, who)
                cid = self.next_id(who)
                st, out = self.api.post(self.L("/draft/pick"), who, {"command_id": cid, "pid": pid}, where="draft pick")
                if self.rng.random() < 0.25:  # the answer was lost: the same command is sent again, and nothing is picked twice
                    st, again = self.api.post(self.L("/draft/pick"), who, {"command_id": cid, "pid": pid}, where="draft pick repeat")
                    self.stats.doubles += 1
                    if again.get("ok") and not again.get("duplicate"):
                        self.rec.bad("a repeated draft pick was made twice")
                env.clock[0] += timedelta(seconds=5)
            else:  # an AI GM is on the clock, or a quiet person: time passes until the room acts for them
                env.clock[0] += timedelta(seconds=draft_room.AI_PAUSE if who is None else 61)
                r = core.run_pass(env.store, env.clock[0], fl.loader, open_weekly=False)
                if r["errors"]:
                    self.rec.bad(f"draft pass errors {r['errors']}")
            n += 1
            if n % 40 == 0:
                self.check(f"draft pick {n}", agree=False)
        r = core.run_pass(env.store, env.clock[0], fl.loader, open_weekly=False)
        snap, state = self.state()
        if state.status == "drafting":
            self.rec.bad(f"the live draft did not finish after {guard} rounds of the loop (status {state.status}, pick {state.pick_index} of {total})")
        self.check("after draft", replay=True, agree=False)
        picks = [p["pid"] for p in state.picks]
        if len(picks) != len(set(picks)) or len(picks) != total:
            self.rec.bad(f"draft has {len(picks)} picks, {len(set(picks))} distinct, expected {total}")

    def draft_trades(self, people: list[str], step: int) -> None:
        """Picks change hands during the live draft (dtrade_v): an offer, a repeat of it after a lost answer, an accept pressed twice, a decline, an offer
        for the pick on the clock (refused in words), an offer to an AI team, and a deal left waiting until a later step. Every pick is still used once."""

        from modules.sim import draft_slots

        snap, state = self.state()
        if not snap.settings.dtrade_v or state.status != "drafting" or len(people) < 2:
            return
        api = self.api
        a, b = self.rng.sample(people, 2)
        ta, tb = self.tid(a), self.tid(b)
        if not ta or not tb:
            return

        def movable(t):
            return [p for p in draft_slots.picks_sorted(snap, state, t) if draft_slots.movable(snap, state, p)]

        ma, mb = movable(ta), movable(tb)
        st, cent = api.get(self.L(f"/trades?partner={tb}"), a, where="draft trade centre")
        if not cent.get("open"):
            self.rec.bad(f"the trade centre is closed during the live draft: {cent.get('closed')} {cent.get('closed_text')}")
            return
        if len(ma) < 3 or len(mb) < 3:
            return
        on_clock = draft_slots.on_clock_pick(snap, state)

        def offer(u, partner, give, get, where):
            body = {"command_id": self.next_id(u), "expected_week": state.week, "partner": partner, "give": give, "get": get}
            st, out = api.post(self.L("/trades/offer"), u, body, where=where)
            self.stats.trades += 1
            return body, out

        if on_clock and on_clock in draft_slots.picks_sorted(snap, state, ta):
            body, out = offer(a, tb, [on_clock], [self.rng.choice(mb)], "draft trade offer of the pick on the clock")
            if out.get("ok"):
                self.rec.bad(f"the pick on the clock was offered in a trade: {on_clock} at index {state.pick_index} owner {draft_slots.owner_at(snap, state, state.pick_index)} seats {ta} {tb} -> {out}; refusal now {draft_slots.refusal(*self.state()[:1], self.state()[1], on_clock)} index now {self.state()[1].pick_index} room {(self.state()[1].room or {}).get('state')}")
            elif not out.get("message"):
                self.rec.bad(f"an offer of the pick on the clock was refused without words: {out.get('reason')}")
        body, out = offer(a, tb, [self.rng.choice(ma[1:])], [self.rng.choice(mb[1:])], "draft trade offer")
        if not out.get("ok"):
            if not out.get("message"):
                self.rec.bad(f"a draft trade offer was refused without words: {out.get('reason')}")
            return
        tid = out["trade_id"]
        st, again = api.post(self.L("/trades/offer"), a, body, where="draft trade offer repeat")
        self.stats.doubles += 1
        if again.get("ok") and again.get("trade_id") != tid:
            self.rec.bad("a repeated draft trade offer made a second offer")
        pending = getattr(self, "_dtr", [])
        if step != 4:
            pending = []
        if self.rng.random() < 0.5:
            pending.append((tid, a, b, body))  # left waiting: answered at a later step, when a pick in it may have been used
        else:
            st, r1 = api.post(self.L(f"/trades/{tid}/accept"), b, {"command_id": self.next_id(b), "expected_week": state.week}, where="draft trade accept")
            st, r2 = api.post(self.L(f"/trades/{tid}/accept"), b, {"command_id": self.next_id(b), "expected_week": state.week}, where="draft trade accept again")
            self.stats.doubles += 1
            if r1.get("ok") and r2.get("ok") and not r2.get("duplicate") and r2.get("status") == "accepted" and r1.get("status") == "accepted" and r2.get("trade_id") == tid and r2.get("moved"):
                self.rec.bad("an accept pressed twice moved the picks twice")
            if r1.get("ok"):
                _, st2 = self.state()
                if st2.pick_owner.get(body["give"][0]) != tb or st2.pick_owner.get(body["get"][0]) != ta:
                    self.rec.bad(f"after a draft trade the picks are not where the deal put them: {body['give']} -> {st2.pick_owner.get(body['give'][0])}, {body['get']} -> {st2.pick_owner.get(body['get'][0])}")
            elif not r1.get("message"):
                self.rec.bad(f"a draft trade accept was refused without words: {r1.get('reason')}")
        # a decline, and an AI team
        body3, out3 = offer(b, ta, [self.rng.choice(movable(tb)[1:] or movable(tb))], [self.rng.choice(movable(ta)[1:] or movable(ta))], "draft trade offer 2")
        if out3.get("ok") and out3.get("trade_id"):
            api.post(self.L(f"/trades/{out3['trade_id']}/decline"), a, {"command_id": self.next_id(a), "expected_week": state.week}, where="draft trade decline")
        ai = [x for x in snap.tids if x not in state.seats]
        if ai:
            ap = self.rng.choice(ai)
            mp = movable(ap)
            mine = movable(ta)
            if mp and mine:
                api.post(self.L("/game/trades/preview"), a, {"partner": ap, "give": [self.rng.choice(mine)], "get": [self.rng.choice(mp)]}, where="draft ai trade preview")
                offer(a, ap, [self.rng.choice(mine)], [self.rng.choice(mp)], "draft ai trade offer")
        self._dtr = pending
        self.check(f"draft trades step {step}", agree=False)

    def settle_draft_trades(self) -> None:
        for tid, a, b, body in getattr(self, "_dtr", []):
            st, r = self.api.post(self.L(f"/trades/{tid}/accept"), b, {"command_id": self.next_id(b), "expected_week": 0}, where="late draft trade accept")
            if not r.get("ok") and not r.get("message"):
                self.rec.bad(f"a late draft trade accept was refused without words: {r.get('reason')}")
        self._dtr = []

    # ---------------------------------------------------------------- one week
    def screens(self, where: str) -> None:
        row = self.row()
        playing = row["status"] == "playing"
        for u in self.members():
            tid = self.tid(u)
            gone = self.env.store.member(self.lid, u).get("left_at") if False else None
            paths = list(SCREENS) + ([f"/game/teams/{tid}", f"/game/teams/{tid}/history"] if tid else [])
            for p in paths:
                st, out = self.api.get(self.L(p), u, where=f"{where} screen")
                self.stats.screens += 1
                reason = out.get("reason") if isinstance(out, dict) else None
                if st != 200:
                    self.rec.bad(f"{where}: screen {p} answered {st} to {u}", kind=f"screen {p[:22]} {st}")
                elif reason == "wrong_phase" and out.get("phase"):
                    continue  # the designed signal: the page names the phase it belongs to and the client shows that page
                elif reason in ("league_not_playing", "draft_not_over") and row["status"] in ("open", "drafting"):
                    continue  # before the draft is done the league screens say so and the client shows the draft room
                elif reason in ("league_complete",) and row["status"] == "complete":
                    continue
                elif reason == "ai_trades_not_available" and self.real:
                    continue  # a real league trades between people only: the AI trade screens say so
                elif reason and reason in UNEXPECTED:
                    self.rec.bad(f"{where}: screen {p} answered {reason} to {u} at status {row['status']}", kind=f"screen {p[:22]} {reason}")
                elif reason and reason not in EXPECTED and tid and reason not in ("left_league", "removed_from_league"):
                    self.rec.bad(f"{where}: screen {p} answered {reason} to {u} (status {row['status']})", kind=f"screen {p[:22]} {reason}")

    def privacy(self, where: str) -> None:
        """A person sees their own claims and offers only: the lineup page lists their queued claims, the trade centre their incoming and outgoing offers."""

        from modules.sim import friend_trades as ft
        from modules.sim.league_store import TRADES

        snap, state = self.state()
        rows = {str(r["id"]): r for r in self.env.league.tables.get(TRADES, []) if str(r.get("league_id")) == self.lid}
        for u in self.members():
            tid = self.tid(u)
            if not tid:
                continue
            st, lu = self.api.get(self.L("/lineup"), u, where=where)
            mine_claims = {c["id"] for c in state.claims if c.get("team") == tid}
            for c in lu.get("claims") or []:
                cid = c.get("id") or c.get("claim_id")
                if cid and cid not in mine_claims:
                    self.rec.bad(f"{where}: {u} is shown a waiver claim that is not theirs")
            st, cent = self.api.get(self.L("/trades"), u, where=where)
            for key in ("incoming", "outgoing"):
                for o in cent.get(key) or []:
                    row = rows.get(str(o.get("id") or o.get("trade_id")))
                    if row is not None and u not in (str(row.get("from_user")), str(row.get("to_user"))):
                        self.rec.bad(f"{where}: {u} is shown another person's trade offer in '{key}'")

    def hand_lineup(self, u: str) -> None:
        st, lu = self.api.get(self.L("/lineup"), u, where="lineup")
        slots = lu.get("slots") or []
        bench = lu.get("bench") or []
        if not slots or not bench:
            return
        pairs = [[s["slot"], (s.get("player") or {}).get("id")] for s in slots]
        options = [(i, b) for i, (slot, _) in enumerate(pairs) for b in bench if b.get("pos") in slot_positions(slot) and b.get("status") != "out"]
        if not options:
            return
        i, b = self.rng.choice(options)
        pairs[i][1] = b["id"]
        cid = self.next_id(u)
        week = self.state()[1].week
        st, out = self.cmd(u, "lineup", command_id=cid, week=week, slots=pairs)
        self.stats.lineups += 1
        if self.rng.random() < 0.3:  # the answer was lost and the phone sends the same command again
            st, again = self.cmd(u, "lineup", command_id=cid, week=week, slots=pairs)
            self.stats.doubles += 1
            if not again.get("duplicate") and not again.get("reason"):
                self.rec.bad(f"a repeated lineup command was applied twice: {out} then {again}")

    def marks(self, u: str) -> None:
        """Untouchable and the trade block: mark, repeat, and see that a marked player cannot be offered, that a block listing is public to the league and
        that taking a mark off works. A mark is the person's own; nobody else can mark a player who is not on their team."""

        snap, state = self.state()
        t = self.tid(u)
        if not t or len(state.rosters.get(t, ())) < 3:
            return
        pid = self.rng.choice(state.rosters[t])
        st, r = self.cmd(u, "untouchable", player=pid, on=True)
        if not r.get("ok"):
            if not r.get("message") and not r.get("reason"):
                self.rec.bad(f"marking Untouchable was refused without words: {r}")
            return
        other = next((x for x in self.members() if x != u and self.tid(x)), None)
        if other:
            st, bad = self.cmd(other, "untouchable", player=pid, on=True)  # not the other person's player
            if bad.get("ok"):
                self.rec.bad("a person marked another person's player Untouchable")
            elif not bad.get("message"):
                self.rec.bad(f"marking another person's player was refused without words: {bad.get('reason')}")
            tb = self.tid(other)
            if tb and state.rosters.get(tb):
                body = {"command_id": self.next_id(u), "expected_week": state.week, "partner": tb, "give": [pid], "get": [state.rosters[tb][0]]}
                st, off = self.api.post(self.L("/trades/offer"), u, body, where="offer of an Untouchable player")
                if off.get("ok"):
                    self.rec.bad("a player marked Untouchable was offered in a trade")
                elif not off.get("message"):
                    self.rec.bad(f"an offer of an Untouchable player was refused without words: {off.get('reason')}")
        st, gone = self.cmd(u, "untouchable", player=pid, on=False)
        if not gone.get("ok"):
            self.rec.bad(f"taking Untouchable off failed: {gone}")
        blk = self.rng.choice(state.rosters[t])
        st, r1 = self.cmd(u, "block", asset_id=blk, on=True, looking_for="RB")
        st, r2 = self.cmd(u, "block", asset_id=blk, on=True, looking_for="RB")  # a repeat
        self.stats.doubles += 1
        if r1.get("ok") and not r2.get("ok"):
            self.rec.bad(f"the same block listing sent again was refused: {r2}")
        st, listing = self.api.get(self.L("/game/block"), other or u, where="block listing seen by another person")
        if r1.get("ok") and blk not in json.dumps(listing):
            self.rec.bad("a player on the trade block is not on the league's block listing")
        self.cmd(u, "block", asset_id=blk, on=False)

    def claim(self, u: str) -> None:
        tid = self.tid(u)
        snap, state = self.state()
        roster = state.rosters.get(tid, [])
        st, fa = self.api.get(self.L("/free-agents?page=1"), u, where="free agents")
        items = fa.get("items") or []
        if not items:
            return
        add = self.rng.choice(items[:10])["id"]
        starters = {p for _, p in state.lineups.get(tid, []) if p}
        drops = [p for p in roster if p not in starters]
        drop = self.rng.choice(drops) if drops and (len(roster) >= snap.settings.roster_limit or self.rng.random() < 0.6) else None
        extra = {"bid": self.rng.choice([0, 1, 5, 20, 60])} if self.bidding else {}
        st, out = self.cmd(u, "claim", add=add, drop=drop, **extra)
        self.stats.claims += 1

    def race_claim(self, a: str, b: str) -> None:
        """Two people claim the same free agent at the same moment."""

        st, fa = self.api.get(self.L("/free-agents?page=1"), a, where="free agents")
        items = fa.get("items") or []
        if not items:
            return
        add = items[0]["id"]
        week = self.state()[1].week
        res: list = []
        bar = threading.Barrier(2)

        extra = {"bid": 5} if self.bidding else {}

        def go(u):
            bar.wait()
            res.append((u, self.cmd(u, "claim", week=week, add=add, drop=self._drop_for(u), **extra)[1]))

        ts = [threading.Thread(target=go, args=(u,)) for u in (a, b)]
        [t.start() for t in ts]
        [t.join() for t in ts]
        self.stats.races += 1

    def _drop_for(self, u: str):
        snap, state = self.state()
        tid = self.tid(u)
        starters = {p for _, p in state.lineups.get(tid, []) if p}
        drops = [p for p in state.rosters.get(tid, []) if p not in starters]
        return drops[0] if drops else None

    def human_trade(self, a: str, b: str) -> None:
        snap, state = self.state()
        ta, tb = self.tid(a), self.tid(b)
        if not ta or not tb:
            return
        give = [self.rng.choice(state.rosters[ta])]
        get = [self.rng.choice(state.rosters[tb])]
        body = {"command_id": self.next_id(a), "expected_week": state.week, "partner": tb, "give": give, "get": get}
        st, out = self.api.post(self.L("/trades/offer"), a, body, where="trade offer")
        self.stats.trades += 1
        if not out.get("ok"):
            return
        tid = out.get("trade_id")
        if not tid:
            return
        st, again = self.api.post(self.L("/trades/offer"), a, body, where="trade offer repeat")  # lost answer
        self.stats.doubles += 1
        if again.get("ok") and again.get("trade_id") != tid:
            self.rec.bad("a repeated trade offer made a second offer")
        st, cent = self.api.get(self.L("/trades"), b, where="trade centre")
        mine_in = [o for o in (cent.get("incoming") or cent.get("offers_in") or [])] if isinstance(cent, dict) else []
        act = self.rng.choice(["accept", "accept", "decline", "counter", "nothing"])
        body2 = {"command_id": self.next_id(b), "expected_week": state.week}
        if act == "accept":
            st, r = self.api.post(self.L(f"/trades/{tid}/accept"), b, body2, where="trade accept")
            st, third = self.api.post(self.L(f"/trades/{tid}/accept"), a, {**body2, "command_id": self.next_id(a)}, where="trade accept by the offerer")
            if third.get("ok") and not third.get("duplicate"):
                self.rec.bad("the person who made an offer was able to accept it")
            if r.get("status") == "review":
                st, ap = self.api.post(self.L(f"/trades/{tid}/approve"), self.host, {"command_id": self.next_id(self.host), "expected_week": state.week}, where="trade approve")
        elif act == "decline":
            self.api.post(self.L(f"/trades/{tid}/decline"), b, body2, where="trade decline")
        elif act == "counter":
            give2 = [self.rng.choice(state.rosters[tb])]
            get2 = [self.rng.choice(state.rosters[ta])]
            self.api.post(self.L(f"/trades/{tid}/counter"), b, {**body2, "give": give2, "get": get2}, where="trade counter")

    def offer_between(self, a: str, b: str):
        """A open offer from a to b, or None. Returns (trade_id, give, get, week)."""

        snap, state = self.state()
        ta, tb = self.tid(a), self.tid(b)
        if not ta or not tb or not state.rosters.get(ta) or not state.rosters.get(tb):
            return None
        ia = self.rng.randrange(len(state.rosters[ta]))
        give, get = [state.rosters[ta][ia]], [self.rng.choice(state.rosters[tb])]
        body = {"command_id": self.next_id(a), "expected_week": state.week, "partner": tb, "give": give, "get": get}
        st, out = self.api.post(self.L("/trades/offer"), a, body, where="trade offer")
        if not out.get("ok") or not out.get("trade_id"):
            return None
        return out["trade_id"], give, get, state.week

    def both(self, jobs):
        """Run several (method, path, user, body) requests at the same moment; returns the answers in order."""

        res = [None] * len(jobs)
        bar = threading.Barrier(len(jobs))

        def go(i, job):
            bar.wait()
            res[i] = self.api.call(job[0], job[1], job[2], job[3], where="two at once")

        ts = [threading.Thread(target=go, args=(i, j)) for i, j in enumerate(jobs)]
        [t.start() for t in ts]
        [t.join() for t in ts]
        self.stats.races += 1
        return [r[1] for r in res]

    def adversarial(self, week: int) -> None:
        """People doing awkward things to the same trade: two answers at once, an answer after the offerer left or cut the player, a repeat after a lost answer."""

        people = [u for u in self.members() if self.tid(u) and self.persona.get(u) == "active" and self.tid(u) in self.state()[1].seats]
        if len(people) < 3:
            return
        a, b, c = self.rng.sample(people, 3)
        kind = self.rng.choice(["accept_twice", "accept_cancel", "accept_veto", "moved", "accept_repeat", "offer_then_leave"])
        made = self.offer_between(a, b)
        if not made:
            return
        tid, give, get, w = made
        body = lambda u: {"command_id": self.next_id(u), "expected_week": w}  # noqa: E731
        T = lambda x: self.L(f"/trades/{tid}/{x}")  # noqa: E731
        if kind == "accept_twice":
            outs = self.both([("POST", T("accept"), b, body(b)), ("POST", T("accept"), b, body(b))])
            wins = [o for o in outs if o.get("ok") and not o.get("duplicate")]
            if len(wins) > 1:
                self.rec.bad("the same trade was accepted twice by two taps at once")
        elif kind == "accept_cancel":
            outs = self.both([("POST", T("accept"), b, body(b)), ("POST", T("cancel"), a, body(a))])
            okn = [o for o in outs if o.get("ok")]
            if len(okn) == 2 and not any(o.get("duplicate") for o in outs):
                st, cent = self.api.get(self.L("/trades"), a, where="trade centre after a race")
                self.rec.bad(f"an accept and a cancel of the same offer both succeeded: {[ (o.get('status'), o.get('reason')) for o in outs]}")
        elif kind == "accept_veto":
            outs = self.both([("POST", T("accept"), b, body(b)), ("POST", T("veto"), self.host, body(self.host))])
        elif kind == "moved":
            tb = self.tid(b)
            st, out = self.cmd(b, "cut", player=get[0])  # the recipient cuts the player they were to give up
            st, ans = self.api.post(T("accept"), b, body(b), where="accept after the player was cut")
            if ans.get("ok") and not ans.get("duplicate"):
                snap, state = self.state()
                if get[0] not in state.rosters.get(self.tid(a), []) and ans.get("status") == "accepted":
                    self.rec.bad("a trade for a player who was cut was reported as accepted")
            elif not ans.get("ok") and not ans.get("message"):
                self.rec.bad(f"accepting after the player was cut was refused without words: {ans.get('reason')}")
        elif kind == "accept_repeat":
            st, first = self.api.post(T("accept"), b, body(b), where="accept")
            cid = self.next_id(b)
            st, x = self.api.post(T("accept"), b, {"command_id": cid, "expected_week": w}, where="accept again")
            st, y = self.api.post(T("accept"), b, {"command_id": cid, "expected_week": w}, where="accept repeated")
            if y.get("ok") and not y.get("duplicate") and x.get("status") != y.get("status"):
                self.rec.bad("a repeated accept changed the trade again")
        elif kind == "offer_then_leave" and a != self.host:
            self.api.post(f"{self.base}/{self.code}/leave", a, where="offerer leaves with an open offer")
            self.persona.pop(a, None)
            st, ans = self.api.post(T("accept"), b, body(b), where="accept an offer from someone who left")
            if not ans.get("ok") and not ans.get("message"):
                self.rec.bad(f"accepting an offer from someone who left was refused without words: {ans.get('reason')}")
        self.check(f"after awkward trade ({kind})", agree=False)

    def ai_trade(self, u: str) -> None:
        snap, state = self.state()
        t = self.tid(u)
        ai = [x for x in snap.tids if x not in state.seats and x != t]
        if not ai or not state.rosters.get(t):
            return
        p = self.rng.choice(ai)
        give, get = [self.rng.choice(state.rosters[t])], [self.rng.choice(state.rosters[p])]
        self.api.post(self.L("/game/trades/preview"), u, {"partner": p, "give": give, "get": get}, where="ai trade preview")
        body = {"command_id": self.next_id(u), "expected_week": state.week, "partner": p, "give": give, "get": get}
        st, out = self.api.post(self.L("/trades/offer"), u, body, where="ai trade offer")
        self.stats.trades += 1

    def week_actions(self, week: int) -> None:
        active = [u for u in self.members() if self.tid(u) and self.persona.get(u, "active") == "active"]
        for u in active:
            r = self.rng.random()
            if r < 0.5:
                self.hand_lineup(u)
            if 0.3 < r < 0.8:
                self.claim(u)
            if r > 0.7:
                self.cmd(u, "check_in")
            if self.rng.random() < 0.2:
                self.ai_trade(u)
            if self.rng.random() < 0.25 and not self.real:
                self.marks(u)
            if self.rng.random() < 0.08:
                self.api.post(self.L("/game/lineup/auto"), u, where="auto lineup")
            if self.rng.random() < 0.1:
                self.cmd(u, "my_settings", autosub=self.rng.random() < 0.5)
        if len(active) >= 2 and self.rng.random() < 0.6:
            a, b = self.rng.sample(active, 2)
            self.human_trade(a, b)
        if len(active) >= 2 and self.rng.random() < 0.3:
            a, b = self.rng.sample(active, 2)
            self.race_claim(a, b)
        if self.rng.random() < 0.6:
            self.adversarial(week)

    def step_time(self) -> bool:
        row = self.row()
        if not row["next_due_at"]:
            return False
        due = parse_time(row["next_due_at"])
        self.env.clock[0] = due
        r = core.run_pass(self.env.store, due, fl.loader, open_weekly=False)
        if r["errors"]:
            self.rec.bad(f"timer pass errors {r['errors']}")
        return True

    # ---------------------------------------------------------------- the season
    def season(self) -> None:
        env, api = self.env, self.api
        humans = [u for u in self.members() if self.tid(u) and u != self.host]
        self.persona = {u: ("quiet" if i == 0 else "active") for i, u in enumerate(humans)}
        self.persona[self.host] = "active"
        leaver = humans[1] if len(humans) > 1 else None
        kicked = humans[2] if len(humans) > 2 else None
        heir = next((u for u in reversed(humans) if u != self.host and u not in (leaver, kicked)), None)
        weeks = 0
        while self.row()["status"] == "playing" and weeks < 40:
            state = self.state()[1]
            w = state.week
            if w == 1:
                self.screens("week 1")
                api.post(self.L("/chat"), "host", {"text": "hi"}, where="chat")
            self.mid_season(w, leaver, kicked, heir)
            self.week_actions(w)
            self.check(f"week {w} before the game")
            if not self.step_time():
                break
            weeks += 1
            self.stats.weeks += 1
            self.check(f"week {w} after the game", replay=(weeks % 5 == 0))
            if weeks % (8 if self.fast else 4) == 0:
                self.screens(f"after week {w}")
                self.privacy(f"after week {w}")
        self.screens("season end")
        self.check("season end", replay=True)
        self.stats.seasons = 1

    def mid_season(self, w: int, leaver, kicked, heir) -> None:
        """People come and go and the commissioner's role moves, on fixed weeks."""

        api = self.api
        C = f"{self.base}/{self.code}"
        if w == 2 and leaver and self.tid(leaver):
            api.post(f"{C}/leave", leaver, where="leave mid season", expect_ok=True)
            self.persona.pop(leaver, None)
        if w == 3 and kicked:
            t = self.tid(kicked)
            if kicked != self.host and t:
                api.post(self.L(f"/commissioner/teams/{t}/remove"), self.host, {}, where="remove person", expect_ok=True)
            self.persona.pop(kicked, None)
        if w == 3:
            st, out = api.post(self.L("/commissioner/teams/%s/open" % (self.ai_tid() or "0")), self.host, {}, where="open a seat")
            if out.get("ok"):
                st, j = api.post(f"{C}/join", "late", {"team_name": "Late FC", **self.join_extra}, where="late join open seat")
                if j.get("ok"):
                    self.persona["late"] = "active"
        if w == 4 and heir and self.tid(heir) and self.host != heir:
            old = self.host
            api.post(self.L(f"/commissioner/teams/{self.tid(heir)}/make-commissioner"), self.host, {}, where="hand over commissioner", expect_ok=True)
            self.host = heir
            for extra in range(2):  # the old host is no longer the commissioner and is told so
                st, out = api.post(self.L("/commissioner/pause"), old if extra == 0 else "stranger", {}, where="pause by a non commissioner")
                if out.get("ok"):
                    self.rec.bad("someone who is not the commissioner paused the league")
        if w == 5 and not self.real and self.rng.random() < 0.5:
            st, out = api.post(self.L("/commissioner/pause"), self.host, {}, where="pause", expect_ok=True)
            self.cmd(next(iter(self.persona)), "check_in")
            api.post(self.L("/commissioner/resume"), self.host, {}, where="resume", expect_ok=True)

    def ai_tid(self) -> str | None:
        snap, state = self.state()
        return next((t for t in snap.tids if t not in state.seats), None)

    def epilogue(self) -> None:
        api = self.api
        row = self.row()
        if row["status"] != "complete":
            self.rec.bad(f"the season did not end: status {row['status']} at week {row['current_week']}")
            return
        snap, state = self.state()
        if not state.champion:
            self.rec.bad("season complete and no champion")
        for u in self.members() + ["stranger"]:
            for p in ("/game/result", "/game/wrapped", "/game/recap", ""):
                st, out = api.get(self.L(p), u, where="after the season")
                if u != "stranger" and out.get("reason") in UNEXPECTED:
                    self.rec.bad(f"{p} after the season answered {out.get('reason')} to {u}")
        C = f"/v1/sim/lobbies/{self.code}"
        api.get("/v1/sim/lobbies/mine", self.host, where="mine after the season")
        api.post(f"{C}/leave", self.users[1], where="leave after the season")
        api.delete(C, self.host, where="delete after the season")

    def play(self) -> dict:
        self.lobby()
        if not self.lid:
            return self.summary()
        self.run_draft()
        self.check("after the start", replay=True)
        self.season()
        self.epilogue()
        return self.summary()

    def summary(self) -> dict:
        import collections

        kinds = collections.Counter(e["type"] for e in self.env.store.load_events(self.lid, 0)) if self.lid else {}
        self.stats.events = {k: kinds[k] for k in ("waiver_result", "trade", "injury", "seat_set", "lineup_set", "draft_pick", "week_scored", "autosub") if kinds.get(k)}
        return {"seed": self.seed, "teams": self.teams, "humans": self.humans, "draft": self.draft, "week_hours": self.week_hours,
                "requests": self.rec.requests, **vars(self.stats), "findings": list(self.rec.findings)}


def view_members(api, C, user):
    st, out = api.get(C, user, where="lobby members")
    return (out.get("lobby") or {}).get("members") or []


def play(seed: int, **kw) -> tuple[dict, kit.Recorder]:
    r = Run(seed, **kw)
    out = r.play()
    return out, r.rec
