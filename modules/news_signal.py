"""Canonical news → structured signal classification.

Articles are evidence for presentation, prioritization, and alerts-adjacent
ranking. They must NEVER directly mutate dynasty/value scores. Evaluation
impact arrives only via structured football state (primarily Sleeper status /
injury_status / depth metadata), not headline sentiment.
"""

from __future__ import annotations

import hashlib
import re
from dataclasses import asdict, dataclass
from functools import lru_cache
from typing import Any, Dict, Iterable, List, Mapping, Sequence, Tuple

from modules.player_names import GENERATIONAL_SUFFIXES, normalize_player_name as _canonical_player_name

# --- Taxonomies ----------------------------------------------------------------

EVENT_INJURY = "injury/status"
EVENT_ROLE = "role/depth chart"
EVENT_TRANSACTION = "transaction"
EVENT_OFF_FIELD = "off-field/drama"
EVENT_MENTION = "player mention"
EVENT_HEADLINE = "player headline"
EVENT_SLEEPER = "Sleeper status/role metadata changed"

# Compatibility alias used by Google-news path historically.
EVENT_TRANSACTION_DRAMA = "transaction/drama"

CONFIDENCE_OFFICIAL = "official_confirmed"
CONFIDENCE_STRONG = "strong_reporter_confirmation"
CONFIDENCE_COACH = "coach_statement"
CONFIDENCE_OBSERVATION = "credible_observation"
CONFIDENCE_SPECULATION = "speculation"

SOURCE_OFFICIAL = "official"
SOURCE_MAJOR = "major_national"
SOURCE_BEAT = "beat_or_wire"
SOURCE_AGGREGATOR = "aggregator"
SOURCE_OPINION = "opinion_fantasy"
SOURCE_UNKNOWN = "unknown"

# Ranking-only adjustments (never valuation).
SPECULATION_PRIORITY_PENALTY = 40
OFFICIAL_PRIORITY_BONUS = 12
STRONG_PRIORITY_BONUS = 6

NAME_SUFFIXES = GENERATIONAL_SUFFIXES

# Surnames that are also an NFL team's city/nickname — a bare last-name match
# against one of these is unreliable regardless of roster-teammate collisions,
# since most mentions of "Washington" or "Houston" in an article are about the
# team, not a player. Confirmed real bug: a Cowboys-offense article (Lamb,
# Pickens) got attributed to roster player Parker Washington purely because
# "Washington" appeared somewhere in the text — almost certainly a reference
# to the Commanders, not to him.
#
# Also covers the first word of two-word city names when that first word is a
# standalone, word-boundary-safe city reference reporters commonly use alone
# (e.g. "Green Bay" -> "Green", "Tampa Bay" -> "Tampa") AND that word is a real
# NFL player surname (roster-verified: A.J. Green / Mike Green for "green",
# T.J. Tampa for "tampa", DeeJay Dallas for "dallas", Ezra Cleveland for
# "cleveland"). Two-word city names whose first word is a generic filler
# ("New York"/"New England"/"New Orleans" -> "New", "Los Angeles" -> "Los",
# "San Francisco" -> "San", "Las Vegas" -> "Las", "Kansas City" -> "Kansas")
# were checked against the current roster-name pool and found no real-player
# collision, so they are deliberately left out.
TEAM_NAME_SURNAME_COLLISIONS = frozenset(
    {"washington", "houston", "green", "dallas", "cleveland", "tampa"}
)

