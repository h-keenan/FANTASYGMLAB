"""Check your league settings: what we read, what we guessed, and what the person told us.

Every league is normalised into a Sleeper-shaped payload, and every engine reads the league through
``modules.sleeper.get_league``. This module is the one place that can change what they see:

* ``clean_answers`` validates the four things a person can answer (league type, points per catch, tight end bonus, can
  start two QBs). A null clears an answer.
* ``apply_answers`` returns a corrected COPY of a league payload (``settings.type``, ``scoring_settings.rec``,
  ``bonus_rec_te``, a superflex slot). A cached object is never changed.
* The request (or a sweep) binds a lookup of the caller's answers with ``bind``; ``modules.sleeper.get_league`` then
  hands every reader the corrected copy. With nothing bound, or no answer for a league, the very same object comes back,
  so numbers and cache keys are exactly what they were.
* ``key_parts`` is the cache-key suffix for caches keyed by a league id alone: empty with no answers.
* ``build_check`` makes the body of the settings-check routes and the import preview.

Pure Python (no web framework); storage is the caller's ``user_settings`` blob, under ``STORE_KEY``.
"""

from __future__ import annotations

import contextlib
import contextvars
import copy
import hashlib
import json
from collections.abc import Callable, Iterator, Mapping
from typing import Any

STORE_KEY = "league_setting_answers_by_league"

KEY_LEAGUE_TYPE = "league_type"
KEY_POINTS_PER_CATCH = "points_per_catch"
KEY_TE_BONUS = "te_bonus"
KEY_TWO_QBS = "two_qbs"
ANSWER_KEYS = (KEY_LEAGUE_TYPE, KEY_POINTS_PER_CATCH, KEY_TE_BONUS, KEY_TWO_QBS)

LEAGUE_TYPES = {"redraft": 0, "keeper": 1, "dynasty": 2}
_TYPE_OF_INT = {value: key for key, value in LEAGUE_TYPES.items()}
STEPS = (0, 0.5, 1)

SOURCE_READ = "read"
SOURCE_GUESS = "guess"
SOURCE_YOU = "you"

_TE_BONUS_KEYS = ("bonus_rec_te", "rec_bonus_te", "te_rec_bonus")
_BENCH_SLOTS = {"BN", "BE", "BENCH", "IR", "TAXI"}
_SUPERFLEX_SLOTS = {"SUPER_FLEX", "OP"}

_QUESTIONS = {
    KEY_LEAGUE_TYPE: "What kind of league is it?",
    KEY_POINTS_PER_CATCH: "Points per catch",
    KEY_TE_BONUS: "Extra points per tight end catch",
    KEY_TWO_QBS: "Can you start two QBs?",
}
_LABELS = {
    KEY_LEAGUE_TYPE: "League type",
    KEY_POINTS_PER_CATCH: "Points per catch",
    KEY_TE_BONUS: "Tight end bonus",
    KEY_TWO_QBS: "Quarterbacks you start",
}
_OPTIONS = {
    KEY_LEAGUE_TYPE: [
        {"value": "redraft", "label": "One season"},
        {"value": "keeper", "label": "Keeper"},
        {"value": "dynasty", "label": "Dynasty"},
    ],
    KEY_POINTS_PER_CATCH: [{"value": 0, "label": "0"}, {"value": 0.5, "label": "Half"}, {"value": 1, "label": "1"}],
    KEY_TE_BONUS: [{"value": 0, "label": "None"}, {"value": 0.5, "label": "Half"}, {"value": 1, "label": "1"}],
    KEY_TWO_QBS: [{"value": False, "label": "No"}, {"value": True, "label": "Yes"}],
}
_HELP = {
    KEY_LEAGUE_TYPE: "One season leagues start over each year. Keeper and dynasty leagues keep players, so young players and picks count for more.",
    KEY_POINTS_PER_CATCH: "How many points a player gets for each catch. It moves running backs and receivers up or down.",
    KEY_TE_BONUS: "Some leagues pay tight ends extra for every catch. It lifts the best tight ends.",
    KEY_TWO_QBS: "Yes if a league lets you start two quarterbacks, or a flex spot that can hold one. It makes quarterbacks worth much more.",
}


