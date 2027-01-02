"""Settings, frozen snapshot and constants for the interactive GM game.

Pure data: stdlib only (plus ``modules.sim.types``). A ``GameSnapshot`` is
everything a game needs, copied once at creation and never refreshed, so a save
replays identically after real values refresh.
"""

from __future__ import annotations

import math
import dataclasses
from dataclasses import dataclass, field
from typing import Any, Mapping

from modules.sim.game_mode import (
    DEFAULT_MODE,
    DEFAULT_ROOKIE_ROUNDS,
    DEFAULT_SEASONS,
    DYNASTY_VERSION,
    MODES,
    PICK_YEARS,
    POLICIES,
    ROOKIE_ROUNDS,
    RULES_VERSION,
    SEASON_CHOICES,
    ModePolicy,
    policy_for,
)
from modules.sim.types import FLEX_SLOTS, GAME_POSITIONS, GAME_STRICT_SLOTS, POSITIONS, STRICT_SLOTS, SimPick

GAME_ENGINE_VERSION = "game-1.2.0"
DIFFICULTIES = ("easy", "normal", "hard")
TEAM_COUNTS = (8, 10, 12, 14)  # even: every team plays every week
IMPORT_TEAM_COUNTS = (4, 6, 8, 10, 12, 14, 16)
TE_PREMIUMS = (0.0, 0.5, 1.0)
BENCH_RANGE = (4, 10)
IR_SLOT_RANGE = (0, 4)
TAXI_SLOT_RANGE = (0, 8)
DEFAULT_IR_SLOTS = 2
DEFAULT_TAXI_YEARS = 2  # rookies and second-year players (years of experience below this), Sleeper's usual rule
DEFAULT_TAXI_SLOTS_DYNASTY = 4
RESERVE_VERSION = 1
AI_VERSION = 1  # 1: AI managers plan depth around byes and injuries, use the wire proactively (new games only)
from modules.sim.game_names import NAMES_VERSION
VIEWS_KEPT = 2  # dynasty_v 3: season pools kept in memory behind the latest
KD_VERSION = 1  # 1 = kickers and defenses can be traded (user-initiated; 0 = a save from before: they never trade)
AGING_VERSION = 1  # 1 = position hazard curves x role/production retirement, flatter K/QB aging, older kicker rookies (new dynasties only; 0 = the original age-logistic retirement)
LIMIT_VERSION = 1  # 1 = a roster over the limit never blocks advancing, only acquiring players (0 = a save from before it: over the limit blocks Advance and Start season)
WORLD_VERSION = 1  # 1 = the simulated NFL world conserves usage: a backup QB sits unless the starter is out, a team's RB/WR/TE group cannot run far past its baseline, dynasty depth charts follow the players and rookies go where there is need (0 = a save from before it: none of that, replays exactly as it did)
ECON_VERSION = 1  # 1 = the league economy follows consensus value: AI managers will not sell below the market for a user deal, pick values follow the rookies they become, an injury discounts a player by the share of the season he misses (0 = a save from before it: none of that, replays exactly as it did)
STABILITY_VERSION = 4  # 4 = the 30-season soak fixes (docs/audits/2026-11-sim-longrun.md): a veteran's market carries a year's production change at the pool's own price elasticity (it flattened and deflated the top of the market), and a quarterback class's depth response may reach 1.2 x the 12th veteran (the QB12-32 depth thinned 15-20 percent); 3 = WR / TE persistence (a lighter pull to the typical starter for WR / TE, see aging.REVERSION_V3); 2 = late-career aging that holds the panel's year-over-year ratios (flatter knots from 25, a lighter pull to the typical starter) and a last-season carry fitted per position to the panel's persistence; 1 = long-run stability: season outcomes feed back into next year's projection, early-career growth in the age curves, a self-correcting rookie supply, AI-AI trades held to consensus value and without picks, a middle-tier supply controller that keeps depth from thinning (0 = a save from before it: none of that, replays exactly as it did)
VORP_VERSION = 1  # 1 = trades value a player by production over the league's starter line (not just the free-agent wire), so a backup QB in a one-QB league is no asset, and a counter asks for the smallest fair add (0 = a save from before it: replays exactly as it did)
POS_VERSION = 1  # 1 = a kicker / defense trades like any position: the AI values one by the upgrade over its own starter, resolves a second one by cutting the worse, its NEEDS tag and its valuation share one source, and a K/DEF can go on the trade block (0 = a save from before it: a team keeps just one, so a trade that gives it a second is refused)
ADVICE_VERSION = 1  # 1 = the draft hint / auto-pick weigh value (ADP), need against starting slots, positional scarcity and runs, byes and injury, and say why (0 = a save from before it: the hint_v 1 ADP-plus-need rule, replays exactly as it did)
INCUMBENT_VERSION = 1  # 1 = dynasty depth charts keep incumbents: a starter loses his job only to a clearly better challenger (the margin follows his last season and his age), and every depth change is recorded as a depth_chart event (0 = a save from before it: re-sorted purely by projection, replays exactly as it did)
ROOKIE_VERSION = 1  # 1 = dynasty rookie classes are sized like real ones: the scarcity controllers compare the league's level WITH the incoming class (like for like with the season-1 pool, which already holds its rookies) instead of the thinner pool the class is about to join, so a class stops arriving about three times too strong (0 = a save from before it: none of that, replays exactly as it did)
WIRE_VERSION = 1  # 1 = the AI places real waiver claims on the players it wants even when the user queued the same player, and every claim resolves in waiver-priority order (0 = a save from before it: the AI avoids the user's queued targets, so the user always wins)
NEED_VERSION = 1  # 1 = the Needs / Strength tags come from real roster holes (strict starting slots incl. superflex QB, no flex slots, shortfall against the league median after what the wire adds) instead of a fixed bottom tercile, and the trade AI's need and reasons read the same report (0 = a save from before it: bottom / top third per position, replays exactly as it did)
CAP_VERSION = 1  # 1 = auto-pick, the draft hint, the AI draft and the AI waiver planner share one position limit (game_caps.position_cap: starting slots + flex + backups) instead of the draft's own QB 3 / TE 3 / RB 9 / WR 9 (0 = a save from before it: the old per-module caps, replays exactly as it did)
WRAPPED_VERSION = 1  # 1 = the week records the data Season Wrapped / the Draft & Watch report read (weekly projection per rostered player, the user's bench points); records only, no decision changes (0 = a save from before it: nothing extra is stored)
WATCH_VERSION = 1  # 1 = a Draft & Watch game: after the draft the user's waivers and trades run on the chosen sliders and the lineup is always auto-set (0 = every other game, nothing changes)
WATCH_WAIVERS = ("hands_off", "balanced", "aggressive")
WATCH_TRADES = ("off", "light", "active")
DEFAULT_WATCH_WAIVERS = "balanced"
DEFAULT_WATCH_TRADES = "light"
COVER_VERSION = 1  # 1 = an AI team covers a starting slot its only player cannot fill (a kicker or defense on his bye, a lone QB / TE hurt) with a stand-in from the wire, and a defense is never injured, instead of starting an empty slot (0 = a save from before it: the slot stays empty, replays exactly as it did)
POSTURE_VERSION = 1  # 1 = an AI team's win-now / future posture follows its standing and playoff odds from week 5 (buy / sell / hold with hysteresis, event-sourced) instead of staying its persona's constant (0 = a save from before it: a fixed horizon all season, replays exactly as it did)
INJURY_VERSION = 1  # 1 = every new injury has a type (hamstring, ankle, concussion, ACL ...) sampled by position and severity, shown with the weeks out and kept in the player's injury history (0 = a save from before it: weeks only, replays exactly as it did)
DEFENSE_VERSION = 1  # 1 = every NFL defense has a per-position strength (vs QB/RB/WR/TE) that evolves season to season and scales a player's weekly expected points and projection by that week's opponent (0 = a save from before it: no opponent modeling, replays exactly as it did)
HINT_VERSION = 1  # 1 = the user's draft hint / auto-pick / rookie auto-draft, counters and recaps use public information only (ADP, need, byes, projections, shown grade), never the hidden value (0 = a save from before it: the hidden-value helpers replay exactly as they were)
AUTOSUB_VERSION = 1  # 1 = a starter who does not play is replaced by an eligible bench player who did, and his points count (0 = a save from before it, or a league that never turned it on: nothing is swapped, replays exactly as it did)
CREDIT_VERSION = 1  # 1 = the dynasty archive's top scorers count only the weeks a player was in YOUR lineup (the definition Wrapped uses), not the weeks he scored for another team or on your bench (0 = a save from before it: every game he played that season, replays exactly as it did)
FILL_VERSION = 1  # 1 = Auto-manage fills a starting slot it cannot fill from your roster (a lone kicker on a bye, a hurt TE) with the best free agent, by the rule AI teams use, and says so (0 = a save from before it, Daily, Ranked and friends leagues: the slot stays empty, replays exactly as it did)
STEADY_VERSION = 1  # 1 = an AI team's answer to the same offer does not flip from week to week for no reason: its trade noise is keyed to the season and the assets, not the week (0 = a save from before it: keyed to the week, replays exactly as it did)
STATUS_VERSION = 1  # 1 = a hurt player is listed Questionable or Doubtful before kickoff (a Questionable one may be a late scratch, settled only at kickoff), like a real game day (0 = a save from before it: every injury is known before the next kickoff, replays exactly as it did). Needs player-model-10
DTRADE_VERSION = 1  # 1 = picks of the draft being run, future picks and drafted players can be traded while a startup or rookie draft is under way, and AI teams make offers in it (0 = a save from before it, Daily, Ranked: the draft order is fixed, replays exactly as it did)
ONESEASON_VERSION = 1  # 1 = a one-season (redraft) game's AI drafts ignore age: this season's projection already says what a player is worth (0 = a save from before it: the persona age taste, replays exactly as it did)
BLOCK_VERSION = 2  # 1 = the trade block: user block, AI blocks, block-aware offers (0 = a save from before it: nothing changes); 2 = an asset leaving the team leaves the block for good
TIEBREAKERS = ("points_for", "head_to_head")  # standings/seed tiebreak after win pct
DEFAULT_TIEBREAKER = "points_for"
LEGACY_TIEBREAKER = "head_to_head"  # saves from before the setting existed
DEFAULT_BENCH = 8
DEFAULT_TEAMS = 12
DEFAULT_SCORING = "half"
START_FRESH = "fresh"
START_LEAGUE = "league"
START_KINDS = (START_FRESH, START_LEAGUE)
# Where a league-import game begins. "preseason" (the default, never serialized) is week 1 on the league's current rosters;
# "current" starts at the real league's current NFL week with its real records, lineups and played weeks (start_week >= 2).
START_POINT_PRESEASON = "preseason"
START_POINT_CURRENT = "current"
START_POINTS = (START_POINT_PRESEASON, START_POINT_CURRENT)
MIN_START_WEEK = 2
SINGLETON_POSITIONS = ("K", "DEF")  # one per roster, drafted late, never traded
NON_TRADABLE = SINGLETON_POSITIONS
DRAFT_SPARE_SPOTS = 2  # roster spots the draft leaves open for the wire
SCORING_NAMES = ("ppr", "half", "std")
DEFAULT_SLOTS = ("QB", "RB", "RB", "WR", "WR", "TE", "FLEX", "K")
# The flex slot's eligibility, picked at setup. "flex" (RB/WR/TE) is the default and is never serialized; "rb_wr" swaps the
# FLEX slot for WRRB_FLEX (RB/WR only). A save made before the option has no flex_type and replays exactly as it was.
FLEX_TYPES = ("flex", "rb_wr")
DEFAULT_FLEX_TYPE = "flex"
FLEX_SLOT_FOR_TYPE = {"flex": "FLEX", "rb_wr": "WRRB_FLEX"}
# Starting wide receiver slots, picked at setup. 2 is the default and is never serialized; 3 adds a third WR slot (and one
# roster spot). A save made before the option has no wr_slots and replays exactly as it was.
WR_SLOT_CHOICES = (2, 3)
DEFAULT_WR_SLOTS = 2
# Owner decision 2026-11-15: Fantasy Sim is free for ONE full season (the draft, every week, the playoffs and the final
# grade). A second season, dynasty mode and a start from the league's current point need Pro. The allowance belongs to
# the account (``sim_free_season_claims``), not to a game, so deleting and recreating a game does not restart it.
FREE_SEASONS = 1
MAX_GAMES_PRO = 3
MAX_GAMES_FREE = 1

