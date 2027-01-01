"""Founder Analytics aggregation, privacy, and internal-traffic exclusion."""

from __future__ import annotations

import json
from pathlib import Path

from modules import founder_analytics
from modules import launch_analytics as la


def test_internal_routes_do_not_write_product_events(tmp_path, monkeypatch):
    path = tmp_path / "e.jsonl"
    monkeypatch.setattr(la, "ENABLED", True)
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(path))
    la.clear_emitted()
    state = {}
    assert la.track_page_view("founder_labs", state=state, changed=True) is False
    assert la.track_route_opened("founder_ops", state=state, changed=True) is False
    assert (
        la.track_event(
            "page_view",
            props={"route": "founder_labs", "source_surface": "navigation"},
            state=state,
        )
        is False
    )
    assert (
        la.track_feature_use(
            "gm_orb",
            action="destination_selected",
            state=state,
            extra={"destination": "founder_labs"},
        )
        is False
    )
    assert not path.exists()
    assert la.track_page_view("dashboard", state=state, changed=True) is True
    assert path.is_file()


def test_corrupt_and_missing_jsonl_are_tolerated(tmp_path, monkeypatch):
    missing = tmp_path / "missing.jsonl"
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(missing))
    report = founder_analytics.build_report(window_key="all", path=missing, writes_enabled=False)
    assert report["event_count"] == 0
    assert report["storage"]["exists"] is False
    assert report["unavailable"]

    broken = tmp_path / "broken.jsonl"
    broken.write_text("{not json\n{\"event\":\"pqv_opened\",\"ts\":1}\n", encoding="utf-8")
    report = founder_analytics.build_report(window_key="all", path=broken, writes_enabled=True)
    assert report["event_count"] == 1
    blob = json.dumps(report)
    assert "email" not in blob
    assert "@" not in blob
    assert "user-live" not in blob


def test_window_filters_and_counts(tmp_path, monkeypatch):
    path = tmp_path / "e.jsonl"
    now = 1_700_000_000.0
    rows = [
        {"event": "session_started", "ts": now - 100, "anon_id": "anon_a", "session_key": "anon_a", "user_key": "acct_1", "props": {}},
        {"event": "pqv_opened", "ts": now - 100, "anon_id": "anon_a", "session_key": "anon_a", "user_key": "acct_1", "props": {}},
        {"event": "checkout_started", "ts": now - 100, "anon_id": "anon_a", "session_key": "anon_a", "props": {"interval": "monthly"}},
        {"event": "pqv_opened", "ts": now - 10 * 86400, "anon_id": "anon_b", "session_key": "anon_b", "props": {}},
        {"event": "application_error", "ts": now - 50, "anon_id": "anon_a", "session_key": "anon_a", "props": {"error_class": "timeout"}},
    ]
    path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")
    day = founder_analytics.build_report(window_key="24h", path=path, now=now, writes_enabled=True)
    week = founder_analytics.build_report(window_key="7d", path=path, now=now, writes_enabled=True)
    all_rows = founder_analytics.build_report(window_key="all", path=path, now=now, writes_enabled=True)
    assert day["event_count"] == 4
    assert week["event_count"] == 4
    assert all_rows["event_count"] == 5
    pqv = [row for row in day["decision_engagement"] if row["event"] == "pqv_opened"][0]
    assert pqv["count"] == 1
    assert day["checkout_intervals"]["monthly"] == 1
    assert day["errors"]["timeout"] == 1
    assert day["storage"]["kind"] == "host_local_jsonl"
    assert "not all-user" in day["storage"]["scope_label"].casefold() or "this host" in day["storage"]["scope_label"].casefold()


def test_build_report_does_not_append_events(tmp_path, monkeypatch):
    path = tmp_path / "e.jsonl"
    path.write_text(
        json.dumps({"event": "dashboard_reached", "ts": 10, "anon_id": "anon_z"}) + "\n",
        encoding="utf-8",
    )
    monkeypatch.setattr(la, "ENABLED", True)
    monkeypatch.setattr(la, "ANALYTICS_PATH", str(path))
    before = path.read_text(encoding="utf-8")
    founder_analytics.build_report(window_key="all", path=path, writes_enabled=True)
    assert path.read_text(encoding="utf-8") == before


