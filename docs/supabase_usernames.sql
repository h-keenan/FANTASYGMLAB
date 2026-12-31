-- Usernames (USERNAMES_ENABLED; modules/sim/usernames.py, modules/sim/username_rules.py).
-- NOT RUN ANYWHERE YET: this file has never been applied to any database. Apply by hand after docs/supabase_sim_leagues.sql. Idempotent: safe to re-run.
-- With these tables missing, every answer is exactly what it was and the username routes answer "unavailable".
--
-- One row per NAME (primary key = the name without capitals), at most one row per account. A name is 'active' (held by a person) or 'reserved'
-- (held by nobody until reserved_until). Two people claiming one name at once: the primary key lets exactly one insert in. The old name of a
-- person who changed it, and the name of a deleted account, stay reserved for 90 days.

create table if not exists public.sim_usernames (
    folded text primary key check (folded ~ '^[a-z][a-z0-9_]{2,14}$' and folded !~ '__' and folded !~ '_$'),
    status text not null default 'active' check (status in ('active', 'reserved')),
    user_id uuid unique references auth.users(id) on delete set null,       -- sealed: never in an answer
    display text check (display is null or lower(display) = folded),        -- the capitals the person typed
    reserved_for uuid references auth.users(id) on delete set null,         -- an old name can be taken back by its owner; null = nobody (deleted account, hidden name)
    reserved_until text,                                                    -- UTC, 'YYYY-MM-DDTHH:MI:SSZ'
    chosen_at text,                                                         -- the first choice (starts the 24 hour free correction window)
    changed_at text,                                                        -- the last real change (starts the 30 day wait)
    corrections smallint not null default 0,
    review text not null default 'none' check (review in ('none', 'hidden', 'ok')),   -- hidden: everybody reads "Player"; ok: a founder kept it
    updated_at text,
    check ((status = 'active' and user_id is not null and display is not null)
        or (status = 'reserved' and user_id is null and display is null and reserved_until is not null))
);
create index if not exists sim_usernames_reserved_idx on public.sim_usernames (reserved_until) where status = 'reserved';
create index if not exists sim_usernames_review_idx on public.sim_usernames (review) where review <> 'none';
create index if not exists sim_usernames_reserved_for_idx on public.sim_usernames (reserved_for) where reserved_for is not null;

-- Votes against a name: one per (name, reporter). The reporter's vote goes with their account. 3 different reporters hide a name for everybody.
create table if not exists public.sim_username_reports (
    folded text not null,
    reporter_id uuid not null references auth.users(id) on delete cascade,
    reason text not null check (char_length(reason) between 1 and 24),
    created_at text not null,
    primary key (folded, reporter_id)
);
create index if not exists sim_username_reports_reporter_idx on public.sim_username_reports (reporter_id);

-- Rate limit slots: each try takes the next numbered slot of its window; the unique key hands every slot out once, whichever API process asks.
create table if not exists public.sim_username_limits (
    user_id uuid not null references auth.users(id) on delete cascade,
    scope text not null,
    bucket bigint not null,
    n smallint not null,
    primary key (user_id, scope, bucket, n)
);

-- Account deletion. public.delete_user() removes the auth.users row; sim_usernames.user_id is then set to null by its foreign key. This trigger
-- turns that row into a 90 day reservation with NO link to the account: no user_id, no reserved_for (also set null by its key), no capitals,
-- no dates. The votes against the name go too. Nobody can take a deleted person's name at once, and nobody can say whose it was.
create or replace function public.sim_usernames_unlinked() returns trigger language plpgsql as $$
begin
    if old.status = 'active' and old.user_id is not null and new.user_id is null and new.status = 'active' then
        new.status := 'reserved';
        new.display := null;
        new.reserved_for := null;
        new.reserved_until := to_char((now() at time zone 'utc') + interval '90 days', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
        new.chosen_at := null;
        new.changed_at := null;
        new.corrections := 0;
        new.review := 'none';
        new.updated_at := to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS"Z"');
        delete from public.sim_username_reports where folded = old.folded;
    end if;
    return new;
end $$;

drop trigger if exists sim_usernames_unlinked on public.sim_usernames;
create trigger sim_usernames_unlinked before update on public.sim_usernames
    for each row execute function public.sim_usernames_unlinked();

alter table public.sim_usernames enable row level security;
alter table public.sim_username_reports enable row level security;
alter table public.sim_username_limits enable row level security;
revoke all on public.sim_usernames from anon, authenticated;
revoke all on public.sim_username_reports from anon, authenticated;
revoke all on public.sim_username_limits from anon, authenticated;
-- No policies: only the API's service role reads or writes these.

-- Account deletion, checked table by table:
--   sim_usernames.user_id        on delete set null  + trigger above: a 90 day reservation, no link to the account
--   sim_usernames.reserved_for   on delete set null  an old name kept for them is kept for nobody
--   sim_username_reports.reporter_id on delete cascade  their votes go
--   sim_username_limits.user_id  on delete cascade   their rate limit rows go