# Sleeper-style scoring_settings (what the projection estimator and the player
# model understand). Kickers: 3 pts through 39 yds, 4 for 40-49, 5 for 50+.
_BASE_SCORING = {
    "pass_yd": 0.04, "pass_td": 4.0, "pass_int": -1.0, "pass_2pt": 2.0,
    "rush_yd": 0.1, "rush_td": 6.0, "rush_2pt": 2.0,
    "rec_yd": 0.1, "rec_td": 6.0, "rec_2pt": 2.0,
    "fum_lost": -2.0,
    "xpm": 1.0, "fgm_0_19": 3.0, "fgm_20_29": 3.0, "fgm_30_39": 3.0,
    "fgm_40_49": 4.0, "fgm_50p": 5.0,
}
SCORING_PRESETS: dict[str, dict[str, float]] = {
    "ppr": {**_BASE_SCORING, "rec": 1.0},
    "half": {**_BASE_SCORING, "rec": 0.5},
    "std": {**_BASE_SCORING, "rec": 0.0},
}

# Fantasy-relevant pool size per position (top by market value). The whole NFL
# player pool for fantasy purposes, trimmed of players nobody would roster.
POOL_CAPS = {"QB": 64, "RB": 160, "WR": 220, "TE": 90, "K": 36, "DEF": 32}

# Share of each flex slot a position is expected to fill (drives replacement
# level, hence value over replacement).
FLEX_SHARE: dict[str, dict[str, float]] = {
    "FLEX": {"RB": 0.40, "WR": 0.45, "TE": 0.15},
    "REC_FLEX": {"WR": 0.60, "TE": 0.40},
    "WRRB_FLEX": {"RB": 0.47, "WR": 0.53},
    "SUPER_FLEX": {"QB": 0.70, "RB": 0.10, "WR": 0.17, "TE": 0.03},
}


class GameError(Exception):
    """A rule violation. ``code`` is a stable reason string the API passes
    through; ``detail`` carries extra context for the response body."""

    def __init__(self, code: str, message: str = "", **detail: Any) -> None:
        super().__init__(message or code)
        self.code = code
        self.detail = detail


def slot_positions(slot: str) -> frozenset[str]:
    return FLEX_SLOTS.get(slot) or frozenset({slot})


def playoff_rounds(playoff_teams: int) -> int:
    size = 1
    while size < max(2, playoff_teams):
        size *= 2
    return int(math.log2(size))


def derive_layout(
    *, superflex: bool, include_k: bool, include_def: bool, bench: int, flex_type: str = DEFAULT_FLEX_TYPE,
    wr_slots: int = DEFAULT_WR_SLOTS,
) -> tuple[tuple[str, ...], int, int]:
    """(starting slots, roster limit, draft rounds) from the lineup toggles.
    The draft fills every roster but ``DRAFT_SPARE_SPOTS`` spots."""

    slots = ["QB", "RB", "RB", *(["WR"] * wr_slots), "TE", FLEX_SLOT_FOR_TYPE[flex_type]]
    if superflex:
        slots.append("SUPER_FLEX")
    if include_k:
        slots.append("K")
    if include_def:
        slots.append("DEF")
    limit = len(slots) + bench
    return tuple(slots), limit, limit - DRAFT_SPARE_SPOTS


def scoring_label(scoring_settings: Mapping[str, float]) -> str:
    """The nearest preset name for a full scoring blob (display only)."""

    rec = float(scoring_settings.get("rec", 0.0) or 0.0)
    return "ppr" if rec >= 0.75 else "half" if rec >= 0.25 else "std"


def _flag(raw: Mapping[str, Any], key: str, default: bool) -> bool:
    value = raw.get(key, default)
    if not isinstance(value, bool):
        raise ValueError(f"{key} must be a boolean")
    return value


NO_PHOTO = {"headshot_id": None}  # a player row without a photo (real NFL leagues: helmets and initials)


