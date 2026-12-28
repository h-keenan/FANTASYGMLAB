"""Pure fantasy scoring engine: raw weekly stats + a league's scoring settings
-> points with a per-category breakdown.

Why a new module rather than extending an existing one (checked 2026-12-27):
* ``modules/idp_scoring.py`` scores individual defenders only, in floats, with no
  breakdown. This engine REUSES its field tables (``SCORED_ROW_FIELDS``,
  ``THRESHOLD_BONUSES``) so defender settings stay defined in one place, and a
  test pins that both give the same totals.
* ``modules/live_stat_lines.py`` / ``desk_live_feed.py`` only describe stat
  deltas for live events (and read Sleeper); they score nothing.
* The Sim (``game_scoring.py``) draws random points; there are no stat lines.
* Platform league points today come from Sleeper's own matchup totals, so no
  engine over raw stats exists. Nothing here imports Sleeper.

Settings use the same key names the app already stores for leagues
(``pass_yd``, ``rec``, ``bonus_rec_te`` ...), so imported league settings and
hosted-league settings share one shape. Stats use the same names.

ROUNDING RULES (exact, documented, tested)
1. Settings and stats are converted with ``Decimal(str(x))`` so 0.04 is exactly
   0.04, never a binary float.
2. Every category's points are ``stat * points_per_unit``, kept EXACT (no
   rounding) in the breakdown.
3. A player's total is the exact sum of the categories, rounded ONCE to two
   decimals with ROUND_HALF_UP (0.005 rounds to 0.01; negatives round away
   from zero, so -0.005 -> -0.01).
4. Threshold bonuses (300-yard game etc.) test the raw stat, ``>=`` threshold.
5. Nothing is rounded between categories, so category order never matters.

Not scored (reported, never silently dropped): any setting key this engine does
not know is returned in ``ScoreResult.unsupported_settings``.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from decimal import ROUND_HALF_UP, Decimal
from typing import Any, Dict, List, Mapping

from modules import idp_scoring

CENT = Decimal("0.01")
ZERO = Decimal("0")

# Plain per-unit stats: setting key == stat key.
PER_UNIT_KEYS: tuple[str, ...] = (
    "pass_att", "pass_cmp", "pass_inc", "pass_yd", "pass_td", "pass_int", "pass_2pt", "pass_sack", "pass_fd",
    "rush_att", "rush_yd", "rush_td", "rush_2pt", "rush_fd",
    "rec", "rec_tgt", "rec_yd", "rec_td", "rec_2pt", "rec_fd",
    "fum", "fum_lost", "fum_rec_td", "st_td",
    # kickers (distance buckets are inclusive yard ranges; 60p = 60 and over)
    "fgm_0_19", "fgm_20_29", "fgm_30_39", "fgm_40_49", "fgm_50_59", "fgm_60p",
    "fgmiss_0_19", "fgmiss_20_29", "fgmiss_30_39", "fgmiss_40_49", "fgmiss_50_59", "fgmiss_60p",
    "xpm", "xpmiss",
    # team defense / special teams
    "sack", "int", "ff", "fum_rec", "def_td", "def_st_td", "safe", "blk_kick", "def_2pt",
)
# Whole-game threshold bonuses: setting -> (stat, minimum). Awarded once.
THRESHOLD_KEYS: Dict[str, tuple[str, Decimal]] = {
    "bonus_pass_yd_300": ("pass_yd", Decimal(300)),
    "bonus_pass_yd_400": ("pass_yd", Decimal(400)),
    "bonus_rush_yd_100": ("rush_yd", Decimal(100)),
    "bonus_rush_yd_200": ("rush_yd", Decimal(200)),
    "bonus_rec_yd_100": ("rec_yd", Decimal(100)),
    "bonus_rec_yd_200": ("rec_yd", Decimal(200)),
}
# Points-allowed tiers, inclusive bounds on the raw points allowed.
PTS_ALLOWED_TIERS: Dict[str, tuple[int, int | None]] = {
    "pts_allow_0": (0, 0),
    "pts_allow_1_6": (1, 6),
    "pts_allow_7_13": (7, 13),
    "pts_allow_14_20": (14, 20),
    "pts_allow_21_27": (21, 27),
    "pts_allow_28_34": (28, 34),
    "pts_allow_35p": (35, None),
}
# Per-reception bonus for tight ends only (tight end premium), on top of ``rec``.
TE_PREMIUM_KEY = "bonus_rec_te"

IDP_KEYS = frozenset(idp_scoring.SCORED_ROW_FIELDS) | frozenset(idp_scoring.THRESHOLD_BONUSES)
KNOWN_SETTING_KEYS = (
    frozenset(PER_UNIT_KEYS) | frozenset(THRESHOLD_KEYS) | frozenset(PTS_ALLOWED_TIERS) | {TE_PREMIUM_KEY} | IDP_KEYS
)


def dec(value: Any) -> Decimal:
    """Exact decimal for a number or numeric string; None/blank/NaN -> 0."""

    if value is None or isinstance(value, bool):
        return ZERO
    if isinstance(value, Decimal):
        return value
    try:
        out = Decimal(str(value).strip() or "0")
    except Exception:  # noqa: BLE001 - non-numeric text counts as no stat
        return ZERO
    return out if out.is_finite() else ZERO


def round_points(value: Decimal) -> Decimal:
    """The one rounding step: two decimals, half away from zero."""

    return value.quantize(CENT, rounding=ROUND_HALF_UP)


@dataclass(frozen=True)
class CategoryPoints:
    key: str
    stat: Decimal
    per_unit: Decimal
    points: Decimal  # exact, unrounded


@dataclass(frozen=True)
class ScoreResult:
    total: Decimal  # rounded once, two decimals
    exact_total: Decimal
    categories: Mapping[str, CategoryPoints] = field(default_factory=dict)
    unsupported_settings: tuple[str, ...] = ()

    def breakdown(self) -> Dict[str, str]:
        """``{category: exact points as text}`` for display and diffing."""

        return {k: format(c.points.normalize(), "f") if c.points else "0" for k, c in self.categories.items()}


def normalize_settings(settings: Mapping[str, Any] | None) -> Dict[str, Decimal]:
    """Non-zero numeric settings as exact decimals."""

    out: Dict[str, Decimal] = {}
    for key, value in (settings or {}).items():
        if isinstance(value, (dict, list, tuple, set)):
            continue
        number = dec(value)
        if number != 0:
            out[str(key)] = number
    return out


def _stat(stats: Mapping[str, Any], key: str) -> Decimal:
    return dec(stats.get(key))


def score_stats(
    stats: Mapping[str, Any],
    settings: Mapping[str, Any] | None,
    *,
    position: str | None = None,
    points_allowed: int | None = None,
) -> ScoreResult:
    """Score one stat line.

    ``stats`` uses the canonical keys above (and the ``idp_*`` row fields for
    defenders). ``position`` only matters for tight end premium. For a team
    defense pass ``points_allowed`` (raw points the opposing offence scored per
    the schedule); the matching tier is then applied. A tier is only applied
    when ``points_allowed`` is known: unknown is never treated as a shutout.
    """

    weights = normalize_settings(settings)
    cats: Dict[str, CategoryPoints] = {}

    def add(key: str, stat: Decimal, per_unit: Decimal) -> None:
        if per_unit == 0 or stat == 0:
            return
        cats[key] = CategoryPoints(key, stat, per_unit, stat * per_unit)

    for key in PER_UNIT_KEYS:
        if key in weights:
            add(key, _stat(stats, key), weights[key])
    if "pass_inc" in weights and "pass_inc" not in stats:
        # Incompletions derive from attempts and completions when not given.
        add("pass_inc", max(_stat(stats, "pass_att") - _stat(stats, "pass_cmp"), ZERO), weights["pass_inc"])
    if TE_PREMIUM_KEY in weights and str(position or "").upper() == "TE":
        add(TE_PREMIUM_KEY, _stat(stats, "rec"), weights[TE_PREMIUM_KEY])
    for key, (stat_key, minimum) in THRESHOLD_KEYS.items():
        if key in weights and _stat(stats, stat_key) >= minimum:
            add(key, Decimal(1), weights[key])
    if points_allowed is not None:
        for key, (low, high) in PTS_ALLOWED_TIERS.items():
            if key in weights and points_allowed >= low and (high is None or points_allowed <= high):
                # A tier is a flat award for the game (may be negative); it is
                # recorded with stat = points allowed for the audit trail.
                cats[key] = CategoryPoints(key, Decimal(points_allowed), weights[key], weights[key])
    for key in idp_scoring.SCORED_ROW_FIELDS:
        if key in weights:
            add(key, _stat(stats, key), weights[key])
    for key, (field_name, minimum) in idp_scoring.THRESHOLD_BONUSES.items():
        if key in weights and _stat(stats, field_name) >= dec(minimum):
            add(key, Decimal(1), weights[key])

    exact = sum((c.points for c in cats.values()), ZERO)
    unsupported = tuple(sorted(k for k in weights if k not in KNOWN_SETTING_KEYS and not _ignorable(k)))
    return ScoreResult(round_points(exact), exact, dict(sorted(cats.items())), unsupported)


def _ignorable(key: str) -> bool:
    """Settings that are not scoring (none today; hook for metadata keys)."""

    return key.startswith("_")


# Presets (Sleeper-compatible values). Hosted leagues freeze one at league start.
STANDARD: Dict[str, Any] = {
    "pass_yd": "0.04", "pass_td": 4, "pass_int": -2, "pass_2pt": 2,
    "rush_yd": "0.1", "rush_td": 6, "rush_2pt": 2,
    "rec_yd": "0.1", "rec_td": 6, "rec_2pt": 2,
    "fum_lost": -2, "st_td": 6, "fum_rec_td": 6,
}
HALF_PPR: Dict[str, Any] = {**STANDARD, "rec": "0.5"}
PPR: Dict[str, Any] = {**STANDARD, "rec": 1}
TE_PREMIUM_PPR: Dict[str, Any] = {**PPR, TE_PREMIUM_KEY: "0.5"}
KICKER_AND_DEFENSE: Dict[str, Any] = {
    "fgm_0_19": 3, "fgm_20_29": 3, "fgm_30_39": 3, "fgm_40_49": 4, "fgm_50_59": 5, "fgm_60p": 5,
    "fgmiss_0_19": -2, "fgmiss_20_29": -2, "fgmiss_30_39": -1, "xpm": 1, "xpmiss": -1,
    "sack": 1, "int": 2, "fum_rec": 2, "def_td": 6, "def_st_td": 6, "safe": 2, "blk_kick": 2,
    "pts_allow_0": 10, "pts_allow_1_6": 7, "pts_allow_7_13": 4, "pts_allow_14_20": 1,
    "pts_allow_21_27": 0, "pts_allow_28_34": -1, "pts_allow_35p": -4,
}
