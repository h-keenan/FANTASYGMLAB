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

-- Friend leagues on the shared engine (SIM_FRIEND_SHARED_ENABLED; modules/sim/friend_league.py). Safe to re-run, and a lobby row
-- that never gets these columns keeps working exactly as before (own copy of the league per member).
--
--   settings      the host's chosen league settings (scoring, tight end premium, superflex, ...), null = the defaults
--   settings_rev  bumped by every host edit, so two edits at once cannot overwrite each other
--   engine        null = the original behaviour (every member gets their own save); 'shared' = one shared league, written in the same
--                 update that sets started_at
--   league_id     the shared league (its id is this lobby's id)
alter table public.sim_lobbies add column if not exists settings jsonb;
alter table public.sim_lobbies add column if not exists settings_rev integer not null default 0;
alter table public.sim_lobbies add column if not exists engine text;
alter table public.sim_lobbies add column if not exists league_id uuid;
alter table public.sim_lobby_members add column if not exists draft_queue jsonb not null default '[]'::jsonb;  -- sealed: copied into the league at the start

do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'sim_lobbies_engine_check') then
        alter table public.sim_lobbies add constraint sim_lobbies_engine_check check (engine is null or engine in ('shared'));
    end if;
end $$;

-- Two rules for a new member row, both decided while this join holds the lobby row, so joins happen one after the other:
--   1. a shared lobby's seats freeze at the start: nobody can be added after the start flip, so the league the start copies is complete;
--   2. a lobby never holds more members than it has teams, however many people tap the same invite at the same moment.
-- (Deletes are not blocked: an account deletion cascades through this table and must always work.)
create or replace function public.sim_lobby_members_frozen() returns trigger
language plpgsql as $$
declare
    locked record;
begin
    select started_at, engine, teams into locked from public.sim_lobbies where id = new.lobby_id for no key update;
    if found and locked.started_at is not null and locked.engine = 'shared' then
        raise exception 'lobby_started' using errcode = 'P0001';
    end if;
    if found and (select count(*) from public.sim_lobby_members where lobby_id = new.lobby_id) >= locked.teams then
        raise exception 'lobby_full' using errcode = 'P0001';
    end if;
    return new;
end $$;

drop trigger if exists sim_lobby_members_frozen on public.sim_lobby_members;
create trigger sim_lobby_members_frozen before insert on public.sim_lobby_members
    for each row execute function public.sim_lobby_members_frozen();

-- Account deletion: sim_lobbies.host_user_id and sim_lobby_members.user_id both cascade, so a deleted host takes their lobby row (and its
-- member rows) with them. A STARTED shared lobby has already copied everything into sim_leagues / sim_league_members, which hold no
-- foreign key to the lobby, so the league keeps going for the others (docs/supabase_sim_friend_leagues.sql).
