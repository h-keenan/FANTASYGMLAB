"""The trade-reason wording as it was when the golden files were captured, frozen here so those files never have to be regenerated.

The goldens pin every number AND the text of a result in one digest. When only the words change (modules/trade_reason_text.py), a golden run puts the
old words back with ``old_wording()`` and must then match the original file byte for byte, which proves that no number, order or choice moved. The new
words are pinned by tests/test_trade_reason_text.py and tests/test_trade_lineup_model.py.
"""

from __future__ import annotations

from contextlib import contextmanager
from typing import Any, Iterator, Mapping


def old_explain(result: Mapping[str, Any], ctx: Any) -> str:
    pts = result["points"]
    weeks = result["weeks"]
    span = f"Weeks {weeks['first']}-{weeks['last']}"
    pos = result.get("worst_position")
    parts: list[str] = []
    # A position can lose points simply because a flex slot moved to a better
    # player elsewhere; that is only worth saying when the lineup as a whole
    # loses points or a slot is left open.
    if pos and pts["ros_delta"] >= 0 and not result.get("new_open_slot_weeks"):
        pos = None
    if pos:
        row = result["positions"][pos]
        n = row["weeks_worse"]
        parts.append(
            f"You lose ~{abs(row['per_week_delta']):.1f} pts/week at {pos}"
            + (f" for {n} week{'s' if n != 1 else ''}" if n else "")
        )
        pickup = result.get("pickup")
        if pickup and pickup["points_recovered_ros"] > 0.5:
            loss = abs(row["ros_delta"])
            recovered = pickup["points_recovered_ros"]
            if recovered >= 0.5 * loss:
                parts[-1] += (
                    f" unless you pick up {pickup['name']} (~{pickup['expected_ppg']:.1f} ppg, "
                    f"worth ~{recovered:.0f} pts)"
                )
            else:
                parts[-1] += (
                    f" (the best free agent, {pickup['name']}, ~{pickup['expected_ppg']:.1f} ppg, "
                    f"only recovers ~{recovered:.0f} pts)"
                )
        elif not ctx.waiver_provided:
            parts[-1] += " (no waiver data, replacement level assumed)"
        parts[-1] += "; "
    sign = "+" if pts["ros_delta"] >= 0 else "-"
    parts.append(f"net {sign}{abs(pts['ros_delta']):.0f} lineup pts over {span}")
    if pts["this_week_delta"]:
        tw = pts["this_week_delta"]
        parts.append(f" ({'+' if tw >= 0 else '-'}{abs(tw):.1f} this week)")
    parts.append(
        f". Posture {result['posture'].replace('_', ' ')} weights real lineup points x{result['weights']['now']:.2f}."
    )
    return "".join(parts)


@contextmanager
def old_wording() -> Iterator[None]:
    from modules import trade_lineup_model

    new = trade_lineup_model.explain
    trade_lineup_model.explain = old_explain
    try:
        yield
    finally:
        trade_lineup_model.explain = new