CONTEXT_PHRASES: Dict[str, tuple[str, ...]] = {
    EVENT_INJURY: (
        "injury",
        "injured",
        "questionable",
        "probable",
        "doubtful",
        "unlikely",
        "out",
        "inactive",
        "practice",
        "limited",
        "full participant",
        "did not practice",
        "surgery",
        "injured reserve",
        "ir",
        "pup",
        "nfi",
        "protocol",
        "concussion",
        "hamstring",
        "ankle",
        "knee",
        "illness",
        "return",
        "activated",
        "designated to return",
        "torn acl",
        "acl tear",
        "season-ending",
        "season ending",
    ),
    EVENT_ROLE: (
        "starter",
        "starting",
        "depth chart",
        "first-team",
        "first team",
        "backup",
        "benched",
        "qb1",
        "rb1",
        "wr1",
        "te1",
        "competition",
        "compete",
        "snap",
        "snaps",
        "target",
        "targets",
        "workload",
        "touches",
        "role",
    ),
    EVENT_TRANSACTION: (
        "signed",
        "released",
        "waived",
        "claimed",
        "elevated",
        "practice squad",
        "extension",
        "contract",
        "trade",
        "traded",
        "acquired",
    ),
    EVENT_OFF_FIELD: (
        "holdout",
        "hold-in",
        "unhappy",
        "trade request",
        "suspended",
        "suspension",
        "arrest",
        "charged",
        "domestic",
        "lawsuit",
        "discipline",
        "fine",
        "investigation",
    ),
}

OFFICIAL_CONFIRMATION_PHRASES = (
    "named the starter",
    "named starter",
    "official depth chart",
    "listed as the starter",
    "listed as starter",
    "placed on injured reserve",
    "placed on ir",
    "activated from injured reserve",
    "activated from ir",
    "designated to return",
    "suspended for",
    "released by the",
    "signed by the",
    "traded to the",
)

COACH_STATEMENT_PHRASES = (
    "coach said",
    "coach says",
    "head coach",
    "offensive coordinator said",
    "defensive coordinator said",
)

STRONG_CONFIRMATION_PHRASES = (
    "confirmed",
    "announced",
    "ruled out",
    "ruled him out",
    "will start",
    "is starting",
    "has been named",
)

SPECULATION_PHRASES = (
    "could",
    "may",
    "might",
    "expected to",
    "believed to",
    "rumored",
    "rumour",
    "speculation",
    "speculated",
    "sources say",
    "according to fantasy",
    "breakout season",
    "breakout candidate",
    "could see more work",
    "competing for",
    "in the mix",
    "should get more",
    "fantasy managers",
    "sleeper pick",
    "must-add",
    "must add",
)

OPINION_SOURCE_MARKERS = (
    "fantasypros",
    "fantasy football",
    "dynasty league football",
    "rotoballer",
    "numberfire",
    "fantasy alarm",
)

AGGREGATOR_SOURCE_MARKERS = (
    "news.google",
    "google news",
    "yahoo.com/news",
)

MAJOR_SOURCE_MARKERS = (
    "espn.com",
    "nfl.com",
    "cbssports.com",
    "rotowire.com",
    "theathletic.com",
    "apnews.com",
    "reuters.com",
    "sports.yahoo.com",
    "nbcsports.com",
)

OFFICIAL_SOURCE_MARKERS = (
    "nfl.com/transactions",
    "official",
)


@dataclass(frozen=True)
class NewsSignal:
    """Structured classification for one article. Presentation/ranking only."""

    events: tuple[str, ...]
    primary_event: str
    confidence: str
    source_quality: str
    speculative: bool
    priority_adjustment: int
    relevance_reason: str
    notes: tuple[str, ...] = ()

    def as_dict(self) -> Dict[str, Any]:
        return asdict(self)


# Callers test one article against dozens of phrases in a row, so lowercasing
# the same (large) string for every phrase dominated the cost. Remember the
# last one by identity; the tuple holds a reference so the id cannot be reused.
_LOWERED_LAST: tuple[object, str] = (None, "")


def _lowered(text: object) -> str:
    global _LOWERED_LAST
    last = _LOWERED_LAST
    if last[0] is text:
        return last[1]
    lowered = str(text or "").lower()
    if isinstance(text, str):
        _LOWERED_LAST = (text, lowered)
    return lowered


def contains_phrase(text: str, phrase: str) -> bool:
    """Word-boundary-safe phrase match (multi-word uses substring)."""

    phrase = str(phrase or "").lower().strip()
    if not phrase:
        return False
    haystack = _lowered(text)
    if " " in phrase or "-" in phrase:
        return phrase in haystack
    # A word-boundary match implies the substring is present, and almost every
    # (item, name) pair misses, so test the cheap substring first.
    if phrase not in haystack:
        return False
    return _word_pattern(phrase).search(haystack) is not None


