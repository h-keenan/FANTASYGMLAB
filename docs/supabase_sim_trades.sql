-- Trades between two people in a private Sim friend league (SIM_FRIEND_SHARED_ENABLED; modules/sim/friend_trades.py, friend_trades_view.py).
-- NOT RUN ANYWHERE YET: this file has never been applied to any database. Apply it by hand after docs/supabase_sim_leagues.sql,
-- docs/supabase_sim_lobby.sql, docs/supabase_sim_friend_leagues.sql and docs/supabase_sim_commissioner.sql. It is additive and safe to re-run.
-- Ranked leagues do not use any of it.
--
-- Until it is applied every trade route answers `not_available` (the code looks for this table), a lobby host cannot set a trade deadline or review,
-- and friend leagues play exactly as before. The league's rules for trades (deadline week, commissioner review) need no column: they live in the
-- `rules` jsonb of sim_lobbies and sim_leagues that docs/supabase_sim_commissioner.sql added.
--
-- Where a trade lives: a trade that HAPPENED is an event in sim_league_events (the engine's own `trade` event, keyed `p:<id of the row below>`, and one
-- `cut` event per named drop). This table holds the PROPOSALS: open, declined, cancelled and expired offers, and accepted trades that wait for the
-- commissioner. It is read and written only with the service role, so an open offer can be shown to its two people and to nobody else.

create table if not exists public.sim_league_trades (
    id uuid primary key,                                      -- a fixed function of (league, team, command id): a double tap is the same row
    league_id uuid not null references public.sim_leagues(id) on delete cascade,
    from_tid text not null,                                   -- the offering team; seat numbers are drawn by lot, so these are looked up, never assumed
    to_tid text not null,
    from_user uuid references auth.users(id) on delete set null,   -- sealed: never in an answer, a log line or an event
    to_user uuid references auth.users(id) on delete set null,
    give jsonb not null,                                      -- player ids from the offering team
    get jsonb not null,                                       -- player ids from the other team
    from_drops jsonb not null default '[]'::jsonb,            -- who the offering team drops if the trade overfills its roster (named, never silent)
    to_drops jsonb not null default '[]'::jsonb,              -- the same, named by the other team when it accepts
    status text not null check (status in ('open', 'review', 'applying', 'accepted', 'declined', 'cancelled', 'expired', 'vetoed', 'void')),
    week integer not null,                                    -- the game week the offer was made in
    expires_week integer not null,                            -- dead once the league has played up to this week (the second game after the offer)
    counter_of uuid,                                          -- the offer this one answers
    countered_by uuid,
    fair jsonb,                                               -- {"read": even | leans | lopsided, "favors_tid": team id | null}: a direction, never a number
    created_at text not null,
    created_command text,
    closed_at text,
    closed_reason text,
    closed_command text,                                      -- the command id that closed it, so a repeated tap is answered as a repeat
    accepted_at text,
    accept_seq integer,                                       -- the league log position when the deal was struck: where to look for its trade event
    review_until text,                                        -- a trade waiting for review goes through by itself at this time (plus any pause)
    pause_used_at_accept integer,                             -- sim_leagues.pause_used_s when it was agreed: pause time since then is added back
    review_result text,                                       -- none | commissioner_own | approved | auto
    applying_from text,                                       -- the claim: open or review. Only ever set while status = 'applying'
    applying_at text,
    applying_by text,                                         -- request | tick
    applying_how text
);

create index if not exists sim_league_trades_league_idx on public.sim_league_trades (league_id, status);
create index if not exists sim_league_trades_from_idx on public.sim_league_trades (from_user) where from_user is not null;
create index if not exists sim_league_trades_to_idx on public.sim_league_trades (to_user) where to_user is not null;

alter table public.sim_league_trades enable row level security;
revoke all on public.sim_league_trades from anon, authenticated;
-- No policies: only the service role (the API and the league timer) reads or writes this table.

-- Trades with AI teams (modules/sim/friend_ai_trades.py) need no change here. A row whose from_user or to_user is null AND whose created_command starts with 'ai:' is an
-- offer from or to an AI team (a seat nobody holds); a null alone is still a deleted account. The AI's answer is kept in fair->'answer', its pitch in fair->'note', and the
-- pause time at the offer in pause_used_at_accept (the AI's answer clock stops while the league is paused). No other column is used differently.
--
-- Account deletion, checked for every column above:
--   from_user / to_user   on delete set null  the row stays, an open or waiting trade of a deleted account can never be applied (its seat is
--                         gone, so the code closes it as `void`), and an accepted trade stays in the league's history. No other column names an account.
--   give / get / *_drops  player ids only
--   fair                  a team id and a word
--   everything else       timestamps, counters, status words and team ids (seat numbers)
--   sim_league_changes    the trade lines (kinds trade_agreed, trade_accepted, trade_approved, trade_auto_approved, trade_vetoed, trade_fell_through)
--                         carry team ids and a text built from team and player names; actor_user_id is on delete set null as before
--   sim_league_events     the trade and cut events name teams and players, never an account (actor is a team id or `engine`)
