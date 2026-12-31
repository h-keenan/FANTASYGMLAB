"""The rules for a username: its shape, the words nobody may take, and names to suggest. Pure: no storage, no clock.

A username is 3 to 15 characters: ASCII letters, digits and underscores; it starts with a letter and has no double or trailing underscore.
Uniqueness ignores case (``fold``); the person's own capitals are kept for showing. A name is refused when the name filter (``names``) or the
reserved list matches it, also when it is spelled with look-alikes (digits for letters, underscores between letters). A refusal never says
which word matched.
"""

from __future__ import annotations

import re
import secrets
from typing import Iterable

from modules.sim.names import REFUSED, name_allowed

MIN_LEN, MAX_LEN = 3, 15
SHAPE = re.compile(r"[A-Za-z][A-Za-z0-9_]*")

MESSAGES = {
    "bad_type": "Type a username.",
    "too_short": f"Use {MIN_LEN} to {MAX_LEN} characters.",
    "too_long": f"Use {MIN_LEN} to {MAX_LEN} characters.",
    "bad_characters": "Use only letters, numbers and underscores.",
    "bad_start": "Start with a letter.",
    "bad_underscore": "No double or ending underscores.",
    "not_allowed": REFUSED,
    "taken": "That name is taken.",
}

# ------------------------------------------------------------------ reserved names

_SYSTEM = (
    "admin", "administrator", "moderator", "mod", "mods", "support", "official", "staff", "help", "helpdesk", "fantasydesk", "fantasygmlab",
    "fantasygm", "dynastygm", "commissioner", "commish", "aigm", "gm", "nfl", "system", "sysadmin", "root", "owner", "founder", "team", "bot",
    "security", "service", "contact", "info", "billing", "legal", "privacy", "abuse", "report", "reports", "everyone", "here", "channel",
    "null", "none", "undefined", "anonymous", "guest", "player", "you", "me", "league", "leagues", "chat", "notifications", "news", "press",
    "premium", "pro", "daily", "gauntlet", "referee", "ref", "host", "operator", "employee", "dev", "developer", "api", "app", "web", "mail",
    "email", "noreply", "espn", "sleeper", "yahoo", "cbs", "nflnetwork", "fantasypros", "draftkings", "fanduel", "apple", "google", "ai",
)
_NFL_TEAMS = (
    "cardinals", "falcons", "ravens", "bills", "panthers", "bears", "bengals", "browns", "cowboys", "broncos", "lions", "packers", "texans",
    "colts", "jaguars", "chiefs", "raiders", "chargers", "rams", "dolphins", "vikings", "patriots", "saints", "giants", "jets", "eagles",
    "steelers", "fortyniners", "niners", "seahawks", "buccaneers", "bucs", "titans", "commanders", "redskins",
    "arizonacardinals", "atlantafalcons", "baltimoreravens", "buffalobills", "carolinapanthers", "chicagobears", "cincinnatibengals",
    "clevelandbrowns", "dallascowboys", "denverbroncos", "detroitlions", "greenbaypackers", "houstontexans", "indianapoliscolts",
    "jacksonvillejaguars", "kansascitychiefs", "lasvegasraiders", "losangelesrams", "losangeleschargers", "miamidolphins",
    "minnesotavikings", "newenglandpatriots", "neworleanssaints", "newyorkgiants", "newyorkjets", "philadelphiaeagles",
    "pittsburghsteelers", "sanfrancisco49ers", "seattleseahawks", "tampabaybuccaneers", "tennesseetitans", "washingtoncommanders",
    "49ers",
)
# Words people add to make a name look official or like a second copy. Taken off the ends (any number of times) before looking for a reserved name.
_AFFIXES = frozenset((
    "the", "real", "official", "team", "bot", "hq", "app", "new", "my", "of", "by", "from", "at", "is", "mr", "ms", "dr", "ceo",
    "account", "acct", "user", "name", "page", "online", "live", "tv", "usa", "us", "x", "xx", "xxx", "one", "two", "backup", "alt", "main",
    "original", "verified", "ver", "2024", "2025", "2026", "2027",
))
# Contained anywhere: nothing ordinary has these in it, so a longer name around them is still a pretend official.
_CONTAINS = ("fantasydesk", "fantasygmlab", "fantasygm", "dynastygm", "moderator", "commissioner", "administrator", "nflofficial")

_LEET = {"0": "o", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "9": "g", "$": "s", "@": "a", "!": "i", "|": "i"}
_LEET_ONE = str.maketrans(_LEET)


