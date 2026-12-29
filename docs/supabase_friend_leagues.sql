-- Friends leagues (slice 1 of the beginner path): a friends league is a row in sim_lobbies with kind = 'friends'.
-- Applied by hand, service role, like the other sim_* migrations. NOT run by any code or workflow.
-- Additive only and safe to re-run: new nullable/defaulted columns, new tables, new indexes. Nothing is dropped,
-- rewritten or backfilled, so existing sim lobbies and members are untouched (their new columns stay NULL/default).
-- The API answers "friend_leagues_unavailable" until this has been run and FRIEND_LEAGUES_ENABLED is on.
--
-- Prerequisite: docs/supabase_sim_lobby.sql.
--
-- Privacy: age_checks stores ONLY '13_plus' or 'under_13' (never a birthday or birth year). Every table below is
-- written and read only by the API with the service role: RLS is on with no policy and no client grants.

-- 1. Friends league fields on the existing lobby tables.
alter table public.sim_lobbies add column if not exists kind text not null default 'sim';
alter table public.sim_lobbies add column if not exists sport text not null default 'football';
alter table public.sim_lobbies add column if not exists season smallint;
alter table public.sim_lobbies add column if not exists rules text not null default 'simple';
alter table public.sim_lobbies add column if not exists practice_seed bigint;
alter table public.sim_lobbies add column if not exists host_first_name text;
alter table public.sim_lobbies add column if not exists real_season_started_at timestamptz;

do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'sim_lobbies_kind_check') then
        alter table public.sim_lobbies add constraint sim_lobbies_kind_check check (kind in ('sim', 'friends'));
    end if;
    if not exists (select 1 from pg_constraint where conname = 'sim_lobbies_rules_check') then
        alter table public.sim_lobbies add constraint sim_lobbies_rules_check check (rules in ('simple', 'custom'));
    end if;
    if not exists (select 1 from pg_constraint where conname = 'sim_lobbies_host_first_name_check') then
        alter table public.sim_lobbies add constraint sim_lobbies_host_first_name_check
            check (host_first_name is null or char_length(host_first_name) <= 20);
    end if;
end $$;

alter table public.sim_lobby_members add column if not exists seat smallint;
alter table public.sim_lobby_members add column if not exists team_key text;
alter table public.sim_lobby_members add column if not exists fav_team text;
alter table public.sim_lobby_members add column if not exists practice_started_at timestamptz;
alter table public.sim_lobby_members add column if not exists practice_claim text;
alter table public.sim_lobby_members add column if not exists practice_game_id uuid;

-- Explicit, stable seats: the database picks exactly one winner when two people take the last seat. NULLs are
-- distinct in a unique index, so older sim members (seat NULL, team_key NULL) never conflict.
create unique index if not exists sim_lobby_members_seat_uidx on public.sim_lobby_members (lobby_id, seat);
create unique index if not exists sim_lobby_members_team_key_uidx on public.sim_lobby_members (lobby_id, team_key);
create index if not exists sim_lobbies_kind_host_idx on public.sim_lobbies (host_user_id) where kind = 'friends';

-- 2. People the commissioner removed cannot rejoin.
create table if not exists public.sim_lobby_removed (
    lobby_id uuid not null references public.sim_lobbies(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    removed_at timestamptz not null default now(),
    primary key (lobby_id, user_id)
);

-- 3. Server side age check: the result only. The birthday is used in memory and never stored or logged.
create table if not exists public.age_checks (
    user_id uuid primary key references auth.users(id) on delete cascade,
    result text not null check (result in ('13_plus', 'under_13')),
    checked_at timestamptz not null default now()
);

-- 4. Reports and blocks. target_text is copied by the server from the real league or team name.
create table if not exists public.league_reports (
    id uuid primary key default gen_random_uuid(),
    lobby_id uuid references public.sim_lobbies(id) on delete set null,
    reporter_id uuid not null references auth.users(id) on delete cascade,
    target_kind text not null check (target_kind in ('league_name', 'team_name', 'member')),
    target_user_id uuid references auth.users(id) on delete set null,
    target_text text not null check (char_length(target_text) <= 60),
    reason text not null check (reason in ('rude', 'harassment', 'spam', 'other')),
    status text not null default 'open' check (status in ('open', 'actioned', 'dismissed')),
    created_at timestamptz not null default now()
);
create index if not exists league_reports_open_idx on public.league_reports (created_at) where status = 'open';
create index if not exists league_reports_reporter_idx on public.league_reports (reporter_id, created_at desc);

create table if not exists public.league_blocks (
    blocker_id uuid not null references auth.users(id) on delete cascade,
    blocked_id uuid not null references auth.users(id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (blocker_id, blocked_id)
);

-- 5. Lesson progress, so it follows the person across web and app.
create table if not exists public.learn_progress (
    user_id uuid not null references auth.users(id) on delete cascade,
    lesson_key text not null check (lesson_key in ('lineup', 'points', 'waivers', 'trades', 'week')),
    done_at timestamptz not null default now(),
    primary key (user_id, lesson_key)
);

-- RLS on, no policies, no client grants: the API with the service role is the only reader and writer.
alter table public.sim_lobby_removed enable row level security;
alter table public.age_checks enable row level security;
alter table public.league_reports enable row level security;
alter table public.league_blocks enable row level security;
alter table public.learn_progress enable row level security;
revoke all on public.sim_lobby_removed from anon, authenticated;
revoke all on public.age_checks from anon, authenticated;
revoke all on public.league_reports from anon, authenticated;
revoke all on public.league_blocks from anon, authenticated;
revoke all on public.learn_progress from anon, authenticated;
