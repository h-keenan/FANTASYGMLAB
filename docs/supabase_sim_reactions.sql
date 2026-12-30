-- Quick reactions in shared Fantasy Sim leagues (SIM_REACTIONS_ENABLED; modules/sim/league_reactions.py).
-- NOT RUN ANYWHERE YET: this file has never been applied to any database. Apply by hand after docs/supabase_sim_leagues.sql. Additive and safe to re-run. Nothing else needs it: with these
-- tables missing, league pages work exactly as before and the feature is simply hidden.
--
-- Reactions are display data. They are not events in the league log and never touch a digest, a result or a rank.

-- One row per (league, week, seat): what the person in that seat sent their opponent. The row belongs to the SEAT, so it stays (under the
-- seat's team name) when the person leaves or deletes their account. reaction_id null = taken back (the row stays so the change
-- counter, the rate limit, survives). The reaction ids are fixed in the API; text is never stored.
create table if not exists public.sim_league_reactions (
    league_id uuid not null references public.sim_leagues(id) on delete cascade,
    week smallint not null check (week between 1 and 60),
    tid text not null,
    user_id uuid references auth.users(id) on delete set null,   -- sealed: never in an answer; only says who set it last
    reaction_id text check (reaction_id is null or char_length(reaction_id) between 1 and 24),
    changes smallint not null default 1,
    updated_at text not null,
    primary key (league_id, week, tid)
);

-- A person's own choice to see no reactions (and send none). One row per person.
create table if not exists public.sim_reaction_prefs (
    user_id uuid primary key references auth.users(id) on delete cascade,
    muted boolean not null default false,
    updated_at text not null
);

alter table public.sim_league_reactions enable row level security;
alter table public.sim_reaction_prefs enable row level security;
revoke all on public.sim_league_reactions from anon, authenticated;
revoke all on public.sim_reaction_prefs from anon, authenticated;
-- No policies: only the API's service role reads or writes these.

-- Account deletion, checked table by table:
--   sim_league_reactions.user_id   on delete set null  the reaction stays with the seat and its team name; no account is left on it
--   sim_league_reactions.league_id on delete cascade   a deleted league takes its reactions
--   sim_reaction_prefs.user_id     on delete cascade   their mute goes with them