def _onb(anon, action, step=None, idx=None, experience=None):
    props = {"feature": "onboarding", "action": action}
    if step:
        props["step"] = step
    if idx is not None:
        props["step_index"] = idx
    if experience:
        props["experience"] = experience
    return {"event": "feature_use", "anon_id": anon, "props": props}


def test_onboarding_funnel_none_without_data():
    assert founder_analytics._onboarding_funnel([]) is None
    other = [{"event": "feature_use", "anon_id": "a", "props": {"feature": "paywall", "action": "viewed"}}]
    assert founder_analytics._onboarding_funnel(other) is None


def test_onboarding_funnel_aggregation():
    rows = []
    for u in ("a", "b", "c", "d"):
        rows.append(_onb(u, "step_viewed", "value", 0))
    for u in ("a", "b", "c"):
        rows.append(_onb(u, "step_viewed", "level", 2))
    rows.append(_onb("a", "step_viewed", "level", 2))
    rows.append(_onb("d", "skipped", "value", 0))
    rows.append(_onb("a", "experience_selected", experience="new"))
    rows.append(_onb("b", "experience_selected", experience="expert"))
    rows.append(_onb("c", "experience_selected", experience="expert"))
    rows.append(_onb("a", "completed", "level", 2, "new"))
    rows.append(_onb("b", "completed", "level", 2, "expert"))
    funnel = founder_analytics._onboarding_funnel(rows)
    assert funnel["started_users"] == 4
    assert [s["step"] for s in funnel["steps"]] == ["value", "level"]
    assert funnel["steps"][0]["drop_off_pct"] is None
    assert funnel["steps"][1]["users"] == 3 and funnel["steps"][1]["drop_off_pct"] == 25.0
    assert funnel["steps"][0]["skipped_users"] == 1
    assert funnel["skip_rate_pct"] == 25.0
    assert funnel["completion_rate_pct"] == 50.0
    assert funnel["experience"]["expert"] == {"users": 2, "pct": 66.7}


def test_onboarding_props_pass_allowlist():
    clean = la._safe_props({"step": "gameplan", "step_index": 0, "experience": "new", "email": "x@y.z"})
    assert clean == {"step": "gameplan", "step_index": 0, "experience": "new"}


def _espn_row(result, feature="league_import", action="failed"):
    return {"event": "feature_use", "props": {"feature": feature, "action": action, "result": result}}


def test_espn_import_outcomes_none_without_data():
    assert founder_analytics._espn_import_outcomes([]) is None
    assert founder_analytics._espn_import_outcomes([_espn_row("espn_private", action="completed")]) is None
    assert founder_analytics._espn_import_outcomes([_espn_row("bogus")]) is None


def test_espn_import_outcomes_counts():
    rows = [_espn_row("espn_private"), _espn_row("espn_private"), _espn_row("espn_not_found"), _espn_row("espn_error")]
    out = founder_analytics._espn_import_outcomes(rows)
    assert out == {"espn_private": 2, "espn_not_found": 1, "espn_error": 1, "total_failed": 4, "private_pct": 50.0}


def test_onboarding_funnel_separates_legacy_ten_step_ids():
    rows = []
    for u in ("o1", "o2", "o3"):  # old 10-step flow
        rows.append(_onb(u, "step_viewed", "gameplan", 0))
        rows.append(_onb(u, "step_viewed", "connect", 8))
        rows.append(_onb(u, "step_viewed", "level", 9))
    for u in ("n1", "n2"):  # new 3-step flow
        rows.append(_onb(u, "step_viewed", "value", 0))
        rows.append(_onb(u, "step_viewed", "connect", 1))
        rows.append(_onb(u, "step_viewed", "level", 2))
    rows.append(_onb("n1", "step_viewed", "paywall", 3))
    funnel = founder_analytics._onboarding_funnel(rows)
    assert [(s["step"], s["users"]) for s in funnel["steps"]] == [
        ("value", 2),
        ("connect", 2),
        ("level", 2),
        ("paywall", 1),
    ]
    assert [s["step"] for s in funnel["legacy_steps"]] == ["gameplan", "connect", "level"]
    assert funnel["legacy_steps"][0]["users"] == 3


