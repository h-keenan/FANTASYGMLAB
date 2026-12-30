"""The Hold verdict's value bar must see the same cards the endpoint serves (record -> stamp -> card -> to_dict -> verdict)."""

from __future__ import annotations

import random

import pandas as pd
import pytest

from modules import trade_hub_engine as engine

MARKET = pd.DataFrame(
    {
        "player_id": ["vet", "young", "wr1", "wr2", "qb"],
        "fantasycalc_value": [3000, 2500, 2000, 2100, 4000],
    }
)


def _player(pid):
    return {"asset_type": "player", "player_id": pid, "label": pid}


def _pick(label="2027 R1"):
    return {"asset_type": "pick", "label": label}


def _served(send, receive, *, gain=0, ratio=0.0, conf="Medium"):
    """A record through the real stamp and card path, as the endpoint builds it."""

    record = {
        "partner_team_name": "Partner",
        "trade_gain": gain,
        "trade_confidence_label": conf,
        "user_edge_ratio": ratio,
        "my_score": 1000,
        "their_score": 1000 + gain,
        "send_assets": send,
        "receive_assets": receive,
    }
    stamped = engine.stamp_market_edge([record], MARKET)[0]
    return engine.project_trade_idea_card(stamped).to_dict()


def _hold(cards, **kw):
    return engine.build_hold_verdict(cards, require_value_fields=True, **kw)


def test_served_card_carries_the_value_bar_inputs():
    card = _served([_player("wr1")], [_player("wr2")], ratio=0.02)
    assert card["market_edge"] == 100 and card["partner_loss_ratio"] == 0.02 and card["market_edge_complete"] is True
    with_pick = _served([_player("vet")], [_pick()])
    assert with_pick["market_edge"] == -3000 and with_pick["market_edge_complete"] is False
    pick_only = _served([_pick("a")], [_pick("b")])
    assert pick_only["market_edge"] is None and pick_only["market_edge_complete"] is False
    assert "market_edge_complete" in _served([_player("unknown")], [_player("wr1")])


def test_complete_read_keeps_the_market_rule():
    assert _hold([_served([_player("qb")], [_player("wr1")], ratio=0.02, gain=900, conf="High")])["reason"] == "no_market_edge"
    assert _hold([_served([_player("wr1")], [_player("wr2")], ratio=0.01, gain=50, conf="Low")]) is None
    assert _hold([_served([_player("wr1")], [_player("wr2")], ratio=0.2)])["reason"] == "no_market_edge"


def test_rebuilder_with_fair_veteran_for_pick_ideas_is_not_told_to_hold():
    cards = [_served([_player("vet")], [_pick("2027 R1")], gain=150, ratio=0.01), _served([_player("qb")], [_pick("2027 R1"), _pick("2028 R1")], gain=300, ratio=0.02)]
    assert _hold(cards, strategy="rebuild") is None


def test_the_same_ideas_at_a_real_loss_do_hold_and_the_sentence_is_true():
    cards = [_served([_player("vet")], [_pick("2027 R3")], gain=-800, ratio=0.01)]
    hold = _hold(cards, strategy="rebuild")
    assert hold["reason"] == "no_market_edge"
    text = " ".join(w["text"] for w in hold["why"])
    assert "once picks are counted" in text and "market value" not in text


def test_hold_sentence_claims_market_value_only_for_whole_market_reads():
    hold = _hold([_served([_player("qb")], [_player("wr1")], ratio=0.02)])
    assert "on market value" in " ".join(w["text"] for w in hold["why"])


def test_contender_paying_a_big_pick_for_a_small_upgrade_does_not_clear_on_the_ignored_pick():
    card = _served([_pick("2027 R1"), _pick("2028 R1")], [_player("wr2")], gain=-1200, ratio=0.0)
    assert card["market_edge"] == 2100 and card["market_edge_complete"] is False  # looks like a big win only because the picks cost nothing
    assert _hold([card], strategy="contender", power_rank=1, team_count=12)["reason"] == "no_market_edge"


def test_value_bar_does_not_hold_a_fair_acceptable_idea_the_old_bar_would_reject():
    assert _hold([_served([_player("wr1")], [_player("wr2")], ratio=0.01, gain=50, conf="Low")]) is None


def test_served_path_refuses_a_card_without_the_value_fields():
    with pytest.raises(ValueError):
        engine.build_hold_verdict([{"trade_gain": 500, "confidence_label": "High"}], require_value_fields=True)


def test_kill_switch_restores_the_old_bar(monkeypatch):
    monkeypatch.setenv(engine.HOLD_VALUE_EDGE_ENV_KEY, "0")
    assert _hold([_served([_player("qb")], [_player("wr1")], ratio=0.02, gain=500, conf="Medium")], strategy="retool") is None


def _previous_commit_rule(card):
    """The rule of the previous commit for a board with a market read: partner loss, then market_edge (None = no loss)."""

    loss = card["partner_loss_ratio"]
    edge = card["market_edge"]
    return (loss is None or loss <= engine.HOLD_MAX_PARTNER_LOSS) and (edge is None or edge >= engine.HOLD_MIN_MARKET_EDGE)


def test_players_only_boards_give_exactly_the_previous_verdicts():
    rng = random.Random(11)
    for _ in range(2000):
        cards = []
        for _ in range(rng.randint(1, 8)):
            edge = int(rng.gauss(0, 500))
            cards.append({
                "trade_gain": int(rng.gauss(250, 250)), "confidence_label": rng.choice(["High", "Medium", "Low"]), "impact_tag": "",
                "market_edge": edge, "market_edge_complete": True, "partner_loss_ratio": max(0.0, rng.gauss(0.03, 0.03)),
            })
        expected_hold = not any(_previous_commit_rule(c) for c in cards)
        assert (_hold(cards, strategy="retool") is not None) is expected_hold
