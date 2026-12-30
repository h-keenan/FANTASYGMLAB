"""The host's league settings for a friend league: what can be chosen, how it is checked and how it reads.

Nothing is validated here. A choice is checked by ``GameSettings.parse``, the same code a solo season uses, so the two can never
disagree. This module only decides WHICH solo choices make sense in a league shared by several people (the rest are refused with a
plain reason), turns the parsed result into the small dict stored on the lobby and the league, and writes it out in words.
"""

from __future__ import annotations

from typing import Any, Mapping

from modules.sim.game_types import (
    BENCH_RANGE, DIFFICULTIES, FLEX_TYPES, SCORING_NAMES, TE_PREMIUMS, TEAM_COUNTS, TIEBREAKERS, WR_SLOT_CHOICES, GameSettings,
)

WEEK_HOURS = (24, 48, 72)
WEEK_LABELS = {24: "Fast", 48: "Standard", 72: "Slow"}

# The choices a host makes, in the order they are shown. Everything else a solo season offers is either fixed or refused.
HOST_KEYS = ("scoring", "te_premium", "superflex", "wr_slots", "flex_type", "include_k", "include_def", "tiebreaker", "bench", "difficulty")

_DRAFT_AND_WATCH = "Draft & Watch plays your team for you, so it cannot run in a league with other people."
_IMPORT = "A league built from a real league you import is a solo season, not a league shared with friends."
_DYNASTY = "Shared leagues are one season of redraft for now. Dynasty is a solo mode."
_LINEUP = "In a shared league every manager sets their own lineup. If someone is away, it is set for them."

# Solo-only choices (key -> why it is refused here). Listed so a page can show them as unavailable instead of hiding them.
SOLO_ONLY: dict[str, str] = {
    "watch": _DRAFT_AND_WATCH, "watch_waivers": _DRAFT_AND_WATCH, "watch_trades": _DRAFT_AND_WATCH,
    "start": _IMPORT, "league_id": _IMPORT, "roster_id": _IMPORT, "start_point": _IMPORT,
    "seasons": _DYNASTY, "rookie_rounds": _DYNASTY, "start_year": _DYNASTY, "taxi_slots": _DYNASTY, "taxi_years": _DYNASTY,
    "ir_slots": "Injured reserve spots are fixed for every shared league.",
    "auto_lineup": _LINEUP,
    "user_slot": "The draft order is drawn by lot when the league starts.",
    "custom_scoring": "Custom scoring is not available in a shared league. Pick one of the scoring presets.",
    "undo": "Time moves on the league clock, so there is no undo.", "revert": "Time moves on the league clock, so there is no undo.",
    "advance": "Time moves on the league clock, so a week cannot be skipped.", "sim_to": "Time moves on the league clock, so a week cannot be skipped.",
}

# What the host sees as "not available" (one line per feature, not per request key).
NOT_AVAILABLE = (
    {"key": "draft_and_watch", "label": "Draft & Watch", "reason": _DRAFT_AND_WATCH},
    {"key": "import_league", "label": "Start from a real league", "reason": _IMPORT},
    {"key": "dynasty", "label": "Dynasty and multi-season leagues", "reason": _DYNASTY},
    {"key": "undo", "label": "Undo and skipping ahead", "reason": SOLO_ONLY["undo"]},
    {"key": "auto_lineup", "label": "Automatic lineups for everyone", "reason": _LINEUP},
    {"key": "draft_slot", "label": "Choose your draft slot", "reason": SOLO_ONLY["user_slot"]},
)


class SettingNotAvailable(ValueError):
    """A solo-only (or unknown) choice was sent. ``fields`` names them, ``reason`` is plain text for the host."""

    def __init__(self, fields: list[str], reason: str) -> None:
        super().__init__(reason)
        self.fields = fields
        self.reason = reason


def canonical(settings: GameSettings) -> dict[str, Any]:
    """The host's choices as stored: only ``HOST_KEYS``, taken from the parsed (validated) settings."""

    return {"scoring": settings.scoring, "te_premium": settings.te_premium, "superflex": settings.superflex, "wr_slots": settings.wr_slots,
            "flex_type": settings.flex_type, "include_k": settings.include_k, "include_def": settings.include_def,
            "tiebreaker": settings.tiebreaker, "bench": settings.bench, "difficulty": settings.difficulty}