def headshot_id(pid: str) -> str | None:
    """The Sleeper player id a photo can be fetched with, or None.

    Real players carry their Sleeper id as the game id (all digits); a team
    defense (``DEF-<TEAM>``) and the synthetic fixture players have no photo,
    so the client shows its initials fallback instead of a broken image.
    """

    text = str(pid or "")
    return text if text.isdigit() else None


@dataclass(frozen=True)
class GameSettings:
    teams: int = DEFAULT_TEAMS
    scoring: str = DEFAULT_SCORING
    difficulty: str = "normal"
    user_slot: int = 1  # draft slot (1 = first pick of round 1)
    auto_lineup: bool = False
    slots: tuple[str, ...] = DEFAULT_SLOTS
    rounds: int = 14
    roster_limit: int = 16
    regular_weeks: int = 14
    playoff_teams: int = 6
    trade_deadline_week: int = 10
    # League shape (all saved with the game; none of it is a database column).
    mode: str = DEFAULT_MODE
    te_premium: float = 0.0  # extra points per TE reception
    superflex: bool = False
    flex_type: str = DEFAULT_FLEX_TYPE  # "flex" (RB/WR/TE) or "rb_wr" (RB/WR only); serialized only when not the default
    wr_slots: int = DEFAULT_WR_SLOTS  # starting WR slots (2 or 3); serialized only when not the default
    include_k: bool = True
    include_def: bool = False
    bench: int = DEFAULT_BENCH
    start: str = START_FRESH  # "league": rosters imported from a real league
    # A real league's full scoring blob (imports only); overrides the preset.
    custom_scoring: Mapping[str, float] | None = None
    rules: int = RULES_VERSION
    tiebreaker: str = DEFAULT_TIEBREAKER
    # Dynasty (all zero/absent on redraft and on every save made before it).
    seasons: int = 1  # seasons the game runs; > 1 means offseasons and rookie drafts
    start_year: int = 0  # the calendar label of season 1 (rookie drafts are start_year + 1 ...)
    pick_years: int = 0  # future rookie drafts' picks held at any time
    rookie_rounds: int = 0
    dynasty_v: int = 0  # dynasty save-format version
    # IR and taxi squads (reserve_v 0 = a save from before them: no reserve spots at all).
    reserve_v: int = 0
    kd_v: int = 0  # K/DEF trade version (0 on every save made before it: kickers and defenses are never traded)
    block_v: int = 0  # trade block version (0 on every save made before it)
    ir_slots: int = 0
    taxi_slots: int = 0
    taxi_years: int = 2  # years of NFL experience a player may have and still sit on the taxi squad
    # AI manager generation (0 = a save from before bye/injury-aware depth planning: its AI decisions replay exactly as they were).
    ai_v: int = 0
    # Rookie name tables (0 = a save from before them: the original small pool, names replay exactly as generated then).
    names_v: int = 0
    # Roster limit rule generation (0 = a save from before it: being over the limit hard-stops Advance / Start season).
    limit_v: int = 0
    # Helper generation (0 = a save from before it: the draft hint, auto-pick and counters rank by the hidden value, exactly as they did).
    hint_v: int = 0
    # Aging generation (0 = a save from before it: the original retirement logistic, aging knots and rookie ages replay exactly).
    aging_v: int = 0
    # NFL-world generation (0 = a save from before it: bench QBs play, team usage is unbounded, depth charts and rookie teams are static/random).
    world_v: int = 0
    # League-economy generation (0 = a save from before it: AI managers anchor on their own lens only, the original pick curve, the capped injury discount).
    econ_v: int = 0
    # Long-run stability generation (0 = a save from before it: no outcome feedback in aging, the original age knots, AI-AI trades at their own lens only).
    stability_v: int = 0
    # Trade-valuation generation (0 = a save from before it: a player's trade value is production over the free-agent wire, a counter asks only for the
    # assets the AI wants most).
    vorp_v: int = 0
    # Draft-advice generation (0 = a save from before it: the hint / auto-pick use the original ADP + need + bye rule).
    advice_v: int = 0
    # Depth-chart generation (0 = a save from before it: each offseason re-sorts every NFL depth chart purely by projection).
    incumbent_v: int = 0
    # Opponent-defense generation (0 = a save from before it: a player's weekly expectation ignores who he plays).
    defense_v: int = 0
    injury_v: int = 0
    # Rookie-class sizing generation (0 = a save from before it: the scarcity controllers read the pool the class is about to join, so classes arrive too strong).
    rookie_v: int = 0
    # A waiver wire that is contested generation (0 = a save from before it).
    wire_v: int = 0
    # Needs tags from real roster holes generation (0 = a save from before it).
    need_v: int = 0
    # One roster limit per position generation (0 = a save from before it).
    cap_v: int = 0
    # AI managers that react to the standings generation (0 = a save from before it).
    posture_v: int = 0
    # AI managers that cover a hole in the lineup generation (0 = a save from before it).
    cover_v: int = 0
    # A one-season game's AI drafts ignore age (0 = a save from before it: the persona age taste).
    oneseason_v: int = 0
    # A NEW friend league's AI GM that covers the first seat also manages its IR and taxi squad like every other AI seat (0 = a league made before it:
    # that seat was skipped, and its stored events replay as they were). Set only on the league row at creation (friend_league.ensure_league).
    seat_reserve_v: int = 0
    # Autosub generation (0 = off). Set at creation of a NEW solo game or friend league, or by the Realism update (solo); never by any other path.
    autosub_v: int = 0
    # The three below are set only at creation of a NEW solo game (never a friends league, Daily or Ranked); 0 = off, and every older save replays as it did.
    credit_v: int = 0
    fill_v: int = 0
    steady_v: int = 0
    status_v: int = 0
    dtrade_v: int = 0
    wrapped_v: int = 0
    # Draft & Watch (0 = an ordinary game): the waiver and trade sliders the engine plays for the user.
    watch_v: int = 0
    watch_waivers: str = DEFAULT_WATCH_WAIVERS
    watch_trades: str = DEFAULT_WATCH_TRADES
    # Positional-trade generation (0 = a save from before it: a trade that would give a team a second kicker/defense is refused; K/DEF stay off the block).
    pos_v: int = 0
    # First week the game plays (0 = the usual week 1; >= 2 = a league import that picked up from the real league's current week).
    # Serialized only when set, so every other save serializes, replays and fingerprints exactly as it did.
    start_week: int = 0
    # Friend-league waiver rule (modules/sim/friend_rules.py): "worst" = the order every game has always used (nothing stored), "rolling" or
    # "bidding" (with a season ``waiver_budget`` of 100 or 200). Serialized only when it is not "worst", so every other save serializes,
    # replays and fingerprints exactly as it did.
    waiver_mode: str = "worst"
    waiver_budget: int = 0

    @property
    def aging_curves(self) -> bool:
        """aging_v 1+: position hazard retirement (age x role x production), flatter kicker/QB aging, older kicker rookies."""
        return self.dynasty and self.aging_v >= 1

    @property
    def advice(self) -> bool:
        """advice_v 1+ (on top of the public-information helpers, hint_v 1+): the multi-factor draft hint / Auto-pick with its "why"."""
        return self.advice_v >= 1 and self.hint_v >= 1

    @property
    def pos_rules(self) -> bool:
        """pos_v 1+ (on top of tradable K/DEF, kd_v 1+): a kicker / defense is valued and resolved like any position instead of being refused as a second one."""
        return self.pos_v >= 1 and self.kd_v >= 1

    @property
    def stable(self) -> bool:
        """stability_v 1+: the long-run stability rules (outcome feedback in aging, early-career growth, self-correcting rookie supply, fair AI-AI trades, steady-state injuries)."""
        return self.stability_v >= 1

    @property
    def stable2(self) -> bool:
        """stability_v 2+: the flatter late-career age knots and the per-position outcome carry / pull (on top of the stability_v 1 rules)."""
        return self.stability_v >= 2

    @property
    def rookie_sized(self) -> bool:
        """rookie_v 1+ (on top of the stability rules and the league-anchored class): the scarcity controllers size a rookie class like for like with the league's level."""
        return self.rookie_v >= 1 and self.stable and self.league_anchor

    @property
    def stable4(self) -> bool:
        """stability_v 4+: the long-run soak fixes (market follows production, quarterback class depth)."""
        return self.stability_v >= 4

    @property
    def stable3(self) -> bool:
        """stability_v 3+: the WR / TE persistence rule (a lighter pull to the typical starter, on top of stability_v 2)."""
        return self.stability_v >= 3

    @property
    def mid_season(self) -> bool:
        """A league import that starts at the real league's current week, with its real record, lineups and played weeks."""
        return self.start_week >= MIN_START_WEEK

    @property
    def soft_limit(self) -> bool:
        """limit_v 1+: a roster over the limit never blocks the game moving on; it only blocks acquiring players until back under."""
        return self.limit_v >= 1

    @property
    def non_tradable(self) -> tuple[str, ...]:
        """Positions that cannot be traded in this game: K and DEF on a save from before kd_v, none after."""
        return () if self.kd_v >= 1 else NON_TRADABLE

    @property
    def ai_depth(self) -> bool:
        """AI managers plan around byes and injuries (ai_v 1+). Older saves keep their original, reactive AI."""
        return self.ai_v >= 1

    @property
    def reserves(self) -> bool:
        return self.reserve_v >= 1

    @property
    def block(self) -> bool:
        """The trade block exists in this game (a save from before it keeps the engine exactly as it was)."""
        return self.block_v >= 1

    @property
    def dynasty(self) -> bool:
        return self.mode == "dynasty" and self.rules >= 2 and self.dynasty_v >= 1

    @property
    def rookie_curves(self) -> bool:
        """Generated rookies carry a scouting profile and a per-player development curve (dynasty_v 2+). Older dynasty saves keep the plain age curve."""
        return self.dynasty and self.dynasty_v >= 2

    @property
    def league_anchor(self) -> bool:
        """Rookie classes and their market values are scaled to the league's own season-1 talent level, not to the aged pool of the moment
        (dynasty_v 3+). Without it a long dynasty feeds back on itself: weaker veterans make weaker classes, which make weaker veterans."""
        return self.dynasty and self.dynasty_v >= 3

    @property
    def block_forgets(self) -> bool:
        """block_v 2+: an asset that leaves your team (cut, traded, dropped, retired, spent pick) is taken off the block in the state, so
        getting him back does not put him on the block again. block_v 1 saves keep the derived-only behaviour they replay with."""
        return self.block_v >= 2

    @property
    def multi_season(self) -> bool:
        return self.dynasty and self.seasons > 1

    @property
    def playoff_weeks(self) -> int:
        return playoff_rounds(self.playoff_teams)

    @property
    def total_weeks(self) -> int:
        return self.regular_weeks + self.playoff_weeks

    @property
    def policy(self) -> ModePolicy:
        return policy_for(self.mode, self.rules, self.oneseason_v)

    @property
    def scoring_settings(self) -> dict[str, float]:
        if self.custom_scoring:
            return {str(k): float(v) for k, v in self.custom_scoring.items()}
        out = dict(SCORING_PRESETS[self.scoring])
        if self.te_premium:
            out["bonus_rec_te"] = float(self.te_premium)
        return out

    @property
    def pool_positions(self) -> tuple[str, ...]:
        """Positions that exist in this league's player pool."""

        return tuple(
            pos for pos in GAME_POSITIONS
            if (pos != "K" or self.include_k or "K" in self.slots) and (pos != "DEF" or self.include_def or "DEF" in self.slots)
        )

    @classmethod
    def parse(cls, raw: Mapping[str, Any] | None, *, user_slot_default: int = 1) -> "GameSettings":
        """Validate client options (everything optional). Raises ValueError with
        a client-safe message."""

        raw = dict(raw or {})
        mode = raw.get("mode", DEFAULT_MODE)
        if mode not in MODES:
            raise ValueError("mode must be one of: " + ", ".join(MODES))
        if not POLICIES[mode].available:
            raise ValueError(f"{mode} leagues are not available yet.")
        seasons, rookie_rounds, start_year = 1, 0, 0
        if mode == "dynasty":
            seasons = raw.get("seasons", DEFAULT_SEASONS)
            if isinstance(seasons, bool) or not isinstance(seasons, int) or seasons not in SEASON_CHOICES:
                raise ValueError("seasons must be one of: " + ", ".join(str(t) for t in SEASON_CHOICES))
            rookie_rounds = raw.get("rookie_rounds", DEFAULT_ROOKIE_ROUNDS)
            if isinstance(rookie_rounds, bool) or not isinstance(rookie_rounds, int) or rookie_rounds not in ROOKIE_ROUNDS:
                raise ValueError("rookie_rounds must be one of: " + ", ".join(str(t) for t in ROOKIE_ROUNDS))
            start_year = raw.get("start_year", 0)
            if isinstance(start_year, bool) or not isinstance(start_year, int) or not (start_year == 0 or 2000 <= start_year <= 2100):
                raise ValueError("start_year must be a calendar year")
        teams = raw.get("teams", DEFAULT_TEAMS)
        if isinstance(teams, bool) or not isinstance(teams, int) or teams not in TEAM_COUNTS:
            raise ValueError("teams must be one of: " + ", ".join(str(t) for t in TEAM_COUNTS))
        scoring = raw.get("scoring", DEFAULT_SCORING)
        if scoring not in SCORING_NAMES:
            raise ValueError("scoring must be one of: " + ", ".join(SCORING_NAMES))
        te_premium = raw.get("te_premium", 0.0)
        if isinstance(te_premium, bool) or not isinstance(te_premium, (int, float)) or float(te_premium) not in TE_PREMIUMS:
            raise ValueError("te_premium must be one of: " + ", ".join(str(t) for t in TE_PREMIUMS))
        difficulty = raw.get("difficulty", "normal")
        if difficulty not in DIFFICULTIES:
            raise ValueError("difficulty must be one of: " + ", ".join(DIFFICULTIES))
        superflex = _flag(raw, "superflex", False)
        flex_type = raw.get("flex_type", DEFAULT_FLEX_TYPE)
        if flex_type not in FLEX_TYPES:
            raise ValueError("flex_type must be one of: " + ", ".join(FLEX_TYPES))
        wr_slots = raw.get("wr_slots", DEFAULT_WR_SLOTS)
        if isinstance(wr_slots, bool) or not isinstance(wr_slots, int) or wr_slots not in WR_SLOT_CHOICES:
            raise ValueError("wr_slots must be one of: " + ", ".join(str(t) for t in WR_SLOT_CHOICES))
        include_k = _flag(raw, "include_k", True)
        include_def = _flag(raw, "include_def", False)
        bench = raw.get("bench", DEFAULT_BENCH)
        if isinstance(bench, bool) or not isinstance(bench, int) or not BENCH_RANGE[0] <= bench <= BENCH_RANGE[1]:
            raise ValueError(f"bench must be between {BENCH_RANGE[0]} and {BENCH_RANGE[1]}")
        slot = raw.get("user_slot")
        if slot is None:
            slot = user_slot_default
        if isinstance(slot, bool) or not isinstance(slot, int) or not 1 <= slot <= teams:
            raise ValueError(f"user_slot must be between 1 and {teams}")
        auto = _flag(raw, "auto_lineup", False)
        watch = _flag(raw, "watch", False)
        # Opt-in: new solo games (game_api) and new ranked and friend leagues (their row) ask for it. Daily and every older save or league replay as they did.
        oneseason_v = ONESEASON_VERSION if mode != "dynasty" and raw.get("oneseason_v") == ONESEASON_VERSION else 0
        watch_waivers = raw.get("watch_waivers", DEFAULT_WATCH_WAIVERS)
        if watch_waivers not in WATCH_WAIVERS:
            raise ValueError("watch_waivers must be one of: " + ", ".join(WATCH_WAIVERS))
        watch_trades = raw.get("watch_trades", DEFAULT_WATCH_TRADES)
        if watch_trades not in WATCH_TRADES:
            raise ValueError("watch_trades must be one of: " + ", ".join(WATCH_TRADES))
        if watch and mode != "redraft":
            raise ValueError("Draft & Watch is a one-season league.")
        if watch:
            auto = True  # lineups are always auto-set in Draft & Watch
        tiebreaker = raw.get("tiebreaker", DEFAULT_TIEBREAKER)
        if tiebreaker not in TIEBREAKERS:
            raise ValueError("tiebreaker must be one of: " + ", ".join(TIEBREAKERS))
        ir_slots = raw.get("ir_slots", DEFAULT_IR_SLOTS)
        if isinstance(ir_slots, bool) or not isinstance(ir_slots, int) or not IR_SLOT_RANGE[0] <= ir_slots <= IR_SLOT_RANGE[1]:
            raise ValueError(f"ir_slots must be between {IR_SLOT_RANGE[0]} and {IR_SLOT_RANGE[1]}")
        taxi_slots = raw.get("taxi_slots", DEFAULT_TAXI_SLOTS_DYNASTY if mode == "dynasty" else 0)
        if isinstance(taxi_slots, bool) or not isinstance(taxi_slots, int) or not TAXI_SLOT_RANGE[0] <= taxi_slots <= TAXI_SLOT_RANGE[1]:
            raise ValueError(f"taxi_slots must be between {TAXI_SLOT_RANGE[0]} and {TAXI_SLOT_RANGE[1]}")
        taxi_years = raw.get("taxi_years", DEFAULT_TAXI_YEARS)
        if isinstance(taxi_years, bool) or not isinstance(taxi_years, int) or taxi_years not in (1, 2, 3, 4):
            raise ValueError("taxi_years must be 1, 2, 3 or 4")
        slots, limit, rounds = derive_layout(
            superflex=superflex, include_k=include_k, include_def=include_def, bench=bench, flex_type=flex_type,
            wr_slots=wr_slots,
        )
        return cls(
            teams=teams, scoring=scoring, difficulty=difficulty, user_slot=slot, auto_lineup=auto,
            slots=slots, rounds=rounds, roster_limit=limit, playoff_teams=4 if teams <= 8 else 6,
            mode=mode, te_premium=float(te_premium), superflex=superflex, flex_type=flex_type, wr_slots=wr_slots, include_k=include_k,
            include_def=include_def, bench=bench, tiebreaker=tiebreaker,
            reserve_v=RESERVE_VERSION, block_v=BLOCK_VERSION, kd_v=KD_VERSION, ir_slots=ir_slots, taxi_slots=taxi_slots, taxi_years=taxi_years, ai_v=AI_VERSION, limit_v=LIMIT_VERSION, hint_v=HINT_VERSION, world_v=WORLD_VERSION, econ_v=ECON_VERSION, stability_v=STABILITY_VERSION, vorp_v=VORP_VERSION, advice_v=ADVICE_VERSION, pos_v=POS_VERSION, incumbent_v=INCUMBENT_VERSION, defense_v=DEFENSE_VERSION, injury_v=INJURY_VERSION, wire_v=WIRE_VERSION, need_v=NEED_VERSION, cap_v=CAP_VERSION, posture_v=POSTURE_VERSION, cover_v=COVER_VERSION, oneseason_v=oneseason_v, seat_reserve_v=1 if raw.get("seat_reserve_v") == 1 else 0, autosub_v=AUTOSUB_VERSION if raw.get("autosub_v") == AUTOSUB_VERSION else 0, credit_v=CREDIT_VERSION if raw.get("credit_v") == CREDIT_VERSION else 0, fill_v=FILL_VERSION if raw.get("fill_v") == FILL_VERSION else 0, steady_v=STEADY_VERSION if raw.get("steady_v") == STEADY_VERSION else 0, status_v=STATUS_VERSION if raw.get("status_v") == STATUS_VERSION else 0, dtrade_v=DTRADE_VERSION if raw.get("dtrade_v") == DTRADE_VERSION else 0, wrapped_v=WRAPPED_VERSION, watch_v=WATCH_VERSION if watch else 0, watch_waivers=watch_waivers, watch_trades=watch_trades,
            seasons=seasons, start_year=start_year, rookie_rounds=rookie_rounds,
            pick_years=PICK_YEARS if mode == "dynasty" else 0, dynasty_v=DYNASTY_VERSION if mode == "dynasty" else 0,
            names_v=NAMES_VERSION if mode == "dynasty" else 0, aging_v=AGING_VERSION if mode == "dynasty" else 0,
            rookie_v=ROOKIE_VERSION if mode == "dynasty" else 0,
        )

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "teams": self.teams, "scoring": self.scoring, "difficulty": self.difficulty,
            "user_slot": self.user_slot, "auto_lineup": self.auto_lineup, "slots": list(self.slots),
            "rounds": self.rounds, "roster_limit": self.roster_limit,
            "regular_weeks": self.regular_weeks, "playoff_teams": self.playoff_teams,
            "playoff_weeks": self.playoff_weeks, "trade_deadline_week": self.trade_deadline_week,
            "mode": self.mode, "te_premium": self.te_premium, "superflex": self.superflex,
            "include_k": self.include_k, "include_def": self.include_def, "bench": self.bench,
            "start": self.start, "rules": self.rules, "tiebreaker": self.tiebreaker,
        }
        if self.custom_scoring:
            out["custom_scoring"] = {str(k): float(v) for k, v in self.custom_scoring.items()}
        if self.reserve_v:
            out.update({"reserve_v": self.reserve_v, "ir_slots": self.ir_slots, "taxi_slots": self.taxi_slots,
                        "taxi_years": self.taxi_years})
        if self.flex_type != DEFAULT_FLEX_TYPE:  # the default flex never serializes, so every older save and digest is unchanged
            out["flex_type"] = self.flex_type
        if self.wr_slots != DEFAULT_WR_SLOTS:  # likewise: the default two-WR lineup never serializes
            out["wr_slots"] = self.wr_slots
        if self.ai_v:  # saves from before the AI generation serialize exactly as before
            out["ai_v"] = self.ai_v
        if self.block_v:
            out["block_v"] = self.block_v
        if self.kd_v:
            out["kd_v"] = self.kd_v
        if self.names_v:
            out["names_v"] = self.names_v
        if self.limit_v:  # absent on every save made before the soft limit
            out["limit_v"] = self.limit_v
        if self.hint_v:  # absent on every save made before public-information helpers
            out["hint_v"] = self.hint_v
        if self.aging_v:  # absent on every save made before position hazard curves
            out["aging_v"] = self.aging_v
        if self.world_v:  # absent on every save made before the usage-conserving NFL world
            out["world_v"] = self.world_v
        if self.econ_v:  # absent on every save made before the consensus-anchored league economy
            out["econ_v"] = self.econ_v
        if self.pos_v:  # absent on every save made before kickers and defenses traded like any position
            out["pos_v"] = self.pos_v
        if self.advice_v:  # absent on every save made before the multi-factor draft advice
            out["advice_v"] = self.advice_v
        if self.stability_v:  # absent on every save made before the long-run stability rules
            out["stability_v"] = self.stability_v
        if self.vorp_v:  # absent on every save made before value-over-starter-line trade valuation
            out["vorp_v"] = self.vorp_v
        if self.incumbent_v:  # absent on every save made before incumbent depth charts
            out["incumbent_v"] = self.incumbent_v
        if self.defense_v:  # absent on every save made before opponent-defense modeling
            out["defense_v"] = self.defense_v
        if self.injury_v:  # absent on every save made before injury types
            out["injury_v"] = self.injury_v
        if self.posture_v:
            out["posture_v"] = self.posture_v
        if self.cover_v:
            out["cover_v"] = self.cover_v
        if self.oneseason_v:
            out["oneseason_v"] = self.oneseason_v
        if self.seat_reserve_v:  # absent on every save made before it
            out["seat_reserve_v"] = self.seat_reserve_v
        if self.autosub_v:  # absent on every save made before it
            out["autosub_v"] = self.autosub_v
        for key in ("credit_v", "fill_v", "steady_v", "status_v", "dtrade_v"):  # absent on every save made before them
            if getattr(self, key):
                out[key] = getattr(self, key)
        if self.wrapped_v:
            out["wrapped_v"] = self.wrapped_v
        if self.watch_v:
            out.update({"watch_v": self.watch_v, "watch_waivers": self.watch_waivers, "watch_trades": self.watch_trades})
        if self.cap_v:
            out["cap_v"] = self.cap_v
        if self.need_v:
            out["need_v"] = self.need_v
        if self.wire_v:
            out["wire_v"] = self.wire_v
        if self.rookie_v:  # absent on every save made before rookie-class sizing
            out["rookie_v"] = self.rookie_v
        if self.start_week:
            out["start_week"] = self.start_week
        if self.waiver_mode != "worst":
            out["waiver_mode"] = self.waiver_mode
            if self.waiver_budget:
                out["waiver_budget"] = self.waiver_budget
        if self.dynasty_v:  # only dynasty saves carry these: every other save serializes exactly as before
            out.update({
                "seasons": self.seasons, "start_year": self.start_year, "pick_years": self.pick_years,
                "rookie_rounds": self.rookie_rounds, "dynasty_v": self.dynasty_v,
            })
        return out

    @classmethod
    def from_dict(cls, raw: Mapping[str, Any]) -> "GameSettings":
        """Rebuild a saved game's settings. Saves from before league settings
        existed carry only the original keys; everything new is inferred from
        them (``rules`` 1 keeps their original valuation)."""

        slots = tuple(str(s) for s in raw["slots"])
        limit = int(raw["roster_limit"])
        custom = raw.get("custom_scoring")
        return cls(
            teams=int(raw["teams"]), scoring=str(raw["scoring"]), difficulty=str(raw["difficulty"]),
            user_slot=int(raw["user_slot"]), auto_lineup=bool(raw.get("auto_lineup")),
            slots=slots, rounds=int(raw["rounds"]),
            roster_limit=limit, regular_weeks=int(raw["regular_weeks"]),
            playoff_teams=int(raw["playoff_teams"]), trade_deadline_week=int(raw["trade_deadline_week"]),
            mode=str(raw.get("mode") or DEFAULT_MODE), te_premium=float(raw.get("te_premium") or 0.0),
            superflex=bool(raw.get("superflex", "SUPER_FLEX" in slots)),
            flex_type=str(raw.get("flex_type") or DEFAULT_FLEX_TYPE),
            wr_slots=int(raw.get("wr_slots") or slots.count("WR") or DEFAULT_WR_SLOTS),
            include_k=bool(raw.get("include_k", "K" in slots)),
            include_def=bool(raw.get("include_def", "DEF" in slots)),
            bench=int(raw.get("bench", limit - len(slots))), start=str(raw.get("start") or START_FRESH),
            custom_scoring={str(k): float(v) for k, v in custom.items()} if custom else None,
            rules=int(raw.get("rules", 1)),
            # Saves from before the setting ranked ties head-to-head first; keep that.
            tiebreaker=str(raw.get("tiebreaker") or LEGACY_TIEBREAKER),
            seasons=int(raw.get("seasons") or 1), start_year=int(raw.get("start_year") or 0),
            pick_years=int(raw.get("pick_years") or 0), rookie_rounds=int(raw.get("rookie_rounds") or 0),
            dynasty_v=int(raw.get("dynasty_v") or 0), reserve_v=int(raw.get("reserve_v") or 0), block_v=int(raw.get("block_v") or 0), kd_v=int(raw.get("kd_v") or 0),
            ir_slots=int(raw.get("ir_slots") or 0), taxi_slots=int(raw.get("taxi_slots") or 0),
            taxi_years=int(raw.get("taxi_years", 2)), ai_v=int(raw.get("ai_v") or 0), names_v=int(raw.get("names_v") or 0),
            limit_v=int(raw.get("limit_v") or 0), hint_v=int(raw.get("hint_v") or 0), world_v=int(raw.get("world_v") or 0), aging_v=int(raw.get("aging_v") or 0), econ_v=int(raw.get("econ_v") or 0), stability_v=int(raw.get("stability_v") or 0), vorp_v=int(raw.get("vorp_v") or 0), advice_v=int(raw.get("advice_v") or 0), pos_v=int(raw.get("pos_v") or 0), incumbent_v=int(raw.get("incumbent_v") or 0), defense_v=int(raw.get("defense_v") or 0), injury_v=int(raw.get("injury_v") or 0), posture_v=int(raw.get("posture_v") or 0), cover_v=int(raw.get("cover_v") or 0), oneseason_v=int(raw.get("oneseason_v") or 0), seat_reserve_v=int(raw.get("seat_reserve_v") or 0), autosub_v=int(raw.get("autosub_v") or 0), credit_v=int(raw.get("credit_v") or 0), fill_v=int(raw.get("fill_v") or 0), steady_v=int(raw.get("steady_v") or 0), status_v=int(raw.get("status_v") or 0), dtrade_v=int(raw.get("dtrade_v") or 0), wrapped_v=int(raw.get("wrapped_v") or 0), watch_v=int(raw.get("watch_v") or 0), watch_waivers=str(raw.get("watch_waivers") or DEFAULT_WATCH_WAIVERS), watch_trades=str(raw.get("watch_trades") or DEFAULT_WATCH_TRADES), cap_v=int(raw.get("cap_v") or 0), need_v=int(raw.get("need_v") or 0), wire_v=int(raw.get("wire_v") or 0), rookie_v=int(raw.get("rookie_v") or 0), start_week=int(raw.get("start_week") or 0),
            waiver_mode=str(raw.get("waiver_mode") or "worst"), waiver_budget=int(raw.get("waiver_budget") or 0),
        )


