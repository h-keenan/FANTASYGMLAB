-- Emoji reactions on Community shared trades. Run in Supabase Dashboard ->
-- SQL Editor after docs/supabase_community_trades.sql. Safe to run twice.
--
-- Same five emoji and the same shape as docs/supabase_community_trade_reactions.sql
-- (the "craziest trades" feed), pointed at community_shared_trades instead of
-- trade_outcomes.
--
-- Contract:
--   - One row per (trade, user, emoji): a person can use several of the five
--     emoji on one trade, never the same emoji twice (unique key below).
--     Toggled by insert + delete; there is no UPDATE policy.
--   - RLS: auth.uid() = user_id for every operation, including SELECT. No anon
--     access. A client never reads other people's rows. The API reads counts
--     for the feed with the service role and returns only totals plus the
--     viewer's own emoji, never who reacted
--     (modules/community_shared_trades.py).
--   - Deleting a shared trade, or an account, removes its reactions (cascade).
--   - The API checks the trade is visible (not hidden, exists) before it
--     accepts a reaction.
--
-- Until this runs, GET /v1/community/shared-trades answers
-- reactions_available = false and the app and website show no reaction buttons.

create table if not exists public.community_shared_trade_reactions (
    id uuid primary key default gen_random_uuid(),
    trade_id uuid not null references public.community_shared_trades(id) on delete cascade,
    user_id uuid not null references auth.users(id) on delete cascade,
    emoji text not null,
    created_at timestamptz not null default now(),
    constraint community_shared_trade_reactions_emoji_check
        check (emoji in ('🔥', '😂', '😱', '💀', '📈')),
    constraint community_shared_trade_reactions_unique_per_user_emoji
        unique (trade_id, user_id, emoji)
);

create index if not exists community_shared_trade_reactions_trade_idx
    on public.community_shared_trade_reactions (trade_id);

alter table public.community_shared_trade_reactions enable row level security;

drop policy if exists community_shared_trade_reactions_select_own on public.community_shared_trade_reactions;
create policy community_shared_trade_reactions_select_own
on public.community_shared_trade_reactions for select
to authenticated
using (auth.uid() = user_id);

drop policy if exists community_shared_trade_reactions_insert_own on public.community_shared_trade_reactions;
create policy community_shared_trade_reactions_insert_own
on public.community_shared_trade_reactions for insert
to authenticated
with check (auth.uid() = user_id);

drop policy if exists community_shared_trade_reactions_delete_own on public.community_shared_trade_reactions;
create policy community_shared_trade_reactions_delete_own
on public.community_shared_trade_reactions for delete
to authenticated
using (auth.uid() = user_id);

-- No UPDATE policy and no anon policies.

comment on table public.community_shared_trade_reactions is
    'Community shared trade emoji reactions (fixed set, no comments). RLS auth.uid()=user_id on every operation, including SELECT; cross-user counts are read only by the API with the service role.';
