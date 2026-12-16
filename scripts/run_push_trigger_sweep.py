"""One-shot entrypoint for the automated push-trigger sweep.

Run by Render's fantasygm-lab-push-trigger-sweep cron job (see render.yaml)
on a schedule. Exits non-zero when Supabase service-role isn't
configured or the sweep failed closed (opt-outs unreadable) — per-account/per-league failures are logged and skipped
inside modules.push_triggers.run_push_trigger_sweep so a single bad league
can't fail the whole sweep (and the cron job) for everyone else.
"""

from __future__ import annotations

import fcntl
import json
import os
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from modules import push_triggers


LOCK_PATH_ENV = "PUSH_SWEEP_LOCK_PATH"
DEFAULT_LOCK_PATH = "/tmp/dynastygm_push_sweep.lock"


class SweepLocked(Exception):
    """Another sweep (box timer, live-injury trigger, or a manual run) holds the lock."""


def run_locked(runner=None) -> tuple[dict, int]:
    """main() under a non-blocking exclusive file lock so runs never overlap.

    Raises SweepLocked when another run holds it. The lock is advisory
    (flock) and dies with the process, so a crash never leaves it stuck.
    """

    path = os.environ.get(LOCK_PATH_ENV, "").strip() or DEFAULT_LOCK_PATH
    handle = open(path, "a+")
    try:
        try:
            fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError as exc:
            raise SweepLocked(path) from exc
        payload, code = (runner or run_all)()
        return payload, code
    finally:
        handle.close()  # closing releases the flock


def run_all() -> tuple[dict, int]:
    """(payload, exit_code) for one full sweep; main() prints it."""

    stats = push_triggers.run_push_trigger_sweep()
    trade_outcome_stats = push_triggers.run_trade_outcome_followup_sweep()
    receipt_stats = push_triggers.run_receipt_poll()
    payload = {"briefing_sweep": stats, "trade_outcome_sweep": trade_outcome_stats, "receipts": receipt_stats}
    # A red run is the freshness signal: the ops health check watches the age
    # of the last SUCCESSFUL "Push Trigger Sweep" run, so a sweep that could not
    # read opt-outs (and therefore sent nothing) must not look like a success.
    return payload, (0 if stats.get("configured") and stats.get("ok", True) else 1)


def main() -> int:
    payload, code = run_all()
    print(json.dumps(payload, indent=2))
    return code


if __name__ == "__main__":
    # --locked is what the box timer uses: skip quietly (exit 0) if a sweep is already running.
    if "--locked" in sys.argv[1:]:
        try:
            payload, code = run_locked()
            print(json.dumps(payload, indent=2))
            raise SystemExit(code)
        except SweepLocked:
            print(json.dumps({"skipped": "another sweep is running"}))
            raise SystemExit(0)
    raise SystemExit(main())