@dataclass(frozen=True)
class ImportedTeam:
    """One team of a real league, as the adapter read it."""

    tid: str
    name: str
    owner: str
    is_user: bool
    roster: tuple[str, ...]  # game player ids (real ids; DEF mapped to ``DEF-<TEAM>``)
    ir: tuple[str, ...] = ()  # the real league's reserve (IR) squad, kept apart from ``roster``
    taxi: tuple[str, ...] = ()  # the real league's taxi squad
    # The real lineup as (game slot, player id) pairs, only read when starting from the league's current week.
    starters: tuple[tuple[str, str], ...] = ()


@dataclass(frozen=True)
class LeagueTeamChoice:
    """One team of a real league as the setup picker shows it. Identified by
    ``roster_id`` only; the name is display text, never a key."""

    roster_id: str
    team_name: str
    owner_name: str
    wins: int
    losses: int
    ties: int
    points_for: float
    rank: int  # 1 = best record (points for breaks ties)
    is_you: bool
    avatar_id: str = ""
    avatar_url: str = ""


@dataclass(frozen=True)
class LeagueTeams:
    league_id: str
    league_name: str
    season: str
    teams: tuple[LeagueTeamChoice, ...]
    you_roster_id: str  # "" when the account's team could not be identified


@dataclass(frozen=True)
class RealWeek:
    """One already-played week of a real league: every game's score and each player's points."""

    week: int
    games: tuple[tuple[str, str, float, float], ...]  # (home roster id, away roster id, home pts, away pts)
    points: Mapping[str, float] = field(default_factory=dict)  # game player id -> points (players who did not play are absent)


