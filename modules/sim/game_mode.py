"""League mode: the one place that says how a redraft game differs from a
dynasty one.

Everything that depends on "what is a player worth" or "what does an AI manager
want" asks the ``ModePolicy`` of the game's mode instead of hard-coding it, so
dynasty can be added later by filling in one more policy (and flipping
``available``) rather than hunting through the draft, trade and waiver code.

* ``redraft`` (the only playable mode today): a player is worth what he scores
  this season. Trade worth uses the settings-aware one-season ``value`` (so
  superflex, TE premium and roster shape all matter), ignores age, and every AI
  manager leans win-now; personas keep their taste, not their dynasty horizon.
* ``dynasty`` (playable, Phase 1): worth blends the long-horizon value (the
  dynasty market value bent by a position age curve, ``aging.horizon_value``)
  with this season's production by each manager's own horizon, and the manager's
  persona is its stance: rebuilders pay up for youth and draft picks, contenders
  sell them. Draft picks are tradable assets, the season runs up to
  ``seasons`` years with an offseason (aging, retirements, a rookie draft in
  standings order) between them.

``rules`` is the version of the valuation rules a save was created under.
Saves made before modes existed carry ``rules == 1`` and keep the original
market-and-age valuation, so shipping this never changes an in-flight game.
"""

from __future__ import annotations

from dataclasses import dataclass, field, replace
from typing import Mapping

MODES = ("redraft", "dynasty")
DEFAULT_MODE = "redraft"
RULES_VERSION = 2  # 1 = pre-mode saves (market + age valuation)


@dataclass(frozen=True)
class ModePolicy:
    mode: str
    label: str
    available: bool
    vorp_weight: float  # draft value: share from value-over-replacement (rest: market)
    season_valuation: bool  # trade/waiver worth from this season's value, ignoring age
    horizon_floor: float  # AI managers never weigh "now" below this
    dynasty: bool = False  # age curves, tradable picks, multi-season
    max_trade_side: int = 3  # assets (players + picks) per side of a trade
    draft_age_mult: float = 1.0  # scales the persona age preference in drafts
    pick_slope: float = 0.8  # how far a manager's horizon moves its pick value
    pitches: Mapping[str, str] = field(default_factory=dict)  # persona id -> offer pitch
    blurbs: Mapping[str, str] = field(default_factory=dict)  # persona id -> setup blurb

    def horizon(self, base: float) -> float:
        return max(self.horizon_floor, min(1.0, base))

    def to_dict(self) -> dict[str, object]:
        return {"id": self.mode, "label": self.label, "available": self.available}


_REDRAFT_PITCH = {
    "contender": "wants proven production for the title run",
    "rebuilder": "is shopping depth for a starter",
    "value_shark": "thinks this is a fair swap",
    "youth_hoarder": "likes how this fits their lineup",
    "specialist": "is loading up at one position",
    "passive": "rarely deals, but likes this one",
    "chaos": "had a feeling about this one",
}
_REDRAFT_BLURB = {
    "contender": "Chases the best weekly lineup and pays up in value for proven production.",
    "rebuilder": "Trades depth and name value for starters, a little less win-now than the rest.",
    "value_shark": "Only accepts clear wins. Rarely overpays, rarely gets fleeced.",
    "youth_hoarder": "Trades on gut feel for upside; leans on young players but plays to win this year.",
    "specialist": "Overvalues one favorite position and builds around it.",
    "passive": "Rarely trades and sometimes forgets to update the lineup.",
    "chaos": "Unpredictable. Might fleece you, might hand you a gift.",
}

_DYNASTY_PITCH = {
    "contender": "wants proven production for the title run and will move picks for it",
    "rebuilder": "is selling vets for younger upside and picks",
    "value_shark": "thinks this is a fair swap",
    "youth_hoarder": "likes the youth and the picks in this one",
    "specialist": "is loading up at one position",
    "passive": "rarely deals, but likes this one",
    "chaos": "had a feeling about this one",
}
_DYNASTY_BLURB = {
    "contender": "Win-now. Pays up in youth and draft picks for proven weekly production.",
    "rebuilder": "Sells aging vets for young, high-upside players and picks.",
    "value_shark": "Only accepts clear wins. Rarely overpays, rarely gets fleeced.",
    "youth_hoarder": "Loves young players and picks; discounts anyone past 26 heavily.",
    "specialist": "Overvalues one position group and will not sell it cheap.",
    "passive": "Rarely trades, slow on the wire. Needs a very good offer.",
    "chaos": "Unpredictable. Might fleece you, might hand you a gift.",
}

POLICIES: dict[str, ModePolicy] = {
    "redraft": ModePolicy(
        "redraft", "Redraft", True, vorp_weight=0.85, season_valuation=True, horizon_floor=0.8,
        pitches=_REDRAFT_PITCH, blurbs=_REDRAFT_BLURB,
    ),
    "dynasty": ModePolicy(
        "dynasty", "Dynasty", True, vorp_weight=0.6, season_valuation=False, horizon_floor=0.0,
        dynasty=True, max_trade_side=4, draft_age_mult=2.0, pick_slope=0.8,
        pitches=_DYNASTY_PITCH, blurbs=_DYNASTY_BLURB,
    ),
}
# Saves created before modes existed (rules == 1).
LEGACY_POLICY = replace(POLICIES["redraft"], vorp_weight=0.75, season_valuation=False, horizon_floor=0.0,
                        pitches={}, blurbs={})
DYNASTY_VERSION = 3  # dynasty saves carry this in their settings ("dynasty_v"); 2 = rookie scouting profiles + development curves; 3 = league-anchored talent equilibrium (long dynasties)
MAX_SEASONS = 20  # the dynasty cap (was 5 until dynasty_v 3)
SEASON_CHOICES = (3, 4, 5, 10, 15, 20)
DEFAULT_SEASONS = 5
PICK_YEARS = 3  # rookie drafts of picks held at any time
ROOKIE_ROUNDS = (2, 3, 4, 5)
DEFAULT_ROOKIE_ROUNDS = 4


# oneseason_v 1: a one-season game's AI drafts take no taste for youth. This season's projection already says what a player is
# worth, so age is not a reason of its own. Dynasty keeps its age taste; saves from before it (oneseason_v 0) replay as they were.
ONESEASON_POLICY = replace(POLICIES["redraft"], draft_age_mult=0.0)


def policy_for(mode: str, rules: int = RULES_VERSION, oneseason: int = 0) -> ModePolicy:
    if rules < 2:
        return LEGACY_POLICY
    pol = POLICIES.get(mode, POLICIES[DEFAULT_MODE])
    if oneseason >= 1 and pol is POLICIES["redraft"]:
        return ONESEASON_POLICY
    return pol


def mode_options() -> list[dict[str, object]]:
    return [POLICIES[m].to_dict() for m in MODES]


__all__ = [
    "MODES", "DEFAULT_MODE", "RULES_VERSION", "ModePolicy", "POLICIES", "LEGACY_POLICY", "policy_for",
    "mode_options", "DYNASTY_VERSION", "MAX_SEASONS", "SEASON_CHOICES", "DEFAULT_SEASONS", "PICK_YEARS",
    "ROOKIE_ROUNDS", "DEFAULT_ROOKIE_ROUNDS",
]
