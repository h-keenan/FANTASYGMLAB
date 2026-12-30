-- Friend leagues on the shared engine (SIM_FRIEND_SHARED_ENABLED; modules/sim/friend_league.py). Applied by hand after
-- docs/supabase_sim_leagues.sql and docs/supabase_sim_lobby.sql; safe to re-run. Ranked leagues do not use any of it, and a missing
-- piece here never stops a ranked league (the league timer only needs the tables in supabase_sim_leagues.sql).
--
-- A friend league is a sim_leagues row with variant = 'private' and ranked = false. Its id is the id of the lobby it started from, so
-- creating it twice (a double tap, a crash and a retry) is a primary key conflict, never a second league.

alter table public.sim_leagues add column if not exists host_user_id uuid references auth.users(id) on delete set null;
alter table public.sim_leagues add column if not exists settings jsonb;   -- the host's choices; null on a ranked league = the defaults
create index if not exists sim_leagues_host_idx on public.sim_leagues (host_user_id) where host_user_id is not null;

-- cadence_hours is how long one sim week lasts. A ranked league plays one a day (24); a friend league 24, 48 or 72.
do $$
begin
    if not exists (select 1 from pg_constraint where conname = 'sim_leagues_cadence_check') then
        alter table public.sim_leagues add constraint sim_leagues_cadence_check check (cadence_hours in (24, 48, 72));
    end if;
end $$;

-- The league change log: append only, one line per change, readable by the league's members through the API. Keyed by the league's id
-- (which is also its lobby's id), so the lines written in the lobby carry on in the league. No foreign key to sim_leagues, because the
-- first lines are written before the league exists. kind is free text on purpose: the commissioner tools to come (rename, week length,
-- remove a member, pause, extend, trade deadline, waiver rules, playoff teams, transfer) add their own kinds without a migration.
create table if not exists public.sim_league_changes (
    league_id uuid not null,
    seq integer not null,
    kind text not null check (char_length(kind) between 1 and 40),
    actor_user_id uuid references auth.users(id) on delete set null,   -- sealed: the API shows the team name, never the account
    payload jsonb not null default '{}'::jsonb,
    created_at text not null,
    primary key (league_id, seq)                                       -- two writers at once get two different lines
);

alter table public.sim_league_changes enable row level security;
revoke all on public.sim_league_changes from anon, authenticated;

-- Account deletion, checked table by table:
--   sim_leagues.host_user_id            on delete set null  the league goes on; the timer hands the host role to the longest-standing member
--   sim_league_members.user_id          on delete cascade   the seat stays in the league's log and plays on autopilot after two missed weeks
--   sim_league_name_reports.reporter_id on delete cascade   their reports go with them
--   sim_league_changes.actor_user_id    on delete set null  the line stays, shown as "A former manager"
--   sim_lobbies.host_user_id / sim_lobby_members.user_id  on delete cascade  (docs/supabase_sim_lobby.sql) the lobby of a deleted host goes;
--       a STARTED shared league has no foreign key to its lobby and is not touched.
