# Analytics metric definitions and Sheets exporter contract (Phase 1, 2026-11)

Code: `modules/analytics_metrics.py` (definitions), `modules/account_acquisition.py` (per-account record),
`modules/founder_analytics.build_report` (exposes them), `docs/supabase_account_acquisition_2026_11.sql` (owner-run DB change).
Evidence labels: **[code]** = inferred from reading the repo; **[prod]** = confirmed by production data. Nothing here
was confirmed by production data (no prod DB was queried); the owner checks at the end close that gap.

## Definitions (one shared implementation)

Rows first drop `environment = test`, then the single-page bot heuristic (`founder_analytics._filter_bot_like_sessions`).

| Metric | Definition |
|---|---|
| person | Account key (keyed hash `user_key`/`account_hash`) if present, else `anon_id` resolved through an anon->account link map built from rows carrying both (stitching). An anon id linked to more than one account (shared browser, salt rotation) is left unstitched. `session_key` is never a person. |
| unique_visitors / active_users | Distinct persons with any event in the window. Includes guests and sample-league visitors. |
| DAU / WAU / MAU | `unique_visitors` over trailing 1 / 7 / 30 UTC calendar days ending today. |
| sessions | Distinct real `session_key` (web, 30-min TTL). Rows without one (mobile, legacy): one per person per UTC day. |
| registered_users | Persons with an account key who were not guest-only. Pre-2026-11 rows have no `account_kind`; they count as registered and are also reported as `legacy_unclassified_users` (so registered is an upper bound until those age out). |
| guest_users | Persons whose only account activity is `account_kind=guest` (anonymous Supabase session). A guest who upgrades keeps the same user id and moves to registered. |
| engaged_users | Persons with >=1 `MEANINGFUL_ENGAGEMENT_EVENTS` event or a non-demo `feature_use` (not onboarding). Sample-league (`demo=true`) events never count as engaged. |
| signups | Distinct persons with `signup_completed` (first occurrence wins), broken down by `signup_method` (email / google / apple). |
| account_kind | Derived SERVER-side from the verified token on `/v1/e` (`visitor` / `guest` / `registered`); a client-sent value is overwritten. |

Why the old MAU was unreliable **[code]**: (1) `_identity_key` preferred the per-visit `session_key` over `anon_id`,
so a returning anonymous visitor became a new "user" each session; (2) no anon->account stitching in the DAU/WAU/MAU
path; (3) a hard 20,000-row read cap silently dropped the OLDEST rows of any larger window (MAU first, WAU unaffected);
(4) test rows and bot-shaped single page views were not removed in `retention_summary`. All four are fixed.
Which of these (plus the 2026-10-27 bot filtering and the 2026-11-21 hash-salt change) explains 544 -> 273 is **not
confirmed by prod data**; recompute with `window=all` (below) to see the like-for-like series.

## Truncation
`launch_analytics.max_read_rows()` (env `ANALYTICS_MAX_READ_ROWS`, default 200,000, ceiling 1,000,000) replaces the
20,000 constant. A read that hits the cap sets `read_truncated: true` in the report and adds a WARNING to
`partial_notes`; it is never silent. For very large volumes move aggregation into SQL (not done here: it needs an
owner-run function and the stitching rule above does not translate to a single query).

## Report fields (GET `/v1/founder/analytics?window=<24h|7d|30d|all>`)
- `audience`: `{as_of, dau, wau, mau, windows:{dau,wau,mau:{unique_visitors, registered_users, guest_users, anonymous_visitors, engaged_users, sessions, legacy_unclassified_users}}, signups, definitions}`; with `window=all` also `history[]` (60 days, one object per day with `dau, wau, mau, sessions, registered_dau, guest_dau, engaged_dau, engaged_mau`, all recomputed with the same rules, so history and today are like-for-like).
- `sample_league_funnel`: `{viewers, engaged, cta_clicked, signed_up_after_view, view_to_signup_pct}`.
- `try_link_funnel`: no-signup ad try links (`/try/<topic>`, events `feature_use feature=try_link`, `action` viewed | cta_click, `item_kind` = topic, always `demo=true`): `{viewers, cta_clicked, signed_up_after_view, view_to_signup_pct, by_topic}`; each person counts under the topic they viewed first. Demo views are never engagement.
- `signup_reconciliation`: events vs real accounts (`account_acquisition`): `signup_events_distinct, accounts_created_registered, accounts_created_guest, accounts_by_method, unlogged_signups`; `available:false` until the SQL file is applied.
- `read_truncated`, and the existing keys (`sessions`, `anonymous_users`, `hashed_accounts` are kept for compatibility but are NOT the stitched definition; exporters should switch to `audience`).
- `retention_summary()` (`dau/wau/mau`, `unique_users`, D1/D7/D30) now uses the stitched person id and excludes test rows.

