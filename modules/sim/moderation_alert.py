"""Tell the founders soon when somebody reports a chat message or a name, without anybody having to look.

The league clock (``league_worker``, every minute, inside the API container) calls ``run`` after its pass. It reads the reports that
came in since the last alert and, when there are some, posts ONE line to the ops webhook the founders already have
(``OPS_ALERT_WEBHOOK_URL``, the one the ops health check and the injury watchdog use; no new secret).

* At most one alert per ``PERIOD_MINUTES`` (default 30): a lull is checked first, from a small state file, so a quiet minute reads
  nothing from the database. The attempt is written down BEFORE the post, so a webhook that is down is tried once per period, not
  once per minute.
* The line has counts and the commands to run, never message text, a name, a league or an account.
* A failed alert never breaks the pass: ``run`` catches everything, the post has a short timeout and it runs after the pass is done.
* Without ``OPS_ALERT_WEBHOOK_URL`` in the API's environment nothing happens (and nothing is read).
"""

from __future__ import annotations

import json
import os
import tempfile
import urllib.request
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any, Callable, Mapping

from modules.sim import league_chat, usernames
from modules.sim.league_store import LeagueStore, iso, parse_time
from modules.sim.store import SimStoreError

WEBHOOK_ENV = "OPS_ALERT_WEBHOOK_URL"
PERIOD_ENV = "SIM_MODERATION_ALERT_MINUTES"
STATE_ENV = "SIM_MODERATION_ALERT_STATE"
DEFAULT_PERIOD_MINUTES = 30.0
POST_TIMEOUT_SECONDS = 3
RUN = "docker compose exec -T mobile-api python -m modules.sim.league_moderation"


def state_path(env: Mapping[str, str]) -> Path:
    return Path(env.get(STATE_ENV) or Path(tempfile.gettempdir()) / "fantasydesk_moderation_alert.json")


def _last_alert(path: Path) -> datetime | None:
    try:
        return parse_time(json.loads(path.read_text(encoding="utf-8"))["at"])
    except Exception:  # noqa: BLE001 - no state, or a damaged one: treated as "never alerted"
        return None


def post_webhook(url: str, message: str) -> None:
    req = urllib.request.Request(url, data=json.dumps({"content": message}).encode(), headers={"Content-Type": "application/json", "User-Agent": "FantasyDeskModeration/1.0"})
    urllib.request.urlopen(req, timeout=POST_TIMEOUT_SECONDS).read()  # noqa: S310 - operator-supplied https webhook


def _after(text: Any, since: datetime) -> bool:
    try:
        return parse_time(text) > since
    except (TypeError, ValueError):  # an unreadable time is worth a look, never a missed alert
        return True


def new_reports(store: LeagueStore, since: datetime, *, chat_on: bool) -> dict[str, int]:
    """Reports that came in after ``since`` and nobody has decided on. Counts only."""

    from modules.sim import league_moderation  # lazy: it imports the worker, which imports this module

    counts = {"chat": 0, "names": 0, "usernames": 0}
    if chat_on:
        try:
            counts["chat"] = sum(1 for r in league_chat.waiting_reports(store) if _after(r["created_at"], since))
        except SimStoreError:
            pass
    try:  # team names in leagues and in the daily season; a status of "ok" or "gone" is decided already
        counts["names"] = sum(1 for r in league_moderation.rows(store) if r["status"] not in ("ok", "gone", "left") and _after(r["first"], since))
    except SimStoreError:
        pass
    try:
        counts["usernames"] = sum(1 for r in usernames.moderation_rows(store) if r["status"] not in ("ok", "gone") and _after(r["first"], since))
    except SimStoreError:
        pass
    return counts


def message_for(counts: Mapping[str, int]) -> str:
    total = sum(counts.values())
    parts = [f"{label} {counts[key]}" for key, label in (("chat", "chat messages"), ("names", "team names"), ("usernames", "usernames")) if counts.get(key)]
    commands = " | ".join(f"`{RUN} {sub}`".replace("  ", " ") for sub in ("chat list", "list", "username list"))
    return f"FantasyDesk moderation: {total} new report{'s' if total != 1 else ''} ({', '.join(parts)}). Look at them: {commands}"


def run(store: LeagueStore, now: datetime, environ: Mapping[str, str] | None = None, *, notify: Callable[[str, str], None] | None = None) -> dict[str, Any] | None:
    """One check. Returns what it did for the worker's line (counts only), or None when there was nothing to do. Never raises."""

    try:
        env = os.environ if environ is None else environ
        webhook = (env.get(WEBHOOK_ENV) or "").strip()
        if not webhook:
            return None
        period = timedelta(minutes=float(env.get(PERIOD_ENV) or DEFAULT_PERIOD_MINUTES))
        path = state_path(env)
        last = _last_alert(path)
        if last is not None and now - last < period:
            return None
        counts = new_reports(store, last or now - period, chat_on=league_chat.enabled(env))
        if not sum(counts.values()):
            return None
        try:  # the attempt is written down first: a dead webhook is tried once per period, and no state means no alert rather than one per minute
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps({"at": iso(now)}), encoding="utf-8")
        except OSError:
            return {"alert": "not sent: no place to remember it", **counts}
        try:
            (notify or post_webhook)(webhook, message_for(counts))
        except Exception:  # noqa: BLE001 - a failed alert is only a failed alert
            return {"alert": "failed", **counts}
        return {"alert": "sent", **counts}
    except Exception:  # noqa: BLE001
        return None