def test_onboarding_funnel_stitches_anon_to_account_and_bounds_rates():
    pre = _onb("anon_1", "step_viewed", "value", 0)
    post = _onb("anon_1", "step_viewed", "connect", 1)
    post.update(user_key="acct_x")
    done = _onb("anon_2", "completed", "level", 2, "new")  # no step_viewed stored
    funnel = founder_analytics._onboarding_funnel([pre, post, done])
    assert funnel["steps"][0]["users"] == 1 and funnel["steps"][1]["users"] == 1
    assert funnel["started_users"] == 2
    assert funnel["completion_rate_pct"] == 50.0


def test_identity_map_ignores_anon_shared_by_two_accounts():
    a = {"anon_id": "anon_s", "user_key": "acct_1"}
    b = {"anon_id": "anon_s", "user_key": "acct_2"}
    assert founder_analytics._identity_map([a, b]) == {}


# --- Bot/crawler session filter (2026-10-27 audit: 193 single-pageview, ----
# --- no-referrer SEO-page "visitors" in a 7d window were really crawlers) --


def _page_view(anon, route, *, referrer_host="", ts=1_700_000_000.0):
    return {
        "event": "page_view",
        "ts": ts,
        "anon_id": anon,
        "session_key": anon,
        "props": {"route": route, **({"referrer_host": referrer_host} if referrer_host else {})},
    }


def test_filter_bot_like_sessions_drops_single_seo_pageview_with_no_referrer():
    rows = [
        _page_view("anon_bot1", "/dynasty-rankings/qb"),
        _page_view("anon_bot2", "/dynasty-trade-value-chart"),
        _page_view("anon_human", "/dashboard"),
    ]
    kept, dropped = founder_analytics._filter_bot_like_sessions(rows)
    assert dropped == 2
    assert [r["anon_id"] for r in kept] == ["anon_human"]


def test_filter_bot_like_sessions_keeps_a_seo_pageview_with_a_real_referrer():
    rows = [_page_view("anon_real", "/dynasty-rankings/qb", referrer_host="reddit.com")]
    kept, dropped = founder_analytics._filter_bot_like_sessions(rows)
    assert dropped == 0
    assert kept == rows


def test_filter_bot_like_sessions_keeps_a_single_app_pageview_not_seo():
    # /dashboard is never in the public sitemap -- a crawler cannot land
    # there cold, so a single no-referrer hit on it is left alone.
    rows = [_page_view("anon_real", "/dashboard")]
    kept, dropped = founder_analytics._filter_bot_like_sessions(rows)
    assert dropped == 0
    assert kept == rows


def test_filter_bot_like_sessions_keeps_an_identity_with_more_than_one_event():
    rows = [
        _page_view("anon_multi", "/dynasty-rankings/qb"),
        _page_view("anon_multi", "/dashboard"),
    ]
    kept, dropped = founder_analytics._filter_bot_like_sessions(rows)
    assert dropped == 0
    assert len(kept) == 2


def test_build_report_excludes_bot_like_sessions_from_counts(tmp_path):
    path = tmp_path / "e.jsonl"
    now = 1_700_000_000.0
    rows = [
        _page_view("anon_bot1", "/news", ts=now - 100),
        _page_view("anon_bot2", "/methodology", ts=now - 200),
        _page_view("anon_human", "/dashboard", ts=now - 50),
    ]
    path.write_text("".join(json.dumps(row) + "\n" for row in rows), encoding="utf-8")
    report = founder_analytics.build_report(window_key="7d", path=path, now=now, writes_enabled=True)
    assert report["bot_filtered_sessions"] == 2
    assert report["anonymous_users"] == 1
    assert report["event_count"] == 1
    assert any("bot" in note.casefold() for note in report["partial_notes"])


