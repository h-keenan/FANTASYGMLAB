"""Real answers of the Sim league routes, for the pages' own tests.

Runs the real FastAPI routes in process (in-memory stores, a fixed clock, made-up people, every SIM_* flag on) through the states a
person meets, and writes ``web-next/src/lib/simServerAnswers.ts`` plus its byte-identical twin ``mobile/src/lib/simServerAnswers.ts``.
Each answer is assigned to the type the page reads it with, so ``tsc`` fails when the server and a page disagree. A Python test
(tests/test_sim_page_fixtures.py) regenerates the text and compares it, so the file cannot drift from the server.

    python scripts/sim_page_fixtures.py          # write both files
    python scripts/sim_page_fixtures.py --check  # exit 1 when they are out of date

Nothing here touches a real database, a real account or the network: every name below is made up.
"""

from __future__ import annotations

import itertools
import json
import os
import re
import secrets
import sys
import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.path.insert(1, str(ROOT / "tests"))  # the journeys reuse the test builders, which import each other by bare name

FLAGS = ("SIM_ENABLED", "SIM_LEAGUES_ENABLED", "SIM_FRIEND_SHARED_ENABLED", "SIM_DAILY_ENABLED", "SIM_REACTIONS_ENABLED", "SIM_TWISTS_ENABLED")
TARGETS = (ROOT / "web-next/src/lib/simServerAnswers.ts", ROOT / "mobile/src/lib/simServerAnswers.ts")

# name of a type -> the file (inside src/lib, without extension) it is exported from
TYPES = {
    "SimLobbyEnvelope": "simLobby", "SimLobbyOptions": "simLobby", "FriendEditResponse": "simFriendLeague", "FriendQueueResponse": "simFriendLeague",
    "CommissionerResponse": "simFriendCommissioner", "TradeCentre": "simFriendTrades", "TradeResponse": "simFriendTrades",
    "LeagueHomeResponse": "simLeagues", "LeagueListResponse": "simLeagues", "LeagueOptions": "simLeagues", "LeagueJoinResponse": "simLeagues",
    "LeagueEnvelope": "simLeagues", "LeagueLineupResponse": "simLeagues", "LeagueFreeAgentsResponse": "simLeagues", "LeagueCommandResponse": "simLeagues",
    "MyRankResponse": "simLeagueRanks", "LeaderboardResponse": "simLeagueRanks", "ProfileResponse": "simLeagueRanks",
    "ReactionsResponse": "simReactions", "SimDraftResponse": "simGame", "DailyTodayResponse": "simDaily", "DailyBoardResponse": "simDaily",
}

ENVELOPE_WHEN_REFUSED = frozenset({"LeagueLineupResponse", "LeagueFreeAgentsResponse", "TradeCentre", "MyRankResponse", "LeaderboardResponse"})


class Cases:
    def __init__(self) -> None:
        self.items: list[tuple[str, str, object]] = []

    def add(self, name: str, ts_type: str, value: object) -> object:
        assert ts_type in TYPES, ts_type
        assert isinstance(value, dict) and "ok" in value, f"{name}: not an answer a page reads ({value})"  # an HTTP error has no `ok`
        if value["ok"] is False and ts_type in ENVELOPE_WHEN_REFUSED:
            ts_type = "LeagueEnvelope"  # a refusal carries no lineup, no list: the page reads `ok` first
        assert name not in {n for n, _, _ in self.items}, name
        self.items.append((name, ts_type, value))
        return value


# ------------------------------------------------------------------------------------------------ steady ids and times


class Steady:
    """Pins every random draw (ids, seeds, codes) so two runs make the same answers, and names the ids in order of first sight."""

    def __init__(self) -> None:
        self.counter = itertools.count(1)
        self.saved: list[tuple[object, str, object]] = []

    def __enter__(self) -> "Steady":
        def patch(obj, attr, fn):
            self.saved.append((obj, attr, getattr(obj, attr)))
            setattr(obj, attr, fn)

        ids = itertools.count(1)
        patch(uuid, "uuid4", lambda: uuid.UUID(int=(0x4000 << 64) | (0x8000 << 48) | next(ids)))
        patch(secrets, "randbits", lambda n: 4242424242 % (1 << n))
        codes = itertools.count(1)
        patch(secrets, "choice", lambda seq: seq[next(codes) % len(seq)])
        tokens = itertools.count(1)
        patch(secrets, "token_urlsafe", lambda n=None: f"pid{next(tokens):06d}")
        return self

    def __exit__(self, *exc) -> None:
        for obj, attr, old in reversed(self.saved):
            setattr(obj, attr, old)


