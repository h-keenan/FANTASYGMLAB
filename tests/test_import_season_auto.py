"""Imported leagues (ESPN, MFL, Fleaflicker) roll over in the offseason: with no season picked the server tries the likely ones."""

from __future__ import annotations

from datetime import date

import pytest

from modules import espn_leagues, external_leagues, season_clock
from services import mobile_api_service as svc

FEB = date(2027, 2, 15)  # offseason: the 2027 leagues may already exist, 2026 is the season just played
DEC = date(2026, 12, 15)  # regular season


@pytest.fixture
def freeze(monkeypatch):
    def _freeze(day):
        monkeypatch.setenv(season_clock.OFFLINE_ENV, "1")
        monkeypatch.setattr(season_clock, "_today_utc", lambda: day)
        monkeypatch.setattr(season_clock, "_clock_today", lambda now=None: day)
        season_clock.reset_cache()

    yield _freeze
    season_clock.reset_cache()


def test_candidates_follow_the_clock(freeze):
    freeze(FEB)
    assert season_clock.import_season_candidates() == [2027, 2026]
    freeze(DEC)
    assert season_clock.import_season_candidates() == [2026]


class _Espn:
    """Stand-in for ESPN: ``existing`` seasons load, ``blocked`` answers with that error reason."""

    def __init__(self, monkeypatch, existing=(), blocked=None):
        self.asked: list[int] = []
        self.existing = set(existing)
        self.blocked = blocked or {}
        monkeypatch.setattr(espn_leagues, "load_league_snapshot", self.load)
        monkeypatch.setattr(espn_leagues, "store_snapshot", lambda key, snap: None)
        monkeypatch.setattr(espn_leagues, "preview_payload", lambda snap: {"ok": True, "league": {"season": snap}})
        monkeypatch.setattr(svc.espn_credentials, "load", lambda *a, **k: None)
        monkeypatch.setattr(svc.espn_credentials, "is_configured", lambda: True)

    def load(self, league_key, credentials=None):
        season = int(str(league_key).rsplit(":", 1)[1])
        self.asked.append(season)
        if season in self.blocked:
            reason = self.blocked[season]
            raise espn_leagues.ESPNLeagueError(reason, espn_leagues.ERROR_MESSAGES.get(reason, reason))
        if season not in self.existing:
            raise espn_leagues.ESPNLeagueError("league_not_found", espn_leagues.ERROR_MESSAGES["league_not_found"])
        return season


def _preview(season=None):
    return svc.preview_espn_league(svc.EspnLeaguePreviewRequest(league_id="123", season=season), {"id": "u", "_access_token": "t"})


def test_a_renewed_league_is_found_in_the_offseason_without_picking_a_season(freeze, monkeypatch):
    freeze(FEB)
    espn = _Espn(monkeypatch, existing={2027, 2026})
    assert _preview()["league"]["season"] == 2027 and espn.asked == [2027]


def test_an_unrenewed_league_falls_back_to_the_season_just_played(freeze, monkeypatch):
    freeze(FEB)
    espn = _Espn(monkeypatch, existing={2026})
    assert _preview()["league"]["season"] == 2026 and espn.asked == [2027, 2026]


def test_no_extra_outside_call_during_the_regular_season(freeze, monkeypatch):
    freeze(DEC)
    espn = _Espn(monkeypatch, existing={2026})
    assert _preview()["ok"] is True and espn.asked == [2026]


def test_a_season_the_person_picked_is_used_exactly(freeze, monkeypatch):
    freeze(FEB)
    espn = _Espn(monkeypatch, existing={2026})
    answer = _preview(2027)
    assert answer["ok"] is False and answer["reason"] == "league_not_found" and espn.asked == [2027]


@pytest.mark.parametrize("reason", ["private_league", "espn_unavailable", "espn_rate_limited"])
def test_private_or_outage_is_never_mistaken_for_not_found(freeze, monkeypatch, reason):
    freeze(FEB)
    espn = _Espn(monkeypatch, existing={2026}, blocked={2027: reason})
    answer = _preview()
    assert answer["ok"] is False and answer["reason"] == reason and espn.asked == [2027]


def test_nothing_found_in_either_season_says_not_found(freeze, monkeypatch):
    freeze(FEB)
    espn = _Espn(monkeypatch)
    assert _preview()["reason"] == "league_not_found" and espn.asked == [2027, 2026]


def test_mfl_and_fleaflicker_use_the_same_rule(freeze, monkeypatch):
    freeze(FEB)
    asked = []

    def fake(platform, league_id, season):
        asked.append(season)
        return {"ok": True, "league": {"season": season}} if season == 2026 else {"ok": False, "reason": "league_not_found"}

    monkeypatch.setattr(external_leagues, "preview_league", fake)
    body = svc.ImportLeaguePreviewRequest(platform="mfl", league_id="9")
    assert svc.preview_imported_league(body, {"id": "u"})["league"]["season"] == 2026 and asked == [2027, 2026]
    asked.clear()
    exact = svc.ImportLeaguePreviewRequest(platform="mfl", league_id="9", season=2027)
    assert svc.preview_imported_league(exact, {"id": "u"})["reason"] == "league_not_found" and asked == [2027]


def test_old_clients_that_always_send_a_season_still_validate():
    assert svc.EspnLeaguePreviewRequest(league_id="1", season=2026).season == 2026
    assert svc.ImportLeaguePreviewRequest(platform="mfl", league_id="1", season=2026).season == 2026
