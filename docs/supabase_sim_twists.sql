-- NOT RUN. Season twists for ranked leagues (SIM_TWISTS_ENABLED; modules/sim/league_twists.py). Safe to run any number of times.
--
-- A twist is stored in the league row's existing ``rules`` JSON as {"twist": {"id", "name", "text", "settings"}}, frozen when the league is created.
-- ``rules`` is already added by docs/supabase_sim_commissioner.sql; this file only makes sure the column exists on a database that
-- runs ranked leagues but never had that file applied. Without the column the feature hides itself: leagues open with no twist.

alter table public.sim_leagues add column if not exists rules jsonb;
