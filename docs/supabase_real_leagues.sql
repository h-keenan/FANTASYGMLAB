-- Real NFL weeks for shared leagues (REAL_LEAGUES_ENABLED; modules/sim/real_clock.py, real_data.py, real_week.py).
-- NOT RUN ANYWHERE YET: this file has never been applied to any database. Apply it by hand after docs/supabase_sim_leagues.sql. It is additive and safe to re-run.
--
-- Until it is applied, and while REAL_LEAGUES_ENABLED is off, nothing reads any of it: every other league plays exactly as before.
-- Every table is read and written only by the league timer and the ingest job with the service role. RLS is on with no policy and all client
-- privileges are revoked, so a user JWT can read and write nothing.
--
-- Data: nflverse (https://www.nflverse.com/, CC BY 4.0). Player identity is the nflverse gsis id; a team defense is 'DEF:<TEAM>'.
-- Timestamps are UTC text 'YYYY-MM-DDTHH:MM:SSZ', like the other sim_* tables, so they sort and filter the same everywhere.

-- The schedule: one row per regular-season game. Kickoffs and statuses move (flex scheduling, postponements), so a row is updated in place.
create table if not exists public.nfl_games (
    game_id text primary key,                  -- nflverse's own id, e.g. '2025_01_DAL_PHI'
    season smallint not null,
    week smallint not null check (week between 1 and 22),
    away_team text not null,
    home_team text not null,
    kickoff_at text,                           -- UTC; null until the league has one (never guessed)
    status text not null default 'scheduled' check (status in ('scheduled', 'final', 'cancelled')),
    away_score smallint,
    home_score smallint,
    reason text not null default '',           -- the official reason when status = 'cancelled'
    updated_at text
);
create index if not exists nfl_games_week_idx on public.nfl_games (season, week);

-- One week of stat lines, INSERT-ONLY. A correction from the provider is a new row (a new fingerprint), never an update: a league that already
-- settled that week carries the fingerprint it used and never reads the new row for it.
create table if not exists public.nfl_week_stats (
    season smallint not null,
    week smallint not null check (week between 1 and 22),
    fingerprint text not null,                 -- hash of the stat lines (modules/fantasy_stats_source.py WeekSnapshot.fingerprint)
    source text not null default 'nflverse',
    retrieved_at text not null,
    final boolean not null default true,
    lines jsonb not null,                      -- {gsis id or 'DEF:<TEAM>': {name, position, team, opponent, stats, points_allowed}}
    primary key (season, week, fingerprint)
);
create index if not exists nfl_week_stats_latest_idx on public.nfl_week_stats (season, week, retrieved_at desc) where final;

-- Public injury and game-status information per player and week (the nflverse injury reports). Read by AI GMs and lineup screens, never future results.
create table if not exists public.nfl_player_status (
    season smallint not null,
    week smallint not null check (week between 1 and 22),
    gsis_id text not null,
    status text not null,                      -- as the report words it, e.g. 'Out', 'Questionable'
    source text not null default 'nflverse',
    updated_at text,
    primary key (season, week, gsis_id)
);

-- The real player pool (modules/sim/real_pool.py), filled by scripts/ingest_real_leagues.py from the nflverse players and rosters files.
-- Only the columns the pool reads are kept: no other provider's ids, no photos.
create table if not exists public.nfl_players (
    gsis_id text primary key,
    name text not null default '',
    position text not null default '',
    birth_date text not null default '',       -- 'YYYY-MM-DD' or ''
    rookie_season smallint,
    draft_year smallint,
    draft_pick smallint,                       -- overall pick, null when undrafted
    years_exp smallint not null default 0,
    latest_team text not null default '',
    updated_at text
);

create table if not exists public.nfl_rosters (
    season smallint not null,
    gsis_id text not null,
    name text not null default '',
    position text not null default '',
    team text not null default '',
    status text not null default '',           -- nflverse roster status: 'ACT', 'RES', 'INA', ...
    birth_date text not null default '',
    updated_at text,
    primary key (season, gsis_id)
);
create index if not exists nfl_rosters_season_idx on public.nfl_rosters (season, team);

-- A league that plays on real NFL weeks: the season it follows, and where it is in the week ('open', 'waiting:<why>', 'complete').
alter table public.sim_leagues add column if not exists real_season smallint;
alter table public.sim_leagues add column if not exists real_phase text;
create index if not exists sim_leagues_real_idx on public.sim_leagues (real_season) where real_season is not null;

alter table public.nfl_games enable row level security;
alter table public.nfl_week_stats enable row level security;
alter table public.nfl_player_status enable row level security;
alter table public.nfl_players enable row level security;
alter table public.nfl_rosters enable row level security;
revoke all on public.nfl_games from anon, authenticated;
revoke all on public.nfl_week_stats from anon, authenticated;
revoke all on public.nfl_player_status from anon, authenticated;
revoke all on public.nfl_players from anon, authenticated;
revoke all on public.nfl_rosters from anon, authenticated;

-- Account deletion, checked for every column and table above: nothing here names an account and nothing has a foreign key to one.
-- A real league's seats, lineups and scores live in the existing event log and are handled by the existing delete path.
