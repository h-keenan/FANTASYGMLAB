"""``/v1/sim/gauntlet*``: what The Gauntlet tells each person (the rules are in gauntlet_rules.py, the worker in gauntlet.py).

Every answer is ``{ok, reason, message?, ...}`` with HTTP 200 for rules; no answer holds an account id, a seed or another person's lineup. Times are
UTC instants (``2027-01-07T01:00:00Z``). Reads are bounded: a page reads the Gauntlet row, the person's own rows, one cut row, and the members of the
pools on the page, never a pool's game state.
"""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Any, Mapping

from modules.sim import gauntlet as engine
from modules.sim import card_styles
from modules.sim import gauntlet_rules as rules
from modules.sim import usernames
from modules.sim.gauntlet import say
from modules.sim.gauntlet_store import GauntletStore
from modules.sim.league_store import GONE, LeagueStore, iso, parse_time

STAGES = ("none", "signup", "waiting", "pool_stage", "knockout", "finished", "put_off")


def _t(value: Any) -> str | None:
    return None if not value else str(value)


# ------------------------------------------------------------------- the stage


def stage_of(g: Mapping[str, Any] | None, now: datetime) -> str:
    if g is None:
        return "none"
    status = g["status"]
    if status == "put_off":
        return "put_off"
    if status == "complete":
        return "finished"
    if status == "open":
        return "signup" if now < parse_time(g["closes_at"]) else "waiting"
    if now < parse_time(g["starts_at"]):
        return "waiting"
    return "pool_stage" if int(g["cut_done"]) < 0 else "knockout"


def times(g: Mapping[str, Any]) -> dict[str, Any]:
    starts = parse_time(g["starts_at"])
    return {"opens_at": g["opens_at"], "closes_at": g["closes_at"], "starts_at": g["starts_at"], "first_night_at": iso(rules.night_at(starts, 1)),
            "pool_stage_ends_at": iso(rules.night_at(starts, rules.POOL_NIGHTS)),
            "knockout_at": [iso(rules.night_at(starts, rules.POOL_NIGHTS + k)) for k in range(1, rules.KNOCKOUT_NIGHTS + 1)],
            "ends_at": iso(rules.night_at(starts, rules.LAST_NIGHT))}


def rules_block(steps: list[int] | None = None) -> dict[str, Any]:
    return {"pool_size": rules.POOL_SIZE, "pool_nights": rules.POOL_NIGHTS, "advance_per_pool": rules.ADVANCE_PER_POOL, "knockout_nights": rules.KNOCKOUT_NIGHTS,
            "min_entrants": rules.MIN_ENTRANTS, "team_name_max": rules.TEAM_NAME_MAX, "free": True, "steps": steps,
            "summary": "Top 2 of each pool go on. Then 3 knockout nights."}


def _counts(g: Mapping[str, Any]) -> dict[int, Mapping[str, Any]]:
    return {int(c["night"]): c for c in (g.get("counts") or [])}


def ladder(g: Mapping[str, Any], stage: str) -> list[dict[str, Any]]:
    """The picture's steps: who plays the pools, night 1, night 2, night 3, and the one champion. Each says how many are people and how many AI GMs."""

    people = int(g.get("entered_n") or 0)
    if g.get("steps"):
        steps, teams, projected = list(g["steps"]), int(g["teams_n"]), False
    elif people >= int(g["min_entrants"]):
        steps = rules.ladder_steps(rules.pools_for(people))
        teams, projected = rules.pools_for(people) * rules.POOL_SIZE, True
    else:
        return []
    counts = _counts(g)
    cut_done = int(g.get("cut_done") if g.get("cut_done") is not None else -1)
    rows = [("pools", "Pools", teams, people, teams - people)]
    for night in range(1, 4):
        c = counts.get(night - 1)
        rows.append((f"night_{night}", f"Night {night}", steps[night - 1], c["people_keep"] if c else None, c["ai_keep"] if c else None))
    c3 = counts.get(3)
    rows.append(("champion", "Champion", 1, c3["people_keep"] if c3 else None, c3["ai_keep"] if c3 else None))
    out = []
    for i, (key, label, n, p, a) in enumerate(rows):
        done = stage == "finished" or i <= cut_done  # the pools are done once cut 0 is, night k once cut k is
        current = not done and i == cut_done + 1 and stage in ("pool_stage", "knockout")
        out.append({"key": key, "label": label, "teams": n, "people": p, "ai_gms": a, "status": "done" if done else "current" if current else "upcoming",
                    "projected": projected})
    return out


