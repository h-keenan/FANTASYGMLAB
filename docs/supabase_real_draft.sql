-- "Who is in the room" for the live draft (modules/sim/live_draft.py; friend and real leagues with a live draft).
-- NOT RUN ANYWHERE YET: this file has never been applied to any database. Apply it by hand after docs/supabase_sim_leagues.sql. It is additive and safe to re-run.
--
-- Everything else about the live draft (the clock, picks, pauses, autopick) is events in the league's own log (sim_league_events): no table, no column.
-- This one row per person is only a light heartbeat, written at most every 15 seconds per person and never part of the log or of any digest.
-- Until it is applied the room works and simply does not say who is here (start-now then skips the "everybody is in" check).
-- Read and written only by the API with the service role. RLS is on with no policy and all client privileges are revoked, like its neighbours.

create table if not exists public.sim_draft_presence (
    league_id uuid not null references public.sim_leagues (id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,  -- a deleted account takes its rows with it
    seen_at text not null,                     -- UTC 'YYYY-MM-DDTHH:MM:SSZ', like the other sim_* tables
    primary key (league_id, user_id)
);

alter table public.sim_draft_presence enable row level security;
revoke all on public.sim_draft_presence from anon, authenticated;