# Small content-keyed memo of prepared phrase indexes: ``(items snapshot, prepared)``.
# Keyed on the mapping's *contents* (not its identity), so a mutated or rebuilt
# mapping can never see a stale entry; callers scan one fixed name index for
# every article of a request, so the same snapshot is hit hundreds of times.
_PHRASE_INDEX_CACHE: list[tuple[tuple, list[tuple[str, str, str]]]] = []
_PHRASE_INDEX_CACHE_MAX = 6


def _prepared_phrase_index(index: "Mapping[Any, Any]") -> list[tuple[str, str, str]]:
    items = tuple(index.items())
    for snapshot, prepared in _PHRASE_INDEX_CACHE:
        if snapshot == items:
            return prepared
    prepared = []
    for normalized_name, player_id in items:
        normalized = str(normalized_name or "").strip()
        pid = str(player_id or "").strip()
        if normalized and pid:
            prepared.append((normalized.lower().strip(), normalized, pid))
    _PHRASE_INDEX_CACHE.append((items, prepared))
    del _PHRASE_INDEX_CACHE[:-_PHRASE_INDEX_CACHE_MAX]
    return prepared


def phrase_index_matches(text: str, index: "Mapping[Any, Any]") -> list[tuple[str, str]]:
    """``[(normalized_name, player_id), ...]`` for every index entry whose name
    ``contains_phrase`` finds in ``text`` (index order; entries with an empty
    name or id are skipped).

    Identical to looping ``contains_phrase(text, name)`` over the index, but
    the names are normalized once per distinct index and the cheap necessary
    condition (the lowered name is a substring of the lowered text, true for
    every branch of ``contains_phrase``) is tested inline first: an article
    names a handful of players while the index holds every rostered name, so
    almost every pair misses and need not pay a function call.
    """

    haystack = _lowered(text)
    return [
        (normalized, pid)
        for needle, normalized, pid in _prepared_phrase_index(index)
        if needle in haystack and contains_phrase(text, normalized)
    ]


@lru_cache(maxsize=4096)
def _word_pattern(phrase: str) -> "re.Pattern[str]":
    return re.compile(rf"\b{re.escape(phrase)}\b")


def normalize_player_name(name: str) -> str:
    """Lowercased full name without generational suffixes (single normalizer)."""

    return _canonical_player_name(name)


def player_last_name(name: str) -> str:
    normalized = normalize_player_name(name)
    if not normalized:
        return ""
    parts = normalized.split()
    last = parts[-1] if parts else ""
    return last if len(last) >= 4 else ""


_GAME_STORY_RE = re.compile(
    r"\b(live updates?|live blog|live thread|game ?thread|play[- ]by[- ]play|score updates?|"
    r"at halftime|halftime|final score|week \d+ (?:recap|preview|live)|game recap|"
    r"(?:lead|leads|led|trail|trails|beat|beats|top|tops|defeat|defeats|edge|edges|rout|routs)\s+[A-Z][\w.' -]{2,25}?\s+\d{1,2}-\d{1,2}|"
    r"\bvs\.?\s+[A-Z][\w.' -]{2,25}?,?\s+week \d+)",
    re.IGNORECASE,
)


def is_game_story(item: Mapping[str, Any] | None) -> bool:
    """A team-level game recap / live blog ("Commanders lead Giants 10-7 at
    halftime"). These name many players in their body but are about none."""

    return bool(_GAME_STORY_RE.search(str((item or {}).get("title") or "")))


def item_names_player(item: Mapping[str, Any] | None, player_name: str) -> bool:
    """Does this item concern the named player? The name must appear in the
    headline-level fields (title/summary/description). A body-only mention
    counts for ordinary stories but never for a game recap or live blog."""

    payload = item or {}
    lede = " ".join(str(payload.get(k) or "") for k in ("title", "summary", "description"))
    if contains_phrase(lede, player_name):
        return True
    if is_game_story(payload):
        return False
    return contains_phrase(article_text(payload), player_name)


def article_text(item: Mapping[str, Any] | None, *extra: str) -> str:
    payload = item or {}
    chunks: List[str] = []
    for key in ("title", "summary", "description", "body", "content"):
        chunks.append(str(payload.get(key) or ""))
    chunks.extend(str(part or "") for part in extra)
    return " ".join(chunks)


