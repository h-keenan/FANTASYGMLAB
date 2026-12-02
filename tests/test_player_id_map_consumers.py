"""Every consumer of the id map still works against the committed data/player_id_map.csv."""

from __future__ import annotations

from modules import espn_leagues, external_ad_api as A, fleaflicker_leagues, mfl_leagues, yahoo_leagues
from modules import player_id_map as M
from scripts import ingest_nflverse_injuries as ingest


def _first(field):
    for sid, r in M.read_map().items():
        if r.get(field):
            return sid, r[field]
    raise AssertionError(f"committed map has no {field}")


def test_espn_import_crosswalk_maps_exact_ids():
    sid, espn = _first("espn_id")
    assert espn_leagues._default_espn_crosswalk({})[espn] == sid


def test_yahoo_import_crosswalk_maps_exact_ids():
    sid, yahoo = _first("yahoo_id")
    assert yahoo_leagues._default_crosswalk()[yahoo] == sid


def test_mfl_and_fleaflicker_have_no_exact_id_step_and_fall_back_to_names():
    assert mfl_leagues._default_crosswalk() == {} and fleaflicker_leagues._default_crosswalk() == {}


def test_external_identity_block_reads_the_map():
    sid, gsis = _first("gsis_id")
    dump, rows, reason = A.load_identity_sources()
    assert rows and reason is None
    got = A.EV.IdentityResolver({}, rows).resolve(sid)
    assert got["ids"]["gsis_id"] == gsis and got["id_sources"]["gsis_id"] == "player_id_map"


def test_injury_ingest_resolves_gsis_to_sleeper_through_the_map():
    sid, gsis = _first("gsis_id")
    resolve = ingest._sleeper_resolver()
    assert resolve is not None and resolve(gsis) == sid


def test_no_dynastyprocess_fetch_remains():
    import pathlib

    root = pathlib.Path(__file__).resolve().parent.parent
    for rel in ("modules", "services", ".github/workflows"):
        for p in (root / rel).rglob("*"):
            if p.suffix in (".py", ".yml") and p.is_file():
                text = p.read_text(encoding="utf-8", errors="ignore").lower()
                assert "db_playerids" not in text and "dynastyprocess_playerids" not in text, p