@dataclass(frozen=True)
class LeagueImport:
    """A real league's settings and current rosters, frozen. Everything the
    "start from one of my leagues" mode needs and nothing else; the game never
    holds a handle back to the real league."""

    league_id: str
    league_name: str
    season: str
    teams: tuple[ImportedTeam, ...]
    slots: tuple[str, ...]  # starting slots the game models (QB/RB/WR/TE/K/DEF + flex)
    bench: int
    scoring_settings: Mapping[str, float]
    playoff_teams: int
    notes: tuple[str, ...] = ()
    # Dynasty import only: the league's real rookie-pick ownership for the next
    # drafts, the calendar label season 1 plays under, and its rookie draft length.
    picks: tuple[SimPick, ...] = ()
    start_year: int = 0
    rookie_rounds: int = 0
    ir_slots: int = 0
    taxi_slots: int = 0
    taxi_years: int = 2
    # "Current point in the season" reads (``league_import(..., current=True)``). ``current_week`` is the week to be played
    # next (0 = could not start mid-season: offseason, playoffs, week 1 or no read; the reason is in ``notes``).
    current_week: int = 0
    regular_weeks: int = 0
    trade_deadline: int = 0  # 0 = the league has no deadline
    schedule: tuple[tuple[tuple[str, str], ...], ...] = ()  # the real regular-season pairings, [week-1]; () for a week not on hand
    results: tuple[RealWeek, ...] = ()  # played weeks (1 .. current_week - 1) the league's matchup history had
    records: Mapping[str, tuple[int, int, int, float, float]] = field(default_factory=dict)  # roster id -> (w, l, t, pf, pa)


