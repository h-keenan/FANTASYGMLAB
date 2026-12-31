"""Public "how right were our past verdicts" scorecard.

Aggregates the outcomes the app already records, across all users, into one
anonymous summary by verdict type. Nothing user-specific leaves this module:
only counts, a hit rate and the date span of the graded decisions.

Sources (both already graded on real PPR points by the sweeps):

* ``decision_log`` rows (waiver adds and start/sit calls) with a ready
  ``result``: the recommended side's points minus the alternative's, graded
  after ``decision_log.GRADE_DELAY_DAYS``, whether or not the user followed it.
* confirmed ``trade_outcomes`` rows from our own trade ideas whose ``result_summary`` is ready.

A hit rate is only reported once a type has ``MIN_SAMPLE`` decided (right or
wrong) results; below that the row says "too early" instead of a number.
"""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any

from modules import supabase_http

from modules import decision_log as dl
from modules import trade_outcome_results as tor

MIN_SAMPLE = dl.MIN_TRACK_SAMPLE
FETCH_LIMIT = 2000
# Verdict type -> label shown to people (clients also carry this list).
TYPES: dict[str, str] = {
    "waiver_add": "Waiver adds",
    "start_sit": "Start or sit",
    "trade_idea": "Trades",
}


def _date(value: Any) -> str | None:
    text = str(value or "")[:10]
    return text if len(text) == 10 and text[4] == "-" else None


def _summary(kind: str, items: list[tuple[str, str | None]]) -> dict[str, Any]:
    """items: (outcome, iso date) pairs for one verdict type."""

    right = sum(1 for o, _ in items if o == "right")
    wrong = sum(1 for o, _ in items if o == "wrong")
    decided = right + wrong
    dates = sorted(d for _, d in items if d)
    return {
        "kind": kind,
        "label": TYPES[kind],
        "n": len(items),
        "right": right,
        "wrong": wrong,
        "even": len(items) - decided,
        "hit_rate": round(right / decided, 3) if decided >= MIN_SAMPLE else None,
        "reliability": dl._reliability(decided),
        "first_date": dates[0] if dates else None,
        "last_date": dates[-1] if dates else None,
    }


def build_scorecard(decision_rows: list[Mapping[str, Any]], trade_rows: list[Mapping[str, Any]]) -> dict[str, Any]:
    by_kind: dict[str, list[tuple[str, str | None]]] = {k: [] for k in TYPES}
    for row in decision_rows:
        result = row.get("result") if isinstance(row.get("result"), Mapping) else None
        kind = str(row.get("kind") or "")
        if not result or result.get("status") != "ready" or kind not in dl.GRADED_KINDS:
            continue
        by_kind[kind].append((str(result.get("outcome") or "even"), _date(row.get("shown_at"))))
    for row in trade_rows:
        for item in dl.items_from_trades([row]):
            if item["source"] != "advice":
                continue  # a trade the user dreamed up themselves is not one of our verdicts
            by_kind["trade_idea"].append((item["outcome"], _date(row.get("result_computed_at") or row.get("shared_at"))))
    rows = [_summary(kind, items) for kind, items in by_kind.items()]
    all_items = [pair for items in by_kind.values() for pair in items]
    return {
        "ok": True,
        "min_sample": MIN_SAMPLE,
        "overall": _summary_overall(all_items),
        "types": rows,
    }


def _summary_overall(items: list[tuple[str, str | None]]) -> dict[str, Any]:
    right = sum(1 for o, _ in items if o == "right")
    wrong = sum(1 for o, _ in items if o == "wrong")
    decided = right + wrong
    dates = sorted(d for _, d in items if d)
    return {
        "n": len(items),
        "right": right,
        "wrong": wrong,
        "hit_rate": round(right / decided, 3) if decided >= MIN_SAMPLE else None,
        "reliability": dl._reliability(decided),
        "first_date": dates[0] if dates else None,
        "last_date": dates[-1] if dates else None,
    }


def _get_rows(config: tor.ResultSweepConfig, table: str, params: dict[str, str]) -> list[dict[str, Any]]:
    try:
        response = supabase_http.get(f"{config.url}/rest/v1/{table}", headers=tor._headers(config), params=params, timeout=15)
        rows = response.json() if response.status_code < 400 else []
    except Exception:
        return []
    return [r for r in rows if isinstance(r, dict)] if isinstance(rows, list) else []


def fetch_scorecard(config: tor.ResultSweepConfig) -> dict[str, Any]:
    """Service-role read; fails soft to an empty scorecard."""

    if not config.configured:
        return build_scorecard([], [])
    decisions = _get_rows(
        config,
        dl.DECISION_LOG_TABLE,
        {"select": "kind,shown_at,result", "graded_at": "not.is.null", "kind": f"in.({','.join(dl.GRADED_KINDS)})",
         "order": "shown_at.desc", "limit": str(FETCH_LIMIT)},
    )
    trades = _get_rows(
        config,
        "trade_outcomes",
        {"select": "outcome,trade_summary,result_summary,result_computed_at,shared_at", "outcome": "eq.yes",
         "result_summary->>status": "eq.ready", "result_summary->>basis_version": "not.is.null", "order": "result_computed_at.desc", "limit": str(FETCH_LIMIT)},
    )
    return build_scorecard(decisions, trades)