REAL_TIME = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:\+00:00|Z)")


def steady_times(value: object, real_day: str) -> object:
    """Times that came from the machine clock (a few rows stamp ``now``) become one fixed moment; every clock the routes were given stays."""

    if isinstance(value, dict):
        return {k: steady_times(v, real_day) for k, v in value.items()}
    if isinstance(value, list):
        return [steady_times(v, real_day) for v in value]
    if isinstance(value, str) and value.startswith(real_day) and REAL_TIME.fullmatch(value):
        return "2027-01-04T12:00:00Z"
    return value


# ---------------------------------------------------------------------------------------------------------- the journeys


def friend_league(cases: Cases) -> None:
    from tests.test_sim_friend_leagues import code_of, create, edit, hdr, join, leave, make_app, run_pass, start, view
    from tests.test_sim_friend_trades import centre, offer, tapp, tick, tpost
    from tests.test_sim_commissioner import home, post, play_out
    from modules.sim import game_api
    from modules.sim import league_core as core

    add = cases.add
    core.clear_caches()
    game_api.clear_pool_cache()

    def get(env, path, user):
        r = env.client.get(path, headers=hdr(user))
        return r.json()

    env = tapp()
    add("lobby_options", "SimLobbyOptions", get(env, "/v1/sim/lobbies/options", "host"))
    add("lobby_mine_none", "SimLobbyEnvelope", get(env, "/v1/sim/lobbies/mine", "host"))
    add("lobby_not_found", "SimLobbyEnvelope", view(env, "ZZZZZZ", "host"))
    out = create(env, name="Gridiron Gang", team_name="Dana FC")
    code = out["lobby"]["code"]
    add("lobby_created_host", "SimLobbyEnvelope", out)
    add("lobby_visitor", "SimLobbyEnvelope", view(env, code, "zed"))
    add("lobby_join_ann", "SimLobbyEnvelope", join(env, code, "ann", "Ann FC"))
    add("lobby_join_again", "SimLobbyEnvelope", join(env, code, "ann", "Ann FC"))
    add("lobby_join_not_found", "SimLobbyEnvelope", join(env, "ZZZZZZ", "ann", "Ann FC"))
    join(env, code, "ben", "Ben FC")
    add("lobby_member", "SimLobbyEnvelope", view(env, code, "ann"))
    add("lobby_mine", "SimLobbyEnvelope", get(env, "/v1/sim/lobbies/mine", "ann"))
    add("lobby_host_cannot_leave", "SimLobbyEnvelope", leave(env, code, "host"))
    add("lobby_edit_ok", "FriendEditResponse", edit(env, code, settings={"scoring": "ppr"}))
    add("lobby_edit_not_host", "FriendEditResponse", edit(env, code, "ann", settings={"scoring": "std"}))
    add("lobby_edit_refused", "FriendEditResponse", edit(env, code, settings={"watch": True}))
    add("lobby_queue_empty", "FriendQueueResponse", get(env, f"/v1/sim/lobbies/{code}/draft-queue", "ann"))
    solo = create(env, name="Quiet Room", team_name="Eli FC")
    add("lobby_start_too_few", "SimLobbyEnvelope", start(env, solo["lobby"]["code"]))
    add("lobby_start_not_host", "SimLobbyEnvelope", start(env, code, "ann"))
    started = start(env, code)
    lid = started["lobby"]["league_id"]
    add("lobby_started", "SimLobbyEnvelope", started)
    add("lobby_drafting_member", "SimLobbyEnvelope", view(env, code, "ann"))
    add("lobby_edit_after_start", "FriendEditResponse", edit(env, code, settings={"scoring": "half"}))
    add("league_home_starting", "LeagueHomeResponse", home(env, lid, "ann"))
    run_pass(env, env.clock[0])
    for who in ("host", "ann"):
        add(f"league_home_week1_{who}", "LeagueHomeResponse", home(env, lid, who))
    add("league_home_not_member", "LeagueHomeResponse", home(env, lid, "zed"))
    add("league_list_mine", "LeagueListResponse", get(env, "/v1/sim/leagues/mine", "ann"))
    add("league_lineup", "LeagueLineupResponse", get(env, f"/v1/sim/leagues/{lid}/lineup", "ann"))
    fa = get(env, f"/v1/sim/leagues/{lid}/free-agents", "ann")
    add("league_free_agents", "LeagueFreeAgentsResponse", fa)
    # a claim waiting for the next game, and the lineup that shows it
    free = fa["items"][0]["id"]
    week = home(env, lid, "ann")["league"]["week"]
    claim = {"kind": "claim", "command_id": "claim-ann-0001", "expected_week": week, "add": free}
    add("league_claim_ok", "LeagueCommandResponse", env.client.post(f"/v1/sim/leagues/{lid}/commands", json=claim, headers=hdr("ann")).json())
    add("league_claim_again", "LeagueCommandResponse", env.client.post(f"/v1/sim/leagues/{lid}/commands", json=claim, headers=hdr("ann")).json())
    add("league_claim_roster_full", "LeagueCommandResponse",
        env.client.post(f"/v1/sim/leagues/{lid}/commands", json={**claim, "command_id": "claim-ann-0002", "add": fa["items"][1]["id"]}, headers=hdr("ann")).json())
    add("league_command_old_week", "LeagueCommandResponse",
        env.client.post(f"/v1/sim/leagues/{lid}/commands", json={**claim, "command_id": "claim-ann-0003", "expected_week": week + 3}, headers=hdr("ann")).json())
    add("league_lineup_with_claim", "LeagueLineupResponse", get(env, f"/v1/sim/leagues/{lid}/lineup", "ann"))
    # trades between two people
    add("trades_none", "TradeCentre", centre(env, "ann", lid))
    made = offer(env, lid, "ann", "ben")
    add("trade_offer_ok", "TradeResponse", made)
    tid = made["trade_id"]
    add("trades_out", "TradeCentre", centre(env, "ann", lid))
    add("trades_in", "TradeCentre", centre(env, "ben", lid))
    add("trade_offer_again", "TradeResponse", offer(env, lid, "ann", "ben", **{"command_id": "same-again-01"}))
    add("trade_accept_not_recipient", "TradeResponse", tpost(env, "ann", lid, f"{tid}/accept"))
    add("trade_decline", "TradeResponse", tpost(env, "ben", lid, f"{tid}/decline"))
    second = offer(env, lid, "ann", "ben")
    add("trade_counter_ok", "TradeResponse", tpost(env, "ben", lid, f"{second['trade_id']}/counter",
                                                    give=[p["id"] for p in centre(env, "ben", lid)["you"]["roster"]["players"][2:3]],
                                                    get=[p["id"] for p in centre(env, "ann", lid)["you"]["roster"]["players"][2:3]]))
    add("trades_countered", "TradeCentre", centre(env, "ann", lid))
    add("trade_unknown", "TradeResponse", tpost(env, "ann", lid, f"{uuid.UUID(int=99)}/accept"))
    add("league_home_with_trades", "LeagueHomeResponse", home(env, lid, "ann"))
    # an offer left open runs out after two games
    third = offer(env, lid, "ben", "host")
    add("trade_offer_to_commissioner", "TradeResponse", third)
    tick(env, lid)
    tick(env, lid)
    add("trades_after_two_games", "TradeCentre", centre(env, "ben", lid))
    add("league_home_after_two_games", "LeagueHomeResponse", home(env, lid, "ann"))
    # commissioner tools
    add("commissioner_pause", "CommissionerResponse", post(env, "host", lid, "pause"))
    add("commissioner_pause_again", "CommissionerResponse", post(env, "host", lid, "pause"))
    add("commissioner_not_host", "CommissionerResponse", post(env, "ann", lid, "pause"))
    add("league_home_paused_host", "LeagueHomeResponse", home(env, lid, "host"))
    add("league_home_paused_member", "LeagueHomeResponse", home(env, lid, "ann"))
    add("trades_paused", "TradeCentre", centre(env, "ann", lid))
    add("commissioner_week_length_paused", "CommissionerResponse", post(env, "host", lid, "week-length", week_hours=24))
    add("commissioner_resume", "CommissionerResponse", post(env, "host", lid, "resume"))
    add("commissioner_rename", "CommissionerResponse", post(env, "host", lid, "rename", name="Gridiron Gang 2"))
    add("commissioner_week_length", "CommissionerResponse", post(env, "host", lid, "week-length", week_hours=72))
    add("commissioner_game_time", "CommissionerResponse", post(env, "host", lid, "game-time", game_hour=20))
    due = home(env, lid, "host")["league"]["next_due_at"]
    add("commissioner_extend", "CommissionerResponse", post(env, "host", lid, "extend", hours=24, expected_next_due_at=due))
    add("commissioner_extend_stale", "CommissionerResponse", post(env, "host", lid, "extend", hours=24, expected_next_due_at=due))
    add("league_home_host_tools", "LeagueHomeResponse", home(env, lid, "host"))
    ben = str(env.store.member(lid, "ben")["tid"])
    ann = str(env.store.member(lid, "ann")["tid"])
    add("commissioner_remove", "CommissionerResponse", post(env, "host", lid, f"teams/{ben}/remove"))
    add("league_home_removed", "LeagueHomeResponse", home(env, lid, "ben"))
    add("lobby_removed", "SimLobbyEnvelope", view(env, code, "ben"))
    add("league_list_removed", "LeagueListResponse", get(env, "/v1/sim/leagues/mine", "ben"))
    add("lobby_join_removed", "SimLobbyEnvelope", join(env, code, "ben", "Ben FC"))
    add("commissioner_invite_back", "CommissionerResponse", post(env, "host", lid, f"teams/{ben}/invite-back"))
    add("lobby_join_back", "SimLobbyEnvelope", join(env, code, "ben", "Ben FC"))
    add("commissioner_hand_to_ai", "CommissionerResponse", post(env, "host", lid, f"teams/{ann}/hand-to-ai"))
    add("league_home_handed_to_ai", "LeagueHomeResponse", home(env, lid, "ann"))
    add("lobby_handed_to_ai", "SimLobbyEnvelope", view(env, code, "ann"))
    add("commissioner_transfer", "CommissionerResponse", post(env, "host", lid, f"teams/{str(env.store.member(lid, 'ben')['tid'])}/make-commissioner"))
    add("league_home_new_commissioner", "LeagueHomeResponse", home(env, lid, "ben"))
    # to the playoffs and the end
    while env.store.get(lid)["status"] == "playing" and home(env, lid, "host")["league"]["phase"] == "regular":
        tick(env, lid)
    add("league_home_playoffs", "LeagueHomeResponse", home(env, lid, "host"))
    play_out(env, lid)
    add("league_home_complete", "LeagueHomeResponse", home(env, lid, "host"))
    add("trades_complete", "TradeCentre", centre(env, "host", lid))
    add("league_lineup_complete", "LeagueLineupResponse", get(env, f"/v1/sim/leagues/{lid}/lineup", "host"))


