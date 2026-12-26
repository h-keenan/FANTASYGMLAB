-- Fantasy Sim friend lobbies (invite and public), the smallest slice of the multiplayer league plan
-- (docs/audits/2026-11-public-sim-leagues.md). Applied by hand like the other sim_* migrations.
--
-- A lobby is a name, a join code, a visibility (invite or public), a week length and a seat count. Members
-- claim a seat with a team name. Starting locks the lobby (started_at, seed); each member's own sim save is recorded as game_id.
--
-- Both tables are written and read only by the API with the service role, because a lobby is read by people
-- who do not own it (the code holder, the public list). RLS is on with no policy, so a user JWT sees nothing.

create table if not exists public.sim_lobbies (
    id uuid primary key default gen_random_uuid(),
    code text not null unique check (code ~ '^[A-Z0-9]{6}$'),
    host_user_id uuid not null references auth.users(id) on delete cascade,
    name text not null check (char_length(name) between 1 and 30),
    visibility text not null check (visibility in ('invite', 'public')),
    week_hours smallint not null check (week_hours in (24, 48, 72)),
    teams smallint not null check (teams in (8, 10, 12, 14)),
    created_at timestamptz not null default now()
);

create index if not exists sim_lobbies_public_idx on public.sim_lobbies (created_at desc) where visibility = 'public';
create index if not exists sim_lobbies_host_idx on public.sim_lobbies (host_user_id);

create table if not exists public.sim_lobby_members (
    lobby_id uuid not null references public.sim_lobbies(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    team_name text not null check (char_length(team_name) between 1 and 40),
    joined_at timestamptz not null default now(),
    primary key (lobby_id, user_id)
);

create index if not exists sim_lobby_members_user_idx on public.sim_lobby_members (user_id);

alter table public.sim_lobbies enable row level security;
alter table public.sim_lobby_members enable row level security;
revoke all on public.sim_lobbies from anon, authenticated;
revoke all on public.sim_lobby_members from anon, authenticated;

-- Start league: the lobby locks when started_at is set, the seed fixes the shared league world, and each member's
-- own sim save (sim_games.id) is linked here. Safe to re-run.
alter table public.sim_lobbies add column if not exists started_at timestamptz;
alter table public.sim_lobbies add column if not exists seed bigint;
alter table public.sim_lobby_members add column if not exists game_id uuid;