@dataclass(frozen=True)
class GamePlayer:
    pid: str
    name: str
    pos: str
    nfl_team: str
    age: float
    market: float  # 0-100 dynasty market value (drives AI trade valuation)
    mean: float  # projected points per game in this game's scoring
    sd: float
    adp: float  # draft rank 1..N from the frozen draft value
    value: float  # 0-100 one-season draft value (VORP blended with market)
    injury_weeks: int = 0  # weeks out at the start of the season
    # Extra numeric context handed to the player model (usage, last-season
    # production). Whatever the adapter could read; every key optional.
    extra: Mapping[str, float] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "pid": self.pid, "name": self.name, "pos": self.pos, "nfl_team": self.nfl_team,
            "age": self.age, "market": self.market, "mean": self.mean, "sd": self.sd,
            "adp": self.adp, "value": self.value, "injury_weeks": self.injury_weeks,
            "extra": dict(self.extra),
        }

    @classmethod
    def from_dict(cls, raw: Mapping[str, Any]) -> "GamePlayer":
        return cls(
            pid=str(raw["pid"]), name=str(raw.get("name") or raw["pid"]), pos=str(raw["pos"]),
            nfl_team=str(raw.get("nfl_team") or ""), age=float(raw.get("age") or 26.0),
            market=float(raw.get("market") or 0.0), mean=float(raw.get("mean") or 0.0),
            sd=float(raw.get("sd") or 0.0), adp=float(raw.get("adp") or 999.0),
            value=float(raw.get("value") or 0.0), injury_weeks=int(raw.get("injury_weeks") or 0),
            extra={str(k): float(v) for k, v in (raw.get("extra") or {}).items()},
        )

    def model_mapping(self) -> dict[str, Any]:
        """What the player model sees: identity, projection and context. Never
        anything about this game's other state."""

        return {
            "player_id": self.pid, "id": self.pid, "name": self.name, "position": self.pos,
            "pos": self.pos, "team": self.nfl_team, "age": self.age, "mean": self.mean,
            "sd": self.sd, "ppg": self.mean, "market": self.market, **dict(self.extra),
        }


