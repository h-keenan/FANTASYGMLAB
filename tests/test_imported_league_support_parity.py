"""ONE statement of what an imported league (ESPN, Yahoo, MFL, Fleaflicker) supports.

The server's list (modules/espn_leagues.py ESPN_SUPPORTED_LEAGUE_ROUTES) is the truth. The web pages (web-next/src/lib/leaguePlatform.ts)
and the app screens (mobile/src/lib/leaguePlatform.ts) each carry the same route list plus a table of which route every league page
or screen needs; whether a page opens for an imported league is derived from that, never listed by hand. This test fails when the
server gate, the web list or the app list disagree, when a page table names a route the server does not have, when the two tables
give a shared route different answers, or when the import step's feature list says something the gate does not.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

from modules import espn_leagues, external_leagues

ROOT = Path(__file__).resolve().parents[1]
WEB = (ROOT / "web-next/src/lib/leaguePlatform.ts").read_text()
APP = (ROOT / "mobile/src/lib/leaguePlatform.ts").read_text()
KEY = "espn:42654852:2026"


def _string_list(source: str, name: str) -> list[str]:
    match = re.search(rf"export const {name}[^=]*=\s*\[(.*?)\];", source, re.S)
    assert match, f"{name} not found"
    return re.findall(r"""["']([^"']*)["']""", match.group(1))


def _record(source: str, name: str) -> dict[str, str]:
    match = re.search(rf"export const {name}[^=]*=\s*\{{(.*?)\n\}};", source, re.S)
    assert match, f"{name} not found"
    body = re.sub(r"//[^\n]*", "", match.group(1))
    return dict(re.findall(r"""["']?([A-Za-z][\w-]*)["']?\s*:\s*["']([^"']+)["']""", body))


def _served(route: str) -> bool:
    return espn_leagues.is_supported_league_route(route)


def test_server_web_and_app_carry_the_same_route_list():
    server = list(espn_leagues.ESPN_SUPPORTED_LEAGUE_ROUTES)
    assert _string_list(WEB, "IMPORTED_LEAGUE_ROUTES") == server
    assert _string_list(APP, "IMPORTED_LEAGUE_ROUTES") == server


def test_the_server_gate_answers_exactly_the_listed_routes_for_every_imported_platform():
    for route in espn_leagues.ESPN_SUPPORTED_LEAGUE_ROUTES:
        for key in (KEY, "yahoo:461.l.12345:2026", "mfl:10015:2025", "fleaflicker:206154:2025"):
            assert not external_leagues.gated_league_path(f"/v1/leagues/{key}{route}"), (key, route)
    assert not external_leagues.gated_league_path(f"/v1/leagues/{KEY}/players/9221/rank")
    for route in ("/waivers", "/alerts", "/idp/values", "/guillotine", "/keepers", "/games/season-sim", "/playoff-odds", "/trade-target"):
        assert external_leagues.gated_league_path(f"/v1/leagues/{KEY}{route}"), route


def test_page_and_screen_tables_name_real_server_routes_and_agree_with_the_gate():
    from services import mobile_api_service as svc

    real = {getattr(route, "path", "")[len("/v1/leagues/{league_id}"):] for route in svc.app.routes if getattr(route, "path", "").startswith("/v1/leagues/{league_id}")}
    web = _record(WEB, "LEAGUE_PAGE_ROUTE")
    app = _record(APP, "LEAGUE_SCREEN_ROUTE")
    assert web and app
    for table in (web, app):
        for name, route in table.items():
            assert route in real, f"{name} needs {route}, which the server does not have"
            assert external_leagues.gated_league_path(f"/v1/leagues/{KEY}{route}") == (not _served(route)), (name, route)
    # The same page is open on both clients or on neither (web segment -> app screen).
    same_page = {"dashboard": "Dashboard", "matchup": "Matchup", "my-team": "MyTeam", "waivers": "Waivers", "players": "Players",
                 "player-compare": "PlayerCompare", "league-rankings": "Teams", "trade-analyzer": "Trades", "gm-plan": "GmPlan",
                 "draft-center": "DraftCenter", "commissioner": "Commissioner", "season-forecast": "FantasySim",
                 "guess-the-player-leaderboard": "GuessThePlayerLeaderboard"}
    for segment, screen in same_page.items():
        assert (segment in web and _served(web[segment])) == (screen in app and _served(app[screen])), (segment, screen)
    web_open = {name for name, route in web.items() if _served(route)}
    app_open = {name for name, route in app.items() if _served(route)}
    assert web_open == {"dashboard", "matchup", "my-team", "trade-analyzer", "players", "player-compare", "league-rankings"}
    assert app_open == {"Dashboard", "Matchup", "MyTeam", "Trades", "Players", "PlayerDetail", "PlayerCompare", "Teams", "TeamRoster"}
    # Today and Matchup open in the app exactly because the web opens them (the app gate used to refuse both).
    assert {"Dashboard", "Matchup"} <= app_open and {"dashboard", "matchup"} <= web_open


def test_both_clients_derive_their_supported_pages_from_the_list():
    assert re.search(r"ESPN_SUPPORTED_SEGMENTS[^=]*=\s*new Set\(\s*Object\.entries\(LEAGUE_PAGE_ROUTE\)\s*\.filter\(\(\[, route\]\) => IMPORTED_LEAGUE_ROUTES\.includes\(route\)\)", WEB)
    assert re.search(r"ESPN_SUPPORTED_ROUTES[^=]*=\s*new Set\(\s*Object\.entries\(LEAGUE_SCREEN_ROUTE\)\s*\.filter\(\(\[, route\]\) => IMPORTED_LEAGUE_ROUTES\.includes\(route\)\)", APP)


FEATURE_ROUTES = {
    "My Team": "/my-team",
    "Trade Analyzer": "/trade-analyzer",
    "Players": "/rankings",
    "League Rankings": "/team-rankings",
    "Today": "/dashboard",
    "Matchup": "/matchup",
    "Waivers": "/waivers",
    "Trade Hub and Trade Finder": "/trade-hub",
    "Alerts": "/alerts",
    "GM Plan": "/gm-plan",
    "Draft Center and Live Draft": "/draft-center",
    "League Recaps": "/recap",
}


def test_the_import_steps_feature_list_tells_the_truth_about_the_gate():
    listed = {item["feature"]: item["status"] for item in espn_leagues.ESPN_FEATURE_SUPPORT}
    for feature, route in FEATURE_ROUTES.items():
        assert feature in listed, feature
        assert (listed[feature] == "available") == _served(route), (feature, route)
    # Every feature other than Portfolio (a cross-league page with no league route) is checked above.
    assert set(listed) - set(FEATURE_ROUTES) == {"Portfolio"}


def test_mfl_fleaflicker_and_yahoo_do_not_promise_values_for_the_leagues_scoring():
    from modules import fleaflicker_leagues, mfl_leagues, yahoo_leagues

    espn = {i["feature"]: i["note"] for i in espn_leagues.ESPN_FEATURE_SUPPORT}
    assert "scoring and lineup" in espn["Players"]  # ESPN reads both
    for platform in (mfl_leagues, fleaflicker_leagues, yahoo_leagues):
        notes = {i["feature"]: i["note"] for i in platform.FEATURE_SUPPORT}
        assert "scoring and lineup" not in notes["Players"] and "dynasty" in notes["Players"]
        # every other row is unchanged from ESPN's, with the platform name in the refusals
        assert {k for k, v in notes.items() if v != espn[k]} >= {"Players"}
    assert "aren't read" in mfl_leagues.FEATURE_SUPPORT[2]["note"] and "aren't read" in fleaflicker_leagues.FEATURE_SUPPORT[2]["note"]