def field_block(g: Mapping[str, Any], stage: str) -> dict[str, Any]:
    """The honest count: how many people and how many AI GMs are in the field now."""

    people = int(g.get("entered_n") or 0)
    counts = _counts(g)
    if not g.get("steps"):
        teams = rules.pools_for(people) * rules.POOL_SIZE if people >= int(g["min_entrants"]) else None
        return {"people": people, "ai_gms": None if teams is None else teams - people, "teams": teams, "pools": None if teams is None else teams // rules.POOL_SIZE,
                "projected": True, "people_entered": people, "basis": "signup", "counted_at": g.get("counted_at")}
    last = counts[max(counts)] if counts else None
    teams, keep = (int(last["keep"]), last) if last else (int(g["teams_n"]), None)
    return {"people": keep["people_keep"] if keep else people, "ai_gms": keep["ai_keep"] if keep else int(g["teams_n"]) - people, "teams": teams,
            "pools": int(g["pools_n"]), "projected": False, "people_entered": people, "basis": "cut" if keep else "draw", "counted_at": None}


# ------------------------------------------------------------- the person's seat


def my_pool(gs: GauntletStore, g: Mapping[str, Any], user_id: str) -> tuple[dict[str, Any] | None, dict[str, Any] | None]:
    """(the pool's league row, the person's member row) for this Gauntlet, or (None, None). Two reads: the person's seats, then those leagues."""

    gid = str(g["id"])
    seats = {str(m["league_id"]): m for m in gs.leagues.memberships(user_id)}
    if not seats:
        return None, None
    for row in gs.leagues.by_ids(list(seats)):
        parsed = rules.parse_slot(row.get("slot_key"))
        if parsed and parsed[0] == gid:
            return row, seats[str(row["id"])]
    return None, None


def _finish_block(row: Mapping[str, Any] | None) -> dict[str, Any] | None:
    if row is None:
        return None
    return {"season": int(row["season"]), "finish": row["finish"], "label": row["label"], "place": row.get("place"), "of": row.get("of_n"),
            "pool_no": row.get("pool_no"), "pool_rank": row.get("pool_rank"), "team_name": row.get("team_name"),
            "record": None if row.get("wins") is None else {"wins": row["wins"], "losses": row["losses"], "ties": row.get("ties") or 0},
            "counts": {"people_entered": row.get("people_entered"), "teams": row.get("teams_total"), "people_in_field": row.get("people_in_field"),
                       "ai_gms_in_field": row.get("ai_in_field")}}


def _pool_block(league: Mapping[str, Any], member: Mapping[str, Any], parsed_pool: int) -> dict[str, Any]:
    return {"league_id": league["id"], "pool_no": parsed_pool, "name": league["name"], "team_id": member.get("tid"), "team_name": member["team_name"],
            "status": league["status"], "day": int(league.get("tick_no") or 0), "next_due_at": league.get("next_due_at"),
            "started": league["status"] != "open", "page": "league_home"}


