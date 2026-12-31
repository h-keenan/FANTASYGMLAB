-- Earned card styles in ranked Fantasy Sim leagues (SIM_CARD_STYLES_ENABLED; modules/sim/card_styles.py).
-- NOT RUN ANYWHERE YET: this file has never been applied to any database. Apply by hand after docs/supabase_sim_leagues.sql. Additive and safe to re-run.
-- Nothing else needs it: with this table missing, every Sim page works exactly as before and the Card style section is hidden.
--
-- Styles change looks only. The table holds only the person's CHOICE. What is unlocked is always worked out by the server from the stored
-- ranks, Daily Season and Gauntlet results and the person's plan; a client can never claim a style.

-- One row per person. style_id is one of the fixed ids in the API (an unknown id is never written). ``pro`` is the person's plan as the
-- server last verified it, so other people's cards can show or drop Gold foil without reading a plan that is not theirs to read.
create table if not exists public.sim_card_styles (
    user_id uuid primary key references auth.users(id) on delete cascade,
    style_id text not null check (char_length(style_id) between 1 and 32),
    pro boolean not null default false,
    updated_at text not null
);

alter table public.sim_card_styles enable row level security;
revoke all on public.sim_card_styles from anon, authenticated;
-- No policies: only the API's service role reads or writes this.

-- Account deletion, checked table by table:
--   sim_card_styles.user_id  on delete cascade  their choice goes with them (docs/supabase_delete_account.sql removes the auth.users row)
