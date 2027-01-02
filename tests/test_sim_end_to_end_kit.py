"""Shared pieces of the league end-to-end script: a recording HTTP wrapper and the invariants every step is checked against.

Everything goes through the same routes the website and the app call (a FastAPI TestClient over the real sim router, in-memory stores,
a synthetic or fixture player pool). Nothing touches the network or the real player database.
"""

from __future__ import annotations

import collections
import re
from typing import Any, Iterable

from modules.sim import game_state as gs
from modules.sim import league_core as core
from modules.sim.game_types import slot_positions

# Keys that must never appear in anything a person is sent: hidden ratings, account ids, other people's private lists.
PRIVATE_KEYS = {"seed", "sd", "user_id", "host_user_id", "actor_user_id", "from_user", "to_user", "draft_queue", "payload", "blocker_id", "blocked_id",
                "birth_month", "birth_year", "birthday", "market", "mean", "hidden_rating", "ros_sd"}  # (the player rows show adp and ppg on purpose)
ID_SHAPE = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")


def route_of(path: str) -> str:
    """A path with its ids folded, so refusals are counted per screen and not per league."""

    path = path.split("?")[0]
    path = ID_SHAPE.sub("{id}", path)
    path = re.sub(r"/lobbies/[A-Z0-9]{6}", "/lobbies/{code}", path)
    path = re.sub(r"/real-leagues/[A-Z0-9]{6}", "/real-leagues/{code}", path)
    path = re.sub(r"/(teams|players|trades|claims|inbox)/[^/]+", r"/\1/{x}", path)
    return path


class Recorder:
    """Counts requests and collects findings (things that are wrong) and notes (refusals worth a look)."""

    def __init__(self) -> None:
        self.requests = 0
        self.findings: list[str] = []
        self.refusals: collections.Counter = collections.Counter()  # (route, reason) -> n
        self.no_message: collections.Counter = collections.Counter()  # (route, reason) refused with no message
        self.statuses: collections.Counter = collections.Counter()
        self._kinds: dict[str, int] = {}
        self.unprocessable: list = []

    def bad(self, text: str, kind: str = "") -> None:
        key = kind or re.sub(r" as [\w-]+", " as X", re.sub(r"(week|pick|round) \d+", r"\1 N", text))  # one line per kind of problem, not per person and week
        if key not in self._kinds:
            self._kinds[key] = 1
            self.findings.append(text)
        else:
            self._kinds[key] += 1


def walk(obj: Any) -> Iterable[tuple[str, Any]]:
    if isinstance(obj, dict):
        for k, v in obj.items():
            yield k, v
            yield from walk(v)
    elif isinstance(obj, list):
        for v in obj:
            yield from walk(v)


class Api:
    """One client for every account. ``call`` returns (status, json) and records what happened."""

    def __init__(self, client, rec: Recorder, users: Iterable[str] = (), private_keys: set[str] | None = None) -> None:
        self.client, self.rec = client, rec
        self.users = set(users)
        self.private = PRIVATE_KEYS if private_keys is None else private_keys
        self.trace: list[tuple[str, str, str, int]] = []

    def call(self, method: str, path: str, user: str, body: Any = None, *, where: str = "", expect_ok: bool = False, leak_ok: Iterable[str] = ()):
        self.rec.requests += 1
        res = self.client.request(method, path, json=body, headers={"Authorization": user})
        self.rec.statuses[res.status_code] += 1
        self.trace.append((method, path, user, res.status_code))
        tag = f"{method} {route_of(path)}"
        if res.status_code >= 500:
            self.rec.bad(f"{where}: 5xx {res.status_code} {tag} as {user}: {res.text[:160]}")
            return res.status_code, {}
        try:
            data = res.json()
        except ValueError:
            self.rec.bad(f"{where}: not JSON {tag} {res.status_code}")
            return res.status_code, {}
        if res.status_code >= 400:
            if res.status_code not in (404, 422, 429, 401):
                self.rec.bad(f"{where}: unexpected {res.status_code} {tag}")
            self.rec.refusals[(tag, res.status_code)] += 1
            if res.status_code == 422:
                self.rec.unprocessable.append((tag, body, str(data)[:200]))
            return res.status_code, data
        if isinstance(data, dict):
            reason = data.get("reason")
            if reason:
                self.rec.refusals[(tag, reason)] += 1
                if not data.get("message"):
                    self.rec.no_message[(tag, reason)] += 1
            elif data.get("ok") is False:
                self.rec.bad(f"{where}: ok false with no reason {tag} as {user}")
            if expect_ok and (reason or data.get("ok") is False):
                self.rec.bad(f"{where}: {tag} as {user} was refused: {reason} {str(data.get('message'))[:100]}")
        self.check_private(data, user, tag, where, set(leak_ok))
        return res.status_code, data

    def check_private(self, data: Any, user: str, tag: str, where: str, leak_ok: set[str]) -> None:
        for k, v in walk(data):
            if k == "seed" and not (isinstance(v, int) and v >= 100000):
                continue  # a playoff seed is a small number and is shown on purpose; the league's random seed is a big one
            if k in self.private and k not in leak_ok:
                self.rec.bad(f"{where}: private field '{k}' in {tag} as {user}", kind=f"private field {k}")
                return
            if isinstance(v, str) and v in self.users and v != user and k not in ("is_you",):
                self.rec.bad(f"{where}: another account id '{v}' shown in {tag} as {user} (key {k})", kind=f"account id in {k}")
                return

    def get(self, path, user, **kw):
        return self.call("GET", path, user, None, **kw)

    def post(self, path, user, body=None, **kw):
        return self.call("POST", path, user, body if body is not None else {}, **kw)

    def put(self, path, user, body=None, **kw):
        return self.call("PUT", path, user, body if body is not None else {}, **kw)

    def delete(self, path, user, **kw):
        return self.call("DELETE", path, user, None, **kw)