def ranked_league(cases: Cases) -> None:
    from datetime import timedelta as td
    from modules.sim import game_api
    from modules.sim import league_core as core
    from modules.sim import league_reactions as rx
    from modules.sim import league_ranks as ranks
    from modules.sim.league_store import InMemoryLeagueBackend, LeagueStore
    from tests.test_sim_leagues import MONDAY, START, cmd, hdr, loader, make_client, night, state_of
    from tests.test_sim_league_ranks import finished, play

    add = cases.add
    core.clear_caches()
    game_api.clear_pool_cache()

    def get(client, path, user):
        return client.get(f"/v1/sim{path}", headers=hdr(user)).json()

    def post(client, path, user, body=None):
        return client.post(f"/v1/sim{path}", json=body if body is not None else {}, headers=hdr(user)).json()

    backend = InMemoryLeagueBackend()
    store = LeagueStore(backend)
    clock = [MONDAY]
    client = make_client(backend, clock)
    row = core.ensure_weekly_league(store, MONDAY)
    lid = row["id"]
    store.set_league(lid, {"seed": 4242})
    add("ranked_options", "LeagueOptions", get(client, "/leagues/options", "ann"))
    add("ranked_open_list", "LeagueListResponse", get(client, "/leagues", "ann"))
    add("ranked_mine_none", "LeagueListResponse", get(client, "/leagues/mine", "ann"))
    add("ranked_home_visitor", "LeagueHomeResponse", get(client, f"/leagues/{lid}", "ann"))
    add("ranked_join_ok", "LeagueJoinResponse", post(client, f"/leagues/{lid}/join", "ann", {"team_name": "Ann FC"}))
    add("ranked_join_again", "LeagueJoinResponse", post(client, f"/leagues/{lid}/join", "ann", {"team_name": "Ann FC"}))
    add("ranked_join_unknown", "LeagueJoinResponse", post(client, "/leagues/00000000-0000-4000-8000-0000000000ff/join", "ann", {"team_name": "Ann FC"}))
    add("ranked_join_ben", "LeagueJoinResponse", post(client, f"/leagues/{lid}/join", "ben", {"team_name": "Ben FC"}))
    add("ranked_leave", "LeagueEnvelope", post(client, f"/leagues/{lid}/leave", "ben"))
    post(client, f"/leagues/{lid}/join", "ben", {"team_name": "Ben FC"})
    add("ranked_home_lobby_member", "LeagueHomeResponse", get(client, f"/leagues/{lid}", "ann"))
    add("ranked_mine_lobby", "LeagueListResponse", get(client, "/leagues/mine", "ann"))
    add("ranked_lineup_before_start", "LeagueLineupResponse", get(client, f"/leagues/{lid}/lineup", "ann"))
    clock[0] = START
    core.run_pass(store, START, loader)
    add("ranked_home_day1", "LeagueHomeResponse", get(client, f"/leagues/{lid}", "ann"))
    add("ranked_home_not_member", "LeagueHomeResponse", get(client, f"/leagues/{lid}", "zed"))
    add("ranked_join_started", "LeagueJoinResponse", post(client, f"/leagues/{lid}/join", "zed", {"team_name": "Zed FC"}))
    add("ranked_lineup", "LeagueLineupResponse", get(client, f"/leagues/{lid}/lineup", "ann"))
    # quick reactions: wait for a night against the other person
    for day in range(1, 17):
        h = get(client, f"/leagues/{lid}", "ann")
        t = h.get("tonight")
        if t and t["kind"] == "game" and t["opponent"]["is_person"]:
            break
        core.run_pass(store, night(day), loader)
        clock[0] = night(day) + td(hours=2)
    week = get(client, f"/leagues/{lid}", "ann")["league"]["week"]
    add("ranked_home_versus_person", "LeagueHomeResponse", get(client, f"/leagues/{lid}", "ann"))
    add("reactions_get", "ReactionsResponse", get(client, f"/leagues/{lid}/reactions", "ann"))
    add("reactions_send", "ReactionsResponse", post(client, f"/leagues/{lid}/reactions", "ann", {"week": week, "reaction_id": "good_luck"}))
    add("reactions_slow_down", "ReactionsResponse", post(client, f"/leagues/{lid}/reactions", "ann", {"week": week, "reaction_id": "lets_go"}))
    add("reactions_seen_by_other", "ReactionsResponse", get(client, f"/leagues/{lid}/reactions", "ben"))
    add("reactions_mute", "ReactionsResponse", post(client, "/leagues/reactions/mute", "ann", {"muted": True}))
    add("reactions_when_muted", "ReactionsResponse", get(client, f"/leagues/{lid}/reactions", "ann"))
    post(client, "/leagues/reactions/mute", "ann", {"muted": False})
    # nobody sets a lineup for two nights: the seat goes to an AI GM
    for day in range(1, 5):
        core.run_pass(store, night(20 + day), loader)
    # a whole season
    store2, lid2 = finished(("ann", "Ann FC"), ("ben", "Ben FC"))
    clock2 = [night(60)]
    client2 = make_client(store2.b, clock2)
    add("ranked_home_complete", "LeagueHomeResponse", get(client2, f"/leagues/{lid2}", "ann"))
    add("ranked_rank_after_season", "MyRankResponse", get(client2, "/leagues/rank", "ann"))
    board = get(client2, "/leagues/leaderboard", "ann")
    add("ranked_leaderboard", "LeaderboardResponse", board)
    add("ranked_leaderboard_all_time", "LeaderboardResponse", get(client2, "/leagues/leaderboard?scope=all_time", "ann"))
    pid = (board.get("you") or {}).get("public_id") or (board["entries"][0]["public_id"] if board["entries"] else "")
    add("ranked_profile", "ProfileResponse", get(client2, f"/leagues/profile/{pid}", "ben"))
    add("ranked_profile_unknown", "ProfileResponse", get(client2, "/leagues/profile/nobody", "ben"))
    add("ranked_rank_new_person", "MyRankResponse", get(client2, "/leagues/rank", "zed"))