@lru_cache(maxsize=2048)
def _classify_contexts_cached(text: str) -> Tuple[str, ...]:
    matches: List[str] = []
    for label, phrases in CONTEXT_PHRASES.items():
        if any(contains_phrase(text, phrase) for phrase in phrases):
            matches.append(label)
    return tuple(matches)


def classify_contexts(text: str) -> List[str]:
    # Pure function of the article text and the constant phrase table; the same
    # articles are classified on every Alerts / News / My Team request, so the
    # result is memoised by text (a fresh list each call, callers may mutate it).
    if not isinstance(text, str):
        return list(_classify_contexts_cached(str(text or "")))
    return list(_classify_contexts_cached(text))


def classify_source_quality(source: str | None) -> str:
    blob = str(source or "").casefold()
    if not blob:
        return SOURCE_UNKNOWN
    if any(marker in blob for marker in OFFICIAL_SOURCE_MARKERS):
        return SOURCE_OFFICIAL
    if any(marker in blob for marker in OPINION_SOURCE_MARKERS):
        return SOURCE_OPINION
    if any(marker in blob for marker in AGGREGATOR_SOURCE_MARKERS):
        return SOURCE_AGGREGATOR
    if any(marker in blob for marker in MAJOR_SOURCE_MARKERS):
        return SOURCE_MAJOR
    if "sleeper" in blob:
        return SOURCE_OFFICIAL
    return SOURCE_BEAT if blob else SOURCE_UNKNOWN


def _confidence_from_text(text: str, *, source_quality: str, events: Sequence[str]) -> str:
    lower = str(text or "").lower()
    if any(contains_phrase(lower, phrase) for phrase in OFFICIAL_CONFIRMATION_PHRASES):
        return CONFIDENCE_OFFICIAL
    if source_quality == SOURCE_OFFICIAL and events:
        return CONFIDENCE_OFFICIAL
    if any(contains_phrase(lower, phrase) for phrase in COACH_STATEMENT_PHRASES):
        return CONFIDENCE_COACH
    if any(contains_phrase(lower, phrase) for phrase in STRONG_CONFIRMATION_PHRASES):
        return CONFIDENCE_STRONG
    if any(contains_phrase(lower, phrase) for phrase in SPECULATION_PHRASES):
        return CONFIDENCE_SPECULATION
    if source_quality == SOURCE_OPINION:
        return CONFIDENCE_SPECULATION
    if events:
        return CONFIDENCE_OBSERVATION
    return CONFIDENCE_SPECULATION


def _priority_adjustment(confidence: str, *, speculative: bool) -> int:
    if speculative or confidence == CONFIDENCE_SPECULATION:
        return -SPECULATION_PRIORITY_PENALTY
    if confidence == CONFIDENCE_OFFICIAL:
        return OFFICIAL_PRIORITY_BONUS
    if confidence == CONFIDENCE_STRONG:
        return STRONG_PRIORITY_BONUS
    if confidence == CONFIDENCE_COACH:
        return 2
    return 0


def classify_article(
    text: str,
    *,
    source: str | None = None,
    default_event: str = EVENT_HEADLINE,
) -> NewsSignal:
    """Classify one article into structured signal fields (no valuation)."""

    events = tuple(classify_contexts(text))
    source_quality = classify_source_quality(source)
    confidence = _confidence_from_text(text, source_quality=source_quality, events=events)
    speculative = confidence == CONFIDENCE_SPECULATION or source_quality == SOURCE_OPINION
    if events:
        # Prefer injury > transaction > role > off-field for primary label.
        order = (EVENT_INJURY, EVENT_TRANSACTION, EVENT_ROLE, EVENT_OFF_FIELD)
        primary = next((label for label in order if label in events), events[0])
        relevance_reason = ", ".join(events)
    else:
        primary = default_event
        relevance_reason = default_event
    notes: List[str] = []
    if speculative:
        notes.append("speculative_or_opinion")
    if source_quality == SOURCE_AGGREGATOR:
        notes.append("aggregator_source")
    return NewsSignal(
        events=events,
        primary_event=primary,
        confidence=confidence,
        source_quality=source_quality,
        speculative=speculative,
        priority_adjustment=_priority_adjustment(confidence, speculative=speculative),
        relevance_reason=relevance_reason,
        notes=tuple(notes),
    )


