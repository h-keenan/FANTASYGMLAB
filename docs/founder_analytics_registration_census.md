# Founder Analytics registration census (2026-12)

## Why accounts were missing
Registration numbers used to come only from event-driven sources, never from Supabase Auth:

- `account_acquisition` rows are written by `modules/account_acquisition.record_account_acquisition`, called only from
  `POST /v1/analytics/event` in `services/mobile_api_service.py`, and only when analytics writes are enabled. An account that
  never sends a later authenticated event gets no row.
- `fetch_accounts` filtered by `first_seen_at` (when analytics first saw the account), not Auth `created_at`.
- `signup_completed` is a client event (web-next and mobile `AuthContext`); it is lost when the client never fires or
  delivers it. `analytics_metrics.signup_reconciliation` derived "registered accounts" from the table above, so every
  missing row was a missing account.

Supabase Auth has none of these gaps, so `modules/auth_account_census.py` now reads it directly and is the authority for
account existence and creation time. The live counts were NOT verified from this repo (no Supabase access).

## Source and rules
- Source: `GET {SUPABASE_URL}/auth/v1/admin/users` with the existing server-side service key (same config as
  `launch_analytics.load_analytics_supabase_config`). The key never leaves the server.
- Permanent = Auth `is_anonymous` is false. Anonymous = `is_anonymous` true. Missing email never means anonymous.
- Provider: first non-anonymous identity provider, else `app_metadata`; `email|google|apple|other`.
- Internal/test (excluded from every headline number, counted under `excluded`): email domain in
  `INTERNAL_EMAIL_DOMAINS` (`example.com`, `yawcompany.com`) or a truthy `test/is_test/test_account/internal/developer`
  flag in app or user metadata. Single config list in `auth_account_census.py`.
- Guest conversion: a permanent account whose earliest real identity was created more than 5 seconds after the account.
  The timestamp is that identity time. This is inferred from Auth identity timestamps; Auth keeps no explicit event.
- Disabled = `banned_until` in the future (counted, reported as `disabled_permanent`). Deleted accounts are not returned by
  Auth; `excluded.deleted` only counts soft-deleted records if present.
- Paginated (1000/page), cached 120 s, incremental refresh (newest-first, stops at the watermark), full resync hourly.

## Response (additive; `export_schema_version` stays 1)
New keys on `GET /v1/founder/analytics` (`report.*`) and `GET /v1/founder/export/analytics` (`report.*`):

- `account_census` (authoritative, Supabase Auth)
- `auth_vs_events_reconciliation` (Auth vs event-based, same window)

```json
{
  "account_census": {
    "available": true, "source": "supabase_auth_admin", "generated_at": "2026-12-15T12:00:00Z",
    "refresh_mode": "incremental", "accounts_read": 8,
    "total_permanent": 4, "total_anonymous": 1, "total_guest_conversions": 1, "disabled_permanent": 0,
    "permanent_by_provider": {"email": 2, "google": 1, "apple": 1, "other": 0},
    "windows": {
      "24h": {"new_permanent": 1, "new_permanent_previous": 0, "new_anonymous": 1, "new_anonymous_previous": 0,
              "guest_conversions": 1, "guest_conversions_previous": 0,
              "new_permanent_by_provider": {"email": 1, "google": 0, "apple": 0, "other": 0}}
    },
    "daily_history": [{"date": "2026-12-15", "new_permanent": 1, "new_anonymous": 1, "guest_conversions": 0,
                       "new_permanent_by_provider": {"email": 1, "google": 0, "apple": 0, "other": 0}}],
    "excluded": {"internal_test_permanent": 3, "internal_test_anonymous": 0, "deleted": 0,
                 "internal_email_domains": ["example.com", "yawcompany.com"]}
  },
  "auth_vs_events_reconciliation": {
    "available": true, "window_key": "30d", "auth_permanent_accounts": 3,
    "signup_completed_events_distinct": 0, "acquisition_registered_accounts": 1,
    "gap_vs_signup_events": 3, "gap_vs_acquisition": 2
  }
}
```
`windows` has keys `1h`, `24h`, `7d`, `30d`; `*_previous` is the equal-length period right before. `daily_history` is 30 UTC days.
When Auth is unreachable: `{"available": false, "reason": "..."}`. Windows are independent of the report `window` parameter.
No emails or ids appear anywhere. Existing keys are unchanged.

## Box Analytics exporter (lives outside this repo)
The exporter already calls `/v1/founder/export/analytics` with `FOUNDER_EXPORT_KEY`; the new keys arrive with no endpoint
change. The server-box exporter must add a new sheet tab (do not reuse the signup columns):

1. Tab `Accounts (Supabase Auth)`, one row per run: `auth_total_permanent`, `auth_total_anonymous`,
   `auth_guest_conversions_total`, `auth_new_permanent_1h|24h|7d|30d`, matching `_prev` columns from `*_previous`,
   `auth_new_anonymous_*`, `auth_conversions_*`, `auth_permanent_email|google|apple|other`, `auth_excluded_internal`.
2. Tab `Accounts daily`: upsert by `date` from `daily_history`.
3. Keep the existing signup columns but rename headers to `event_signup_completed_distinct` and
   `event_acquisition_registered` (from `auth_vs_events_reconciliation`), plus `gap_vs_signup_events`.
4. Skip the row (do not write zeros) when `account_census.available` is false.

## Backfill (not run)
`scripts/backfill_account_acquisition_from_auth.py` (dry run by default; `--apply` inserts with ignore-duplicates). It only
writes user id, Auth `created_at`, guest flag and provider. No attribution, no events, no conversion times are invented.
The census itself reads Auth live, so reports are correct without it; the backfill only fills `account_acquisition`.

## Verify live
`FOUNDER_JWT=<token> scripts/verify_account_census.sh` and compare `total_permanent` to Supabase Dashboard,
Authentication, Users (non-anonymous, minus internal/test).
