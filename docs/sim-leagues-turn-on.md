# Turning on the Fantasy Sim leagues

Everything here is live in the code and switched off. Do step 1 and 2 once, then turn features on a few at a time (step 3).
Commands run on the server, in the folder the site runs from (`/opt/fantasygmlab` below; change it in the service file too if yours differs).

## 1. Database (once)

Print all the files in the right order, then paste the output into the Supabase SQL editor and run it. Every file is safe to run again.

```
cd /opt/fantasygmlab
cat docs/supabase_sim_leagues.sql docs/supabase_sim_daily.sql docs/supabase_sim_lobby.sql \
    docs/supabase_sim_friend_leagues.sql docs/supabase_sim_commissioner.sql docs/supabase_sim_trades.sql \
    docs/supabase_sim_reactions.sql docs/supabase_sim_twists.sql docs/supabase_sim_gauntlet.sql \
    docs/supabase_sim_card_styles.sql docs/supabase_sim_chat.sql docs/supabase_usernames.sql docs/supabase_friends.sql docs/supabase_sim_host_deleted.sql
```

If one stops with an error, stop there and send the error text. The features stay hidden until their tables exist.

## 2. The clock (once)

```
sudo cp deploy/systemd/fantasydesk-sim-leagues.service deploy/systemd/fantasydesk-sim-leagues.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now fantasydesk-sim-leagues.timer
journalctl -u fantasydesk-sim-leagues.service -n 5 --no-pager
```

The log says `{"enabled": false}` until a league switch is on. That is right.

## 3. Switches

Add the lines of a stage to `.env`, then run `docker compose up -d mobile-api`. Check the site before the next stage.

| Stage | Lines | Check |
| --- | --- | --- |
| 1. Daily Season and usernames | `SIM_DAILY_ENABLED=1`, `USERNAMES_ENABLED=1` | Fantasy Sim shows the Daily Season, and it plays to the end |
| 2. Friends leagues | `SIM_FRIEND_SHARED_ENABLED=1`, `SIM_REACTIONS_ENABLED=1`, `SIM_TWISTS_ENABLED=1` | Make a league, join it from a second account, and see the first game play |
| 3. League chat | `SIM_CHAT_ENABLED=1` | Send, report and block a message. Someone must look at reports every day (below) |
| 4. Ranked leagues | `SIM_LEAGUES_ENABLED=1`, `SIM_CARD_STYLES_ENABLED=1` | This week's league is open to join. Leagues start on Mondays |
| 5. The Gauntlet | `SIM_GAUNTLET_ENABLED=1` | Turn on when we want the first one |

| 6. Alerts | `SIM_ALERTS_ENABLED=1` (also needs stage 2) | Play a game night: each person gets "Your game was played", and a trade offer or a new member shows in the alerts bell. Settings > Push notifications lists "Fantasy Sim leagues" |

Alerts need no SQL: they use `push_notification_log`, `push_tokens`, `user_settings` and `mobile_alert_reads`, which the site already has. The key is read when the API starts, so run `docker compose up -d mobile-api` after changing it (the league clock service picks it up on its next run). Offers need `docs/supabase_sim_trades.sql`; "someone joined" works from the lobby.

If the clock timer stops, a normal read of the leagues list or the alerts bell plays the late night from the API (only within two minutes of its time; a later one moves on 15 minutes at a time, as for any late clock). Restart the timer: `sudo systemctl restart fantasydesk-sim-leagues.timer`.

Not yet: `FRIENDS_ENABLED` (the friends list). Its server part is in, its pages are not. It also needs `USERNAMES_ENABLED`.

Rank season 1 starts on `ANCHOR` in `modules/sim/league_ranks.py` (2027-01-04). If ranked leagues start on a later Monday, change that date
before stage 4. It cannot move once people have results.

To turn something off, remove its line and run `docker compose up -d mobile-api` again. Nothing is deleted.

## 4. Reported names and messages

Handle reports within 24 hours. The clock's log shows how many are waiting (`chat_reports`).

You are also told soon, without looking: when `OPS_ALERT_WEBHOOK_URL` (the same ops webhook as the health check) is in the API's `.env`, the clock posts one line when new reports arrive: counts and the three commands below, never text, names or ids. At most one per 30 minutes (`SIM_MODERATION_ALERT_MINUTES`); a webhook that is down is tried once per period and never stops the clock (`modules/sim/moderation_alert.py`). Without that variable in the API's `.env` nothing is posted.

```
docker compose exec -T mobile-api python -m modules.sim.league_moderation list
docker compose exec -T mobile-api python -m modules.sim.league_moderation chat list
docker compose exec -T mobile-api python -m modules.sim.league_moderation username list
```

Alerts also cover the last game of a season (opens the season review), a person whose AI GM took over (once a day), someone taking an open seat after the start, and, when `FRIENDS_ENABLED` is on, friend requests, accepted requests and league invites. Same flag, same settings group, nothing else to switch on.
