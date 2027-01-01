"""Sequential, identity-stitched conversion and abandonment metrics (2026-12).

Pure functions over the same cleaned event rows ``founder_analytics.build_report`` already reads. Aggregates only: no
account key, anon id, email, name, username or league id ever appears in the output (the only strings returned are fixed
event/step names, provider and reason codes, sanitized routes, and attribution tokens that are already stored as props).

Definitions (also in docs/analytics-metric-definitions.md):
  * person       the stitched person id of ``analytics_metrics`` (account key, else anon id resolved through the anon ->
                 account map). A guest who later registers is ONE person.
  * sequential   the MAIN CHAIN is visit, import started, import completed, viewed a league. A person counts at a chain step
                 only if they also reached the previous chain step and the event happened at or after it.
                 ``ever_reached_any_order`` ignores order and is shown beside it.
  * sign-up      measured on its own beside the chain (``in_chain`` false), as distinct persons with a ``signup_completed``
                 event in any order: people register before or after connecting a league, so it cannot sit in the middle of a
                 chain without zeroing everything after it (audit 2026-12-31, findings 1 and 2).
  * import       outcomes are per person per provider: ``completed`` if any completed, else ``failed`` if any failed, else
                 ``abandoned`` (started, nothing else). ``stranded`` = failed and never completed anywhere in the window.
"""

from __future__ import annotations

from collections import Counter, defaultdict
from datetime import datetime, timezone
from typing import Any, Iterable, Mapping

from modules import analytics_metrics as am
from modules import launch_analytics as la

PROVIDERS = tuple(sorted(la.IMPORT_PROVIDERS))
FIRST_LEAGUE_VIEW_EVENTS = frozenset({"dashboard_reached", "first_game_plan_seen", "league_overview_opened"})
# Events whose absence in a window is itself a finding (the measurement layer may be broken or the flow unused).
EXPECTED_EVENTS = (
    "page_view",
    "league_import_started",
    "league_import_completed",
    "league_import_failed",
    "signup_completed",
    "guest_session_started",
    "session_started",
)
# Step keys and their list order are unchanged (an exporter may read them by key or by position). Only the chain
# membership changed: sign-up is listed in its old slot but is not part of the chain (see CHAIN_STEPS).
STEP_LABELS: tuple[tuple[str, str], ...] = (
    ("visit", "Visited (any event)"),
    ("import_started", "Started a league import"),
    ("import_completed", "Completed a league import"),
    ("signup_completed", "Completed sign-up"),
    ("first_league_view", "Viewed a league (Today / Game Plan)"),
)
STANDALONE_STEPS = frozenset({"signup_completed"})
CHAIN_STEPS: tuple[tuple[str, str], ...] = tuple(s for s in STEP_LABELS if s[0] not in STANDALONE_STEPS)
# Onboarding is optional (the connect flow is reachable without it), so it is its own sequential branch rather than a
# mandatory step of the main funnel.
ONBOARDING_BRANCH: tuple[tuple[str, str], ...] = (
    ("onboarding_started", "Saw onboarding"),
    ("onboarding_connect", "Reached the connect step"),
    ("import_started", "Started a league import"),
    ("import_completed", "Completed a league import"),
)
_TOP = 15
AUTH_SIGNUP_SOURCE = "supabase_auth_admin"
AUTH_SIGNUP_BASIS = (
    "Real permanent (non-guest) accounts by Supabase Auth created_at; guests counted separately; "
    "internal/test accounts excluded. Independent of analytics events."
)


