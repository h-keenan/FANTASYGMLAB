"""What a league chat message may say: plain text, up to 300 characters, no links, no contact details, no abuse.

One gate: ``check``. It answers a short reason (never which word matched) or an empty reason with the tidied text. It builds on the team
name filter (``names.name_allowed``: look-alike letters, digits, spacing and repeats), and adds the real names and places a longer text meets.
A filter cannot catch everything, so every message can also be reported (modules/sim/league_chat.py).
"""

from __future__ import annotations

import re
import unicodedata

from modules.sim import names

MAX_CHARS = 300

# Contain a refused word as a separate word, but are real people or places (lower case, as the filter reads them).
REAL_NAMES = (
    "dick butkus", "dick lebeau", "dick vermeil", "dick nolan", "dick jauron", "dick bass", "dick macpherson", "dick bruna", "dick van dyke", "van dyke",
    "coon rapids", "dyke marsh", "negro leagues", "negro league", "sussex", "essex", "cock robin", "cockburn", "dickens", "dickinson",
)
_EMAIL = re.compile(r"\w\s?@\s?\w+\s?\.\s?\w|\b(?:gmail|yahoo|hotmail|outlook|icloud|protonmail)\b|\b(?:dot|d0t)\s*(?:com|net|org|gg|io)\b", re.I)
_APPS = re.compile(r"\b(?:whatsapp|telegram|snapchat|kik)\b", re.I)
_PLAIN = str.maketrans({"‘": "'", "’": "'", "“": '"', "”": '"'})

REASONS = {
    "empty": "Write something first.",
    "too_long": f"A message can be at most {MAX_CHARS} characters.",
    "no_links": "Links can't be sent in chat.",
    "no_contact": "Phone numbers, emails and other contact details can't be sent in chat.",
    "not_allowed": "That message can't be sent.",
}


def tidy(value: object) -> str:
    """The text with control characters dropped and every run of whitespace (a line break too) made one space."""

    kept = "".join(c if not unicodedata.category(c).startswith(("C", "Z")) or c.isspace() else "" for c in str(value or ""))
    return " ".join(kept.translate(_PLAIN).split())


def check(value: object) -> tuple[str, str]:
    """``(tidy text, "")`` when it can be sent, else ``("", reason)``. The text itself is never put in a reason."""

    if value is not None and not isinstance(value, str):
        return "", "not_allowed"
    text = tidy(value)
    if not text:
        return "", "empty"
    if len(text) > MAX_CHARS:
        return "", "too_long"
    lowered = text.casefold()
    if names.has_phone(text) or _EMAIL.search(lowered) or _APPS.search(lowered):
        return "", "no_contact"
    if names.has_link(text):
        return "", "no_links"
    if not names.name_allowed(text, fine=REAL_NAMES):
        return "", "not_allowed"
    return text, ""


__all__ = ["MAX_CHARS", "REASONS", "check", "tidy"]