# ------------------------------------------------------------------ invariants of one league's state


def state_problems(snap, state, where: str, *, ai_roster_limit: bool = True) -> list[str]:
    S = snap.settings
    out: list[str] = []
    owners: dict[str, str] = {}
    for tid in snap.tids:
        squads = {"roster": state.rosters.get(tid, []), "ir": state.ir.get(tid, []), "taxi": state.taxi.get(tid, [])}
        for name, pids in squads.items():
            for p in pids:
                if p in owners:
                    out.append(f"{where}: player {p} is on two teams ({owners[p]} and {tid}/{name})")
                owners[p] = tid
                if p not in snap.players:
                    out.append(f"{where}: {tid}/{name} holds unknown player {p}")
        if S.reserves and len(state.ir.get(tid, [])) > S.ir_slots:
            out.append(f"{where}: team {tid} IR over capacity")
        if S.reserves and len(state.taxi.get(tid, [])) > S.taxi_slots:
            out.append(f"{where}: team {tid} taxi over capacity")
        if ai_roster_limit and state.status in ("in_season", "playoffs") and tid not in state.seats and len(state.rosters.get(tid, [])) > S.roster_limit:
            out.append(f"{where}: AI team {tid} over the roster limit ({len(state.rosters[tid])} > {S.roster_limit})")
        seen = set()
        for slot, pid in state.lineups.get(tid, []):
            if pid is None:
                continue
            if pid in seen:
                out.append(f"{where}: team {tid} lineup repeats {pid}")
            seen.add(pid)
            if pid not in state.rosters.get(tid, []):
                out.append(f"{where}: team {tid} lineup holds {pid}, who is not on the roster")
            elif snap.players[pid].pos not in slot_positions(slot):
                out.append(f"{where}: team {tid} has {pid} ({snap.players[pid].pos}) in a {slot} slot")
    if state.status == "in_season" and not 0 <= state.week <= S.total_weeks + 1:
        out.append(f"{where}: week {state.week} out of range")
    # picks: each used once and in order
    pn = [p.get("pick_no", p.get("n")) for p in state.picks]
    pids = [p.get("pid", p.get("player_id")) for p in state.picks]
    if len([x for x in pids if x]) != len({x for x in pids if x}):
        out.append(f"{where}: a player was drafted twice")
    if pn and None not in pn and pn != sorted(set(pn)):
        out.append(f"{where}: draft pick numbers repeat or are out of order")
    return out