## Identity stitching and privacy
No new identifier is introduced. Stitching only joins values already stored (anon_id <-> keyed account hash) from rows
that carry both, inside the server process; nothing raw leaves it. The keyed hashing (`ANALYTICS_HASH_SALT`) is
unchanged. Note: if the salt was set/changed mid-window, one person has two account keys; they are only joined when
they share an anon id with exactly one key (ambiguous anon ids stay split, a conservative choice).

## Sign-up tracking
- Web (`web-next/src/lib/signupTracking.ts`, AuthContext) and mobile (`mobile/src/lib/accountEvents.ts`, AuthContext) emit `signup_completed` with `signup_method` for email (incl. confirm-by-link), Google and Apple, and `guest_session_started` for guest sessions, once per account per device (local marker). A guest upgrade yields `signup_completed` once. **[code]**
- Reconciliation: `account_acquisition` rows come from the verified GoTrue user (real `created_at`, provider, `is_anonymous`) the first time an account sends any event; `signup_reconciliation.unlogged_signups` is the gap.

## Attribution
- Web keeps FIRST touch (`utm_*`, `referrer_host`, click id kind+value) and LAST touch (`lt_utm_source/medium/campaign`, `lt_referrer_host`, `lt_click_id`) in localStorage and sends both on every event. A referrer-only first touch no longer blocks a later UTM/click-id touch (upgraded); a plain referrer never displaces a campaign last touch.
- Persisted per account in `account_acquisition` (first touch + last touch at registration). Mobile has no UTM/install attribution (only `?ref=` referral codes); out of scope here.

## Sample league
`/sample-league` still sends nothing except `feature_use feature=sample_league action=viewed|tab|connect_cta` with `demo=true` (`trackSampleLeague`). `viewed` is once per browser session; `tab` carries `item_kind`. Conversion = viewer with a later `signup_completed` (same stitched person).

## Mobile analytics: end-to-end verification (static, **[code]**)
1. `mobile/src/lib/analytics.ts`: `resolveAnalyticsEnabled(env, __DEV__)`; unset -> ON in production builds, OFF in dev; `0` is the kill switch. `.env.example` and the App.tsx comment previously said the opposite (fixed).
2. Events POST to the API base URL `/v1/e` with the Supabase bearer token and `anon_id`; props limited to `analyticsCore.ALLOWED_PROP_KEYS`.
3. Server `/v1/e` requires `DYNASTYGM_LAUNCH_ANALYTICS=1` (default off in `analytics_enabled()`), then bot filter, `TRACKED_EVENTS`, `platform in {web,ios,android}`.
4. **Defect found and fixed:** the generic bot list contains `okhttp`, which is React Native Android's default User-Agent, so Android events were very likely dropped as bots. Now a self-declared `platform=android|ios` event with an okhttp/CFNetwork UA is accepted (`is_bot_user_agent_for_platform`); crawlers and curl-style clients still are not.
5. `mobile/fastlane/app_privacy_details.json` already declares Product Interaction (analytics, linked to user).
6. Mobile sends no `session_id`, so mobile sessions use the person-per-day approximation.
Whether a shipped binary actually sends events, and the real ingestion volume, are **not confirmed** (needs prod data).

