"""Fast, network-free checks of the Today first-load burst scenarios in scripts/bench_endpoints.py."""

import asyncio

from scripts import bench_endpoints as be


def test_new_endpoint_scenarios_registered():
    names = {e[0]: e for e in be.endpoints(4)}
    assert names["guillotine"][2] == "/v1/leagues/L4/guillotine"
    assert names["season_sim"][2] == "/v1/leagues/L4/games/season-sim"
    assert names["waivers_25"][2] == "/v1/leagues/L4/waivers?limit=25"


def _spec(gated):
    return {row[0]: row for row in be.burst_spec(8, gated)}


def test_burst_spec_matches_web_first_load_pattern():
    s = _spec(False)
    t0 = {k for k, v in s.items() if not v[1]}
    assert t0 == {"dashboard_deferred", "team_rankings", "matchup", "my_team_needs", "league"}
    assert s["dashboard_full"][1] == ("dashboard_deferred",)
    assert s["season_sim"][1] == ("dashboard_full",)
    for name in be.BELOW_THE_FOLD:
        assert s[name][1] == ("dashboard_deferred",)  # ungated: starts with the full pass
    assert s["waivers_25"][3] == "/v1/leagues/L8/waivers?limit=25"


def test_gated_variant_defers_below_the_fold_until_full_dashboard():
    s = _spec(True)
    for name in be.BELOW_THE_FOLD:
        assert s[name][1] == ("dashboard_full",)
    assert {k for k, v in s.items() if not v[1]} == {k for k, v in _spec(False).items() if not v[1]}


def _fake(latency=0.01):
    async def do(name, method, path, body, n):
        await asyncio.sleep(latency)
        return {"ms": latency * 1000, "status": 200}

    return do


def test_burst_runner_respects_dependencies_and_reports_wall():
    ungated = asyncio.run(be.run_burst_once(_fake(), 4, False))
    gated = asyncio.run(be.run_burst_once(_fake(), 4, True))
    for res, fold_start_after in ((ungated, "dashboard_deferred"), (gated, "dashboard_full")):
        per = res["per"]
        assert res["non200"] == 0 and len(per) == 10
        assert per["dashboard_full"]["start_ms"] >= per["dashboard_deferred"]["end_ms"] - 1
        assert per["season_sim"]["start_ms"] >= per["dashboard_full"]["end_ms"] - 1
        for name in be.BELOW_THE_FOLD:
            assert per[name]["start_ms"] >= per[fold_start_after]["end_ms"] - 1
    # ungated overlaps the fold reads with the full pass; gated starts them only after it
    assert ungated["per"]["guillotine"]["start_ms"] < gated["per"]["guillotine"]["start_ms"]
    assert ungated["wall_ms"] < ungated["sum_request_ms"]  # concurrency: wall below the serial sum


def test_serial_and_summary_with_stub_client():
    serial = asyncio.run(be.run_serial_once(_fake(), 4))
    assert serial["non200"] == 0 and len(serial["per_ms"]) == 10
    out = asyncio.run(be.run_burst(None, [2], do=_fake(0.001), first_league=40))
    assert {"serial", "conc2_ungated", "conc2_gated"} <= set(out)
    assert out["conc2_gated"]["cold"]["non200"] == 0
