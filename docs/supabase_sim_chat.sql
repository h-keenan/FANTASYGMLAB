-- League chat for shared Fantasy Sim leagues (SIM_CHAT_ENABLED; modules/sim/league_chat.py).
-- NOT RUN ANYWHERE YET: this file has never been applied to any database. Apply by hand after docs/supabase_sim_leagues.sql, and BEFORE
-- docs/supabase_real_leagues.sql (which reads sim_age_checks and sim_chat_blocks from here). Additive and safe to re-run. Nothing else needs it: with these tables missing, league pages work exactly as before and chat is simply hidden.
--
-- Only the API's service role reads or writes these tables (row level security on, no policies, no grants to anon or authenticated).
-- Timestamps are text in the one format the other sim tables use (UTC, whole seconds, a Z), so they sort as text.

-- One row per message. ``body`` is the text: it is emptied for good (purged_at set) 30 days after a deletion (the worker step league_chat.purge).
-- ``command_id`` makes a send idempotent: the same person sending the same command id twice stores one message.
create table if not exists public.sim_chat_messages (
    id bigint generated always as identity primary key,
    league_id uuid not null references public.sim_leagues(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,   -- sealed: never in an answer
    tid text,                                                            -- the seat, shown as the team's name
    team_name text not null default '',                                  -- the name when it was sent, used only if the member row is gone
    command_id text not null check (char_length(command_id) between 8 and 64),
    body text not null check (char_length(body) <= 300),
    created_at text not null,
    deleted_at text,
    deleted_by text check (deleted_by is null or deleted_by in ('self', 'commissioner', 'founder')),
    review text check (review is null or review in ('ok', 'removed')),  -- a founder's decision on a reported message
    purged_at text,
    unique (league_id, user_id, command_id)
);
create index if not exists sim_chat_messages_league_idx on public.sim_chat_messages (league_id, id desc);
create index if not exists sim_chat_messages_created_idx on public.sim_chat_messages (created_at);
create index if not exists sim_chat_messages_purge_idx on public.sim_chat_messages (deleted_at) where deleted_at is not null and purged_at is null;

-- One report per person per message. Three different people hide the message for everybody until a founder decides.
create table if not exists public.sim_chat_reports (
    message_id bigint not null references public.sim_chat_messages(id) on delete cascade,
    reporter_id uuid not null references auth.users(id) on delete cascade,
    league_id uuid not null references public.sim_leagues(id) on delete cascade,
    reason text not null check (reason in ('offensive', 'sexual', 'hate', 'harassment', 'threat', 'spam', 'other')),
    created_at text not null,
    primary key (message_id, reporter_id)
);
create index if not exists sim_chat_reports_created_idx on public.sim_chat_reports (created_at);

-- A person blocks a person, in every league. Either direction hides both people's chat and reactions from each other.
create table if not exists public.sim_chat_blocks (
    id bigint generated always as identity primary key,
    blocker_id uuid not null references auth.users(id) on delete cascade,
    blocked_id uuid not null references auth.users(id) on delete cascade,
    created_at text not null,
    unique (blocker_id, blocked_id),
    check (blocker_id <> blocked_id)
);
create index if not exists sim_chat_blocks_blocked_idx on public.sim_chat_blocks (blocked_id);

-- Terms accepted (the version and when) and the age confirmed with them, and chat turned off everywhere. One row per person.
create table if not exists public.sim_chat_prefs (
    user_id uuid primary key references auth.users(id) on delete cascade,
    terms_version text,
    terms_at text,
    age_confirmed smallint not null default 0,
    off_all boolean not null default false,
    updated_at text not null
);

-- Per person per league: the last message they read (the unread count) and chat turned off in this league.
create table if not exists public.sim_chat_state (
    league_id uuid not null references public.sim_leagues(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    last_read_id bigint not null default 0,
    off boolean not null default false,
    updated_at text not null,
    primary key (league_id, user_id)
);

-- A person who cannot write in a league (the commissioner of a friend league, or a founder). They can still read.
create table if not exists public.sim_chat_mutes (
    league_id uuid not null references public.sim_leagues(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    by_role text not null check (by_role in ('commissioner', 'founder')),
    by_user_id uuid references auth.users(id) on delete set null,
    created_at text not null,
    primary key (league_id, user_id)
);

-- The rate limit, shared by every API process: one row per person, changed only with ``update ... where rev = <the rev that was read>``
-- (compare and set), so two processes cannot both take the same place. ``recent`` holds the send times (milliseconds) of the last 10 minutes.
create table if not exists public.sim_chat_rate (
    user_id uuid primary key references auth.users(id) on delete cascade,
    rev integer not null default 1,
    recent jsonb not null default '[]'::jsonb,
    updated_at text not null
);

alter table public.sim_chat_messages enable row level security;
alter table public.sim_chat_reports enable row level security;
-- The age answer (the ONE answer for league chat and real leagues, which read this table too) and nothing else about it. The birth month and year are read in memory by the API, turned into one answer and dropped: they are
-- never stored, logged or returned. under_13 is sticky (the API never lets a later date change it). rule_version is the version of the rule
-- that gave the answer (modules/sim/age_check.py RULE_VERSION), so a stricter rule can ask a 13_plus account again.
create table if not exists public.sim_age_checks (
    user_id uuid primary key references auth.users(id) on delete cascade,
    result text not null check (result in ('13_plus', 'under_13')),
    checked_on date not null,
    rule_version smallint not null default 1
);

alter table public.sim_age_checks enable row level security;
revoke all on public.sim_age_checks from anon, authenticated;

alter table public.sim_chat_blocks enable row level security;
alter table public.sim_chat_prefs enable row level security;
alter table public.sim_chat_state enable row level security;
alter table public.sim_chat_mutes enable row level security;
alter table public.sim_chat_rate enable row level security;
revoke all on public.sim_chat_messages from anon, authenticated;
revoke all on public.sim_chat_reports from anon, authenticated;
revoke all on public.sim_chat_blocks from anon, authenticated;
revoke all on public.sim_chat_prefs from anon, authenticated;
revoke all on public.sim_chat_state from anon, authenticated;
revoke all on public.sim_chat_mutes from anon, authenticated;
revoke all on public.sim_chat_rate from anon, authenticated;
-- No policies: only the API's service role reads or writes these.

-- Account deletion, checked table by table (the same way sim_reaction_prefs is handled: the account's rows go with it):
--   sim_chat_messages.user_id    on delete cascade    their messages go (and with them the reports about those messages)
--   sim_chat_messages.league_id  on delete cascade    a deleted league takes its chat
--   sim_chat_reports.reporter_id on delete cascade    their reports go
--   sim_chat_blocks.*            on delete cascade    their blocks, and blocks of them, go (real leagues use this list too)
--   sim_age_checks.user_id       on delete cascade    the answer goes with the account (it holds no birthday to anonymise)
--   sim_chat_prefs, sim_chat_state, sim_chat_rate     on delete cascade   their terms, read points, switches and rate row go
--   sim_chat_mutes.user_id       on delete cascade    a mute of them goes; by_user_id is set null (the commissioner who muted)
-- A person who only LEAVES a league keeps their old messages there, shown under their team name.
