"""In-app "Report a problem": a short free-text report stored in ``feedback_reports``.

Reuses the existing table (docs/supabase_feedback.sql) and its authenticated
insert policy (``auth.uid() = user_id``), so the row belongs to the signed-in
reporter and nothing is emailed or sent to a third party. The reporter picks
one fixed category and writes a short note; the screen name and app/web build
are attached automatically.
"""

from __future__ import annotations

import uuid
from typing import Any

FEEDBACK_TABLE = "feedback_reports"
FEEDBACK_TYPE = "problem_report"
# Key -> label shown to the reporter (kept here so the API, web and app agree).
CATEGORIES: dict[str, str] = {
    "wrong_data": "Something looks wrong",
    "broken": "Something is broken",
    "slow": "It is slow or stuck",
    "idea": "An idea",
    "other": "Something else",
}
PLATFORMS = frozenset({"web", "ios", "android"})
MAX_MESSAGE_LEN = 1000
MIN_MESSAGE_LEN = 3


def _short(value: Any, limit: int) -> str:
    return str(value or "").strip()[:limit]


def build_report_row(
    *, user_id: str, category: str, message: str, screen: str = "", platform: str = "", app_build: str = ""
) -> dict[str, Any] | None:
    """The ``feedback_reports`` row, or None when the category or note is not usable."""

    note = _short(message, MAX_MESSAGE_LEN)
    if category not in CATEGORIES or len(note) < MIN_MESSAGE_LEN or not user_id:
        return None
    return {
        "report_id": str(uuid.uuid4()),
        "user_id": user_id,
        "feedback_type": FEEDBACK_TYPE,
        "category": category,
        "message": note,
        "email": "",
        "can_contact": False,
        "app_build": _short(app_build, 40),
        "context": {
            "screen": _short(screen, 80),
            "platform": platform if platform in PLATFORMS else "unknown",
        },
    }