# --- Decision engagement: feature_use (feature, action) mapped onto the ---
# --- same labels literal events nothing actually sends (Trade Analyzer ----
# --- ran / Share card shared / Alerts opened stuck at 0) ------------------


def _feature_use(feature, action, *, ts=1_700_000_000.0):
    return {
        "event": "feature_use",
        "ts": ts,
        "anon_id": "anon_x",
        "session_key": "anon_x",
        "props": {"feature": feature, "action": action},
    }


def test_decision_engagement_counts_trade_analyzer_evaluated_as_trade_analyzer_ran():
    rows = [_feature_use("trade_analyzer", "evaluated"), _feature_use("trade_analyzer", "evaluated")]
    rows_out = founder_analytics._decision_engagement(rows)
    row = next(r for r in rows_out if r["label"] == "Trade Analyzer ran")
    assert row["count"] == 2


def test_decision_engagement_combines_share_card_and_trade_analyzer_shared_into_one_label():
    rows = [_feature_use("share_card", "shared"), _feature_use("trade_analyzer", "shared")]
    rows_out = founder_analytics._decision_engagement(rows)
    matches = [r for r in rows_out if r["label"] == "Share card shared"]
    assert len(matches) == 1
    assert matches[0]["count"] == 2


def test_decision_engagement_counts_alerts_dropdown_opened_as_alerts_opened():
    rows = [_feature_use("alerts_dropdown", "opened")]
    rows_out = founder_analytics._decision_engagement(rows)
    row = next(r for r in rows_out if r["label"] == "Alerts opened")
    assert row["count"] == 1


def test_decision_engagement_folds_literal_event_and_feature_use_into_one_row():
    rows = [
        {"event": "pqv_opened", "ts": 1.0, "anon_id": "a", "session_key": "a", "props": {}},
        _feature_use("trade_analyzer", "evaluated"),
    ]
    rows_out = founder_analytics._decision_engagement(rows)
    labels = [r["label"] for r in rows_out]
    assert labels.count("Trade Analyzer ran") == 1
    pqv = next(r for r in rows_out if r["label"] == "PQV opened")
    assert pqv["count"] == 1


def _billing(event_id, event_type, entitlement, transition="", provider="stripe", user="u-1"):
    return {
        "provider": provider, "event_id": event_id, "event_type": event_type, "user_id": user,
        "outcome": "applied", "entitlement": entitlement, "trial_transition": transition,
        "received_at": "2026-10-23T12:00:00+00:00",
    }


def test_billing_lifecycle_rows_derive_trial_subscribed_churned():
    rows = [
        _billing("1", "customer.subscription.created", "premium", "started"),
        _billing("2", "checkout.session.completed", "premium", "", user="u-2"),
        _billing("3", "customer.subscription.updated", "premium", "converted"),
        _billing("4", "customer.subscription.deleted", "free", user="u-2"),
        _billing("5", "INITIAL_PURCHASE", "premium", "started", provider="revenuecat", user="u-3"),
    ]
    synthetic, summary = founder_analytics._billing_lifecycle_rows(rows, [])
    names = sorted(r["event"] for r in synthetic)
    # Row 2 (checkout.session.completed, premium) now also derives
    # checkout_completed + premium_entitlement_activated alongside the
    # existing subscribed row -- see 2026-10-27 Founder Analytics fix:
    # those two PREMIUM_EVENTS rows had no derivation at all before this.
    assert names == [
        "checkout_completed",
        "churned",
        "feature_use",
        "premium_entitlement_activated",
        "subscribed",
        "trial_started",
    ]
    assert summary["stripe"]["trial_converted"] == 1
    assert summary["stripe"]["checkout_completed"] == 1
    assert summary["stripe"]["premium_entitlement_activated"] == 1
    assert summary["revenuecat"]["trial_started"] == 1
    assert all(r["user_key"].startswith("acct_") for r in synthetic)
    # a Python-emitted row for the same account/time suppresses the derived one
    ts = synthetic[0]["ts"]
    existing = [{"event": "trial_started", "user_key": la.hash_account_id("u-1"), "ts": ts + 5}]
    again, _ = founder_analytics._billing_lifecycle_rows(rows[:1], existing)
    assert again == []