class AnswerError(ValueError):
    """A bad answer; the message is plain words for the person."""


# --------------------------------------------------------------------------- validation


def _step(value: Any, label: str) -> int | float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise AnswerError(f"{label} must be 0, 0.5 or 1.")
    for step in STEPS:
        if float(value) == float(step):
            return step
    raise AnswerError(f"{label} must be 0, 0.5 or 1.")


def clean_answers(raw: Any) -> dict[str, Any]:
    """Strict validation. ``{key: value}``; a value of None means clear that answer. Unknown keys are refused."""

    if raw is None:
        return {}
    if not isinstance(raw, Mapping):
        raise AnswerError("Answers must be a list of settings.")
    clean: dict[str, Any] = {}
    for key, value in raw.items():
        if key not in ANSWER_KEYS:
            raise AnswerError("That setting can't be changed here.")
        if value is None:
            clean[key] = None
        elif key == KEY_LEAGUE_TYPE:
            if not isinstance(value, str) or value not in LEAGUE_TYPES:
                raise AnswerError("League type must be redraft, keeper or dynasty.")
            clean[key] = value
        elif key == KEY_TWO_QBS:
            if not isinstance(value, bool):
                raise AnswerError("Two QBs must be yes or no.")
            clean[key] = value
        else:
            clean[key] = _step(value, _LABELS[key])
    return clean


def stored_entry(blob_settings: Any, league_key: str) -> dict[str, Any]:
    """``{"answers": {...}, "later": bool}`` for one league from a user_settings ``settings`` dict. Bad data reads as empty."""

    by_league = blob_settings.get(STORE_KEY) if isinstance(blob_settings, Mapping) else None
    entry = by_league.get(league_key) if isinstance(by_league, Mapping) else None
    if not isinstance(entry, Mapping):
        return {"answers": {}, "later": False}
    try:
        answers = {k: v for k, v in clean_answers(entry.get("answers")).items() if v is not None}
    except AnswerError:
        answers = {}
    return {"answers": answers, "later": entry.get("later") is True}


def merge_entry(current: Mapping[str, Any], answers: Mapping[str, Any], later: bool) -> dict[str, Any] | None:
    """The entry to store after applying ``answers`` (None clears one) and ``later``. None when nothing is left to keep.

    Anyone who answered, cleared an answer or put it off has seen the question, so it is not asked again (``later`` sticks)."""

    later = bool(later or answers or current.get("later") or current.get("answers"))
    merged = dict(current.get("answers") or {})
    for key, value in answers.items():
        if value is None:
            merged.pop(key, None)
        else:
            merged[key] = value
    if not merged and not later:
        return None
    return {"answers": merged, "later": bool(later)}


def store_into(blob_settings: dict[str, Any], league_key: str, entry: dict[str, Any] | None) -> dict[str, Any]:
    """Set (or drop) one league's entry in a settings dict copy; other keys and leagues are untouched."""

    out = dict(blob_settings or {})
    by_league = dict(out.get(STORE_KEY) or {})
    if entry is None:
        by_league.pop(league_key, None)
    else:
        by_league[league_key] = entry
    if by_league:
        out[STORE_KEY] = by_league
    else:
        out.pop(STORE_KEY, None)
    return out


def answers_by_league(blob_settings: Any) -> dict[str, dict[str, Any]]:
    """Every league's answers from a settings dict: ``{league_key: {key: value}}``, leagues with no answers left out."""

    by_league = blob_settings.get(STORE_KEY) if isinstance(blob_settings, Mapping) else None
    if not isinstance(by_league, Mapping):
        return {}
    out: dict[str, dict[str, Any]] = {}
    for league_key in by_league:
        answers = stored_entry(blob_settings, str(league_key))["answers"]
        if answers:
            out[str(league_key)] = answers
    return out


