# Production box runbook

What runs, how deploys work, and what to do when one is stuck. No secrets here.

## What runs

`docker compose ps` should show only:

- `mobile-api` (FastAPI, `services/mobile_api_service.py`)
- `web-next` (Next.js)
- `redis`
- `caddy` (reverse proxy)

Billing does **not** run on the box. Stripe and RevenueCat webhooks, checkout,
the billing portal and plans are Supabase Edge Functions
(`supabase/functions/`, see `docs/billing-on-supabase.md`). The old
`stripe-webhook` / `revenuecat-webhook` containers were retired in #1530.

## How a deploy works

1. A merge to `main` is picked up by the autopull timer (`fgl-release poll`).
2. The new revision is built as a **preview** and health-checked.
3. **Code-only** changes are promoted automatically.
4. Changes to Caddy, Compose, Supabase config or billing code are **blocked
   for review**. State is under `/var/lib/fantasygmlab/releases/`
   (`auto-promotion-blocked.json`).

Check where things stand:

```
fgl-release status
curl -s https://api.fantasygmlab.com/health   # "build" = live SHA
git ls-remote origin main                     # newest main SHA
```

If the `build` SHA is not the newest `main` SHA a few minutes after a merge,
the box is behind. Run `fgl-release status` and look for a blocked revision.

## Approving a blocked release

Read the diff first (what changed in `Caddyfile`, `docker-compose.yml`,
`supabase/`). If it needs a manual SQL migration, apply it in the Supabase SQL
Editor **before** promoting; promotion does not run or roll back migrations.

```
sudo /usr/local/sbin/fgl-release promote <sha> --schema-reviewed
```

Then confirm `/health` shows that SHA.

## Rolling back

```
sudo /usr/local/sbin/fgl-release rollback
```

Restores the previous release. It cannot undo database migrations.

## Host-local config: `docker-compose.override.yml`

Lives on the box, not in the repo. After editing it, always run
`docker compose config` and confirm it parses **before** promoting; a broken
override fails `docker compose ps` and can fail the deploy. Do not paste its
contents anywhere without redacting values (it holds service keys).

- Caddy's `depends_on` should list `mobile-api` and `web-next`, each
  `condition: service_healthy`. There is no `web` service any more.

## Reading API latency (`api_timing`)

The API times itself, so no Caddy logs are needed. Each of the 4 uvicorn workers
logs one line per route per 60 s (only routes that saw traffic), plus an
immediate line for any request slower than 1500 ms or any 5xx (max 5 per route
per window per worker). Only method, route template, status and duration are
recorded: never query strings, headers, ids, IPs or tokens. Unknown paths show as
`<unmatched>`.

```
docker logs --since 1h <api container> 2>&1 | grep api_timing
docker logs --since 1h <api container> 2>&1 | grep 'api_timing_event'          # slow / 5xx moments
docker logs --since 1h <api container> 2>&1 | grep 'api_timing pid' | grep 'c5xx=[1-9]'
```

Window line: `api_timing pid=7 window_s=60 method=GET route=/v1/dashboard/{league_id} n=120 p50=84.1 p95=910.4 p99=1480.2 max=1622.0 c4xx=3 c5xx=1 suppressed=0`.
`n` = requests in the window (that worker), `p50/p95/p99/max` = wall ms (percentiles
over the newest 1024), `c4xx`/`c5xx` = status counts, `suppressed` = event lines
dropped by the rate limit. `pid` separates workers; add the 4 workers for totals
(do not average percentiles). Event line: `api_timing_event method=GET route=... status=500 dur_ms=2210.4 reason=5xx|slow`.
`/health` is counted but never produces event lines.

Env (all optional): `API_REQUEST_TIMING=0` turns it off; `API_TIMING_SLOW_MS`
(1500; 0 disables slow events), `API_TIMING_WINDOW_S` (60),
`API_TIMING_MAX_EVENTS_PER_WINDOW` (5).

## Common problems

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Analytics or a new feature missing, `/health` SHA is old | Release gate blocked | `fgl-release status`, review, promote |
| `docker compose ps` errors | Bad `docker-compose.override.yml` | `docker compose config`, fix the key it names |
| `/health` 403 from a script | Cloudflare blocking the client | Use a normal browser/curl user agent from a trusted network |
| Purchase succeeded but paywall shows | Webhook did not write `profiles` | Check Stripe events, `billing_webhook_events`, then the `profiles` row |

## Supabase HTTP

All Supabase HTTP from the backend should go through `modules/supabase_http.py`
(`get/post/put/patch/delete`, same signatures as `requests`). It reuses one
pooled keep-alive session per process instead of a fresh TCP+TLS connection per
call. It keeps no auth or cookies (send the per-user Bearer token per call) and
does no retries. `modules/auth_supabase.py` and `modules/account_store.py` are
migrated and guarded by `tests/test_supabase_http.py`; other modules still use
bare `requests` and are being moved over.

## Secrets

Never print or paste env files, tokens or keys. If a key is exposed, rotate
it and update both the Supabase function secret and the box.