def test_build_report_counts_billing_lifecycle_in_premium(monkeypatch, tmp_path):
    monkeypatch.setattr(la, "read_events_with_source", lambda **kw: ([], "supabase"))
    monkeypatch.setattr(
        founder_analytics,
        "_fetch_billing_webhook_events",
        lambda **kw: [_billing("1", "customer.subscription.created", "premium", "started")],
    )
    report = founder_analytics.build_report(window_key="all", path=None, now=1.0)
    premium = {r["event"]: r["count"] for r in report["premium"]}
    assert premium["trial_started"] == 1
    assert report["billing_lifecycle"]["stripe"]["trial_started"] == 1
    assert report["event_count"] == 0


def test_build_report_drops_test_environment_rows(tmp_path):
    path = tmp_path / "a.jsonl"
    rows = [
        {"event": "page_view", "ts": 10, "environment": "test", "anon_id": "a", "props": {}},
        {"event": "page_view", "ts": 10, "environment": "production", "anon_id": "b", "props": {}},
        {"event": "page_view", "ts": 10, "anon_id": "c", "props": {}},
    ]
    path.write_text("\n".join(json.dumps(r) for r in rows), encoding="utf-8")
    report = founder_analytics.build_report(window_key="all", path=path, now=20.0)
    assert report["event_count"] == 2


def _bp(user, feature, action, event="feature_use", **props):
    return {"event": event, "anon_id": user, "props": {"feature": feature, "action": action, **props}}


def test_beginner_path_empty_is_honest_no_data():
    for rows in ([], [_bp("a", "paywall", "viewed")], [_bp("a", "onboarding", "experience_selected", experience="expert")]):
        out = founder_analytics._beginner_path(rows)
        assert out["has_data"] is False and out["steps"] == [] and out["note"]


def test_beginner_path_counts_dedupes_and_handles_skipped_steps():
    rows = [
        # a: full path including web league_import_completed event and switch
        _bp("a", "onboarding", "experience_selected", experience="new"),
        _bp("a", "sim_game", "started", source_surface="hub"),
        _bp("a", "sim_game", "started", source_surface="hub"),
        _bp("a", "sim_game", "week_advanced", week=1),
        _bp("a", "sim_game", "week_advanced", week=3),
        _bp("a", "sim_game", "season_finished", week=17),
        _bp("a", "first_league_guide", "viewed"),
        {"event": "league_import_completed", "anon_id": "a", "props": {}},
        _bp("a", "experience_switch", "accepted"),
        # b: onboarded, started, one week, then stopped; mobile league_connect completed (no guide)
        _bp("b", "onboarding", "experience_selected", experience="new"),
        _bp("b", "sim_game", "started"),
        _bp("b", "sim_game", "week_advanced", week=1),
        _bp("b", "league_connect", "completed", source_surface="sleeper"),
        # c: skipped onboarding entirely, started from hub and reached week 3
        _bp("c", "sim_game", "started"),
        _bp("c", "sim_game", "week_advanced", week=4),
        # d: failed connect must not count
        _bp("d", "league_connect", "failed", source_surface="espn"),
        _bp("d", "first_league_guide", "platform_clicked", provider="espn"),
    ]
    out = founder_analytics._beginner_path(rows)
    assert out["has_data"] is True and out["note"] is None
    by = {s["step"]: s for s in out["steps"]}
    assert [s["step"] for s in out["steps"]] == [k for k, _ in founder_analytics.BEGINNER_PATH_STEPS]
    assert by["onboarded_new"]["users"] == 2 and by["onboarded_new"]["from_previous_pct"] is None
    assert by["practice_started"]["users"] == 2 and by["practice_started"]["ever_reached"] == 3
    assert by["practice_started"]["from_previous_pct"] == 100.0
    assert by["week_played"]["users"] == 2
    assert by["week_3_reached"]["users"] == 1 and by["week_3_reached"]["ever_reached"] == 2
    assert by["week_3_reached"]["from_previous_pct"] == 50.0
    assert by["season_finished"]["users"] == 1
    assert by["guide_viewed"]["users"] == 1 and by["guide_viewed"]["ever_reached"] == 1
    assert by["league_connected"]["users"] == 1 and by["league_connected"]["ever_reached"] == 2
    assert by["switched_full_tools"]["users"] == 1
    assert out["window_users"] == 3


