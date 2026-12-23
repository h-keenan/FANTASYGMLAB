"""Automated PROJECTED rating for incoming rookie / devy classes (any draft year).

No per-player manual rating: every number is derived from data the weekly
college-prospect ingest already stores (``public.college_prospect_stats``) plus
NFL draft capital once a prospect is drafted. Deterministic and pure; no I/O.

The result is always a *projection*, never a verified grade. It carries
``projected: True``, a ``basis`` and a ``confidence`` so every surface can label it.

Inputs used (when present):
  * draft capital (round / overall pick): dominant once drafted
  * college production: derived PPR-style fantasy points of the latest season,
    scaled against a per-position benchmark
  * efficiency: CFBD predicted points added per play (``advanced.ppa.avg.all``)
  * recruiting pedigree: composite rating, else star count
  * class year: younger prospects (earlier in college) score higher

Inputs that do NOT exist in the data and are therefore NOT used: NFL combine /
athletic testing scores, verified age or birthdate. Height / weight are stored but
are not scored (no position-size baseline exists to compare against).
"""

from __future__ import annotations

from typing import Any, Dict, Mapping, Optional

from modules.coerce import float_nan_to_none as _num

FORMULA_VERSION = 1
LABEL = "Projected"

# College fantasy points (modules.college_scouting.college_fantasy_points rules)
# that earn a full production score, by position. Elite single-season outputs.
PRODUCTION_BENCHMARK = {"QB": 380.0, "RB": 270.0, "WR": 300.0, "TE": 190.0}
# Elite average PPA per play.
PPA_BENCHMARK = {"QB": 0.6, "RB": 0.35, "WR": 0.5, "TE": 0.4}

# Weights when no draft capital exists; renormalised over the components present.
PRE_DRAFT_WEIGHTS = {"production": 0.45, "efficiency": 0.20, "pedigree": 0.20, "class_year": 0.15}
# Once drafted, NFL teams' own evaluation outweighs everything else.
DRAFTED_WEIGHTS = {"draft_capital": 0.80, "production": 0.10, "efficiency": 0.05, "pedigree": 0.05}

_STAR_SCORE = {5: 100.0, 4: 80.0, 3: 55.0, 2: 30.0, 1: 15.0}
_CLASS_YEAR_SCORE = {1: 90.0, 2: 90.0, 3: 75.0, 4: 55.0}
_LAST_PICK = 260


def _clamp(value: float) -> float:
    return max(0.0, min(100.0, value))


def draft_capital_score(draft_round: Any, draft_pick: Any) -> Optional[float]:
    """0-100 from the overall pick (round midpoint when only the round is known)."""

    pick = _num(draft_pick)
    if pick is None or pick < 1:
        rnd = _num(draft_round)
        if rnd is None or rnd < 1 or rnd > 7:
            return None
        pick = (int(rnd) - 1) * 32 + 16
    pick = min(pick, _LAST_PICK)
    return _clamp(100.0 * (1.0 - (pick - 1.0) / _LAST_PICK) ** 1.6)


def _season_points(entry: Mapping[str, Any]) -> Optional[float]:
    # Imported lazily: college_scouting imports this module.
    from modules.college_scouting import college_fantasy_points

    return college_fantasy_points(entry)


def production_score(position: str, seasons: Any) -> Optional[float]:
    """Best of the two newest stored seasons against the position benchmark."""

    bench = PRODUCTION_BENCHMARK.get(position)
    if not bench or not isinstance(seasons, (list, tuple)):
        return None
    dated = [s for s in seasons if isinstance(s, Mapping) and _num(s.get("season")) is not None]
    dated.sort(key=lambda s: -float(s["season"]))
    points = [p for p in (_season_points(s) for s in dated[:2]) if p is not None]
    if not points:
        return None
    return _clamp(100.0 * max(points) / bench)


def efficiency_score(position: str, advanced: Any) -> Optional[float]:
    bench = PPA_BENCHMARK.get(position)
    if not bench or not isinstance(advanced, Mapping):
        return None
    ppa = advanced.get("ppa")
    avg = ppa.get("avg") if isinstance(ppa, Mapping) else None
    value = _num(avg.get("all")) if isinstance(avg, Mapping) else None
    if value is None:
        return None
    return _clamp(100.0 * value / bench)


def pedigree_score(recruiting: Any) -> Optional[float]:
    if not isinstance(recruiting, Mapping):
        return None
    rating = _num(recruiting.get("rating"))
    if rating is not None and 0.5 <= rating <= 1.0:
        return _clamp((rating - 0.7) / 0.3 * 100.0)
    stars = _num(recruiting.get("stars"))
    if stars is not None and int(stars) in _STAR_SCORE:
        return _STAR_SCORE[int(stars)]
    return None


def class_year_score(class_year: Any) -> Optional[float]:
    year = _num(class_year)
    if year is None or year < 1:
        return None
    return _CLASS_YEAR_SCORE.get(int(year), 40.0)


def rate_prospect(prospect: Mapping[str, Any], stats_row: Optional[Mapping[str, Any]] = None) -> Optional[Dict[str, Any]]:
    """Projected rating payload, or None when there is not enough real data to rate.

    A rating needs draft capital, or at least one real college performance signal
    (production or efficiency). Pedigree and class year alone never produce a rating.
    """

    position = str(prospect.get("position") or "").strip().upper()
    row = stats_row or {}
    comps: Dict[str, Optional[float]] = {
        "draft_capital": draft_capital_score(prospect.get("draft_round"), prospect.get("draft_pick")),
        "production": production_score(position, row.get("seasons")),
        "efficiency": efficiency_score(position, row.get("advanced")),
        "pedigree": pedigree_score(row.get("recruiting")),
        "class_year": class_year_score(row.get("class_year")),
    }
    drafted = comps["draft_capital"] is not None
    if not drafted and comps["production"] is None and comps["efficiency"] is None:
        return None
    weights = DRAFTED_WEIGHTS if drafted else PRE_DRAFT_WEIGHTS
    used = {k: v for k, v in comps.items() if v is not None and k in weights}
    total_weight = sum(weights[k] for k in used)
    value = sum(weights[k] * v for k, v in used.items()) / total_weight
    count = len(used)
    confidence = "high" if drafted else ("medium" if count >= 3 else "low")
    return {
        "value": int(round(value)),
        "projected": True,
        "label": LABEL,
        "basis": "draft_capital" if drafted else "college_production",
        "confidence": confidence,
        "components": {k: int(round(v)) for k, v in used.items()},
        # The nominal weights of this formula (percent). When an input is missing the rest are renormalised.
        "weights": {k: int(round(w * 100)) for k, w in weights.items()},
        "formula_version": FORMULA_VERSION,
    }
