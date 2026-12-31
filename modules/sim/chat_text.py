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
_PROVIDERS = r"(?:gmail|yahoo|hotmail|outlook|icloud|protonmail|aol)"
# An address, not a word that is also a company: "@gmail", "gmail dot com", "bob at gmail.com", never "I used to play on Yahoo".
_EMAIL = re.compile(rf"\w\s?@\s?\w+\s?\.\s?\w|@\s?{_PROVIDERS}\b|\b{_PROVIDERS}\s*(?:dot|d0t|\.)\s*(?:com|net|org)\b|\b(?:dot|d0t)\s*(?:com|net|org|gg|io)\b")
_APPS = re.compile(r"\b(?:whatsapp|telegram|snapchat|kik)\b")
# Asking to be found somewhere else: "add me on ...", "my insta is ...", "bob#1234", "@bob".
_FIND_ME = re.compile(r"\b(?:add|follow|text|ping|find|message)\s+me\s+(?:on|at)\b|\bdm\s+me\b|\b(?:discord|insta|instagram|ig|snap|tiktok)\s*[:=]\s*@?[a-z]|\b(?:ig|insta|snap)\s+[a-z]+[_\d]\w*|\bmy\s+(?:insta|ig|tiktok|snap|number|email|e-mail|handle|username|gamertag)\b|\w#\d{3,5}\b")
# A phone shape, not a list of scores: ten or eleven digits in the usual groups, a run of single digits, or digits said in words.
_DIGITS_WORDS = r"(?:zero|oh|one|two|three|four|five|six|seven|eight|nine)"
_PHONE = re.compile(r"(?:\+?\d[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b|\b\d{10,}\b|(?:\b\d\b[\s.,()-]*){10,}"
                    rf"|(?:\b{_DIGITS_WORDS}\b[\s,.-]*){{7,}}")
# Telling a person to hurt themselves, in the usual spellings (read after look-alike letters are folded).
_SELF_HARM = re.compile(r"\bkys\b|\b(?:kill|hang|neck|unalive)\s*(?:your|ur|yo|you)\s*self\b|\bgo\s+(?:die|kill\s+(?:your|ur)self)\b|\bhope\s+you\s+die\b|\byou\s+(?:should|must|need\s+to|deserve\s+to)\s+(?:just\s+)?die\b|\bdie\s+in\s+a\s+(?:fire|hole)\b")
# Mild swearing: refused, but with its own plain reason (the same for everybody).
_SWEAR = re.compile(r"\b\w*(?:bull)?shit\w*|\b\w*fuck\w*|\bbitch\w*|\bass-?hole\w*|\b\w*dick(?:head|face|wad|less)\w*|\b(?:big|small|tiny)dick\w*")
_PLAIN = str.maketrans({"\u2018": "'", "\u2019": "'", "\u201c": '"', "\u201d": '"'})

REASONS = {
    "empty": "Write something first.",
    "too_long": f"A message can be at most {MAX_CHARS} characters.",
    "no_links": "Links can't be sent in chat.",
    "no_contact": "Phone numbers, emails and other contact details can't be sent in chat.",
    "swearing": "Keep it clean: swearing can't be sent.",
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
    plain = re.sub(r"[(\[]\s*(at|dot)\s*[)\]]", r" \1 ", names.plain_text(text))  # bob(at)gmail(dot)com
    unleet = names.unleet(plain)
    if any(_PHONE.search(form) or _EMAIL.search(form) or _APPS.search(form) or _FIND_ME.search(form) for form in (plain, text.casefold())):
        return "", "no_contact"
    if names.has_link(text):
        return "", "no_links"
    joined = re.sub(r"\b(?:[a-z]\s+){2,}[a-z]\b", lambda m: m.group(0).replace(" ", ""), plain)  # "k i l l" is one word
    if any(_SELF_HARM.search(form) for form in (plain, unleet, joined)):
        return "", "not_allowed"
    if _SWEAR.search(unleet.replace("shiitake", " ").replace("shitake", " ")):  # also glued into one word, which the name filter reads as another word
        return "", ("swearing" if names.name_allowed(_SWEAR.sub(" ", unleet), fine=REAL_NAMES, contact=False) else "not_allowed")
    if not names.name_allowed(text, fine=REAL_NAMES, contact=False):
        return "", "not_allowed"
    return text, ""


__all__ = ["MAX_CHARS", "REASONS", "check", "tidy"]
