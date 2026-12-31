"""Plain-language wording for the lineup-points sentence of a trade reason.

``lineup_points_sentence`` is what the trade engine writes (modules/trade_lineup_model.py). ``plain_reason`` rewrites
text stored BEFORE that wording changed (Community shared trades keep the reason they were posted with) using exact
patterns only; text it does not recognise passes through untouched. No score, grade or number is ever changed: the
points figure is the same one the old sentence printed, just said in words.
"""

from __future__ import annotations

import re


def lineup_points_sentence(ros_delta: float, this_week_delta: float, span: str) -> str:
    """"Over Weeks 8-17 your lineup scores about 21 more points (2.1 more this week)." ("" when it rounds to zero)."""

    rounded = round(abs(ros_delta))
    if rounded == 0:
        return ""
    word = "more" if ros_delta >= 0 else "fewer"
    text = f"Over {span} your lineup scores about {rounded} {word} points"
    if this_week_delta:
        tw_word = "more" if this_week_delta >= 0 else "fewer"
        text += f" ({abs(this_week_delta):.1f} {tw_word} this week)"
    return text + "."


_NUM = r"(?P<sign>[+-])(?P<n>\d+)"
_WEEK = r"(?: \((?P<tsign>[+-])(?P<tn>\d+\.\d) this week\))?"
# "net +21 lineup pts over Weeks 8-17 (+2.1 this week)." exactly as the old generator wrote it.
_OLD_NET = re.compile(rf"(?P<lead>; |(?<=[.!?]) |^)net {_NUM} lineup pts over (?P<span>Weeks \d+-\d+){_WEEK}\.")
_OLD_POSTURE = re.compile(r" ?Posture [a-z][a-z ]*? weights real lineup points x\d+\.\d\d\.")
_OLD_ROOM = re.compile(r"\b(spends|spend|moves|move) from a weak ")


def _net_sub(match: re.Match[str]) -> str:
    n = int(match.group("n"))
    if n == 0:
        # Nothing to say about points; a preceding "...; " clause becomes a finished sentence.
        return "." if match.group("lead") == "; " else " "
    word = "more" if match.group("sign") == "+" else "fewer"
    text = f"Over {match.group('span')} your lineup scores about {n} {word} points"
    if match.group("tsign"):
        tw_word = "more" if match.group("tsign") == "+" else "fewer"
        text += f" ({match.group('tn')} {tw_word} this week)"
    lead = ". " if match.group("lead") == "; " else match.group("lead")
    return f"{lead}{text}."


def _room_sub(match: re.Match[str]) -> str:
    return ("gives up players from a weak " if match.group(1).endswith("s") else "give up players from a weak ")


def plain_reason(text: str) -> str:
    """Rewrite the old internal wording in stored reason text; anything else is returned unchanged."""

    if not text:
        return text
    out = _OLD_POSTURE.sub("", text)
    out = _OLD_NET.sub(_net_sub, out)
    out = _OLD_ROOM.sub(_room_sub, out)
    return re.sub(r"\s{2,}", " ", out).strip()