def relevance_reason_for_google_path(text: str) -> str:
    """Preserve legacy Google-news reason labels while fixing substring bugs."""

    signal = classify_article(text, default_event=EVENT_HEADLINE)
    if not signal.events:
        return EVENT_HEADLINE
    # Historical Google path collapsed transaction + off-field.
    labels: List[str] = []
    for event in signal.events:
        if event in {EVENT_TRANSACTION, EVENT_OFF_FIELD}:
            label = EVENT_TRANSACTION_DRAMA
        else:
            label = event
        if label not in labels:
            labels.append(label)
    return ", ".join(labels)


_TITLE_OUTLET_SUFFIX_RE = re.compile(
    r"\s*[\-\u2013\u2014|:]\s*(?:espn|cbs sports|cbssports\.com|yahoo sports|yahoo|rotowire|nbc sports|pro football talk|pft|"
    r"pro football rumors|profootballrumors\.com|nfl\.com|the athletic|sports illustrated|bleacher report|fox sports)\s*$",
    re.IGNORECASE,
)
_TITLE_STOPWORDS = frozenset(
    "a an the of for to in on at by with and or is are was be as from after before into over its his her their this that "
    "will has have had says said reportedly report reports per source sources nfl".split()
)
# Cross-outlet rewrites of one story arrive within hours of each other.
NEAR_DUPLICATE_WINDOW_SECONDS = 36 * 3600
_TRACKING_PARAM_PREFIXES = ("utm_", "fbclid", "gclid", "mc_", "ocid", "cmpid", "ftag", "taid", "partner")


def normalize_title(title: Any) -> str:
    """Headline reduced to its comparable core: outlet suffix stripped,
    case/punctuation/whitespace folded. Used by every dedupe key so the same
    headline with a different outlet tag or punctuation collides."""

    text = str(title or "")
    text = _TITLE_OUTLET_SUFFIX_RE.sub("", text.strip())
    text = re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()
    return text


def title_tokens(title: Any) -> frozenset:
    return frozenset(
        token for token in normalize_title(title).split() if token and token not in _TITLE_STOPWORDS
    )


def tokens_near_duplicate(a: Any, b: Any) -> bool:
    """True when two headline token sets describe the same story: heavy
    overlap relative to the shorter headline and a non-trivial Jaccard.
    Requires at least four content tokens on both sides so short generic
    headlines never collapse."""

    if len(a) < 4 or len(b) < 4:
        return False
    inter = len(a & b)
    if not inter:
        return False
    return inter / min(len(a), len(b)) >= 0.8 and inter / len(a | b) >= 0.5


def canonical_url(url: Any) -> str:
    """Stable URL for identity: lowercase scheme/host (``www.`` dropped),
    tracking params and fragment removed, trailing slash trimmed."""

    from urllib.parse import parse_qsl, urlencode, urlsplit

    raw = str(url or "").strip()
    if not raw:
        return ""
    try:
        parts = urlsplit(raw)
    except ValueError:
        return raw.lower()
    host = (parts.hostname or "").lower()
    if host.startswith("www."):
        host = host[4:]
    query = [
        (k, v)
        for k, v in parse_qsl(parts.query, keep_blank_values=True)
        if not k.lower().startswith(_TRACKING_PARAM_PREFIXES)
    ]
    path = parts.path.rstrip("/")
    out = f"{host}{path}"
    if query:
        out += "?" + urlencode(sorted(query))
    return out.lower()


