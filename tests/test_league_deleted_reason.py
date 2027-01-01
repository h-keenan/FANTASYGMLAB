"""A league Sleeper says does not exist is told apart from a bad moment and from not being on the league."""

import pytest

from modules import provider_errors
from services import mobile_api_service as api

USER = {"id": "uid", "_access_token": "t"}
PROFILE = {"sleeper_username": "me", "entitlement": "free"}


def _setup(monkeypatch, league_read, typed=True):
    monkeypatch.setattr(api.auth_supabase, "get_supabase_config", lambda: {})
    monkeypatch.setattr(api, "_fetch_saved_leagues_cached", lambda *a, **k: ([], None))
    monkeypatch.setattr(api, "_free_league_allowed", lambda *a, **k: True)
    monkeypatch.setattr(api.sleeper_leagues, "resolve_sleeper_user_id", lambda n: "U1")
    monkeypatch.setattr(api.sleeper, "get_rosters", lambda league_id: [])
    monkeypatch.setattr(api.sleeper, "diagnose_league_failure", lambda *a, **k: None)
    monkeypatch.setattr(api.provider_errors, "typed_errors_enabled", lambda: typed)
    monkeypatch.setattr(api.sleeper, "get_league_checked", league_read)


def test_a_league_sleeper_says_is_gone_reads_as_deleted(monkeypatch):
    def gone(league_id):
        raise provider_errors.LeagueNotFoundError(detail="null_body")

    _setup(monkeypatch, gone)
    assert api._resolve_my_roster(USER, "123", profile=PROFILE) == (None, "league_deleted")


@pytest.mark.parametrize("error", [provider_errors.ProviderUnavailableError, provider_errors.ProviderRateLimitedError, provider_errors.ProviderBadResponseError])
def test_a_timeout_a_5xx_or_a_rate_limit_is_never_called_deleted(monkeypatch, error):
    def bad_moment(league_id):
        raise error()

    _setup(monkeypatch, bad_moment)
    with pytest.raises(provider_errors.ProviderError):
        api._resolve_my_roster(USER, "123", profile=PROFILE)


def test_an_existing_league_with_no_empty_match_still_reads_not_a_member(monkeypatch):
    _setup(monkeypatch, lambda league_id: {"league_id": league_id})
    assert api._resolve_my_roster(USER, "123", profile=PROFILE) == (None, "not_a_member_of_league")


def test_without_typed_errors_nothing_is_called_deleted(monkeypatch):
    def gone(league_id):
        raise AssertionError("must not be asked")

    _setup(monkeypatch, gone, typed=False)
    assert api._resolve_my_roster(USER, "123", profile=PROFILE) == (None, "not_a_member_of_league")
