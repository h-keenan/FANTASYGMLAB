# Basketball (NBA) backend plan

Status: phase 1 only. Everything basketball is off by default; football ("nfl") is the default sport.
Line refs are against origin/main at the time of writing. "Unverified" means not confirmed in code or from a provider.

## Seams (football-only assumptions)

| # | Seam | Where | Football-only because |
|---|------|-------|------------------------|
| 1 | Season clock | modules/season_clock.py:25 (state URL), :44 REGULAR_SEASON_WEEKS=18, :45-54 rollover/kickoff/draft constants, :72 nfl_kickoff | Whole clock is keyed to Sleeper `/state/nfl` and the Thursday-after-Labor-Day kickoff. NBA season spans two calendar years and is Oct to Apr. |
| 2 | Position universe | modules/rankings.py:62 FANTASY_POSITIONS; modules/trade_lineup_model.py:63 SCORED_POSITIONS; modules/roster_needs.py:21,31; modules/team_sheet.py:20; modules/draft_assistant.py:21; modules/injury_history.py:58 | Hard-coded QB/RB/WR/TE/K/DEF tuples in many modules. |
| 3 | Roster slots and league settings | modules/league_value_settings.py:85 DEFAULT_LEAGUE_VALUE_SETTINGS (qb/rb/wr/te/flex/superflex counts), :557 QB_FORMAT_UPLIFT, :174 `rec` scoring detection | Slot model is football flex/superflex/TE premium. |
| 4 | Player table and cache | modules/rankings.py:4654 build_players_table, :5799 load_players (data/players.db); modules/sleeper.py:1613 `/players/nfl` | Single NFL player universe in one sqlite db. Never call against the real db in tests. |
| 5 | Sleeper client | modules/sleeper.py:38 SLEEPER_BASE, :266 default_player_stats_season, :2463 trending `/players/nfl/trending` | Sport segment `nfl` is literal in URLs. Sleeper does list basketball (per research doc; unverified here). |
| 6 | Schedule, byes, weather, stadiums | modules/nfl_schedule.py:304 team_bye_week, :481 team_matchup_for_week; modules/nfl_teams.py; modules/nfl_stadiums.py; modules/game_weather.py | Weekly games, bye weeks, outdoor weather. NBA has none of these; 30 team codes differ. |
| 7 | Value and advice modules | modules/value_scale.py:29 ANCHOR_POSITIONS; modules/roster_value_model.py:59-62; modules/trade_ideas.py:161-162 POSITION_MINIMUMS; modules/posture_model.py; modules/faab.py:238 | Valuation anchors, positional minimums and aging curves are football-tuned. |
| 8 | Sim | modules/sim/team_roles.py:31 STARTER_SLOTS and :32 ABSORB; modules/sim/depth_incumbency.py:32; modules/sim/game_story.py:27 | Depth chart, snaps and 4-position starter model. Largest rewrite. |
| 9 | Push triggers | modules/push_triggers.py:41 imports nfl_schedule; :1270-1296 matchup, bye, kickoff logic | Kickoff and bye triggers are NFL specific. Injury/news triggers are mostly sport neutral (unverified). |
| 10 | API routes | services/mobile_api_service.py (172 routes, e.g. :3270-3305 `/v1/leagues/...`) | No sport parameter on any route; league ids are assumed football (unverified whether Sleeper league payloads carry a sport field that routes ignore). |

## Phased plan

- Phase 1 (this PR): `modules/sports.py` registry with `nfl` (reads existing constants, so no drift) and `nba` (data only, `enabled=False`). Tests pin NFL parity. No call sites changed, no routes, no data changes.
- Phase 2: data ingest. Pick a source (see below), add a stub-then-real provider behind a feature flag, separate NBA player table (NOT data/players.db), sport-aware season clock for NBA. Needs a licence decision first.
- Phase 3: values and advice. NBA valuation (points and 9-cat), position eligibility with G/F/UTIL, roster-need model, trade analyzer. Add optional `sport` param defaulting to `nfl` to league routes.
- Phase 4: sim. Basketball game model (minutes, usage), schedule of 82 games, lineups instead of depth charts.

## Open format question (nothing chosen)

coridian_ does not want the standard weekly totals format, and the final format is undecided. The registry therefore models a generic scoring period (`ScoringPeriod`: unit plus the game nights it covers) and stores the NBA schedule per game night (`GameNight`: date plus teams playing). No weekly head-to-head and no week count is hardcoded for NBA. Options under consideration (coridian_'s current preferred direction is first; nothing is chosen):

1. One game per player per week. Each lineup player has exactly one counted game per scoring week. The default pick is auto-selected from matchup, rest, minutes and injury news, with a one-line reason. The user may switch the pick until that game's tip-off, after which it locks. Modeled as `PlayerGamePick` (player, period, chosen game, locked flag, reason), data definition only.
2. Lineup set once at the start of the week, then each game night is scored automatically from that locked lineup as one game of a best-of-N series. Injured or resting players auto-swap with the best bench option (swap rules undesigned). No nightly lineup setting by users.
3. Rolling last-3-nights score.
4. Standard weekly totals.

Open questions: what happens if a picked player does not play; fairness versus a 2-game week; live scoring as picked games finish.

Phase 2 data needs (all unverified, no calls made): per-team game schedule with tip times; per-player per-game stat logs; pre-game injury and inactive status. Source options are listed below; none has confirmed terms for these datasets.

Phase 2 ingest and phase 3 advice must not assume any of these until a decision is made.

## Candidate data sources (stub only, no calls made)

| Source | URL | Terms / commercial use | Not confirmed |
|--------|-----|------------------------|---------------|
| Sleeper API (leagues, players) | https://docs.sleeper.com | Free, read-only; per research doc basketball is supported (unverified). | Whether `/players/nba` and `/state/nba` exist and their shape; commercial terms. |
| NBA stats endpoints (stats.nba.com / cdn.nba.com) | https://www.nba.com/termsofuse | Unofficial, undocumented; terms believed restrictive for commercial use (unverified). | Licence, rate limits, stability. Treat as not usable until terms are read. |
| FantasyPros API | https://www.fantasypros.com | Personal keys non-commercial; commercial plan price unknown (per research doc). | Price, NBA coverage, redistribution rights. |
| balldontlie | https://www.balldontlie.io | Free tier exists (unverified); commercial terms unverified. | Everything beyond existence. |

Phase 2 interface stub: a provider protocol (`players()`, `stats(season)`, `schedule(season)`) in a new module, with no implementation. Not added in phase 1 to avoid dead code.

## Unverified claims

- All provider terms and commercial-use status above.
- The Sleeper `/state/nba` URL in `modules/sports.py` are typical or guessed values.
- Whether push injury/news triggers are sport neutral.
- Whether any DB schema (supabase/) has a sport column; none checked. Phase 2 may require migrations, which the box release gate holds for manual approval.
