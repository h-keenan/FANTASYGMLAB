"""modules.player_id_map: matching rules, conflict -> null, I/O. No network."""

from __future__ import annotations

import csv
import re

from modules import player_id_map as M


def _p(sid, name, team, pos, **kw):
    return {"player_id": sid, "full_name": name, "team": team, "position": pos, "active": True, **kw}


def _nv(name, team, pos, **kw):
    return {"full_name": name, "team": team, "position": pos, **kw}


def _by(rows):
    return {r["sleeper_id"]: r for r in rows}


def test_exact_id_joins_then_unique_name_then_honest_nulls():
    dump = {
        "1": _p("1", "Ann Direct", "AAA", "WR", gsis_id="00-0000001"),
        "2": _p("2", "Bo Sleeperid", "AAA", "RB"),
        "3": _p("3", "Cy Espn", "BBB", "TE", espn_id="333"),
        "4": _p("4", "Dee Name", "CCC", "QB"),
        "5": _p("5", "Eli Nowhere", "CCC", "WR"),
        "6": _p("6", "Fay Yahoo", "DDD", "K", yahoo_id="777"),
    }
    nv = [
        _nv("Bo Sleeperid", "AAA", "RB", gsis_id="00-0000002", sleeper_id="2", pfr_id="SleeBo00"),
        _nv("Cy E.", "BBB", "TE", gsis_id="00-0000003", espn_id="333", yahoo_id="9"),
        _nv("Dee Name", "CCC", "QB", gsis_id="00-0000004"),
        _nv("Someone Else", "DDD", "K", gsis_id="00-0000006", yahoo_id="777", rotowire_id="55"),
    ]
    got = _by(M.build_player_id_map(dump, nv))
    assert got["1"]["gsis_id"] == "00-0000001" and got["1"]["gsis_source"] == "sleeper_dump"
    assert got["2"]["gsis_id"] == "00-0000002" and got["2"]["pfr_id"] == "SleeBo00" and got["2"]["gsis_source"] == "nflverse_roster"
    assert got["3"]["gsis_id"] == "00-0000003" and got["3"]["yahoo_id"] == "9"  # joined on the exact espn id
    assert got["3"]["espn_source"] == "nflverse_roster+sleeper_dump"
    assert got["4"]["gsis_id"] == "00-0000004" and got["4"]["gsis_source"] == "name_team_position:nflverse_roster"
    assert got["5"]["gsis_id"] == "" and "gsis_id=no_id_in_sources" in got["5"]["null_reasons"]
    assert got["6"]["gsis_id"] == "00-0000006" and got["6"]["rotowire_id"] == "55"  # exact yahoo id join, names differ


def test_name_match_is_never_used_when_an_id_links_or_contradicts():
    dump = {
        "1": _p("1", "Gus Linked", "AAA", "WR", espn_id="10"),
        "2": _p("2", "Hal Contra", "BBB", "RB", espn_id="20"),
    }
    nv = [
        # same name/team/position as player 1, but the exact espn id points at a different row
        _nv("Gus Linked", "AAA", "WR", gsis_id="00-0000011", espn_id="999"),
        _nv("Gus Other", "AAA", "WR", gsis_id="00-0000012", espn_id="10"),
        # unique name match for player 2 whose espn id contradicts the dump's: not used
        _nv("Hal Contra", "BBB", "RB", gsis_id="00-0000021", espn_id="21"),
    ]
    got = _by(M.build_player_id_map(dump, nv))
    assert got["1"]["gsis_id"] == "00-0000012"  # the exact id wins, the name twin is ignored
    assert got["2"]["gsis_id"] == "" and "gsis_id=no_id_in_sources" in got["2"]["null_reasons"]


def test_ambiguous_names_and_rows_owned_by_another_player_stay_null():
    dump = {
        "1": _p("1", "Cy Twin", "BBB", "TE"),
        "2": _p("2", "Cy Twin", "BBB", "TE"),  # two Sleeper players share the triple
        "3": _p("3", "Di Dup", "CCC", "QB"),
        "4": _p("4", "Ed Owned", "CCC", "WR"),
        "5": _p("5", "Flo Taken", "DDD", "RB"),
    }
    nv = [
        _nv("Cy Twin", "BBB", "TE", gsis_id="00-0000031"),
        _nv("Di Dup", "CCC", "QB", gsis_id="00-0000041"),
        _nv("Di Dup", "CCC", "QB", gsis_id="00-0000042"),  # two roster rows share the triple
        _nv("Ed Owned", "CCC", "WR", gsis_id="00-0000051", sleeper_id="999"),  # the row belongs to another sleeper id
        _nv("Flo Taken", "DDD", "RB", gsis_id="00-0000061"),
    ]
    got = _by(M.build_player_id_map(dump, nv))
    for sid in ("1", "2", "3", "4"):
        assert got[sid]["gsis_id"] == "", sid
    assert got["5"]["gsis_id"] == "00-0000061"  # unique on both sides, no id evidence either way


