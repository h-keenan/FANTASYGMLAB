-- Projection audit log: Sleeper status next to the served weekly projection. Additive only.
-- Run in Supabase Dashboard -> SQL Editor (coridian_ applies it). Written/read by the
-- service role only (modules/projection_status_log.py, scripts/projection_status_snapshot.py).
-- RLS on, NO policies (no anon / authenticated access), same pattern as
-- docs/supabase_live_projection_snapshots.sql.

create table if not exists public.projection_status_snapshots (
    captured_at timestamptz not null,
    -- captured_at floored to the UTC hour: a re-run in the same hour is the same snapshot.
    capture_bucket timestamptz not null,
    season integer not null,
    week integer not null,
    player_id text not null,            -- Sleeper id (also the app's canonical id)
    gsis_id text,
    position text,
    team text,
    sleeper_status text,
    sleeper_injury_status text,
    sleeper_injury_body_part text,
    sleeper_injury_notes text,
    sleeper_injury_start_date text,
    sleeper_practice_participation text,
    sleeper_practice_description text,
    projection_status text not null,
    point_estimate double precision,
    mean_estimate double precision,
    low double precision,
    high double precision,
    confidence text,
    model_version text,
    -- set only when availability zeroed the projection (reserve_list, ruled_out, suspended)
    zero_reason text,
    availability_reason text,
    availability_multiplier double precision,
    -- the model's own estimate before the availability multiplier (basis.recent_weighted_avg_ppr)
    pre_availability_estimate double precision,
    opponent text,
    game_id text,
    kickoff_at text,
    inserted_at timestamptz not null default now(),
    primary key (capture_bucket, season, week, player_id)
);

create index if not exists projection_status_snapshots_week_player_idx
    on public.projection_status_snapshots (season, week, player_id);

alter table public.projection_status_snapshots enable row level security;

comment on table public.projection_status_snapshots is
    'Sleeper status/practice fields next to the served weekly projection, for the projection audit (false zeros, status staleness); service_role-only. See modules/projection_status_log.py.';
