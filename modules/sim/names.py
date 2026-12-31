"""Names other people will see (team names and league names): what is allowed.

``clean_name`` is the one gate for every name a stranger can read. It refuses slurs, sexual and hateful words (also when they are
spelled with look-alike letters, digits, spacing or repeats) and contact details or links. It never says which word matched. A filter
cannot catch everything, so shared leagues also let people report a name (``league_core.report_name``).
"""

from __future__ import annotations

import re
import unicodedata

REFUSED = "That name can't be used. Please pick another."

# Look-alikes that Unicode normalisation leaves alone (Cyrillic and Greek letters, then digits and symbols).
_LOOKALIKE = str.maketrans({
    "а": "a", "в": "b", "е": "e", "к": "k", "м": "m", "н": "h", "о": "o", "р": "p", "с": "c", "т": "t", "у": "y", "х": "x", "і": "i", "ѕ": "s",
    "ј": "j", "α": "a", "β": "b", "ε": "e", "ι": "i", "κ": "k", "ν": "v", "ο": "o", "ρ": "p", "τ": "t", "υ": "u", "χ": "x", "ı": "i", "ł": "l", "ø": "o",
})
_DIGITS = str.maketrans({"0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "@": "a", "$": "s", "!": "i", "|": "i", "+": "t"})

# Refused wherever they appear, also inside or across words: no ordinary name contains them.
_ANYWHERE = (
    "nigger", "nigga", "faggot", "fuck", "motherfuck", "cunt", "wetback", "tranny", "chink", "gook", "beaner", "raghead", "towelhead",
    "whore", "pussy", "dildo", "blowjob", "handjob", "cumshot", "gangbang", "bukkake", "jizz", "pedophile", "paedophile", "childporn", "hentai",
    "heilhitler", "siegheil", "whitepower", "gasthejews", "killyourself", "bitch", "asshole", "retard",
)
# Contain one of the above but are fine.
_FINE = ("snigger", "chinkapin", "chinks in the armor", "retardant", "scunthorpe", "gobbledygook")
# Refused only as a whole word: each is also part of ordinary words or names.
_WHOLE = frozenset((
    "fag", "fags", "spic", "spics", "coon", "coons", "dyke", "dykes", "paki", "pakis", "negro", "rape", "rapes", "rapist", "raping", "porn", "porno",
    "cum", "cums", "cock", "cocks", "dick", "dicks", "penis", "vagina", "tits", "titties", "slut", "sluts", "shit", "shits", "bullshit", "shitty", "anal",
    "anus", "nazi", "nazis", "hitler", "kkk", "kys", "kike", "pedo", "pedos", "incest", "molester", "twat", "wank", "wanker", "sex", "sexy", "nude", "nudes",
))
_SQUEEZE_SKIP = frozenset({"nigger", "nigga", "gook", "chink", "asshole", "beaner"})  # squeezed, these are ordinary words or parts of them
_LINK = re.compile(r"https?:|www\.|\w\.(com|net|org|gg|io|co|me|tv|app|xyz|ly)\b|\w@\w+\.\w|(?:^|\s)@\w{3,}|discord\s*\.|t\.me", re.I)
_PHONE = re.compile(r"(?:\d[\s().-]*){9,}")


def _plain(text: str) -> str:
    folded = unicodedata.normalize("NFKD", text).casefold().translate(_LOOKALIKE)
    return "".join(c for c in folded if not unicodedata.combining(c) and unicodedata.category(c) != "Cf")


def has_link(text: str) -> bool:
    return bool(_LINK.search(_plain(text)))


def has_phone(text: str) -> bool:
    return bool(_PHONE.search(_plain(text)))


def plain_text(text: str) -> str:
    """Case, accents and look-alike letters folded: how the filter reads a text."""

    return _plain(text)


def unleet(text: str) -> str:
    """Digits and symbols read as the letters they stand for ("sh1t" is "shit")."""

    return text.translate(_DIGITS)


def name_allowed(text: str, *, fine: tuple[str, ...] = (), contact: bool = True) -> bool:
    """``fine``: extra lower-case phrases that contain a refused word but are fine (a longer text, such as a chat message, meets more real names).
    ``contact=False``: do not judge links and phone shapes here (chat judges those itself, with rules that suit sentences). Names keep the default."""

    plain = _plain(text)
    if contact and (_LINK.search(plain) or _PHONE.search(plain)):
        return False
    for phrase in (*_FINE, *fine):
        plain = plain.replace(phrase, " ")
    for form in (plain, plain.translate(_DIGITS)):
        words = re.findall(r"[a-z]+", form)
        singles = re.sub(r"(?<![a-z])([a-z])[^a-z]+(?=[a-z](?![a-z]))", r"\1", form)  # "f u c k" is one word
        words += re.findall(r"[a-z]+", singles)
        words += [re.sub(r"(.)\1{2,}", r"\1\1", w) for w in words]  # "niiiice" spellings, down to a double letter, then to one
        squeezed = {re.sub(r"(.)\1+", r"\1", w) for w in words}
        if any(w in _WHOLE for w in words) or any(bad in w for w in words for bad in _ANYWHERE):
            return False
        if any(re.sub(r"(.)\1+", r"\1", bad) in w for w in squeezed for bad in _ANYWHERE if len(set(bad)) > 3 and bad not in _SQUEEZE_SKIP):
            return False
    return True


def clean_name(value: object, limit: int, *, default: str = "", field: str = "name") -> str:
    """The name with tidy spacing, or ``default`` when empty. Raises ValueError (HTTP 422) when it is too long or not allowed."""

    text = " ".join("".join(c for c in str(value or "") if unicodedata.category(c) not in ("Cc", "Cf") or c in " \t\n").split())
    if not text:
        return default
    if len(text) > limit:
        raise ValueError(f"{field} must be at most {limit} characters.")
    if not name_allowed(text):
        raise ValueError(REFUSED)
    return text


TEAM_NAME_TAKEN = "Another team in this league already uses that name. Pick a different one."


def name_key(value: object) -> str:
    """What makes two team names the same: no capitals, no extra spaces."""

    return " ".join(str(value or "").split()).casefold()


def free_variant(wanted: str, taken: "set[str]", limit: int = 40) -> str:
    """``wanted`` when nobody uses it, else the first of "wanted 2", "wanted 3", ... that nobody does (cut to fit ``limit``). ``taken`` holds name keys."""

    if name_key(wanted) not in taken:
        return wanted
    n = 2
    while True:
        tail = f" {n}"
        cand = wanted[: limit - len(tail)].rstrip() + tail
        if name_key(cand) not in taken:
            return cand
        n += 1


__all__ = ["TEAM_NAME_TAKEN", "name_key", "free_variant", "REFUSED", "clean_name", "has_link", "has_phone", "name_allowed", "plain_text", "unleet"]