def daily_season(cases: Cases) -> None:
    from modules.sim import daily_core
    from modules.sim import game_api
    from test_sim_daily import DRAFT_DAY, RESCUE_DAY, TAKEOVER_DAY, Rig, draft_it

    add = cases.add
    game_api.clear_pool_cache()
    for label, day in (("takeover", TAKEOVER_DAY), ("rescue", RESCUE_DAY), ("draft", DRAFT_DAY)):
        rig = Rig(day=day)
        add(f"daily_{label}_before", "DailyTodayResponse", rig.get("/daily").json())
        add(f"daily_{label}_board_empty", "DailyBoardResponse", rig.get("/daily/leaderboard").json())
        started = rig.start("a", team_name="Alpha FC")
        add(f"daily_{label}_started", "DailyTodayResponse", started)
        gid = started["you"]["game_id"]
        add(f"daily_{label}_start_again", "DailyTodayResponse", rig.start("a", team_name="Other FC"))
        if label == "draft":
            add("daily_draft_pick_screen", "SimDraftResponse", rig.get(f"/games/{gid}/draft", "a").json())
            draft_it(rig, gid, "a", stop_after=2)
            add("daily_draft_left_and_back", "DailyTodayResponse", rig.start("a"))
            draft_it(rig, gid, "a")
        add(f"daily_{label}_playing", "DailyTodayResponse", rig.get("/daily").json())
        rig.play_out(gid, "a")
        add(f"daily_{label}_finished", "DailyTodayResponse", rig.get("/daily").json())
        rig.start("b", team_name="Bravo FC")
        add(f"daily_{label}_board", "DailyBoardResponse", rig.get("/daily/leaderboard").json())
        add(f"daily_{label}_board_other", "DailyBoardResponse", rig.get("/daily/leaderboard", "zed").json())
        if label == "takeover":
            add("daily_signed_in_nothing", "DailyTodayResponse", rig.get("/daily", "zed").json())
            rig.now = rig.now + timedelta(days=1)
            add("daily_next_day_yesterday", "DailyTodayResponse", rig.get("/daily").json())
            add("daily_board_yesterday", "DailyBoardResponse", rig.get("/daily/leaderboard?which=yesterday").json())


