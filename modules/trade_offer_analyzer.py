"""Canonical incoming-offer Trade Analyzer verdict and share presentation.

Productizes the existing Trade Analyzer fit engine into an accept / decline /
counter decision surface. Does not generate trade ideas or invent valuations.
"""

from __future__ import annotations

from dataclasses import dataclass, replace
from html import escape
from typing import Any, Callable, Mapping, Sequence

from modules import brand_identity, trade_cautions, trade_posture, trade_value_bands
from modules.compact_fantasy_assets import compact_matchup_html
from modules.trade_analyzer_fit import score_asset_value
from modules.trade_visual_language import (
    confidence_cue_html,
    cue_html,
    value_edge_html,
    value_edge_lean_bar_html,
)

# Reused, not duplicated: trade_ideas.py already owns the "is this asset
# untouchable/core/protected" heuristic (tier + score + age thresholds) used
# by its own package-construction search. A real counter-offer generator
# must respect the same guardrail rather than re-deriving a cruder one here.
from modules.trade_ideas import _is_core_or_protected_starter


# Verdict vocabulary and every cut point live in modules.trade_value_bands (the
# one definition the words, badge and colors also read).
VERDICT_SMASH_ACCEPT = trade_value_bands.VERDICT_SMASH_ACCEPT
VERDICT_ACCEPT = trade_value_bands.VERDICT_ACCEPT
VERDICT_FAIR = trade_value_bands.VERDICT_FAIR
VERDICT_COUNTER = trade_value_bands.VERDICT_COUNTER
VERDICT_DECLINE = trade_value_bands.VERDICT_DECLINE
VERDICT_HARD_DECLINE = trade_value_bands.VERDICT_HARD_DECLINE

UI_VERDICT_ACCEPT = trade_value_bands.UI_VERDICT_ACCEPT
UI_VERDICT_DECLINE = trade_value_bands.UI_VERDICT_DECLINE
UI_VERDICT_COUNTER = trade_value_bands.UI_VERDICT_COUNTER
UI_VERDICT_FAIR = trade_value_bands.UI_VERDICT_FAIR

CONFIDENCE_HIGH = "High confidence"
CONFIDENCE_MODERATE = "Moderate confidence"
CONFIDENCE_CLOSE = "Close call"

# Meaningful bands: tiny deltas must not look decisive. Every cut point is a share
# of the deal (modules.trade_value_bands.cuts_for), never an absolute number.


@dataclass(frozen=True)
class OfferVerdict:
    """Decision layer for a user-entered incoming offer."""

    band: str
    ui_verdict: str
    confidence: str
    rationale: str
    value_summary: str
    roster_summary: str
    strategy_summary: str
    risk_summary: str
    counter_guidance: str
    fit_total: int
    value_delta: int
    tone: str  # accept | counter | decline | fair
    counter_action: dict[str, Any] | None = None
    # Concrete alternate packages that would grade as Fair/Accept — see
    # `build_counter_offer_packages`. Empty whenever no clean rebalancing
    # exists (never fabricated); populated by the caller via
    # `with_alternate_packages` since this dataclass has no access to the
    # players dataframe / regrade machinery needed to build them.
    alternate_packages: tuple[dict[str, Any], ...] = ()
    # First-class this-week lineup warnings from the fit engine (see
    # modules.trade_lineup_impact), e.g. "Leaves you without a startable RB".
    lineup_warnings: tuple[dict[str, Any], ...] = ()
    # Heading for `rationale` that matches the verdict's direction, so a
    # losing trade is never headlined "Why this works".
    rationale_label: str = "Why this works"
    # Trade engine v2 (modules.trade_lineup_model). `trade_score` is the ONE
    # number the band, confidence, risk text and counter search derive from:
    # value balance + posture weighting + lineup-points context. Without the
    # model (offseason) it equals `value_delta`. `confidence_pct` is
    # P(the direction of the score is right); `lineup_model` carries the
    # points/uncertainty numbers UI and bot text can cite.
    trade_score: int = 0
    # Larger side's total asset value: the yardstick every cut point of this
    # verdict was scaled to (trade_value_bands.cuts_for).
    deal_size: int = 0
    confidence_pct: float | None = None
    lineup_model: dict[str, Any] | None = None
    # Team posture (modules.trade_posture): who the verdict thinks the user's
    # team is, the one-sentence trade-off for that posture, and the numbers
    # behind it. All additive; absent/empty for old callers and the offseason.
    posture: dict[str, Any] | None = None
    posture_note: str = ""
    posture_assessment: dict[str, Any] | None = None
    # The score-ladder band. Always equal to `band` now that nothing relabels
    # the verdict after the score; kept for clients that already read it.
    score_band: str = ""
    # Structured caution tags (modules.trade_cautions), e.g. the pick-glut
    # tag. Additive; empty for most verdicts.
    cautions: tuple[dict[str, Any], ...] = ()
    # Per-injured-asset timing from the fit engine (modules.trade_analyzer_fit
    # `injury_lines`): estimated weeks out (low/high), listed vs healthy value
    # and the availability cost priced in. Additive; empty when nobody in the
    # package is injured.
    injury_lines: tuple[dict[str, Any], ...] = ()
    # How trade_score is built: {market, injury, fit, total}; the three parts
    # sum exactly to total (modules.trade_analyzer_fit.build_score_breakdown).
    # None when the fit engine did not run.
    score_breakdown: dict[str, int] | None = None

    def to_public_dict(self) -> dict[str, Any]:
        return {
            "band": self.band,
            "ui_verdict": self.ui_verdict,
            "confidence": self.confidence,
            "rationale": self.rationale,
            "value_summary": self.value_summary,
            "roster_summary": self.roster_summary,
            "strategy_summary": self.strategy_summary,
            "risk_summary": self.risk_summary,
            "counter_guidance": self.counter_guidance,
            "fit_total": self.fit_total,
            "value_delta": self.value_delta,
            "tone": self.tone,
            "counter_action": self.counter_action,
            "alternate_packages": [dict(pkg) for pkg in self.alternate_packages],
            "lineup_warnings": [dict(w) for w in self.lineup_warnings],
            "rationale_label": self.rationale_label,
            "trade_score": self.trade_score,
            "deal_size": self.deal_size,
            "confidence_pct": self.confidence_pct,
            "lineup_model": self.lineup_model,
            "posture": self.posture,
            "posture_note": self.posture_note,
            "posture_assessment": self.posture_assessment,
            "score_band": self.score_band or self.band,
            "cautions": [dict(c) for c in self.cautions],
            "injury_lines": [dict(line) for line in self.injury_lines],
            "score_breakdown": dict(self.score_breakdown) if self.score_breakdown else None,
        }

    def with_alternate_packages(
        self, packages: Sequence[Mapping[str, Any]] | None
    ) -> "OfferVerdict":
        """Attach caller-computed alternate packages without touching verdict math."""

        return replace(
            self,
            alternate_packages=tuple(dict(pkg) for pkg in (packages or ())),
        )


