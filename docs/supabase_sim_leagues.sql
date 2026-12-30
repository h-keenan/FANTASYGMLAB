-- Fantasy Sim shared leagues: many people play one league that moves forward on its own clock
-- (docs/audits/2026-11-public-sim-leagues.md, section 3.1). Applied by hand, like the other sim_* migrations; safe to re-run.
--
-- Every table is read and written only by the API and the league timer with the service role. RLS is on with no policy and
-- all client privileges are revoked, so a user JWT can read and write nothing: sealed data (other people's lineups, queues,
-- claims, the league seed) can only leave through the API, which strips it.

create table if not exists public.sim_leagues (
    id uuid primary key,
    slot_key text unique,                      -- one public league per week: 'public-ranked-YYYY-MM-DD'
    name text not null check (char_length(name) between 1 and 40),
    variant text not null default 'public' check (variant in ('public', 'private', 'ladder')),
    ranked boolean not null default false,
    status text not null default 'open' check (status in ('open', 'playing', 'complete', 'cancelled')),
    cadence_hours smallint not null default 24,
    teams smallint not null default 12,
    season_days smallint not null default 17,
    opens_at text not null,                    -- UTC, 'YYYY-MM-DDTHH:MM:SSZ' (text so it sorts and filters the same everywhere)
    starts_at text not null,
    started_at text,
    next_due_at text,                          -- when the league next needs a runner: the start, then each game night
    locked_until text not null default '1970-01-01T00:00:00Z',  -- runner lease
    tick_no smallint not null default 0,
    current_week smallint not null default 0,
    seed bigint not null,                      -- server only: never returned by any route
    engine_version text,
    created_at text not null
);
create index if not exists sim_leagues_due_idx on public.sim_leagues (next_due_at) where status in ('open', 'playing');
create index if not exists sim_leagues_open_idx on public.sim_leagues (starts_at) where status = 'open';

