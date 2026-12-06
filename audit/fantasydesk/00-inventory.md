# FantasyDesk growth audit, Step 0: inventory

Snapshot: origin/main at 99b4fb9f (2026-12-06). Method: code and docs read only. No builds, no browsers, no secrets read, no live endpoints called (except the public Sleeper docs page). Labels: **documented** = a repo file says so; **likely** = inferred from code; **estimate** = my number; **measured** = from real data (none exists in this audit yet, see section 2).

Brand note: the product is "FantasyDesk" in the store/app config (`mobile/app.json` name), while the repo, domains and bundle id still say FantasyGMLab / DynastyGM (`com.fantasygmlab.app`, `app.fantasygmlab.com`).

## 1. Product map

### 1.1 Platforms and release status

| Platform | Status | Evidence |
|---|---|---|
| Web (`web-next/`, Next.js, `app.fantasygmlab.com`) | Live (documented). Canonical auth/billing origin. | `supabase/functions/_shared/config.ts` (DEFAULT_APP_BASE_URL), `DEPLOYMENT.md` |
| Android | Live on Google Play (documented, last verified 2026-11-26). Release lane is a manual workflow to the Play **internal** track, so how widely it is released (production vs internal) is not stated: **not verified**. | `web-next/src/lib/appStoreLinks.ts`, `.github/workflows/android-release.yml` |
| iOS | No public App Store listing as of 2026-11-26 (iTunes lookup returned 0 results; `appStoreUrl` is null, landing shows "Coming soon"). Earlier docs say "in App Store review" (2026-10-21/28). TestFlight builds exist (iOS build number 50, version 1.0.0). Current review state: **not verified**, needs Apple App Store Connect. | `web-next/src/lib/appStoreLinks.ts`, `docs/competitive-audit-2026-10-r2.md`, `docs/LOGIC-AND-BASES-AUDIT-2026-10-28.md` row 27, `mobile/app.json` |

### 1.2 Billing and pricing

- **Web:** Stripe Checkout (embedded) and Stripe Billing Portal, run as Supabase Edge Functions: `create-checkout-session`, `billing-portal-session`, `billing-plans`, `stripe-webhook` (`supabase/functions/`, `docs/billing-on-supabase.md`). The web client is `web-next/src/lib/billingClient.ts`. Box-side Python webhooks and FastAPI `/v1/billing/*` (marked deprecated) are the rollback path only.
- **iOS/Android:** store purchases through RevenueCat (`mobile/src/lib/revenuecat.ts`, `mobile/src/screens/PaywallScreen.tsx`), webhook into Supabase Edge Function `revenuecat-webhook`. The paywall renders whatever packages the RevenueCat "current offering" holds (monthly/annual package types); store product ids and store prices are **not in the repo** (dashboard-configured; `docs/billing-go-live-checklist.md` says store prices are a separate owner decision).
- **Entitlement source of truth:** `public.profiles.entitlement` = `free` | `premium` (legacy name for GM Pro) | `front_office`, plus `trial_ends_at`. Idempotency log: `public.billing_webhook_events`.
- **Is live billing on?** Unknown. As of 2026-10-23 live Stripe cutover was **never completed** (keys empty, mode `test`; `docs/billing-go-live-checklist.md`), and `docs/billing-on-supabase.md` (2026-10-24) is a cutover checklist with live items unchecked. Whether Stripe live mode is on today is **not verified**. This is the single most important unknown for any revenue claim.
- **Pricing in code (fallback display values, documented as not the charge source of truth):** GM Pro $3.99/month, $19.99/year; Front Office $99.99/year (`modules/stripe_billing.py` DEFAULT_PLAN_DETAILS; checklist cites the 2026-10-22 decision). Launch Week promo Pro annual $29.99, Oct 12-18 2026 (expired; `modules/stripe_billing.py`). Note: the promo price is higher than the standing annual price, which looks odd, so likely a data error or a placeholder; confirm in Stripe.
- **Trial:** 3 days, Pro only, one per account, Stripe-native (`TRIAL_DAYS = 3`, `supabase/functions/_shared/config.ts`).
- **Paywall locations:** web `/premium` (`web-next/src/app/premium/page.tsx`), mobile `Paywall` screen plus `TrialLapsed` screen; server-side gate returns `reason: "premium_required"` with an `upsell` payload (`services/mobile_api_service.py`, many sites). Free caps: 4 Next Moves/Game Plan items (`modules/premium_benefits.py` FREE_NEXT_MOVE_ITEMS), saved-league cap (`FREE_LEAGUE_CAP_REASON`), limited trade ideas, 3 watchlist players (50 for Pro), 1 free Fantasy Sim season. Guests are asked to create an account first, never sold to (`docs/feature-map.md`). Audit docs: `docs/paywall-audit-2026-10.md`, `docs/audits/first-run-paywall-after-connect/`.