def auth_signups_block(account_census: Mapping[str, Any] | None, window_key: str | None) -> dict[str, Any]:
    """Real new permanent accounts for the report window, from the Auth census. Never 0 when Auth is unreadable:
    ``available`` False, a reason, and ``new_permanent_accounts`` None."""

    base: dict[str, Any] = {"source": AUTH_SIGNUP_SOURCE, "basis": AUTH_SIGNUP_BASIS, "window_key": window_key}
    census = account_census if isinstance(account_census, Mapping) else None
    if not census or not census.get("available"):
        reason = (census or {}).get("reason") or "Auth census was not provided for this report."
        return {**base, "available": False, "reason": str(reason), "new_permanent_accounts": None}
    if window_key == "all":
        out = {
            "new_permanent_accounts": census.get("total_permanent"),
            "new_guest_accounts": census.get("total_anonymous"),
            "guest_upgrades": census.get("total_guest_conversions"),
        }
    else:
        win = (census.get("windows") or {}).get(window_key or "")
        if not isinstance(win, Mapping):
            return {
                **base,
                "available": False,
                "reason": f"Auth census has no window {window_key!r}.",
                "new_permanent_accounts": None,
            }
        out = {
            "new_permanent_accounts": win.get("new_permanent"),
            "new_guest_accounts": win.get("new_anonymous"),
            "guest_upgrades": win.get("guest_conversions"),
        }
    block = {**base, "available": True, **out, "generated_at": census.get("generated_at")}
    if census.get("stale"):
        block["stale"] = True
    return block


def _text(value: object) -> str:
    return str(value or "").strip()


def _props(row: Mapping[str, Any]) -> Mapping[str, Any]:
    p = row.get("props")
    return p if isinstance(p, Mapping) else {}


def _event(row: Mapping[str, Any]) -> str:
    return la.normalize_event_name(_text(row.get("event")))


def _platform(row: Mapping[str, Any]) -> str:
    v = _text(_props(row).get("platform")).casefold()
    return v if v in la.CLIENT_PLATFORMS else "web"


def _pct(part: int, whole: int) -> float | None:
    return round(100.0 * part / whole, 1) if whole else None