def package_signature(
    *,
    partner_roster_id: str,
    send_assets: Sequence[Mapping[str, Any]],
    receive_assets: Sequence[Mapping[str, Any]],
    strategy: str,
    score_field: str,
) -> str:
    """Stable signature so analysis only refreshes when the offer changes."""

    def _asset_key(asset: Mapping[str, Any]) -> str:
        kind = str(asset.get("asset_type") or "")
        if kind == "player":
            return f"p:{asset.get('player_id')}"
        return (
            f"k:{asset.get('season')}:{asset.get('round')}:"
            f"{asset.get('owner_roster_id')}:{asset.get('label')}"
        )

    send_keys = sorted(_asset_key(a) for a in send_assets or ())
    receive_keys = sorted(_asset_key(a) for a in receive_assets or ())
    return "|".join(
        [
            str(partner_roster_id or ""),
            str(strategy or ""),
            str(score_field or ""),
            ",".join(send_keys),
            ",".join(receive_keys),
        ]
    )


def ownership_violations(
    *,
    send_assets: Sequence[Mapping[str, Any]],
    receive_assets: Sequence[Mapping[str, Any]],
    my_roster_id: str,
    partner_roster_id: str,
    ownership_known: bool,
) -> list[str]:
    """Return human warnings for impossible ownership. Never fabricates owners."""

    warnings: list[str] = []
    if not ownership_known:
        warnings.append(
            "League ownership data is incomplete — asset ownership could not be fully verified."
        )
        return warnings

    my_id = str(my_roster_id or "")
    partner_id = str(partner_roster_id or "")
    if not partner_id:
        return warnings

    for asset in send_assets or ():
        owner = str(asset.get("owner_roster_id") or "")
        if owner and my_id and owner != my_id:
            label = str(asset.get("name") or asset.get("label") or "Asset")
            warnings.append(f"You may not own {label} on your send side.")
    for asset in receive_assets or ():
        owner = str(asset.get("owner_roster_id") or "")
        if owner and partner_id and owner != partner_id:
            label = str(asset.get("name") or asset.get("label") or "Asset")
            warnings.append(f"{label} is not on the selected partner roster.")
    receive_owners = {
        str(asset.get("owner_roster_id"))
        for asset in receive_assets or ()
        if asset.get("owner_roster_id") not in (None, "")
    }
    if len(receive_owners) > 1:
        warnings.append("Receive assets must come from one partner team.")
    return warnings


def _fit_total(fit: Mapping[str, Any] | None) -> int:
    components = (fit or {}).get("component_scores")
    if not isinstance(components, dict):
        return 0
    total = 0
    for key in ("value", "lineup", "needs", "age", "draft", "strategy", "injury", "weekly_lineup"):
        try:
            total += int(components.get(key) or 0)
        except (TypeError, ValueError):
            continue
    return total


def _value_direction_label(score: int, deal_size: float | None = None) -> str:
    """The sentence under the verdict: same ladder as the verdict itself."""

    return trade_value_bands.direction_label(score, deal_size)


def _assets_deal_size(
    send_assets: Sequence[Mapping[str, Any]] | None, receive_assets: Sequence[Mapping[str, Any]] | None
) -> float:
    def total(assets: Sequence[Mapping[str, Any]] | None) -> int:
        out = 0
        for a in assets or ():
            try:
                out += int(a.get("score", a.get("value_score", 0)) or 0)
            except (TypeError, ValueError, AttributeError):
                continue
        return out

    return trade_value_bands.deal_size_for(total(send_assets), total(receive_assets))


def build_counter_guidance(
    *,
    band: str,
    value_delta: int,
    send_assets: Sequence[Mapping[str, Any]],
    partner_assets: Sequence[Mapping[str, Any]] | None = None,
    deal_size: float | None = None,
) -> tuple[str, dict[str, Any] | None]:
    """Practical counter copy, plus a machine-actionable version when possible.

    The text alone used to be the only output — every branch below already
    identifies one specific asset before writing it into a sentence. Returns
    that asset too (as `action`) so a caller (mobile's "build the counter"
    button) can apply it to a trade package directly instead of re-parsing
    the sentence. `action` is None whenever the guidance is generic
    (no specific asset identified) — specific assets only when ownership is
    verified, same restraint as the text has always had.
    """

    if band not in {VERDICT_COUNTER, VERDICT_FAIR, VERDICT_DECLINE}:
        return "", None
    if value_delta >= -trade_value_bands.cuts_for(deal_size).edge and band == VERDICT_FAIR:
        return "Preference call — counter only if you want a different shape, not because value is broken.", None

    gap = abs(min(0, int(value_delta)))
    send_sorted = sorted(
        [dict(a) for a in (send_assets or ())],
        key=lambda a: int(a.get("score") or a.get("value_score") or 0),
    )
    if send_sorted:
        weakest = send_sorted[0]
        weak_score = int(weakest.get("score") or weakest.get("value_score") or 0)
        weak_label = str(weakest.get("name") or weakest.get("label") or "").strip()
        if weak_label and weak_score > 0 and gap > 0 and weak_score <= gap * 1.35:
            # `player_id` is this action's generic "which exact asset"
            # slot — for a pick-type asset there's no player_id, so this
            # falls back to `pick_id` (trade_analyzer_assembly.
            # pick_asset_from_mapping's own round-trip identifier) instead
            # of leaving it blank and making a pick-type suggestion
            # unresolvable by the caller.
            action = {
                "action": "remove_from_send",
                "player_id": str(weakest.get("player_id") or weakest.get("pick_id") or ""),
                "asset_type": str(weakest.get("asset_type") or "player"),
                "label": weak_label,
            }
            return f"Remove {weak_label} from your outgoing side.", action

    verified_partner = [
        dict(a)
        for a in (partner_assets or ())
        if a.get("owner_roster_id") not in (None, "")
        and int(a.get("score") or a.get("value_score") or 0) > 0
    ]
    if verified_partner and gap >= 300:
        # Prefer the smallest verified partner asset that roughly covers the gap.
        candidates = sorted(
            verified_partner,
            key=lambda a: abs(int(a.get("score") or a.get("value_score") or 0) - gap),
        )
        pick = candidates[0]
        pick_score = int(pick.get("score") or pick.get("value_score") or 0)
        if 0.55 * gap <= pick_score <= 1.6 * gap:
            label = str(pick.get("name") or pick.get("label") or "").strip()
            if label:
                # Same pick_id fallback as the remove_from_send branch
                # above — `partner_assets` is player-only today (see
                # services/mobile_api_service.py's post_trade_analyzer),
                # but this stays correct for whenever a partner's own pick
                # is included in that pool too.
                action = {
                    "action": "add_to_receive",
                    "player_id": str(pick.get("player_id") or pick.get("pick_id") or ""),
                    "asset_type": str(pick.get("asset_type") or "player"),
                    "label": label,
                }
                return f"Ask for {label} (verified on their roster) or equivalent value.", action

    if gap < 500:
        return "Ask for a small sweetener or trim your lowest outgoing piece.", None
    if gap < 1500:
        return "Ask for a future 2nd or equivalent value.", None
    return "Ask for a first-round equivalent or remove a major piece from your side.", None


