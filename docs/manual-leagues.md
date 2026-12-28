# Typed-in teams (manual leagues)

The backup for a league that cannot be imported (ESPN has no official route and can stop working). A person pastes or types
their own roster, confirms each player, and still gets advice. Server code: `modules/manual_leagues.py`; endpoints in
`services/mobile_api_service.py` under `/v1/manual-leagues`. Screens come later and use only the shapes below.

## How it is stored (no new table)

- `saved_leagues` row, `league_id = "manual:{16 hex}"`, `roster_id = "1"`, `sleeper_username = ""`. It counts under the
  existing league caps (`modules.saved_leagues.is_at_cap`) exactly like any saved league.
- The confirmed player ids and settings live in the caller's own `user_settings.settings["manual_leagues"][league_id]`
  (the existing per-user JSON blob). Only ids, names, settings and timestamps are stored; pasted text is never stored.
- Read with the caller's own token, so another account's team is simply "not found". The league id is always generated
  by the server.
- Account deletion already removes `user_settings` and `saved_leagues`.

## Endpoints (all need a signed-in user; new fields are optional, old apps are unaffected)

`GET /v1/manual-leagues/options` -> `{ok, defaults, scoring_presets, formats, teams:{min,max}, lineup_max, te_premium_bonus,
limits, features:[{feature,status,note}]}`

`POST /v1/manual-leagues/parse` body `{text}` (up to 20,000 characters, 400 lines, 200 players; 20 requests a minute per
user) -> `{ok, matched, uncertain, unmatched, unmatched_total, ignored_count, duplicate_count, line_count}`:

- `matched[]`: `{line, text, player_id, name, position, team}`. Only when exactly one real player fits and nothing on the
  line disagrees (position, team, Jr./Sr.).
- `uncertain[]`: `{line, text, reason, message, choices:[{player_id,name,position,team}] (at most 3)}`. `reason` is one of
  `same_name, suffix_differs, team_differs, position_differs, nickname, initial_only, last_name_only, similar_name,
  defense_unclear`. The screen must make the person pick one (or skip); it is never auto-picked.
- `unmatched[]`: `{line, text, reason: no_match|not_a_player, message}`.
- Errors: `{ok:false, reason, message}` with 413 (`text_too_large`, `too_many_lines`, `too_many_entries`, `line_too_long`),
  422 (`empty_text`), 429 (`rate_limited`, with `Retry-After`).
- Team defenses come back with `player_id` = the team code (`SEA`), `position: "DEF"`.

`POST /v1/manual-leagues` body `{name?, team_name?, season?, players:[player_id], settings?, source_league_id?, make_default?}`
-> `{ok:true, cap, league:{league_id, league_name, is_default, platform:"manual"}, manual_league}` or
`{ok:false, reason: at_cap|not_available|too_many_manual_leagues|invalid_players|unknown_players|too_many_players|invalid_settings, cap?, message?}`.
`players` are confirmed ids only (up to 80). `source_league_id` is a reference to the league this replaces (for example a
broken ESPN league); that league is never read, changed or removed.

`settings` (any subset): `{teams: 2-32 (12), scoring: standard|half_ppr|ppr (ppr), te_premium: bool, superflex: bool,
format: redraft|dynasty (redraft), lineup: {qb:1, rb:2, wr:2, te:1, flex:1, superflex:0, k:0, def:0, bench:6}}`.

`GET /v1/manual-leagues/{league_id}` -> `{ok, manual_league:{league_id, platform, name, team_name, season, settings,
players:[{player_id,name,position,team}], source_league_id, created_at, updated_at}}`. `PUT` takes the same body as create;
anything left out keeps its stored value. `DELETE` removes the team and its saved row. Another account's id answers 404
`{reason:"league_not_found"}`.

## What a typed-in team can and cannot do

One roster. No opponents, standings, record, live matchup, league-relative rankings or trades with other teams.
Every `/v1/leagues/{manual id}/...` route outside the list below answers **409**
`{ok:false, error:"Not available for a typed-in team.", detail:<same>, reason:"manual_not_supported", platform:"manual"}`
(the same shape ESPN/Yahoo/MFL/Fleaflicker use, with their own reason). A test walks every league route in the app.

Works (tested against the real engines):

| Route | Notes |
| --- | --- |
| `GET /v1/leagues/{id}`, `/users`, `/rosters`, `/team-profiles`, `/my-roster` | One roster; `settings` is `{}` (no 0-0 record). `league.manual = true`. |
| `GET /my-team` | Suggested lineup for the typed-in lineup slots, injuries, byes. |
| `GET /rankings`, `/players/search`, `/players/{id}/rank` | Player values under the typed-in scoring, TE premium, superflex, format. |
| `GET /waivers` | Pool = every player not on the typed-in team. Response adds `availability_unknown: true`, `pool_scope: "not_on_your_team"`, `availability_note` ("may already be taken in your league"). Bid guidance is off (`faab.applicable: false`). |
| `POST /trade-analyzer` | Player-for-player values. No partner roster, no picks. |
| `GET /alerts`, `POST /alerts/read` | News and injuries for the players on the team. |
| `GET/POST /team-stance` | The person's own Team Situation (the only posture a lone roster can have; default is the neutral "retool" with source `client`). |
| `GET /draft-picks` | `{picks: [], reason: "manual_not_supported"}`. |
| `DELETE /v1/leagues/{id}/save` | Same removal as any league; also drops the stored roster. |
| `GET /v1/leagues-glance` | Card with `record: null`, `platform: "manual"`. |
| League-independent: `/v1/news`, `/v1/players/{id}/...` | Unchanged. |

Not available (409): dashboard and team needs (they compare against other teams), matchup, team rankings, standings, playoff
odds, trade hub / finder / ideas, all-trades, recaps, wrapped, history, storylines, drafts, keepers, commissioner tools,
guess-the-player leaderboard, GM plan.

Known limits: the valued player pool is built per league key (cached like any league); a typed-in team shares the
`user_settings` blob with other preferences (read-modify-write, same as those); `team-stance` rows are not removed when the
team is deleted.
