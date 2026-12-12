# Onboarding / registration measurement reconciliation (2026-12)

Trigger: a read-only 30-day Supabase reconciliation showed 1 permanent vs 73 anonymous Auth accounts, 18 import starts / 5 completes /
10 failures, zero `signup_completed`, no `account_acquisition` registered rows and no iOS/Android events. Evidence labels: **[code]** read from
the repo and covered by tests, **[prod]** needs the owner's checks at the end. No production data was queried by this work.

## Findings
1. **Import telemetry could not answer "which platform / why" [code, fixed].** ESPN/Yahoo put the league provider in `props.platform` (the device
   field; the server coerces anything but web/ios/android to `web`), Sleeper sent no provider, a failed anonymous sign-in and any thrown error
   emitted nothing or an opaque `exception`, and mobile emitted no `league_import_*` at all. Now every event has `provider`, failures have a
   stable `reason` plus `error_class`, the server maps old-client `platform=<provider>` onto `provider`, and mobile emits the same events.
   Failure causes in the code (all with a retry path in the UI, none dead-ends): Sleeper `user_not_found` (display name/email typed), `no_leagues`, `unavailable`,
   `rate_limited`, `empty_username`; save `at_cap` (upsell), `league_not_found`, `not_available`, `espn_team_not_selected`; ESPN `private_league` (login sheet),
   `mapping_too_low` (deliberate honesty gate: not relaxed), Yahoo `denied|bad_state|exchange_failed|reconnect_needed`.
   The existing server tests `tests/test_league_import_error_paths.py` pin each Sleeper status against faked provider responses.
2. **Anonymous churn [code, fixed in part].** `signInAnonymously` was guarded only by the React `session` value, which is null while the lazily
   loaded auth client answers (and during a transient refresh failure), so a returning device, a double tap or two mounted forms minted new
   anonymous users. `startGuestSession` (web) and `signInAsGuest` (mobile) now ask the auth client for the persisted session first and share one in-flight call.
   Not fixable in code: Safari ITP deletes script-written storage after 7 days without interaction, and in-app browsers (Instagram, TikTok, Gmail) use separate or
   ephemeral storage, so some returning visitors will always be new anonymous users.
3. **`signup_completed` [code]: no suppressing defect found.** Client emit (AuthContext listener + email form with a shared once-marker), server allow-list, `account_kind`
   derivation and the server dedupe were exercised end to end in `tests/test_analytics_emission_e2e.py`: a signup event is stored with `signup_method`, `account_kind=registered`, hashed identity, and
   two signups never suppress each other. One real gap was fixed: account events were silently dropped on `/try/*` and `/sample-league` (demo routes are silent for everything else).
   With 1 permanent account in 30 days, zero events is consistent with that account predating the instrumentation or being the owner's/internal. Confirm with the SQL below.
   `account_acquisition` rows only appear after `docs/supabase_account_acquisition_2026_11.sql` has been run AND an account sends an event; if that table is empty, run the SQL check.
4. **Mobile analytics [code]: not broken.** Production builds default ON (`resolveAnalyticsEnabled`), batching flushes on background and every 30 s, the platform prop is `ios|android`, and the server accepts the
   okhttp/CFNetwork UA only when `platform` is ios/android (tested). Zero iOS/Android rows therefore means "no build with the flag out, or no tester has opened one" until proven otherwise (TestFlight testers count).

## Measurement limitations
- Provider is `unknown` for every import row written before this deploy; ESPN/Yahoo rows from older web builds cannot be recovered.
- Sequential funnel counts persons (stitched anon->account); a person who clears storage is two persons. Safari/in-app-browser storage loss inflates anonymous counts.
- Mobile has no UTM/install attribution; web attribution is first-touch props on events.
- `page_view` is deduped per tab; "last observed page" is the last page_view, not a verified exit.
- Internal/founder traffic is dropped at write time, so it is not countable in `excluded`.

