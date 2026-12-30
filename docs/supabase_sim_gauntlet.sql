-- The Gauntlet: one giant free tournament per rank season (SIM_GAUNTLET_ENABLED; modules/sim/gauntlet*.py, docs/fantasy-sim-api.md).
-- NOT RUN ANYWHERE YET: this file has never been applied to any database. Apply by hand, safe to re-run.
--
-- Apply AFTER docs/supabase_sim_leagues.sql (it adds a variant to sim_leagues and its members, events and ticks are what every pool plays on).
-- Nothing else has to come first: not the commissioner, friend-league, trades, reactions, daily or rank files. With these tables missing the
-- feature is hidden (the routes answer "not available yet") and the ranked and friend leagues keep ticking as before.
--
-- Every table is read and written only by the API and the league timer with the service role: row level security is on with no policy and every
-- client privilege is revoked, so a user token reads and writes nothing here.

-- A pool is an ordinary sim_leagues row with variant 'gauntlet' and ranked = false (so it never counts for ranks, ranked history or the
-- leaderboard). Its slot_key is 'gauntlet:<gauntlet id>:<pool number>' and its id is a fixed function of the same two, so a draw that stopped halfway
-- finds what it made. The base file allows 'public', 'private' and 'ladder'; add 'gauntlet'.
do $$
begin
    if exists (select 1 from pg_constraint where conname = 'sim_leagues_variant_check' and conrelid = 'public.sim_leagues'::regclass) then
        alter table public.sim_leagues drop constraint sim_leagues_variant_check;
    end if;
    alter table public.sim_leagues add constraint sim_leagues_variant_check check (variant in ('public', 'private', 'ladder', 'gauntlet'));
end
$$;

-- One Gauntlet per rank season. open = sign-up; playing = drawn (pools, then knockout nights); complete; put_off = too few people entered.
-- cut_done is the highest cut that has been fully applied: 0 = the pool stage, 1 to 3 = knockout nights (the last write of a cut).
create table if not exists public.sim_gauntlets (
    id uuid primary key,
    season integer not null unique,                     -- league_ranks.season_of: one per rank season
    name text not null default 'The Gauntlet',
    status text not null default 'open' check (status in ('open', 'playing', 'complete', 'put_off')),
    opens_at text not null,                             -- UTC, 'YYYY-MM-DDTHH:MM:SSZ' like every sim table
    closes_at text not null,                            -- sign-up ends and the pools are drawn
    starts_at text not null,                            -- the pools start (night 1 is a day later)
    seed bigint not null,                               -- server only: never returned by any route
    min_entrants smallint not null,
    entered_n integer not null default 0,               -- people entered (counted every minute while open, fixed at the draw)
    counted_at text,
    pools_n smallint,
    teams_n integer,                                    -- pools_n * 10: people plus AI GMs
    steps jsonb,                                        -- [teams on night 1, on night 2, on night 3, 1]
    counts jsonb not null default '[]'::jsonb,          -- per cut: people and AI GMs in and kept
    drawn_at text,
    cut_done smallint not null default -1,
    champion jsonb,                                     -- {pool_no, tid, name, score}: a team, never an account
    finished_at text,
    created_at text not null
);
create index if not exists sim_gauntlets_status_idx on public.sim_gauntlets (status);

-- Who signed up. One entry per person. Leaving before the draw deletes the row; leaving after it marks it 'left' (an AI GM runs the team).
create table if not exists public.sim_gauntlet_entrants (
    gauntlet_id uuid not null references public.sim_gauntlets(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    team_name text not null check (char_length(team_name) between 1 and 40),
    status text not null default 'entered' check (status in ('entered', 'left')),
    joined_at text not null,
    left_at text,
    primary key (gauntlet_id, user_id)
);

-- A team's table row after pool night 14 (night 0) or its score on a knockout night (nights 1 to 3). Written by the pool's own tick before the
-- pool's league row moves on. The primary key makes a repeat or a second runner a no-op.
create table if not exists public.sim_gauntlet_scores (
    gauntlet_id uuid not null references public.sim_gauntlets(id) on delete cascade,
    night smallint not null check (night between 0 and 3),
    pool_no smallint not null,
    tid text not null,
    name text not null,                                 -- the team name as it was; hidden and reported names are applied when it is read
    score double precision not null,                    -- night 0: points for; nights 1 to 3: the team's score that night
    pf double precision not null,
    wins smallint,
    losses smallint,
    ties smallint,
    pool_rank smallint not null,
    primary key (gauntlet_id, night, pool_no, tid)
);
create index if not exists sim_gauntlet_scores_rank_idx on public.sim_gauntlet_scores (gauntlet_id, night, pool_rank);

-- The cut of each night, once every pool has played it. The primary key is the commit point: two runners can write it, one wins, and the other
-- reads the winner's row. "order" is the ranked field: [pool_no, tid, score, pool_rank, pf, name], best first; the first "keep" go on.
create table if not exists public.sim_gauntlet_cuts (
    gauntlet_id uuid not null references public.sim_gauntlets(id) on delete cascade,
    night smallint not null check (night between 0 and 3),
    field_in integer not null,
    keep integer not null,
    people_in integer not null,
    ai_in integer not null,
    people_keep integer not null,
    ai_keep integer not null,
    cut_score double precision,
    first_out_score double precision,
    "order" jsonb not null,
    created_at text not null,
    primary key (gauntlet_id, night)
);

-- One finish per person, written when they go out (or win). claimed_at is set by the single call that reads it as new (the badges will use that).
create table if not exists public.sim_gauntlet_results (
    gauntlet_id uuid not null references public.sim_gauntlets(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    season integer not null,
    finish text not null check (finish in ('champion', 'final', 'night_2', 'night_1', 'pool')),
    label text not null,
    place smallint,
    of_n integer,
    pool_no smallint,
    pool_rank smallint,
    team_name text not null,
    wins smallint,
    losses smallint,
    ties smallint,
    people_entered integer not null,
    teams_total integer not null,
    people_in_field integer not null,
    ai_in_field integer not null,
    claimed_at text,
    created_at text not null,
    primary key (gauntlet_id, user_id)
);
create index if not exists sim_gauntlet_results_user_idx on public.sim_gauntlet_results (user_id, season desc);

alter table public.sim_gauntlets enable row level security;
alter table public.sim_gauntlet_entrants enable row level security;
alter table public.sim_gauntlet_scores enable row level security;
alter table public.sim_gauntlet_cuts enable row level security;
alter table public.sim_gauntlet_results enable row level security;
revoke all on public.sim_gauntlets from anon, authenticated;
revoke all on public.sim_gauntlet_entrants from anon, authenticated;
revoke all on public.sim_gauntlet_scores from anon, authenticated;
revoke all on public.sim_gauntlet_cuts from anon, authenticated;
revoke all on public.sim_gauntlet_results from anon, authenticated;
-- No policies: only the API's service role reads or writes these.

-- Account deletion, checked table by table:
--   sim_gauntlet_entrants.user_id  on delete cascade  their entry goes; their seat in a pool goes with their sim_league_members row and an AI GM plays it
--   sim_gauntlet_results.user_id   on delete cascade  their finishes go with them
--   sim_gauntlets, sim_gauntlet_scores, sim_gauntlet_cuts hold no account id: a team name stays on the night's rows, like it stays in the pool's league log
--   sim_gauntlet_*.gauntlet_id     on delete cascade  a deleted Gauntlet takes its rows
