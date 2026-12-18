# Projection status log runbook (for coridian_)

Purpose: the 2026-12-17 projection audit could not measure "false zeros" (a player
tagged IR/Out on Friday who then played, projected as exactly 0) or how stale a Tuesday
status is. This job records, four times a week, each pooled player's Sleeper status and
practice fields next to the weekly projection exactly as the external projections
endpoint serves it. It changes no model and no advice. It ships OFF.

What is logged (table `projection_status_snapshots`, one row per player per snapshot):
capture time, season, week, Sleeper id (and gsis id), position, team, Sleeper `status`,
`injury_status`, body part, notes, start date, `practice_participation`,
`practice_description`, the projection (`point_estimate`, `mean_estimate`, `low`, `high`,
`confidence`, `model_version`), `zero_reason` when availability zeroed it, and the
model's estimate before the availability multiplier. Pool: top 24 QB, 48 RB, 60 WR,
24 TE, 16 K by the model's estimate; a player the model zeroed for availability is ranked
by his pre-availability estimate so false zeros stay in the pool. About 170 rows per snapshot.

Source of the projection: `modules/player_projections.py` `project_player_week`, called
with the same inputs as the `/v1/external/projections` bulk endpoint. No league scoring and
no weather adjustment is applied (the in-app schedule view adds weather on top).

## Steps

1. Apply the migration: paste `docs/supabase_projection_status_snapshots.sql` into the
   Supabase SQL Editor and run it. Idempotent. Service role only (RLS on, no policies).
2. Create `/etc/fantasygmlab/projection_status_log.env` (chmod 600):
   ```
   SUPABASE_URL=...
   SUPABASE_SERVICE_ROLE_KEY=...
   PROJECTION_STATUS_LOG_ENABLED=1
   ```
   While the flag is missing or not `1`, the job exits 0 and writes nothing.
3. Dry run (collects, writes nothing):
   ```
   cd /opt/fantasygmlab && set -a && . /etc/fantasygmlab/projection_status_log.env && set +a
   .venv/bin/python scripts/projection_status_snapshot.py --dry-run
   ```
   Then once for real: `.venv/bin/python scripts/projection_status_snapshot.py`. Running it
   again inside the same UTC hour adds no rows.
4. Install the timer (Tue, Fri, Sat, Sun at 14:00 UTC, which is 9:00 or 10:00 in New York):
   ```
   sudo cp deploy/systemd/dynastygm-projection-status-log.{service,timer} /etc/systemd/system/
   sudo systemctl daemon-reload
   sudo systemctl enable --now dynastygm-projection-status-log.timer
   systemctl list-timers dynastygm-projection-status-log.timer
   ```
5. Run it from week 15 of 2026 through week 18, then 2027 weeks 1-6, then score it with
   `scripts/projection_status_score.py` (see its docstring). No model change before that.

Exit codes: 0 ok or disabled, 2 no regular-season week, 3 write failed, 4 enabled but
Supabase env missing (clear message on stderr; the API is never touched).