def test_beginner_path_stitches_anon_to_account_and_zero_prev_has_no_pct():
    rows = [
        {"event": "feature_use", "anon_id": "x", "props": {"feature": "onboarding", "action": "experience_selected", "experience": "new"}},
        {"event": "feature_use", "anon_id": "x", "user_key": "acct", "props": {"feature": "sim_game", "action": "started"}},
        {"event": "feature_use", "user_key": "acct", "props": {"feature": "experience_switch", "action": "accepted"}},
    ]
    by = {s["step"]: s for s in founder_analytics._beginner_path(rows)["steps"]}
    assert by["practice_started"]["users"] == 1 and by["week_played"]["users"] == 0
    assert by["week_3_reached"]["from_previous_pct"] is None
    assert by["switched_full_tools"]["users"] == 0 and by["switched_full_tools"]["ever_reached"] == 1


def test_build_report_includes_beginner_path(tmp_path):
    report = founder_analytics.build_report(path=tmp_path / "none.jsonl")
    assert report["beginner_path"]["has_data"] is False


def _pf(user, ts, feature="sim_game", action="started", event="feature_use", **props):
    return {"event": event, "anon_id": user, "ts": ts, "props": {"feature": feature, "action": action, **props}}


def test_practice_funnel_empty_has_no_zeros():
    for rows in ([], [{"event": "league_import_completed", "anon_id": "a", "ts": 1, "props": {}}]):
        out = founder_analytics._practice_season_funnel(rows)
        assert out["has_data"] is False and out["steps"] == [] and out["split"] == {} and out["note"]


def test_practice_funnel_partial_conversion_and_split():
    rows = [
        _pf("a", 10, source_surface="onboarding_practice"),
        _pf("a", 11, action="week_advanced", week=1),
        _pf("a", 12, action="season_finished", week=17),
        {"event": "league_import_completed", "anon_id": "a", "ts": 20, "props": {}},
        _pf("b", 10, source_surface="hub"),
        _pf("b", 11, action="week_advanced", week=1),
        _pf("c", 10),
        # d connected a league BEFORE starting a sim: not a "joined after" conversion
        {"event": "league_import_completed", "anon_id": "d", "ts": 5, "props": {}},
        _pf("d", 10, source_surface="quickstart_link"),
    ]
    out = founder_analytics._practice_season_funnel(rows)
    by = {s["step"]: s for s in out["steps"]}
    assert out["window_users"] == 4
    assert [by[k]["users"] for k in ("started", "first_week_played", "finished", "joined_real_league")] == [4, 2, 1, 1]
    assert by["first_week_played"]["from_previous_pct"] == 50.0
    assert by["joined_real_league"]["from_started_pct"] == 25.0
    sh = {s["step"]: s["users"] for s in out["split"]["start_here"]["steps"]}
    assert out["split"]["start_here"]["users"] == 2 and sh["started"] == 2 and sh["finished"] == 1
    assert out["split"]["other"]["users"] == 2


