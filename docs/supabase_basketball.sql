-- Basketball Fantasy Sim: storage. Run by hand in Supabase Dashboard -> SQL Editor.
-- There is no migration runner: do not assume this has been applied.
-- Safe to re-run (every statement is idempotent).
--
-- Contract:
--   - No team, player, game or squad-size counts live in the schema. Expansion
--     teams are new bb_team rows; squad size and scoring weights are settings.
--   - Reference tables (bb_team, bb_player, bb_period, bb_game, bb_game_log) are
--     readable by signed-in users and written only by the service role.
--   - User tables (bb_squad, bb_squad_player, bb_pick) are fail-closed:
--     auth.uid() = user_id for every operation.
--   - bb_pick is append-style: a void or a change inserts a new row and marks
--     the old one superseded, so the recap can say "re-picked".

create table if not exists public.bb_team (
    team_id text primary key,
    abbr text not null,
    name text not null,
    season_from text not null default '',
    season_to text
);

create table if not exists public.bb_player (
    player_id text primary key,
    team_id text references public.bb_team(team_id),
    name text not null,
    pos text not null default '',
    status text not null default 'available',
    updated_at timestamptz not null default now()
);

create table if not exists public.bb_period (
    period_id text primary key,
    season text not null,
    label text not null,
    start_utc timestamptz not null,
    end_utc timestamptz not null,
    kind text not null default 'week' check (kind in ('week', 'skip'))
);

create table if not exists public.bb_game (
    game_id text primary key,
    period_id text references public.bb_period(period_id),
    home_team_id text not null references public.bb_team(team_id),
    away_team_id text not null references public.bb_team(team_id),
    tip_utc timestamptz not null,  -- can change (postponement): always re-read
    status text not null default 'scheduled'
        check (status in ('scheduled', 'live', 'final', 'postponed', 'cancelled'))
);
create index if not exists bb_game_period_idx on public.bb_game (period_id, tip_utc);

create table if not exists public.bb_game_log (
    game_id text not null references public.bb_game(game_id) on delete cascade,
    player_id text not null references public.bb_player(player_id),
    minutes numeric not null default 0,
    stats jsonb not null default '{}'::jsonb,  -- {"pts": 20, "reb": 5, ...}
    dnp boolean not null default false,
    final boolean not null default false,
    primary key (game_id, player_id)
);

create table if not exists public.bb_squad (
    user_id uuid not null references auth.users(id) on delete cascade,
    season text not null,
    -- squad_size, scoring weights, scoring version (frozen), mode, tz
    settings jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now(),
    primary key (user_id, season)
);

create table if not exists public.bb_squad_player (
    user_id uuid not null references auth.users(id) on delete cascade,
    season text not null,
    player_id text not null references public.bb_player(player_id),
    added_at timestamptz not null default now(),
    dropped_at timestamptz,
    primary key (user_id, season, player_id, added_at)
);

create table if not exists public.bb_pick (
    id bigint generated always as identity primary key,
    user_id uuid not null references auth.users(id) on delete cascade,
    period_id text not null references public.bb_period(period_id),
    player_id text not null references public.bb_player(player_id),
    game_id text references public.bb_game(game_id),
    source text not null check (source in ('auto', 'user')),
    reason_code text not null default '',
    reason_text text not null default '',
    state text not null default 'open' check (state in ('open', 'locked', 'voided', 'settled')),
    void_reason text not null default '',
    locked_at timestamptz,
    points numeric,
    reopened boolean not null default false,
    confirmed boolean not null default false,  -- user kept an auto pick
    scoring_version text not null default '',
    superseded_by bigint references public.bb_pick(id),
    created_at timestamptz not null default now()
);
alter table public.bb_pick add column if not exists confirmed boolean not null default false;
-- One live (not superseded) pick per user, player and period.
create unique index if not exists bb_pick_one_live_idx
    on public.bb_pick (user_id, period_id, player_id) where superseded_by is null;

alter table public.bb_team enable row level security;
alter table public.bb_player enable row level security;
alter table public.bb_period enable row level security;
alter table public.bb_game enable row level security;
alter table public.bb_game_log enable row level security;
alter table public.bb_squad enable row level security;
alter table public.bb_squad_player enable row level security;
alter table public.bb_pick enable row level security;

do $$
declare
    t text;
begin
    foreach t in array array['bb_team', 'bb_player', 'bb_period', 'bb_game', 'bb_game_log'] loop
        execute format('drop policy if exists %I on public.%I', t || '_read', t);
        execute format('create policy %I on public.%I for select to authenticated using (true)', t || '_read', t);
    end loop;
    foreach t in array array['bb_squad', 'bb_squad_player', 'bb_pick'] loop
        execute format('drop policy if exists %I on public.%I', t || '_select_own', t);
        execute format('create policy %I on public.%I for select to authenticated using (auth.uid() = user_id)', t || '_select_own', t);
        execute format('drop policy if exists %I on public.%I', t || '_insert_own', t);
        execute format('create policy %I on public.%I for insert to authenticated with check (auth.uid() = user_id)', t || '_insert_own', t);
        execute format('drop policy if exists %I on public.%I', t || '_update_own', t);
        execute format('create policy %I on public.%I for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id)', t || '_update_own', t);
        execute format('drop policy if exists %I on public.%I', t || '_delete_own', t);
        execute format('create policy %I on public.%I for delete to authenticated using (auth.uid() = user_id)', t || '_delete_own', t);
    end loop;
end
$$;