## Owner steps
1. Run `docs/supabase_account_acquisition_2026_11.sql` in the Supabase SQL editor (idempotent). Until then everything degrades: no per-account rows, reconciliation reports `available:false`.
2. Optional env: `ANALYTICS_MAX_READ_ROWS` (default 200000). Confirm `DYNASTYGM_LAUNCH_ANALYTICS=1` and whether `ANALYTICS_HASH_SALT` is set (and since when).
3. Deploy the API, web-next and the next mobile build (the mobile signup/guest events and the Android fix only take effect on a new build; the okhttp server fix works for already-shipped builds).
4. Prod checks (inferred -> confirmed): `select count(*) from analytics_events where ts > extract(epoch from now() - interval '30 days')` (> 20000 confirms the old cap hypothesis); daily rows by `props->>'platform'` since 2026-11-22 (iOS/Android ingestion); `select signup_method, count(*) from account_acquisition group by 1` after a few days.

## What the separate private Sheets exporter must change
The exporter is not in this repo, so this is the exact contract to update (do not read `analytics_events` directly for these):
1. Read `GET /v1/founder/analytics?window=all` (founder auth as today) once per run. Use `audience.dau / wau / mau` (not `anonymous_users`, `hashed_accounts` or its own distinct-count over `session_key`/`anon_id`).
2. Add columns: `unique_visitors`, `registered_users`, `guest_users`, `engaged_users`, `sessions` (from `audience.windows.<dau|wau|mau>`), `legacy_unclassified_users`, `signups` (`audience.signups.distinct_signups`) with a method breakdown (`by_method`), and `signup_reconciliation.unlogged_signups`.
3. Re-baseline history: overwrite the historical DAU/WAU/MAU rows from `audience.history[]` (same definitions for every day) and mark the old series as "legacy definition"; do not splice old and new MAU.
4. If it reads raw rows, it must exclude `environment='test'`, stitch anon->account as above, and stop using `session_key` as an identity; prefer not to.
5. Read `read_truncated`; if true, write the value but flag the cell (a floor).
6. Attribution: read `account_acquisition` (service role) for signups by `utm_campaign`/`utm_source`/`signup_method`, and join to `profiles` / `billing_webhook_events` on `user_id` (impossible via `analytics_events`, whose keys are hashed).
7. Sample-league tile from `sample_league_funnel`.

## Sequential conversion funnel (2026-12, `modules/onboarding_funnel.py`)
Exposed as `report.onboarding_conversion` on `GET /v1/founder/analytics` and on the read-only export route below. Aggregates only
(no account key, anon id, email, name, username or league id). Same cleaned rows and the same stitched person as above.
- `steps[]` (SUPERSEDED 2026-12-31, see the section at the end): visit -> started a league import -> completed an import -> completed sign-up -> viewed a league
  (`dashboard_reached` / `first_game_plan_seen` / `league_overview_opened`). A person counts at a step only if they reached the
  previous one and the event is at or after it; `ever_reached_any_order` shows the unordered count (guests usually import before they register).
- `onboarding_branch[]`: sequential among people who saw onboarding: saw -> connect step -> import started -> import completed.
- `imports.by_provider[sleeper|espn|yahoo|mfl|fleaflicker|unknown]`: attempted / started / completed / failed persons, `abandoned_after_start`,
  `stranded` (failed and never completed anything in the window), `recovered_after_failure`, and the top `failure_reasons` and `failure_error_classes`.
  `unknown` = rows with no provider (written before 2026-12; ESPN/Yahoo rows from older web builds had the provider overwritten to `platform=web`).
- `platforms.{web,ios,android}`: events, persons, first/last event, `session_started` count, 14-day daily counts, and for ios/android a `diagnosis`.
- `pages`: entry page, last observed page, single-page exits without an import. `attribution`: first-touch channel (utm_source, else `referrer:<host>`, else direct) with persons, import-completed persons and sign-up persons, plus top campaigns, and `attribution_coverage_pct`.
- `diagnostics`: rows analyzed, exclusions (test rows, bot-like sessions), `read_truncated`, `account_acquisition_available`, and `expected_events_with_zero_rows`.