def defaults(teams: int | None = None) -> dict[str, Any]:
    """What a lobby without chosen settings plays: exactly what a lobby played before settings existed."""

    return canonical(GameSettings.parse({"teams": teams} if teams else {}))


def parse_host(raw: Mapping[str, Any] | None, *, teams: int) -> dict[str, Any]:
    """Validate the host's choices. Raises ``SettingNotAvailable`` for a solo-only or unknown choice and ``ValueError`` (with the
    message ``GameSettings.parse`` gives a solo season) for a bad value."""

    body = dict(raw or {})
    if body.get("mode", "redraft") != "redraft":
        raise SettingNotAvailable(["mode"], _DYNASTY)
    body.pop("mode", None)
    solo = [k for k in body if k in SOLO_ONLY]
    if solo:
        raise SettingNotAvailable(solo, SOLO_ONLY[solo[0]])
    unknown = [k for k in body if k not in HOST_KEYS]
    if unknown:
        raise SettingNotAvailable(unknown, "That is not a league setting you can choose.")
    return canonical(GameSettings.parse({**body, "teams": teams}))


def season_weeks(teams: int) -> int:
    """Weeks in one season of a league this size (regular weeks plus playoff rounds), from the same settings code the engine plays."""

    return GameSettings.parse({"teams": teams}).total_weeks


def stored(row: Mapping[str, Any]) -> dict[str, Any]:
    """The settings a lobby or league row plays: its own, completed with the defaults for anything it never stored."""

    return {**defaults(), **{k: v for k, v in (row.get("settings") or {}).items() if k in HOST_KEYS}}


def terms(row: Mapping[str, Any], *, hours: int | None = None) -> dict[str, Any]:
    """Settings plus the two choices that live in their own columns (team count, week length) as one dict."""

    week = hours if hours is not None else int(row.get("week_hours") or row.get("cadence_hours") or 48)
    return {**stored(row), "teams": int(row["teams"]), "week_hours": week}


# ----------------------------------------------------------------------- words

_SCORING = {"ppr": "PPR (a point per catch)", "half": "Half PPR (half a point per catch)", "std": "Standard (no points for catches)"}
_TIEBREAK = {"points_for": "Most points scored", "head_to_head": "Head to head record first"}
_LABELS = {"teams": "Teams", "week_hours": "Week length", "scoring": "Scoring", "te_premium": "Tight end bonus", "superflex": "Superflex",
           "wr_slots": "Wide receivers", "flex_type": "Flex spot", "include_k": "Kicker", "include_def": "Team defense",
           "tiebreaker": "Tiebreaker", "bench": "Bench", "difficulty": "AI managers"}
ORDER = ("teams", "week_hours") + HOST_KEYS


def _bonus(v: Any) -> str:
    return "None" if not v else f"+{v:g} per tight end catch"


def say(key: str, v: Any) -> str:
    """One setting as the host and the league read it."""

    if key == "teams":
        return f"{v} teams"
    if key == "week_hours":
        return f"{v} hours ({WEEK_LABELS.get(int(v), 'Custom')})"
    if key == "scoring":
        return _SCORING.get(v, str(v))
    if key == "te_premium":
        return _bonus(v)
    if key == "superflex":
        return "On: one starting spot can be a second quarterback" if v else "Off: one starting quarterback"
    if key == "wr_slots":
        return f"{v} starting wide receivers"
    if key == "flex_type":
        return "Running back, wide receiver or tight end" if v == "flex" else "Running back or wide receiver only"
    if key == "include_k":
        return "Each team starts a kicker" if v else "No kickers"
    if key == "include_def":
        return "Each team starts a team defense" if v else "No team defenses"
    if key == "tiebreaker":
        return _TIEBREAK.get(v, str(v))
    if key == "bench":
        return f"{v} bench spots"
    if key == "difficulty":
        return {"easy": "Easy", "normal": "Normal", "hard": "Hard"}.get(v, str(v))
    return str(v)