def signature(answers: Mapping[str, Any] | None) -> str:
    """Short stable digest of one league's answers; "" with none."""

    if not answers:
        return ""
    blob = json.dumps({k: answers[k] for k in sorted(answers)}, sort_keys=True, separators=(",", ":"))
    return hashlib.sha1(blob.encode("utf-8")).hexdigest()[:12]


# --------------------------------------------------------------------------- binding (who is asking)

# A lookup of the bound caller's answers: league key -> answers (or None for the whole map).
_BOUND: contextvars.ContextVar[Callable[[str], Mapping[str, Any] | None] | None] = contextvars.ContextVar(
    "league_setting_answers", default=None
)


def bind(lookup: Callable[[str], Mapping[str, Any] | None]) -> contextvars.Token:
    """Make ``lookup(league_key)`` (the caller's answers for that league, or None) the answers for this context."""

    return _BOUND.set(lookup)


def reset(token: contextvars.Token) -> None:
    _BOUND.reset(token)


def bound_lookup() -> Callable[[str], Mapping[str, Any] | None] | None:
    """The lookup bound in this context, or None."""

    return _BOUND.get()


@contextlib.contextmanager
def bound_answers(by_league: Mapping[str, Mapping[str, Any]] | None) -> Iterator[None]:
    """Bind a fixed ``{league_key: answers}`` map (a sweep working for one user). Nothing bound when it is empty."""

    mapping = {k: dict(v) for k, v in (by_league or {}).items() if v}
    token = _BOUND.set(lambda key: mapping.get(key)) if mapping else _BOUND.set(None)
    try:
        yield
    finally:
        _BOUND.reset(token)


@contextlib.contextmanager
def unbound() -> Iterator[None]:
    """Run with no answers (the shared, person-free view of a league)."""

    token = _BOUND.set(None)
    try:
        yield
    finally:
        _BOUND.reset(token)


def carry(fn: Callable[..., Any]) -> Callable[..., Any]:
    """Wrap ``fn`` so a pool thread runs it with the answers (and every other context value) of the thread that wrapped it.

    ``executor.submit(carry(fn), ...)``. Each wrapped call gets its own copy of the context, so it is safe to submit the same
    wrapper from several threads or run it more than once."""

    ctx = contextvars.copy_context()

    def run(*args: Any, **kwargs: Any) -> Any:
        return ctx.copy().run(fn, *args, **kwargs)

    return run


def answers_for(league_key: Any) -> dict[str, Any]:
    """The bound caller's answers for this league, ``{}`` when none are bound or none are set. Never raises."""

    lookup = _BOUND.get()
    if lookup is None or not isinstance(league_key, str) or not league_key:
        return {}
    try:
        found = lookup(league_key)
    except Exception:
        return {}
    if not found:
        return {}
    try:
        return {k: v for k, v in clean_answers(found).items() if v is not None}
    except AnswerError:
        return {}


def key_parts(league_key: Any) -> tuple[str, ...]:
    """Extra cache-key parts for a cache keyed by a league id alone: ``()`` with no answers (so every key is unchanged), else a
    marker plus the digest of this caller's answers."""

    sig = signature(answers_for(league_key))
    return ("answers", sig) if sig else ()


def overlay(league_key: Any, league: Any) -> Any:
    """``league`` itself when the bound caller has no answers for it, else a corrected copy. Never mutates ``league``."""

    if _BOUND.get() is None or not isinstance(league, dict) or not league:
        return league
    answers = answers_for(league_key)
    return apply_answers(league, answers) if answers else league


# --------------------------------------------------------------------------- correcting a league payload