def state(store: LeagueStore, user_id: str, now: datetime) -> dict[str, Any]:
    gs = GauntletStore(store)
    g = gs.latest()
    if g is None:
        return say(state="none", message="The Gauntlet has not opened yet.", rules=rules_block(), you=None, free=True)
    stage = stage_of(g, now)
    entrant = gs.entrant(str(g["id"]), user_id)
    entered = entrant is not None and entrant.get("status") == "entered"
    left = entrant is not None and entrant.get("status") == "left"
    out: dict[str, Any] = {"state": stage, "season": int(g["season"]), "name": g["name"], "free": True, "times": times(g), "rules": rules_block(g.get("steps")),
                           "field": field_block(g, stage), "ladder": ladder(g, stage), "pools": g.get("pools_n"), "champion": None}
    you: dict[str, Any] = {"entered": entered, "left": left, "team_name": entrant["team_name"] if entrant else None, "status": "not_entered", "pool": None,
                           "alive": None, "pool_result": None, "finish": None}
    if stage == "put_off":
        out["message"] = (f"The Gauntlet was put off this season: it needs at least {g['min_entrants']} people and {int(g['entered_n'])} entered. "
                          "Nobody was entered into a pool and nothing was lost.")
        out["put_off"] = {"needed": int(g["min_entrants"]), "entered": int(g["entered_n"])}
        you["status"] = "put_off" if entered else "not_entered"
    elif stage == "signup":
        out["message"] = "Sign-up is open." if entered else "Sign-up is open. Free to enter."
        you["status"] = "entered" if entered else "not_entered"
        out["needs_more"] = max(0, int(g["min_entrants"]) - int(g.get("entered_n") or 0))
    elif entrant is not None:
        you["status"] = "left" if left else "in_pools"
    if stage in ("waiting", "pool_stage", "knockout", "finished") and g.get("steps") and entrant is not None:
        league, member = my_pool(gs, g, user_id)
        cut_done = int(g["cut_done"])
        if league is not None and member is not None:
            pool_no = rules.parse_slot(league["slot_key"])[1]
            you["pool"] = _pool_block(league, member, pool_no)
            if cut_done >= 0:
                rows = gs.scores(str(g["id"]), 0, pools=[pool_no], per_pool=rules.POOL_SIZE)
                mine = next((r for r in rows if str(r["tid"]) == str(member.get("tid"))), None)
                if mine is not None:
                    you["pool_result"] = {"rank": int(mine["pool_rank"]), "wins": mine["wins"], "losses": mine["losses"], "ties": mine["ties"],
                                          "advanced": int(mine["pool_rank"]) <= rules.ADVANCE_PER_POOL}
                last = gs.cut(str(g["id"]), cut_done)
                kept = {(int(e[0]), str(e[1])) for e in last["order"][:int(last["keep"])]} if last else set()
                you["alive"] = (pool_no, str(member.get("tid"))) in kept
                you["status"] = "alive" if you["alive"] else "out"
            else:
                you["alive"] = True
                you["status"] = "in_pools"
        elif not left:
            you["status"] = "out"
        res = gs.result(str(g["id"]), user_id)
        you["finish"] = _finish_block(res)
        if res is not None:
            you["status"] = "champion" if res["finish"] == "champion" else "out"
    out["you"] = you
    elapsed = int((now - parse_time(g["starts_at"])).total_seconds() // 86400) if stage in ("waiting", "pool_stage", "knockout", "finished") else 0
    if card_styles.enabled():  # one plain line for the prize; absent (and the answer unchanged) with the flag off
        out["prize"] = card_styles.PRIZE_LINE
    out["schedule"] = {"pool_day": max(0, min(rules.POOL_NIGHTS, elapsed)), "pool_nights": rules.POOL_NIGHTS}  # "Day 10 of 14" on the picture
    if g.get("champion"):
        out["champion"] = {"pool_no": g["champion"]["pool_no"], "name": g["champion"]["name"], "score": g["champion"]["score"]}
    night = int(g["cut_done"]) + 1 if g.get("steps") else None
    if stage in ("pool_stage", "knockout") and night is not None and night <= 3:
        out["next_night"] = {"night": night, "label": "Pool stage ends" if night == 0 else f"Knockout night {night}",
                             "at": iso(rules.cut_night_at(parse_time(g["starts_at"]), night))}
    waiting = "Pools are set. The first night is the day after the pools start." if g.get("steps") else "Sign-up is closed. The pools are drawn in a moment."
    out["message"] = out.get("message") or {"waiting": waiting,
                                            "pool_stage": "Pool stage: top 2 of each pool go on.", "knockout": "Knockout nights: the best scores go on.",
                                            "finished": "The Gauntlet is finished."}.get(stage, "")
    return say(**out)


# --------------------------------------------------------------- enter, leave


def _minutes(n: int) -> timedelta:
    return timedelta(minutes=n)


def enter(store: LeagueStore, user_id: str, team_name: Any, now: datetime) -> dict[str, Any]:
    gs = GauntletStore(store)
    g = gs.latest()
    if g is None or g["status"] == "complete":
        return say("gauntlet_not_open", message="The Gauntlet is not open for sign-up right now.")
    if g["status"] == "put_off":
        return say("gauntlet_put_off", message="The Gauntlet was put off this season because too few people entered.")
    if g["status"] != "open" or now >= parse_time(g["closes_at"]) - _minutes(rules.ENTRY_CUTOFF_MINUTES):
        return say("signup_closed", message="Sign-up for The Gauntlet has closed.")
    gid = str(g["id"])
    name = engine.sign_name(team_name)  # raises ValueError for a name that cannot be used (HTTP 422, like a ranked league)
    existing = gs.entrant(gid, user_id)
    if existing is not None and existing.get("status") == "entered":
        return say(entered=True, changed=False, team_name=existing["team_name"], message="You are in The Gauntlet.")
    added = gs.add_entrant({"gauntlet_id": gid, "user_id": user_id, "team_name": name, "status": "entered", "joined_at": iso(now), "left_at": None})
    if not added and gs.entrant(gid, user_id) is None:
        return say("busy", message="Try again.")
    row = gs.entrant(gid, user_id) or {"team_name": name}
    engine.refresh_count(gs, g, now)  # the count the page shows is kept at the write, so every read is right (the worker's recount only confirms it)
    return say(entered=True, changed=added, team_name=row["team_name"], entrants=len(gs.entrants(gid)), message="You are in The Gauntlet.")


def leave(store: LeagueStore, user_id: str, now: datetime) -> dict[str, Any]:
    """Before the draw: free, the entry just goes. After the pools are drawn: an AI GM plays the team from the next night (as in ranked leagues) and
    the person gets no finish."""

    gs = GauntletStore(store)
    g = gs.latest()
    if g is None:
        return say("gauntlet_not_open", message="The Gauntlet is not open right now.")
    gid = str(g["id"])
    entrant = gs.entrant(gid, user_id)
    if entrant is None or entrant.get("status") == "left":
        return say(left=True, changed=False, message="You are not in The Gauntlet.")
    status = g["status"]
    if status == "open":
        if now >= parse_time(g["closes_at"]) - _minutes(rules.ENTRY_CUTOFF_MINUTES):
            return say("starting_now", message="The Gauntlet is about to start. Try again in a minute.")
        gs.remove_entrant(gid, user_id)
        engine.refresh_count(gs, g, now)
        return say(left=True, changed=True, message="You are out of The Gauntlet.")
    if status == "put_off":
        return say(left=True, changed=False, message="The Gauntlet was put off this season. There is nothing to leave.")
    if status == "complete":
        return say("gauntlet_finished", message="The Gauntlet is finished.")
    changed = gs.set_entrant_if(gid, user_id, {"status": "entered"}, {"status": "left", "left_at": iso(now)})
    league, member = my_pool(gs, g, user_id)
    if league is not None and member is not None:  # the seat goes to an AI GM: the member row is closed now, the pool's next night puts the seat on autopilot
        store.set_member_if(str(league["id"]), user_id, {"status": "active"}, {"status": "left"})
    return say(left=True, changed=changed, message="You are out of The Gauntlet. An AI GM runs your team from the next night.")


# ------------------------------------------------------------- my pool, board


def pool(store: LeagueStore, user_id: str, now: datetime) -> dict[str, Any]:
    gs = GauntletStore(store)
    g = gs.latest()
    if g is None or not g.get("steps"):
        return say("no_pool", message="Pools are drawn when sign-up closes.", pool=None)
    league, member = my_pool(gs, g, user_id)
    if league is None or member is None:
        return say("no_pool", message="You are not in a Gauntlet pool.", pool=None)
    pool_no = rules.parse_slot(league["slot_key"])[1]
    return say(pool={**_pool_block(league, member, pool_no), "advance_per_pool": rules.ADVANCE_PER_POOL, "pool_nights": rules.POOL_NIGHTS})


def _display(store: LeagueStore, viewer: str, gid: str, entries: list[Mapping[str, Any]]) -> dict[tuple[int, str], dict[str, Any]]:
    """``{(pool_no, tid): {name, is_person, is_you}}`` with hidden and reported names shown as elsewhere ("Team N")."""

    ids = {rules.pool_league_id(gid, p): p for p in sorted({int(e["pool_no"]) for e in entries})}
    members = store.members_of(list(ids))
    reported = {(str(r["league_id"]), str(r["tid"])) for r in store.reports(reporter_id=viewer)}
    out: dict[tuple[int, str], dict[str, Any]] = {}
    for e in entries:
        lid, tid = rules.pool_league_id(gid, int(e["pool_no"])), str(e["tid"])
        m = next((x for x in members.get(lid, []) if str(x.get("tid") or "") == tid), None)
        person = bool(m and m.get("status") not in GONE)
        mine = bool(person and str(m["user_id"]) == viewer)
        hidden = bool(m and not mine and (m.get("name_review") == "hidden" or (lid, tid) in reported))
        out[(int(e["pool_no"]), tid)] = {"name": f"Team {tid}" if hidden else str(e["name"]), "is_person": person, "is_you": mine, "name_hidden": bool(mine and m.get("name_review") == "hidden"),
                                         "account": str(m["user_id"]) if person else ""}  # the account never leaves the server: board() only uses it to read usernames
    return out


def board(store: LeagueStore, user_id: str, night: int, page: int, page_size: int, now: datetime) -> dict[str, Any]:
    """One knockout night across all pools, best score first, with the cut line and the person's own place. Before the night is played it lists
    the teams that go through to it (no scores yet); while it is being played it is provisional; once cut it is final."""

    if night not in (1, 2, 3):
        return say("night_not_found", message="There are three knockout nights: 1, 2 and 3.")
    page, page_size = max(1, page), max(1, min(rules.PAGE_MAX, page_size))
    gs = GauntletStore(store)
    g = gs.latest()
    if g is None or not g.get("steps") or int(g["cut_done"]) < 0:
        return say("night_not_ready", message="Knockout nights start after the pool stage.")
    gid, seed, steps = str(g["id"]), int(g["seed"]), list(g["steps"])
    cut = gs.cut(gid, night)
    final = cut is not None
    if final:
        order = [list(e) for e in cut["order"]]
        played = len(order)
    else:
        prev = gs.cut(gid, night - 1)
        if prev is None:
            return say("night_not_ready", message=f"Knockout night {night} is set after night {night - 1}.")
        field = [list(e) for e in prev["order"][:int(prev["keep"])]]
        rows = gs.scores(gid, night, pools=sorted({int(e[0]) for e in field}), per_pool=rules.ADVANCE_PER_POOL)
        scored = {(int(r["pool_no"]), str(r["tid"])): r["score"] for r in rows}
        played_entries = [[e[0], e[1], scored[(int(e[0]), str(e[1]))], e[3], e[4], e[5]] for e in field if (int(e[0]), str(e[1])) in scored]
        waiting = [[e[0], e[1], None, e[3], e[4], e[5]] for e in field if (int(e[0]), str(e[1])) not in scored]
        order = rules.rank_field(seed, night, played_entries) + sorted(waiting, key=lambda e: (int(e[3]), -round(float(e[4]), 2), int(e[0]), str(e[1])))
        played = len(played_entries)
    keep = int(cut["keep"]) if final else steps[night]
    league, member = my_pool(gs, g, user_id)
    mine_key = (rules.parse_slot(league["slot_key"])[1], str(member.get("tid"))) if league is not None and member is not None else None
    start = (page - 1) * page_size
    window = order[start:start + page_size]
    me_pos = next((i for i, e in enumerate(order) if mine_key and (int(e[0]), str(e[1])) == mine_key), None)
    shown = [{"pool_no": e[0], "tid": e[1], "name": e[5]} for e in window] + ([{"pool_no": order[me_pos][0], "tid": order[me_pos][1], "name": order[me_pos][5]}] if me_pos is not None else [])
    names = _display(store, user_id, gid, shown)

    def plain_row(i: int, e: list[Any]) -> dict[str, Any]:
        d = names[(int(e[0]), str(e[1]))]
        return {"rank": i + 1, "pool_no": int(e[0]), "team_id": str(e[1]), "name": d["name"], "is_person": d["is_person"], "is_you": d["is_you"],
                "score": e[2], "pool_rank": int(e[3]), "advanced": (i < keep) if final else None, "line": "advance" if i < keep else "out"}

    found = usernames.lookup(store, user_id, [d["account"] for d in names.values() if d["account"]]) if usernames.enabled() else {}  # ONE read for the page

    def row(i: int, e: list[Any]) -> dict[str, Any]:
        out = plain_row(i, e)
        d = names[(int(e[0]), str(e[1]))]
        if d["account"] in found:
            out["username"] = found[d["account"]]
        return out

    return say(night=night, label=f"Knockout night {night}", final=final, played=played, field=len(order), keep=keep,
               cut_line={"after_rank": keep, "score": cut.get("cut_score") if final else None, "next_best_out": cut.get("first_out_score") if final else None},
               at=iso(rules.night_at(parse_time(g["starts_at"]), rules.POOL_NIGHTS + night)), total=len(order), page=page, page_size=page_size,
               items=[row(start + i, e) for i, e in enumerate(window)], me=None if me_pos is None else row(me_pos, order[me_pos]),
               people=int(cut["people_in"]) if final else None, ai_gms=int(cut["ai_in"]) if final else None)


# -------------------------------------------------------------------- results


def results(store: LeagueStore, user_id: str, now: datetime) -> dict[str, Any]:
    """Past Gauntlets, newest first, each with its champion and the person's own finish."""

    gs = GauntletStore(store)
    rows = gs.finished(12)
    mine = {str(r["gauntlet_id"]): r for r in gs.results_of(user_id, 24)}
    names: dict[tuple[int, str], dict[str, Any]] = {}
    for r in rows:  # one pool per champion: the person's name is checked in the pool the champion played in
        if r.get("champion"):
            names[(str(r["id"]), int(r["champion"]["pool_no"]))] = _display(store, user_id, str(r["id"]), [{**r["champion"], "pool_no": r["champion"]["pool_no"]}])[
                (int(r["champion"]["pool_no"]), str(r["champion"]["tid"]))]
    out = []
    for r in rows:
        champ = r.get("champion")
        shown = names.get((str(r["id"]), int(champ["pool_no"]))) if champ else None
        out.append({"season": int(r["season"]), "name": r["name"], "status": r["status"], "finished_at": r.get("finished_at"),
                    "people_entered": int(r["entered_n"]), "teams": r.get("teams_n"), "pools": r.get("pools_n"), "steps": r.get("steps"),
                    "champion": None if champ is None else {"pool_no": champ["pool_no"], "team_id": champ["tid"], "name": shown["name"], "is_person": shown["is_person"],
                                                          "is_you": shown["is_you"], "score": champ["score"]},
                    "you": _finish_block(mine.get(str(r["id"])))})
    return say(results=out)
