-- Real NFL weeks for shared leagues (REAL_LEAGUES_ENABLED; modules/sim/real_clock.py, real_data.py, real_week.py) and the leagues people make and join
-- with a link (the last section: modules/sim/real_league.py, age_check.py, user_blocks.py).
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

-- ============================================================================================================================
-- Making and joining a real league (modules/sim/real_league.py, real_league_api.py, age_check.py, user_blocks.py). Apply after
-- docs/supabase_sim_lobby.sql and docs/supabase_sim_friend_leagues.sql. Additive and safe to re-run; nothing here is read while REAL_LEAGUES_ENABLED is off.
-- ============================================================================================================================

-- A real league starts as a lobby row like any friend league. real_season is the NFL season it plays (null on every other lobby).
alter table public.sim_lobbies add column if not exists real_season smallint;
create index if not exists sim_lobbies_real_season_idx on public.sim_lobbies (real_season) where real_season is not null;

-- The code people share is link_code: 10 letters and digits, so a guess is not realistic. The lobby's own six character code (the existing column and its
-- check stay exactly as they are) is then only a key: a real league's starts with a 0, which the old lobby routes never accept, so they can never open it.
alter table public.sim_lobbies add column if not exists link_code text unique check (link_code is null or link_code ~ '^[A-Z0-9]{10}$');

-- A seat is held once: seat_key is '<lobby id>:<seat number>' and is unique, so when two people take the last seat at the same moment the database lets exactly
-- one insert through and the other finds the league full. Rows with no seat (every lobby that is not a real league) have a null key, and nulls never clash.
alter table public.sim_lobby_members add column if not exists seat smallint check (seat is null or seat between 1 and 14);
alter table public.sim_lobby_members add column if not exists seat_key text unique;

-- People the commissioner took out before the start: they cannot come back with the code until the commissioner invites them back (the row is deleted).
create table if not exists public.sim_lobby_removed (
    lobby_id uuid not null references public.sim_lobbies(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    team_name text not null default '' check (char_length(team_name) <= 40),   -- so the commissioner can see who it was; never shown to anyone else
    removed_at timestamptz not null default now(),
    primary key (lobby_id, user_id)
);

-- The age answer, and nothing else about it. The birth month and year are read in memory by the API, turned into one answer and dropped: they are
-- never stored, logged or returned. under_13 is sticky (the API never lets a later date change it). rule_version is the version of the rule
-- that gave the answer (modules/sim/age_check.py RULE_VERSION), so a stricter rule can ask a 13_plus account again.
create table if not exists public.sim_age_checks (
    user_id uuid primary key references auth.users(id) on delete cascade,
    result text not null check (result in ('13_plus', 'under_13')),
    checked_on date not null,
    rule_version smallint not null default 1
);

-- One person blocks another. Private: the person blocked is never told, and sees only "This link does not work." on that commissioner's leagues.
create table if not exists public.sim_blocks (
    blocker_id uuid not null references auth.users(id) on delete cascade,
    blocked_id uuid not null references auth.users(id) on delete cascade,
    created_at timestamptz not null default now(),
    primary key (blocker_id, blocked_id),
    check (blocker_id <> blocked_id)
);
create index if not exists sim_blocks_blocked_idx on public.sim_blocks (blocked_id);

alter table public.sim_lobby_removed enable row level security;
alter table public.sim_age_checks enable row level security;
alter table public.sim_blocks enable row level security;
revoke all on public.sim_lobby_removed from anon, authenticated;
revoke all on public.sim_age_checks from anon, authenticated;
revoke all on public.sim_blocks from anon, authenticated;

-- Account deletion, for every column and table added in this section (the same rule as the other sim_* tables):
--   sim_lobby_members.seat, seat_key  part of the member row, which cascades with the account (docs/supabase_sim_lobby.sql)
--   sim_lobbies.real_season, link_code  not personal; the row of a deleted commissioner cascades. A STARTED league has already copied its
--                                     seats into sim_leagues (no foreign key to the lobby), so it goes on for the others and the timer
--                                     hands the commissioner role to the longest-standing member (docs/supabase_sim_friend_leagues.sql)
--   sim_lobby_removed.user_id         on delete cascade: the record about a deleted account goes with it
--   sim_lobby_removed.lobby_id        on delete cascade: it goes with its lobby
--   sim_age_checks.user_id            on delete cascade: the answer goes with the account (it holds no birthday to anonymise)
--   sim_blocks.blocker_id/blocked_id  on delete cascade: a block goes when either account goes