def test_practice_funnel_divide_by_zero_is_none_and_missing_start_is_inferred():
    rows = [_pf("a", 10, action="week_advanced", week=2)]
    out = founder_analytics._practice_season_funnel(rows)
    by = {s["step"]: s for s in out["steps"]}
    assert by["started"]["users"] == 1 and by["finished"]["users"] == 0
    assert by["joined_real_league"]["from_previous_pct"] is None
    other_empty = out["split"]["start_here"]["steps"]
    assert all(s["users"] == 0 and s["from_previous_pct"] is None and s["from_started_pct"] is None for s in other_empty)


def test_practice_funnel_stitches_anon_to_account_and_is_in_report(tmp_path):
    rows = [
        {"event": "feature_use", "anon_id": "x", "ts": 10, "props": {"feature": "sim_game", "action": "started"}},
        {"event": "feature_use", "anon_id": "x", "user_key": "acct_1", "ts": 11,
         "props": {"feature": "sim_game", "action": "week_advanced", "week": 1}},
    ]
    out = founder_analytics._practice_season_funnel(rows)
    assert out["window_users"] == 1
    path = tmp_path / "a.jsonl"
    path.write_text("\n".join(json.dumps(r) for r in rows), encoding="utf-8")
    report = founder_analytics.build_report(window_key="all", path=path, now=20.0)
    assert report["practice_season_funnel"]["has_data"] is True


def test_beginner_path_counts_the_named_guide_viewed_event():
    rows = [
        {"event": "guide_viewed", "anon_id": "a", "props": {}},
        {"event": "guide_step_opened", "anon_id": "a", "props": {"step": "create"}},
    ]
    out = founder_analytics._beginner_path(rows)
    by = {s["step"]: s for s in out["steps"]}
    assert by["guide_viewed"]["ever_reached"] == 1


def _fresh_rows(now):
    base = {"anon_id": "anon_SECRET", "session_key": "anon_SECRET", "environment": "production"}
    return [
        {**base, "event": "page_view", "ts": now - 50, "props": {"route": "/x"}},
        {**base, "event": "league_import_completed", "ts": now - 500, "props": {"provider": "sleeper"}},
        {**base, "event": "signup_completed", "ts": now - 900, "props": {"signup_method": "email"}},
        {**base, "event": "feature_use", "ts": now - 70, "props": {"feature": "pqv", "action": "opened"}},
        {**base, "event": "checkout_started", "ts": now - 3000, "props": {"interval": "monthly"}},
    ]


def test_data_freshness_overall_and_per_group(tmp_path):
    now = 1_700_000_000.0
    path = tmp_path / "e.jsonl"
    path.write_text("".join(json.dumps(r) + "\n" for r in _fresh_rows(now)), encoding="utf-8")
    rep = founder_analytics.build_report(window_key="all", path=path, now=now, writes_enabled=True)
    fresh = rep["data_freshness"]
    assert fresh["event_saving_enabled"] is True
    assert fresh["overall"]["age_seconds"] == 50
    ages = {k: v["age_seconds"] for k, v in fresh["groups"].items()}
    assert ages == {"page_views": 50, "imports": 500, "signups": 900, "feature_use": 70, "premium_funnel": 3000}
    assert fresh["groups"]["signups"]["newest_event_at"].endswith("Z")


def test_data_freshness_reports_saving_switched_off_and_empty_groups(tmp_path):
    now = 1_700_000_000.0
    path = tmp_path / "e.jsonl"
    path.write_text(json.dumps(_fresh_rows(now)[0]) + "\n", encoding="utf-8")
    fresh = founder_analytics.build_report(window_key="all", path=path, now=now, writes_enabled=False)["data_freshness"]
    assert fresh["event_saving_enabled"] is False
    assert fresh["groups"]["signups"] == {"newest_event_at": None, "age_seconds": None}