def standings_problems(snap, state, where: str) -> list[str]:
    """The saved standings must equal the sum of the weekly results; the weeks must be 1..n, each once; the records must add up."""

    out: list[str] = []
    weeks = [h["week"] for h in state.history]
    if weeks != list(range(1, len(weeks) + 1)):
        out.append(f"{where}: weeks played are {weeks}, a week was skipped or played twice")
    tot = {t: {"w": 0, "l": 0, "t": 0, "pf": 0.0, "pa": 0.0} for t in snap.tids}
    for h in state.history:
        if h["kind"] != "regular":
            continue
        seen_teams = []
        for g in h["games"]:
            hs, aws = float(g["home_pts"]), float(g["away_pts"])
            seen_teams += [g["home"], g["away"]]
            for me, mine, theirs in ((g["home"], hs, aws), (g["away"], aws, hs)):
                r = "w" if mine > theirs else "l" if mine < theirs else "t"
                tot[me][r] += 1
                tot[me]["pf"] += mine
                tot[me]["pa"] += theirs
        if len(seen_teams) != len(set(seen_teams)):
            out.append(f"{where}: a team plays twice in week {h['week']}")
    for t in snap.tids:
        s = state.stand[t]
        for key in ("w", "l", "t"):
            if int(s[key]) != tot[t][key]:
                out.append(f"{where}: team {t} {key} saved {s[key]} but the weeks add to {tot[t][key]}")
        for key in ("pf", "pa"):
            if abs(float(s[key]) - tot[t][key]) > 0.05:
                out.append(f"{where}: team {t} {key} saved {s[key]} but the weeks add to {round(tot[t][key], 2)}")
    if sum(int(state.stand[t]["w"]) for t in snap.tids) != sum(int(state.stand[t]["l"]) for t in snap.tids):
        out.append(f"{where}: league wins {sum(int(state.stand[t]['w']) for t in snap.tids)} != losses")
    return out


def replay_problem(store, lid: str, snap, state, where: str) -> list[str]:
    from modules.sim.game_state import GameState, fold

    events = store.load_events(lid, 0)
    seqs = [e["seq"] for e in events]
    out: list[str] = []
    if seqs != list(range(1, len(seqs) + 1)) and seqs != list(range(len(seqs))):
        if len(set(seqs)) != len(seqs):
            out.append(f"{where}: the log repeats a sequence number")
    cold = fold(snap, events, GameState(snap))
    if cold.digest() != state.digest():
        out.append(f"{where}: the saved state differs from a replay of the log")
    return out


def league_problems(store, lid: str, where: str, *, replay: bool = False) -> list[str]:
    snap = core.get_snapshot(store, lid)
    state = store.load_state(lid, snap)
    out = state_problems(snap, state, where) + standings_problems(snap, state, where)
    if replay:
        out += replay_problem(store, lid, snap, state, where)
    return out


# ------------------------------------------------------------------ the same number in every place it is shown


def team_rows(standings: list[dict]) -> dict[str, dict]:
    return {str(r["team_id"]): r for r in standings}


def agreement_problems(api: Api, base: str, user: str, state, snap, where: str) -> list[str]:
    """Points and records shown in the league page, the standings, the team page and the recap must be the same numbers."""

    out: list[str] = []
    _, lg = api.get(f"{base}/game/league", user, where=where)
    rows = team_rows(lg.get("standings") or [])
    for tid, s in state.stand.items():
        r = rows.get(tid)
        if r is None:
            continue
        if (r["wins"], r["losses"], r["ties"]) != (int(s["w"]), int(s["l"]), int(s["t"])):
            out.append(f"{where}: standings show {r['wins']}-{r['losses']}-{r['ties']} for team {tid}, the state has {int(s['w'])}-{int(s['l'])}-{int(s['t'])}")
        if abs(float(r["pf"]) - float(s["pf"])) > 0.06 or abs(float(r["pa"]) - float(s["pa"])) > 0.06:
            out.append(f"{where}: standings show PF/PA {r['pf']}/{r['pa']} for team {tid}, the state has {s['pf']:.1f}/{s['pa']:.1f}")
    # schedule results equal the saved weeks
    played = {h["week"]: h for h in state.history}
    for wk in lg.get("schedule") or []:
        h = played.get(wk["week"])
        if h is None:
            continue
        a = sorted((g["home"], g["away"], round(float(g["home_pts"]), 1), round(float(g["away_pts"]), 1)) for g in h["games"])
        b = sorted((g["home"], g["away"], round(float(g["home_pts"] or 0), 1), round(float(g["away_pts"] or 0), 1)) for g in wk["games"])
        if a != b:
            out.append(f"{where}: the schedule page shows different scores for week {wk['week']} than the saved week")
    return out


def hand_set_problems(store, lid: str, where: str) -> list[str]:
    """A lineup a person set by hand for a week is the lineup that plays: nothing automatic changes it before the week is scored (a player who left the roster is the only change)."""

    from modules.sim.game_state import GameState, apply_event

    snap = core.get_snapshot(store, lid)
    state = GameState(snap)
    manual: dict[str, list] = {}
    out: list[str] = []
    for ev in store.load_events(lid, 0):
        p = ev.get("payload") or {}
        if ev["type"] == "lineup_set":
            tid = str(p.get("team"))
            if p.get("auto"):
                if tid in manual:
                    out.append(f"{where}: week {ev['week']}: an automatic lineup change overwrote the hand set lineup of team {tid}")
            elif state.seats.get(tid, {}).get("mode") == "human":
                manual[tid] = [list(r) for r in p["slots"]]
        elif ev["type"] == "week_scored":
            for tid, want in manual.items():
                have = {pid for _, pid in state.lineups.get(tid, []) if pid}
                kept = {pid for _, pid in want if pid and pid in state.rosters.get(tid, [])}
                if not kept <= have:
                    out.append(f"{where}: week {ev['week']}: team {tid} played a lineup that is not the one set by hand ({sorted(kept - have)} missing)")
            manual = {}
        apply_event(state, snap, ev)
    return out