# Bands where a real alternate package is worth generating — never for
# FAIR/ACCEPT (nothing to fix) and never SMASH_ACCEPT.
COUNTER_PACKAGE_BANDS = {VERDICT_COUNTER, VERDICT_DECLINE, VERDICT_HARD_DECLINE}

_FAVORABLE_TONES = {"accept", "fair"}


def _asset_identity(asset: Mapping[str, Any]) -> str:
    if str(asset.get("asset_type") or "player") == "pick":
        return (
            f"pick:{asset.get('season')}:{asset.get('round')}:"
            f"{asset.get('owner_roster_id')}:{asset.get('label') or asset.get('name')}"
        )
    return f"player:{asset.get('player_id') or asset.get('label') or asset.get('name')}"


def _asset_label(asset: Mapping[str, Any]) -> str:
    return str(asset.get("name") or asset.get("label") or "Asset").strip() or "Asset"


def _asset_score(asset: Mapping[str, Any]) -> int:
    try:
        return int(asset.get("score") if asset.get("score") is not None else asset.get("value_score") or 0)
    except (TypeError, ValueError):
        return 0


def _rank_addition_candidates(
    pool: Sequence[Mapping[str, Any]],
    *,
    exclude_identities: set[str],
    gap: int,
    need_positions: Sequence[str] | None,
    limit: int = 6,
) -> list[dict[str, Any]]:
    """Rank pool assets as sweetener candidates: real, owned, not untouchable.

    Never proposes an asset that isn't actually on the pool roster (the pool
    itself is the caller's verified asset list — nothing here invents an
    asset), and never proposes a core/protected asset — same guardrail
    trade_ideas.py's own automatic package construction uses
    (`_is_core_or_protected_starter`).
    """

    needs = {str(pos).upper() for pos in (need_positions or ())}
    scored: list[tuple[int, int, int, dict[str, Any]]] = []
    for asset in pool or ():
        if not isinstance(asset, Mapping):
            continue
        candidate = dict(asset)
        identity = _asset_identity(candidate)
        if identity in exclude_identities:
            continue
        score = _asset_score(candidate)
        if score <= 0:
            continue
        if _is_core_or_protected_starter(candidate):
            continue
        need_bonus = 0
        if needs and str(candidate.get("position") or "").upper() not in needs:
            need_bonus = 1
        closeness = abs(score - gap)
        scored.append((need_bonus, closeness, -score, candidate))
    scored.sort(key=lambda item: (item[0], item[1]))
    return [item[3] for item in scored[:limit]]


def _package_entry(
    *,
    label: str,
    send_assets: Sequence[Mapping[str, Any]],
    receive_assets: Sequence[Mapping[str, Any]],
    verdict: "OfferVerdict",
    clears_bar: bool = True,
    baseline_points: float | None = None,
) -> dict[str, Any]:
    points = ((verdict.lineup_model or {}).get("points") or {}).get("ros_delta")
    why = f"Grades {verdict.ui_verdict}"
    if isinstance(points, (int, float)):
        why += f" with {points:+.1f} lineup pts over the rest of the season"
        if isinstance(baseline_points, (int, float)) and points > baseline_points:
            why += f" (up from {baseline_points:+.1f})"
    why += "." if clears_bar else ", closer than your offer but not yet fair."
    return {
        "why": why,
        "clears_bar": clears_bar,
        "label": label,
        "send_assets": [dict(a) for a in send_assets],
        "receive_assets": [dict(a) for a in receive_assets],
        "band": verdict.band,
        "ui_verdict": verdict.ui_verdict,
        "confidence": verdict.confidence,
        "value_delta": verdict.value_delta,
        "trade_score": verdict.trade_score,
        "confidence_pct": verdict.confidence_pct,
        "lineup_points_delta": ((verdict.lineup_model or {}).get("points") or {}).get("ros_delta"),
    }


