-- The friends list (FRIENDS_ENABLED; modules/sim/friends.py, friend_invites.py, friends_views.py).
-- NOT RUN ANYWHERE YET: this file has never been applied to any database. Apply by hand AFTER docs/supabase_sim_lobby.sql, docs/supabase_usernames.sql and
-- docs/supabase_sim_chat.sql (it reads sim_lobbies, sim_usernames and sim_chat_blocks). Idempotent: safe to re-run.
-- With these tables missing, nothing else changes and every friends route answers "friends_unavailable".
--
-- Only the API's service role reads or writes these tables (row level security on, no policies, no grants to anon or authenticated), like sim_usernames.
-- Timestamps are text in the one format the other sim tables use (UTC, whole seconds, a Z). Blocks are NOT here: the ONE block list is sim_chat_blocks.
-- Rate limits are NOT here either: they are rows of sim_username_limits (scopes friend_find, friend_send, friend_invite and their day windows).

-- One row per person: whether they allow friend requests, and the token of their personal friend link (/friends/add/<token>).
-- The token is 32 random url-safe characters, never derived from the account id; resetting the link replaces it, so the old one stops working.
create table if not exists public.sim_friend_prefs (
    user_id uuid primary key references auth.users(id) on delete cascade,
    allow_requests boolean not null default true,
    link_token text unique check (link_token is null or char_length(link_token) between 20 and 64),
    updated_at text not null
);

-- A friendship is ONE row: the smaller account id first, so two people accepting each other at once make one row (the unique key lets one insert in).
create table if not exists public.sim_friendships (
    id bigint generated always as identity primary key,       -- the order of a person's friendships: who gets the last of 200 places
    a_id uuid not null references auth.users(id) on delete cascade,
    b_id uuid not null references auth.users(id) on delete cascade,
    created_at text not null,
    unique (a_id, b_id),
    check (a_id < b_id)
);
create index if not exists sim_friendships_b_idx on public.sim_friendships (b_id);

-- A request: one row per (sender, receiver). 'declined' rows are kept for 30 days so the sender cannot ask again sooner and is never told; the API
-- forgets them after that (delete where status in ('declined', 'withdrawn') and declined_at < now - 30 days). 'withdrawn' is a declined request the
-- sender then cancelled: gone for both people, kept only so cancelling is not a way to ask again sooner.
create table if not exists public.sim_friend_requests (
    id bigint generated always as identity primary key,
    from_id uuid not null references auth.users(id) on delete cascade,
    to_id uuid not null references auth.users(id) on delete cascade,
    status text not null default 'open' check (status in ('open', 'declined', 'withdrawn')),
    command_id text check (command_id is null or char_length(command_id) between 8 and 64),
    created_at text not null,
    declined_at text,
    unique (from_id, to_id),
    check (from_id <> to_id)
);
create index if not exists sim_friend_requests_to_idx on public.sim_friend_requests (to_id, status);

-- A league invite: one per (lobby, invited person). It ends with the lobby (cascade) and the API removes it when the league starts or fills, when
-- the inviter leaves, or when the friend joins.
create table if not exists public.sim_friend_invites (
    id bigint generated always as identity primary key,
    lobby_id uuid not null references public.sim_lobbies(id) on delete cascade,
    inviter_id uuid not null references auth.users(id) on delete cascade,
    invitee_id uuid not null references auth.users(id) on delete cascade,
    command_id text check (command_id is null or char_length(command_id) between 8 and 64),
    created_at text not null,
    unique (lobby_id, invitee_id),
    check (inviter_id <> invitee_id)
);
create index if not exists sim_friend_invites_invitee_idx on public.sim_friend_invites (invitee_id);
create index if not exists sim_friend_invites_inviter_idx on public.sim_friend_invites (inviter_id);

-- People a person chose not to be suggested again.
create table if not exists public.sim_friend_hides (
    user_id uuid not null references auth.users(id) on delete cascade,
    hidden_id uuid not null references auth.users(id) on delete cascade,
    created_at text not null,
    primary key (user_id, hidden_id),
    check (user_id <> hidden_id)
);
create index if not exists sim_friend_hides_hidden_idx on public.sim_friend_hides (hidden_id);

-- The limits, held by the database under two requests at once. The API also counts first and reads its row back afterwards, so these only matter in a
-- true race. A refused insert is raised as unique_violation (23505), which the API reads as "someone else got there first" and answers as the limit.
-- The people involved are locked in a fixed order (smaller id first) for the length of the transaction, so two inserts cannot both see 199.
create or replace function public.sim_friendships_limit() returns trigger language plpgsql as $$
begin
    perform pg_advisory_xact_lock(hashtextextended('sim_friends:' || new.a_id::text, 0));
    perform pg_advisory_xact_lock(hashtextextended('sim_friends:' || new.b_id::text, 0));
    if (select count(*) from public.sim_friendships where a_id = new.a_id or b_id = new.a_id) >= 200
       or (select count(*) from public.sim_friendships where a_id = new.b_id or b_id = new.b_id) >= 200 then
        raise exception 'friend limit' using errcode = '23505';
    end if;
    return new;
end $$;

drop trigger if exists sim_friendships_limit on public.sim_friendships;
create trigger sim_friendships_limit before insert on public.sim_friendships
    for each row execute function public.sim_friendships_limit();

create or replace function public.sim_friend_requests_limit() returns trigger language plpgsql as $$
begin
    perform pg_advisory_xact_lock(hashtextextended('sim_friend_requests:' || new.from_id::text, 0));
    if (select count(*) from public.sim_friend_requests where from_id = new.from_id and status <> 'withdrawn') >= 20 then
        raise exception 'request limit' using errcode = '23505';
    end if;
    return new;
end $$;

drop trigger if exists sim_friend_requests_limit on public.sim_friend_requests;
create trigger sim_friend_requests_limit before insert on public.sim_friend_requests
    for each row execute function public.sim_friend_requests_limit();

alter table public.sim_friend_prefs enable row level security;
alter table public.sim_friendships enable row level security;
alter table public.sim_friend_requests enable row level security;
alter table public.sim_friend_invites enable row level security;
alter table public.sim_friend_hides enable row level security;
revoke all on public.sim_friend_prefs from anon, authenticated;
revoke all on public.sim_friendships from anon, authenticated;
revoke all on public.sim_friend_requests from anon, authenticated;
revoke all on public.sim_friend_invites from anon, authenticated;
revoke all on public.sim_friend_hides from anon, authenticated;
-- No policies: only the API's service role reads or writes these.

-- Account deletion, checked table by table (public.delete_user() / the delete-account function remove the auth.users row):
--   sim_friend_prefs.user_id                on delete cascade   their settings and their link go
--   sim_friendships.a_id, b_id              on delete cascade   every friendship they were in goes
--   sim_friend_requests.from_id, to_id      on delete cascade   requests they sent and received go
--   sim_friend_invites.inviter_id, invitee_id  on delete cascade   invites they sent and received go (also with the lobby)
--   sim_friend_hides.user_id, hidden_id     on delete cascade   people they hid and rows hiding them go
-- Nothing is kept: no row is left that names the account. A username hidden by review stays hidden here: the API reads names only through
-- usernames.lookup / the 'active' and non-'hidden' rows of sim_usernames.