def more_agreement_problems(api: Api, base: str, user: str, tid: str | None, state, snap, where: str, rng=None) -> list[str]:
    """The league page, the recap, the team page and a player's history show the numbers the saved state holds."""

    out: list[str] = []
    played = [h for h in state.history]
    _, home = api.get(base, user, where=where)
    for r in home.get("standings") or []:
        s = state.stand.get(str(r["team_id"]))
        if s and ((r["wins"], r["losses"], r["ties"]) != (int(s["w"]), int(s["l"]), int(s["t"])) or abs(float(r["pf"]) - float(s["pf"])) > 0.06):
            out.append(f"{where}: the league page shows {r['wins']}-{r['losses']}-{r['ties']} pf {r['pf']} for team {r['team_id']}, saved {int(s['w'])}-{int(s['l'])}-{int(s['t'])} pf {s['pf']:.1f}")
    last = home.get("last_result")
    if last and played:
        h = played[-1]
        want = sorted((g["home"], g["away"], round(float(g["home_pts"]), 1), round(float(g["away_pts"]), 1)) for g in h["games"])
        got = sorted((g["home"], g["away"], round(float(g["home_pts"]), 1), round(float(g["away_pts"]), 1)) for g in last.get("scores") or [])
        if last.get("week") == h["week"] and want != got:
            out.append(f"{where}: the league page's last result shows other scores than week {h['week']} saved")
        mine = last.get("you")
        if mine and tid:
            g = next((g for g in h["games"] if tid in (g["home"], g["away"])), None)
            if g:
                yours = float(g["home_pts"] if g["home"] == tid else g["away_pts"])
                if abs(float(mine["your_pts"]) - yours) > 0.06:
                    out.append(f"{where}: 'your points' in the last result is {mine['your_pts']}, the week saved {yours:.2f}")
    _, rc = api.get(f"{base}/game/recap", user, where=where)
    rec = rc.get("recap")
    if rec and played:
        h = next((x for x in played if x["week"] == rec["week"]), None)
        if h:
            want = sorted((g["home"], g["away"], round(float(g["home_pts"]), 1), round(float(g["away_pts"]), 1)) for g in h["games"])
            got = sorted((g["home"], g["away"], round(float(g["home_pts"]), 1), round(float(g["away_pts"]), 1)) for g in rec.get("scores") or [])
            if want != got:
                out.append(f"{where}: the recap of week {h['week']} shows other scores than the saved week")
    if tid:
        _, tp = api.get(f"{base}/game/teams/{tid}", user, where=where)
        rcd = (tp.get("team") or {}).get("record")
        s = state.stand.get(tid)
        if rcd and s and (rcd["wins"], rcd["losses"], rcd["ties"]) != (int(s["w"]), int(s["l"]), int(s["t"])):
            out.append(f"{where}: the team page shows {rcd['wins']}-{rcd['losses']}-{rcd['ties']}, saved {int(s['w'])}-{int(s['l'])}-{int(s['t'])}")
    if rng is not None and played:
        pids = [p for p, pts in state.points.items() if any(x is not None for x in pts)]
        for pid in rng.sample(pids, min(3, len(pids))):
            _, ph = api.get(f"{base}/game/players/{pid}/history", user, where=where)
            seasons = ph.get("seasons") or []
            if not seasons:
                continue
            games = [x for x in state.points[pid] if x is not None]
            cur = seasons[-1]
            if cur.get("games") is not None and cur["games"] > len(games):  # (weeks as a free agent are not counted on a team's page)
                out.append(f"{where}: player {pid} history shows {cur['games']} games {cur['points']} points, saved {len(games)} games {sum(games):.1f} (weeks {[i + 1 for i, x in enumerate(state.points[pid]) if x is not None]}; history seasons {[ (x.get('games'), x.get('points')) for x in seasons]}; entries {[(e.get('kind'), e.get('week'), e.get('team_name')) for e in ph.get('entries') or []]})")
    return out
