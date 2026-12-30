"""Season twists for ranked leagues: the rotation, the freeze into the league, the flag, whole seasons, old rows and the pages' data."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

import pytest

from modules.sim import league_core as core
from modules.sim import league_ranks as ranks
from modules.sim import league_results as results
from modules.sim import league_twists as tw
from modules.sim import league_views as views
from modules.sim.game_types import slot_positions
from modules.sim.inputs import PlayerPool
from modules.sim.league_store import LEAGUES, InMemoryLeagueBackend, LeagueStore
from modules.sim.store import SimStoreError
from modules.sim.synthetic import build_synthetic_pool

ROWS, BYES = build_synthetic_pool(7)


def loader(settings):
    return PlayerPool(ROWS, BYES)


@pytest.fixture(autouse=True)
def _fresh(monkeypatch):
    monkeypatch.delenv(tw.ENV_FLAG, raising=False)
    core.clear_caches()
    yield
    core.clear_caches()


def monday_of(season: int, week: int = 0) -> datetime:
    start = ranks.season_window(season)[0] + timedelta(days=7 * week)
    return datetime(start.year, start.month, start.day, 12, tzinfo=timezone.utc)


def open_league(season: int, week: int = 0, *, backend=None, people=()):
    store = LeagueStore(backend or InMemoryLeagueBackend())
    now = monday_of(season, week)
    row = core.ensure_weekly_league(store, now)
    store.set_league(row["id"], {"seed": 4242})
    for i, user in enumerate(people):
        assert core.join_league(store, row["id"], user, f"Team {user}", now + timedelta(minutes=i))["ok"]
    return store, row["id"], now


def run_season(store, lid, now):
    start = datetime.fromisoformat(store.get(lid)["starts_at"].replace("Z", "+00:00"))
    out = core.run_pass(store, start, loader, open_weekly=False)
    assert out["started"] == [{"league": lid, "result": "started"}] and not out["errors"], out
    for day in range(1, core.SEASON_DAYS + 1):
        got = core.run_pass(store, start + timedelta(days=day), loader, open_weekly=False)
        assert not got["errors"], got
    snap = core.get_snapshot(store, lid)
    return snap, store.load_state(lid, snap)


# ------------------------------------------------------------------ the rotation


def test_season_one_is_classic_and_every_later_season_takes_the_next_twist_then_the_list_repeats():
    assert tw.twist_id_for(0) is None
    assert [tw.twist_id_for(s) for s in range(1, len(tw.ROTATION) + 2)] == [*tw.ROTATION, tw.ROTATION[0]]
    assert len(tw.ROTATION) == len(set(tw.ROTATION)) and 4 <= len(tw.ROTATION) <= 6 and set(tw.ROTATION) == set(tw.TWISTS)
    for t in tw.TWISTS.values():
        assert set(t["settings"]) <= set(tw.ALLOWED)
        dash = chr(0x2014)  # no em-dash in any sentence people read
        assert dash not in t["text"] and dash not in t["name"] and len(t["text"]) < 100


def test_the_season_a_league_belongs_to_is_decided_by_the_monday_it_opens_including_the_boundaries(monkeypatch):
    monkeypatch.setenv(tw.ENV_FLAG, "1")
    last_of_one = monday_of(0, 2)  # 2027-01-18: still season 1 (Classic)
    first_of_two = monday_of(1, 0)  # 2027-01-25
    assert last_of_one.date() == date(2027, 1, 18) and first_of_two.date() == date(2027, 1, 25)
    assert tw.row_rules(last_of_one) is None
    assert tw.row_rules(first_of_two)["twist"]["id"] == tw.ROTATION[0]
    assert tw.row_rules(monday_of(1, 2))["twist"]["id"] == tw.ROTATION[0]  # the whole season shares it
    assert tw.row_rules(monday_of(2, 0))["twist"]["id"] == tw.ROTATION[1]
    assert tw.row_rules(datetime(2026, 12, 28, tzinfo=timezone.utc)) is None  # before the anchor is season 1 too


# ----------------------------------------------------------- the flag and the freeze


def test_flag_off_creates_exactly_the_row_it_always_did_even_in_a_twist_season():
    store, lid, _ = open_league(3)
    row = store.get(lid)
    assert row["rules"] is None and "twist" not in views.summary(row, [], "u")
    assert "twists" not in results.my_rank(store, "u", monday_of(3))


def test_flag_on_in_a_classic_season_changes_nothing(monkeypatch):
    monkeypatch.setenv(tw.ENV_FLAG, "1")
    store, lid, _ = open_league(0)
    row = store.get(lid)
    assert row["rules"] is None and "twist" not in views.summary(row, [], "u")
    assert tw.settings_of(row) == {}


def test_the_twist_is_frozen_into_the_league_when_it_is_made_and_never_changes_when_the_list_is_edited(monkeypatch):
    monkeypatch.setenv(tw.ENV_FLAG, "1")
    store, lid, now = open_league(1, people=("ann", "ben"))
    row = store.get(lid)
    assert row["rules"]["twist"]["id"] == "superflex" and row["rules"]["twist"]["settings"] == {"superflex": True}
    # The list is edited and re-ordered after the league exists: this league still plays and says what it was made with.
    monkeypatch.setitem(tw.TWISTS, "superflex", {"name": "Renamed", "text": "Something else.", "settings": {"te_premium": 0.5}})
    monkeypatch.setattr(tw, "ROTATION", ("short_bench",))
    monkeypatch.setenv(tw.ENV_FLAG, "0")  # and the flag going off later does not rewrite a league that already has its rules
    assert views.summary(store.get(lid), store.members([lid])[lid], "ann")["twist"]["name"] == "Superflex"
    start = datetime.fromisoformat(row["starts_at"].replace("Z", "+00:00"))
    assert core.run_pass(store, start, loader, open_weekly=False)["started"][0]["result"] == "started"
    snap = core.get_snapshot(store, lid)
    assert snap.settings.superflex and "SUPER_FLEX" in snap.settings.slots and snap.settings.te_premium == 0.0
    # A league made later takes the list as it is then.
    monkeypatch.setenv(tw.ENV_FLAG, "1")
    assert tw.row_rules(monday_of(1))["twist"]["id"] == "short_bench"


def test_a_database_without_the_rules_column_opens_the_league_without_a_twist(monkeypatch):
    monkeypatch.setenv(tw.ENV_FLAG, "1")

    class NoRules(InMemoryLeagueBackend):
        def insert(self, table, row):
            assert "rules" not in row
            return super().insert(table, row)

        def select(self, table, **kw):
            return ([], "Supabase read failed. (400)") if "rules" in (kw.get("filters") or {}) else super().select(table, **kw)

    store, lid, _ = open_league(2, backend=NoRules())
    assert not store.get(lid).get("rules") and store.get(lid)["status"] == "open"


def test_a_short_outage_never_opens_a_league_without_the_twist_the_others_got(monkeypatch):
    monkeypatch.setenv(tw.ENV_FLAG, "1")

    class Flaky(InMemoryLeagueBackend):
        broken = True

        def insert(self, table, row):
            return (False, "Could not reach Supabase table storage.") if self.broken else super().insert(table, row)

    backend = Flaky()
    with pytest.raises(SimStoreError):
        open_league(2, backend=backend)
    assert not backend.tables.get(LEAGUES)
    backend.broken = False
    store, lid, _ = open_league(2, backend=backend)
    assert store.get(lid)["rules"]["twist"]["id"]


# ---------------------------------------------------------- old and unknown twists


def test_an_unknown_twist_id_still_renders_from_what_the_row_stored_and_an_empty_one_renders_nothing():
    base = {"ranked": True, "variant": "public"}
    old = {**base, "rules": {"twist": {"id": "retired", "name": "Old rule", "text": "It used to be here.", "settings": {}}}}
    assert tw.view(old) == {"id": "retired", "name": "Old rule", "text": "It used to be here."}
    assert tw.view({**base, "rules": {"twist": {"id": "retired"}}}) is None
    assert tw.view({**base, "rules": {"twist": {"id": "superflex"}}})["name"] == "Superflex"  # a known id fills what the row lacks
    assert tw.view({**base, "rules": None}) is None and tw.view({**base, "rules": {"playoff_teams": 6}}) is None
    assert tw.view({**base, "rules": "junk"}) is None
    assert tw.view({"ranked": False, "variant": "private", "rules": old["rules"]}) is None  # a friend league never has one


def test_damaged_twist_settings_play_classic_instead_of_stopping_the_league():
    row = {"ranked": True, "variant": "public", "rules": {"twist": {"id": "x", "name": "n", "text": "t", "settings": {"wr_slots": 9, "teams": 4}}}}
    assert tw.settings_of(row) == {} and tw.view(row) is None  # it plays Classic, so no page announces a rule that is not in force
    row["rules"]["twist"]["settings"] = {"wr_slots": 3, "teams": 4, "user_slot": 7}  # only the allowed keys ever reach the engine
    assert tw.settings_of(row) == {"wr_slots": 3}


# ------------------------------------------------------------------ pages' data


def test_the_list_the_lobby_and_the_league_home_carry_the_twist_only_when_there_is_one(monkeypatch):
    monkeypatch.setenv(tw.ENV_FLAG, "1")
    store, lid, now = open_league(1, people=("ann", "ben"))
    row, members = store.get(lid), store.members([lid])[lid]
    assert views.summary(row, members, "ann")["twist"] == {"id": "superflex", "name": "Superflex", "text": tw.TWISTS["superflex"]["text"]}
    classic_store, cid, _ = open_league(0, people=("ann",))
    assert "twist" not in views.summary(classic_store.get(cid), classic_store.members([cid])[cid], "ann")
    start = datetime.fromisoformat(row["starts_at"].replace("Z", "+00:00"))
    core.run_pass(store, start, loader, open_weekly=False)
    snap = core.get_snapshot(store, lid)
    home = views.home(store.get(lid), store.members([lid])[lid], "ann", snap, store.load_state(lid, snap))
    assert home["league"]["twist"]["id"] == "superflex"
    lineup = views.lineup(snap, store.load_state(lid, snap), "1")
    assert [s["slot"] for s in lineup["slots"]] == list(snap.settings.slots) and "SUPER_FLEX" in [s["slot"] for s in lineup["slots"]]


def test_the_rank_page_has_this_seasons_twist_and_the_next_with_its_opening_day(monkeypatch):
    store = LeagueStore(InMemoryLeagueBackend())
    assert "twists" not in results.my_rank(store, "u", monday_of(0))
    monkeypatch.setenv(tw.ENV_FLAG, "1")
    classic = results.my_rank(store, "u", monday_of(0))["twists"]
    assert classic["this"] is None and classic["next"]["id"] == tw.ROTATION[0] and classic["next"]["starts_on"] == "2027-01-25"
    later = results.my_rank(store, "u", monday_of(3, 1))["twists"]
    assert later["this"]["id"] == tw.ROTATION[2] and later["next"]["id"] == tw.ROTATION[3]
    assert later["next"]["starts_on"] == ranks.season_window(4)[0].isoformat()


# ------------------------------------------------------- every twist plays a season


@pytest.mark.parametrize("season", range(1, len(tw.ROTATION) + 1))
def test_every_twist_plays_a_whole_season_with_legal_lineups_and_a_champion(monkeypatch, season):
    monkeypatch.setenv(tw.ENV_FLAG, "1")
    store, lid, now = open_league(season, people=("ann", "ben"))
    twist = store.get(lid)["rules"]["twist"]
    assert twist["id"] == tw.ROTATION[season - 1]
    snap, state = run_season(store, lid, now)
    s = snap.settings
    assert store.get(lid)["status"] == "complete" and state.champion
    assert {h["kind"] for h in state.history} == {"regular", "playoff"} and len(state.history) == core.SEASON_DAYS
    for key, value in twist["settings"].items():
        assert getattr(s, key) == value
    for tid, lineup in state.lineups.items():
        assert [slot for slot, _ in lineup] == list(s.slots)
        for slot, pid in lineup:
            assert pid is None or snap.players[pid].pos in slot_positions(slot)
    assert all(len(r) <= s.roster_limit for r in state.rosters.values())
