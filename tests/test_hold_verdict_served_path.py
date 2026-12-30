"""The Hold verdict's value bar must see the same cards the endpoint serves (record -> card -> to_dict -> verdict)."""

from __future__ import annotations

import pytest

from modules import trade_hub_engine as engine


def _record(*, edge=None, ratio=0.0, gain=500, conf="Medium"):
    record = {
        "partner_team_name": "Partner",
        "trade_gain": gain,
        "trade_confidence_label": conf,
        "user_edge_ratio": ratio,
        "my_score": 1000,
        "their_score": 1000 + gain,
        "send_assets": [{"asset_type": "player", "player_id": "s1", "label": "S"}],
        "receive_assets": [{"asset_type": "player", "player_id": "r1", "label": "R"}],
    }
    if edge is not None:
        record["market_edge"] = edge
    return record


def _served(record):
    return engine.project_trade_idea_card(record).to_dict()


def test_served_card_carries_the_value_bar_inputs():
    card = _served(_record(edge=-900, ratio=0.02))
    assert card["market_edge"] == -900
    assert card["partner_loss_ratio"] == 0.02
    # No market read is a present key with no value, never a missing key.
    no_read = _served(_record())
    assert "market_edge" in no_read and no_read["market_edge"] is None


def test_value_bar_runs_on_served_cards_and_holds_a_market_loss():
    cards = [_served(_record(edge=-900, ratio=0.02))]
    hold = engine.build_hold_verdict(cards, strategy="retool", require_value_fields=True)
    assert hold and hold["reason"] == "no_market_edge"


def test_value_bar_does_not_hold_a_fair_acceptable_idea_the_old_bar_would_reject():
    cards = [_served(_record(edge=100, ratio=0.01, gain=50, conf="Low"))]
    assert engine.build_hold_verdict(cards, strategy="retool", require_value_fields=True) is None


def test_lopsided_partner_loss_does_not_clear():
    cards = [_served(_record(edge=500, ratio=0.2))]
    assert engine.build_hold_verdict(cards, strategy="retool", require_value_fields=True)["reason"] == "no_market_edge"


def test_pick_only_idea_is_not_a_loss_when_the_board_has_a_market_read():
    pick_only = _served(
        {
            **_record(ratio=0.01, gain=50, conf="Low"),
            "send_assets": [{"asset_type": "pick", "label": "2027 R2"}],
            "receive_assets": [{"asset_type": "pick", "label": "2027 R1"}],
        }
    )
    assert pick_only["market_edge"] is None
    assert engine.build_hold_verdict([pick_only], strategy="retool", require_value_fields=True) is not None  # no read anywhere: old rule
    other = _served(_record(edge=-900, ratio=0.02))
    assert engine.build_hold_verdict([pick_only, other], strategy="retool", require_value_fields=True) is None


def test_served_path_refuses_a_card_without_the_value_fields():
    with pytest.raises(ValueError):
        engine.build_hold_verdict([{"trade_gain": 500, "confidence_label": "High"}], require_value_fields=True)


def test_kill_switch_restores_the_old_bar(monkeypatch):
    monkeypatch.setenv(engine.HOLD_VALUE_EDGE_ENV_KEY, "0")
    cards = [_served(_record(edge=-900, ratio=0.02, gain=500, conf="Medium"))]
    assert engine.build_hold_verdict(cards, strategy="retool", require_value_fields=True) is None
