-- League archive. Additive and idempotent. Run by hand in the Supabase SQL editor (the API works before and after this runs;
-- archive/restore answer 409 "archive not ready" until it has).
-- A NULL archived_at means active; a timestamp means the user archived the league. Row, history and plan-cap count are unchanged,
-- the provider (Sleeper/ESPN/Yahoo) account is never touched. Existing RLS (user_id = auth.uid()) already covers the column.

alter table public.saved_leagues
    add column if not exists archived_at timestamptz;

-- Active leagues are the common read; keep that lookup cheap.
create index if not exists saved_leagues_user_active_idx
    on public.saved_leagues (user_id)
    where archived_at is null;
