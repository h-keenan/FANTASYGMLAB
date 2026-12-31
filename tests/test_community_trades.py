"""modules.community_trades — the anonymized Community Trade Feed projection.

Mocks requests (the service-role Supabase I/O boundary), matching the
mocking convention used across tests/test_trade_outcome_results.py and
tests/test_push_triggers.py. build_community_feed_items is pure (no I/O) and
is exercised directly with plain dicts, same as
trade_outcome_results.compute_trade_result.
"""

from __future__ import annotations

from unittest.mock import Mock, patch

from modules import community_trades as ct


def _config() -> ct.CommunityFeedConfig:
    return ct.CommunityFeedConfig(url="https://example.supabase.co", service_role_key="service-role-key")


# Our own player directory (id -> Sleeper-shaped entry): the only source of the names and positions the feed shows.
DIRECTORY = {
    "100": {"full_name": "Dex Sender", "position": "WR"},
    "200": {"first_name": "Rory", "last_name": "Receiver", "position": "RB"},
}


def _ready_row(
    *,
    outcome_id: str = "outcome-1",
    user_id: str = "user-1",
    verdict: str = "worked_out",
    confidence: str = "high",
    avg_per_week: float = 6.0,
    net_delta_pct: float = 20.0,
    occurred_at: str = "2026-09-01T00:00:00Z",
    partner_team_name: str = "The Gridiron Gurus",
) -> dict:
    return {
        "id": outcome_id,
        "user_id": user_id,
        "league_id": "league-123",
        "partner_team_name": partner_team_name,
        "trade_summary": {
            "partner_team_name": partner_team_name,
            "send": [{"name": "Sender Guy", "position": "WR", "player_id": "100", "value_score": 70}],
            "receive": [{"name": "Receiver Guy", "position": "RB", "player_id": "200", "value_score": 90}],
        },
        "outcome_recorded_at": occurred_at,
        "shared_at": "2026-08-01T00:00:00Z",
        "result_summary": {
            "status": "ready",
            "verdict": verdict,
            "verdict_label": "This trade has worked out" if verdict == "worked_out" else "This trade hasn't paid off yet",
            "confidence": confidence,
            "production": {"net_points_ppr": 30, "avg_net_per_week": avg_per_week, "weeks_counted": 5},
            "value": {"sent_delta_pct": -4, "received_delta_pct": 16, "net_delta_pct": net_delta_pct},
        },
        "result_computed_at": "2026-09-05T00:00:00Z",
    }


# --- config -------------------------------------------------------------


def test_load_community_feed_config_reads_expected_env_vars():
    config = ct.load_community_feed_config(
        environ={"SUPABASE_URL": "https://x.supabase.co", "SUPABASE_SERVICE_ROLE_KEY": "srk"}
    )
    assert config.configured
    assert config.url == "https://x.supabase.co"


def test_load_community_feed_config_not_configured_without_service_role_key():
    config = ct.load_community_feed_config(environ={"SUPABASE_URL": "https://x.supabase.co"})
    assert not config.configured


# --- fetch (service-role I/O) --------------------------------------------


def test_fetch_interesting_trade_outcomes_queries_high_confidence_verdicts():
    response = Mock(status_code=200)
    response.json.return_value = [_ready_row()]
    with patch("requests.get", return_value=response) as mock_get:
        rows = ct.fetch_interesting_trade_outcomes(_config())
    assert len(rows) == 1
    params = mock_get.call_args.kwargs["params"]
    assert params["outcome"] == "eq.yes"
    assert params["result_summary->>confidence"] == "eq.high"
    assert params["result_summary->>verdict"] == "in.(worked_out,didnt_pan_out)"


def test_fetch_interesting_trade_outcomes_returns_empty_when_not_configured():
    with patch("requests.get") as mock_get:
        rows = ct.fetch_interesting_trade_outcomes(ct.CommunityFeedConfig())
    assert rows == []
    mock_get.assert_not_called()


def test_fetch_interesting_trade_outcomes_fails_soft_on_error_status():
    response = Mock(status_code=500)
    with patch("requests.get", return_value=response):
        rows = ct.fetch_interesting_trade_outcomes(_config())
    assert rows == []


def test_fetch_opted_out_user_ids_reads_community_trades_opt_out_key():
    response = Mock(status_code=200)
    response.json.return_value = [
        {"user_id": "u1", "settings": {"community_trades_opt_out": True}},
        {"user_id": "u2", "settings": {"community_trades_opt_out": False}},
        {"user_id": "u3", "settings": {}},
    ]
    with patch("requests.get", return_value=response):
        opted_out = ct.fetch_opted_out_user_ids(_config())
    assert opted_out == {"u1"}


