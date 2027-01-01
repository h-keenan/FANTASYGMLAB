-- When a commissioner deletes their account, their league keeps its invite code and its seats. Applied by hand; additive and safe to run twice.
-- Run it after docs/supabase_sim_lobby.sql. It changes one rule and nothing else.
--
-- Before: sim_lobbies.host_user_id was "on delete cascade", so deleting the account of a league's first commissioner deleted the league's
-- lobby row, and with it the invite code and every member's lobby seat. A league that had already started kept playing (it lives in
-- sim_leagues), but nobody could join an open seat with the old code and every member's list lost the league's code.
--
-- After: the lobby row stays and its commissioner becomes null ("on delete set null"). The league clock (modules/sim/league_worker.py,
-- friend_league.settle_hosts and settle_lobby_hosts) then names the next commissioner within a minute, by the rule a commissioner who
-- leaves already follows: the member who has been in the longest. A lobby that has not started goes to its next member; with nobody left
-- in it the clock closes it. The code works without this file (a deleted commissioner's lobby row simply goes, as before); the code and the
-- seats of a league whose first commissioner deletes the account only survive once this has been run.

alter table public.sim_lobbies alter column host_user_id drop not null;

do $$
declare
    col smallint;
    old_name text;
begin
    select attnum into col from pg_attribute where attrelid = 'public.sim_lobbies'::regclass and attname = 'host_user_id';
    -- every foreign key on host_user_id that does not already "set null" goes (there is one: sim_lobbies_host_user_id_fkey)
    for old_name in
        select conname from pg_constraint
        where conrelid = 'public.sim_lobbies'::regclass and contype = 'f' and conkey = array[col] and confdeltype <> 'n'
    loop
        execute format('alter table public.sim_lobbies drop constraint %I', old_name);
    end loop;
    if not exists (
        select 1 from pg_constraint
        where conrelid = 'public.sim_lobbies'::regclass and contype = 'f' and conkey = array[col] and confdeltype = 'n'
    ) then
        alter table public.sim_lobbies
            add constraint sim_lobbies_host_user_id_fkey foreign key (host_user_id) references auth.users(id) on delete set null;
    end if;
end $$;

-- Check: expect one row, host_user_id_nullable = true and on_delete = 'set null'.
select
    (select is_nullable = 'YES' from information_schema.columns
      where table_schema = 'public' and table_name = 'sim_lobbies' and column_name = 'host_user_id') as host_user_id_nullable,
    (select case c.confdeltype when 'n' then 'set null' when 'c' then 'cascade' else c.confdeltype::text end
       from pg_constraint c
      where c.conrelid = 'public.sim_lobbies'::regclass and c.contype = 'f'
        and c.conkey = array[(select attnum from pg_attribute where attrelid = 'public.sim_lobbies'::regclass and attname = 'host_user_id')]
      limit 1) as on_delete;