def apply_answers(league: Mapping[str, Any], answers: Mapping[str, Any]) -> dict[str, Any]:
    """A deep copy of ``league`` with the answers written in. The original is never changed."""

    out = copy.deepcopy(dict(league))
    if not answers:
        return out
    settings = out.get("settings") if isinstance(out.get("settings"), dict) else {}
    out["settings"] = settings
    scoring = out.get("scoring_settings") if isinstance(out.get("scoring_settings"), dict) else {}
    out["scoring_settings"] = scoring
    provenance = dict(out.get("settings_provenance") or {})

    if KEY_LEAGUE_TYPE in answers:
        settings["type"] = LEAGUE_TYPES[answers[KEY_LEAGUE_TYPE]]
        provenance[KEY_LEAGUE_TYPE] = SOURCE_YOU
    if KEY_POINTS_PER_CATCH in answers:
        scoring["rec"] = float(answers[KEY_POINTS_PER_CATCH])
        provenance[KEY_POINTS_PER_CATCH] = SOURCE_YOU
    if KEY_TE_BONUS in answers:
        for key in _TE_BONUS_KEYS:
            scoring.pop(key, None)
        # A first-down bonus is not a reception bonus; it is left as the league has it.
        scoring["bonus_rec_te"] = float(answers[KEY_TE_BONUS])
        provenance[KEY_TE_BONUS] = SOURCE_YOU
    if KEY_TWO_QBS in answers:
        out["roster_positions"] = _positions_for_two_qbs(out.get("roster_positions"), bool(answers[KEY_TWO_QBS]))
        provenance[KEY_TWO_QBS] = SOURCE_YOU
    out["settings_provenance"] = provenance
    return out


def _positions_for_two_qbs(positions: Any, two_qbs: bool) -> list[str]:
    slots = [str(p or "").upper() for p in positions or []]
    if two_qbs:
        if slots.count("QB") >= 2 or any(p in _SUPERFLEX_SLOTS for p in slots):
            return slots
        for index, slot in enumerate(slots):
            if slot == "FLEX" or slot in {"W/R/T", "RB/WR/TE", "WR/RB/TE"}:
                slots[index] = "SUPER_FLEX"
                return slots
        at = next((i for i, p in enumerate(slots) if p in _BENCH_SLOTS), len(slots))
        slots.insert(at, "SUPER_FLEX")
        return slots
    out: list[str] = []
    seen_qb = False
    for slot in slots:
        if slot in _SUPERFLEX_SLOTS:
            out.append("FLEX")
        elif slot == "QB":
            out.append("QB" if not seen_qb else "FLEX")
            seen_qb = True
        else:
            out.append(slot)
    return out


# --------------------------------------------------------------------------- what we read, and how sure


def _platform(league: Mapping[str, Any]) -> str:
    return str(league.get("platform") or "").strip().lower()


def platform_label(league_key: Any, league: Mapping[str, Any] | None = None) -> str:
    from modules import external_leagues

    label = external_leagues.label_for(league_key) if league_key else ""
    if not label and league:
        label = external_leagues.PLATFORM_LABELS.get(_platform(league), "")
    return label or "Sleeper"


def raw_kinds(league: Mapping[str, Any]) -> dict[str, str]:
    """``read`` or ``guess`` (or ``you``) for each askable setting, from what the league payload really holds.

    A provider that had to assume something says so in ``settings_provenance``; anything else is judged by presence."""

    scoring = league.get("scoring_settings") if isinstance(league.get("scoring_settings"), Mapping) else {}
    settings = league.get("settings") if isinstance(league.get("settings"), Mapping) else {}
    provenance = league.get("settings_provenance") if isinstance(league.get("settings_provenance"), Mapping) else {}
    if _platform(league) == "manual":
        return {key: SOURCE_YOU for key in ANSWER_KEYS}
    kinds = {
        KEY_LEAGUE_TYPE: SOURCE_READ if settings.get("type") is not None else SOURCE_GUESS,
        KEY_POINTS_PER_CATCH: SOURCE_READ if "rec" in scoring else SOURCE_GUESS,
        KEY_TE_BONUS: SOURCE_READ if scoring else SOURCE_GUESS,
        KEY_TWO_QBS: SOURCE_READ if league.get("roster_positions") else SOURCE_GUESS,
    }
    for key in ANSWER_KEYS:
        if provenance.get(key) in (SOURCE_GUESS, SOURCE_YOU, SOURCE_READ):
            kinds[key] = provenance[key]
    return kinds