### Sign-ups: which field the exporter must read (2026-12)
Why the Conversion Funnel sign-up step read 0: `steps[].persons` for `signup_completed` is strict and sequential, so a person who
registered BEFORE importing a league (or never imported) counts 0 there, and that is not a bug in the data. Its meaning is unchanged
so history is not redefined. Read these instead (all additive, all aggregates, no identifiers; export schema stays `export_schema_version: 1`):
- **Sign-up column (real accounts): `report.onboarding_conversion.auth_signups.new_permanent_accounts`** for the requested window
  (`window_key` 24h | 7d | 30d | all; `all` = all permanent accounts). Source: Supabase Auth, by account creation time, guests excluded and
  reported in `new_guest_accounts`, upgrades in `guest_upgrades`, internal/test accounts excluded. If `auth_signups.available` is `false`
  the value is `null` with a `reason`: show "unavailable", never 0. `stale: true` means the last Auth read failed and cached data is shown.
  The same number sits beside the funnel step as `steps[step=signup_completed].auth_new_permanent_accounts` (+ `auth_source`).
  The full census is also in `report.account_census` (windows 1h/24h/7d/30d, 30-day history).
- Event-based, order-independent view: `report.onboarding_conversion.signups_any_order` = `persons_total`, `signed_up_before_import`,
  `signed_up_after_import` (includes guests who imported and then registered), `signed_up_never_imported`. Client-reported, so a floor;
  also on the step as `persons_any_order`. `steps[].persons` (strict) and `ever_reached_any_order` are unchanged.
- Staleness: `report.data_freshness` = `{scope, window_key, as_of, event_saving_enabled (boolean), read_source, overall, groups}` where
  `overall` and each of `groups.page_views | imports | signups | feature_use | premium_funnel` is `{newest_event_at, age_seconds}`
  (null when no such stored event in the window; use `window=all` for the true overall newest). Reading it: `event_saving_enabled=false`
  or old `age_seconds` on the server side means the SERVER stopped storing; fresh `newest_event_at` with an old spreadsheet means the exporter is stale.

League-import events (`league_import_started|completed|failed`) now carry `provider` (device `platform` is web|ios|android) and failures carry `reason` (stable code)
and, for a thrown error, `error_class` (`http_401`, `network`, ...). Mobile now emits the same events (it previously sent only `feature_use league_connect`, which the funnel still reads for old builds).

## Read-only export route for the desktop exporter
`GET /v1/founder/export/analytics?window=24h|7d|30d|all` with `Authorization: Bearer <FOUNDER_EXPORT_KEY>`.
- The key is accepted ONLY by this route. Unset or shorter than 32 characters: 503 (fail closed, nothing is compared). Wrong key: 401, and 8 wrong attempts per 10 minutes per IP: 429. 30 requests per 10 minutes per IP: 429. Result cached 60 s per window. Every call is logged as `founder_export served|denied` with a hashed IP, never the key.
- Returns `{ok, export_schema_version, generated_at, report}`; `report` is an allow-list (`audience`, `onboarding_conversion`, `signup_reconciliation`, `sample_league_funnel`, `try_link_funnel`, `onboarding_funnel`, `espn_import_outcomes`, `platforms`, `errors`, `event_count`, `bot_filtered_sessions`, `read_truncated`, `partial_notes`, `account_census`, `auth_vs_events_reconciliation`, `data_freshness`, window fields) with identifier-named keys scrubbed. No emails, names or user ids.
- Count tables, rebuilt from fixed fields only and left out when empty: `product_modules` (`module`, `users`, `sessions`, `views`, `meaningful_interactions`; Feature Adoption tab) and `premium` (`event`, `label`, `count`; premium funnel tab).
- `audience.history` (60 days) is only present with `window=all`: the Audience History tab needs its own `window=all` request.
- Owner steps: (1) generate a key: `openssl rand -base64 48 | tr -d '\n='`; (2) put `FOUNDER_EXPORT_KEY=<key>` in the API's environment on the box (next to `ANALYTICS_HASH_SALT`) and restart the API; (3) in the desktop exporter, send `Authorization: Bearer <key>` to the URL above instead of a founder user session; keep the key in the exporter's own secret store, never in the repo; (4) to rotate or revoke, change or unset the variable and restart.


## Corrections of 2026-12-31 (export schema version 2)
Audit: "Viewed a league" read 0 and sign-up read 0 or near 0. Causes confirmed in code, then fixed.