def summary(t: Mapping[str, Any]) -> dict[str, Any]:
    """The plain summary every viewer of the lobby sees: one line per setting, and a one-sentence headline."""

    items = [{"key": k, "label": _LABELS[k], "text": say(k, t[k])} for k in ORDER if k in t]
    bits = [f"{t['teams']} teams", f"{t['week_hours']}-hour weeks", {"ppr": "PPR", "half": "Half PPR", "std": "Standard"}.get(t["scoring"], t["scoring"])]
    bits += [f"{t['te_premium']:g} TE bonus"] if t.get("te_premium") else []
    bits += ["superflex"] if t.get("superflex") else []
    bits += [f"{t['wr_slots']} WR"] if t.get("wr_slots") != 2 else []
    bits += ["RB/WR flex"] if t.get("flex_type") == "rb_wr" else []
    bits += ["no kicker"] if not t.get("include_k") else []
    bits += ["team defense"] if t.get("include_def") else []
    bits += [f"{t['bench']} bench"] if t.get("bench") != defaults()["bench"] else []
    bits += [f"{t['difficulty']} AI"] if t.get("difficulty") != "normal" else []
    return {"items": items, "headline": ", ".join(bits)}


def diff(old: Mapping[str, Any], new: Mapping[str, Any]) -> list[dict[str, Any]]:
    """What changed between two ``terms`` dicts, in words (the text stored in the change log)."""

    return [{"field": k, "label": _LABELS[k], "from_text": say(k, old[k]), "to_text": say(k, new[k])}
            for k in ORDER if k in old and k in new and old[k] != new[k]]


def options() -> dict[str, Any]:
    """The choices a page offers the host, with the defaults a lobby gets when nothing is chosen."""

    d = defaults()
    return {
        "fields": [
            {"key": "scoring", "label": _LABELS["scoring"], "choices": [{"id": n, "text": _SCORING[n]} for n in SCORING_NAMES], "default": d["scoring"]},
            {"key": "te_premium", "label": _LABELS["te_premium"], "choices": [{"id": p, "text": _bonus(p)} for p in TE_PREMIUMS],
             "default": d["te_premium"]},
            {"key": "superflex", "label": _LABELS["superflex"], "choices": [{"id": False, "text": say("superflex", False)}, {"id": True, "text": say("superflex", True)}],
             "default": d["superflex"]},
            {"key": "wr_slots", "label": _LABELS["wr_slots"], "choices": [{"id": n, "text": say("wr_slots", n)} for n in WR_SLOT_CHOICES], "default": d["wr_slots"]},
            {"key": "flex_type", "label": _LABELS["flex_type"], "choices": [{"id": n, "text": say("flex_type", n)} for n in FLEX_TYPES], "default": d["flex_type"]},
            {"key": "include_k", "label": _LABELS["include_k"], "choices": [{"id": True, "text": say("include_k", True)}, {"id": False, "text": say("include_k", False)}],
             "default": d["include_k"]},
            {"key": "include_def", "label": _LABELS["include_def"], "choices": [{"id": True, "text": say("include_def", True)}, {"id": False, "text": say("include_def", False)}],
             "default": d["include_def"]},
            {"key": "tiebreaker", "label": _LABELS["tiebreaker"], "choices": [{"id": n, "text": say("tiebreaker", n)} for n in TIEBREAKERS], "default": d["tiebreaker"]},
            {"key": "bench", "label": _LABELS["bench"], "min": BENCH_RANGE[0], "max": BENCH_RANGE[1], "default": d["bench"]},
            {"key": "difficulty", "label": _LABELS["difficulty"], "choices": [{"id": n, "text": say("difficulty", n)} for n in DIFFICULTIES], "default": d["difficulty"]},
        ],
        "team_counts": list(TEAM_COUNTS), "week_hours": [{"hours": h, "label": WEEK_LABELS[h]} for h in WEEK_HOURS],
        "defaults": d, "not_available": list(NOT_AVAILABLE),
    }