@dataclass(frozen=True)
class GameTeam:
    tid: str
    name: str
    owner: str
    is_user: bool
    persona_id: str  # "you" for the user's team
    draft_slot: int
    coin: int  # fixed tiebreak of last resort (lower wins)
    horizon: float = 0.55
    pos_bias: Mapping[str, float] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "tid": self.tid, "name": self.name, "owner": self.owner, "is_user": self.is_user,
            "persona_id": self.persona_id, "draft_slot": self.draft_slot, "coin": self.coin,
            "horizon": self.horizon, "pos_bias": dict(self.pos_bias),
        }

    @classmethod
    def from_dict(cls, raw: Mapping[str, Any]) -> "GameTeam":
        return cls(
            tid=str(raw["tid"]), name=str(raw["name"]), owner=str(raw.get("owner") or ""),
            is_user=bool(raw.get("is_user")), persona_id=str(raw["persona_id"]),
            draft_slot=int(raw["draft_slot"]), coin=int(raw["coin"]),
            horizon=float(raw.get("horizon", 0.55)),
            pos_bias={str(k): float(v) for k, v in (raw.get("pos_bias") or {}).items()},
        )


@dataclass(frozen=True)
class GameSnapshot:
    settings: GameSettings
    teams: tuple[GameTeam, ...]
    players: Mapping[str, GamePlayer]
    bye_weeks: Mapping[str, int]  # NFL team -> bye week (regular season)
    schedule: tuple[tuple[tuple[str, str], ...], ...]  # [week-1] -> ((home, away), ...)
    scoring_model: str = ""
    notes: tuple[str, ...] = ()
    pids: tuple[str, ...] = ()  # sorted ids; index = the player's stream key
    # Starting rosters of a game imported from a real league ({tid: [pid]}).
    start_rosters: Mapping[str, tuple[str, ...]] = field(default_factory=dict)
    index: Mapping[str, int] = field(default_factory=dict)
    # Dynasty: the game's own seed (so a later season's pool is a pure function
    # of this snapshot) and every team's picks at the start (real ownership
    # for a league import).
    seed: int = 0
    start_picks: tuple[SimPick, ...] = ()
    start_ir: Mapping[str, tuple[str, ...]] = field(default_factory=dict)
    start_taxi: Mapping[str, tuple[str, ...]] = field(default_factory=dict)
    # Mid-season league start only: the real played weeks, standings and lineups the game opens with (plain data; see
    # ``game_setup.midseason_start``). Empty (and not serialized) on every other game.
    mid_start: Mapping[str, Any] = field(default_factory=dict)

    def __post_init__(self) -> None:
        if not self.pids:
            object.__setattr__(self, "pids", tuple(sorted(self.players)))
        object.__setattr__(self, "index", {p: i for i, p in enumerate(self.pids)})

    @property
    def root(self) -> "GameSnapshot":
        """The season-1 snapshot this one was derived from (itself for season 1)."""

        return getattr(self, "_root", self)

    def season_view(self, season: int) -> "GameSnapshot":
        """The snapshot for dynasty season ``season``: the same league with its
        players aged, retired and replaced by the incoming rookie classes. Season
        1 (and every non-dynasty game) is this snapshot itself."""

        root = self.root
        if season <= 1 or not root.settings.multi_season:
            return root
        from modules.sim.game_dynasty import season_snapshot  # lazy: game_dynasty imports this module

        views = getattr(root, "_views", None)
        if views is None:
            views = {}
            object.__setattr__(root, "_views", views)
        if season not in views:
            base = getattr(root, "_base", None)
            if base is not None and season < root._first_view:  # a realism update: seasons before it are the seasons already played, exactly as they were
                views[season] = root._wrap_view(base.season_view(season), season)
            else:
                views[season] = season_snapshot(root, season)
            if root.settings.league_anchor:  # a 20-season game must not pin 20 pools: keep the latest few, rebuild older ones on demand
                for old in [k for k in views if k < season - VIEWS_KEPT]:
                    del views[old]
        return views[season]

    # ------------------------------------------------ realism updates (see game_rules)

    @property
    def unruled(self) -> "GameSnapshot":
        """The snapshot as the game was created, before any realism update (``root`` for a game with none)."""

        root = self.root
        return getattr(root, "_base", root)

    def under(self, rules: Any) -> "GameSnapshot":
        """The season-1 snapshot with the game's realism updates (``state.rules``) applied: ``unruled`` itself while there are
        none, so a game that never updated plays on exactly the objects it always did. Memoized per rules history."""

        base = self.unruled
        if not rules:
            return base
        from modules.sim.game_rules import rules_key, decision_settings  # lazy: game_rules imports this module

        key = rules_key(rules)
        memo = getattr(base, "_ruled", None)
        if memo is None:
            memo = {}
            object.__setattr__(base, "_ruled", memo)
        hit = memo.get(key)
        if hit is None:
            hit = dataclasses.replace(base, settings=decision_settings(base.settings, rules, 1))
            for name in ("_anchor_rows", "_anchor_top", "_user_team", "_team_index"):
                if hasattr(base, name):
                    object.__setattr__(hit, name, getattr(base, name))
            object.__setattr__(hit, "_base", base)
            object.__setattr__(hit, "_rules", tuple(rules))
            object.__setattr__(hit, "_first_view", min(int(e["view_from"]) for e in rules))
            while len(memo) >= 3:  # a game rarely holds more than one: bound what an undo/redo churn can pin
                memo.pop(next(iter(memo)))
            memo[key] = hit
        return hit

    def view_for(self, state: Any) -> "GameSnapshot":
        """The snapshot a command or view uses for ``state``: the season in play, under the game's realism updates."""

        return self.under(state.rules).season_view(state.view_no)

    def view_settings(self, season: int) -> "GameSettings":
        """The settings decisions in dynasty season ``season`` run under (this snapshot's own when no update applies)."""

        rules = getattr(self.root, "_rules", ())
        if not rules:
            return self.root.settings
        from modules.sim.game_rules import decision_settings

        return decision_settings(self.unruled.settings, rules, season)

    def generation_root(self, season: int) -> "GameSnapshot":
        """The snapshot whose settings season ``season``'s pool and rookie class are generated under: the update's flags (aging, names,
        world) reach a season only from the first one built after it. ``self`` when no update applies."""

        root = self.root
        rules = getattr(root, "_rules", ())
        if not rules:
            return root
        from modules.sim.game_rules import generation_settings

        gens = getattr(root, "_gens", None)
        if gens is None:
            gens = {}
            object.__setattr__(root, "_gens", gens)
        if season not in gens:
            settings = generation_settings(root._base.settings, rules, season)
            if settings == root.settings:
                gens[season] = root
            else:
                gen = dataclasses.replace(root, settings=settings)
                for name in ("_anchor_rows", "_anchor_top"):
                    if hasattr(root, name):
                        object.__setattr__(gen, name, getattr(root, name))
                object.__setattr__(gen, "_root", root)
                gens[season] = gen
        return gens[season]

    def _wrap_view(self, view: "GameSnapshot", season: int) -> "GameSnapshot":
        wrapped = dataclasses.replace(view, settings=self.view_settings(season))
        object.__setattr__(wrapped, "_root", self)
        return wrapped

    @property
    def user_team(self) -> GameTeam:
        team = getattr(self, "_user_team", None)
        if team is None:
            team = next(t for t in self.teams if t.is_user)
            object.__setattr__(self, "_user_team", team)
        return team

    def team(self, tid: str) -> GameTeam:
        index = getattr(self, "_team_index", None)
        if index is None:  # frozen snapshot: index once, on the instance (not a field, never serialized)
            index = {t.tid: t for t in self.teams}
            object.__setattr__(self, "_team_index", index)
        try:
            return index[tid]
        except KeyError:
            raise KeyError(tid) from None

    @property
    def tids(self) -> list[str]:
        return [t.tid for t in self.teams]

    def bye_of(self, pid: str) -> int:
        return int(self.bye_weeks.get(self.players[pid].nfl_team, 0))

    def to_dict(self) -> dict[str, Any]:
        return {
            "settings": self.settings.to_dict(), "teams": [t.to_dict() for t in self.teams],
            "players": [self.players[p].to_dict() for p in self.pids],
            "bye_weeks": {k: self.bye_weeks[k] for k in sorted(self.bye_weeks)},
            "schedule": [[list(pair) for pair in week] for week in self.schedule],
            "scoring_model": self.scoring_model, "notes": list(self.notes),
            "start_rosters": {t: list(p) for t, p in self.start_rosters.items()},
            **({"start_ir": {t: list(p) for t, p in self.start_ir.items()},
                "start_taxi": {t: list(p) for t, p in self.start_taxi.items()}} if self.start_ir or self.start_taxi else {}),
            **({"seed": self.seed, "start_picks": [p.to_dict() for p in self.start_picks]}
               if self.settings.dynasty_v else {}),
            **({"mid_start": dict(self.mid_start)} if self.mid_start else {}),
        }

    @classmethod
    def from_dict(cls, raw: Mapping[str, Any]) -> "GameSnapshot":
        players = {str(p["pid"]): GamePlayer.from_dict(p) for p in raw["players"]}
        return cls(
            settings=GameSettings.from_dict(raw["settings"]),
            teams=tuple(GameTeam.from_dict(t) for t in raw["teams"]), players=players,
            bye_weeks={str(k): int(v) for k, v in (raw.get("bye_weeks") or {}).items()},
            schedule=tuple(tuple((str(a), str(b)) for a, b in week) for week in raw["schedule"]),
            scoring_model=str(raw.get("scoring_model") or ""), notes=tuple(raw.get("notes") or ()),
            start_rosters={str(t): tuple(str(p) for p in pids) for t, pids in (raw.get("start_rosters") or {}).items()},
            start_ir={str(t): tuple(str(p) for p in pids) for t, pids in (raw.get("start_ir") or {}).items()},
            start_taxi={str(t): tuple(str(p) for p in pids) for t, pids in (raw.get("start_taxi") or {}).items()},
            seed=int(raw.get("seed") or 0),
            start_picks=tuple(SimPick.from_dict(p) for p in (raw.get("start_picks") or ())),
            mid_start=dict(raw.get("mid_start") or {}),
        )



