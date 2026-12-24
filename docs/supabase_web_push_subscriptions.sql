-- Browser (Web Push) subscription registry. Run in Supabase SQL Editor.
-- Mirrors push_tokens: the endpoint URL is the primary key so a browser that
-- signs in as a different account moves the row instead of duplicating it.
-- RLS: auth.uid() = user_id. The sender reads across users with the service role.

create table if not exists public.web_push_subscriptions (
    endpoint text primary key,
    user_id uuid not null references auth.users(id) on delete cascade,
    p256dh text not null,
    auth text not null,
    user_agent text not null default '',
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create index if not exists web_push_subscriptions_user_idx
    on public.web_push_subscriptions (user_id, updated_at desc);

alter table public.web_push_subscriptions enable row level security;

drop policy if exists web_push_subscriptions_select_own on public.web_push_subscriptions;
create policy web_push_subscriptions_select_own
on public.web_push_subscriptions for select to authenticated
using (auth.uid() = user_id);

drop policy if exists web_push_subscriptions_insert_own on public.web_push_subscriptions;
create policy web_push_subscriptions_insert_own
on public.web_push_subscriptions for insert to authenticated
with check (auth.uid() = user_id);

drop policy if exists web_push_subscriptions_update_own on public.web_push_subscriptions;
create policy web_push_subscriptions_update_own
on public.web_push_subscriptions for update to authenticated
using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists web_push_subscriptions_delete_own on public.web_push_subscriptions;
create policy web_push_subscriptions_delete_own
on public.web_push_subscriptions for delete to authenticated
using (auth.uid() = user_id);