def build_counter_offer_packages(
    *,
    band: str,
    value_delta: int,
    send_assets: Sequence[Mapping[str, Any]],
    receive_assets: Sequence[Mapping[str, Any]],
    my_asset_pool: Sequence[Mapping[str, Any]] | None,
    partner_asset_pool: Sequence[Mapping[str, Any]] | None,
    regrade: Callable[
        [Sequence[Mapping[str, Any]], Sequence[Mapping[str, Any]]], "OfferVerdict | None"
    ],
    my_needs: Sequence[str] | None = None,
    max_packages: int = 3,
    baseline_lineup_points: float | None = None,
) -> list[dict[str, Any]]:
    """Generate 2-3 concrete alternate packages for an unfavorable offer.

    Reuses `trade_ideas.py`'s own package-construction guardrails
    (`_is_core_or_protected_starter`) instead of a second, cruder notion of
    "untouchable," and reuses the exact same scoring/verdict pipeline the
    original offer was graded on (`regrade` — a caller-supplied closure
    wrapping `trade_analyzer_fit.evaluate_trade_analyzer_fit` +
    `decide_offer_verdict`) so a candidate is only ever returned once it
    genuinely regrades as Fair/Accept, never because it "looks" better.

    Stays close to the original offer's spirit per design: every candidate
    is the original package with ONE (or, as a last resort, two) real
    asset(s) added/removed — never an unrelated wholesale rebuild. Real
    assets only: additions are drawn strictly from `my_asset_pool` /
    `partner_asset_pool`, which callers build from the two rosters' actual
    holdings, and additions never include anything `_is_core_or_protected_starter`
    flags. Never fabricates a candidate that doesn't actually clear the
    bar — if nothing found here regrades as Fair/Accept, returns [].
    """

    if band not in COUNTER_PACKAGE_BANDS or regrade is None:
        return []

    # A COUNTER can come from lineup/roster fit even when raw value is not
    # negative; still search, with a minimal gap for sweetener sizing.
    gap = max(abs(min(0, int(value_delta))), 1)
    baseline_points = (
        baseline_lineup_points if isinstance(baseline_lineup_points, (int, float)) else None
    )
    near: list[dict[str, Any]] = []

    send_list = [dict(a) for a in (send_assets or ())]
    receive_list = [dict(a) for a in (receive_assets or ())]
    receive_ids = {_asset_identity(a) for a in receive_list}

    results: list[dict[str, Any]] = []
    seen_signatures: set[tuple[str, str]] = set()
    # Trade engine v2: when candidates are graded by the lineup model, every
    # candidate is scored (not just the first few that clear the bar) and the
    # packages returned are the ones that maximize the same trade_score the
    # verdict used, subject to the partner still seeing a roughly fair market
    # balance. Legacy (no model) keeps the first-clear-the-bar behaviour.
    state = {"model": False, "regrades": 0}
    max_regrades = 20

    def _cap() -> int:
        return max_packages * 3 if state["model"] else max_packages

    def _record(candidate_send, candidate_receive, label) -> bool:
        sig = (
            ",".join(sorted(_asset_identity(a) for a in candidate_send)),
            ",".join(sorted(_asset_identity(a) for a in candidate_receive)),
        )
        if sig in seen_signatures or state["regrades"] >= max_regrades:
            return False
        state["regrades"] += 1
        verdict = regrade(candidate_send, candidate_receive)
        if verdict is not None and getattr(verdict, "lineup_model", None):
            state["model"] = True
            if verdict.value_delta > trade_value_bands.cuts_for(getattr(verdict, 'deal_size', None) or None).accept:
                # The partner would be giving up clearly more market value
                # than they get: not a package they can say yes to.
                return False
        if verdict is None:
            return False
        if verdict.tone not in _FAVORABLE_TONES:
            # Not acceptable as-is, but remember it when it is a real
            # improvement on the original offer (honest fallback).
            if verdict.tone == "counter" and verdict.trade_score > int(value_delta):
                seen_signatures.add(sig)
                near.append(
                    _package_entry(
                        label=label,
                        send_assets=candidate_send,
                        receive_assets=candidate_receive,
                        verdict=verdict,
                        clears_bar=False,
                        baseline_points=baseline_points,
                    )
                )
            return False
        seen_signatures.add(sig)
        results.append(
            _package_entry(
                label=label,
                send_assets=candidate_send,
                receive_assets=candidate_receive,
                verdict=verdict,
                baseline_points=baseline_points,
            )
        )
        return True

    # Strategy 1: trim the weakest outgoing piece — the smallest possible
    # change, and the one closest to the original offer's spirit. Removing
    # an asset from your own send side is always legal (you never owe
    # anything you no longer offer), so no untouchable filter applies here.
    trimmed_asset: dict[str, Any] | None = None
    if len(send_list) > 1:
        by_score = sorted(send_list, key=_asset_score)
        for weakest in by_score[:2]:
            if len(results) >= _cap():
                break
            candidate_send = [a for a in send_list if _asset_identity(a) != _asset_identity(weakest)]
            if not candidate_send:
                continue
            if _record(candidate_send, receive_list, f"Remove {_asset_label(weakest)} from your side"):
                if trimmed_asset is None:
                    trimmed_asset = weakest
                continue
            if trimmed_asset is None:
                trimmed_asset = weakest

    # Strategy 1b: swap the weakest outgoing piece for a cheaper one from
    # your own bench — for a single-asset send (trimming would leave
    # nothing to send) or whenever a same-shape substitution reads more
    # naturally than dropping a piece outright. Only ever proposes a
    # cheaper replacement (the point is reducing outgoing value, not
    # restructuring it), drawn strictly from `my_asset_pool` (real, owned
    # assets only) and never a protected/untouchable one.
    if len(results) < _cap() and send_list and my_asset_pool:
        weakest = min(send_list, key=_asset_score)
        weakest_score = _asset_score(weakest)
        bench_candidates = _rank_addition_candidates(
            my_asset_pool,
            exclude_identities={_asset_identity(a) for a in send_list},
            gap=gap,
            need_positions=None,
            limit=6,
        )
        for candidate in bench_candidates:
            if len(results) >= _cap():
                break
            if _asset_score(candidate) >= weakest_score:
                continue
            candidate_send = [
                a for a in send_list if _asset_identity(a) != _asset_identity(weakest)
            ] + [candidate]
            _record(
                candidate_send,
                receive_list,
                f"Send {_asset_label(candidate)} instead of {_asset_label(weakest)}",
            )

    # Strategy 2: ask for one real sweetener from the partner's actual
    # roster — ranked toward filling one of your real needs, never a
    # protected/untouchable partner asset.
    if len(results) < _cap():
        candidates = _rank_addition_candidates(
            partner_asset_pool or (),
            exclude_identities=receive_ids,
            gap=gap,
            need_positions=my_needs,
            limit=6,
        )
        for candidate in candidates:
            if len(results) >= _cap():
                break
            candidate_receive = receive_list + [candidate]
            _record(send_list, candidate_receive, f"Ask for {_asset_label(candidate)} too")

    # Strategy 3 (last resort, only if nothing above cleared the bar): a
    # combined change — trim the weakest outgoing piece AND ask for one
    # small partner sweetener at the same time. Only tried when the
    # single-asset adjustments above weren't enough to close the gap; still
    # exactly the original package plus/minus real, owned assets.
    if not results and trimmed_asset is not None:
        candidate_send = [a for a in send_list if _asset_identity(a) != _asset_identity(trimmed_asset)]
        if candidate_send:
            candidates = _rank_addition_candidates(
                partner_asset_pool or (),
                exclude_identities=receive_ids,
                gap=gap,
                need_positions=my_needs,
                limit=4,
            )
            for candidate in candidates:
                if len(results) >= _cap():
                    break
                candidate_receive = receive_list + [candidate]
                _record(
                    candidate_send,
                    candidate_receive,
                    f"Remove {_asset_label(trimmed_asset)}, ask for {_asset_label(candidate)}",
                )

    if state["model"]:
        results.sort(key=lambda entry: -int(entry.get("trade_score") or 0))
    if not results and near:
        near.sort(key=lambda entry: -int(entry.get("trade_score") or 0))
        return near[:2]
    return results[:max_packages]


