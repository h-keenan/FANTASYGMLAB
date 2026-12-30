-- Fantasy Sim Daily Season: once a day everyone plays the same ready-made season and is ranked on a board
-- (modules/sim/daily_core.py, daily_play.py, daily_store.py). Applied by hand, like the other sim_* migrations; safe to re-run.
--
-- Every table is read and written only by the API with the service role. RLS is on with no policy and all client privileges are
-- revoked, so a user JWT can read and write nothing. That is what keeps the season seed secret: it lives in sim_daily_defs.seed
-- and in each player's sim_daily_games.seed, and neither can be read straight from the database by a person.
--
-- Rank points for a counting season are rows in sim_rank_results (kind 'daily', source_key = the day), see docs/supabase_sim_leagues.sql.
-- A daily season is NOT a row in sim_games, so it never counts against the game cap and never touches sim_free_season_claims.

-- One definition per UTC day, written once (the primary key makes two creators safe) and never updated.
create table if not exists public.sim_daily_defs (
    day_key text primary key check (day_key ~ '^\d{4}-\d{2}-\d{2}$'),   -- 'YYYY-MM-DD', the UTC day
    mode text not null check (mode in ('takeover', 'rescue', 'draft')),   -- fixed when the day's definition is made: a later change to the rotation table never alters it
    tier text not null check (tier in ('strong', 'average', 'weak')),
    theme jsonb not null,                       -- title, description and the real roster strength they came from
    snapshot jsonb not null,                    -- the frozen pool, every roster, your seat, schedule, byes and rules
    seed bigint not null,                       -- SECRET: the random outcomes for every choice. Never returned, never logged.
    user_tid text not null,
    engine_version text not null,
    created_at text not null
);

-- One attempt per person per day. The primary key is the "once": a double tap, a second device or a second process finds the row.
-- Deleting the game does not delete the attempt, so a deleted season stays used.
create table if not exists public.sim_daily_attempts (
    day_key text not null references public.sim_daily_defs(day_key),
    user_id uuid not null references auth.users(id) on delete cascade,
    game_id uuid not null,
    mode text not null,
    status text not null default 'pending' check (status in ('pending', 'playing', 'finished', 'abandoned')),
    team_name text not null check (char_length(team_name) between 1 and 40),    -- went through the shared team-name filter
    name_review text not null default 'none' check (name_review in ('none', 'hidden', 'ok')),  -- 'hidden': shown as "Hidden name" to everyone
    started_at text not null,
    finished_at text,
    finish text check (finish in ('champion', 'final', 'semifinal', 'playoffs', 'missed')),
    finish_rank smallint not null default 0,   -- champion 5, final 4, semifinal 3, playoffs 2, missed 1
    wins smallint not null default 0,
    losses smallint not null default 0,
    ties smallint not null default 0,
    points numeric(8, 2) not null default 0,
    counts boolean not null default false,     -- finished within 48 hours of the day's start: ranked on that day's board
    ledger_at text,                            -- set LAST, once the sim_rank_results row (kind 'daily') is written; null = the sweep still owes it
    created_at text not null,
    primary key (day_key, user_id)
);
create index if not exists sim_daily_attempts_board_idx on public.sim_daily_attempts (day_key, finish_rank desc, wins desc, points desc, finished_at)
    where status = 'finished' and counts;
alter table public.sim_daily_attempts add column if not exists ledger_at text;
create index if not exists sim_daily_attempts_unsettled_idx on public.sim_daily_attempts (day_key) where status = 'finished' and counts and ledger_at is null;
create index if not exists sim_daily_attempts_user_idx on public.sim_daily_attempts (user_id, day_key desc);
create index if not exists sim_daily_attempts_game_idx on public.sim_daily_attempts (game_id);

-- The players' saves: the same shape as sim_games, sim_events and sim_week_checkpoints (a GameStore runs on them unchanged).
create table if not exists public.sim_daily_games (
    id uuid primary key,
    user_id uuid not null references auth.users(id) on delete cascade,
    seed bigint not null,                      -- SECRET (the day's seed): service role only
    engine_version text not null,
    scoring_model text not null default '',
    settings jsonb not null default '{}'::jsonb,
    status text not null default 'drafting' check (status in ('drafting', 'in_season', 'playoffs', 'complete', 'offseason')),
    current_week integer not null default 0,
    difficulty text not null default 'normal',
    snapshot jsonb not null,
    result jsonb,
    grade_letter text,
    event_count integer not null default 0,
    created_at text not null,
    updated_at text not null
);
create index if not exists sim_daily_games_user_idx on public.sim_daily_games (user_id, created_at desc);

create table if not exists public.sim_daily_events (
    game_id uuid not null references public.sim_daily_games(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    seq integer not null,
    week integer not null default 0,
    actor text not null,
    type text not null,
    payload jsonb not null default '{}'::jsonb,
    primary key (game_id, seq)                 -- the optimistic gate: a lost race is a duplicate key
);

create table if not exists public.sim_daily_checkpoints (
    game_id uuid not null references public.sim_daily_games(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    week integer not null,
    event_seq integer not null,
    state jsonb not null,
    primary key (game_id, week)
);

-- One report per person per name (the same reasons and the same threshold as sim_league_name_reports). The reported person is only ever
-- named by their opaque public id (sim_rank_profiles) in the API; user ids stay in this table.
create table if not exists public.sim_daily_name_reports (
    day_key text not null,
    user_id uuid not null,                     -- the reported person (their attempt is (day_key, user_id))
    reporter_id uuid not null references auth.users(id) on delete cascade,
    reason text not null check (reason in ('offensive', 'sexual', 'hate', 'harassment', 'impersonation', 'spam', 'other')),
    team_name text not null,                   -- the name as it was when reported
    created_at text not null,
    primary key (day_key, user_id, reporter_id),
    foreign key (day_key, user_id) references public.sim_daily_attempts(day_key, user_id) on delete cascade
);

alter table public.sim_daily_defs enable row level security;
alter table public.sim_daily_attempts enable row level security;
alter table public.sim_daily_games enable row level security;
alter table public.sim_daily_events enable row level security;
alter table public.sim_daily_checkpoints enable row level security;
alter table public.sim_daily_name_reports enable row level security;
revoke all on public.sim_daily_name_reports from anon, authenticated;
revoke all on public.sim_daily_defs from anon, authenticated;
revoke all on public.sim_daily_attempts from anon, authenticated;
revoke all on public.sim_daily_games from anon, authenticated;
revoke all on public.sim_daily_events from anon, authenticated;
revoke all on public.sim_daily_checkpoints from anon, authenticated;
