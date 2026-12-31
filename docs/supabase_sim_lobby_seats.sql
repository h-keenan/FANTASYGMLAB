-- Fantasy Sim lobbies: a league never gets more people than seats, even when a crowd joins at the same moment. Run once in the Supabase SQL
-- Editor (safe to run again). It replaces one function; no table, row or permission changes. Without it the API still lets the earliest
-- joiners stay, but a join that is saved late could make one person too many. docs/supabase_sim_lobby.sql holds the same function.

-- Two rules for a new member row, both decided while this join holds the lobby row, so joins happen one after the other:
--   1. a shared lobby's seats freeze at the start: nobody can be added after the start flip, so the league the start copies is complete;
--   2. a lobby never holds more members than it has teams, however many people tap the same invite at the same moment.
-- (Deletes are not blocked: an account deletion cascades through this table and must always work.)
create or replace function public.sim_lobby_members_frozen() returns trigger
language plpgsql as $$
declare
    locked record;
begin
    select started_at, engine, teams into locked from public.sim_lobbies where id = new.lobby_id for no key update;
    if found and locked.started_at is not null and locked.engine = 'shared' then
        raise exception 'lobby_started' using errcode = 'P0001';
    end if;
    if found and (select count(*) from public.sim_lobby_members where lobby_id = new.lobby_id) >= locked.teams then
        raise exception 'lobby_full' using errcode = 'P0001';
    end if;
    return new;
end $$;

-- Check: expect one row that says true.
select pg_get_functiondef('public.sim_lobby_members_frozen'::regproc) like '%lobby_full%' as seat_rule_on;