def _rationale_label(tone: str, value_delta: int) -> str:
    if tone == "accept":
        return "Why this works" if value_delta >= 0 else "Why it still works"
    if tone == "fair":
        return "Why it's close"
    if tone == "counter":
        return "Why it needs changes"
    return "Why it doesn't work"


def _startable_candidates(
    assets: Sequence[Mapping[str, Any]] | None, position: str, limit: int = 2
) -> list[dict[str, Any]]:
    """Verified partner players at `position` who could actually start (not
    ruled out, not on a listed injury), best value first."""

    from modules import target_viability
    from modules.injury_status import category as injury_level, is_ruled_out

    out = []
    for asset in assets or ():
        if str(asset.get("asset_type") or "player") != "player":
            continue
        if str(asset.get("position") or "").upper() != position:
            continue
        if asset.get("owner_roster_id") in (None, ""):
            continue
        status, injury = str(asset.get("status") or ""), str(asset.get("injury_status") or "")
        if is_ruled_out(status, injury) or injury_level(status, injury) != "healthy":
            continue
        if target_viability.enabled() and target_viability.role_factor(asset)[0] < 1.0:
            # A lineup fix must be someone who actually plays: a buried depth-chart player (shared role check) is not.
            continue
        if int(asset.get("score") or asset.get("value_score") or 0) <= 0:
            continue
        out.append(dict(asset))
    out.sort(key=lambda a: int(a.get("score") or a.get("value_score") or 0))
    # Prefer a modest piece (the cheaper startable options) before a star.
    return out[:limit]


def lineup_fix_guidance(
    warnings: Sequence[Mapping[str, Any]],
    *,
    partner_assets: Sequence[Mapping[str, Any]] | None = None,
    waiver_options: Mapping[str, Sequence[str]] | None = None,
    pickup: Mapping[str, Any] | None = None,
) -> tuple[str, dict[str, Any] | None]:
    """Concrete ways to close a lineup hole (the model's worst position, or a
    this-week critical warning)."""

    critical = [w for w in warnings if w.get("severity") == "critical"]
    if not critical:
        return "", None
    warning = critical[0]
    pos = str(warning.get("position") or "")
    parts: list[str] = []
    action: dict[str, Any] | None = None
    candidates = _startable_candidates(partner_assets, pos)
    if candidates:
        names = " or ".join(str(c.get("name") or c.get("label") or "") for c in candidates if c.get("name") or c.get("label"))
        parts.append(f"Ask for a startable {pos} back, such as {names} (verified on their roster)")
        top = candidates[0]
        action = {
            "action": "add_to_receive",
            "player_id": str(top.get("player_id") or ""),
            "asset_type": "player",
            "label": str(top.get("name") or top.get("label") or ""),
        }
    else:
        parts.append(f"Ask for a startable {pos} back in the deal")
    waiver = [n for n in (waiver_options or {}).get(pos, ()) if n][:3]
    if pickup and str(pickup.get("position") or "") == pos and pickup.get("name"):
        name = str(pickup["name"])
        waiver = [name] + [n for n in waiver if n != name]
    if waiver:
        parts.append(f"or pick up a free-agent {pos} first ({', '.join(waiver)})")
    parts.append(f"or hold off until you have another {pos} you can start")
    return ", ".join(parts) + ".", action


