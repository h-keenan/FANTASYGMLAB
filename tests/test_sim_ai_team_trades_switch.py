"""The commissioner's "AI GMs trade with each other" switch (``ai_team_trades``): its default in each kind of league, what it does over several simulated
weeks, that a log written before it replays to the same digest, and that only the commissioner changes it. It covers deals between two AI teams and
nothing else: an AI team's answer to a person's offer, and the offers AI teams make to people, are not read from it."""

from __future__ import annotations

from modules.sim import friend_rules
from modules.sim.game_engine import advance
from modules.sim.game_state import Emitter, GameState, fold, switch_on
from tests.test_sim_game_engine import drafted

KEY = "ai_team_trades"


def _ai_ai(em):
    return [e for e in em.events if e["type"] == "trade" and e["payload"].get("source") == "ai_ai"]


def _weeks(em, snap, state, seed, weeks):
    for _ in range(weeks):
        if state.status != "in_season":
            break
        advance(em, snap, state, seed)


def _game(seed, off_at=None):
    snap, state, em = drafted(seed, user_slot=3)
    if off_at == 0:
        em.emit(0, "engine", "league_switch", key=KEY, value=False)
    return snap, state, em


# ------------------------------------------------------------------ defaults per kind of league


def test_the_default_is_on_in_a_simulated_league_and_off_in_a_real_one_and_asked_in_one_place():
    real = {"real_season": 2025, "variant": "private", "teams": 8}
    friends = {"variant": "private", "teams": 8, "settings": {"autosub_v": 1}}
    lobby = {"teams": 8}
    assert KEY in friend_rules.SWITCHES and KEY in friend_rules.ACTS_BY_ITSELF
    assert friend_rules.switch_default(real, KEY) is False and friend_rules.switches_of(real)[KEY] is False
    assert friend_rules.switch_default(friends, KEY) is True and friend_rules.switches_of(friends)[KEY] is True
    assert friend_rules.switch_default(lobby, KEY) is True
    assert friend_rules.log_default(real, KEY) is True  # an unwritten switch in a log means ON, so a log from before the switch replays as it was
    assert KEY not in friend_rules.stored(real) and KEY not in friend_rules.stored(friends)  # a default stores nothing
    assert friend_rules.stored({**real, "rules": {KEY: True}})[KEY] is True and friend_rules.stored({**friends, "rules": {KEY: False}})[KEY] is False
    opts = friend_rules.options(8, real=True)["switches"][KEY]
    assert opts["default"] is False and opts["real_only"] is False and "not_real" not in opts
    assert friend_rules.options(8)["switches"][KEY]["default"] is True
    view = friend_rules.switch_view(real, editable=True)[KEY]
    assert view["label"] == "AI GMs trade with each other" and view["current"] is False and view["text"] == "AI GMs do not trade with each other"
    assert friend_rules.parse_switch(KEY, False, real=True) is False and friend_rules.parse_switch(KEY, True, real=False) is True


def test_a_real_league_writes_the_switch_off_when_it_opens_and_a_friends_league_writes_nothing():
    class Em:
        def __init__(self):
            self.out = []

        def emit(self, week, who, kind, **payload):
            self.out.append((kind, payload["key"], payload["value"]))

    real = {"real_season": 2025, "variant": "private", "teams": 8, "rules": {}}
    friends = {"variant": "private", "teams": 8, "rules": {}, "settings": {"autosub_v": 1}}
    em = Em()
    friend_rules.emit_switches(em, real)
    assert ("league_switch", KEY, False) in em.out
    em = Em()
    friend_rules.emit_switches(em, friends)
    assert em.out == []


# ------------------------------------------------------------------ the effect over several weeks


def test_on_the_ai_teams_trade_each_other_and_off_they_make_no_such_deal_but_keep_claiming_and_offering():
    for seed in (41, 42, 43):
        snap_on, state_on, em_on = _game(seed)
        snap_off, state_off, em_off = _game(seed, off_at=0)
        assert switch_on(state_on, KEY) and not switch_on(state_off, KEY) and state_off.switches == {KEY: False}
        _weeks(em_on, snap_on, state_on, seed, 8)
        _weeks(em_off, snap_off, state_off, seed, 8)
        assert len(_ai_ai(em_on)) >= 1, f"seed {seed}: the switch ON keeps today's behaviour"
        assert _ai_ai(em_off) == [], f"seed {seed}: no deal between two AI teams"
        user = snap_off.user_team.tid
        claims_off = [e for e in em_off.events if e["type"] == "waiver_result" and e["payload"]["team"] != user and e["payload"]["ok"]]
        assert claims_off, f"seed {seed}: AI teams keep making their own waiver claims"
        assert [e for e in em_off.events if e["type"] == "inbox_offer"], f"seed {seed}: AI offers to the user are not read from this switch"


def test_turning_it_off_mid_season_stops_the_deals_from_the_next_game_and_on_again_brings_them_back():
    seed = 41
    snap, state, em = _game(seed)
    _weeks(em, snap, state, seed, 3)
    before = len(_ai_ai(em))
    em.emit(state.week, "commissioner", "league_switch", key=KEY, value=False)
    _weeks(em, snap, state, seed, 4)
    assert len(_ai_ai(em)) == before  # nothing after the switch
    em.emit(state.week, "commissioner", "league_switch", key=KEY, value=True)
    assert state.switches == {}  # back to the default: nothing stored, so the digest is what it would have been
    _weeks(em, snap, state, seed, 3)
    assert len(_ai_ai(em)) >= before


# ------------------------------------------------------------------ old logs


def test_a_log_from_before_the_switch_replays_to_the_same_digest_and_the_switch_reads_on():
    snap, state, em = _game(41)
    _weeks(em, snap, state, 41, 6)
    assert state.switches == {} and _ai_ai(em)
    assert not [e for e in em.events if e["type"] == "league_switch"]
    rebuilt = fold(snap, em.events)
    assert rebuilt.digest() == state.digest() and switch_on(rebuilt, KEY) is True and rebuilt.switches == {}


def test_a_log_that_wrote_the_switch_off_replays_to_the_same_digest():
    snap, state, em = _game(42, off_at=0)
    _weeks(em, snap, state, 42, 6)
    rebuilt = fold(snap, em.events)
    assert rebuilt.digest() == state.digest() and rebuilt.switches == {KEY: False}
    assert GameState(snap).digest() != state.digest()