create table if not exists public.sim_league_members (
    league_id uuid not null references public.sim_leagues(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    tid text,                                  -- the team this person runs, set when the league starts
    team_name text not null check (char_length(team_name) between 1 and 40),
    status text not null default 'active' check (status in ('active', 'left', 'removed')),
    draft_queue jsonb not null default '[]'::jsonb,   -- sealed: only the owner's own queue is ever read back to them
    name_review text not null default 'none' check (name_review in ('none', 'hidden', 'ok')),  -- 'hidden': replaced for everyone; 'ok': a founder kept it
    joined_at text not null,
    primary key (league_id, user_id)
);
create unique index if not exists sim_league_members_tid_idx on public.sim_league_members (league_id, tid) where tid is not null;
create index if not exists sim_league_members_user_idx on public.sim_league_members (user_id);

create table if not exists public.sim_league_events (
    league_id uuid not null references public.sim_leagues(id) on delete cascade,
    seq integer not null,
    week smallint not null,
    actor text not null,
    type text not null,
    payload jsonb not null,
    command_id text,                           -- '<team>:<client command id>': a repeated command is answered, not run twice
    created_at text not null,
    primary key (league_id, seq)               -- the optimistic gate: a lost race is a duplicate key
);
create unique index if not exists sim_league_events_command_idx on public.sim_league_events (league_id, command_id) where command_id is not null;

create table if not exists public.sim_league_ticks (
    league_id uuid not null references public.sim_leagues(id) on delete cascade,
    tick_no smallint not null,
    scheduled_for text not null,
    ran_at text not null,
    week smallint not null,
    digest text not null,
    events_from integer not null,
    events_to integer not null,
    late_minutes integer not null default 0,
    primary key (league_id, tick_no)           -- a second runner's insert fails: one row per night
);

create table if not exists public.sim_league_checkpoints (
    league_id uuid not null references public.sim_leagues(id) on delete cascade,
    week smallint not null,
    event_seq integer not null,
    state jsonb not null,                      -- rebuildable from the events; holds sealed data, never exposed
    primary key (league_id, week)
);

create table if not exists public.sim_league_snapshots (
    league_id uuid primary key references public.sim_leagues(id) on delete cascade,
    snapshot jsonb not null
);

create table if not exists public.sim_league_name_reports (
    league_id uuid not null references public.sim_leagues(id) on delete cascade,
    reporter_id uuid not null references auth.users(id) on delete cascade,
    tid text not null,
    reason text not null check (reason in ('offensive', 'sexual', 'hate', 'harassment', 'impersonation', 'spam', 'other')),
    team_name text not null,                   -- the name as it was when reported
    created_at text not null,
    primary key (league_id, reporter_id, tid)  -- one report per person per team
);

alter table public.sim_leagues enable row level security;
alter table public.sim_league_members enable row level security;
alter table public.sim_league_events enable row level security;
alter table public.sim_league_ticks enable row level security;
alter table public.sim_league_checkpoints enable row level security;
alter table public.sim_league_snapshots enable row level security;
alter table public.sim_league_name_reports enable row level security;
revoke all on public.sim_leagues from anon, authenticated;
revoke all on public.sim_league_members from anon, authenticated;
revoke all on public.sim_league_events from anon, authenticated;
revoke all on public.sim_league_ticks from anon, authenticated;
revoke all on public.sim_league_checkpoints from anon, authenticated;
revoke all on public.sim_league_snapshots from anon, authenticated;
revoke all on public.sim_league_name_reports from anon, authenticated;

-- ------------------------------------------------------------------------------------------------------------------
-- Ranks for ranked leagues (modules/sim/league_ranks.py, league_results.py). Same rules as above: service role only, RLS on,
-- re-runnable. Points are never stored as a running total: every rank is folded from sim_rank_results, so a retried or doubled
-- finalisation cannot count a league twice.

-- Set last, once a finished league has all its results; the worker finalises (and backfills) leagues where this is still null.
alter table public.sim_leagues add column if not exists results_at text;
create index if not exists sim_leagues_unfinalised_idx on public.sim_leagues (created_at) where status = 'complete' and ranked and results_at is null;

create table if not exists public.sim_rank_results (
    id bigint generated always as identity,   -- read order for paging; the real identity is the unique key below
    kind text not null default 'league' check (kind in ('league', 'daily')),  -- where the points came from; only 'league' is written today
    source_key text not null,                 -- 'league': the league id; another kind brings its own key (for example a day)
    user_id uuid not null references auth.users(id) on delete cascade,
    season smallint not null,                 -- rank season (3 consecutive Monday league starts), fixed by the date alone
    finished_at text not null,                -- when the source finished (UTC, same format as the league tables)
    points integer not null,                  -- total of the parts below after the autopilot rule (can be negative; the fold floors at 0)
    record_pts integer not null default 0,
    playoff_pts integer not null default 0,
    draft_pts integer not null default 0,
    letter text,                              -- season grade, A+ to F
    grade jsonb,                              -- {"letter", "rows": [{"key", "label", "letter", "text"}]}
    -- league sources only (zero or empty for others)
    tid text,
    team_name text,                           -- the name as it was when the league finished
    league_name text,
    joined_at text,
    wins smallint not null default 0,
    losses smallint not null default 0,
    ties smallint not null default 0,
    playoff_result text,                      -- champion, runner_up, semifinal, lost_round_N or missed
    draft_rank smallint,
    trades smallint not null default 0,
    nights smallint not null default 0,
    ai_nights smallint not null default 0,    -- nights an AI GM ran the seat
    autopilot boolean not null default false, -- more than half the nights: positive parts count as 0
    primary key (id),
    unique (kind, source_key, user_id)        -- one result per person per source: the idempotency key
);
create index if not exists sim_rank_results_user_idx on public.sim_rank_results (user_id);

create table if not exists public.sim_rank_profiles (
    user_id uuid primary key references auth.users(id) on delete cascade,
    public_id text not null unique check (char_length(public_id) between 8 and 32),  -- random and opaque: the only id a public page uses
    created_at text not null
);

alter table public.sim_rank_results enable row level security;
alter table public.sim_rank_profiles enable row level security;
revoke all on public.sim_rank_results from anon, authenticated;
revoke all on public.sim_rank_profiles from anon, authenticated;