def new_game_flags(*, shared: bool = False, real: bool = False, live_draft: bool = False, seats: bool = False) -> dict[str, int]:
    """The version flags a NEW game starts with: the one place every mode asks, so a fresh solo game, a Friends league, a Ranked league and a Gauntlet pool all play by the same rules.

    A saved game keeps the flags it was made with (its settings are stored), so nothing here changes how one replays. Exceptions, each for a rule of its own:

    * ``real``: a real NFL league takes no simulated-week flags at all (its weeks are real games, no hidden outcome, nothing to sub).
    * ``fill_v`` (Auto-manage fills a hole from the free agents): solo only, a shared league has no auto-manage.
    * ``steady_v`` (an AI team answers the same offer from the user the same way all week): solo only, in a shared league people answer each other's offers.
    * ``dtrade_v`` (picks trade in a live draft): a solo game always; a shared league only when its draft is live (``live_draft``).
    * ``seat_reserve_v``: a Friends league only (``seats``), it holds a seat for a person who joins.
    * Daily counts as shared (everybody plays the same start): the flags are frozen in the day's stored definition, so a day under way never changes."""

    if real:
        return {"oneseason_v": ONESEASON_VERSION, **({"seat_reserve_v": 1} if seats else {})}
    flags = {"oneseason_v": ONESEASON_VERSION, "autosub_v": AUTOSUB_VERSION, "status_v": STATUS_VERSION, "credit_v": CREDIT_VERSION}
    if not shared:
        flags.update({"fill_v": FILL_VERSION, "steady_v": STEADY_VERSION, "dtrade_v": DTRADE_VERSION})
    elif live_draft:
        flags["dtrade_v"] = DTRADE_VERSION
    if seats:
        flags["seat_reserve_v"] = 1
    return flags


__all__ = [
    "new_game_flags",
    "GAME_ENGINE_VERSION", "DIFFICULTIES", "TEAM_COUNTS", "SCORING_NAMES", "DEFAULT_SLOTS",
    "FREE_SEASONS", "MAX_GAMES_PRO", "MAX_GAMES_FREE", "SCORING_PRESETS", "POOL_CAPS",
    "TE_PREMIUMS", "BENCH_RANGE", "DEFAULT_BENCH", "DEFAULT_TEAMS", "DEFAULT_SCORING", "IMPORT_TEAM_COUNTS",
    "KD_VERSION", "DTRADE_VERSION", "HINT_VERSION", "WORLD_VERSION", "AGING_VERSION", "ECON_VERSION", "STABILITY_VERSION", "VORP_VERSION", "ADVICE_VERSION", "POS_VERSION", "INCUMBENT_VERSION", "DEFENSE_VERSION", "INJURY_VERSION", "POSTURE_VERSION", "COVER_VERSION", "WATCH_VERSION", "WATCH_WAIVERS", "WATCH_TRADES", "WRAPPED_VERSION", "CAP_VERSION", "NEED_VERSION", "WIRE_VERSION", "ROOKIE_VERSION", "ONESEASON_VERSION", "AUTOSUB_VERSION", "CREDIT_VERSION", "FILL_VERSION", "STEADY_VERSION", "STATUS_VERSION", "FLEX_TYPES", "DEFAULT_FLEX_TYPE", "WR_SLOT_CHOICES", "DEFAULT_WR_SLOTS", "FLEX_SLOT_FOR_TYPE", "START_FRESH", "START_LEAGUE", "START_KINDS", "SINGLETON_POSITIONS", "NON_TRADABLE", "FLEX_SHARE",
    "DRAFT_SPARE_SPOTS", "derive_layout", "scoring_label", "GAME_POSITIONS", "GAME_STRICT_SLOTS",
    "ImportedTeam", "RealWeek", "LeagueImport", "START_POINTS", "START_POINT_PRESEASON", "START_POINT_CURRENT", "MIN_START_WEEK", "LeagueTeamChoice", "LeagueTeams", "GameError", "GameSettings", "GamePlayer", "GameTeam", "GameSnapshot", "slot_positions",
    "playoff_rounds", "POSITIONS", "STRICT_SLOTS", "FLEX_SLOTS",
]
