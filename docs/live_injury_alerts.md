# Live injury alerts runbook (for the box AI)

Goal: an "Injury Update" push goes out minutes after Sleeper changes a player's
status, not hours. Everything is repo-side and ships OFF. Nothing changes until
you run the steps below and set `LIVE_INJURY_TABLE=1`.

## What changed and why

Old path: Sleeper -> `scripts/sync_injury_status.py` (GitHub cron, ran about every
16 h in practice) -> commit to `data/players.db` -> box autopull (6-10 min) -> push
sweep (also GitHub cron). `players.db` is rebuilt every 6 h, so patching it on the
box would be overwritten.

New path: Sleeper -> `scripts/live_injury_sync.py` (box timer, every minute) ->
Supabase `live_injury_status` (+ `live_injury_status_events`) -> the same push
sweep, run immediately in-process. The sweep reads the table instead of
`players.db` for `status` / `injury_status` only when `LIVE_INJURY_TABLE=1`.
Push copy, dedup (`injury:{player_id}:{status}`), quiet hours, expiry and caps
are unchanged. The Alerts feed in the app is not wired to the table; only the
push sweep is.

**Latency is bounded by Sleeper's own feed.** We can only react once Sleeper's
`/players/nfl` shows the change. Expect: Sleeper update + up to ~60 s for the
next sync + sweep time (typically well under a minute for the sweep itself).
Sleeper asks clients not to poll that dump often; the sync uses a conditional GET
(ETag), so an unchanged feed costs a 304 with no body. If Sleeper starts
throttling, set the timer to 2-3 minutes (`OnUnitActiveSec`).

## Steps, in order

1. Apply the SQL: paste `docs/supabase_live_injury.sql` into Supabase Dashboard ->
   SQL Editor and run it. Idempotent, safe to re-run. Service-role only (RLS on, no
   policies).
2. Env file `/etc/fantasygmlab/live_injury.env` (chmod 600), same values the GitHub
   sweep used:
   ```
   SUPABASE_URL=...
   SUPABASE_SERVICE_ROLE_KEY=...
   OPS_ALERT_WEBHOOK_URL=...      # same Discord/Slack webhook as the ops health check
   # also copy any sweep vars you rely on (NOTIFICATION_EVENTS, PUSH_SWEEP_*)
   ```
   Leave `LIVE_INJURY_TABLE` out for now. The API/sweep container needs
   `LIVE_INJURY_TABLE=1` only where the sweep runs (here: the same env file).
3. Deploy this branch's code to the box (normal autopull) and create the venv at
   `/opt/fantasygmlab/.venv` with `pip install -r requirements.txt` (or edit the
   `ExecStart` paths in the units).
4. Dry run (reads Sleeper + table, writes nothing, sends nothing):
   ```
   cd /opt/fantasygmlab && set -a && . /etc/fantasygmlab/live_injury.env && set +a
   .venv/bin/python scripts/live_injury_sync.py --dry-run
   ```
   Expect `ok: true`, `seeding: true` the first time (empty table is seeded as a
   baseline with NO events and no pushes).
5. Seed for real, without any sweep: `.venv/bin/python scripts/live_injury_sync.py --no-sweep`.
   Run it again: expect `changed: 0` (or a handful) and exit 0.
6. Install and start the timers:
   ```
   sudo cp deploy/systemd/dynastygm-*.service deploy/systemd/dynastygm-*.timer /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now dynastygm-live-injury-sync.timer dynastygm-live-injury-watchdog.timer dynastygm-push-sweep.timer
   ```
7. Switch the sweep over: add `LIVE_INJURY_TABLE=1` to the env file (next run picks it
   up; no restart needed for the oneshot units).
8. After confirming the box timers work for a day, the GitHub workflows can be
   disabled (they are left in place, untouched): Push Trigger Sweep, Injury Status
   Sync, News Ingest and Ops Health Check run on the unreliable GitHub cron. Only
   disable Push Trigger Sweep once `dynastygm-push-sweep.timer` is confirmed.
   News ingest and the ops check are not moved by this change; keep them.
   Keep `injury-status-sync` on: it still keeps `players.db` current for everything
   else (it is also the fallback when the table is off).

## Reading the output

- Sync log: `journalctl -u dynastygm-live-injury-sync -n 20`. One line per run:
  `live_injury_sync {...}` with `changed`, `events`, `push_worthy`, `pushes_sent`,
  `fetch_to_sweep_done_seconds`, `runtime_seconds`.
  Exit codes: 0 ok, 2 Sleeper fetch failed (last good state kept), 3 Supabase
  unreachable or write failed, 4 env missing. Codes 2/3 are transient and retry next minute.
- Sweeps are serialized by a flock at `PUSH_SWEEP_LOCK_PATH` (default
  `/tmp/dynastygm_push_sweep.lock`); a busy sweep makes the other run skip, and
  the 2-minute timer delivers anything missed.
- Dedup: one row per change in `live_injury_status_events` (`event_key` =
  `player_id:version`), and the push log's `injury:{player_id}:{status}` id stops
  duplicate pushes to a user.

### Measuring latency

`live_injury_status_events` has `sleeper_fetched_at` (when the feed carrying the
change was fetched), `detected_at`, and `sweep_completed_at` /
`sweep_pushes_sent` (set after the triggered sweep). Sweep completion is the
closest durable proxy for "push sent":

```sql
select player_id, normalized_status,
       extract(epoch from (sweep_completed_at - sleeper_fetched_at)) as fetch_to_sweep_seconds
from public.live_injury_status_events
where sweep_completed_at is not null
order by detected_at desc limit 50;
```

For the end-to-end figure including Sleeper's own lag, compare against the time
the player's news/status appeared elsewhere (e.g. the NFL/beat reporter timestamp).

### Watchdog

`dynastygm-live-injury-watchdog.timer` runs every minute and checks the heartbeat
file `/var/tmp/dynastygm/live_injury_last_ok.json` (override with
`LIVE_INJURY_STATE_DIR`) that the sync writes after each successful run. If it is
older than 5 minutes (or missing) it posts to `OPS_ALERT_WEBHOOK_URL` (once per
30 min, plus a recovery message) and the unit shows as failed:
`systemctl status dynastygm-live-injury-watchdog`. If no webhook is set it only
logs to the journal. TODO for coridian_: confirm the webhook value is the same one
the ops health check uses.

## Rollback

Unset `LIVE_INJURY_TABLE` (remove it from the env file). The next sweep reads
`players.db` again, identical to before this change. The sync and watchdog can then
be stopped with `sudo systemctl disable --now dynastygm-live-injury-sync.timer dynastygm-live-injury-watchdog.timer`.
If the table is unreachable while the flag is on, the sweep falls back to
`players.db` on its own.
