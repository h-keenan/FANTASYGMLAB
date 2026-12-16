#!/usr/bin/env python3
"""Idempotent admin backfill: create missing public.account_acquisition rows from Supabase Auth.

DO NOT run casually against production. Default is a DRY RUN that prints aggregate counts only.
`--apply` inserts with `resolution=ignore-duplicates`, so existing rows (and their attribution) are never touched
and re-running is a no-op.

What is written, and ONLY this (every value comes straight from the Auth record):
  user_id, account_created_at (Auth created_at), is_guest (Auth is_anonymous), signup_method (identity provider, or
  "guest"), platform "" (unknown).
What is NEVER written: utm_*, referrer, click ids, last-touch fields, registered_at (no authoritative conversion
time exists in this table), or any analytics event. Attribution for these accounts stays empty on purpose; we do
not invent acquisition sources. `first_seen_at` takes the table default (now), which is why reports that need the
real creation time must use Auth `created_at` / `account_created_at`, not `first_seen_at`.

Uses the same SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY environment the API already uses. Prints no emails or ids.
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path
from typing import Any

import requests

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from modules import account_acquisition as aa  # noqa: E402
from modules import auth_account_census as census  # noqa: E402
from modules import launch_analytics as la  # noqa: E402


def build_rows(users: list[dict[str, Any]]) -> list[dict[str, Any]]:
    rows = []
    for u in users:
        uid = str(u.get("id") or "").strip()
        rec = census.classify(u)
        if not uid or rec is None or rec["deleted"]:
            continue
        guest = rec["kind"] == "anonymous"
        row = {
            "user_id": uid,
            "is_guest": guest,
            "signup_method": "guest" if guest else aa.signup_method_for(u),
            "platform": "",
            "account_created_at": str(u.get("created_at") or ""),
        }
        rows.append(row)
    return rows


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--apply", action="store_true", help="actually insert (default: dry run)")
    args = ap.parse_args(argv)
    config = la.load_analytics_supabase_config()
    if not config.configured:
        print("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set.", file=sys.stderr)
        return 2
    users: list[dict[str, Any]] = []
    fetch = census._admin_fetcher()
    for page in range(1, census.MAX_PAGES + 1):
        batch = fetch(page, census.PAGE_SIZE)
        if batch is None:
            print("Auth listing failed.", file=sys.stderr)
            return 1
        users.extend(batch)
        if len(batch) < census.PAGE_SIZE:
            break
    rows = build_rows(users)
    have: set[str] = set()
    offset = 0
    while True:
        resp = requests.get(
            f"{config.url}/rest/v1/{aa.TABLE}",
            headers=la._analytics_supabase_headers(config),
            params={"select": "user_id", "limit": "1000", "offset": str(offset)},
            timeout=20,
        )
        resp.raise_for_status()
        page = resp.json()
        have.update(str(r["user_id"]) for r in page)
        if len(page) < 1000:
            break
        offset += len(page)
    missing = [r for r in rows if r["user_id"] not in have]
    print(f"auth_accounts={len(rows)} acquisition_rows={len(have)} missing={len(missing)} "
          f"missing_permanent={sum(1 for r in missing if not r['is_guest'])} mode={'APPLY' if args.apply else 'DRY-RUN'}")
    if args.apply:
        for i in range(0, len(missing), 200):
            r = requests.post(
                f"{config.url}/rest/v1/{aa.TABLE}",
                headers=la._analytics_supabase_headers(config, prefer="resolution=ignore-duplicates,return=minimal"),
                json=missing[i : i + 200],
                timeout=30,
            )
            r.raise_for_status()
        print("inserted (duplicates ignored).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
