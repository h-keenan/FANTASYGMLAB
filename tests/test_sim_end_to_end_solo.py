"""Scenario C: the solo game through the HTTP routes: a dynasty of three seasons with trades during the drafts, and a one season game to the end.

    PYTHONPATH=. FANTASYDESK_RANDOM_LEAGUES=1 python -m scripts.e2e.run solo --seeds 1 2

The random command fuzzer (tests/test_sim_fuzz.py) already covers odd command mixes; this walks the path a person walks, with double taps and
repeats, and after each step checks the same invariants and that the screens agree on the numbers.
"""

from __future__ import annotations

import random
from types import SimpleNamespace

from modules.sim import game_api
from modules.sim.game_store import GameStore
from tests import test_sim_end_to_end_kit as kit
from tests import test_sim_fuzz as fz

UID = fz.UID


class SoloRun:
    def __init__(self, seed: int, verbose: bool = False) -> None:
        game_api.clear_pool_cache()
        self.seed = seed
        self.rng = random.Random(seed)
        self.client, self.backend = fz.make_client()
        self.store = GameStore(self.backend)
        self.rec = kit.Recorder()
        self.api = kit.Api(self.client, self.rec, [UID], private_keys=kit.PRIVATE_KEYS - {"seed"})  # a solo game's own seed is its owner's to see
        self.stats = SimpleNamespace(leagues=0, seasons=0, weeks=0, trades=0, doubles=0, screens=0)
        self.gid = ""

    # ------------------------------------------------------------------ helpers
    def G(self, p: str = "") -> str:
        return f"/v1/sim/games/{self.gid}{p}"

    def load(self):
        row = self.store.get_game(UID, self.gid)
        snap, state = self.store.load_game(UID, self.gid, row)
        return snap.season_view(state.view_no), state

    def check(self, where: str, replay: bool = False) -> None:
        snap, state = self.load()
        for p in kit.state_problems(snap, state, where, ai_roster_limit=state.status in ("in_season", "playoffs")):
            self.rec.bad(p)
        for p in kit.standings_problems(snap, state, where) if state.status in ("in_season", "playoffs", "complete") and state.history and state.season_no == len(state.seasons) + 1 else []:
            self.rec.bad(p)
        if replay:
            row = self.store.get_game(UID, self.gid)
            snap0, _ = self.store.load_game(UID, self.gid, row)
            a = self.store.load_state(UID, self.gid, snap0, use_checkpoint=True)
            b = self.store.load_state(UID, self.gid, snap0, use_checkpoint=False)
            if a.digest() != b.digest():
                self.rec.bad(f"{where}: the saved state differs from a replay of the log")

    def screens(self, where: str) -> None:
        for p in ("", "/home", "/lineup", "/league", "/league/rosters", "/inbox", "/picks", "/dynasty", "/offseason", "/players", "/block", "/sim-to/options", "/notifications"):
            st, out = self.api.get(self.G(p), UID, where=f"{where} {p}")
            self.stats.screens += 1
            if st != 200:
                self.rec.bad(f"{where}: screen {p or '/'} answered {st}", kind=f"solo screen {p} {st}")
                continue
            reason = out.get("reason")
            if reason in ("internal_error", "error") or (reason == "wrong_phase" and not out.get("phase")):
                self.rec.bad(f"{where}: screen {p or '/'} answered {reason}", kind=f"solo screen {p} {reason}")

    # ------------------------------------------------------------------ the game
    def create(self, **body) -> None:
        st, out = self.api.post("/v1/sim/games", UID, body, where="create game", expect_ok=True)
        self.gid = out["game"]["id"]
        self.stats.leagues += 1
        st, again = self.api.get(self.G(), UID, where="open the game")
        if again["game"]["id"] != self.gid:
            self.rec.bad("the game opened is not the one created")

    def draft_with_trades(self) -> None:
        api = self.api
        st, assets = api.get(self.G("/draft/trade-assets"), UID, where="draft trade assets")
        if not assets.get("teams"):
            return
        me = next(t for t in assets["teams"] if t["is_you"])
        others = [t for t in assets["teams"] if not t["is_you"] and t["picks"]]
        for _ in range(3):
            if not me["picks"] or not others:
                break
            o = self.rng.choice(others)
            body = {"partner": o["team_id"], "give": [self.rng.choice(me["picks"])["id"]], "get": [self.rng.choice(o["picks"])["id"]]}
            st, pv = api.post(self.G("/trades/preview"), UID, body, where="draft trade preview")
            st, sent = api.post(self.G("/trades"), UID, body, where="draft trade")
            self.stats.trades += 1
            st, again = api.post(self.G("/trades"), UID, body, where="draft trade repeated")  # the same offer again: one trade, never two
            self.stats.doubles += 1
            if sent.get("executed") and again.get("executed"):
                self.rec.bad("a repeated draft trade executed twice")
            st, assets = api.get(self.G("/draft/trade-assets"), UID, where="draft trade assets")
            me = next(t for t in assets["teams"] if t["is_you"])
            others = [t for t in assets["teams"] if not t["is_you"] and t["picks"]]
        self.check("after draft trades")
        st, d = api.get(self.G("/draft"), UID, where="draft")
        for _ in range(3):  # a few picks by hand, with one repeated after a lost answer
            st, d = api.get(self.G("/draft"), UID, where="draft")
            draft = d.get("draft") or {}
            if not draft.get("picks") and d.get("reason"):
                break
            on = (draft.get("on_the_clock") or {})
            if not on.get("is_you"):
                break
            best = (draft.get("best") or {}).get("items") or draft.get("available") or []
            if not best:
                break
            pid = best[0]["id"]
            st, r1 = api.post(self.G("/draft/pick"), UID, {"player_id": pid}, where="draft pick")
            st, r2 = api.post(self.G("/draft/pick"), UID, {"player_id": pid}, where="draft pick repeated")
            self.stats.doubles += 1
            if r2.get("ok") and r2.get("completed") is False and r1.get("ok"):
                self.rec.bad("a repeated draft pick picked twice")
        st, out = api.post(self.G("/draft/auto"), UID, where="finish draft", expect_ok=True)
        self.check("after the draft", replay=True)

    def play_season(self) -> str:
        """Advance week by week with a lineup, a claim and a cut now and then, until the season ends. Returns the status it stopped at."""

        api, rng = self.api, self.rng
        for _ in range(60):
            snap, state = self.load()
            if state.status in ("offseason", "complete"):
                return state.status
            w = state.week
            if rng.random() < 0.4:
                api.post(self.G("/lineup/auto"), UID, where="auto lineup")
            if rng.random() < 0.4:
                st, fa = api.get(self.G("/players?status=available&page_size=10"), UID, where="free agents")
                items = fa.get("items") or []
                user = snap.user_team.tid
                drops = [p for p in state.rosters[user] if p not in {x for _, x in state.lineups[user] if x}]
                if items and drops:
                    body = {"add": items[0]["id"], "drop": drops[0]}
                    api.post(self.G("/waivers"), UID, body, where="claim")
                    st, again = api.post(self.G("/waivers"), UID, body, where="claim repeated")
                    self.stats.doubles += 1
            if rng.random() < 0.5:
                self.reserves(snap, state)
            if rng.random() < 0.3:
                self.block(snap, state)
            if rng.random() < 0.1:
                st, inbox = api.get(self.G("/inbox"), UID, where="inbox")
                for it in (inbox.get("items") or [])[:1]:
                    api.post(self.G(f"/inbox/{it['id']}/respond"), UID, {"action": rng.choice(["accept", "decline"])}, where="inbox answer")
            st, out = api.post(self.G("/advance"), UID, {"week": w}, where="advance", expect_ok=True)
            _, after_one = self.load()
            if rng.random() < 0.3:  # a double tap on Next: the same week asked again must not play another week
                st, twice = api.post(self.G("/advance"), UID, {"week": w}, where="advance double tap")
                self.stats.doubles += 1
                _, after_two = self.load()
                if (after_two.week, after_two.status, after_two.seq) != (after_one.week, after_one.status, after_one.seq):
                    self.rec.bad(f"a double tap on Next played again (week {after_one.week} -> {after_two.week})")
            self.stats.weeks += 1
            self.check(f"week {w}", replay=(w % 6 == 0))
            self.agree(f"week {w}")
            if w % 5 == 0:
                self.screens(f"week {w}")
        return "stuck"

    def reserves(self, snap, state) -> None:
        """Injured reserve: a hurt player goes to IR (and the same tap again is not an error nobody can read), a healthy one is refused in words, and a
        player comes back to the roster with room made by a cut. The limits are checked by ``check`` afterwards."""

        api = self.api
        user = snap.user_team.tid
        hurt = [p for p in state.rosters[user] if state.out.get(p, 0) > 0]
        healthy = [p for p in state.rosters[user] if state.out.get(p, 0) <= 0]
        if healthy:
            st, out = api.post(self.G("/roster/move"), UID, {"player_id": healthy[0], "to": "ir"}, where="healthy player to IR")
            if out.get("ok") and not out.get("reason") and not state.out.get(healthy[0]):
                self.rec.bad("a healthy player went on injured reserve")
            elif out.get("reason") and not out.get("message"):
                self.rec.bad(f"a healthy player to IR was refused without words: {out.get('reason')}")
        for pid in hurt[:1]:
            body = {"player_id": pid, "to": "ir"}
            st, one = api.post(self.G("/roster/move"), UID, body, where="player to IR")
            st, two = api.post(self.G("/roster/move"), UID, body, where="player to IR repeated")
            self.stats.doubles += 1
            if one.get("ok") and not one.get("reason") and two.get("reason") and not two.get("message"):
                self.rec.bad(f"the repeat of a move to IR was refused without words: {two.get('reason')}")
            snap2, state2 = self.load()
            if pid in state2.ir.get(user, ()):
                st, back = api.post(self.G("/roster/move"), UID, {"player_id": pid, "to": "roster"}, where="player back from IR")
                if back.get("reason") == "roster_full":
                    make_room = next((p for p in state2.rosters[user] if p not in {x for _, x in state2.lineups[user] if x}), None)
                    if make_room:
                        api.post(self.G("/roster/move"), UID, {"player_id": pid, "to": "roster", "make_room": make_room}, where="player back from IR with room made")
                elif back.get("reason") and not back.get("message"):
                    self.rec.bad(f"a move back from IR was refused without words: {back.get('reason')}")
        self.check("after reserve moves")

    def block(self, snap, state) -> None:
        """The trade block: list, list again (a repeat), take off. A player cannot be listed for someone else's team."""

        api = self.api
        user = snap.user_team.tid
        if not state.rosters.get(user):
            return
        pid = state.rosters[user][-1]
        body = {"asset_id": pid, "on": True, "looking_for": "WR"}
        st, a = api.put(self.G("/block"), UID, body, where="block on")
        st, b = api.put(self.G("/block"), UID, body, where="block on repeated")
        self.stats.doubles += 1
        if a.get("ok") and not b.get("ok"):
            self.rec.bad(f"the same block listing sent again was refused: {b.get('reason')} {b.get('message')}")
        other = next((p for t, ps in state.rosters.items() if t != user for p in ps[:1]), None)
        if other:
            st, c = api.put(self.G("/block"), UID, {"asset_id": other, "on": True}, where="block for a player of another team")
            if c.get("ok") and not c.get("reason"):
                self.rec.bad("a player of another team was put on my trade block")
        api.put(self.G("/block"), UID, {"asset_id": pid, "on": False}, where="block off")

    def agree(self, where: str) -> None:
        snap, state = self.load()
        st, lg = self.api.get(self.G("/league"), UID, where=where)
        rows = {str(r["team_id"]): r for r in lg.get("standings") or []}
        if state.season_no != len(state.seasons) + 1:
            return
        for tid, s in state.stand.items():
            r = rows.get(tid)
            if r and ((r["wins"], r["losses"], r["ties"]) != (int(s["w"]), int(s["l"]), int(s["t"])) or abs(float(r["pf"]) - float(s["pf"])) > 0.06):
                self.rec.bad(f"{where}: the standings show {r['wins']}-{r['losses']}-{r['ties']} for team {tid}, saved {int(s['w'])}-{int(s['l'])}-{int(s['t'])}")
        user = snap.user_team.tid
        st, tp = self.api.get(self.G(f"/teams/{user}"), UID, where=where)
        rc = (tp.get("team") or {}).get("record") or {}
        s = state.stand[user]
        if rc and (rc.get("wins"), rc.get("losses")) != (int(s["w"]), int(s["l"])):
            self.rec.bad(f"{where}: the team page shows {rc.get('wins')}-{rc.get('losses')}, saved {int(s['w'])}-{int(s['l'])}")
        st, home = self.api.get(self.G("/home"), UID, where=where)
        rec = home.get("last_result") or (home.get("recap") or {})
        if state.history:
            last = state.history[-1]
            g = next((g for g in last["games"] if user in (g["home"], g["away"])), None)
            you = (home.get("last_result") or {}).get("you") or {}
            if g and you and you.get("your_pts") is not None:
                mine = float(g["home_pts"] if g["home"] == user else g["away_pts"])
                if abs(float(you["your_pts"]) - mine) > 0.06:
                    self.rec.bad(f"{where}: the home page says you scored {you['your_pts']}, the week saved {mine:.2f}")

    def offseason(self) -> None:
        api = self.api
        st, off = api.get(self.G("/offseason"), UID, where="offseason", expect_ok=True)
        st, wrong = api.post(self.G("/advance"), UID, where="advance in the offseason")  # a screen's button that is not for this phase: a clear answer
        if wrong.get("ok") and wrong.get("recap"):
            self.rec.bad("Next played a week while the game was in the offseason")
        elif wrong.get("reason") and not wrong.get("message"):
            self.rec.bad(f"Next in the offseason was refused without words: {wrong.get('reason')}")
        st, started = api.post(self.G("/offseason/rookie-draft/start"), UID, where="rookie draft start", expect_ok=True)
        st, twice = api.post(self.G("/offseason/rookie-draft/start"), UID, where="rookie draft start double tap")
        self.stats.doubles += 1
        st, trade = api.get(self.G("/draft/trade-assets"), UID, where="rookie draft trade assets")
        st, auto = api.post(self.G("/offseason/rookie-draft/auto"), UID, where="rookie draft auto", expect_ok=True)
        self.check("rookie draft", replay=True)
        for _ in range(10):
            st, off = api.get(self.G("/offseason"), UID, where="offseason")
            over = ((off.get("offseason") or {}).get("roster") or {}).get("cuts_needed") or 0
            if not over:
                break
            snap, state = self.load()
            user = snap.user_team.tid
            worst = min(state.rosters[user], key=lambda p: snap.players[p].mean)
            api.post(self.G("/cut"), UID, {"player_id": worst}, where="cut down")
        st, nxt = api.post(self.G("/offseason/start-season"), UID, where="start season", expect_ok=True)
        st, again = api.post(self.G("/offseason/start-season"), UID, where="start season double tap")
        self.stats.doubles += 1
        if again.get("ok") and again.get("game", {}).get("dynasty", {}).get("season_no") == (nxt.get("game", {}).get("dynasty", {}).get("season_no", 0) + 1):
            self.rec.bad("a double tap on Start season began two seasons")

    def finish(self) -> None:
        api = self.api
        for p in ("/result", "/dynasty", "/wrapped", "", "/league"):
            st, out = api.get(self.G(p), UID, where="end of game")
        snap, state = self.load()
        if state.status != "complete":
            self.rec.bad(f"the game ended at status {state.status}")
        self.check("game end", replay=True)

    def dynasty(self, teams: int, seasons: int = 3) -> None:
        self.create(mode="dynasty", teams=teams, seasons=seasons, rookie_rounds=2, user_slot=self.rng.randint(1, teams))
        self.screens("draft")
        self.draft_with_trades()
        for season in range(seasons):
            status = self.play_season()
            self.stats.seasons += 1
            self.screens(f"end of season {season + 1}")
            if status == "complete":
                break
            self.offseason()
        self.finish()

    def one_season(self, teams: int) -> None:
        self.create(teams=teams, user_slot=self.rng.randint(1, teams), scoring=self.rng.choice(["ppr", "half", "std"]))
        self.screens("draft")
        self.draft_with_trades()
        self.play_season()
        self.stats.seasons += 1
        self.finish()
        st, gone = self.api.delete(self.G(), UID, where="delete game")
        st, after = self.api.get(self.G(), UID, where="open a deleted game")
        if after.get("ok") and after.get("game"):
            self.rec.bad("a deleted game still opens")

    def play(self, quick: bool = False) -> dict:
        if not quick:
            self.dynasty(self.rng.choice([8, 10]))
        self.one_season(self.rng.choice([8, 12]))
        return {"seed": self.seed, "requests": self.rec.requests, **vars(self.stats), "findings": list(self.rec.findings)}


def play(seed: int, verbose: bool = False, quick: bool = False, **_):
    r = SoloRun(seed, verbose)
    out = r.play(quick=quick)
    return out, r.rec