# detector key for each askable setting
DETECTOR_KEY = {
    KEY_LEAGUE_TYPE: "league_format",
    KEY_POINTS_PER_CATCH: "scoring_format",
    KEY_TE_BONUS: "te_premium",
    KEY_TWO_QBS: "qb_format",
}


def _te_bonus_size(scoring: Mapping[str, Any]) -> float:
    best = 0.0
    for key in _TE_BONUS_KEYS:
        try:
            best = max(best, float(scoring.get(key) or 0.0))
        except (TypeError, ValueError):
            continue
    return best


def _step_label(value: float, zero: str) -> str:
    if value == 0:
        return zero
    if value == 0.5:
        return "Half"
    if value == 1:
        return "1"
    return f"{value:g}"


def _plain_number(value: float) -> int | float:
    return int(value) if float(value).is_integer() else value


def _source_text(kind: str, label: str) -> str:
    if kind == SOURCE_YOU:
        return "You chose this"
    if kind == SOURCE_READ:
        return f"Read from {label}"
    return "Our guess"


def needs_for(league: Mapping[str, Any]) -> list[str]:
    """The settings this provider did not give us or that we inferred, in row order. A Sleeper league normally needs none."""

    kinds = raw_kinds(league)
    return [key for key in ANSWER_KEYS if kinds[key] == SOURCE_GUESS]


def build_check(
    raw_league: Mapping[str, Any] | None,
    *,
    league_key: str = "",
    answers: Mapping[str, Any] | None = None,
    later: bool = False,
    include_league_id: bool = True,
    label: str = "",
) -> dict[str, Any]:
    """The body of GET/POST settings-check and the preview's ``settings_check``.

    ``raw_league`` is the league as read (no answers applied); ``answers`` is this person's saved answers for it."""

    from modules import league_value_settings

    raw = dict(raw_league or {})
    answers = {k: v for k, v in (answers or {}).items() if v is not None and k in ANSWER_KEYS}
    effective = apply_answers(raw, answers) if answers else raw
    kinds = raw_kinds(raw)
    for key in answers:
        kinds[key] = SOURCE_YOU
    needs = needs_for(raw)
    label = label or platform_label(league_key, raw)
    detected = league_value_settings.detect_league_value_settings_from_payload(effective)
    scoring = effective.get("scoring_settings") if isinstance(effective.get("scoring_settings"), Mapping) else {}
    manual = _platform(raw) == "manual"

    type_value = "redraft" if detected.get("league_format") == "Redraft" else ("keeper" if detected.get("_keeper_mode") else "dynasty")
    rec = float(scoring.get("rec") or 0.0) if "rec" in scoring else 1.0
    te_size = _te_bonus_size(scoring)
    two_qbs = detected.get("qb_format") in ("2QB", "Superflex")
    values: dict[str, tuple[Any, str]] = {
        KEY_LEAGUE_TYPE: (type_value, {"redraft": "One season", "keeper": "Keeper", "dynasty": "Dynasty"}[type_value]),
        KEY_POINTS_PER_CATCH: (_plain_number(rec), _step_label(rec, "0")),
        KEY_TE_BONUS: (_plain_number(te_size), _step_label(te_size, "None")),
        KEY_TWO_QBS: (two_qbs, "Up to 2" if two_qbs else "1"),
    }
    rows: list[dict[str, Any]] = []
    for key in ANSWER_KEYS:
        value, value_label = values[key]
        kind = kinds[key]
        row = {
            "key": key,
            "label": _LABELS[key],
            "value": value,
            "value_label": value_label,
            "source": kind,
            "source_text": _source_text(kind, label),
            "options": None if manual else copy.deepcopy(_OPTIONS[key]),
            "help": _HELP[key] if (kind == SOURCE_GUESS or key in needs) and not manual else None,
            "question": _QUESTIONS[key],
        }
        rows.append(row)
    teams_kind = SOURCE_YOU if manual else (SOURCE_READ if detected.get("_sources", {}).get("league_size") != "default" else SOURCE_GUESS)
    starters_kind = SOURCE_YOU if manual else (SOURCE_READ if detected.get("_sources", {}).get("starter_count") != "default" else SOURCE_GUESS)
    for key, name, number, kind in (
        ("teams", "Teams", detected.get("league_size"), teams_kind),
        ("starters", "Starters", detected.get("starter_count"), starters_kind),
    ):
        rows.append(
            {
                "key": key,
                "label": name,
                "value": number,
                "value_label": str(number),
                "source": kind,
                "source_text": _source_text(kind, label),
                "options": None,
                "help": None,
            }
        )
    unanswered = [key for key in needs if kinds.get(key) == SOURCE_GUESS]
    ask = bool(unanswered) and not answers and not later and not manual
    body: dict[str, Any] = {"ok": True}
    if include_league_id:
        body["league_id"] = league_key
    body.update({"platform_label": label, "ask": ask, "needs": needs, "rows": rows})
    return body