**Funnel.** The main chain is now visit, import started, import completed, viewed a league (`steps[].in_chain` true). Sign-up is
measured on its own beside it (`in_chain` false): `steps[step=signup_completed].persons` is the distinct people with a
`signup_completed` event in any order (same as `signups_any_order.persons_total`); the real account count is still
`auth_signups.new_permanent_accounts`. Step keys, their list order and every JSON field are unchanged, so the sheet script keeps
working; two numbers change meaning, which is why `export_schema_version` is 2: the sign-up `persons` (was strict, usually 0) and
`first_league_view.persons` (no longer has to come after sign-up). New: `onboarding_conversion.league_views` =
`{persons, persons_in_chain, returning_without_import_in_window, by_platform}`, the people who viewed a league whether or not they
imported in the window. Stored web history is recounted at read time under this definition; nothing is rewritten.

**Viewed a league.** Web: the `/dashboard/:id` page view (stored as `dashboard_reached`). App: the server maps the page view
`mobile/Dashboard` (the Today tab root, `mobile/src/navigation/routeTable.ts`) to the same event, with `platform` ios or android.
This is a server change, so it also covers app versions already installed. Other app screens are not mapped. App history before
this release cannot be recovered (no event existed).

**Once per person per UTC day.** A repeat of an "opened" event (route milestones and any event sent with a once key) is decided by
person, event, UTC day, league key (where known), platform. Write time: the in-process marker now carries the UTC day (it used to
live until the process restarted, and each of the API processes had its own). It is only an optimisation. Report time is what
makes it stable across restarts and processes: `analytics_metrics.collapse_daily_repeats` keeps the first stored row per key, using
only the rows already read (no database read per event, no migration). Cost: up to one stored row per process per person per
day instead of one in total, and a small in-memory set (cleared each UTC day, capped at 200,000 keys). Rows written by the server
under a once key carry `props.daily_once`; route-milestone rows are collapsed by event name so older rows are treated alike.

**Failed reads.** If the durable log is configured but the read fails, the report is `available: false`, `read_source:
"unavailable"`, every number absent, never 0, and the host-local file is no longer substituted. The local file is shown only when no
durable log is configured, labelled `read_source: "local_jsonl"`. The export adds top-level `available`, `read_source`, `window_key`
and the same keys inside `report`; a failed export is not cached. Billing-derived Pro rows (trial, subscribed, churned, checkout
completed, entitlement activated) read `available: false` when the webhook table cannot be read. Retention returns
`available: false` on a failed read.

**Paging.** The log is read newest first by keyset (`ts`, `id`), not by offset, so live inserts cannot repeat rows; rows are also
de-duplicated by `id`. A page that fails half way discards everything.

**Windows, bot rule, retention.** Every report reads at least the last 30 days; the bot rule and DAU/WAU/MAU are decided over that
basis whatever window was asked, then the other counts are cut back to the asked window. Retention uses the same cleaning (test
rows, bot rule, daily repeats). An unknown export window is a 400 (it used to be answered as 30d).

**Events nothing sends** read `status: "not_tracked"` with `count: null` instead of 0 (`founder_analytics.NOT_TRACKED_EVENTS`); the
four player pop-up events (`pqv_find_trades`, `pqv_build_offer`, `pqv_add_to_trade`, `pqv_view_waivers`) are now accepted.

**Main actions counted on the server** (`modules/action_counts.py`, `feature_use` feature `action_count`), only after a 2xx answer
whose body does not say it failed: `lineup_set` (manual save), `draft_started`, `solo_game_started`, `league_created`, `league_joined`,
`chat_message_sent` (a repeated send is not counted), `web_alerts_opt_in`. Identity is the hashed account key; `source_surface` is
`web` or `app`; never message text, names or ids. Friends and Sim leagues share these names (the request does not say which).
Waiver claims happen in Sleeper, so the tap on "Add now in Sleeper" is counted as `feature_use waivers sleeper_add_tapped`. The
Pro page view was already counted (`premium_viewed`, web and app).

**Privacy.** Account deletion clears the device analytics id, session id, first-touch attribution and (app) the queued events. The web
sends no analytics when Global Privacy Control or Do Not Track is on.

**Not done:** a settings toggle to opt out, excluding founder and tester accounts (needs a list from the founders), anything that
needs a database migration or a server setting.
