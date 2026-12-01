from __future__ import annotations

from modules import gsis_id_crosswalk as X


def _p(sid, name, team, pos, **kw):
    return {"player_id": sid, "full_name": name, "team": team, "position": pos, "active": True, **kw}


def _nv(gsis, name, team, pos, **kw):
    return {"gsis_id": gsis, "full_name": name, "team": team, "position": pos, **kw}


def _by(rows):
    return {r["sleeper_id"]: r for r in rows}


def test_exact_id_joins_and_unique_name_match_and_honest_nulls():
    dump = {
        "1": _p("1", "Ann Direct", "AAA", "WR", gsis_id="00-0000001"),
        "2": _p("2", "Bo Sleeperid", "AAA", "RB"),
        "3": _p("3", "Cy Espn", "BBB", "TE", espn_id="333"),
        "4": _p("4", "Dee Name", "CCC", "QB"),
        "5": _p("5", "Eli Nowhere", "CCC", "WR"),
        "6": _p("6", "Defender", "CCC", "LB"),
    }
    nv = [
        _nv("00-0000002", "Bo Sleeperid", "AAA", "RB", sleeper_id="2"),
        _nv("00-0000003", "Cy E.", "BBB", "TE", espn_id="333"),
        _nv("00-0000004", "Dee Name", "CCC", "QB"),
    ]
    got = _by(X.build_crosswalk(dump, nv, []))
    assert got["1"]["gsis_id"] == "00-0000001" and got["1"]["match_methods"] == "sleeper_dump"
    assert got["2"]["gsis_id"] == "00-0000002" and "exact_sleeper_id:nflverse" in got["2"]["match_methods"]
    assert got["3"]["gsis_id"] == "00-0000003" and "exact_espn_id:nflverse" in got["3"]["match_methods"]
    assert got["4"]["gsis_id"] == "00-0000004" and got["4"]["match_methods"] == "unique_name_team_position:nflverse"
    assert got["5"]["gsis_id"] == "" and got["5"]["null_reason"] == X.NO_CANDIDATE
    assert "6" not in got  # not a fantasy position


def test_conflicts_become_null_with_a_reason():
    dump = {
        "1": _p("1", "Ann Direct", "AAA", "WR", gsis_id="00-0000001"),
        "2": _p("2", "Bo Clash", "AAA", "RB", gsis_id="00-0000002"),
        "3": _p("3", "Cy Twin", "BBB", "TE"),
        "4": _p("4", "Cy Twin", "BBB", "TE"),
        "5": _p("5", "Dee Idname", "CCC", "QB"),
    }
    nv = [
        _nv("00-0000009", "Bo Clash", "AAA", "RB", sleeper_id="2"),  # table disagrees with the dump
        _nv("00-0000010", "Cy Twin", "BBB", "TE", sleeper_id="3"),
        _nv("00-0000010", "Cy Twin", "BBB", "TE", sleeper_id="4"),  # one gsis claimed by two sleeper ids
        _nv("00-0000011", "Dee Idname", "CCC", "QB", sleeper_id="5"),
        _nv("00-0000012", "Dee Idname", "CCC", "QB"),  # unique-name lookup is then ambiguous AND contradicts
    ]
    got = _by(X.build_crosswalk(dump, nv, []))
    assert got["2"]["gsis_id"] == "" and got["2"]["null_reason"] == X.DISAGREE
    assert got["3"]["gsis_id"] == "" and got["3"]["null_reason"] == X.SHARED
    assert got["4"]["gsis_id"] == "" and got["4"]["null_reason"] == X.SHARED
    assert got["5"]["gsis_id"] == "00-0000011"  # two same-name records: name lookup abstains, id join stands


def test_id_match_contradicted_by_unique_name_is_null_and_malformed_ids_are_ignored():
    dump = {"1": _p("1", "Ann Direct", "AAA", "WR"), "2": _p("2", "Bo Bad", "AAA", "RB", gsis_id="bad")}
    nv = [
        _nv("00-0000001", "Other Person", "ZZZ", "WR", sleeper_id="1"),
        _nv("00-0000002", "Ann Direct", "AAA", "WR", espn_id="x"),
    ]
    dp = [{"gsis_id": "12345", "sleeper_id": "2"}]
    got = _by(X.build_crosswalk(dump, nv, dp))
    assert got["1"]["gsis_id"] == "" and got["1"]["null_reason"] == X.NAME_CONFLICT
    assert got["2"]["gsis_id"] == "" and got["2"]["null_reason"] == X.NO_CANDIDATE


def test_coverage_and_roundtrip(tmp_path):
    rows = [{"sleeper_id": "1", "gsis_id": "00-0000001", "position": "WR"}, {"sleeper_id": "2", "gsis_id": "", "position": "WR"}]
    assert X.coverage(rows)["WR"] == {"players": 2, "mapped": 1, "pct": 50.0}
    assert X.coverage(rows, only_ids={"1"})["ALL"]["pct"] == 100.0
    built = X.build_crosswalk({"1": _p("1", "Ann Direct", "AAA", "WR", gsis_id="00-0000001")}, [], [])
    path = tmp_path / "x.csv"
    assert X.write_crosswalk(path, built) is True and X.write_crosswalk(path, built) is False
    assert X.read_crosswalk(path)["1"]["gsis_id"] == "00-0000001" and X.read_crosswalk(tmp_path / "none.csv") == {}
