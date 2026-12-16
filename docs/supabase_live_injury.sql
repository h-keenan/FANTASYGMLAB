-- Live injury status: current state + append-only change log.
-- Run by hand in Supabase Dashboard -> SQL Editor (no migration runner).
-- See docs/live_injury_alerts.md for the whole design and runbook.
--
-- OPTIONAL and idempotent (safe to re-run). Nothing in the app changes until
-- scripts/live_injury_sync.py is running AND the env var LIVE_INJURY_TABLE=1
-- is set; with either missing the push sweep keeps reading data/players.db.
-- Service-role only: RLS is on and there are deliberately NO policies, so the
-- anon/authenticated keys can read and write nothing.

create table if not exists public.live_injury_status (
    player_id text primary key,
    status text not null default '',              -- Sleeper roster status ("Active", "Injured Reserve")
    injury_status text not null default '',       -- Sleeper designation ("Questionable", "Out")
    normalized_status text not null default '',   -- lower(trim(coalesce(nullif(injury_status,''), status))); the push dedup key part
    version integer not null default 0,           -- bumped once per real change; makes event ids deterministic
    source_changed_at timestamptz not null default now(), -- when this sync first saw the new value
    updated_at timestamptz not null default now()
);

create table if not exists public.live_injury_status_events (
    id bigint generated always as identity primary key,
    event_key text not null unique,               -- '{player_id}:{version}', one durable id per change
    player_id text not null,
    prev_status text not null default '',
    prev_injury_status text not null default '',
    prev_normalized_status text not null default '',
    status text not null default '',
    injury_status text not null default '',
    normalized_status text not null default '',
    sleeper_fetched_at timestamptz not null,      -- when the Sleeper feed carrying this change was fetched
    detected_at timestamptz not null default now(),
    sweep_completed_at timestamptz,               -- when the push sweep that followed finished (latency measure)
    sweep_pushes_sent integer
);

create index if not exists live_injury_status_events_player_idx
    on public.live_injury_status_events (player_id, detected_at desc);
create index if not exists live_injury_status_events_detected_idx
    on public.live_injury_status_events (detected_at desc);

alter table public.live_injury_status enable row level security;
alter table public.live_injury_status_events enable row level security;

comment on table public.live_injury_status is
    'Current Sleeper injury/roster status per player, written every minute by scripts/live_injury_sync.py (service_role). Read by the push sweep when LIVE_INJURY_TABLE=1.';
comment on table public.live_injury_status_events is
    'Append-only log of status changes; event_key dedups retries. Latency columns: sleeper_fetched_at -> sweep_completed_at.';

-- Retention: events older than ~90 days are not needed. Run occasionally:
--   delete from public.live_injury_status_events where detected_at < now() - interval '90 days';