def test_conflicts_become_null_with_a_reason():
    dump = {
        "1": _p("1", "Ann", "AAA", "WR", gsis_id="00-0000001"),
        "2": _p("2", "Bo", "AAA", "RB", gsis_id="00-0000002", espn_id="22"),
        "3": _p("3", "Cy", "BBB", "TE", gsis_id="BAD"),
        "4": _p("4", "Dee", "CCC", "QB", espn_id="44", yahoo_id="45"),
        "5": _p("5", "Eve", "CCC", "QB", gsis_id="00-0000005"),
        "6": _p("6", "Fox", "CCC", "QB", gsis_id="00-0000005"),  # one gsis on two sleeper ids
    }
    nv = [
        _nv("Ann", "AAA", "WR", gsis_id="00-0000009", sleeper_id="1"),  # table disagrees with the dump
        _nv("Bo", "AAA", "RB", gsis_id="00-0000002", espn_id="22", pfr_id="BoXX00"),
        # two rows linked to Dee by different ids that name different players
        _nv("Dee A", "CCC", "QB", gsis_id="00-0000071", espn_id="44", pfr_id="PfrA"),
        _nv("Dee B", "CCC", "QB", gsis_id="00-0000072", yahoo_id="45", pfr_id="PfrB"),
    ]
    got = _by(M.build_player_id_map(dump, nv))
    assert got["1"]["gsis_id"] == "" and "gsis_id=sources_disagree" in got["1"]["null_reasons"]
    assert got["2"]["gsis_id"] == "00-0000002" and got["2"]["pfr_id"] == "BoXX00"
    assert got["3"]["gsis_id"] == "" and "gsis_id=malformed" in got["3"]["null_reasons"]
    assert got["4"]["gsis_id"] == "" and got["4"]["pfr_id"] == "" and "linked_records_disagree" in got["4"]["null_reasons"]
    assert got["4"]["espn_id"] == "44"  # Sleeper's own ids survive; only the conflicted nflverse data is dropped
    for sid in ("5", "6"):
        assert got[sid]["gsis_id"] == "" and "gsis_id=id_shared_by_multiple_sleeper_ids" in got[sid]["null_reasons"]


def test_a_roster_row_naming_another_sleeper_id_is_a_conflict_not_a_link():
    dump = {"1": _p("1", "Ann", "AAA", "WR", espn_id="10")}
    nv = [_nv("Ann", "AAA", "WR", gsis_id="00-0000001", espn_id="10", sleeper_id="2")]
    row = M.build_player_id_map(dump, nv)[0]
    assert row["gsis_id"] == "" and "linked_records_disagree" in row["null_reasons"]


def test_nflverse_players_fill_pfr_by_gsis_and_never_by_a_disagreeing_row():
    dump = {"1": _p("1", "Ann", "AAA", "WR", gsis_id="00-0000001"), "2": _p("2", "Bo", "AAA", "RB", gsis_id="00-0000002", espn_id="5")}
    players = [
        {"gsis_id": "00-0000001", "pfr_id": "AnnXX00", "espn_id": "11"},
        {"gsis_id": "00-0000002", "pfr_id": "BoXX00", "espn_id": "6"},  # espn differs from the dump's: row dropped
    ]
    got = _by(M.build_player_id_map(dump, (), players))
    assert got["1"]["pfr_id"] == "AnnXX00" and got["1"]["espn_id"] == "11" and got["1"]["pfr_source"] == "nflverse_players"
    assert got["2"]["pfr_id"] == "" and got["2"]["espn_id"] == "5"


def test_population_and_id_normalisation():
    dump = {
        "1": _p("1", "On Team", "AAA", "LB"),
        "2": _p("2", "Free Agent", "", "WR"),
        "3": _p("3", "Free IDP", "", "LB"),  # inactive-ish IDP with no team: out
        "4": {"player_id": "4", "full_name": "No Position", "team": "AAA", "active": True},
    }
    ids = {r["sleeper_id"] for r in M.build_player_id_map(dump)}
    assert ids == {"1", "2"}
    assert M.clean_id(1234.0) == "1234" and M.clean_id("1234.0") == "1234" and M.clean_id("NA") == "" and M.clean_id(None) == ""


def test_write_read_roundtrip_is_deterministic_and_platform_maps_skip_nulls(tmp_path):
    dump = {"1": _p("1", "Ann", "AAA", "WR", gsis_id="00-0000001", espn_id="10"), "2": _p("2", "Bo", "AAA", "RB")}
    rows = M.build_player_id_map(dump)
    path = tmp_path / "m.csv"
    assert M.write_map(path, rows) is True and M.write_map(path, rows) is False
    assert list(next(csv.DictReader(path.open())).keys()) == list(M.COLUMNS)
    read = M.read_map(path)
    assert M.platform_to_sleeper("espn_id", read) == {"10": "1"}
    assert M.sleeper_for_gsis(read) == {"00-0000001": "1"}
    assert M.read_map(tmp_path / "absent.csv") == {}


def test_coverage_counts_only_the_requested_population():
    rows = [
        {"sleeper_id": "1", "position": "WR", "gsis_id": "00-0000001"},
        {"sleeper_id": "2", "position": "WR", "gsis_id": ""},
        {"sleeper_id": "3", "position": "QB", "gsis_id": "00-0000003"},
    ]
    cov = M.coverage(rows, only_ids={"1", "2"})
    assert cov["gsis_id"]["WR"] == {"players": 2, "mapped": 1, "pct": 50.0}
    assert cov["gsis_id"]["QB"]["pct"] is None and cov["gsis_id"]["ALL"]["mapped"] == 1


def test_committed_map_is_well_formed_and_never_shares_an_id():
    rows = M.read_map()
    assert rows, "data/player_id_map.csv must be committed (python scripts/build_player_id_map.py)"
    seen: dict[tuple[str, str], str] = {}
    for sid, r in rows.items():
        g = r["gsis_id"]
        assert not g or re.fullmatch(r"00-\d{7}", g), (sid, g)
        for f in M.ID_FIELDS:
            if r[f]:
                assert (f, r[f]) not in seen, (f, r[f], sid, seen.get((f, r[f])))
                seen[(f, r[f])] = sid
                assert r[f"{f[:-3]}_source"], (sid, f)
            else:
                assert r["null_reasons"].count(f + "="), (sid, f)
