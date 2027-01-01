-- How a friends league ended, for the league lists (modules/sim/league_final.py).
-- Apply by hand in the Supabase SQL editor after docs/supabase_sim_leagues.sql. Additive, nullable and safe to re-run; it never touches a row.
--
-- Until it is applied nothing changes: a league finishes the same, the lists show "Finished", and no write names the column (the code reads the
-- column's presence off the league row). Once it is applied a league writes it when it completes, and a league that finished earlier writes it the
-- first time one of its members opens it. No backfill job.

-- {"champion": {"tid": "t3", "name": "..."}, "runner_up": {"tid": "t5", "name": "..."} | null, "ranks": {"t1": 4, ...}, "of": 12}
-- Seats and team names only: no account id, no email. Written once, with the status change to 'complete'. Null = not finished or not written yet.
alter table public.sim_leagues add column if not exists final jsonb;

-- Row level security and grants are the table's own (docs/supabase_sim_leagues.sql): the browser roles have no access, the server's service role
-- reads and writes. A new column changes neither.
-- Account deletion: nothing in the column names an account, and it has no foreign key. A deleted account's seat and team name stay in the final.