def _variants(text: str) -> set[str]:
    """Spellings of one name with look-alikes undone: digits to letters, ``1`` and ``l`` to ``i``, ``rn`` to ``m``, ``vv`` to ``w``. Underscores are
    dropped (``fantasy_desk``). Digits that stay are dropped too, so ``admin2`` and ``admin_99`` read as ``admin``."""

    base = text.lower()
    out: set[str] = set()
    for ones in ("i", "l"):
        t = base.translate(_LEET_ONE).replace("1", ones)
        for alt in (t, t.replace("l", "i"), t.replace("rn", "m").replace("vv", "w")):
            squashed = alt.replace("_", "")
            out.add(squashed)
            out.add(re.sub(r"\d+", "", squashed))  # a name with trailing or inner numbers
            out.add(re.sub(r"(.)\1+", r"\1", re.sub(r"\d+", "", squashed)))  # "adminn", "aadmin"
    # the same again with the numbers kept as they were typed ("49ers", "ai_gm1")
    plain = base.replace("_", "")
    out.add(plain)
    out.add(re.sub(r"\d+", "", plain))  # "admin1", "admin_99"
    out.add(re.sub(r"(.)\1+", r"\1", plain))
    return {v for v in out if v} | {v[:-1] for v in out if len(v) > 3 and v.endswith("s")}  # "admins"


def _squash(word: str) -> str:
    return re.sub(r"(.)\1+", r"\1", word)


_RESERVED = {w for w in (*_SYSTEM, *_NFL_TEAMS)}
_RESERVED_SQUASHED = {_squash(w) for w in _RESERVED}
_AFFIX_SQUASHED = {_squash(a) for a in _AFFIXES}


def _is_reserved_word(word: str) -> bool:
    return word in _RESERVED or _squash(word) in _RESERVED_SQUASHED


def _parts(name: str) -> list[str]:
    """The pieces of a name at its natural joints: underscores, digits and capital letters (``The_Real2Admin`` is the, real, admin)."""

    return [p.lower() for p in re.findall(r"[A-Z]+(?![a-z])|[A-Z]?[a-z]+", name)]


_GLUED_MIN = 5  # an affix stuck straight onto a reserved word is only taken off when that word has at least this many letters ("theme" is fine, "xadmin" is not)
_STRONG_PARTS = {"admin", "moderator", "support", "official", "staff", "fantasydesk", "commissioner"}


def is_reserved(name: str) -> bool:
    """True for a reserved name or a look-alike or common variant of one. An affix ("the", "real", "team"...) is taken off only at a joint
    (underscore, digit or capital letter), or when it is stuck on a reserved word of 5 letters or more, so ordinary words are left alone."""

    parts = _parts(name)
    kept = [p for p in parts if p not in _AFFIXES]
    joined = {"".join(parts), "".join(kept)} - {""}
    for text in (name, *joined):
        for v in _variants(text):
            if any(c in v for c in _CONTAINS) or _is_reserved_word(v):
                return True
    for v in _variants(name):
        for a in _AFFIXES:
            for rest in ((v[len(a):] if v.startswith(a) else ""), (v[:-len(a)] if v.endswith(a) else "")):
                if len(rest) >= _GLUED_MIN and _is_reserved_word(rest):
                    return True
    if len(parts) > 1 and any(p in _STRONG_PARTS for p in parts):
        return True
    return False


# ------------------------------------------------------------------ glued bad words
# The team name filter judges many words only as whole words (so "dick" is fine inside "dickens"). A username is one short token, so here
# the same words are also refused when they are glued to others ("bigdick", "shithead"). Read over the look-alike spellings (digits for
# letters, "ph" for "f", "v" for "u"), with ordinary words that contain a tricky part taken out first. The team name rule is not touched.

_GLUED = (
    "shit", "dick", "cock", "hitler", "kkk", "rape", "pedo", "slut", "fuck", "fuk", "fvck", "fck", "phuk", "cunt", "porn", "nazi",
    "alljew", "killjew", "gasjew", "hatejew", "jewkill", "kikes", "faggot", "nigg", "whore", "bitch", "twat", "wank", "dildo", "blowjob", "jizz",
)
_GLUED_ENDS = ("anal",)  # at the start or the end of a piece only: "danalee" is a name, "canal" and "analyst" are words
# Ordinary words and names that contain one of the above. Taken out before looking.
_EXCEPTIONS = (
    "peacock", "hancock", "hitchcock", "shuttlecock", "woodcock", "babcock", "alcock", "wilcock", "willcocks", "cocktail", "cockpit", "cockatoo",
    "cockatiel", "cockney", "cockroach", "cockerel", "cockle", "cockburn", "cockcroft", "cocksure", "cockerspaniel", "cocker",
    "dickens", "dickinson", "dickson", "dickerson", "dickey", "dickie", "dickel", "benedick", "roddick", "haddick", "maddick", "dickman",
    "grape", "draper", "drape", "scrape", "scraper", "trapeze", "serape", "crape", "skyscraper", "drapery",
    "therapist", "therapy", "torpedo", "pedometer", "apex", "canal", "banal", "analyst", "analysis", "analog", "analytic", "analyze", "analyse",
    "shiitake", "shiitakes", "mishit", "slutsky", "scunthorpe", "fukushima", "fukuoka", "fukui", "fukuda", "fukuyama", "fukuzawa", "phuket",
    "nazir", "nazim", "nazia", "nazario", "nazish", "hanalei", "porne", "pornelle", "cuntz",
)
_EXC_RE = re.compile("|".join(sorted(_EXCEPTIONS, key=len, reverse=True)))
_SPELL = str.maketrans({"0": "o", "3": "e", "4": "a", "5": "s", "7": "t", "8": "b", "$": "s", "@": "a", "!": "i", "|": "i", "v": "u"})