### 1.3 Feature and route map

Status key: Done = implemented with tests/docs and no known blocker; Half-built = exists but documented as unverified, gated off, or partial; Broken = known defect. No Broken item was found from code alone (that needs runtime testing, not done here). Source for the full route list: `docs/feature-map.md` (2026-11-03, code-read) cross-checked against `web-next/src/app/**/page.tsx`, `mobile/src/screens/`, and the API (177 route decorators in `services/mobile_api_service.py`, 73 under `/v1/leagues`).

| Area | Web | Mobile | API / modules | Status |
|---|---|---|---|---|
| Landing and first insight | `/` (`app/page.tsx`), `/sample-league`, `/try/[topic]`, `/features` | `Onboarding`, `SampleLeague`, `Features` | `/v1/public/try-examples`, `modules/launch_analytics.py` | Done (likely). Recent commits add a connect-step tabs flow (Connect / Sample / Play Fantasy Sim) with `/gm-game?quickstart=1` (commit 2b602c5d, PR #2252). |
| Onboarding | `/connect-league`, `/leagues` | `OnboardingScreen`, `LoginScreen` | `/v1/import`, `/v1/e` | Done (likely); funnel events exist (`feature_use` feature=onboarding step_viewed/skipped/completed) |
| Sleeper connect | `SleeperImportForm.tsx` | `HomeScreen` | `/v1/sleeper`, `/v1/me/link-sleeper`, `modules/sleeper*.py` | Done. Read-only username lookup. |
| Other platforms | Landing says Sleeper full; ESPN (cookies for private), Fleaflicker and MFL public leagues get only Today/Matchup/My Team | same | `/v1/espn`, `/v1/yahoo`, `modules/espn_leagues.py`, `fleaflicker_leagues.py`, `external_leagues.py`, `yahoo-import.md` | Half-built: trades/waivers are Sleeper only (`web-next/src/app/page.tsx` lines 61, 184); Yahoo is documented as an OAuth spike runbook (`docs/yahoo-oauth-integration-spike-runbook.md`), likely not shipped |
| Dashboard / Game Plan | `/dashboard/[id]` | `Dashboard` | `/v1/leagues/...`, `modules/dashboard_engine.py`, `game_plan_*` | Done. Free capped list, Pro full. Playoff-odds strip is app only. |
| Trades | `/trade-hub`, `/trade-analyzer`, `/trade-finder`, `/trade-offer`, `/trade-history`, `/community` | `Trades` (3 tabs), `TradeOffer`, `TradeHistory`, `Community` | `modules/trade_*`, `docs/trade-engine-v2.md`, `/v1/trade-outcomes`, `/v1/community` | Done. Trade Finder is Pro; Hub partial free. Trade builders flagged as the biggest un-templated UI debt (`docs/audits/module-status-board.md` #1). |
| Waivers | `/waivers/[id]` | `Waivers` | `modules/faab.py`, `waiver-*` docs | Done. FAAB shortlist and usage stats Pro. |
| Rankings | `/players/[id]`, `/dynasty-rankings/[position]`, `/dynasty-rookie-rankings`, `/dynasty-trade-value-chart`, `/dynasty-players/[slug]`, `/dynasty-tools` (public SEO) | `Players`, `PlayerDetail`, `CollegeProspects` | `/v1/players`, `/v1/public/dynasty-values`, `canonical_player_ranking.py` | Done. Public pages are web-only SEO surfaces. |
| Power rankings | `/league-rankings/[id]` | `Teams` | `modules/league_rankings.py` | Done. Playoff Odds is Pro. |
| GM Plan | `/gm-plan/[id]` (includes Team Situation, GM Targets) | `GmPlan` | `modules/gm_plan.py`, `gm_targets.py` | Done. Focus areas Pro, targets capped for Free. |
| Commissioner | `/commissioner/[id]` | `Commissioner` | `modules/commissioner_lineups.py`, `docs/commissioner-tools.md` | Done (likely), Pro-gated (so a commissioner must pay before the league can benefit; a growth friction point) |
| Fantasy Sim / GM Game | `/fantasy-sim/[id]` (Season Outlook forecast, Pro), `/gm-game` (hands-on sim; quickstart needs no league) | `FantasySim`, `GmGame` | `modules/sim/` (engine, game_api); legacy world API behind `SIM_ENABLED` (default off) | Done for forecast and GM game (1 free season, Pro up to 3 saves). The "public sim leagues / invite lobbies" idea in the memory notes (2026-11-15) has no lobby or invite code in `modules/sim`: Half-built or not started (likely). |
| Draft | `/draft-center/[id]`, `/live-draft/[id]` | `DraftCenter`, `PickDetail`, `LiveDraft` | `modules/draft_*`, `live_draft*.py` | Half-built: Live Draft recommendation engine not verified against a real in-progress draft (`docs/roadmap.md`), tagged "Coming soon" in one audit |
| Share cards | `/share-card/trade`, `/public-trade`, `/player` route handlers | share sheets | `modules/share_card_renderer.py`, `share_card_qr.py`, `share_recommendation_cards.py` | Done. Free users can share. Events `share_card_opened/shared` exist. |
| Referrals | `ReferralCard.tsx` on Account, `?ref=` capture in `SleeperImportForm` | Account/More invite link | `/v1/referrals/my-code`, `modules/referrals.py` | Done in code: 3 distinct leaguemates who connect Sleeper = 30 days Pro, max 3 months. The module docstring still describes Streamlit session state, so whether the reward is granted in the current stack is **not verified** (likely, since the API route and web card exist). No public referral numbers. |
| Premium gating | `/premium` | `Paywall`, `TrialLapsed` | `premium.py`, `premium_benefits.py`, `premium_conversion.py`, `free_tier_ledger.py` | Done. |
| Notifications | Alerts page | push (Expo), `Alerts` | `/v1/push`, `/v1/notifications`, workflow `push-trigger-sweep.yml` | Done (likely) |
| Account / data rights | `/account`, `/legal/[key]` | `More`, `LegalPage` | `/v1/me/export`, `delete-account` edge function | Done |
| Founder analytics | `/founder-analytics` | `FounderAnalytics` | `GET /v1/founder/analytics`, `modules/founder_analytics.py` | Done, but only as good as the stored events |
| Ads | none | `mobile/src/lib/ads.ts` | none | Not built (fully stubbed) |
| Waitlist / email capture | none found | none | none | Not built. No email service except Supabase auth mail (`DEPENDENCIES.md`). |

Known quality debt (documented): module status board lists 92 one-off/legacy modules; web/app parity gaps 106 web and 127 app (`docs/audits/module-status-board.md`).

## 2. Data sources

Reading the repo is all I could do. I did not query any live system. The local `data/launch_analytics.jsonl` does not exist in the main checkout or this worktree, so there is **no measured funnel data available here**.

| Source | Access from here | Contents | What is needed |
|---|---|---|---|
| `public.analytics_events` (Supabase; `docs/supabase_analytics_events.sql`, writer `modules/launch_analytics.py`, reader `modules/founder_analytics.py`) | No. service_role only, RLS with no policies. | event name, ts, build, env, `session_key`/`anon_id` (pseudonymous), `user_key`/`account_hash` (keyed hash), `props` jsonb (allowlisted: utm_*, referrer_host, click_id kind, step, account_kind, signup_method, platform). No emails. 120-day prune applies to the local JSONL only; the table is unbounded. | coridian_ runs SQL A below. |
| `public.account_acquisition` (`docs/supabase_account_acquisition_2026_11.sql`) | No | one row per auth user: created/registered time, signup_method, is_guest, platform, first-touch and last-touch utm, referrer_host. Only joinable to profiles by raw user_id (analytics_events cannot join). | SQL B. Table exists only if the owner applied the migration; check first. |
| Supabase auth users | No | signup counts and providers | SQL C (aggregate). |
| `public.profiles` (entitlement, trial_ends_at, stripe_*, revenuecat_*) | No | tier, trial state | SQL D (aggregate). |
| `public.saved_leagues` | No | league connections per user | SQL E (aggregate). |
| Referrals | No. Stored in `user_settings.settings` JSONB keys `referral_program` and `referral_attribution` (no table). | invite attributions and comp months | SQL F (aggregate). |
| `public.billing_webhook_events` | No | per-event outcome, `trial_transition` (started/converted/canceled) by provider | SQL G. Founder Analytics already derives trials/subscribed/churned from this. |
| Stripe | The Stripe MCP plugin exists in this environment but is unauthenticated; I did not authenticate. | customers, subscriptions, MRR, refunds, fees | coridian_ or Zach: Dashboard > Billing > Subscriptions export, and Reports > Revenue summary (live mode). Aggregates only. |
| RevenueCat | No | iOS/Android subs, trials, conversions, MRR, churn | Dashboard > Charts (Active subscriptions, MRR, Trial conversion, Churn), export CSV. Check sandbox vs production filter. |
| App Store Connect | No | impressions, product page views, downloads by source, proceeds, TestFlight installs | Analytics > Acquisition and Sales and Trends CSV; TestFlight > tester count. Needs Zach (account holder). |
| Google Play Console | No | installs, store listing conversion, active installs, ratings, revenue | Statistics and Financial reports CSV; release track status (internal vs production). |
| Waitlist | None exists | n/a | Confirm there is no external list (Typeform, email tool) elsewhere. Ask the owners. |
| Sentry | No (DSN may be unset; `docs/error-monitoring.md` says confirm in prod) | errors only, no PII; not a growth source | Only useful for crash-free rate. Ask coridian_ whether `SENTRY_DSN` is set and the plan tier. |
| Landing/ad attribution | No | utm and click ids land inside `analytics_events.props` | `docs/ad-attribution.md`. No ad spend data exists in the repo. |
| Public pages / Search Console | No | SEO impressions for `/dynasty-*` pages | Google Search Console export (queries, pages, clicks) if verified; sitemap at `web-next/src/app/sitemap.ts`. |

### SQL for coridian_ (Supabase SQL Editor; read only, aggregate only, no PII)

Save outputs as CSV into `audit/fantasydesk/data/` (git-ignored). Skip any block whose table does not exist.

```sql
-- A. Funnel: distinct sessions/users per event, last 90 days, by day
select date_trunc('day', occurred_at)::date as day, event,
       count(*) as events,
       count(distinct nullif(session_key,'')) as sessions,
       count(distinct nullif(user_key,'')) as users
from public.analytics_events
where occurred_at >= now() - interval '90 days'
  and event in ('landing_viewed','sample_league_cta_clicked','guest_session_started','guest_league_selected',
    'guest_first_useful','signup_started','signup_completed','onboarding_completed','league_import_started',
    'league_import_completed','league_import_failed','dashboard_reached','first_game_plan_seen','trade_hub_opened',
    'trade_analyzer_analyzed','waivers_opened','share_card_shared','premium_viewed','premium_cta_clicked',
    'premium_gate_seen','checkout_started','checkout_completed','premium_entitlement_activated','feature_use')
group by 1,2 order by 1,2;

-- A2. Onboarding steps (feature_use / onboarding)
select props->>'step' as step, props->>'step_index' as idx, props->>'action' as action,
       count(distinct coalesce(nullif(user_key,''), nullif(anon_id,''))) as users
from public.analytics_events
where event='feature_use' and props->>'feature'='onboarding'
group by 1,2,3 order by idx::int nulls last;

-- A3. Acquisition: signups and checkouts by source (analytics_events props)
select coalesce(props->>'utm_source', props->>'referrer_host','(direct)') as source, event,
       count(distinct coalesce(nullif(user_key,''), nullif(anon_id,''))) as users
from public.analytics_events
where event in ('landing_viewed','signup_completed','league_import_completed','checkout_started','checkout_completed')
group by 1,2 order by 3 desc limit 200;

-- B. Accounts by signup method, platform, week
select date_trunc('week', coalesce(registered_at, first_seen_at))::date as week,
       signup_method, platform, is_guest, count(*) as accounts
from public.account_acquisition group by 1,2,3,4 order by 1;

-- B2. Accounts by first-touch source
select coalesce(utm_source, referrer_host, '(direct)') as source, utm_medium, count(*) as accounts
from public.account_acquisition group by 1,2 order by 3 desc limit 100;

-- C. Auth users by week and provider
select date_trunc('week', created_at)::date as week,
       coalesce(raw_app_meta_data->>'provider','unknown') as provider,
       count(*) as users, count(*) filter (where coalesce(is_anonymous,false)) as anonymous
from auth.users group by 1,2 order by 1;

-- D. Tiers and trials
select entitlement,
       count(*) as profiles,
       count(*) filter (where trial_ends_at is not null) as ever_trial,
       count(*) filter (where trial_ends_at > now()) as in_trial_now,
       count(*) filter (where stripe_customer_id is not null) as has_stripe,
       count(*) filter (where revenuecat_app_user_id is not null) as has_revenuecat
from public.profiles group by 1;

-- E. League connections: users by number of saved leagues
select n as leagues, count(*) as users from (
  select user_id, count(*) n from public.saved_leagues group by 1) t group by 1 order by 1;

-- F. Referrals (JSONB, counts only)
select count(*) filter (where settings ? 'referral_attribution') as referred_users,
       count(*) filter (where settings ? 'referral_program') as referrers
from public.user_settings;

-- G. Billing lifecycle by provider, week
select provider, trial_transition, outcome, entitlement,
       date_trunc('week', received_at)::date as week, count(*) as events
from public.billing_webhook_events group by 1,2,3,4,5 order by 5;
```

Also ask coridian_: is Stripe in live mode, how many real (non-test) paid subscriptions exist, and what are the real RevenueCat and Play/App Store product prices.

## 3. Costs

Almost nothing in the repo states a price. Everything below is an **estimate** from public list prices I know, unless marked documented. No invoices were seen.

| Item | Basis | Monthly (USD) | Label |
|---|---|---|---|
| Self-hosted box (Docker Compose: API, web-next, Redis, Caddy) | `DEPLOYMENT.md`, `docs/box-runbook.md`; no provider or price stated | 0 to 60 (owned hardware vs small VPS) | estimate (existence documented, cost not) |
| Cloudflare (tunnel/DNS) | `docs/incident-runbook.md` mentions Cloudflare tunnel | 0 (free plan) | estimate |
| Supabase | plan not stated; billing doc says Edge Functions do not need Pro; `docs/SUPABASE_SETUP.md` notes free-tier mail limits | 0 to 25 | estimate |
| Sleeper API | free for non-commercial; **commercial use requires contacting Sleeper** (see section 4) | unknown, possibly a licence fee | not verified |
| nflverse data | CC BY 4.0, GitHub Actions jobs (`docs/advanced-stats-licensing-2026-11.md`) | 0 | documented |
| CFBD / college data | `modules/college_prospect_ingest.py` and a college-ingest workflow exist; no CFBD key or price documented in what I read | 0 to 10 | estimate, not verified |
| FantasyCalc values | `modules/fantasycalc.py`, `data/fantasycalc_values.csv`; public endpoint use, terms not checked | 0 | estimate, not verified |
| LLM API | none: "No AI API anywhere in the backend" (`DEPENDENCIES.md`) | 0 | documented |
| Sentry | optional, inert without DSN; render.yaml says "create a free Sentry project" | 0 | documented (free), tier in prod unknown |
| GitHub Actions | many scheduled workflows (`.github/workflows/`), macOS runner for iOS release | 0 to 20 | estimate |
| Expo / EAS | `docs/audits/2026-11-dependency-and-freshness.md` mentions an EAS plan queue; builds also run via fastlane/CI | 0 to 19 (free vs Starter) | estimate |
| RevenueCat | free until a revenue threshold, then a % of tracked revenue | 0 | estimate |
| Stripe | 2.9% + 30 cents per charge, no fixed fee | variable | estimate |
| Apple Developer Program | 99/yr | ~8 | estimate (list price) |
| Google Play developer | 25 one-time | 0 | estimate (list price) |
| Domains (fantasygmlab.com, fantasydesk.app) | registrar Porkbun mentioned in `docs/production-launch-configuration.md` | ~2 | estimate |
| Store commissions | Apple/Google 15% under the small business programs | % of revenue | estimate |

**Monthly total range (fixed costs, estimate): roughly 10 to 140 USD**, most likely under 60. Variable: payment processing and store commission, plus a possible Sleeper commercial licence. Nothing here is documented as an actual bill; get the real numbers from coridian_ and Zach.

## 4. Sleeper terms

Fetched https://docs.sleeper.com/ on 2026-12-06 (the only external fetch made). Findings, quoted or closely paraphrased:

- Rate limit: "stay under 1000 API calls per minute, otherwise, you risk being IP-blocked." The code mirrors this (`modules/sleeper_budget.py`, `SLEEPER_CALLS_PER_MINUTE=1000`, soft threshold 70%, last-known-good cache). Compliant by design. One shared box IP, so growth is capped by this budget.
- Player list endpoint: "intended only to be used once per day at most." The repo caches a dump (`data/sleeper_players.json`, `docs/audits/2026-11-dependency-and-freshness.md` territory); frequency of the refresh was not checked here: **verify**.
- Read-only, no auth: "The Sleeper API is a read-only HTTP API", no token. Matches the app's claim "We never ask for your Sleeper password" (`docs/ui-patterns.md`).
- **Commercial use: "The API is free for non-commercial use only. For commercial use ... please reach out to us directly."** FantasyDesk charges for Pro and is built on Sleeper data. No evidence in the repo of an agreement or contact with Sleeper. This is the largest external risk to the business: a launch, paid growth or store feature could draw attention, and Sleeper could block the IP or demand terms. **Not verified**: whether a licence exists off-repo; ask coridian_/Zach.
- Attribution: required when using Sleeper **trending** data ("Please give attribution to Sleeper"). Whether the app uses the trending endpoints and attributes them was not checked: **verify** (`grep trending modules/`).
- Terms of service and trademark/brand guidelines: the docs page links none. A Sleeper ToS and brand policy were **not verified** (not fetched).

Sleeper naming in repo copy (marketing and trademark risk):
- Landing, onboarding and legal copy use "Sleeper" nominatively ("Connect with your Sleeper username", "Works with Sleeper leagues") in `web-next/src/app/page.tsx`, `web-next/src/app/dynasty-tools/page.tsx`, `mobile/src/data/legalContent.json`. The legal text has a non-affiliation disclaimer (legalContent.json lines 31, 90, 165, 226). Low risk, standard nominative use.
- App Store plan (`docs/app-store-assets-plan.md`, lines 77 and 140-157) proposes the keyword field value "sleeper" and a target audience "sleeper fantasy", and itself flags "check naming/trademark rules; do not use logos". Apple guideline 2.3.7 and 5.2 make a third party's trademark in keywords/metadata a rejection and legal risk; **do not use "Sleeper" in the app name, subtitle or keywords** without permission. High risk if done, currently only a proposal.
- Sleeper player avatars come from `sleepercdn.com` (`modules/sleeper.py`), hotlinking Sleeper-hosted images and likely headshots of NFL players (also a rights question, not verified).
- Marketing "beat Sleeper" positioning from memory notes should avoid logos and comparative claims that imply affiliation.

## 5. Biggest gaps (what blocks the growth audit)

1. No measured data at all: every analytics source is behind Supabase/Stripe/RevenueCat/App Store access that only owners have. Run the SQL above first.
2. Billing status unknown: live Stripe cutover was incomplete as of late October; revenue and store prices are not in the repo.
3. Sleeper commercial licensing is an unresolved legal dependency.
4. iOS has no public listing (as of 2026-11-26); Android production reach is unclear. Distribution is mostly web.
5. No waitlist, email capture or ad spend data; referral program numbers unknown and its docstring is stale.
6. Pro gates commissioner, draft, Trade Finder, playoff odds, so the highest-viral roles (commissioners, drafters) hit a paywall.