def decide_offer_verdict(
    fit: Mapping[str, Any] | None,
    *,
    send_assets: Sequence[Mapping[str, Any]] | None = None,
    receive_assets: Sequence[Mapping[str, Any]] | None = None,
    partner_assets: Sequence[Mapping[str, Any]] | None = None,
    waiver_options: Mapping[str, Sequence[str]] | None = None,
    pick_context: Mapping[str, Any] | None = None,
) -> OfferVerdict:
    """Map fit-engine outputs into a restrained accept/decline/counter verdict.

    ``pick_context`` (modules.trade_cautions.build_pick_context): the picks the
    team already holds; enables the pick-glut caution. Absent = no caution."""

    fit = dict(fit or {})
    value_delta = int(fit.get("value_delta") or 0)
    fit_total = _fit_total(fit)
    explanation = str(fit.get("explanation") or "").strip()
    lineup_summary = str(fit.get("lineup_summary") or "").strip()
    strategy_summary = str(fit.get("strategy_summary") or "").strip()
    risk_summary = str(fit.get("injury_summary") or "Risk context stays close to neutral.").strip()
    roster_fit = str(fit.get("roster_fit_verdict") or "").strip()

    lineup_model = fit.get("lineup_model") if isinstance(fit.get("lineup_model"), Mapping) else None
    lineup_model = dict(lineup_model) if lineup_model else None
    posture = fit.get("posture") if isinstance(fit.get("posture"), Mapping) else None
    posture = dict(posture) if posture else None
    posture_assessment = fit.get("posture_assessment") if isinstance(fit.get("posture_assessment"), Mapping) else None
    posture_assessment = dict(posture_assessment) if posture_assessment else None
    window_overrules = False
    trade_score = int(fit.get("trade_score", value_delta)) if lineup_model else value_delta
    deal_size = float(fit.get("deal_size") or 0) or _assets_deal_size(send_assets, receive_assets)
    cuts = trade_value_bands.cuts_for(deal_size or None)
    # Close band first — tiny edges should not scream ACCEPT/DECLINE.
    close_value = abs(value_delta) < cuts.close
    close_fit = -1 <= fit_total <= 2

    if lineup_model is not None:
        # One number decides: the posture- and lineup-aware trade score.
        scored = trade_value_bands.band_for_score(trade_score, deal_size)
        band, ui, tone = scored.verdict, scored.ui_verdict, scored.tone
        # The posture cost is already a term of trade_score, so band, UI verdict
        # and tone are the rung it lands in, nothing is relabelled afterwards.
        # Whether the market value alone would have said accept is reported
        # separately (words only), see trade_posture.window_overrules_value.
        window_overrules = trade_posture.window_overrules_value(value_delta, trade_score, posture_assessment, deal_size)
    elif value_delta >= cuts.smash and fit_total >= 4:
        band = VERDICT_SMASH_ACCEPT
        ui = UI_VERDICT_ACCEPT
        tone = "accept"
    elif value_delta >= cuts.accept and fit_total >= 2:
        band = VERDICT_ACCEPT
        ui = UI_VERDICT_ACCEPT
        tone = "accept"
    elif value_delta >= cuts.edge and fit_total >= 4:
        band = VERDICT_ACCEPT
        ui = UI_VERDICT_ACCEPT
        tone = "accept"
    elif value_delta <= cuts.hard and fit_total <= -3:
        band = VERDICT_HARD_DECLINE
        ui = UI_VERDICT_DECLINE
        tone = "decline"
    elif value_delta <= cuts.decline or fit_total <= -4:
        band = VERDICT_DECLINE
        ui = UI_VERDICT_DECLINE
        tone = "decline"
    elif value_delta <= cuts.counter and fit_total <= 1:
        band = VERDICT_COUNTER
        ui = UI_VERDICT_COUNTER
        tone = "counter"
    elif close_value and close_fit:
        band = VERDICT_FAIR
        ui = UI_VERDICT_FAIR
        tone = "fair"
    elif value_delta < 0 and fit_total <= 0:
        band = VERDICT_COUNTER
        ui = UI_VERDICT_COUNTER
        tone = "counter"
    elif value_delta > 0 and fit_total >= 0:
        band = VERDICT_ACCEPT
        ui = UI_VERDICT_ACCEPT
        tone = "accept"
    else:
        band = VERDICT_FAIR
        ui = UI_VERDICT_FAIR
        tone = "fair"

    # Caution tags (modules.trade_cautions): words plus, at most, a ONE-step
    # step-down of a positive label. The numbers and the score never change.
    cautions, softened_band = trade_cautions.apply_cautions(
        band,
        trade_cautions.pick_glut(posture, send_assets, receive_assets, pick_context, posture_assessment),
    )
    soften = softened_band != band
    if soften:
        ui = softened_band if softened_band == trade_cautions.VERDICT_LEAN_ACCEPT else UI_VERDICT_ACCEPT
        band, tone = softened_band, "accept"

    lineup_warnings = tuple(dict(w) for w in (fit.get("lineup_warnings") or ()) if isinstance(w, Mapping))
    has_critical_hole = any(w.get("severity") == "critical" for w in lineup_warnings)
    if has_critical_hole and lineup_model is None and tone in {"accept", "fair"}:
        # Leaving a starting slot empty this week is never an "accept as
        # offered" or a coin-flip: it needs a fix first.
        band, ui, tone = VERDICT_COUNTER, UI_VERDICT_COUNTER, "counter"

    confidence_pct = None
    if lineup_model is not None:
        # Computed from the score's own uncertainty (injury timing, projection
        # spread, market-value noise), not from fixed steps.
        confidence = str(lineup_model.get("confidence_label") or CONFIDENCE_MODERATE)
        confidence_pct = lineup_model.get("confidence_pct")
    elif band in {VERDICT_SMASH_ACCEPT, VERDICT_HARD_DECLINE}:
        confidence = CONFIDENCE_HIGH
    elif band == VERDICT_FAIR or (close_value and abs(fit_total) <= 2):
        confidence = CONFIDENCE_CLOSE
    elif abs(value_delta) >= -cuts.decline or abs(fit_total) >= 4:
        confidence = CONFIDENCE_HIGH
    else:
        confidence = CONFIDENCE_MODERATE

    if lineup_model is not None:
        pass
    elif has_critical_hole and confidence == CONFIDENCE_CLOSE:
        confidence = CONFIDENCE_MODERATE
    elif has_critical_hole and confidence == CONFIDENCE_HIGH and tone == "counter":
        confidence = CONFIDENCE_MODERATE

    if explanation:
        rationale = explanation
    elif band in {VERDICT_ACCEPT, VERDICT_SMASH_ACCEPT, trade_cautions.VERDICT_LEAN_ACCEPT}:
        rationale = "The package improves your side enough to take as offered."
    elif band in {VERDICT_DECLINE, VERDICT_HARD_DECLINE}:
        rationale = "The cost outweighs the return for your roster and strategy."
    elif band == VERDICT_COUNTER:
        rationale = "Close enough to engage, but not strong enough to accept as-is."
    else:
        rationale = "This is a preference call — either side can be right."

    counter, counter_action = build_counter_guidance(
        band=band,
        value_delta=trade_score,
        send_assets=send_assets or (),
        partner_assets=partner_assets,
        deal_size=deal_size,
    )
    if band == VERDICT_FAIR and not counter:
        counter = ""
    if window_overrules:
        counter, counter_action = (
            "Keep the value without the lineup hit: ask for a player who starts for you in place of the "
            "pick or prospect, or keep your top lineup piece out of the deal.",
            None,
        )
    hole_warnings = list(lineup_warnings) if has_critical_hole else []
    if lineup_model is not None:
        hole_warnings = []
        worst = lineup_model.get("worst_position")
        if worst and tone in {"counter", "decline"}:
            hole_warnings = [{"severity": "critical", "position": worst}]
    if hole_warnings:
        fix_text, fix_action = lineup_fix_guidance(
            hole_warnings,
            partner_assets=partner_assets,
            waiver_options=waiver_options,
            pickup=(lineup_model or {}).get("pickup"),
        )
        if fix_text:
            counter = fix_text if not counter else f"{fix_text} Value-wise: {counter}"
            counter_action = fix_action or counter_action

    # Words, badge and colors read the SAME score the verdict was decided
    # from (trade_score; the posture-adjusted value_delta when there is no
    # lineup model), never the raw asset delta (audit C1b).
    value_summary = _value_direction_label(trade_score, deal_size)
    if soften:
        # "You win big on value" under a label that now reads ACCEPT would
        # contradict it; say the ACCEPT rung's sentence (the number is intact).
        value_summary = trade_value_bands.band_by_id("accept").direction_label
    if window_overrules or (
        posture_assessment
        and posture_assessment.get("adjustment", 0) < 0
        and trade_value_bands.band_for_score(value_delta, deal_size).id in {"smash", "accept", "edge_you"}
        and trade_value_bands.band_for_score(trade_score, deal_size).id in {"counter", "decline", "hard"}
    ):
        # The verdict was pulled down by posture, not by the market: the line
        # under it must still say what the market value is.
        value_summary = _value_direction_label(value_delta, deal_size)
    roster_summary = lineup_summary or (f"Roster fit: {roster_fit}." if roster_fit else "Roster impact is limited.")
    if not strategy_summary:
        strategy_summary = "Strategy fit is mixed for your current plan."

    caution = trade_posture.young_core_for_picks_caution(posture, send_assets, receive_assets)
    if caution:
        risk_summary = f"{caution} {risk_summary}" if risk_summary and "close to neutral" not in risk_summary else caution

    return OfferVerdict(
        band=band,
        ui_verdict=ui,
        confidence=confidence,
        rationale=rationale,
        value_summary=value_summary,
        roster_summary=roster_summary,
        strategy_summary=strategy_summary,
        risk_summary=risk_summary,
        counter_guidance=counter,
        fit_total=fit_total,
        value_delta=value_delta,
        tone=tone,
        counter_action=counter_action,
        lineup_warnings=lineup_warnings,
        rationale_label="The trade-off" if window_overrules else _rationale_label(tone, trade_score),
        trade_score=trade_score,
        deal_size=int(round(deal_size)),
        confidence_pct=confidence_pct,
        lineup_model=lineup_model,
        posture=posture,
        posture_note=str(fit.get("posture_note") or ""),
        posture_assessment=posture_assessment,
        score_band=band,
        cautions=tuple(cautions),
        injury_lines=tuple(
            dict(line) for line in (fit.get("injury_lines") or ()) if isinstance(line, Mapping) and line.get("player_id")
        ),
        score_breakdown=(
            dict(fit["score_breakdown"]) if isinstance(fit.get("score_breakdown"), Mapping) else None
        ),
    )