def test_fetch_opted_out_user_ids_returns_empty_set_on_error():
    response = Mock(status_code=404)
    with patch("requests.get", return_value=response):
        opted_out = ct.fetch_opted_out_user_ids(_config())
    assert opted_out == set()


def test_fetch_reaction_rows_queries_outcome_ids_in_filter():
    response = Mock(status_code=200)
    response.json.return_value = [{"outcome_id": "outcome-1", "user_id": "u1", "emoji": "\U0001f525"}]
    with patch("requests.get", return_value=response) as mock_get:
        rows = ct.fetch_reaction_rows(_config(), ["outcome-1", "outcome-2"])
    assert len(rows) == 1
    params = mock_get.call_args.kwargs["params"]
    assert params["outcome_id"] == "in.(outcome-1,outcome-2)"


def test_fetch_reaction_rows_returns_empty_without_ids():
    with patch("requests.get") as mock_get:
        rows = ct.fetch_reaction_rows(_config(), [])
    assert rows == []
    mock_get.assert_not_called()


# --- build_community_feed_items (pure) ------------------------------------


def test_build_community_feed_items_anonymizes_and_never_leaks_identity():
    rows = [_ready_row()]
    items = ct.build_community_feed_items(rows, players_lookup=DIRECTORY)
    assert len(items) == 1
    item = items[0]
    # Never present anywhere in the anonymized output:
    serialized_keys = set(item.keys())
    assert "user_id" not in serialized_keys
    assert "league_id" not in serialized_keys
    assert "partner_team_name" not in serialized_keys
    # Player content (public NFL-player facts) still comes through:
    assert item["send"][0]["name"] == "Dex Sender"
    assert item["receive"][0]["name"] == "Rory Receiver"
    assert item["verdict"] == "worked_out"


def test_build_community_feed_items_excludes_opted_out_users():
    rows = [_ready_row(outcome_id="a", user_id="opted-out-user"), _ready_row(outcome_id="b", user_id="visible-user")]
    items = ct.build_community_feed_items(rows, opted_out_user_ids={"opted-out-user"}, players_lookup=DIRECTORY)
    assert [item["id"] for item in items] == ["b"]


def test_build_community_feed_items_excludes_non_high_confidence_or_mixed_verdicts():
    rows = [
        _ready_row(outcome_id="low-confidence", confidence="medium"),
        _ready_row(outcome_id="mixed-verdict", verdict="mixed"),
        _ready_row(outcome_id="neutral-verdict", verdict="neutral"),
        _ready_row(outcome_id="kept"),
    ]
    items = ct.build_community_feed_items(rows, players_lookup=DIRECTORY)
    assert [item["id"] for item in items] == ["kept"]


def test_build_community_feed_items_sorts_by_magnitude_then_recency():
    small_edge = _ready_row(outcome_id="small", avg_per_week=1.0, net_delta_pct=5.0, occurred_at="2026-09-10T00:00:00Z")
    big_edge = _ready_row(outcome_id="big", avg_per_week=9.0, net_delta_pct=5.0, occurred_at="2026-09-01T00:00:00Z")
    items = ct.build_community_feed_items([small_edge, big_edge], players_lookup=DIRECTORY)
    assert [item["id"] for item in items] == ["big", "small"]


def test_build_community_feed_items_recency_tiebreaks_equal_magnitude():
    older = _ready_row(outcome_id="older", avg_per_week=5.0, net_delta_pct=5.0, occurred_at="2026-09-01T00:00:00Z")
    newer = _ready_row(outcome_id="newer", avg_per_week=5.0, net_delta_pct=5.0, occurred_at="2026-09-10T00:00:00Z")
    items = ct.build_community_feed_items([older, newer], players_lookup=DIRECTORY)
    assert [item["id"] for item in items] == ["newer", "older"]


def test_build_community_feed_items_respects_limit():
    rows = [_ready_row(outcome_id=f"outcome-{i}") for i in range(5)]
    items = ct.build_community_feed_items(rows, limit=2, players_lookup=DIRECTORY)
    assert len(items) == 2


def test_build_community_feed_items_folds_in_reaction_counts_and_viewer_reactions():
    rows = [_ready_row(outcome_id="outcome-1")]
    reaction_rows = [
        {"outcome_id": "outcome-1", "user_id": "viewer", "emoji": "\U0001f525"},
        {"outcome_id": "outcome-1", "user_id": "someone-else", "emoji": "\U0001f525"},
        {"outcome_id": "outcome-1", "user_id": "someone-else", "emoji": "\U0001f480"},
    ]
    items = ct.build_community_feed_items(rows, reaction_rows=reaction_rows, viewer_user_id="viewer", players_lookup=DIRECTORY)
    item = items[0]
    assert item["reactions"] == {"\U0001f525": 2, "\U0001f480": 1}
    assert item["my_reactions"] == ["\U0001f525"]


