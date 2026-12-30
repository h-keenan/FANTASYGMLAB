-- Commissioner tools for friend leagues (SIM_FRIEND_SHARED_ENABLED; modules/sim/friend_commissioner.py, friend_clock.py, friend_rules.py).
-- NOT RUN ANYWHERE YET: this file has never been applied to any database. Apply it by hand after docs/supabase_sim_leagues.sql,
-- docs/supabase_sim_lobby.sql and docs/supabase_sim_friend_leagues.sql. It is additive and safe to re-run. Ranked leagues do not use any of it.
--
-- Until it is applied the commissioner routes answer `commissioner_unavailable` (the code checks for the `host_rev` column), a lobby host cannot set the
-- playoff field or the draft order, and friend leagues play exactly as before.

-- The league's rules fixed before the draft: {"playoff_teams": 6, "draft_order": {"mode": "lot" | "set", "order": [member refs]}}. Null = the defaults.
alter table public.sim_lobbies add column if not exists rules jsonb;
alter table public.sim_leagues add column if not exists rules jsonb;

-- The clock and the seats. None of these is ever read by the simulation: a week plays the same whenever it runs.
alter table public.sim_leagues add column if not exists host_rev integer not null default 0;          -- bumped by every commissioner write: two writers cannot both win
alter table public.sim_leagues add column if not exists game_time text;                               -- 'HH:MM' UTC games run; null = the hour the league started
alter table public.sim_leagues add column if not exists paused_at text;                                -- set while paused; next_due_at is null then
alter table public.sim_leagues add column if not exists pause_remaining_s integer;                     -- seconds that were left until the next game when it was paused
alter table public.sim_leagues add column if not exists pause_used_s integer not null default 0;         -- seconds paused so far this season; the budget is 14 days, a pause at most 7
alter table public.sim_leagues add column if not exists extended_hours smallint not null default 0;    -- hours the next game was pushed back; the timer resets it
alter table public.sim_leagues add column if not exists open_seats jsonb not null default '[]'::jsonb;  -- team ids a new person may take over with the league's code

do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'sim_leagues_game_time_check') then
        alter table public.sim_leagues add constraint sim_leagues_game_time_check check (game_time is null or game_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$');
    end if;
    if not exists (select 1 from pg_constraint where conname = 'sim_leagues_extended_check') then
        alter table public.sim_leagues add constraint sim_leagues_extended_check check (extended_hours between 0 and 48);
    end if;
    if not exists (select 1 from pg_constraint where conname = 'sim_leagues_pause_used_check') then
        alter table public.sim_leagues add constraint sim_leagues_pause_used_check check (pause_used_s >= 0);
    end if;
    if not exists (select 1 from pg_constraint where conname = 'sim_leagues_pause_check') then
        alter table public.sim_leagues add constraint sim_leagues_pause_check check (pause_remaining_s is null or pause_remaining_s >= 0);
    end if;
end $$;

-- The timer looks for pauses that outlived their maximum.
create index if not exists sim_leagues_paused_idx on public.sim_leagues (paused_at) where paused_at is not null;

-- A seat has one ACTIVE holder. A person who left or was removed keeps their old team id on their row until somebody takes the seat over, so the
-- old index (one row per team id, whatever the status) is replaced by one that only counts active members. Two people racing for an open seat
-- cannot both get it: the second insert (or update) fails with a unique violation (HTTP 409), which the API reads as `seat_taken`.
create unique index if not exists sim_league_members_active_tid_idx on public.sim_league_members (league_id, tid) where tid is not null and status = 'active';
drop index if exists public.sim_league_members_tid_idx;

-- Account deletion, checked for every column and table above (nothing here names an account, and nothing has a foreign key):
--   sim_lobbies.rules, sim_leagues.rules   member refs are a one way hash of (league id, account), not account ids
--   sim_leagues.open_seats / host_rev / game_time / paused_at / pause_remaining_s / extended_hours   no accounts
--   sim_league_members rows of a deleted account cascade away as before; their seat stays in the event log and an AI GM runs it
--   sim_league_changes (commissioner lines)   actor_user_id is on delete set null as before; the line stays, the name reads "A former manager"
-- Commissioner lines are written with kinds league_renamed, week_length_changed, game_time_changed, game_pushed_back, league_paused, league_resumed,
-- member_removed, seat_to_ai, seat_opened, seat_closed, member_invited_back, seat_filled and host_changed (kind is free text, no migration).