def contains_bad(name: str) -> bool:
    """True when a refused word is inside the name, also glued and also in a look-alike spelling. Ordinary words that contain a part are fine."""

    low = name.lower()
    pieces = [p for p in re.split(r"_+", low) if p]
    for glued in {_EXC_RE.sub("|", low.replace("_", ""))} | {_EXC_RE.sub("|", p) for p in pieces}:
        for ones in ("i", "l"):
            spell = glued.translate(_SPELL).replace("1", ones).replace("ph", "f")
            for text in {spell, glued.replace("1", ones).replace("ph", "f"), re.sub(r"\d+", "", glued)}:
                text = _EXC_RE.sub("|", text)
                if any(w in text for w in _GLUED):
                    return True
    for piece in pieces:
        for ones in ("i", "l"):
            text = _EXC_RE.sub("|", piece.translate(_SPELL).replace("1", ones))
            for tok in re.split(r"\d+|\|", text):
                if tok and any(tok.startswith(w) or tok.endswith(w) for w in _GLUED_ENDS):
                    return True
    return False


# ------------------------------------------------------------------ the filter

def _filter_ok(name: str) -> bool:
    """The existing name filter on the name as typed and on its look-alike spellings (underscores as spaces or nothing, digits as letters or
    nothing)."""

    spaced = name.replace("_", " ")
    tries = {name, spaced, name.replace("_", ""), re.sub(r"\d+", "", name), re.sub(r"\d+", " ", spaced), re.sub(r"\d+", "", name.replace("_", ""))}
    return all(name_allowed(t) for t in tries if t.strip())


# ------------------------------------------------------------------ validation


def fold(name: str) -> str:
    """The uniqueness key: the name without its capitals."""

    return name.lower()


def check_shape(value: object) -> tuple[str, str]:
    """(the name, "") when the shape is right, else ("", reason)."""

    if not isinstance(value, str):
        return "", "bad_type"
    name = value.strip()
    if not name:
        return "", "bad_type"
    if len(name) < MIN_LEN:
        return "", "too_short"
    if len(name) > MAX_LEN:
        return "", "too_long"
    if not name.isascii() or not re.fullmatch(r"[A-Za-z0-9_]+", name):
        return "", "bad_characters"
    if not name[0].isalpha():
        return "", "bad_start"
    if "__" in name or name.endswith("_"):
        return "", "bad_underscore"
    return name, ""


def validate(value: object) -> tuple[str, str]:
    """(the name as typed, "") when it can be used, else ("", reason). Does not look at who already has it."""

    name, reason = check_shape(value)
    if reason:
        return "", reason
    if is_reserved(name) or not _filter_ok(name) or contains_bad(name):
        return "", "not_allowed"
    return name, ""


# ------------------------------------------------------------------ suggestions

# Short, neutral words. At most 7 letters each so that "word_word" always fits in 15 characters.
ADJECTIVES = (
    "swift", "calm", "bold", "bright", "brave", "clever", "eager", "gentle", "happy", "jolly", "keen", "lucky", "merry", "noble", "quick",
    "quiet", "royal", "sunny", "steady", "tidy", "witty", "zesty", "cosmic", "crisp", "fuzzy", "mellow", "nimble", "proud", "rapid", "sturdy",
)
NOUNS = (
    "otter", "falcon", "maple", "river", "harbor", "comet", "meadow", "pebble", "ember", "willow", "badger", "beacon", "canyon", "cedar",
    "dune", "fjord", "glacier", "heron", "island", "juniper", "koala", "lantern", "marlin", "orchid", "panda", "quartz", "robin", "summit",
    "tundra", "walrus",
)


def candidates(count: int = 12) -> list[str]:
    """Random ``word_word`` names from the two word lists, lower case, all valid. The caller still asks storage which are free."""

    out: list[str] = []
    seen: set[str] = set()
    while len(out) < count:
        name = f"{secrets.choice(ADJECTIVES)}_{secrets.choice(NOUNS)}"
        if name not in seen and not validate(name)[1]:
            seen.add(name)
            out.append(name)
    return out


__all__ = ["ADJECTIVES", "MAX_LEN", "MESSAGES", "MIN_LEN", "NOUNS", "candidates", "check_shape", "fold", "is_reserved", "validate"]
