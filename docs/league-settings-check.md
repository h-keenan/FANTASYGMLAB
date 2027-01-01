# Check your league settings (server)

An imported league is read into a Sleeper-shaped payload. Some settings the provider gives us, some it does not, and a few we
have to guess. This feature says which is which, asks once, and uses the person's answer everywhere. What we read, we use.

There is no master list of `/v1/leagues/...` routes in the docs, so the routes for this feature are listed here.

## Routes

`GET /v1/leagues/{league_id}/settings-check`

```
{ok, league_id, platform_label, ask, needs: [key], rows: [row]}
row = {key, label, value, value_label, source, source_text, options, help, question?}
```

* Rows, in order: League type, Points per catch, Tight end bonus, Quarterbacks, then Teams and Starters (read only, `options`
  null, no `question`).
* `source` is `read`, `guess` or `you`. `source_text` is "Read from MFL" (or the provider's name), "Our guess" or "You chose this".
* `needs` lists the settings the provider did not give us or that we inferred. A Sleeper league normally needs none, and an odd
  value (for example 0.75 points per catch) never makes it ask.
* `ask` is true only while a setting in `needs` is still a guess, the person has not answered anything, and has not put it off.
* Same auth, ownership and Free/Pro league rules as the other league routes (`require_league_access`). Open for every imported
  platform and for a typed-in team. A typed-in team shows what was typed (source `you`, never asks).

`POST /v1/leagues/{league_id}/settings-check` with `{answers: {key: value|null}, later: bool}` saves the answers and returns the
same body as GET, fresh.

| key | values |
| --- | --- |
| `league_type` | `redraft`, `keeper`, `dynasty` |
| `points_per_catch` | `0`, `0.5`, `1` |
| `te_bonus` | `0`, `0.5`, `1` |
| `two_qbs` | `true`, `false` |

Answers are checked strictly (422 on anything else, including strings for numbers and 1 for true). A null clears an answer and goes
back to what we read. A key that is not sent is left as it is. `later: true` puts the question off; `later: false` asks again.
A typed-in team answers 422 (it is changed where it was set up).

`POST /v1/import/preview`, `POST /v1/espn/leagues/preview` and `POST /v1/yahoo/leagues/preview` return `settings_check` (same
shape, no `league_id`). `POST /v1/leagues/save` accepts optional `settings_answers` (same keys) and stores them with the save;
the response then carries `settings_answers_saved`. Older app builds that send nothing behave as before.

## Where the answers live

Per person, in the existing `user_settings` blob under `league_setting_answers_by_league[league_key] = {answers, later}`, written
under `account_store.user_settings_write_lock` like `keeper_round_penalty_by_league` and `league_type_override_by_league` (which keep
working, and the guillotine override is a different thing from `league_type`). No migration.

## How every engine sees the corrected league

`modules.league_settings_check` is the one place. Every engine reads a league through `modules.sleeper.get_league`; when the
request has a bound lookup of the caller's answers, that function returns a corrected deep copy of the league
(`settings.type`, `scoring_settings.rec`, `bonus_rec_te`, a `SUPER_FLEX` slot, plus `settings_provenance`). The shared, cached object is never
changed, and with no answer the very same object comes back, so numbers and cache keys are exactly what they were.

* Request: `_bind_league_answers` (an app dependency, like the ESPN, Yahoo and typed-in team logins) binds a lazy lookup. It reads
  the caller's blob once per request, remembers it 15 seconds per person, and a Redis marker (`league_answers_ver`) makes a change on
  one worker show on all of them.
* Pools: a pool thread does not inherit the binding. Use `executor.submit(league_settings_check.carry(fn), ...)`; the portfolio
  fan-outs, the portfolio cache refresh and the Desk live feed do.
* Sweeps: the push sweep and the trade outcome sweep read each person's answers from the same service-role read of `user_settings`
  and bind the right person for each league (`bound_answers`). Their per-run league caches are keyed by the answers.
* Caches keyed by the league payload fingerprint (valued frames, league state, rankings, team profiles, waivers, trade ideas) pick up
  the answers on their own. Caches keyed by a league id alone add `league_settings_check.key_parts(league_id)`, which is empty with
  no answers: playoff odds, league integrity, trade odds effect, 3-team trades, weekly roundup, league glance desk, the portfolio row
  fingerprint. The Dashboard league summary caches the league as the provider gave it and applies the caller's answers on the way out.

## What is read, guessed or asked, per provider

| Provider | League type | Points per catch | Tight end bonus | Two QBs |
| --- | --- | --- | --- | --- |
| Sleeper | read | read | read | read |
| ESPN | guess (from the keeper count) | read | read | read |
| Yahoo | guess | read; guess (no points per catch) when its rules list no reception line | guess | read |
| MFL | guess | guess | guess | read (a QB limit of 1-2 is one QB plus one superflex slot) |
| Fleaflicker | guess | guess | guess | read |
| Typed-in team | you | you | you | you |

Yahoo with scoring but no reception line is read as no points per catch for both the player values and the projections, and flagged as a
guess. The verdict's "from your league settings" line names a guess as assumed.

## Not built, and why

* MFL scoring and league type could be read with `TYPE=rules` (and the league export's keeper fields) through `mfl_leagues.fetch_provider`, the
  same request pattern the module already has. The recorded fixtures do not contain those payloads, so no reader is built on a guessed shape.
* Fleaflicker's `FetchLeagueRules` is already requested, but the recorded fixture only has `rosterPositions` and `numBench`.
* The tight end premium keeps the fixed-size value factor (`0.18 * receiving intensity`, 0.5 and 1.0 price the same). Using the real
  size needs a size in `_detected_scoring.te_premium_keys` passed into `league_adjustments`, a calibration of the 0.18 for a known size,
  the size in `league_value_settings_key`, and a re-recording of the golden values that move.