def _asset_lines_html(assets: Sequence[Mapping[str, Any]]) -> str:
    if not assets:
        return "<div class='toa-asset toa-asset-empty'>None selected</div>"
    rows: list[str] = []
    for asset in assets:
        kind = str(asset.get("asset_type") or "player")
        name = escape(str(asset.get("name") or asset.get("label") or "Asset"))
        if kind == "pick":
            season = asset.get("season")
            rnd = asset.get("round")
            meta_bits = []
            if season not in (None, ""):
                meta_bits.append(str(season))
            if rnd not in (None, ""):
                meta_bits.append(f"Round {rnd}")
            meta = escape(" · ".join(meta_bits) if meta_bits else "Draft pick")
            rows.append(
                f"<div class='toa-asset toa-asset-pick'><div class='toa-asset-name'>{name}</div>"
                f"<div class='toa-asset-meta'>{meta}</div></div>"
            )
            continue
        pos = str(asset.get("position") or "").upper()
        team = str(asset.get("team") or "")
        age = asset.get("age")
        meta_bits = [bit for bit in (pos, team) if bit]
        if age not in (None, ""):
            try:
                meta_bits.append(f"Age {int(float(age))}")
            except (TypeError, ValueError):
                pass
        meta = escape(" · ".join(meta_bits) if meta_bits else "Player")
        rows.append(
            f"<div class='toa-asset toa-asset-player'><div class='toa-asset-name'>{name}</div>"
            f"<div class='toa-asset-meta'>{meta}</div></div>"
        )
    return "".join(rows)


def _alternate_packages_html(packages: Sequence[Mapping[str, Any]]) -> str:
    """Real "try this instead" packages — same player-identity rendering
    (`compact_matchup_html`) already used for the actual send/receive
    matchup above, never a bespoke row. Empty whenever no clean rebalancing
    was found (see `build_counter_offer_packages`), in which case this
    renders nothing and the honest text-only `counter_guidance` cue stands
    alone — never a fabricated placeholder.
    """

    if not packages:
        return ""
    cards: list[str] = []
    for pkg in packages:
        label = escape(str(pkg.get("label") or "Alternate package"))
        band = escape(str(pkg.get("ui_verdict") or pkg.get("band") or ""))
        matchup = compact_matchup_html(
            pkg.get("send_assets") or (),
            pkg.get("receive_assets") or (),
            send_label="You send",
            receive_label="You receive",
            size="chip",
            show_value=True,
        )
        cards.append(
            "<div class='toa-alt-package'>"
            "<div class='toa-alt-package-head'>"
            f"<span class='toa-alt-package-label'>{label}</span>"
            f"<span class='toa-alt-package-band'>{band}</span>"
            "</div>"
            f"{matchup}"
            "</div>"
        )
    return (
        "<div class='toa-alt-packages'>"
        "<div class='toa-alt-packages-title'>Try this instead</div>"
        + "".join(cards)
        + "</div>"
    )