def test_build_community_feed_items_ignores_reactions_with_unknown_emoji():
    rows = [_ready_row(outcome_id="outcome-1")]
    reaction_rows = [{"outcome_id": "outcome-1", "user_id": "u1", "emoji": "not-a-real-emoji"}]
    items = ct.build_community_feed_items(rows, reaction_rows=reaction_rows, players_lookup=DIRECTORY)
    assert items[0]["reactions"] == {}


def test_build_community_feed_items_skips_rows_missing_id():
    rows = [{**_ready_row(), "id": ""}]
    items = ct.build_community_feed_items(rows, players_lookup=DIRECTORY)
    assert items == []


def _row_with_assets(send, receive, **kwargs):
    row = _ready_row(**kwargs)
    row["trade_summary"]["send"] = send
    row["trade_summary"]["receive"] = receive
    return row


def test_feed_names_players_from_the_directory_never_from_the_text_the_sharer_sent():
    row = _row_with_assets(
        [{"name": "visit example.test", "position": "ZZZ", "player_id": "100", "value_score": 70}],
        [{"name": "also example.test", "position": "QQ", "player_id": "200"}],
    )
    item = ct.build_community_feed_items([row], players_lookup=DIRECTORY)[0]
    assert [(a["name"], a["position"]) for a in item["send"]] == [("Dex Sender", "WR")]
    assert [(a["name"], a["position"]) for a in item["receive"]] == [("Rory Receiver", "RB")]
    assert "example.test" not in str(item)


def test_feed_drops_an_asset_whose_id_is_unknown_and_a_trade_whose_side_ends_up_empty():
    kept = _row_with_assets(
        [{"name": "Dex Sender", "player_id": "100"}],
        [{"name": "Rory Receiver", "player_id": "200"}, {"name": "Nobody Real", "player_id": "999"}],
        outcome_id="kept",
    )
    empty_side = _row_with_assets(
        [{"name": "Dex Sender", "player_id": "100"}],
        [{"name": "Nobody Real", "player_id": "999"}, {"name": "No id at all"}],
        outcome_id="empty-side",
    )
    items = ct.build_community_feed_items([kept, empty_side], players_lookup=DIRECTORY)
    assert [item["id"] for item in items] == ["kept"]
    assert [a["name"] for a in items[0]["receive"]] == ["Rory Receiver"]


def test_feed_keeps_a_draft_pick_only_in_the_exact_label_our_code_writes():
    row = _row_with_assets(
        [
            {"name": "2027 Round 2", "position": "WR"},
            {"name": "2027 Round 1 (Gridiron Gurus)", "value_score": 12},
            {"name": "2027 Round 1 plus visit example.test"},
            {"name": "Round 3"},
            {"name": "2027 Round 0"},
            {"name": "2027 Round 2 (a) visit example.test"},
        ],
        [{"name": "x", "player_id": "200"}],
    )
    item = ct.build_community_feed_items([row], players_lookup=DIRECTORY)[0]
    # The owner's team name in brackets is another manager's free text: never shown, the label is rebuilt from the year and round.
    assert item["send"] == [
        {"name": "2027 Round 2", "position": "PICK"},
        {"name": "2027 Round 1", "position": "PICK", "value_score": 12.0},
    ]


def test_feed_ignores_a_value_score_outside_our_range_and_an_id_with_a_bad_shape():
    row = _row_with_assets(
        [{"player_id": "100", "value_score": 10**9}, {"player_id": "1 00; drop", "name": "Dex Sender"}],
        [{"player_id": "200", "value_score": float("nan")}],
    )
    item = ct.build_community_feed_items([row], players_lookup=DIRECTORY)[0]
    assert item["send"] == [{"name": "Dex Sender", "position": "WR", "player_id": "100"}]
    assert item["receive"] == [{"name": "Rory Receiver", "position": "RB", "player_id": "200"}]


def test_clean_player_id_and_value_score():
    assert ct.clean_player_id(" 4046 ") == "4046"
    assert ct.clean_player_id("KC") == "KC"
    assert ct.clean_player_id("a b") == ""
    assert ct.clean_player_id("x" * 33) == ""
    assert ct.clean_value_score(True) is None
    assert ct.clean_value_score(-1) is None
    assert ct.clean_value_score(987.5) == 987.5


def test_a_pick_from_a_team_with_brackets_in_its_name_is_kept_without_the_name():
    shown = community_trades._anonymized_assets([{"name": "2027 Round 2 (The (Other) Guys)", "position": "PICK"}], {})
    assert shown == [{"name": "2027 Round 2", "position": "PICK"}]