# --------------------------------------------------------------------------- sweeps (service role, many users)


_USERS_PER_READ = 100


def fetch_answers_for_users(base_url: str, headers: Mapping[str, str], user_ids: list[str]) -> dict[str, dict[str, dict[str, Any]]] | None:
    """``{user_id: {league_key: answers}}`` for the users that have answers, in one read of ``user_settings``.

    None when the read failed (a sweep must not carry on as if nobody had answered). Users with no answers are absent."""

    ids = sorted({str(u) for u in user_ids if u})
    if not ids:
        return {}
    from modules import supabase_http

    rows: list[Any] = []
    for start in range(0, len(ids), _USERS_PER_READ):  # the ids travel in the address, which has a length limit
        try:
            response = supabase_http.get(
                f"{base_url}/rest/v1/user_settings",
                headers=dict(headers),
                params={"select": "user_id,settings", "user_id": f"in.({','.join(ids[start:start + _USERS_PER_READ])})"},
                timeout=15,
            )
            page = response.json() if response.status_code < 400 else None
        except Exception:
            return None
        if not isinstance(page, list):
            return None
        rows.extend(page)
    out: dict[str, dict[str, dict[str, Any]]] = {}
    for row in rows:
        if not isinstance(row, Mapping):
            continue
        found = answers_by_league(row.get("settings"))
        if found:
            out[str(row.get("user_id") or "")] = found
    return out


# --------------------------------------------------------------------------- change marker (per person)

_VERSION_TTL_SECONDS = 30 * 24 * 3600


def _version_key(user_id: str) -> str:
    from modules import redis_cache

    return redis_cache.build_cache_key("league_answers_ver", str(user_id))


def version(user_id: str) -> str:
    """A marker that changes whenever this person's answers change (any worker), "" when Redis cannot say."""

    try:
        from modules import redis_cache

        raw = redis_cache.get_redis_client().get(_version_key(user_id))
    except Exception:
        return ""
    if raw is None:
        return "0"
    return raw.decode("utf-8") if isinstance(raw, bytes) else str(raw)


def bump_version(user_id: str) -> None:
    """Tell every worker this person's answers changed. Never raises."""

    try:
        from modules import redis_cache

        client = redis_cache.get_redis_client()
        key = _version_key(user_id)
        client.incr(key)
        client.expire(key, _VERSION_TTL_SECONDS)
    except Exception:
        pass
