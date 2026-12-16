"""Watchdog for scripts/live_injury_sync.py: alert when the last successful sync is stale.

Run every minute by deploy/systemd/dynastygm-live-injury-watchdog.timer. Reads
the heartbeat file the sync writes after each successful run (no network, so it
still works when Supabase or Sleeper is down, which is exactly when it matters).

Alert channel: the same Discord/Slack-compatible incoming webhook the ops
health check uses, env ``OPS_ALERT_WEBHOOK_URL`` (JSON ``{"content": ...}``).
Without it the alert goes to stderr / the journal only. Alerts are throttled
to one per ``LIVE_INJURY_ALERT_REPEAT_MINUTES`` (default 30) and one all-clear
message is sent on recovery.

Exit codes: 0 fresh, 1 stale or missing heartbeat (so the unit shows failed).
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.request
from pathlib import Path
from typing import Any, Callable

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.live_injury_sync import state_path  # noqa: E402

MAX_AGE_ENV = "LIVE_INJURY_MAX_AGE_SECONDS"
DEFAULT_MAX_AGE = 300.0
REPEAT_ENV = "LIVE_INJURY_ALERT_REPEAT_MINUTES"
DEFAULT_REPEAT_MINUTES = 30.0


def heartbeat_age(path: Path, *, now: float) -> float | None:
    """Seconds since the last good sync, or None when there is no readable heartbeat."""

    try:
        return max(0.0, now - float(json.loads(path.read_text(encoding="utf-8"))["epoch"]))
    except Exception:  # noqa: BLE001
        return None


def post_webhook(url: str, message: str) -> None:
    req = urllib.request.Request(url, data=json.dumps({"content": message}).encode(), headers={"Content-Type": "application/json", "User-Agent": "DynastyGMWatchdog/1.0"})
    urllib.request.urlopen(req, timeout=15).read()  # noqa: S310 - operator-supplied https webhook


def check(
    *,
    now: float | None = None,
    environ: dict[str, str] | None = None,
    notify: Callable[[str, str], None] = post_webhook,
) -> tuple[int, str]:
    env = os.environ if environ is None else environ
    now = time.time() if now is None else now
    max_age = float(env.get(MAX_AGE_ENV) or DEFAULT_MAX_AGE)
    repeat = float(env.get(REPEAT_ENV) or DEFAULT_REPEAT_MINUTES) * 60.0
    hb = state_path()
    alerted = hb.with_name("live_injury_last_alert")
    age = heartbeat_age(hb, now=now)
    webhook = (env.get("OPS_ALERT_WEBHOOK_URL") or "").strip()

    def send(text: str) -> None:
        print(text, file=sys.stderr)
        if webhook:
            try:
                notify(webhook, text)
            except Exception as exc:  # noqa: BLE001
                print(f"webhook failed: {exc}", file=sys.stderr)

    if age is not None and age <= max_age:
        if alerted.exists():
            send(f"Live injury sync recovered (last good sync {int(age)}s ago).")
            alerted.unlink(missing_ok=True)
        return 0, f"live injury sync fresh ({int(age)}s old)"

    detail = "no heartbeat file" if age is None else f"last good sync {int(age // 60)} min ago"
    message = f"Live injury sync is STALE: {detail} (limit {int(max_age // 60)} min). Injury push alerts may be late. Check `journalctl -u dynastygm-live-injury-sync`."
    last = float("-inf")
    try:
        last = float(alerted.read_text())
    except Exception:  # noqa: BLE001
        pass
    if now - last >= repeat:
        send(message)
        try:
            alerted.parent.mkdir(parents=True, exist_ok=True)
            alerted.write_text(str(now))
        except OSError:
            pass
    return 1, message


def main() -> int:
    code, message = check()
    print(message)
    return code


if __name__ == "__main__":
    raise SystemExit(main())