def build_offer_result_card_html(
    verdict: OfferVerdict,
    *,
    send_assets: Sequence[Mapping[str, Any]],
    receive_assets: Sequence[Mapping[str, Any]],
    league_name: str = "",
    format_label: str = "",
    strategy_label: str = "",
    partner_name: str = "",
) -> str:
    """Screenshot-first result card — no controls, no debug, branded."""

    tone = escape(verdict.tone)
    ui = escape(verdict.ui_verdict)
    band = escape(verdict.band)
    value_summary = escape(verdict.value_summary)
    context_bits = [bit for bit in (league_name, format_label, strategy_label) if bit]
    context = escape(" · ".join(context_bits))
    partner = escape(partner_name) if partner_name else ""
    band_note = "" if band == ui else f"<div class='toa-band'>{band}</div>"
    partner_line = f"<div class='toa-partner'>vs {partner}</div>" if partner else ""
    context_line = f"<div class='toa-context'>{context}</div>" if context else ""
    delta = int(verdict.value_delta)
    if delta > 0:
        edge_label = f"+{delta}"
    elif delta < 0:
        edge_label = f"-{abs(delta)}"
    else:
        edge_label = "Even"
    # Full, untruncated per-side totals — send_assets/receive_assets here are
    # the actual user-entered offer (no compact_package truncation), and
    # score_asset_value is the exact same per-asset scorer value_delta is
    # itself summed from (modules/trade_analyzer_fit.py). So this bar can use
    # the real send/receive split rather than mobile's net-delta-only
    # approximation (mobile's API truncates each side to 3 assets before
    # scoring reaches the client).
    send_total = sum(score_asset_value(asset) for asset in send_assets)
    receive_total = sum(score_asset_value(asset) for asset in receive_assets)
    lean_bar_html = value_edge_lean_bar_html(send_total, receive_total, extra_class="toa-value-lean")
    # Wrapped in its own elevated panel (.toa-trade-zone) so the actual trade
    # — the two give/receive boxes — reads as visually separate from the
    # analysis content below it (value bar, why/confidence/risk, more
    # detail), which otherwise all shares this card's one flat background
    # (coridian_: "everything is pretty much just on the gray or lighter
    # gray background"). Scoped to this card only, not compact_matchup_html
    # itself: Trade Hub's own idea cards and GM Plan/Dashboard's give/get
    # teasers use a different renderer (game_plan_trade_visual_html /
    # game_plan_top_priority_trade_html) and a different, already-dense
    # compact-list context the product owner did not flag tonight.
    matchup = (
        "<div class='toa-trade-zone'>"
        + compact_matchup_html(
            send_assets,
            receive_assets,
            send_label="You send",
            receive_label="You receive",
            size="standard",
            show_value=True,
        )
        + "</div>"
    )
    risk_cue = cue_html("risk", verdict.risk_summary)
    why_cue = cue_html("why", verdict.rationale, label=verdict.rationale_label)
    # The one thing a COUNTER/DECLINE/FAIR-with-counter reader actually needs
    # to act — what to ask for or trim — must be visible without a tap, not
    # buried in the same collapsed drawer as restated reference detail.
    action_cue = cue_html("action", verdict.counter_guidance)
    # The concrete version of action_cue above — real alternate packages,
    # not just the sentence describing one. Augments the honest prose
    # guidance rather than replacing it; empty (renders nothing) whenever no
    # clean rebalancing was found.
    alt_packages_html = _alternate_packages_html(verdict.alternate_packages)
    # Roster impact / strategy fit / the plain-English value restatement are
    # secondary reference, not required to reach a decision — fine collapsed.
    # Risk and Counter are NOT repeated here: both already render visibly
    # above (risk_cue, action_cue), and showing the same sentence twice
    # doesn't add clarity, only clutter.
    details_sections = [
        ("Value balance", value_summary),
        ("Roster impact", escape(verdict.roster_summary)),
        ("Strategy fit", escape(verdict.strategy_summary)),
    ]
    details_html = "".join(
        (
            "<div class='toa-section'>"
            f"<div class='toa-section-label'>{label}</div>"
            f"<div class='toa-section-body'>{body}</div>"
            "</div>"
        )
        for label, body in details_sections
        if body
    )

    # Order follows the canonical Trade UI hierarchy (Magna Carta §30):
    # partner -> assets sent/received -> value change -> rationale ->
    # confidence/realism. The verdict word itself is the direct answer to
    # "what should I do here" and stays with the partner line at the top,
    # matching Trade Hub's fairness pill placement. Confidence used to sit
    # ahead of the assets and the rationale that justifies it — the same
    # hierarchy inversion fixed on Trade Hub — so it now follows rationale
    # instead of leading it.
    return f"""
<div class="toa-share-card toa-tone-{tone}" data-toa-share="1">
  <div class="toa-brand">
    {brand_identity.product_mark_html(size="sm", aria_label=brand_identity.PRODUCT_NAME)}
    <span class="toa-brand-name">{escape(brand_identity.PRODUCT_NAME)}</span>
  </div>
  <div class="toa-kicker">Trade Analyzer</div>
  {partner_line}
  <div class="toa-verdict" aria-label="Trade verdict {ui}">{ui}</div>
  {band_note}
  {matchup}
  {value_edge_html(edge_label, extra_class="toa-value-edge", show_magnitude_mark=False)}
  {lean_bar_html}
  {why_cue}
  {action_cue}
  {alt_packages_html}
  {confidence_cue_html(verdict.confidence)}
  {risk_cue}
  <details class="toa-more">
    <summary>More detail</summary>
    {details_html}
  </details>
  {context_line}
  <div class="toa-footer">{escape(brand_identity.PRODUCT_DOMAIN)}</div>
</div>
""".strip()


def build_offer_eval_share_card(
    verdict: OfferVerdict,
    *,
    send_assets: Sequence[Mapping[str, Any]],
    receive_assets: Sequence[Mapping[str, Any]],
    league_name: str = "",
    format_label: str = "",
    strategy_label: str = "",
    my_team_name: str = "",
    partner_name: str = "",
):
    """Map an offer verdict into the existing Share Recommendation card model."""

    from modules import share_recommendation_cards as share

    if not send_assets and not receive_assets:
        return share.ShareRecommendationCard(
            card_type=share.CARD_TYPE_TRADE,
            title="Trade Analysis",
            action="",
            reason="",
            is_shareable=False,
            decline_reason="Add assets on both sides before sharing.",
            source_surface="trade_analyzer",
        )

    value_delta = int(verdict.value_delta)
    acquire_total = share.sum_share_asset_scores(receive_assets)
    send_total = share.sum_share_asset_scores(send_assets)
    mine = str(my_team_name or "").strip() or (
        f"{league_name} roster" if str(league_name or "").strip() else ""
    )
    partner = str(partner_name or "").strip()

    send_side_label, receive_side_label = share.trade_share_side_labels(
        my_team_name=mine,
        partner_name=partner,
    )
    edge = share.resolve_trade_share_edge(
        acquire_total=acquire_total,
        send_total=send_total,
        trade_gain=value_delta,
        receive_side_label=receive_side_label,
        send_side_label=send_side_label,
        receive_team_name=mine,
        send_team_name=partner,
    )

    metrics = tuple(
        part
        for part in (
            league_name,
            format_label,
            strategy_label,
            verdict.confidence,
        )
        if part
    )
    fingerprint = share._fingerprint(
        (
            "offer_eval",
            verdict.band,
            verdict.ui_verdict,
            value_delta,
            acquire_total,
            send_total,
            edge["edge_owner_label"],
            verdict.rationale,
            sorted(str(a.get("player_id") or a.get("label") or "") for a in send_assets),
            sorted(str(a.get("player_id") or a.get("label") or "") for a in receive_assets),
        )
    )
    return share.ShareRecommendationCard(
        card_type=share.CARD_TYPE_TRADE,
        title="Trade Analysis",
        action=verdict.ui_verdict,
        reason=verdict.rationale,
        confidence=verdict.confidence.replace(" confidence", "").replace("Close call", "Close"),
        value_change=str(edge["value_change"]),
        scoring_format=format_label,
        acquire_total=acquire_total,
        send_total=send_total,
        edge_owner_label=str(edge["edge_owner_label"]),
        edge_summary=str(edge["edge_summary"]),
        acquire_lines=tuple(share._asset_line(asset) for asset in receive_assets),
        send_lines=tuple(share._asset_line(asset) for asset in send_assets),
        metrics=metrics,
        send_side_label=send_side_label,
        receive_side_label=receive_side_label,
        my_team_name=mine,
        partner_name=partner,
        verdict=verdict.band,
        source_surface="trade_analyzer",
        fingerprint=fingerprint,
        generated_at=share._windows_safe_date(),
        brand_footer=f"{brand_identity.PRODUCT_NAME} · Trade Analyzer",
        site_url=brand_identity.PRODUCT_DOMAIN,
    )
