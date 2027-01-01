"""The Pro card promises only what has a gate: no League Pulse leaders tile exists in the product."""

from pathlib import Path

from modules import premium_benefits

ROOT = Path(__file__).resolve().parents[1]


def test_pro_card_has_no_league_pulse_leaders_promise():
    assert "league_pulse" not in {row["key"] for row in premium_benefits.premium_comparison()}
    assert "League Pulse leaders" not in {title for title, _ in premium_benefits.PREMIUM_INCLUDED_NOW}
    assert not any("Pulse" in line for line in premium_benefits.mobile_premium_benefit_lines())


def test_legal_text_and_both_bundles_make_no_league_pulse_promise():
    for bundle in ("mobile/src/data/legalContent.json", "web-next/src/data/legalContent.json"):
        assert "League Pulse leaders" not in (ROOT / bundle).read_text()
    for client in ("mobile/src/lib/premiumComparison.ts", "web-next/src/lib/premiumComparison.ts"):
        assert "league_pulse" not in (ROOT / client).read_text()