## Exporter changes required
Use `GET /v1/founder/export/analytics?window=30d` with the bearer `FOUNDER_EXPORT_KEY` (not a founder user session). New blocks to read: `report.onboarding_conversion`
(`steps`, `onboarding_branch`, `imports.by_provider`, `platforms`, `pages`, `attribution`, `diagnostics`). Keep reading `audience` and `signup_reconciliation` as before. Treat
`diagnostics.expected_events_with_zero_rows` and `read_truncated` as flags beside every number. Stop deriving funnels from raw rows.

## Owner steps
1. Merge the two PRs; deploy the API, web-next and the next mobile build (mobile telemetry and guest reuse need a new build).
2. Generate and set the export key: `openssl rand -base64 48 | tr -d '\n='`; add `FOUNDER_EXPORT_KEY=...` to the API environment on the box; restart the API. Configure the exporter with it.
3. Confirm `DYNASTYGM_LAUNCH_ANALYTICS=1`, `ANALYTICS_HASH_SALT` set, and that `docs/supabase_account_acquisition_2026_11.sql` has been run (no new SQL is required by this change).

## Production verification checklist
After deploy (`curl https://api.fantasygmlab.com/health` shows the new build sha):
1. `curl -s -o /dev/null -w "%{http_code}\n" https://api.fantasygmlab.com/v1/founder/export/analytics` -> `401` (key set) or `503` (not set yet). Never 200 without a key.
2. `curl -s -H "Authorization: Bearer $FOUNDER_EXPORT_KEY" "https://api.fantasygmlab.com/v1/founder/export/analytics?window=7d" | jq '.export_schema_version, .report.onboarding_conversion.diagnostics, (.report.onboarding_conversion.steps|map({step,persons}))'` -> schema `1`, diagnostics present, 5 steps.
3. Same output has no `@`, no `anon_`, no UUID: `... | grep -Eci '@|anon_|[0-9a-f]{8}-[0-9a-f]{4}'` -> `0`.
4. Wrong key 9 times -> 401 then `429`; the API log shows `founder_export denied` / `served` lines with a hashed IP and no key.
5. Do one import with a throwaway Sleeper username that does not exist, in a private window, then in SQL (read-only, Supabase SQL editor):
```sql
-- import events with the new fields (rows from before deploy show null provider)
select props->>'provider' as provider, props->>'platform' as platform, event,
       props->>'reason' as reason, props->>'error_class' as error_class, count(*)
from public.analytics_events
where event like 'league_import_%' and occurred_at > now() - interval '30 days'
group by 1,2,3,4,5 order by count(*) desc;

-- account churn: new anonymous users per day vs distinct anonymous analytics ids (should converge after the web deploy)
select date_trunc('day', created_at)::date as day, count(*) filter (where is_anonymous) as new_anonymous,
       count(*) filter (where not coalesce(is_anonymous,false)) as new_permanent
from auth.users where created_at > now() - interval '30 days' group by 1 order by 1 desc;

-- signup events vs real accounts
select event, props->>'signup_method' as method, props->>'account_kind' as kind, count(*)
from public.analytics_events where event in ('signup_completed','guest_session_started','login_completed')
  and occurred_at > now() - interval '30 days' group by 1,2,3 order by 4 desc;
select signup_method, is_guest, count(*) from public.account_acquisition group by 1,2;

-- platform volume per day (is anything ios/android?)
select date(occurred_at) as day, coalesce(props->>'platform','(none)') as platform, count(*)
from public.analytics_events where occurred_at > now() - interval '30 days' group by 1,2 order by 1 desc, 2;
```
   Expect: your test import shows `provider=sleeper reason=user_not_found platform=web`; after a real sign-up `signup_completed` appears with `account_kind=registered`; `account_acquisition` gains a row with `is_guest=false`.
6. Open a TestFlight/internal build once; the platform query shows `ios`/`android` rows within a minute (flush on background). If it does not, the build predates the flag or `EXPO_PUBLIC_ANALYTICS_ENABLED=0` was set at build time.