def _iso(ts: float | None) -> str | None:
    if not ts:
        return None
    return datetime.fromtimestamp(ts, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _token(value: object, limit: int = 60) -> str:
    return _text(value)[:limit]


def _import_provider(row: Mapping[str, Any]) -> str:
    """Provider of an import row. Legacy mobile feature_use league_connect rows carry it in source_surface."""

    props = _props(row)
    for key in ("provider", "source_surface"):
        v = _text(props.get(key)).casefold()
        if v in la.IMPORT_PROVIDERS:
            return v
    return "unknown"


def _import_kind(row: Mapping[str, Any]) -> str:
    """started | completed | failed | '' for the row (new league_import_* events and legacy mobile league_connect)."""

    event = _event(row)
    if event == "league_import_started":
        return "started"
    if event == "league_import_completed":
        return "completed"
    if event == "league_import_failed":
        return "failed"
    props = _props(row)
    if event == "feature_use" and _text(props.get("feature")) == "league_connect":
        action = _text(props.get("action"))
        return action if action in {"completed", "failed"} else ""
    return ""


def _step_keys(row: Mapping[str, Any]) -> list[str]:
    event = _event(row)
    props = _props(row)
    keys: list[str] = []
    if props.get("demo") is not True:
        keys.append("visit")
    if event == "feature_use" and _text(props.get("feature")) == "onboarding":
        keys.append("onboarding_started")
        if _text(props.get("step")) == "connect" and _text(props.get("action")) == "step_viewed":
            keys.append("onboarding_connect")
    kind = _import_kind(row)
    if kind == "started":
        keys.append("import_started")
    elif kind == "completed":
        keys.append("import_completed")
    if event == "signup_completed":
        keys.append("signup_completed")
    if event in FIRST_LEAGUE_VIEW_EVENTS:
        keys.append("first_league_view")
    return keys


def _sequential(
    times: Mapping[str, list[float]], order: tuple[tuple[str, str], ...] = STEP_LABELS
) -> tuple[list[bool], list[bool]]:
    """(sequential_reached, ever_reached) per step in ``order`` for ONE person."""

    seq: list[bool] = []
    ever: list[bool] = []
    prev_ts = float("-inf")
    alive = True
    for key, _label in order:
        stamps = sorted(times.get(key, ()))
        ever.append(bool(stamps))
        if not alive:
            seq.append(False)
            continue
        nxt = next((t for t in stamps if t >= prev_ts), None)
        if nxt is None:
            alive = False
            seq.append(False)
        else:
            prev_ts = nxt
            seq.append(True)
    return seq, ever


def _ts(row: Mapping[str, Any]) -> float:
    try:
        return float(row.get("ts") or 0)
    except (TypeError, ValueError):
        return 0.0


def _channel(first_props: Mapping[str, Any]) -> str:
    src = _token(first_props.get("utm_source"))
    if src:
        return src
    ref = _token(first_props.get("referrer_host"))
    if ref:
        return f"referrer:{ref}"
    return "direct_or_unknown"


def _top(counter: Counter, n: int = _TOP) -> list[dict[str, Any]]:
    return [{"key": k, "count": c} for k, c in counter.most_common(n)]


def build_onboarding_conversion(
    rows: Iterable[Mapping[str, Any]],
    *,
    now: float,
    excluded: Mapping[str, Any] | None = None,
    accounts_available: bool | None = None,
    read_truncated: bool = False,
    account_census: Mapping[str, Any] | None = None,
    window_key: str | None = None,
) -> dict[str, Any]:
    rows = [r for r in rows if isinstance(r, Mapping)]
    links = am.build_identity_links(rows)

    times: dict[str, dict[str, list[float]]] = defaultdict(lambda: defaultdict(list))
    onboarding_steps: dict[str, set[str]] = defaultdict(set)
    first_row: dict[str, Mapping[str, Any]] = {}
    first_pv: dict[str, tuple[float, str]] = {}
    last_pv: dict[str, tuple[float, str]] = {}
    person_platforms: dict[str, set[str]] = defaultdict(set)
    view_platforms: dict[str, set[str]] = defaultdict(set)
    # import facts per person per provider
    imp: dict[str, dict[str, dict[str, Any]]] = defaultdict(lambda: defaultdict(lambda: {"s": 0, "c": 0, "f": 0}))
    fail_reasons: Counter = Counter()
    fail_error_classes: Counter = Counter()
    fail_by_platform: Counter = Counter()
    completed_any: set[str] = set()
    failed_any: set[str] = set()
    event_counts: Counter = Counter()
    per_platform: dict[str, dict[str, Any]] = {
        p: {"events": 0, "persons": set(), "first_ts": None, "last_ts": None, "session_started": 0, "daily": Counter()}
        for p in sorted(la.CLIENT_PLATFORMS)
    }
    signup_methods: Counter = Counter()
    min_ts = None
    max_ts = None

    for row in sorted(rows, key=_ts):
        person = am.person_id(row, links)
        if not person:
            continue
        ts = _ts(row)
        event = _event(row)
        props = _props(row)
        platform = _platform(row)
        event_counts[event] += 1
        min_ts = ts if min_ts is None else min(min_ts, ts)
        max_ts = ts if max_ts is None else max(max_ts, ts)
        first_row.setdefault(person, row)
        person_platforms[person].add(platform)
        bucket = per_platform[platform]
        bucket["events"] += 1
        bucket["persons"].add(person)
        bucket["first_ts"] = ts if bucket["first_ts"] is None else min(bucket["first_ts"], ts)
        bucket["last_ts"] = ts if bucket["last_ts"] is None else max(bucket["last_ts"], ts)
        bucket["daily"][am.day_key(ts)] += 1
        if event == "session_started":
            bucket["session_started"] += 1

        for key in _step_keys(row):
            times[person][key].append(ts)
            if key == "first_league_view":
                view_platforms[person].add(platform)
        if event == "feature_use" and _text(props.get("feature")) == "onboarding" and _text(props.get("action")) == "step_viewed":
            step = _token(props.get("step"), 30)
            if step:
                onboarding_steps[step].add(person)
        if event == "page_view":
            route = _token(props.get("route"), 80)
            if route:
                first_pv.setdefault(person, (ts, route))
                last_pv[person] = (ts, route)
        if event == "signup_completed":
            signup_methods[_token(props.get("signup_method"), 16) or "unknown"] += 1

        kind = _import_kind(row)
        if kind:
            provider = _import_provider(row)
            slot = imp[provider][person]
            if kind == "started":
                slot["s"] += 1
            elif kind == "completed":
                slot["c"] += 1
                completed_any.add(person)
            else:
                slot["f"] += 1
                failed_any.add(person)
                reason = _token(props.get("reason"), 40) or "unspecified"
                fail_reasons[(provider, reason)] += 1
                fail_by_platform[(platform, provider)] += 1
                ec = _token(props.get("error_class"), 40)
                if ec:
                    fail_error_classes[(provider, ec)] += 1

    persons = set(first_row)
    # ---- main chain (visit, import started, import completed, viewed a league) + sign-up on its own
    chain_index = {key: i for i, (key, _label) in enumerate(CHAIN_STEPS)}
    seq_counts = [0] * len(CHAIN_STEPS)
    ever_counts: dict[str, int] = {key: 0 for key, _label in STEP_LABELS}
    for person in persons:
        ptimes = times.get(person, {})
        seq, ever = _sequential(ptimes, CHAIN_STEPS)
        for i, (s_ok, e_ok) in enumerate(zip(seq, ever)):
            seq_counts[i] += int(s_ok)
            ever_counts[CHAIN_STEPS[i][0]] += int(e_ok)
        if ptimes.get("signup_completed"):
            ever_counts["signup_completed"] += 1
    visitors = seq_counts[0]
    steps = []
    for key, label in STEP_LABELS:
        if key in STANDALONE_STEPS:
            n = ever_counts[key]
            steps.append(
                {
                    "step": key,
                    "label": label,
                    "in_chain": False,
                    "persons": n,
                    "ever_reached_any_order": n,
                    "pct_of_previous": None,
                    "pct_of_visitors": _pct(n, visitors),
                    "dropped_vs_previous": None,
                }
            )
            continue
        i = chain_index[key]
        prev = seq_counts[i - 1] if i else None
        steps.append(
            {
                "step": key,
                "label": label,
                "in_chain": True,
                "persons": seq_counts[i],
                "ever_reached_any_order": ever_counts[key],
                "pct_of_previous": _pct(seq_counts[i], prev) if prev else None,
                "pct_of_visitors": _pct(seq_counts[i], visitors),
                "dropped_vs_previous": (prev - seq_counts[i]) if prev is not None else None,
            }
        )
    # ---- "viewed a league" beside the chain: anyone who viewed one (a returning user may have imported before this
    # window, so the chain alone would hide them), per platform. The chain number is the strict one above.
    view_persons: dict[str, set[str]] = {p: set() for p in sorted(la.CLIENT_PLATFORMS)}
    for person, platform_map in view_platforms.items():
        for pf in platform_map:
            view_persons[pf].add(person)
    viewed_any = {p for p in persons if times.get(p, {}).get("first_league_view")}
    league_views = {
        "definition": (
            "Distinct stitched persons who viewed a league home (web Today route, the app's Dashboard screen, Game Plan "
            "seen) in the window, whether or not they imported in the window. Once per person per UTC day per platform."
        ),
        "persons": len(viewed_any),
        "persons_in_chain": seq_counts[chain_index["first_league_view"]],
        "returning_without_import_in_window": len({p for p in viewed_any if not times[p].get("import_completed")}),
        "by_platform": {pf: len(v) for pf, v in view_persons.items()},
    }

    # ---- sign-ups in any order, relative to the first completed import (additive; `persons` above stays strict)
    before = after = never = 0
    for person in persons:
        sign = times.get(person, {}).get("signup_completed")
        if not sign:
            continue
        done = times[person].get("import_completed")
        if not done:
            never += 1
        elif min(sign) <= min(done):
            before += 1
        else:
            after += 1
    signups_any_order = {
        "definition": (
            "Distinct stitched persons with a signup_completed event in the window, in any order relative to their "
            "first completed league import. Event-based (client-reported): a floor, not the real account count; "
            "use auth_signups for that."
        ),
        "persons_total": before + after + never,
        "signed_up_before_import": before,
        "signed_up_after_import": after,
        "signed_up_never_imported": never,
    }
    auth_signups = auth_signups_block(account_census, window_key)

    # ---- onboarding branch (sequential among the people who actually saw onboarding)
    branch_counts = [0] * len(ONBOARDING_BRANCH)
    for person in persons:
        if not times.get(person, {}).get("onboarding_started"):
            continue
        seq, _ever = _sequential(times[person], ONBOARDING_BRANCH)
        for i, reached in enumerate(seq):
            branch_counts[i] += int(reached)
    onboarding_branch = [
        {
            "step": key,
            "label": label,
            "persons": branch_counts[i],
            "pct_of_previous": _pct(branch_counts[i], branch_counts[i - 1]) if i and branch_counts[i - 1] else None,
        }
        for i, (key, label) in enumerate(ONBOARDING_BRANCH)
    ]

    for step in steps:
        if step["step"] == "signup_completed":
            step["auth_new_permanent_accounts"] = auth_signups.get("new_permanent_accounts")
            step["auth_source"] = auth_signups["source"] if auth_signups.get("available") else None
            step["persons_any_order"] = signups_any_order["persons_total"]

    # ---- imports by provider
    by_provider: dict[str, Any] = {}
    stranded_total = 0
    recovered_total = 0
    for provider in sorted(imp):
        slots = imp[provider]
        started = {p for p, v in slots.items() if v["s"]}
        completed = {p for p, v in slots.items() if v["c"]}
        failed = {p for p, v in slots.items() if v["f"]}
        attempted = started | completed | failed
        abandoned = {p for p in started if p not in completed and p not in failed}
        stranded = {p for p in failed if p not in completed_any}
        recovered = {p for p in failed if p in completed_any}
        stranded_total += len(stranded)
        recovered_total += len(recovered)
        by_provider[provider] = {
            "attempted_persons": len(attempted),
            "started_persons": len(started),
            "completed_persons": len(completed),
            "failed_persons": len(failed),
            "abandoned_after_start_persons": len(abandoned),
            "stranded_persons": len(stranded),
            "recovered_after_failure_persons": len(recovered),
            "completion_pct_of_attempted": _pct(len(completed), len(attempted)),
            "failure_reasons": _top(Counter({r: c for (pv, r), c in fail_reasons.items() if pv == provider})),
            "failure_error_classes": _top(Counter({r: c for (pv, r), c in fail_error_classes.items() if pv == provider})),
        }
    # ---- platform coverage / mobile diagnostics
    platforms: dict[str, Any] = {}
    day_cut = am.day_key(now - 13 * 86400)
    for name, b in per_platform.items():
        daily = {d: c for d, c in sorted(b["daily"].items()) if d >= day_cut}
        entry: dict[str, Any] = {
            "events": b["events"],
            "persons": len(b["persons"]),
            "first_event_at": _iso(b["first_ts"]),
            "last_event_at": _iso(b["last_ts"]),
            "session_started_events": b["session_started"],
            "daily_events_last_14d": daily,
        }
        if name in {"ios", "android"}:
            entry["diagnosis"] = (
                "events_present"
                if b["events"]
                else "no_events_in_window: cannot tell 'build not released/installed' from 'not sending' using this data; "
                "check the shipped build has EXPO_PUBLIC_ANALYTICS_ENABLED unset/1 and that a TestFlight/internal tester opened it"
            )
        platforms[name] = entry

    # ---- entry / last observed pages
    entry_pages = Counter(r for _ts_, r in first_pv.values())
    last_pages = Counter(r for _ts_, r in last_pv.values())
    exit_after_single = Counter(
        first_pv[p][1] for p in first_pv if p in last_pv and first_pv[p] == last_pv[p] and p not in completed_any
    )

    # ---- attribution (first-touch props from each person's first row)
    chan_persons: Counter = Counter()
    chan_imported: Counter = Counter()
    chan_signed: Counter = Counter()
    campaign_persons: Counter = Counter()
    has_attr = 0
    for person, row in first_row.items():
        props = _props(row)
        channel = _channel(props)
        if channel != "direct_or_unknown":
            has_attr += 1
        chan_persons[channel] += 1
        if person in completed_any:
            chan_imported[channel] += 1
        if times.get(person, {}).get("signup_completed"):
            chan_signed[channel] += 1
        camp = _token(props.get("utm_campaign"))
        if camp:
            campaign_persons[f"{_token(props.get('utm_source')) or '?'} / {camp}"] += 1
    attribution_rows = [
        {
            "channel": ch,
            "persons": n,
            "import_completed_persons": chan_imported.get(ch, 0),
            "signup_persons": chan_signed.get(ch, 0),
        }
        for ch, n in chan_persons.most_common(20)
    ]

    zero_events = [name for name in EXPECTED_EVENTS if event_counts.get(name, 0) == 0]
    diagnostics: dict[str, Any] = {
        "persons": len(persons),
        "rows_analyzed": len(rows),
        "first_event_at": _iso(min_ts),
        "last_event_at": _iso(max_ts),
        "expected_events_with_zero_rows": zero_events,
        "excluded": dict(excluded or {}),
        "read_truncated": bool(read_truncated),
        "account_acquisition_available": accounts_available,
        "attribution_coverage_pct": _pct(has_attr, len(persons)),
        "notes": [
            "Rows are non-test, non-bot, non-internal. Persons are stitched anon->account; counts are persons, not events.",
            "league_import_* rows written before 2026-12 have no provider (bucketed 'unknown'); ESPN/Yahoo rows from older "
            "web builds had the provider overwritten to platform=web and cannot be recovered.",
            "Mobile (ios/android) rows exist only for builds with analytics enabled; zero rows is 'not installed or not "
            "released' unless TestFlight/internal testers are known to have opened the app.",
        ],
    }
    if zero_events:
        diagnostics["notes"].append("Zero rows for: " + ", ".join(zero_events) + ".")
    return {
        "definitions": "docs/analytics-metric-definitions.md#sequential-conversion-funnel",
        "steps": steps,
        "onboarding_branch": onboarding_branch,
        "onboarding_steps_persons": {k: len(v) for k, v in sorted(onboarding_steps.items())},
        "imports": {
            "by_provider": by_provider,
            "stranded_persons_total": stranded_total,
            "recovered_persons_total": recovered_total,
            "failed_by_platform_provider": [
                {"platform": pf, "provider": pv, "failed_events": c} for (pf, pv), c in sorted(fail_by_platform.items())
            ],
        },
        "league_views": league_views,
        "auth_signups": auth_signups,
        "signups_any_order": signups_any_order,
        "signups": {"events": sum(signup_methods.values()), "by_method_events": dict(sorted(signup_methods.items()))},
        "platforms": platforms,
        "pages": {
            "entry": _top(entry_pages),
            "last_observed": _top(last_pages),
            "single_page_exits_without_import": _top(exit_after_single),
        },
        "attribution": {"by_channel": attribution_rows, "by_campaign": _top(campaign_persons, 20)},
        "diagnostics": diagnostics,
    }