def test_data_freshness_has_no_identifiers_or_env_values(tmp_path):
    now = 1_700_000_000.0
    path = tmp_path / "e.jsonl"
    path.write_text("".join(json.dumps(r) + "\n" for r in _fresh_rows(now)), encoding="utf-8")
    fresh = founder_analytics.build_report(window_key="all", path=path, now=now, writes_enabled=True)["data_freshness"]
    blob = json.dumps(fresh)
    assert "SECRET" not in blob and str(path) not in blob
    assert set(fresh) == {"scope", "window_key", "as_of", "event_saving_enabled", "read_source", "overall", "groups"}


def test_popup_events_are_accepted_and_events_nothing_sends_read_not_tracked(tmp_path):
    for name in ("pqv_find_trades", "pqv_build_offer", "pqv_add_to_trade", "pqv_view_waivers"):
        assert name in la.TRACKED_EVENTS
    path = tmp_path / "p.jsonl"
    rows = [
        {"event": "pqv_find_trades", "ts": 10, "anon_id": "a", "environment": "production", "props": {}},
        {"event": "page_view", "ts": 11, "anon_id": "b", "environment": "production", "props": {"route": "/x"}},
    ]
    path.write_text("\n".join(json.dumps(r) for r in rows), encoding="utf-8")
    report = founder_analytics.build_report(window_key="all", path=path, now=20.0)
    decision = {r["event"]: r for r in report["decision_engagement"]}
    assert decision["pqv_find_trades"]["count"] == 1
    assert decision["pqv_build_offer"]["count"] == 0  # tracked, simply nobody did it
    assert decision["first_game_plan_seen"]["count"] is None and decision["first_game_plan_seen"]["status"] == "not_tracked"
    premium = {r["event"]: r for r in report["premium"]}
    assert premium["portal_opened"]["status"] == "not_tracked"
    assert premium["premium_viewed"]["count"] == 0 and "status" not in premium["premium_viewed"]


def test_audience_and_bot_rule_do_not_change_with_the_report_window(tmp_path):
    now = 1_800_000_000.0
    path = tmp_path / "w.jsonl"
    rows = [
        # a real person: one SEO page view in the last day, but real activity ten days ago
        {"event": "page_view", "ts": now - 10 * 86400, "anon_id": "real", "environment": "production", "props": {"route": "/my-team/:id"}},
        {"event": "page_view", "ts": now - 3600, "anon_id": "real", "environment": "production", "props": {"route": "/"}},
        # a crawler: a single SEO page view, nothing else
        {"event": "page_view", "ts": now - 3000, "anon_id": "bot", "environment": "production", "props": {"route": "/"}},
    ]
    path.write_text("\n".join(json.dumps(r) for r in rows), encoding="utf-8")
    day = founder_analytics.build_report(window_key="24h", path=path, now=now)
    month = founder_analytics.build_report(window_key="30d", path=path, now=now)
    assert day["audience"]["dau"] == month["audience"]["dau"] == 1
    assert day["audience"]["mau"] == month["audience"]["mau"] == 1
    assert day["bot_filtered_sessions"] == month["bot_filtered_sessions"] == 1
    assert day["event_count"] == 1 and month["event_count"] == 2  # the event count is still cut to the asked window


def test_retention_uses_the_same_bot_rule_and_reports_a_failed_read(tmp_path, monkeypatch):
    now = 1_800_000_000.0
    path = tmp_path / "r.jsonl"
    rows = [
        {"event": "page_view", "ts": now - 60, "anon_id": "bot", "environment": "production", "props": {"route": "/"}},
        {"event": "page_view", "ts": now - 60, "anon_id": "p", "environment": "production", "props": {"route": "/my-team/:id"}},
    ]
    path.write_text("\n".join(json.dumps(r) for r in rows), encoding="utf-8")
    assert la.retention_summary(path=path, now=now)["dau"] == 1
    monkeypatch.setattr(la, "load_analytics_supabase_config", lambda: la.AnalyticsSupabaseConfig(url="https://x.supabase.co", service_role_key="k"))
    monkeypatch.setattr(la, "_fetch_events_supabase_meta", lambda *a, **k: ([], False, False))
    out = la.retention_summary(now=now)
    assert out["available"] is False and "dau" not in out