def event_identity(item: Mapping[str, Any]) -> str:
    """Canonical identity for dedupe across syndicated URLs."""

    player = normalize_player_name(str(item.get("matched_player") or ""))
    reason = str(item.get("relevance_reason") or item.get("signal_primary_event") or "").lower()
    title = normalize_title(item.get("title"))
    # Bucket by day so updated syndicated copies collide.
    try:
        ts = float(item.get("published_ts") or 0)
    except Exception:
        ts = 0.0
    day = int(ts // 86400) if ts > 0 else 0
    raw = f"{player}|{reason}|{title[:96]}|{day}"
    return hashlib.sha1(raw.encode("utf-8")).hexdigest()


def enrich_news_item(item: Mapping[str, Any]) -> Dict[str, Any]:
    """Attach signal_* metadata. Does not mutate player valuation fields."""

    from modules import news_intelligence

    enriched = dict(item)
    text = article_text(enriched)
    signal = classify_article(text, source=str(enriched.get("source") or ""))
    # Keep existing relevance_reason when already set by matchers; still expose taxonomy.
    if not str(enriched.get("relevance_reason") or "").strip():
        enriched["relevance_reason"] = signal.relevance_reason
    enriched["signal_events"] = list(signal.events)
    enriched["signal_primary_event"] = signal.primary_event
    enriched["signal_confidence"] = signal.confidence
    enriched["signal_source_quality"] = signal.source_quality
    enriched["signal_speculative"] = signal.speculative
    enriched["signal_notes"] = list(signal.notes)
    enriched["signal_priority_adjustment"] = int(signal.priority_adjustment)
    enriched["event_identity"] = event_identity(enriched)
    fine_type, fine_evidence, confirmed_starter = news_intelligence.classify_fine_grained_event(text)
    enriched["football_event_type"] = fine_type
    enriched["football_event_evidence"] = list(fine_evidence)
    enriched["football_confirmed_starter"] = bool(confirmed_starter)
    return enriched


def names_collide(candidate: str, article_text_blob: str, *, roster_names: Sequence[str]) -> bool:
    """True when last-name-only matching would be ambiguous among roster names
    or against an NFL team's own city/nickname (see TEAM_NAME_SURNAME_COLLISIONS)."""

    last = player_last_name(candidate)
    if not last:
        return False
    has_team_name_collision = last in TEAM_NAME_SURNAME_COLLISIONS
    collisions = [
        name
        for name in roster_names
        if player_last_name(name) == last
        and normalize_player_name(name) != normalize_player_name(candidate)
    ]
    if not collisions and not has_team_name_collision:
        return False
    # If full normalized name of the candidate is present, not a collision hit.
    if contains_phrase(article_text_blob.lower(), normalize_player_name(candidate)):
        return False
    return True


_SURNAME_LEAD_STOPWORDS = frozenset(
    "the a an and or but plus also with for from per mr mrs ms dr coach qb rb wr te "
    "rookie veteran former star new young said says after before while when".split()
)


def other_first_name_before_surname(candidate: str, original_text: str) -> bool:
    """True when the article names a *different* person with the candidate's
    surname ("Russell Wilson" for candidate "Michael Wilson") and never names
    the candidate. Needs the original-case text to spot "First Last"."""

    last = player_last_name(candidate)
    parts = normalize_player_name(candidate).split()
    if not last or len(parts) < 2:
        return False
    first = parts[0]
    text = str(original_text or "")
    if contains_phrase(text.lower(), normalize_player_name(candidate)):
        return False
    pattern = re.compile(rf"\b([A-Z][a-zA-Z'\u2019\-]+)\s+{re.escape(last.capitalize())}\b")
    for match in pattern.finditer(text):
        lead = match.group(1).lower()
        if lead in _SURNAME_LEAD_STOPWORDS or lead == first:
            continue
        return True
    return False


def valuation_safe_fields() -> frozenset[str]:
    """Fields news enrichment is allowed to write on article dicts."""

    return frozenset(
        {
            "title",
            "summary",
            "content",
            "description",
            "body",
            "link",
            "published",
            "published_parsed",
            "published_ts",
            "source",
            "matched_player",
            "relevance_reason",
            "relevance_score",
            "priority_score",
            "is_sleeper_update",
            "signal_events",
            "signal_primary_event",
            "signal_confidence",
            "signal_source_quality",
            "signal_speculative",
            "signal_notes",
            "signal_priority_adjustment",
            "event_identity",
            "football_event_type",
            "football_event_evidence",
            "football_confirmed_starter",
            "matched_player_id",
            "matched_team",
        }
    )


def article_must_not_mutate_player_value() -> bool:
    """Contract marker used by tests — news never owns valuation math."""

    return True