def build() -> Cases:
    cases = Cases()
    friend_league(cases)
    ranked_league(cases)
    daily_season(cases)
    return cases


# ----------------------------------------------------------------------------------------------------------- the files


HEADER = """// Twin file: web-next/src/lib/simServerAnswers.ts and mobile/src/lib/simServerAnswers.ts stay byte-identical (scripts/check_lib_twins.mjs).
//
// GENERATED by scripts/sim_page_fixtures.py from the real Sim routes (in process, in-memory stores, a fixed clock, made-up people).
// Do not edit by hand: tests/test_sim_page_fixtures.py regenerates it and fails when this file is out of date. Each answer is assigned
// to the type a page reads it with, so a field the server drops, renames or sends as null where the type says text fails `tsc`.
"""


def render(cases: Cases, real_day: str) -> str:
    by_file: dict[str, list[str]] = {}
    for _, t, _ in cases.items:
        by_file.setdefault(TYPES[t], [])
        if t not in by_file[TYPES[t]]:
            by_file[TYPES[t]].append(t)
    lines = [HEADER]
    for f in sorted(by_file):
        lines.append(f'import type {{ {", ".join(sorted(by_file[f]))} }} from "./{f}.ts";')
    lines.append("")
    lines.append("type Mutable<T> = { -readonly [K in keyof T]: Mutable<T[K]> };")
    lines.append("")
    for name, t, value in cases.items:
        body = json.dumps(steady_times(value, real_day), indent=2, sort_keys=False, ensure_ascii=False)
        lines.append(f"const {name}_raw = {body} as const;")
        lines.append(f"export const {name}: {t} = {name}_raw as Mutable<typeof {name}_raw>;")
        lines.append("")
    lines.append("export const SERVER_ANSWERS = {")
    for name, _, _ in cases.items:
        lines.append(f"  {name},")
    lines.append("} as const;")
    lines.append("")
    return "\n".join(lines)


def generate() -> str:
    saved = {k: os.environ.get(k) for k in FLAGS}
    for k in FLAGS:
        os.environ[k] = "1"
    try:
        with Steady():
            cases = build()
    finally:
        for k, v in saved.items():
            if v is None:
                os.environ.pop(k, None)
            else:
                os.environ[k] = v
    return render(cases, datetime.now(timezone.utc).strftime("%Y-%m-%d"))


def main(argv: list[str]) -> int:
    text = generate()
    if "--check" in argv:
        return 0 if all(t.exists() and t.read_text() == text for t in TARGETS) else 1
    for target in TARGETS:
        target.write_text(text)
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv[1:]))
