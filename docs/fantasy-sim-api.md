# Fantasy Sim API (backend MVP)

Status: shipped behind `SIM_ENABLED`. Off by default.

## What it is
Pick one of your real Sleeper leagues, set a strategy, and the sim plays out
the season against AI managers that trade and work the waiver wire, then grades
you and explains the 3-4 decisions that mattered. Single season. No live weekly
interaction: strategy in, result out. Shareable seeds are NOT exposed (the seed
is in the data model and engine so it can be added later).

## Season Outlook forecast (what the apps use)
Season Outlook (GM Plan tab, web `/season-forecast/[leagueId]` (the old `/fantasy-sim/[leagueId]` redirects), app `FantasySim`) is a
one-tap forecast of the user's real league: no strategy, no setup, no storage.
Hands-on play is the GM game (`/v1/sim/games*`); the world endpoints below are
the older auto-GM API and no client calls them any more.

### `GET /v1/sim/forecast?league_id=<id>[&roster_id=<id>]`
Pro-only (Free gets the usual `premium_required` envelope and no sim work runs).
Snapshots the league, replays the rest of the season 48 to 80 times (fewer when many games remain) with the user on
their current roster and an auto-set lineup (no user trades or waiver moves) to find the swing factors. The headline
numbers (`odds`, `record`, `finish`) are NOT computed here: they are the league's one shared playoff-odds row
(`modules.playoff_simulator` via the service, see `docs/decisions/one-playoff-odds.md`), the same number GM Plan,
Dashboard and Trade Odds show. Deterministic (fixed seeds); cached in-process for 10 minutes per
user and league. Not-ready reasons: `league_unavailable`, `team_not_found`,
`season_complete`, `players_unavailable`, `odds_unavailable` (the shared odds are not ready, e.g. offseason).
503 `server_busy` when the compute pool is full.
```jsonc
{"ok": true, "reason": "", "is_premium": true, "upsell": null,
 "mode": "remaining", "as_of": "2026-11-12T12:00:00+00:00", "notes": ["..."],
 "forecast": {
   "samples": 80, "start_week": 10, "regular_season_end": 14, "weeks_remaining": 5,
   "team": {"team_id": "1", "name": "..."}, "current": {"wins": 5, "losses": 4, "ties": 0},
   "odds": {"playoffs": 0.62, "title": 0.09, "playoff_spots": 6, "clinched": false, "eliminated": false},
   "record": {"wins": 9, "losses": 5, "projected": "9-5", "games": 14},
   "finish": {"median": 4, "teams": 12},
   "swing_factors": [  // up to 3, real ones first, biggest first
     {"kind": "game|waiver|trade", "week": 11, "title": "...", "detail": "...",
      "playoff_delta": 0.35, "title_delta": 0.05, "small": false, "noise": 0.04, "players": []},
     {"kind": "waiver", "title": "...", "detail": "...", "playoff_delta": null, "title_delta": null,
      "small": true, "noise": 0.08, "players": []}
   ]}}
```
Swing factors come only from the sim engine, and only the difference is reported: a key game is the playoff
odds conditional on winning vs losing it; a waiver/trade factor replays the same seeds with the user's auto-GM
switched on. A swing is "real" only when it is at least `NOISE_Z` (2) standard errors of its own estimate
(paired standard error of the per-replay difference for moves; the two-rate standard error for games). Below that it
is returned as `small: true` with null deltas and clients show "Small effect", never a number inside the noise.

## Isolation (the hard rule)
- Code lives in `modules/sim/`. Real code never depends on it; the only real
  file that references it is one guarded mount in `services/mobile_api_service.py`.
- Registered only when `SIM_ENABLED` is truthy (`1/true/yes/on`). Flag off: every
  `/v1/sim/*` path is a plain 404 and `modules.sim` is not even imported.
- Reads real data only through `modules/sim/inputs.py` (read-only adapter that
  freezes a snapshot). `data/players.db` is opened `mode=ro`; `rankings.load_players`
  and `build_players_table` are never used.
- Writes only to `sim_worlds`, `sim_snapshots`, `sim_results` (own RLS, no FKs into
  real tables). Apply `docs/supabase_sim.sql` by hand in the Supabase SQL editor.
  Until applied, endpoints answer `reason: "sim_storage_unavailable"`.
- Enforced by `tests/test_sim_isolation.py` (AST import graph, per-file import
  allowlists, engine purity in a clean interpreter, real data files and real
  endpoint output unchanged after a sim run, flag-off 404s) and
  `tests/test_sim_engine.py::test_deterministic_replay_*`.

## Conventions
- All endpoints require the normal bearer token (`Authorization: Bearer <jwt>`).
- Pro-only, gated server-side with the same check as Playoff Odds/Draft Center.
  A Free caller gets HTTP 200:
  `{"ok": true, "reason": "premium_required", "is_premium": false, "upsell": {"title", "body"}}`
  and no sim work runs.
- Not-ready states are HTTP 200 with a `reason` (success has `reason: ""`),
  same as the other league endpoints. Every success body also carries
  `"is_premium": true, "upsell": null`.
- Real errors: 401 (auth), 404 (unknown/other user's world, malformed id),
  422 (bad input, body `{"ok": false, "error": "..."}`), 503 `server_busy`
  (`Retry-After: 5`) when the simulator's own bounded compute pool is full.

### `reason` codes
| reason | meaning |
| --- | --- |
| `""` | success |
| `premium_required` | caller is not Pro |
| `sim_storage_unavailable` | sim_* tables missing or Supabase unreachable |
| `league_unavailable` | Sleeper league/rosters could not be read |
| `team_not_found` | no roster matched the caller's Sleeper username (pass `roster_id`) |
| `season_complete` | `mode: "remaining"` but the regular season is over |
| `players_unavailable` | player valuation table could not be read |
| `invalid_mode` | mode not `remaining`/`full` |
| `world_limit_reached` | 10 worlds per user; delete one first |
| `not_simulated` | `GET .../result` before a run |
| `sim_busy` | (on the 503) compute pool full |

## Strategy object
```json
{
  "posture": "balanced",              // "win_now" | "balanced" | "rebuild"
  "trade_aggressiveness": 0.5,        // 0..1; 0 = auto-GM never trades
  "waiver_aggressiveness": 0.5,       // 0..1; 0 = ignores the wire
  "lineup_auto_set": true,            // false = set-and-forget lineup (sticky), only fixes injuries
  "protected_player_ids": []          // <= 50 ids on your roster; never traded or dropped
}
```
All fields optional (defaults above). Posture sets the win-now vs future
horizon the auto-GM values players with; aggressiveness sets how often it
looks for trades and how thin an edge it accepts.

## Newer rules of new solo games

Each is a version gate in the game's settings (`settings.credit_v`, `fill_v`, `steady_v`). They are set only when a NEW solo game is made: a save
from before them, a Daily Season, Ranked and a friends league never have them, and every such log replays byte-identical.

- `credit_v` 1: credit only for what is yours. The dynasty archive's `top_scorers` (offseason view and `dynasty_history`) add up only the weeks a
  player was in YOUR lineup (the same weeks and the same numbers Wrapped's player lines use, `game_wrapped_data.starter_totals`), not the weeks he scored
  for another team or on your bench. The result's "decisions that mattered" never says "points sat on your bench" about a week the game set the lineup
  itself (Auto-manage, or Auto-set pressed); a week you set by hand can still say it.
- `fill_v` 1: with Auto-manage on and the lineup not set by hand this week, a starting slot your roster cannot fill THIS week (a lone kicker on his bye, a
  hurt TE with no backup) is filled with the best free agent by the rule the AI teams use (`ai_waiver_claims`, emergency only). Nobody who starts in the
  next three weeks and nobody marked Untouchable is ever the drop. The recap's `waivers` gets a row for you with `auto: true` and a plain-word `note`
  ("Auto-manage added X (K) because a starter is on his bye and nobody on your roster could fill the spot."); the league feed says "Auto-manage added X".
- `steady_v` 1: an AI team's answer to the same offer does not flip from week to week for the week's sake. The trade noise a verdict uses is keyed to the
  season, the team and the two sets of assets (not the week), so the same offer gets the same draw all season; it still moves when rosters, injuries or
  standings move, and a different set of assets is a different draw. Counters are judged the same way, so a counter you send is accepted.

## Endpoints

### `GET /v1/sim/status`
Options for building the setup UI.
```json
{"ok": true, "reason": "", "is_premium": true, "upsell": null, "enabled": true,
 "engine_version": "sim-1.1.0", "modes": ["remaining", "full"], "max_worlds": 10,
 "strategy_options": {"posture": {"values": [...], "default": "balanced"}, "trade_aggressiveness": {"min": 0, "max": 1, "default": 0.5}, ...},
 "personas": [{"id": "contender", "label": "Contender", "blurb": "..."}, ...]}
```

### `POST /v1/sim/worlds`
Snapshot a real league and create a world (does not simulate).
Body: `{"league_id": "123", "mode": "remaining", "roster_id": "", "strategy": {...}}`
- `mode`: `remaining` (default) keeps the real record and plays the remaining
  regular-season weeks; `full` replays the whole season on today's rosters.
  Offseason / week 1 leagues fall back to `full` (see `notes`).
- Your team is matched by the account's Sleeper username; pass `roster_id` to
  pick another team.
```json
{"ok": true, "reason": "", "is_premium": true, "upsell": null,
 "world": {"id": "uuid", "source_league_id": "123", "league_name": "...", "mode": "remaining",
           "seed": 4611686018427387, "engine_version": "sim-1.1.0", "status": "ready",
           "strategy": {...}, "grade_letter": null, "created_at": "...", "updated_at": "..."},
 "team": {"team_id": "3", "name": "My Team"},
 "notes": ["schedule_estimated_weeks:9,10"]}
```
`notes` are honest caveats about how the snapshot approximates the real league:
`bye_weeks_unavailable` (no complete NFL schedule on hand, so nobody is on bye;
`bye_weeks_not_modeled` on worlds created before engine 1.1.0),
`draft_picks_unavailable` (picks are not traded in this world), `def_idp_slots_not_modeled`, `offseason_full_season`,
`schedule_estimated_weeks:<weeks>`, `projection_fallback_players:<n>`,
`playoff_format_approximated:<why>`, `playoff_reseed_not_modeled`.

### `GET /v1/sim/worlds`
`{"worlds": [world, ...], "max_worlds": 10}`, newest first.

### `GET /v1/sim/worlds/{id}`
`{"world": world}`. 404 for unknown ids and other users' worlds.

### `PUT /v1/sim/worlds/{id}/strategy`
Body: `{"strategy": {...}}`. Replaces the strategy, clears any stored result and
sets status back to `ready`. The seed is unchanged, so the same dice replay
under the new strategy (a fair A/B). Returns `{"world": world}`.

### `POST /v1/sim/worlds/{id}/run`
Simulates the season (about 0.5 s) and stores the result. Idempotent: a world
that already has a result returns it. Returns `{"world": world, "result": result}`.

### `GET /v1/sim/worlds/{id}/result`
Stored result, or `reason: "not_simulated"` with the world.

### `DELETE /v1/sim/worlds/{id}`
Deletes the world, snapshot and result.

## Result object
```jsonc
{
  "engine_version": "sim-1.1.0", "seed": 1234, "mode": "remaining", "start_week": 6,
  "strategy": {...},
  "standings": [  // final regular-season order (seed 1 first)
    {"team_id": "3", "name": "...", "owner": "...", "is_user": true, "persona_id": "you",
     "wins": 9, "losses": 5, "ties": 0, "pf": 1620.4, "pa": 1500.2, "seed": 3,
     "made_playoffs": true,
     "playoff_result": "missed|lost_round_1|lost_round_2|semifinal|runner_up|champion"}
  ],
  "weekly": [{"week": 6, "games": [{"home": "1", "away": "2", "home_pts": 101.2, "away_pts": 98.7}]}],
  "playoffs": [{"round": 1, "week": 15, "games": [{"home","away","home_pts","away_pts","winner"}]}],
  "champion": "team_id",
  "events": [  // transaction log, source of truth for the season
    {"week": 7, "seq": 0, "type": "waiver", "team": "3", "involves_user": true,
     "add": {"player_id","name","pos"}, "drop": {...}|null, "key": "...", "gain": 12.3},
    {"week": 8, "seq": 1, "type": "trade", "team": "3", "partner": "5", "involves_user": true,
     "gives": [asset], "gets": [asset], "initiator_gain": 9.1, "partner_gain": 6.4, "key": "..."},
    {"week": 8, "seq": 2, "type": "drop", "team": "5", "involves_user": false, "player": asset}
  ],
  "personas": [  // scouting report per team
    {"team_id": "5", "name": "...", "is_user": false, "persona_id": "rebuilder",
     "label": "Rebuilder", "blurb": "...", "power_percentile": 0.42, "avg_age": 25.8}
  ],
  "user": {"team_id": "3", "wins": 9, "losses": 5, "ties": 0, "pf": 1620.4, "pa": 1500.2, "seed": 3,
           "playoff_result": "lost_round_2", "made_playoffs": true,
           "lineup_efficiency": 0.91, "expected_wins": 8.1, "games": 9},
  "grade": {
    "letter": "B+", "score": 71.3, "grade_points": 89.2,
    "components": [{"key": "record", "label": "Record and seeding", "score": 80, "weight": 0.35}, ...],
    "summary": {"record": "9-5", "finish": 3, "points_rank": 2, "playoff_result": "lost_round_2",
                "lineup_efficiency": 0.91, "luck_wins": 0.9}
  },
  "decisions_that_mattered": [  // 3-4, largest effect first
    {"kind": "trade|waiver|strategy_trades|strategy_waivers|strategy_lineup", "week": 8,
     "title": "Week 8 trade: sent A, got B",
     "detail": "That deal helped your season (+1 wins, +3.2 points per game, ...).",
     "impact": {"season_value": 1.5, "wins": 1, "points_per_game": 3.2,
                "playoff_result_with": "semifinal", "playoff_result_without": "missed"}}
  ]
}
```
Notes for UI:
- Grade is on a curve (a typical manager is about a C); `score` is the raw
  weighted score, `grade_points` the curved one the letter comes from.
- `decisions_that_mattered` answer "what would YOUR team have done without this trade or
  pickup, with everybody else's season exactly as it happened" (`modules/sim/game_counterfactual.py`,
  no replay). Every other team's real scores, the real schedule and every player's real weekly
  points stay fixed. From the week the move took effect the lineup the user really started loses the
  players the move brought in, gets back the players it sent away or dropped, and only the open
  starting spots are filled, from that week's pre-week projection (never the actual points);
  a returned player projected above the weakest starter he could replace takes that spot. Wins,
  points, seed and the playoff outcome are then recomputed with the engine's own standings and bracket
  rules; where the bracket without the move is not the real one the playoff part says only what is known
  (`playoff_result_without` is `made_playoffs` or `missed`). A move that changed neither wins, points nor
  the playoff outcome is not listed. `impact` keeps `season_value`, `wins`, `points_per_game`,
  `playoff_result_with`, `playoff_result_without` and adds `ties`, `seed_with`, `seed_without`,
  `flipped_weeks` (`[{week, delta}]`, +1 the move won that game, -1 it cost one). They are single-season
  what-ifs, not probabilities. `season_value` = wins + playoff depth. The result carries
  `decisions_version` (2); a result stored without it had its decisions measured by replaying the whole league
  (other teams' luck credited to the move) and has them recomputed once on read, grade letter and score untouched.
- `luck_wins` = actual wins minus all-play expected wins (positive = lucky).
- `playoff_result` for non-playoff teams is `missed`.

## How the simulation works (short)
- Per week: injury + form roll, AI waivers (worst record first), trades, lineups,
  player-level score draws (mean/sd from the projection estimator, 15% shared
  NFL-team correlation), standings; then a single-elimination playoff bracket
  with byes by seed.
- Player means/sd come from `player_projections.baseline_weekly_points` in the
  league's scoring, falling back to table ppg then a value-derived estimate
  (counted in `notes`). Market value is the dynasty value column, normalized.
- Trades: an AI manager proposes when it gains at least its persona's minimum
  (value with a persona horizon/age lens plus lineup-need from the projected
  lineup); the partner accepts when its own gain plus persona noise clears its
  threshold. Max 3 trades per week league-wide, per-team season caps, deadline
  from the league settings, kickers never traded. Seven personas (contender,
  rebuilder, value shark, youth hoarder, position specialist, passive,
  wildcard) assigned deterministically from the seed and team strength/age.
  This follows `trade_offer_analyzer`'s idea (value delta plus roster fit) but
  is its own pure implementation, so nothing real is called or mutated.
- Randomness: `SeedSequence(seed, spawn_key=(week, subsystem, key))` per
  stream, so results never depend on call order. Same snapshot + strategy +
  seed gives a byte-identical result.

## Not in the MVP (by design)
Draft sim, multi-season/aging, draft picks as trade assets, FAAB, IDP/DEF slots,
bye weeks, live weekly interaction, shareable seeds/leaderboards, UI.

## Ops
- Enable with `SIM_ENABLED=1`. Kill switch: unset it and restart.
- At most 2 sim computations at once per worker (own semaphore, 503 beyond
  that); the real admission-control middleware is untouched.
- Retention: `select public.sim_prune_old_worlds();` (90 days idle), manual.

## Bye weeks and draft picks (engine 1.1.0)
- **Byes.** The snapshot freezes each NFL team's bye week from the app's cached
  nflverse schedule, read-only (`data/nfl_games.csv` is never refetched or
  rewritten by the sim). A player on bye scores 0 and is excluded from that
  week's lineup, so the best eligible bench player starts. A set-and-forget
  lineup gets a one-week substitute and the starter returns afterwards. AI
  waiver/trade valuation is season-long and does not look at byes. Teams with no
  single clear bye week are left without one rather than guessed.
- **Picks.** Each team's picks for the next two rookie drafts (rounds from the
  league's `draft_rounds`, default 4) are tradable assets, with real traded
  ownership from Sleeper. Pick assets appear in trade `gives`/`gets` as
  `{"player_id": "pick:2027:1:3", "name": "2027 round 1 pick (via Team X)", "pos": "", "kind": "pick"}`.
  Values come from `modules/sim/picks.py` (the sim's own scale: slot from the
  original team's strength for the next draft, mid-round after that, discounted
  per year). Rebuilders value picks above contenders. Picks have no on-field
  effect in a one-season sim, so the grade does not score their future value; a
  trade that moves one says so in its "decisions that mattered" text.
- Older stored worlds keep their snapshot (no byes/picks) and replay unchanged
  apart from the engine version.

---

# Fantasy Sim: the GM Game API (`/v1/sim/games*`)

Status: backend contract for the interactive game described in
`docs/fantasy-sim-game-design.md` (Phase 0 + 1). Same flag (`SIM_ENABLED`), same
isolation rules, same auth as everything above. The world/auto-GM endpoints
(`/v1/sim/worlds*`) are unchanged.

## What the game is
A standalone, turn-based GM game that needs no Sleeper league, account link or import: "Start a new league" is the
default and complete path. Starting from one of your own Sleeper leagues is an optional, advanced choice
("Use my league", below); it is the only place a client may ask a user to connect a league. A
12-team snake startup draft of the whole NFL player pool (QB/RB/WR/TE/K) against
11 AI managers with personas, then a 14-week regular season and a real playoff
bracket, then a season grade. Every week the user sets a lineup, works the
waiver wire, trades with AI teams, and taps Advance. Everything is real rules:
roster slots plus bench (16-man rosters), bye weeks, injuries, standings with
tiebreakers, playoff seeding, waivers that resolve in priority order.

- Season: weeks 1-14 regular season; playoffs weeks 15-17 (6 of 12 teams, seeds
  1-2 get a first-round bye, fixed bracket, higher seed wins a tie). Playoff
  size is 4 for leagues of 8 or fewer teams.
- Starting lineup: `QB RB RB WR WR TE FLEX K` (FLEX = RB/WR/TE) + 8 bench spots.
  Roster limit 16, 14 draft rounds. No DEF/IDP, no IR, no FAAB, no picks as
  assets (those are later phases).
- Scoring presets: `ppr` (default), `half`, `std`.
- Tiebreakers (standings and playoff seeding, one rule): win pct (tie = half),
  then the game's `tiebreaker` setting. `points_for` (default, like Sleeper):
  points for, head-to-head among the tied group, fewer points against, then a
  fixed per-game coin. `head_to_head`: head-to-head among the tied group, points
  for, then the coin. The rule is saved in the game's settings; saves from before
  the setting existed load as `head_to_head`, so they replay unchanged.
- Waivers: claims resolve at Advance, worst record first, AI claims in the same
  order, before that week's games. Cuts are immediate. Trades resolve
  instantly (see Trades). Trade deadline: week 10; none in the playoffs.
- Empty starting slots never block Advance. Order inside one Advance: the
  user's claims (and AI claims) resolve first, worst record first, and a
  winning claim with `start_slot` is already in the lineup; then AI lineups are
  set and the user's still-empty slots are auto-filled from the healthy bench;
  then the week is scored. A slot nobody can fill scores 0 (`starters[].flag:
  "empty"`). So a user whose WRs are all hurt can claim a free agent this week
  and have him play this week. The API never rejects Advance for an empty slot
  (only `roster_over_limit` in saves from before `limit_v` 1, `drafting`, `offseason`, `complete`), and cuts are
  always allowed, so an over-limit roster is always fixable. Roster limit rule (`settings.limit_v` 1+, every new game): being over the
  limit never blocks Advance or Start season (the engine scores the lineup as usual; AI teams still auto-trim). It only blocks ACQUIRING:
  a waiver claim without a drop, a trade that adds more active players than it sends (and ends over the limit), an IR/taxi activation, all
  refused with `roster_full` and `over_by`. Rookie-draft picks are the cause of the overage and always go through; cuts, IR/taxi moves, swaps
  and trades that do not grow the roster stay allowed. Only ACTIVE players count (IR, taxi and picks never do), on server and client alike
  (`TradeDesk.roster_size_after`, `simTradeFit`). `pending`, the offseason `roster` and the trade response carry `cuts_needed` (the overage)
  and `limit_blocks` (false = soft). A save without `limit_v` keeps the original hard stop and replays exactly as before. Rule (kept
  claims-only, no instant free-agent signing, matching the engine and keeping AI
  teams on the same waiver path): clients warn on an empty slot ("WR2 is empty
  and will score 0 unless a healthy bench player fits. Advance anyway?") with
  shortcuts to the bench / free agents; only an over-limit roster disables
  Advance. No engine behavior changed, so no version gate and old saves replay
  identically.
- Randomness: a game has one seed. Every draw is keyed by `(seed, week, stream,
  key)`, so reverting a week and re-advancing with the same decisions gives the
  same result, and trade verdicts never change between preview and send.
- Weekly scoring comes from the sim's player model through
  `modules/sim/game_scoring.py` (swappable adapter). Each game records the
  model it was created with and keeps using it, so old saves never change.
- Not tied to the user's real data: the player pool is frozen into the game at
  creation (`sim_games.snapshot`), so a save is stable across `players.db`
  refreshes.

## Storage
`docs/supabase_sim_game.sql` (apply by hand, idempotent): `sim_games`,
`sim_events`, `sim_week_checkpoints`, RLS `auth.uid() = user_id`. Source of
truth is the append-only `sim_events` log over the frozen snapshot; the
checkpoint written at the start of each week is only a cache. Until applied,
endpoints answer `reason: "sim_storage_unavailable"`.

## Conventions
Same as above (bearer auth; not-ready is HTTP 200 with a `reason`; 404 unknown
or other user's game / malformed id; 422 bad input `{"ok": false, "error"}`; 503
`server_busy`), plus:

- Every body carries `"ok"`, `"reason"` (`""` on success), `"is_premium"`,
  `"upsell"` (null unless a paywall reason), and `"preview"`:
  `null` for Pro, else `{"free_season": true, "paywalled": bool, "weeks_left": n, "paywall_week": n}` (the last two are
  only an estimate, kept for older clients).
- **Pro gate + one free season.** Pro: up to 3 games. Free: ONE full season, per account: the draft, every week, the
  playoffs and the final grade. More seasons (the dynasty offseason and later seasons), dynasty mode and a start from
  the league's current week need Pro: those starts answer `premium_required` with the "That start is a Pro feature"
  upsell and create nothing. Once a Free save reaches the offseason, every write (advance, lineup, waivers, cut,
  trades, `trades/preview`, inbox respond, revert, `undo-sim`) answers 200 `reason: "premium_required"`, `upsell`,
  `preview.paywalled: true`. Reads (`GET`) always work. After upgrading the same save resumes. The allowance is the
  row in `sim_free_season_claims` (insert-only, survives deleting the game), so delete-and-recreate does not restart it;
  `GET /games/options` reports `free_season_used`. The game cap is enforced in the database: each save takes a
  `sim_games.slot` (unique per user), so two simultaneous creates cannot both fit under the cap.
  `GET /games/options` also says what needs Pro BEFORE anyone starts: `options.mode.modes[*].requires_pro` (dynasty),
  and `free_plan` = `{seasons, games, pro_games, pro_start_points: ["current"]}` (the enforced limits and the start points Free cannot use); the create route refuses exactly those starts. The New game sheet marks them with the Pro mark and shows one
  line about the free season. A Pro game whose plan lapsed (season 2 or later, or the offseason) is PAUSED, not "free
  season complete": its `premium_required` answer carries the upsell "This game needs Pro to continue" (paused at season N, week N;
  nothing is lost; continues with Pro) and `preview.paused = {season_no, week, offseason}`. Nothing else changes.
- HTTP 409 `{"ok": false, "reason": "conflict"}` when two writes raced on the
  same game; reload and retry. Writes are all-or-nothing.
- Small mutating calls (lineup, lineup/auto, waivers, cut, roster/move, trades,
  inbox respond) also return `"delta": {"status", "week", "pending", "can_trade"}`:
  the slice of `game` they can change, so a client updates its header from the
  action's own response instead of refetching `GET /games/{id}`. Same shapes as
  `game.pending` / `game.can_trade`. Performance notes: `docs/performance-sim-game-2026-11.md`.
- Ids: game id is a uuid (malformed -> 404); player ids are the strings in the
  player rows; team ids are `"1".."12"`.

### Extra `reason` codes (games)
| reason | meaning |
| --- | --- |
| `premium_required` | Free caller past their one free season, or asking for dynasty / a current-point start (a 2nd game: `game_limit_reached`) |
| `game_limit_reached` | 1 game (Free) / 3 games (Pro); body has `max_games` |
| `players_unavailable` | the player pool could not be built |
| `wrong_phase` | e.g. draft call after the draft, lineup call during the draft; body has `phase` |
| `not_your_turn` | `draft/pick` while an AI team is on the clock (cannot normally happen; picks auto-resolve) |
| `player_taken` | player already drafted / rostered |
| `roster_over_limit` | `advance` / `start-season` over the limit in a save without `limit_v`; body has `cuts_needed` |
| `roster_full` | adding a player (claim without a drop, trade that grows the roster, IR/taxi activation) while at or over the limit; body has `over_by` |
| `trade_deadline_passed` / `trades_closed` | after week 10 / in the playoffs |
| `duplicate_offer` | the same package to the same team already tried this week |
| `partner_trade_limit` | that AI team hit its season trade cap |
| `offer_invalid` | inbox offer no longer valid (players moved, expired) |
| `week_mismatch` | `advance` body `week` is ahead of the game |
| `not_complete` | `GET result` before the season ended |

## Endpoints

### `GET /v1/sim/games/{id}/home`
Read-only dashboard for the Home tab (in-season and playoffs; `wrong_phase` during the draft and after the season).
Keys: `matchup` (opponent with record/persona, `you_projection`, `opp_projection`, `win_prob`, slot-by-slot `rows`
`{slot, you, opp}` with out/bye players flagged via `status`), `checklist` (set lineup, cuts, waivers, byes, offers; each
with `done`, `severity`, `target` tab), `inbox` (count + up to 3 offers), `waiver_suggestions` (free agents that fix a
hole or upgrade a starter, each with `gain_now`, `gain_ros`, `reasons`, optional `drop`/`covers`), `bye_alerts`
(starters on bye in the next 3 weeks with `covered_by` bench cover or free-agent `replacements`), `injuries`,
`hot_cold` (`hot`, `cold`, `wire`), `standings` (rows, cut line `margin`) and `league` (`recent` moves + a
`spotlight` trade). Everything is derived from the frozen snapshot and state; nothing is written.

**The lineup that is shown is the lineup that is played** (`game_lineup_plan.planned_lineup`). When the game sets your lineup itself
(Auto-manage on and not set by hand this week) the matchup rows, `you_projection`, `win_prob`, the lineup checklist item and
warnings, `GET /lineup` (`slots`, `projected_total`, `warnings`), `this_week.your_projection` and your `teams/{id}` lineup are built
on the week's best lineup, the same one the engine sets when you press Next, not on last week's lineup. A lineup you set by hand stays as
set, with the autosub swaps it will get. An AI opponent's is the lineup its manager is about to set.

### `GET /v1/sim/games/{id}/teams/{team_id}`
Scouting view of any team (yours included): `players` (unchanged), plus `team` (record, persona, power rank),
`lineup` and `projected_total` (an AI team's is the lineup its manager will start), `positions` (league rank and
`strength`/`ok`/`need` level per position), `strengths`, `needs`, `injuries`, `recent` moves, `next_game`, `trade.open`.

### `GET /v1/sim/games/options`
Works for Free callers (no `premium_required`). Setup form + limits. **Quick
start** is every `default` below (12 teams, half-PPR, standard lineup, redraft);
the client hides the rest behind a collapsed "Advanced options".
```json
{"ok": true, "reason": "", "is_premium": false, "upsell": null, "preview": {"weeks_left": 3, "paywall_week": 4, "paywalled": false},
 "engine_version": "game-1.1.0", "max_games": 1,
 "options": {"mode": {"values": ["redraft"], "default": "redraft", "modes": [{"id": "redraft", "label": "Redraft", "available": true}, {"id": "dynasty", "label": "Dynasty", "available": false}]},
             "teams": {"values": [8, 10, 12, 14], "default": 12},
             "scoring": {"values": ["ppr", "half", "std"], "default": "half"},
             "te_premium": {"values": [0.0, 0.5, 1.0], "default": 0.0},
             "superflex": {"default": false}, "flex_type": {"values": ["flex", "rb_wr"], "default": "flex", "slots": {"flex": "FLEX", "rb_wr": "WRRB_FLEX"}}, "include_k": {"default": true}, "include_def": {"default": false}, "tiebreaker": {"values": ["points_for", "head_to_head"], "default": "points_for"},
             "bench": {"min": 4, "max": 10, "default": 8},
             "difficulty": {"values": ["easy", "normal", "hard"], "default": "normal"},
             "user_slot": {"min": 1, "max": 14, "default": null},
             "auto_lineup": {"default": false}},
 "layout": {"base_slots": ["QB","RB","RB","WR","WR","TE","FLEX"], "draft_spare_spots": 2},
 "start_modes": [{"id": "fresh", "available": true}, {"id": "league", "available": true},
                 {"id": "season_start", "available": false, "reason": "no_roster_history"}],
 "season": {"regular_weeks": 14, "playoff_weeks": 3, "playoff_teams": 6, "trade_deadline_week": 10,
            "roster_limit": 16, "draft_rounds": 14, "slots": ["QB","RB","RB","WR","WR","TE","FLEX","K"]},
 "personas": [{"id": "contender", "label": "...", "blurb": "..."}]}
```
Lineup, roster size and draft rounds are **derived** from the toggles (the
client mirrors `derive_layout`): starters = QB, 2 RB, 2 WR, TE, FLEX, plus
SUPER_FLEX / K / DEF when on; roster = starters + `bench`; draft rounds =
roster - 2 (the spots left for the wire). League sizes are even so every team
plays every week. Settings are stored inside the existing `sim_games.settings`
and `snapshot` JSON, so there is no SQL migration for them.

### `POST /v1/sim/games`
Body (all optional): `{"teams": 12, "scoring": "half", "te_premium": 0, "superflex": false, "flex_type": "flex", "include_k": true,
"include_def": false, "tiebreaker": "points_for", "bench": 8, "mode": "redraft", "difficulty": "normal", "user_slot": null, "auto_lineup": false,
"team_name": "My Team"}`.
Builds the frozen pool (projected in this league's scoring, TE premium included), the AI
teams (names + personas), the schedule, byes, and runs AI picks until the user's
first turn. `user_slot` null = random (seeded). Returns `{"game": game, "draft": draft}`
(see below). 422 on bad options (odd league size, unknown mode, `dynasty` while unavailable, ...).

**Start from one of my leagues**: `{"start": "league", "league_id": "...", "roster_id": "" , "difficulty": "normal",
"auto_lineup": false, "team_name": ""}`. Reads (read-only, through `RealSimInputs.league_import`) the league's size,
lineup, bench, scoring (full `scoring_settings`) and playoff field plus every team's current roster, freezes them into a
new 14-week season starting in week 1 (no draft): returns `{"game": game}` with `status: "in_season"`. Everything
else in the body (teams, scoring, ...) is ignored: the league decides. `roster_id` is only needed when the Sleeper
username cannot identify the team. Extra `reason` codes: `team_not_found`, `league_unavailable`,
`league_platform_unsupported` (ESPN/Fleaflicker/MFL ids), `league_size_unsupported` (odd or outside 4-16 teams), `league_lineup_unsupported`, `league_scoring_unavailable`,
`def_unavailable` / `k_unavailable` (the league plays one but the pool has none). Rostered players the pool cannot
project (IDP, retired, unmatched) are dropped from their team and counted in the game's notes. IR counts as
roster, taxi does not, and `roster_limit` is raised to the largest roster so nothing has to be cut.

**Start from: preseason or the current point in the season** (`start_point`, league starts only; options key
`options.start_point = {"values": ["preseason", "current"], "default": "preseason"}`). `"preseason"` (default, the
behaviour above, never serialized) plays a new 14-week season from week 1. `"current"` sends
`league_import(..., current=True)` and opens the game at the real league's current week `N` (`settings.start_week = N`,
`game.week = N`, `status: "in_season"`):

- **From the league (Sleeper, read-only):** `settings.leg` is the current week; the regular-season length
  (`playoff_week_start - 1`) and `trade_deadline` replace the 14 / 10 defaults; the played weeks 1..N-1 come from the league's own
  matchup history (every game's score, and each player's points: they seed the players' game logs and form); the standings are
  the league's own `wins/losses/ties/fpts/fpts_against` (not the sum of the weeks: commissioner edits, forfeits and medians
  stay as they are), with head-to-head records and streaks derived from the played weeks; the pairings for every week are the
  real ones; each team's lineup is its real `starters` laid onto the game's slots; rosters, IR and taxi are the current
  ones. Everything is frozen into the snapshot (`mid_start`) and the opening events, so the save replays without Sleeper.
- **Then the sim engine** plays weeks N..end exactly like any other game (waivers worst-record-first off the real
  standings, AI trades until the real deadline, injuries from the pool's current statuses, byes from the NFL schedule), with
  playoffs and later dynasty seasons following normally. Played weeks have a minimal recap (opponent, scores, result; no
  box score) so `POST /advance {"week": w}` for `w < N` replays it, and a week with no recap answers `week_mismatch`.
- **Falls back to the preseason** (a normal week-1 game, note `start_fell_back_to_preseason:<reason>`) when the league is
  not in its regular season: `offseason` (status not `in_season`: pre-draft, drafting, complete), `playoffs` (current week
  past the regular season) or `season_not_started` (week 1: nothing to pick up). Clients tell the user (`simStartNotice`).
- **Notes** (in `game.notes`): `trade_deadline_passed` (real deadline before week N: trades are closed from the first
  week), `schedule_estimated_weeks:<w,..>` (a future week Sleeper did not return as one game per team keeps a generated
  pairing), `played_weeks_unavailable:<w,..>` (a played week Sleeper did not return: absent from results, the league's own
  record still applies), `records_unavailable` (no league records: the standings are summed from the played weeks),
  `lineups_auto_set:<n>` (a real lineup that does not fit the game's slots, or is incomplete, is auto-set for that team).
- **Free accounts** cannot start from the league's current point at all (a Pro feature): it answers `premium_required`
  before any league data is read.
- **Approximations:** bye-week players and in-progress games of week N are not read (week N is simulated whole);
  waiver priority/FAAB balances and pending claims are not read (priority follows the standings, claims start empty);
  IDP and median-game scoring are not modeled (the league's record still counts them); the playoff bracket is the
  game's seeded bracket, not the league's custom format; per-player box-score stats of played weeks are not stored (only
  points); a roster over the limit stays over (`limit_v` soft limit: it only blocks adding players).
- **Versioning:** `settings.start_week` and `snapshot.mid_start` are serialized only when the game started mid-season. Every
  other save (including league imports from the preseason) serializes, fingerprints and replays byte-identically; this is
  pinned by `tests/test_sim_midseason_start.py` (digests pinned from `origin/main`) and the existing golden digests.
  Engine events: `league_midseason` (played weeks and standings), `lineup_set` x teams, `midseason_start` (closes the start
  and opens the week; counts as the "draft recap" event for grading).

**"Start of this season" rosters** (`start_modes[].id == "season_start"`) are reported unavailable
(`no_roster_history`): we store no per-week roster snapshots, so there is nothing to start from.

Team defenses (`DEF-<NFL team>`) are estimated from points allowed in the cached nflverse schedule
(`def_estimated_from_points_allowed` in the notes); there is no real DEF projection source. K and DEF are
singletons: drafted in the last 3 rounds, never traded.

### `GET /v1/sim/games` / `GET /v1/sim/games/{id}`
`{"games": [game_lite], "max_games": n}` / `{"game": game}`. `game_lite` is the
cheap list row: `{id, seed, engine_version, scoring_model, settings, status,
current_week, difficulty, grade_letter, event_count, created_at, updated_at}`
(no standings/roster; open one to get the full `game`).
```jsonc
game = {
  "id": "uuid", "status": "drafting|in_season|playoffs|complete", "week": 4,   // week to be played next (0 while drafting)
  "phase": "draft|regular_season|playoffs|complete", "round": null,             // playoff round of `week` when in playoffs
  "seed": 123, "engine_version": "game-1.0.0", "scoring_model": "...",
  "settings": {teams, scoring, difficulty, regular_weeks, playoff_teams, playoff_weeks, trade_deadline_week, roster_limit, rounds, slots, user_slot, auto_lineup},
  "you": {"team_id": "3", "name": "...", "wins": 2, "losses": 1, "ties": 0, "pf": 301.2, "pa": 280.4, "rank": 4, "seed": null},
  "this_week": {"week": 4, "opponent": {"team_id": "7", "name": "...", "persona_id": "passive"}, "bye": false,
                "your_projection": 121.4, "opponent_projection": 117.9} | null,
  "pending": {"claims": 1, "inbox": 2, "lineup_warnings": 1, "roster_size": 15, "roster_limit": 16, "cuts_needed": 0},
  "can_trade": true, "trade_deadline_week": 10, "grade_letter": null,
  "created_at": "...", "updated_at": "..."
}
```

### Draft
`GET /v1/sim/games/{id}/draft?page=1&page_size=40&pos=&q=` ->
```jsonc
{"draft": {"status": "in_progress|complete", "pick_no": 14, "round": 2, "total_picks": 168,
           "on_the_clock": {"team_id": "3", "name": "...", "is_you": true},
           "your_pick_numbers": [3, 22, ...], "picks_until_you": 0,
           "order": [{"pick_no": 1, "round": 1, "team_id": "5"}, ...],
           "picks": [{"pick_no": 1, "round": 1, "team_id": "5", "player": {player}, "adp": 3.0, "value_over_adp": 2.0, "auto": false}],
           "queue": ["pid"], "your_roster": [player], "teams": [{"team_id","name","persona_id","is_you"}]},
 "available": {"items": [player], "total": 520, "page": 1, "page_size": 40},
 "hint": {"player": player, "why": "Best available at your RB need, by ADP"} | null}  // hint_v 0 saves: "Best available for your need: RB"
```
`POST .../draft/pick` `{"player_id": "..."}` -> `{"picks": [pick, ...] /* yours + every AI pick until your next turn */, "draft": {...same as above without order/picks lists}, "completed": false, "recap": null}`.
When the last pick lands `completed: true`, the game moves to week 1 and
`recap` is `{"picks_value": [...], "teams": [{"team_id","name","grade","starter_projection","best_pick","worst_pick"}], "your_team": {...}}`.
`POST .../draft/auto` (`{}`): auto-picks for you (your queue first, else best
value + need) until the draft ends; same response as the last pick.
`PUT .../draft/queue` `{"player_ids": ["..."]}` (<= 30): saves your queue; used by
auto-pick. (Extra endpoint; not in the design doc table.)
Wrong phase -> `reason: "wrong_phase"`. Both calls also return `game` (the full game object). Retrying a pick that
already landed answers `reason: "player_taken"`; reload the draft.

### Players
`GET .../players?q=&pos=&status=&team=&sort=&page=&page_size=` -> `{"items": [player], "total", "page", "page_size"}`.
`pos`: QB|RB|WR|TE|K. `status`: `available` (free agents), `rostered`, `mine`,
`injured`, `bye`. `team`: roster owner team id. `sort`: `projection` (default),
`overall` (the shown grade, a coarse band, then projection), `adp`, `age`, `name`, `last_week`, `season`. `value` is accepted for old clients and
means the same as `overall`: NO sort order is the model's hidden rating (see "Letter grades" below).
```jsonc
player = {"id": "9509", "name": "...", "pos": "RB", "team": "ATL" /* NFL */, "age": 24.0,
          "adp": 3.0, "grade": "A", "grade_range": null /* ["B","A-"] when scouts are unsure */, "grade_uncertain": false, "projection": 17.4, "floor": 9.1, "ceiling": 27.7,
          "status": "healthy|out|bye", "out_weeks": 0, "bye_week": 9,
          "owner": {"type": "you|ai|free_agent", "team_id": "3", "name": "..."},
          "last_week": 12.4, "season_points": 51.0, "games": 3, "ppg": 17.0}
```
`projection` is this week's expected points (0 on bye / while out), blended with
his results so far this season. Games on `player-model-3` or later instead show the
role-resolved expected points for the **next game he can play** (an injured starter shows
his number for the week he returns) and add `"role": {"kind": "starter|fill_in|backup|bench|out",
"label": "Starting while X is out" | "Filling in for X" | "Backup" | null, "covering", "covering_name",
"if_starts": 13.5, "week": 4}`: one fill-in per injured starter, other backups near baseline
(`docs/fantasy-sim-player-model.md` section 1c). Older saves omit `role`.
`GET .../teams/{team_id}` -> `{"team_id", "players": [player]}` (any team's roster with projections; you need it to build offers; extra endpoint).
`GET .../players/{pid}` -> `{"player": player, "weeks": [{"week": 4, "projection": 17.4, "floor", "ceiling", "bye": false, "out": false}], "history": [{"week": 1, "points": 18.2, "stats": {...}|null}], "news": [{"week": 3, "text": "..."}]}`. Unknown pid -> 404.

### Lineup
`GET .../lineup` ->
```jsonc
{"week": 4, "slots": [{"slot": "QB", "player": player|null}, ...],   // in slot order
 "bench": [player], "projected_total": 121.4,
 "warnings": [{"code": "bye|out|empty_slot", "slot": "RB", "player_id": "..."}],
 "roster_size": 15, "roster_limit": 16, "opponent": {...}|null, "locked": false}
```
`PUT .../lineup` `{"slots": [{"slot": "QB", "player_id": "..."|null}, ...]}` (exactly the league's slots, in order; 422 if a player is not on your roster, wrong position for the slot, or duplicated). Bye/injured starters are allowed (they score 0; shown as warnings). Returns the same as GET.
`POST .../lineup/auto` -> best projected legal lineup (bye/out excluded), same body.

`PUT .../auto-manage` `{on: bool}` -> the "Auto-manage my lineup" switch (an `auto_manage_set` event; the lineup response and the game carry `auto_manage` and `lineup_edited`). New games default to on (`auto_lineup` true at create; saved games keep their stored setting). When on, each week's play sets the best healthy lineup unless the user set that week's lineup by hand. It only changes the Sim game, never a real league.
Lineups persist week to week; a player who leaves the roster empties his slot.

### Waivers and cuts
`POST .../waivers` `{"add": "pid", "drop": "pid"|null, "start_slot": "RB"|null}` queues a claim (422 if `add` is not a free agent or `drop` is not yours; `drop` may be omitted when there is roster room at resolution). `start_slot` puts him in that lineup slot if the claim wins. Returns `{"claim_id", "claim": {id, add: player, drop: player|null, start_slot}, "claims": [pending claims]}`. `DELETE .../waivers/{claim_id}` cancels one (extra endpoint) and returns `{"claims": [...]}`.
At Advance each claim becomes `ok: true` or `ok: false` with `reason` `taken | drop_not_owned | roster_full` in the recap.
A starter you cut/drop/trade leaves his slot empty; at Advance empty slots are auto-filled with the best healthy bench
player of the right position (listed in the recap's `auto_filled_slots`), else they score 0.
`POST .../cut` `{"player_id": "pid"}` cuts immediately -> `{"roster": [player]}`.

### Trades
`POST .../trades/preview` and `POST .../trades`, body `{"partner": "7", "give": ["pid"], "get": ["pid"]}` (1-3 players per side, no kickers).
```jsonc
{"verdict": {"decision": "accept|counter|decline",
             "reason_code": "fits_need|wants_more_value|needs_position|fair_floor|roster_fit|...",
             "reason": "Needs a RB", "chips": ["needs RB"],
             "counter_note": "They want a TE: asking for Dalton Kincaid (TE).", "counter_delta": {"user_net_change": -1 /* direction only: -1 | 0 | 1 */, "asked": ["pid"], "removed": [], "your_roster_after": 17, "their_roster_after": 18, "roster_limit": 18}, "counter": {"give": [player], "get": [player]} | null},   // set when decision = counter
 "executed": false, "trade": null}
```
`verdict.your_lineup` = `{"change": -6.1}` is what the offer does to YOUR weekly lineup projection (points a week, + better, - worse; your side only,
taken on the roster you had when you sent it) and `verdict.counter_lineup` the same for their counter (null without one). Never a trade value of theirs.
`preview` never changes anything. `trades` returns the same verdict (identical to
the preview: the decision is deterministic from the seed) and, on `accept`,
executes immediately: `executed: true`, `trade: {...}`, plus `roster` and updated
`pending`. A `counter` is a package the AI will accept: send it with `POST
.../trades` to take it. Anti-exploit: AI never takes a loss beyond its persona's
tolerance, repeated identical offers are blocked in a week, per-team season
trade caps, kickers are not tradable. After a roster-size breach you must cut
before advancing.

### Inbox
`GET .../inbox` -> `{"items": [{"id", "type": "trade_offer", "from": {"team_id","name","persona_id"}, "you_give": [player], "you_get": [player], "message": "...", "expires_week": 4}]}`.
AI managers send at most 1 offer each and 3 league-wide per week; unanswered
offers expire on Advance. `POST .../inbox/{item}/respond` `{"action": "accept"|"decline"}` -> `{"ok", "executed": bool, "items": [...]}`; a stale offer answers `reason: "offer_invalid"`.

### Advance and revert
`POST .../advance` (body optional `{"week": 4}`; clients should always send the week they are advancing so a double tap
cannot play two weeks). Validates (roster size), resolves
the week (AI moves, lineups, waivers, scoring, injuries), writes the checkpoint,
returns:
```jsonc
{"recap": {"week": 4, "kind": "regular|playoff", "round": null,
           "your_game": {"opponent_id", "opponent_name", "your_pts", "opp_pts", "result": "win|loss|tie|bye",
                         "starters": [{"slot", "player", "pts", "stats": {...}|null, "flag": "bye|out|null"}],
                         "bench": [...], "optimal_pts": 131.2, "efficiency": 0.93},
           "scores": [{"home", "away", "home_pts", "away_pts", "winner": null|"id"}],
           "standings": [{"rank", "team_id", "name", "wins", "losses", "ties", "pf", "pa", "seed", "playoff_status",
                          "rank_prev": 4|null, "rank_delta": 2|null /* regular season only: spots moved up (+) or down (-) since last week;
                          null at week 1 / real-league weeks; derived from the stored previous week for saves from before the field */}, ...],
           "waivers": [{"team_id","name","add":player,"drop":player|null,"ok": true,"reason": ""}],
           "transactions": [...AI trades/drops this week], "injuries": [{"player", "weeks", "team_id", "is_yours"}],
           "mvp": {...}, "bust": {...} /* player briefs carry grade / grade_range / grade_uncertain (letter or null) */, "playoffs": null | {"seeds": [...], "bracket": [...]},
           "season_complete": false, "champion": null, "next_week": 5},
 "also_played": [recap, ...],   // playoff weeks played in the same call once you are out of the bracket
 "replayed": false,             // true when `week` was already played (stored recap returned, nothing written)
 "game": game}
```
Idempotent per `(game, week)`: `week` lower than the game's current week returns
that week's stored recap without advancing; higher -> `reason: "week_mismatch"`.
Playoffs: each advance plays one round; once you are eliminated (or missed) the
remaining rounds are played in the same call and the game completes.
`POST .../revert-week` drops this week's pending decisions (lineup edits, claims,
cuts, trades done and offers answered since the last Advance) back to the start
of the week. No undo across an Advance. -> `{"game": game, "reverted": n}`.

### League and result
`GET .../league` -> `{"standings": [{"rank","team_id","name","owner","is_you","persona_id","wins","losses","ties","pf","pa","streak","seed","playoff_status": "in|out|clinched|..."}], "schedule": [{"week", "kind", "games": [{"home","away","home_pts": null|n,"away_pts": null|n,"winner"}]}], "transactions": [...last 60], "teams": [{"team_id","name","owner","persona": {"id","label","blurb"},"is_you","power_rank","avg_age"}], "playoffs": null | {"seeds": [...], "rounds": [...], "champion": null}}`.
`GET .../result` (when complete; else `reason: "not_complete"`) -> `{"result": {"champion", "final_standings": [...with playoff_result], "grade": {"letter","score","grade_points","components","summary"}, "decisions_that_mattered": [...], "draft": {"grade","picks_value"...}, "user": {...}}}`. Computed once at the end (no replays) and stored. `result.review` (Season in Review, `modules/sim/game_review.py`, pure and read-only, no replays; results stored before it existed are backfilled on read) carries `awards` (best/worst trade, best waiver pickup, best/worst draft pick, boom, bust, injury cost, each `{key,kind,tone,label,headline,players,delta,detail,outcome}`), `season_stats`, `injuries`, `leaders` (`league` by position, `yours` by stat), `games` (closest yours/league), `rank_journey`, `champion_path`, `your_path`. Every key is optional for clients; decisions also carry `players`.
`DELETE .../{id}` deletes the game and its events/checkpoints.

### `GET /v1/sim/preview/players` (signed-out)
No auth, no Pro check, no state. `?q=&pos=&sort=&page=&page_size=&scoring=ppr` ->
`{"ok": true, "reason": "", "players": [player-lite], "total", "page", "page_size", "scoring"}` with projection, value, age, NFL team, bye. Cached pool; a plain 404 when the flag is off. `ids=a,b` (at most 60) returns only those players, so a page can name a saved list.

## GM game: decisions, internals and ops

Owner decisions this backend implements: 14-week regular season plus a real
playoff bracket; real rules everywhere (slots, bench, byes, waivers, trades,
standings, tiebreakers, seeding); standalone (no Sleeper league, whole NFL pool);
solo against AI teams; 12-team snake startup draft; Pro with a free preview
(draft + weeks 1-3, paywall from week 4, upgrade resumes the same save);
risk-free (nothing real is ever touched) and instant (trades and cuts resolve
immediately, a week advances in well under a second).

Where this differs from or settles the design doc:
- 14 draft rounds, 16-man rosters (so two free spots for waivers), 8 starter slots
  (no DEF/IDP), kickers drafted only in the last three rounds.
- Playoffs: 6 of 12 (4 of 8) with a fixed bracket (no reseed), seeds 1-2 bye.
  Week 17 is the final. No consolation bracket.
- Waiver priority is the standings (worst first) in solo and ranked play; a friend league can pick another rule ("Waiver rules" below). User claims and AI
  claims share it. A claim may start the player (`start_slot`).
- Trade acceptance is `value gain + lineup need + persona noise > threshold`
  (convex value, the same idea as the season engine), then a fair-floor check
  so an AI never takes a lopsided loss. Noise is keyed by (seed, week, team),
  never by the offer, so preview == send and re-asking changes nothing.
- AI lineups are optimal by projection (bye/injured out); passive managers
  sometimes carry last week's lineup over. Difficulty only moves AI parameters
  (trade tolerance, waiver activity, lineup lag); the user's dice are identical.
- Projections update during the season: a player's rest-of-season mean blends
  his frozen projection with his actual results (5 games of prior weight), for
  the AI and for the `projection` field alike. The hidden season profile (true
  talent) never leaves the engine.

Internals worth knowing:
- State is a pure fold of `sim_events` (`modules/sim/game_state.py`); resume =
  latest checkpoint + later events, replay = all events; both are tested to be
  byte-identical, including through JSON storage. A week's outcome is a function
  of `(seed, week, state)`; every draw is keyed by `(seed, week, stream, player or
  team)`, so the whole-league `replay_game` (user commands only; used by the tests to prove the log is complete)
  shares every unaffected die. "Decisions that mattered" no longer replay anything.
- Writes are one insert of the whole command's events; `(game_id, seq)` is the
  primary key, so a racing writer gets HTTP 409 `conflict` and nothing is lost.
- `GET result` computes the grade and the decisions that mattered once (a pass over the event log,
  well under a second; it used to replay the season once per move, 6 to 21 s each) under the sim's compute pool
  and stores them in `sim_games.result`.
- Weekly scoring goes through `modules/sim/game_scoring.py`. `player_model`
  (`draw_season_profile` / `draw_week_points`) is used when `modules/sim/player_model.py`
  exists, else a labelled mean/sd fallback. The model id is stored per game
  (`scoring_model`), so swapping models never changes an existing save. Every model a save can
  name is registered in `_MODEL_MODULES` (`game_scoring.py`): `player_model_v1.py` to
  `player_model_v10.py` are frozen copies (their file hashes and the state digests of a played
  game are pinned in `tests/test_sim_game_model_versions.py`), and `player_model.py` is the
  newest, **`player-model-11`**, the model every fresh game gets (`default_model()`, with the rule
  flags of `game_types.new_game_flags()`). player-model-11 (see
  `docs/audits/2027-01-sim-realism-package-3.md`): a quarterback's weekly points follow each of
  his five pass catchers (third receiver included), running backs below the top 24 of the
  projections change jobs like depth backs (more breakouts), the back behind a hurt lead back
  inherits a little more. Saved games, running leagues and stored Daily days keep the model id
  they were created with and replay to the same digest; real NFL leagues do not use a player model.

Ops: apply `docs/supabase_sim_game.sql` by hand (idempotent); `select
public.sim_prune_old_games();` deletes games idle 90 days (manual). Flag off
(`SIM_ENABLED` unset) keeps every `/v1/sim/*` path a plain 404.

Event log reference (type: actor): `draft_pick` (user|team), `draft_queue`,
`draft_complete`, `lineup_set` (user|team|engine), `waiver_claim`, `waiver_cancel`,
`waiver_result`, `cut` (user) / `drop` (team), `trade` (user|engine),
`trade_reject`, `trade_counter`, `inbox_offer` (engine), `inbox_response`,
`advance` (user marker), `week_scored`, `injury`, `playoff_seeded`,
`season_complete`, `week_advanced` (carries the recap; closes a week).

## Dynasty mode and IR / taxi squads (game engine 1.2.0)

Everything here is additive: a game made before it (rules < dynasty, no `reserve_v`)
loads, replays and plays exactly as before. No SQL is needed: the new state lives in the
`settings` and `snapshot` JSON columns and in new event types; the `status` column only ever
holds its four existing values (the offseason is stored as `in_season`, the real status is
computed from the event log and returned in `game.status`).

### Setup

`POST /v1/sim/games` accepts `mode: "dynasty"` (it is listed as available in
`GET /games/options`) plus `seasons` (3, 4 or 5; default 5, the initial cap), `rookie_rounds`
(2-5; default 4), `start_year`, and for every mode `ir_slots` (0-4; default 2),
`taxi_slots` (0-8; default 0 in redraft, 4 in dynasty) and `taxi_years` (1-4; default 2:
rookies and second-years). A league import (`start: "league"`) with `mode: "dynasty"` carries the
league's rosters, its real reserve (IR) and taxi squads, the real traded-pick ownership for the next
three rookie drafts, its draft length, scoring, and runs as dynasty; without a mode it is the redraft
import as before, but the real reserve/taxi squads are now kept apart from the active roster.

### Picks as assets

Pick ids are `pick:<year>:<round>:<original team id>`. They can appear in the `give`/`get` lists of
`POST /trades/preview`, `POST /trades`, in inbox offers and in counters; a trade side holds up to 4 assets
in dynasty. `GET /games/{id}/picks` lists every team's picks with value and an early/mid/late slot hint.
A pick row is shaped like a player row with `kind: "pick"`. AI managers value picks by stance
(rebuilders pay up, contenders sell) and the usual veto/fair-floor checks apply.

### Offseason

After the season's last playoff week a dynasty game with seasons left enters `status: "offseason"`:
players are aged one year (position age curves calibrated on the player-model panel;
`python -m modules.sim.calibration.age_curve`), some retire, the incoming rookie class exists.
`GET /games/{id}/offseason` returns the stage (`review` -> `rookie_draft` -> `cutdown`), last season's
archive, retirees, the aging report for your roster, the draft board and the roster check.
`POST /offseason/rookie-draft/start`, `/rookie-draft/pick {player_id}`, `/rookie-draft/auto` and
`POST /offseason/start-season` (refused with `roster_over_limit` until you cut, only in saves without `limit_v`). Trades and cuts are open
in the offseason (not for the current year's picks once the draft is under way). The last season ends in
`status: "complete"`; `GET /games/{id}/dynasty` (and `/result`) return the summary: titles, finish by year.

### IR and taxi

`POST /games/{id}/roster/move {player_id, to: "roster"|"ir"|"taxi"}`. IR takes an injured (out) active
player while a slot is open; the taxi squad takes eligible (rookie / low-experience) players; activating or
promoting is always allowed (hurt or not). On a full roster add `make_room` (an active player id) and `make_room_to`
(`cut` default, `ir`, `taxi`): both happen in the one call, and without `make_room` the call answers `roster_full`. IR and taxi players do not score and do not count toward the
roster limit; they can be traded and cut. `lineup` and `teams/{id}` return `ir[]`, `taxi[]` and a `reserves` block.
Reasons: `ir_full`, `ir_ineligible`, `taxi_full`, `taxi_ineligible`, `roster_full`, `reserves_unavailable`.

## Player detail additions (sheet consistency, rookie scouting)

`GET /v1/sim/games/{id}/players/{pid}` now also returns: `ros` (`mean`, `floor`, `ceiling`, `weeks_left`, `playable_weeks`,
`bye_week`, `out_weeks`), `projection_flat` (every playable week carries the same projection: clients show one
"Rest of season" line, never a week-by-week list), `player.grade` / `grade_range` / `grade_uncertain` and `player.attributes` (see "Letter grades"), and for generated rookies
`scouting` (see `docs/fantasy-sim-player-model.md` section 8).

## League rosters (who has who)

`GET /v1/sim/games/{id}/league/rosters` returns every team's roster in ONE request (the League tab's Teams and Players views
and the Trade tab's partner list read it; no per-team fan-out): `{teams: [{team_id, name, owner, is_you, persona, record,
power_rank, avg_age, roster_size, positions[], strengths[], needs[], surplus[], top_assets[3], players[]}], week}`. `players` is
everyone the team holds (roster, IR, taxi; `squad` says which) in the usual player-row shape, best value first. `surplus` is
positions with two or more players beyond the starters, never a position of need. Wrong phase during the draft
(`reason: "wrong_phase"`). `GET /teams/{id}` now also returns `ir` and `taxi`.

## History (derived from the event log)

`GET /v1/sim/games/{id}/players/{pid}/history` and `GET /v1/sim/games/{id}/teams/{team_id}/history` fold the stored events
(`modules/sim/game_history.py`; pure, replay-safe, nothing stored, no model change). The game keeps no wall clock, so a "date" is
`{season, year, week}`. Player: `origin` (drafted: round, overall pick, team, auto, `draft` = league | rookie, `class_year`, `via` =
original pick owner; or `started` for an imported league), `entries` oldest first (claimed, dropped, cut, traded with both sides'
assets, retired), `seasons` (games / points / ppg per season and per team held), `current_team`. Team: opening-draft class, rookie
drafts by year, record by season (+ `champion`), `moves` newest first (trades, claims, cuts). Fetched when the History tab opens,
not part of player detail, so detail stays small; the capped `state.transactions` list is not used.


## Trade counters (invariants)

A `counter` verdict (`modules/sim/game_ai.py`, `TradeDesk.build_counter`) changes exactly one asset of the offer (asks
for one more of yours, or leaves one of theirs out) and always carries `counter_note` (what they want and why, e.g.
"They want a TE: asking for X (TE).") and `counter_delta` (your net trade value before/after, both roster sizes after).
Rules, pinned by `tests/test_sim_trade_counters.py`:

- The stated reason matches what the counter did. `needs_position` is only claimed when the offer failed because of
  lineup need (value alone would pass) and then the counter asks for that position; if it cannot, the reason is the
  value shortfall it really was.
- Roster-legal for both sides: a counter never takes either team over the roster limit (or fuller than it is now), so
  there are no 4-for-1 roster dumps the AI would have to cut down.
- The AI accepts its own counter; valuation of OUT/IR players is the same `worth()` on both sides.
- Accept/decline of the offer itself is unchanged, and counters are never re-derived on replay (events record the
  outcome), so no engine-version gate is needed.

## Sim to... (several weeks in one request)

`GET /v1/sim/games/{id}/sim-to/options` lists the milestones that make sense now (`weeks` 1 / 4, `trade_deadline`,
`playoffs_start`, `season_end`). `POST /v1/sim/games/{id}/sim-to` `{target, weeks?, auto_set?, force_first?, stops?}` plays weeks in ONE request
(`modules/sim/game_simto.py`; `target` must be one of the listed milestones and `weeks` 1-30, else 422): it is the same `advance` repeated on one Emitter, so the events, replayed state and digest equal that many
manual Advances (plus a `lineup_set` before each week when `auto_set`, exactly what Auto-set emits). Before each week it stops with
`stopped: {code, week, message, fix}` for: roster over the limit (hard, only in saves without `limit_v`), the free-preview paywall, and the
per-run `stops` toggles (all on when omitted; unknown or non-boolean keys are a 422): `deadline` (`trade_deadline`: the last week trades are
allowed, only mid-run), `injuries` (`starter_injured`: one of your starters got hurt the week before), `starters` (`starter_out` /
`starter_bye` / `empty_slot` that nothing can fix; with `auto_set` the lineup is re-set first), `offers` (`trade_offers`: an offer arrived
during the run, or one expires this week), `roster` (`waiver_issue`: a queued claim that cannot go through). The clients persist the toggles
per device (web localStorage, app AsyncStorage) and default `auto_set` on; the API default is `auto_set` false. `summary` also reads out
`auto_set`, `lineup_changes` (`[{week, slot, out, in}]`), `offers_pending`, `offers_new` and `roster {size, limit, over}`.
`force_first` plays past a soft stop for the first week ("Sim anyway" / "Keep simming"); `force_first` plays past a soft stop for the first week ("Sim anyway"). A 25 s budget pauses with
`time_budget`. Response: `weeks_played`, `stopped`, `from_seq`, `summary` (per-week results, record and rank change, your injuries and claims,
AI trades, standings, champion) and the last week's full `recap`, plus `game`. `POST /v1/sim/games/{id}/undo-sim {from_seq}` takes the run
back (deletes events and later checkpoints from `from_seq`, which must be an `advance` / `lineup_set` event, then replays).

## Realism update (`realism_upgrade`): newer rules for an existing save

A game's settings are frozen at creation and every rule generation is a gate in them (`ai_v`, `hint_v`, `limit_v`, `kd_v`, `world_v`,
`aging_v`, `names_v`, ...), so a save from before a gate keeps playing the old way and replays byte-identically. The Realism update is the one
sanctioned way to move such a save forward. It is **event-sourced** (code: `modules/sim/game_rules.py`):

- `POST /v1/sim/games/{id}/realism-upgrade` (premium rules as every sim action; same `_mutate` path) appends ONE `realism_upgrade` event
  `{flags: {name: target}, bounds: {name: boundary}}` for every registered flag the game is missing, and returns
  `{"upgraded": bool, "flags": [names], "settings": <effective settings>, "rules": <rules block>, "delta": ...}`. Idempotent: a current game appends
  nothing (`upgraded: false`). A finished game (`complete`) answers `reason: "wrong_phase"`.
- The fold records the event in `state.rules` (the game's settings history; one row `{seq, week, season_no, status, view_from, flags, bounds}` per
  update, a pure function of the event and the state it lands on). `state.rules` is left out of the digest while empty, so **a log without the event replays
  and fingerprints exactly as before** (golden digests pinned in `tests/test_sim_realism_update.py`, captured on origin/main before this change).
- Everything that reads a setting afterwards gets the settings in force at that point of the log: `GameSnapshot.view_for(state)` =
  `under(state.rules).season_view(state.view_no)`. With no rules it is the very snapshot the game always used; with rules it is a memoized
  derived snapshot (settings overlaid, same players) so per-snapshot caches never mix two rule sets. `Emitter.snap` is refreshed at the event.
- `GET /games/{id}` carries `settings` (the CURRENT effective settings) and a new `rules` block:
  `{"rules_version": 0, "eligible": bool, "pending": [{flag, value, label, body, boundary, when}], "scheduled": [... + from_view],
  "in_force": {flag: value}, "history": [{seq, week, season_no, flags}], "note": "Past results stay as they were; new rules apply going forward."}`.
  `rules_version` counts updates (0 = the game as created). `eligible` is true while some registered, applicable flag is still off.

### Boundaries (declared per flag in `UPGRADABLE_FLAGS = {name: (target_value, boundary)}`)

| boundary | meaning | flags |
| --- | --- | --- |
| `now` | decisions after the event (trade verdicts, hints, roster-limit checks); nothing already recorded changes | `hint_v`, `limit_v`, `kd_v` (and `econ_v`, see below) |
| `week` | the next simulated week and after (a pending week is always unsimulated, so this is the same instant as `now` for the weekly engine); the dynasty pool generator gets it from the next season built | `world_v` |
| `season` | the next offseason/season boundary: only dynasty seasons *generated* after the event (retirement, aging curves, rookie class and names) | `aging_v`, `names_v` |

`aging_v` / `names_v` apply to multi-season dynasty games only; a redraft game is never offered them. Seasons already built are history: a
season view generated before the event keeps its old settings and pool exactly (`generation_settings` / `decision_settings` in `game_rules.py`), and
`view_from = view_no + 1` at the event (an offseason update therefore waits one more season: that offseason's aging and rookie class are already built).
The boundary is stored in the event, so re-timing a flag in the registry later never changes an old log.

### Undo
`revert-week` deletes the week's pending decisions, an update made this week included; `undo-sim {from_seq}` before the event deletes it too, and the
flags revert with it (the API reloads the state and rebuilds the snapshot from the log). Checkpoints taken before the event stay valid; caches are keyed
by the log version, which the event bumps. The activity feed (`league.transactions`) gets a `type: "rules"` row ("Rules updated: ... Past results stay as
they were.") and the notifications a `rules` item.

### Adding a gate
Add `name: (target, boundary)` to `UPGRADABLE_FLAGS`, a `FLAGS` entry (label, one-sentence body, `dynasty_only`), and read the gate through
`snap.settings` (decisions) or `snap.generation_root(season).settings` (dynasty pool generation). `econ_v` (consensus-anchored economy, branch
`feat/sim-realism-audit-3`) is registered as a TODO in `game_rules.py`: add `"econ_v": (ECON_VERSION, NOW)` once it is on main.

## Trade block (block_v 1+)

Version gate: `settings.block_v` (2 on every new game, 1 on saves made before the block forgot assets, absent on older saves). Without it there is no block anywhere: the endpoints say
`enabled: false`, offers are generated exactly as before, and no `block` key appears on any row, so an old save plays and fingerprints as
it always did (the empty block is also left out of the state digest). The user's block is the `block_set` event
(`{pid, on, looking_for}`) folded into `state.block`; blocked assets that leave the team drop off by themselves (derived from ownership); from `block_v` 2 the fold also removes them from `state.block` (cut, traded, dropped, retired, spent pick), so an asset you get back is not on the block again (block_v 1 saves keep the derived-only behaviour).

- `GET /games/{id}/block` -> `{enabled, mine: [{asset, looking_for, since_week}], league: [{team_id, name, stance, looking_for, needs, items: [{asset, why}]}], max_items, offers_from_block}`.
- `PUT /games/{id}/block {asset_id, on, looking_for?}` puts a player or pick (dynasty) on / off your block (max 8; QB/RB/WR/TE hint; K/DEF cannot be traded).
- AI teams' blocks are a pure function of (state, week, seed): at most 5 teams shop in a week, 3 assets each; contenders sell bench depth and a pick, rebuilders
  vets age 28+, balanced teams a bench piece; `looking_for` is the position the team is shortest at. Never stored, so they replay exactly.
- Offers answer the block: a team first looks for a deal that asks for something blocked (and sends the hinted position when it can), under the same rules as every AI
  offer (roster legality on both sides via `legal_for_counter`, injury / IR valuation, one offer per team, three per week; at most two from the block). The inbox
  item carries `via_block` and a note that only names what the deal really contains.
- Rows carry `block: {by, mine, looking_for, why}` when on a block (players list, `/players/{id}`, `/teams/{id}`, `/league/rosters`); `GET /players?status=block`
  lists everything on any block; each team in `/league/rosters` has `block` (its shelf) next to `needs`.
- Harness: `PYTHONPATH=. python tests/test_sim_block_harness.py [seeds]` (offers per week with and without a block, block share, accepted-and-legal, shelves per week).

## Flex eligibility (`flex_type`)
League setup option (fresh leagues only; a league import keeps its own slots). `"flex"` (default) is the standard RB/WR/TE
FLEX slot. `"rb_wr"` swaps it for a `WRRB_FLEX` slot that only takes RB or WR (no TE). Every eligibility check (lineup
PUT, auto-set, waiver start slot, AI lineups, draft needs, player-list `pos=` filter) reads the slot's position set from
`FLEX_SLOTS` in `modules/sim/types.py`, so the new slot needs no per-site rule. Replay safety: `flex_type` is serialized in
settings ONLY when it is not the default, so every save made before the option (and every default-flex save) has
byte-identical settings and replays to the same digest (pinned by `test_old_save_replays_to_the_same_digest`).

## Kickers and defenses in trades (`kd_v`)
New games (settings `kd_v` 1, serialized only when set) let the user trade K and DEF like any player. Rules: one per roster, so a
trade that would leave either team with two kickers (or two defenses) is refused with reason `singleton_limit` unless that team
gives its own in the same deal. The AI never initiates or counters with a K/DEF (`TradeDesk.tradable` still excludes them), so it
cannot craft a nonsense kicker counter. A save without `kd_v` behaves exactly as before (K/DEF refused: "cannot be traded") and
replays to the same digest.

## NFL-world usage (`world_v`)
New games (settings `world_v` 1, serialized only when set) simulate a usage-conserving NFL: a healthy backup QB behind a playing starter does not
play (his role is `backup`, projection 0.0, no row in the week's scores), RB/WR/TE group totals and scrub upside are bounded, dynasty depth
charts are re-ranked every season and rookies are placed by need. No endpoint or payload changes; a save without `world_v` replays to the same
digest. Details and the audit: `docs/audits/2026-11-sim-injuries-and-usage.md`.

## Season labels, bye/out projections, rookie names

**Season label (`S3 2028`).** One presentation rule for every place the sim names a season: season number, then
its calendar year. `modules/sim/season_label.py` (server) and `simSeasonLabel` / `simSeasonLabelForYear` /
`simSeasonText` in `simGame.ts` (web + app twin) are the only builders. Views carry additive `season_label`
fields next to the existing `season` / `season_no` / `year` numbers (game `dynasty` block, offseason
`season_label` + `last_season_label`, dynasty summary rows, league history, player/team history entries and
rookie classes, pick assets). Stored events keep plain numbers, so old saves replay identically. A progress
count ("3 of 10") may sit beside a label, never replace it. Stored recap pick names (`game_engine._brief`) are
event data and stay year-based.

**Bye / out projections.** Every player row (`player_row`) now carries `projection_note` (`"bye"` / `"out"` /
`null`, in-season only), `projection_week`, and `next_projection` (what he projects for his next game). When the
note is set, `projection` is `0.0`. Clients render "Bye" / "Out" (muted) through `simProjText` instead of a
number. Display only: the engine, the AI and team totals already treated a bye / out player as 0 (`Evaluator.proj`),
so no old save changes. Real FantasyDesk matchup: a player ruled out before kickoff has no projection and adds 0
to the team total (`matchup_win_probability._starter_distribution`), same as a bye.

**Rookie names (`names_v` 1).** New dynasty games carry `names_v: 1` in settings. A rookie's name is a pure
function of `(seed, season, slot)` into a frozen 792 x 1189 first/last grid (`modules/sim/game_names.py`), a
bijection per save: no full name repeats across any number of classes, and a first name comes back only once per
~790 rookies. Names already worn by a veteran in the pool are skipped. Saves without `names_v` keep the original
small tables untouched. The v1 tables are pinned by a sha256 in `tests/test_sim_rookie_names.py`; extend with a
`names_v` 2 table set, never edit v1.


## Letter grades (no numeric rating, ever)

coridian_ (2026-11-14): a numeric OVR, or any rank taken from the model's hidden rating, is a tell ("I just draft the highest value
players and it works"). The sim therefore sends **grades, never the number** (`modules/sim/game_grades.py`, presentation only:
it reads a frozen snapshot, draws no engine randomness and writes no state, so every old save replays identically).

**Removed from every sim response**: `player.value`, `player.overall`, `value_rank`, `pos_value_rank`, `adp_edge` (the EDGE chip is gone
from the clients too), pick `value`, `picks[].total_value`, `dynasty.picks_value`, `retired[].market`, and the trade counter's
`user_net_before` / `user_net_after` (`user_net_change` is now only -1 / 0 / +1). `GET /preview/players` carries no `value`. A test
(`tests/test_sim_grades.py::test_no_sim_api_response_contains_the_raw_rating`) walks the real responses and fails on any of these keys.

**Added to every player row** (picks carry `grade: null`):

| Field | Meaning |
| --- | --- |
| `grade` | `A+ A A- B+ B B- C+ C C- D+ D F` (12 bands) or `null` (a pick, or a position pool under 10 players) |
| `grade_range` | `[low, high]` when scouts are unsure (rookies with low scouting confidence), else `null` |
| `grade_uncertain` | `true` = show a "?" |

**Player detail** (`GET /players/{pid}`) also carries `player.attributes`: `[{key, label, grade, uncertain?}]`, per position
(QB Production / Efficiency / Volume / Consistency / Durability / Prime; RB Workload ...; WR and TE Targets ...; K Scoring / Accuracy /
Role / Durability / Prime; DEF Scoring / Consistency). They are built from observable inputs only (usage shares, projection and its spread,
age curve, injury history) and never from the hidden value, each with its own noise, so they do not add up to the overall. The names say
what the input is (the sim has no route-running or hands data and does not pretend to).

**How a grade is made.** `latent` = the player's value percentile within his position pool. `estimate = latent + sigma * z`, where `z` is
a deterministic normal from `sha256(save seed | player | season | tag)` (NOT the engine's RNG) and `sigma` is 0.08 for an established
player, `0.07 + 0.17 * (1 - scouting confidence)` for a rookie (so a fresh rookie is ~0.19: two to three bands wide). The estimate is bucketed with fixed cuts
(F < 12% ... A+ >= 98.5% of the position). The grade moves each season (new noise), never inside one. A rookie's `grade_range` is
`estimate +/- 0.9 sigma`.

**Sorting.** `sort=overall` (and the legacy `sort=value`) order by the SHOWN grade, then the public projection. The model's own order is
never exposed, not even as a sort (a deliberate departure from "keep a server-side sort by the true number": sorting by it is the leak).
Roster / top-asset lists order the same way.

**Still true, by design**: ADP, the public preseason projection, floor / ceiling and ros_mean are public numbers a real manager sees. The
helpers that used to pick with the engine's own value are public-information only from `settings.hint_v` 1 (next section).

## Public-information helpers (`hint_v` 1+)

A clickable hint that picks by the hidden value is an oracle (about +0.7 wins / +40 PF over the public baseline in the bot study,
`docs/audits/2026-11-sim-hidden-value-oracles.md`). Every new game carries `settings.hint_v: 1` (serialized only when non-zero, so a save
from before it has no key and keeps today's helpers and replays identically; golden digest `OLD_SAVE_DIGEST` in
`tests/test_sim_game_settings.py`, explicit model id `player_model-player-model-5`). With `hint_v` 1:

- **Draft hint, `POST /draft/auto` and the Draft button**: one rule, `game_draft.choose_public`. Your queue first, else the legal candidate
  (same legality as everyone: no early K/DEF, position caps) with the best ADP after three visible adjustments in ADP spots: a position you
  still need is worth up to 8 spots (damped in rounds 1 to 4), a player who shares his bye with two or more same-position players you hold is docked 2 spots each, and the
  shown letter grade breaks ties. `hint.why` says so in plain words: "Best available at your RB need, by ADP", "Best available by ADP",
  "... (shares a bye with your WRs)", "Next on your queue". No value, rank or score field is returned.
- **Rookie auto-pick (`POST /offseason/rookie-draft/auto`)**: best rookie ADP, a thin position worth up to 4 spots, shown grade as tie-break.
- **Trade counters**: the AI still decides with its own private valuation (it is the opponent). Which asset the counter asks for is ranked by
  a public cost (ADP; a pick by its round), never the user-side hidden worth; `counter_delta.user_net_change` stays a direction only.
- **Home trade spotlight** "X is the centerpiece" and the **draft recap team grade** tie-break use the public projection.

A save with `hint_v` 0 keeps the value-for-need hint ("Best available for your need: RB"). Clients show `hint.why` verbatim and pick the Auto-pick
confirmation copy with `simAutoPickConfirmText(settings)` (web + app lib twins).

## Player career in the sim (`GET /players/{id}/history` -> `seasons`)
Each sim season a player has played (regular and playoff games, every season of a dynasty, the current one included) is a row:
`season`, `year`, `season_label` ("S3 2028"), `games`, `points`, `ppg`, `teams` (per-team split), plus `weeks`
(`[{week, points, playoff}]`, the game log), `best_week`, and `pos` / `pos_rank` (his rank among that position's scored players that
season). All of it is folded from the `week_scored` events, so it needs no engine or state change and saves made before it get it too
(pinned by an old-save fixture test). What the engine records per player per game is his fantasy points, not component stats (targets,
yards, ...), which exist only for the user's own recap games; the view therefore shows points / games / average / best week / rank and never
invents components. The Stats tab shows these under the real career (badges "Real" and "Sim"); a generated rookie has sim seasons only.
Not covered: league leaders by past season (the season review ranks the season just finished) and a past season's weekly chart.

## Achievements and milestones (derived at view time, nothing stored)

`modules/sim/game_achievements.py` is the single source of truth. Every badge is **presentation derived from the saved game**
(its event log and the state folded from it), so old saves get them too and nothing is added to `GameState`, the events, the
checkpoints or `GameState.digest()` (golden digests are unchanged). A season's *ledger* (`ledger_from_state`) reads that season's
`history`, `recaps`, `stand`, `playoff`, `points` and rookie log; `fold_ledgers` replays the events through `apply_event` and
snapshots a ledger just before each `season_started`; `evaluate` turns the ordered ledgers into the list; `week_view` slices out
what the weeks just played unlocked plus the milestone banners. The route layer keeps a small per-game cache (finished seasons'
ledgers + the open season's user moves, followed incrementally from the event seq; undo / revert-week drops it), so a view costs
one cold fold per process and only the new events after that.

The additive `achievements` field (older clients ignore it) rides on:
`POST /advance` (also the replayed-week branch) and `POST /sim-to` (`new` + `milestones` for the weeks just played), `GET /home`,
`GET /dynasty`, `GET /result` (both branches; it is **not** stored inside `result`), `GET /teams/{your team}/history`, and
`GET /players/{id}/history` (only the items that name that player). The bell (`GET /notifications`) adds
`kind: "achievement"` items (icon `trophy`, `target.screen: "achievements"`, stable ids) for unlocks of the season in progress,
dated to the week boundary that reached them.

```
achievements: {
  items: [ { id, key, scope: "season"|"career", rarity: "common"|"rare"|"epic", tone: "good"|"bad"|"neutral", icon, name, detail,
             unlocked, season_no, year, season_label ("S3 2028"), week, at (season_no*100+week), progress: {current,target,text}|null,
             tier, player: {id,name,pos}|null } ],     // unlocked first (newest first), then locked with progress
  counts: { unlocked, epic, rare, common, locked },
  new?: [...],         // advance / sim-to: items unlocked in the weeks just played (each has its own week)
  milestones?: [ { kind: "perfect_run"|"win_number"|"winless_watch", tone, icon, confetti, headline, sub } ]  // banners of the first week played
}
```

**Season badges** (key, rarity): `perfect_season` (epic: no loss in the regular season or playoffs, champion), `undefeated_regular`
(epic), `unbeaten_regular` (rare: no losses but ties), `winless` (rare, bad), `tank_commander` (rare: winless and you hold the #1
rookie pick), `champion` (rare), `back_to_back` / `three_peat` (epic), `underdog` (epic: lowest playoff seed wins the title),
`heartbreaker` (rare, bad: lost the title game by under 3), `worst_to_first` (epic), `first_to_worst` (rare, bad),
`comeback_year` (+4 wins rare, +6 epic), `free_fall` (-4 wins, common, bad), `win_streak` (5/8/10 = common/rare/epic),
`loss_streak` (5/8/10, bad), `blowout` (30/60/80 pts), `closest_win` (3/1/0.1 pts), `record_week` (epic: the most any team has scored
in the league's history so far, at least 4 earlier league weeks), `record_season` (epic: highest-scoring team ever), `perfect_lineup`
(1/3/5 weeks with zero points left on the bench), `mvp_season` (rare: the league's top scorer is yours), `roy` (rare: you drafted the
top-scoring rookie), `trade_shark` (net points gained by one trade, 40/80/140), `waiver_wizard` (points from one claim, 60/100/150;
both dated to the week the running total reached the tier). **Career ladders** (each tier unlocked and dated, the next one
locked with progress): `career_wins` (10/25/50/100), `career_seasons` (3/5/10), `dynasty` (3/5 titles), `playoff_streak` (3/5/8).
Locked season items with progress: `perfect_season` ("11-0, 3 games left"), `back_to_back` / `three_peat` while defending, `worst_to_first`.

Edge rules: a bye is never a game or a streak break; a tie breaks a win streak and makes a season "unbeaten", not "undefeated";
season-end badges (`perfect_season`, `winless`, `mvp_season`, `champion`, ...) never appear before their season ends; season-over-
season badges need the previous season's regular season to be finished in a league of the same size; the redraft mode has one
season (no previous season, no rookies) and gets the same single-season badges. Thresholds live at the top of the module.
Known limit: the open season's user trades / claims come from the incremental cache (exact after one cold fold); a fresh
process without the cache reads the log once.

### `GET /v1/sim/lobbies/preview/{code}` (signed out: the invite card)

No sign-in, no writes. The page behind a shared link (`/join/CODE`, `fantasygmlab://join/CODE`) reads it before the person has an account. A plain 404 when the simulator is off, like every `/v1/sim/*` route.
Answer: `{"ok": true, "reason": "", "invite": {status, league_name, host_team, teams, seats_filled, seats: [{team_name}], starts_text, week_hours, week_text, season_text}}`.
`status` is `open`, `full` or `started`. Only team names are shown (never an email, user id or real name); a name under review, or one that fails the name filter, is `null`
(the league name too). An unknown code, a code that cannot be one, and a lobby whose host seat is gone ("closed") all answer `{"ok": false, "reason": "lobby_not_found", "invite": {"status": "not_found"}}`, alike
on purpose. Storage down: `sim_storage_unavailable`. Reads: the lobby, its seats and the two lists of hidden names (four, none when report storage is missing).
Rate limit (`services/mobile_api_service.py`, scope `invite`): 20 per minute per address (`RATE_LIMIT_INVITE_MAX`, `RATE_LIMIT_INVITE_WINDOW_SECONDS`), keyed on the address alone so a made-up Authorization header buys nothing; over it is a 429 with `Retry-After`.
Clients: `web-next/src/lib/simInvite.ts` and `mobile/src/lib/simInvite.ts` (byte-identical twins) hold the words for every state.

## Friend leagues on the shared engine (`SIM_FRIEND_SHARED_ENABLED`, off by default)

Off: every `/v1/sim/lobbies*` route behaves exactly as before (starting gives each member their own save) and no settings are shown.
On: a started lobby is ONE shared league (never ranked, never on a leaderboard). Code: `modules/sim/friend_league.py`,
`friend_settings.py`; SQL: `docs/supabase_sim_lobby.sql` (lobby columns, seat-freeze trigger) and `docs/supabase_sim_friend_leagues.sql`.
Every route answers `{ok, reason, ...}`; a missing table answers `reason: "sim_storage_unavailable"`.

- `GET /lobbies/options` adds `friend_settings`: `fields` (key, label, choices or min/max, default), `team_counts`, `week_hours`,
  `defaults`, `not_available` (Draft & Watch, start from a real league, dynasty, undo and skipping ahead, automatic lineups, draft slot, each
  with a plain `reason`).
- `POST /lobbies` takes the old body plus `settings` (any of `scoring`, `te_premium`, `superflex`, `wr_slots`, `flex_type`, `include_k`,
  `include_def`, `tiebreaker`, `bench`, `difficulty`; `teams` and `week_hours` stay top level). Checked by `GameSettings.parse`, so a bad
  value is a 422 with the solo message. A solo-only choice answers `reason: "setting_not_available"`, `fields: [...]`, `message`.
- Every lobby view gains `settings` (`items: [{key,label,text}]`, `headline`, `current`, `editable`), `shared`, `league_id` (members of a started
  shared lobby only), `league_status` (`drafting` | `playing` | `complete`), `changes` (members only), `season_weeks`, `left`.
- `POST /lobbies/{code}/settings` (host, before the start): any of `settings`, `teams`, `week_hours`. Returns `changed` (`[{field,label,from_text,to_text}]`)
  and the lobby. Reasons: `not_host`, `lobby_started`, `teams_below_members`, `setting_not_available`.
- `POST /lobbies/{code}/draft-queue` `{pids}` (member, before the start). `GET` of the same path returns the caller's own saved list `{pids, locked}` (members only, never anybody else's; kept out of the lobby view on purpose). `POST /lobbies/{code}/start` (host) makes the league; the league timer
  drafts within a minute. `POST /lobbies/{code}/leave` after the start hands the seat to an AI GM; `DELETE` of a started shared lobby is refused.
- `GET /leagues/{id}` for a friend league adds `friend` (`kind`, `is_host`, `host_team`, `settings`, `changes`) and `league.cadence_hours`,
  `league.week_label`. A non-member gets `league_not_found`, the same as for an id that does not exist.

### Commissioner tools for friend leagues (`docs/supabase_sim_commissioner.sql`, never run anywhere yet)

The commissioner is the league's host. Everything below is behind `SIM_FRIEND_SHARED_ENABLED` (off: every route answers `friend_leagues_unavailable`
and a started lobby still answers `lobby_started` to a join). Ranked leagues are untouched: same draws, digests and answers (golden test
`test_a_ranked_league_draws_digests_and_answers_are_exactly_what_they_were_before_the_commissioner_tools`). Code: `friend_commissioner.py` (tools),
`friend_clock.py` (clock rules and the timer's side), `friend_rules.py` (rules fixed at the draft). Until the SQL is applied every tool answers
`commissioner_unavailable` and friend leagues play exactly as before.

**Routes** (`/v1/sim/leagues/{league_id}/commissioner/...`, all `POST`, body JSON, answers `{ok, reason, message?, ...}`; 422 for a malformed body):

| Route | Body | Answer on success |
| --- | --- | --- |
| `rename` | `{name}` (the lobby name filter, 30 characters) | `{changed, name}` |
| `week-length` | `{week_hours: 24\|48\|72}` | `{changed, week_hours, next_due_at, moved, note}` |
| `game-time` | `{game_hour: 0..23}` (UTC, on the hour) | `{changed, game_time_utc, next_due_at, moved, note}` |
| `extend` | `{hours: 24\|48, expected_next_due_at}` (required) | `{changed, next_due_at, extended_hours}` |
| `pause` / `resume` | none | `{changed, paused, paused_at, resumes_by}` / `{changed, paused, next_due_at}` |
| `teams/{team_id}/remove` | none | `{team_id, barred: true}` |
| `teams/{team_id}/hand-to-ai` | none | `{team_id, barred: false}` |
| `teams/{team_id}/open` / `close` | none | `{changed, team_id}` |
| `teams/{team_id}/invite-back` | none | `{team_id}` |
| `teams/{team_id}/make-commissioner` | none | `{team_id, is_host}` (false only if the new host left in the same instant) |

Reasons: `league_not_found` (a stranger, and a person who left or was removed, get this for every route, the same as for an id that does not exist),
`not_host`, `not_started` (still drafting), `league_complete`, `paused`, `not_paused`, `too_late` (the next game is inside its 5 minute cutoff),
`busy` (a game is being played right now, or the row kept changing: nothing changed, retry), `stale` (the game time you were looking at is not the next
game any more), `limit_reached` (48 hours is the most one game can be pushed back), `seat_not_found`, `cannot_remove_self`, `person_in_seat`,
`not_active_member`, `cannot_transfer_self`, `commissioner_unavailable`, `friend_leagues_unavailable`, `sim_storage_unavailable` (the change log table is
missing: checked before anything changes). Rename works in every state; every other tool needs a league that is playing.

**Clock rules.** Nothing the simulation reads changes: a week plays the same whenever it runs.
- Week length and game time apply from the next game not already inside its command cutoff (5 minutes before it). A game inside its cutoff does not move; the
  change starts with the game after it (`note` says so). A week length change moves the next game by the difference (later is always fine). Anything that
  would move a game EARLIER than members were told needs at least 24 hours between now and the new time; otherwise the game stays (week length) or goes to the
  new hour on the following day (game time), and `note` says why.
- `extend` pushes the next game back 24 or 48 hours, 48 in total for one game (the timer resets it). Send the `next_due_at` you are looking at as
  `expected_next_due_at`: a double tap or a second device then answers `stale` instead of pushing twice.
- `pause` freezes the clock exactly: the seconds left are stored, `next_due_at` becomes null, no game runs. Members can still set lineups and claims.
  `resume` restarts it with exactly the stored seconds. A pause ends by itself after 7 days, and a league has 14 days of pause in all per season (`pause_used_s` on the row, counted at
  resume; the last pause is capped at what is left). A spent budget answers `limit_reached`; the pause tool shows `days_left` and `longest_days`, `friend.commissioner.pause`
  shows `budget_hours` and `days_left`. The league timer (`friend_clock.resume_due`) ends pauses on every pass, whichever flag is on, and logs a line.
  Before each week the timer also puts any seat nobody holds (a removal that stopped halfway, a deleted account) on autopilot, as events in the week's own write. Week length, game time and extend answer `paused` while paused. Pause is refused (`busy`) while the timer holds the league.
- Races: every clock write is one conditional update (the row's `host_rev`, the game it was read for, and "no timer lease"), and the timer's own write
  after a week is conditional on `host_rev` too: a change that lands while a week is being played is used for the game after it.

**People and seats.** Removing a person (`remove`: they cannot come back unless the commissioner uses `invite-back`) or `hand-to-ai` (they may take an open
seat later) first updates their membership (`status` was still `active`), then writes a `seat_set autopilot` event to the league log, so a week being played
replays or plays before it, never halfway. The team stays exactly as it is. `open` lists an AI-run team as open to a new person: they `POST /v1/sim/lobbies/{code}/join`
(body `{seat?: team_id}`, the lowest open seat otherwise) and take the team over as it stands: roster, record and name. One insert or update decides who gets a
seat (a unique index on active holders), so two people racing cannot both win (`seat_taken`, `no_open_seats`). `removed_from_league` answers a removed person.
A replacement finds the league in `GET /leagues/mine` and `GET /lobbies/mine`. The lobby view of a started league gains `open_seats: [{team_id, team_name}]`,
`seats_open`, `removed`, and each member's `team_id`.

**Lobby rules (before the start only).** `POST /lobbies/{code}/settings` also takes `playoff_teams` (`4` or `6` for 8 teams; `4`, `6`, `8` for 10, 12 and 14;
every one was played to a champion in tests) and `draft_order` (`{mode: "lot"}` or `{mode: "set", order: [every member ref, first pick first]}`). The lobby view
gains `rules: {playoff_teams: {current, text, choices, editable}, draft_order: {current, text, order, choices, editable}, locked}` and each member a `ref`
(opaque, one way hash of league and account). Changes are logged like other settings. A team count that no longer fits the playoff field resets it to that size's
default and says so. People the order does not know (joined after it was set) go behind it, by lot. All of it, with scoring and lineup settings, is fixed at the draft:
after the start `/settings` answers `lobby_started` and the `friend` block lists them as locked.

**`GET /leagues/{id}` `friend` block** gains `rules` (`playoff_teams`, `draft_order`: current, text, `locked: true`) and `commissioner`:
`{is_commissioner, available, seats: [{team_id, team_name, state: person|ai|open, is_you, is_host, ai_running}], clock: {week_hours, week_label, game_time_utc,
next_due_at, extended_hours}, pause: {paused, since, resumes_by, max_hours, remaining_seconds}, tools, locked, not_available}`. `tools` is null unless you are the
commissioner; then each of `rename, week_length, game_time, extend, pause, resume, remove_member, hand_to_ai, open_seat, close_seat, invite_back, transfer`
is `{available, reason, message, ...current value and choices}` (`teams` lists the team ids a team tool can act on). `league.paused` and `league.game_time_utc`
are in the league summary and home; `next_due_at` and `commands_close_at` are null while paused. No account ids, emails, seeds, lineups, queues or claims.

**Change log lines** (`kind`, plain text in `payload.summary`, read by every member in `friend.changes` / `lobby.changes`): `league_renamed`, `week_length_changed`,
`game_time_changed`, `game_pushed_back`, `league_paused`, `league_resumed`, `member_removed`, `seat_to_ai`, `seat_opened`, `seat_closed`, `member_invited_back`,
`seat_filled`, and the existing `host_changed` (reason `transferred`). A line that names a team stores its id and is filled in at read time, so a name hidden later stays hidden.

**What the engine cannot do, so there is no setting for it.** The playoff
field and draft order cannot change after the draft: the schedule, bracket and draft are built from them. Trades between two people are below.

### Waiver rules (friend leagues only; no SQL, nothing new is stored outside `rules` and the event log)

The commissioner picks one rule before the draft; it is fixed at the draft like the playoff field and shown to everyone before joining.
1. `worst` (default): claims settle worst record first, exactly as before. A default league has no waiver field anywhere (rules, snapshot, state, answers), so its digests and replays are unchanged.
2. `rolling`: the start order is the reverse of the draft order. A team that wins a claim goes to the back; a claim that fails keeps its place.
3. `bidding` (shown as "Bidding (FAAB)"): every team has a season budget (`100` or `200`, "12 of 100 left"; it is a game number, not money). A claim carries a hidden whole-number `bid` (0 allowed). Per night, each team's claims settle in its own order
   and the highest bid among the first live claims of the teams wins and pays its bid. Ties go to the worse record, then the stable coin from the league seed. A claim that cannot go through (taken, roster full, drop not owned,
   bid above what is left at that moment) is written off first and costs nothing. Several claims by one team re-check money and roster each time.

**Body keys** on `POST /v1/sim/lobbies/{code}/settings` (commissioner, before the draft): `waiver_mode` (`worst|rolling|bidding`), `waiver_budget` (`100|200`, only with bidding). Stored in the league row's `rules` JSON as
`{"waiver": {"mode": "rolling"}}` or `{"waiver": {"mode": "bidding", "budget": 100}}`, and only when not the default. Frozen into the snapshot's `settings` (`waiver_mode`, `waiver_budget`, again only when non-default) when the league starts.
`GET /lobbies/{code}` and the options answer carry `rules.waiver` = `{current, budget, text, editable, choices: [{id, text, detail}], budgets}`; a started league's `rules_view` has `{current, budget, text, locked}`.
Change line: "The commissioner changed Waiver rule from X to Y."

**State** is not stored: `GameState.wire` is folded from `waiver_result` events (`rolled: true` moves a team to the back; `paid: n` takes n off a budget; `bid` is on every bidding result). It starts from the snapshot
(rolling: reverse of the draft order; bidding: the full budget per team) and is empty, and left out of `digest()`, in a default league. A seat taken over by a person or an AI GM keeps its place and budget, because both belong to the team id.
`waiver_claim` events carry `bid` only in bidding leagues. A resumed tick or a replay gives the same answer.

**Routes and fields.** `POST /leagues/{id}/command` `{kind: "claim", add, drop, start_slot, bid}`: 422-style reasons `no_bidding` ("This league does not take bids."), `bid_invalid`, `bid_too_high` (with `left`). `GET .../lineup` and `GET .../free-agents` add
`wire` for non-default rules (`{mode: "rolling", place, of, text}` or `{mode: "bidding", budget_total, budget_left, text}`) and your own pending claims add `bid`. New member-only `GET /leagues/{id}/transactions` ->
`{ok, week, mode, you: wire, last_night: {week, claims: [{add, drop, ok, text, bid?}]}, items: [{week, team_id, team_name, is_you, add, drop, bid?}]}`: the winning adds (with the paid bid) of the whole league, plus only YOUR OWN claims from the last game, won or lost.
Nobody else's pending bid, losing bid or claim is in any answer (lineup, free agents, home, standings, results, recaps, transactions, events); a stranger gets `league_not_found` / `not_member`.

**AI GMs** claim as before and, in a bidding league, bid from the claim's own gain and urgency (an emergency fill bids more than an upgrade, depth bids 0), paced by money left over weeks left, never more than a third of what is left,
with a seeded wobble from the `gbid` stream. They never read a person's claim or bid.

### Trades between two people (`docs/supabase_sim_trades.sql`, NOT RUN anywhere yet)

Private friend leagues only (`SIM_FRIEND_SHARED_ENABLED`). Code: `friend_trades.py` (rules and commands), `friend_trades_view.py` (what a page reads), `friend_rules.py`
(the two lobby rules). A ranked league is untouched: `trade_offer` to a person still answers `people_trades_not_available`, the trade routes answer the same to its
members and `league_not_found` to everyone else, and the golden test of the ranked season is unchanged. Until the SQL file is applied every route below answers
`not_available` (the code looks for the `sim_league_trades` table), a lobby host cannot set the two trade rules, `friend.commissioner.not_available` still lists
trades, and the league plays exactly as before. Once the table exists `not_available.trades` is gone from that block. The `trade_offer` league command is unchanged:
it is for AI GMs only; people use the routes below.

**What a trade is.** Players for players between two teams held by active people, 1 to 4 players a side, no draft picks, no free text (so there is nothing to moderate).
A trade that happened is an event in the league log: the engine's own `trade` event (`source: "people"`, `key: "p:<offer id>"`) and one `cut` event (`reason: "trade_drop"`)
per named drop, written with the same seq-gated append and retry as every other command. So replay gives the same digest, a week that is being played at the same moment
sees the trade fully or not at all, and the fold itself keeps a player on one team and takes players who left out of lineups (the weekly game fills the hole, as for a cut).
An offer that has not been accepted is a row of `sim_league_trades` (service role only): it is not a fact of the league, it is private to its two people by construction, it
needs fields that change, and it must not grow the log or the digest. Two phases (a conditional update that claims the row, then the log, then the row is closed) and a crash
between them is healed from the log: the `trade` event carries the row's id, so `settle` finishes a claim whose trade is in the log and returns a stale claim whose trade is not.

**Routes** (`/v1/sim/leagues/{league_id}/trades...`, bodies JSON, answers `{ok, reason, message?, ...}`; 422 for a malformed body; every change needs `command_id`, 8 to 64
letters, digits, `-` or `_`; a repeat answers `duplicate: true` and changes nothing):

| Route | Body | Answer on success |
| --- | --- | --- |
| `GET trades?partner=<team id>` | none | the trade centre (below); `partner` adds that team's tradeable roster |
| `POST trades/offer` | `{command_id, expected_week, partner: team id, give: [pid], get: [pid], drops?: [pid]}` | `{trade_id, status: "open", duplicate, week, expires_after_week}` |
| `POST trades/{id}/accept` | `{command_id, expected_week, drops?: [pid]}` | `{trade_id, status: "accepted"\|"review", duplicate, week}` (`auto_at` when it waits) |
| `POST trades/{id}/decline` | `{command_id}` | `{trade_id, status: "declined", duplicate}` |
| `POST trades/{id}/cancel` | `{command_id}` (the offering person) | `{trade_id, status: "cancelled", duplicate}` |
| `POST trades/{id}/counter` | `{command_id, expected_week, give, get, drops?}` (`give` from the answering team) | the new offer, plus `countered: <old id>` |
| `POST trades/{id}/approve` | `{command_id, expected_week}` (commissioner) | `{trade_id, status: "accepted"}` |
| `POST trades/{id}/veto` | `{command_id}` (commissioner) | `{trade_id, status: "vetoed"}` |

`give` is what the OFFERING team sends and `get` what it asks for. `drops` is who the side that sends it drops if the trade would overfill its roster (the offering person names
theirs in the offer, the answering person names theirs when accepting). Seat numbers are drawn by lot: look team ids up in the centre, never assume one.
A counter is a decline of the old offer plus a new offer from the answering team back, linked to it (`counter_of` / `countered_by`); it is checked completely before the old offer is
declined, and repeating its `command_id` finishes the pair.

Reasons: `league_not_found` (a stranger, a person who left: the same as for an id that does not exist), `friend_leagues_unavailable` (flag off), `not_available` (table missing),
`people_trades_not_available` (a ranked league), `league_not_playing`, `league_complete`, `week_mismatch` (`week`), `week_locked` (the 5 minutes before a game; decline and
cancel still work), `wrong_phase`, `trades_closed` (playoffs, offseason), `trade_deadline_passed`, `same_team`, `partner_not_found`, `ai_trades_not_available` (a real NFL league: an offer to an AI team is refused there), `players_moved`, `already_in_trade` (a player in a trade waiting for the commissioner), `too_many_assets`, `offer_cap_person`, `offer_cap_pair`, `offers_per_week`,
`roster_full` (`team_id`, `need_drops`, `over_by`, `must_drop_positions`: name exactly that many drops), `too_many_drops`, `drops_invalid`, `singleton_limit`, `offer_not_found`
(an open offer is shown to its two people only), `offer_closed` (`status`, `closed_reason`, `message`), `not_recipient`, `not_offerer`, `not_host`, `own_trade`.

**Limits** (also in the centre as `limits`): 6 open offers per person, 2 open offers per pair of teams (either direction), 10 offers per person per game week (whatever happened to them),
4 players a side, 4 drops.

**Roster rules, checked again at every step against the log as it then is.** Both seats still held by the same two people; every player still on that roster; the game cutoff; the
deadline; players locked in another waiting trade; the roster limit (everything that arrives lands on the active roster; a roster already over a soft limit may not grow); one kicker
and one defense per team (a roster that already holds two is not blocked by a deal that does not add one). A side that would end over must name exactly the players it drops, from the
roster it will have after the trade (an arriving player may be the one dropped). Nobody is dropped silently; `enforce_roster_cap` is not used. An accepting person is "here" for
the week (their seat is handed back from an AI GM); making an offer is not.

**When an offer ends.** `expired` when the second game after it has been played (`expires_after_week`; `games_left` in the centre), at the trade deadline, in the playoffs or when the
season ends; `void` (`seat_changed`, `players_moved`) when a manager leaves, is removed, is handed to an AI GM, loses their account, or a player left the roster (cut, waiver, another trade).
All of it is read from the log and the membership rows, so a paused league (no game is played) expires nothing, and no hook is needed in the seat tools. The timer (`league_worker`,
step `trades_settled`) and every trade route close what ended; the league home counters ignore it.

**Lobby rules** (set with `POST /lobbies/{code}/settings` before the start, fixed at the draft, listed in `lobby.rules` and `friend.rules` with `choices`):
`trade_deadline` (`6`, `8`, `10`, `12` or `"none"`; default `10`, the engine's own AI deadline; trades are open through that week, `"none"` means until the playoffs start) and
`trade_review` (`"none"`, the default, or `"commissioner"`). Setting either before the SQL is applied answers `not_available`.

**Commissioner review.** With `trade_review: "commissioner"` an accepted trade waits (`status: "review"`, its players locked, nothing in the league log yet). The commissioner
approves (`approve`: written to the log now, checked again) or vetoes (`veto`: one conditional update; approve and veto cannot both win). If nobody answers it goes through by itself
24 hours after both agreed (a pause stops that clock: the time paused is added back) or in the same write as the next game, whichever comes first, and the line says so. A trade
the commissioner is one of the two managers in is never reviewed (they may not approve or veto their own): it goes through at once, `review_result: "commissioner_own"`, and the
line says "The commissioner is one of the two managers, so nobody reviewed this trade." A trade waiting when the commissioner role passes to one of its managers is released the
same way. `approve` and `veto` answer `own_trade` to a manager in the trade. A waiting trade is checked again when it is applied: if it became impossible it is closed `void`
and a `trade_fell_through` line says so.

**Change log** (what everyone in the league reads, plain words, "commissioner", never "host"): `trade_accepted` ("Ann FC and Ben FC made a trade. Ann FC sent ... and Ben FC sent ...
Ann FC dropped ... Market read: about even."), `trade_agreed` (waiting for review), `trade_approved`, `trade_auto_approved`, `trade_vetoed`, `trade_fell_through`. Each carries
`tid_a`, `tid_b` and `{team_a}` / `{team_b}` placeholders filled in at read time, so a team name hidden by reports stays hidden. One line per trade and kind, even after a retry.
No account ids in any line, event or answer (`from_user` / `to_user` are sealed columns).

**Fairness read.** Each offer carries `fair: {read: "even" | "leans" | "lopsided", favors_team_id, text}`: the league's own neutral market values (the `USER_PARAMS` lens the AI GMs hold
their trades to) summed for both sides, reported only as a direction in three coarse steps and in words ("By the league's market values this trade leans toward Ben FC."). It never
blocks a trade and never shows a number or a rating, in the same spirit as `counter_delta.user_net_change` and the letter grades. The offers-per-week cap exists partly so the read cannot be
used to probe the market by spamming offers.

**The trade centre `GET trades[?partner=]`**: `{week, open, closed, closed_text, rules: {deadline, review}, limits, paused, next_due_at, is_commissioner, you: {team_id, team_name,
roster: {size, limit, players}}, partners: [{team_id, name, is_commissioner, open_between}], partner: {team_id, name, roster} | null, incoming, outgoing, waiting, recent, league, counters}`.
Every player is `{id, headshot_id, name, pos, team, bye_week, status, out_weeks, projection, next_projection, grade, squad, starting}` (the public projection and a letter grade, never a value).
An offer is `{id, status, direction: incoming | outgoing | league, from_team, to_team, give, get, from_drops, to_drops, fair, counter_of, countered_by, games_left,
expires_after_week, review, can: {accept, decline, counter, cancel, approve, veto}, needs: {drops_needed, over_by, must_drop_positions, team_id}, closed_reason, closed_text}`.
`incoming`, `outgoing` and `recent` hold only offers the viewer is in; `waiting` the trades waiting for review that the viewer is in (the commissioner sees every one);
`league` every trade the league agreed (waiting or done), the same facts the change log tells. An open offer is never shown to anyone else, the commissioner included.

**Notifications.** The Sim leagues have no notification path (the notification center, `game_notifications.py`, is derived from a single-player game's own state), so nothing is pushed.
A friend league's `GET /leagues/{id}` gains `trades: {incoming, outgoing, waiting, deadline, review}` (only for a friend league, only when `SIM_FRIEND_SHARED_ENABLED` is on and the
trades table exists): offers to answer, offers out, and trades waiting for review that the viewer is in (the commissioner: every one). A page can badge from that and fetch the centre.

**Ops.** The league timer plays a week after approving the trades that wait for review, in the same write; on every pass it also settles trade rows (`trades_settled` in its output, with
the friend flag on). Account deletion: `from_user` / `to_user` are `on delete set null`, so a deleted account's open offers can never be applied (their seat is gone) and accepted trades stay.

### Trading with the AI teams of a friend league (no new SQL; code: `friend_ai_trades.py`, `friend_ai_trades_view.py`)

The solo trade desk with a delay. A friend league is the solo game shared, so an AI team (a seat nobody holds) trades with a person exactly as in the solo game: `TradeDesk` (its
archetype, needs, posture, untouchables, the singleton rules, the season trade cap `AI_SEASON_TRADE_CAP`), judged from that AI team's side against the OFFERING seat. Nothing in the desk
was changed to do it. A real NFL league keeps to people: an offer to an AI team there answers `ai_trades_not_available` ("Trades with AI teams are not open in real NFL leagues yet."),
and its `partners` list has no AI teams. Ranked leagues, the solo game and every golden file are unchanged.

**Offer to an AI team** (the route above, nothing new): `POST trades/offer` with `partner` an AI team's id. The rules are the solo ones (`validate_offer`: 1 to 3 players a side, your
players for that team's players, no kickers or defenses; a malformed or not-yours list is a 422 with the solo wording) plus the league's: deadline, roster drops named by the offering
person (`drops`), the open-offer caps, and one offer per team and week (`duplicate_offer`); the team's season cap answers `partner_trade_limit`. The answer is `{trade_id, status:
"open", duplicate, week, expires_after_week, to_ai: true, answer_by, paused, answer_text}`. **The answer is not instant**: it comes 1 to 8 hours after the offer, at a time that is a
fixed function of (league, trade id), and never later than halfway from the offer to the next game, so it is always before the next week is played; the timer also answers anything
still waiting right before it plays a week. A paused league has no next game: `answer_by` is `null` and `paused` true (the pause time is added back after it resumes). Both the timer
(`trades_settled`) and any trade read or command deliver a due answer. It is judged on the state as it is at that moment, deterministically, and is one of:

* accept: the league's normal path (through the commissioner's review when it is on and neither manager is the commissioner: `status: "review"`, then approved or by itself), the AI
  team naming its own drops (the lowest-value players it would cut; never a starter, never its only kicker or defense);
* decline: `status: "declined"`, `closed_reason: "declined"`, and `ai.answer: {decision: "decline", code, reason, chips, counter_note}` with the solo reason text (also `closed_text`);
* counter: the offer closes (`closed_reason: "countered"`, `countered_by`) and a NEW open offer FROM the AI team to the person appears, `counter_of` set, `ai.side: "from"`, exactly
  like a person's counter (they accept, decline or counter it). `ai.answer.counter_note` is the solo "what changed and why".

A row is an offer to or from an AI team when its account column on that side is null AND `created_command` starts with `ai:` (a null alone can be a deleted account, and that still ends
as `seat_changed`). It ends `void` (`seat_changed`) the moment a person holds the AI team's seat or the person leaves, and `players_moved` if a player moved before the answer.

**Offers from AI teams.** After a week is played, the timer runs the solo `generate_offers` search once from each person's seat (`friend_ai_trades.offers_after_week`; same rate, same
brain, the person's trade block included; each seat under its own derived seed, an AI team makes one offer a week, never to a seat an AI GM runs, never from a team a person holds)
and writes the results as normal incoming offers (`from_user` null, id fixed by (league, week, team, seat) so a second pass writes nothing). They live through the week they were made
for (`expires_after_week` = that week). The pitch is `ai.note` (and `ai.via_block` when it answers the person's block). A failure there never blocks or repeats a week. AI-to-AI trades
are the engine's, as before.

**Every offer in the centre** now has `from_team` / `to_team` = `{team_id, name, is_ai, persona_id}` (`persona_id` only for an AI team; additive) and, when an AI team is one side,
`ai`: `{side: "to", team_id, answer_by, waiting, paused, answer}` or `{side: "from", team_id, note, via_block}`. `partners` lists EVERY other team with `is_ai` (existing fields keep their
meaning: `is_commissioner` is false and `open_between` counts offers for an AI team); `GET trades?partner=<ai team>` gives its tradeable roster; `ai_trades: {enabled, answer_hours:
{min, max}, season_cap, text}`.

**The solo trade screen's answers, from a league seat** (answer envelope as the other `/game` routes; same builders as `/games/{id}/...`):

| Route | Body | Answer |
| --- | --- | --- |
| `POST /leagues/{id}/game/trades/preview` | `{partner, give: [pid], get: [pid]}` | `{executed: false, trade: null, verdict, partner: {team_id, name, is_ai, persona_id}, fair: {read, favors_team_id, text}, give: [rows], get: [rows], needs: {team_id, drops_needed, over_by, must_drop_positions}, answer: {expected_hours, text}}`; rate limited (429 over 120 a minute) |
| `GET /leagues/{id}/game/inbox` | none | `{items, outgoing}`: `items` are the offers to answer, in the solo inbox shape `{id, type: "trade_offer", from: {team_id, name, persona_id, is_ai}, you_give, you_get, message, expires_week, via_block?}` plus `kind: "offer" \| "counter"` and `needs`; `outgoing` the viewer's open offers `{id, to, you_give, you_get, expires_week, to_ai, answer_by, paused}` |
| `POST /leagues/{id}/game/inbox/{item}/respond` | `{action: "accept" \| "decline", make_room?: pid, command_id?, expected_week?}` | `{executed, trade, status, duplicate, auto_at, items, outgoing}` (`status: "review"` when it waits for the commissioner; the id defaults make a repeat a duplicate) |
| `GET /leagues/{id}/game/block` | none | the solo block answer `{enabled, mine, league, offers_from_block, max_items}`; each `league` entry also has `is_ai` (AI teams are the solo derived blocks; a person's team lists the players they put on theirs, `stance: null`, per item `looking_for`) |
| `PUT /leagues/{id}/game/block` | `{asset_id, on, looking_for?, command_id?, expected_week?}` | the new block answer |

`verdict` is the solo verdict `{decision, reason_code, reason, chips, counter: {give: [rows], get: [rows]} | null, counter_note, counter_delta}` for an AI team, and `null` for a PERSON's team:
against a person the preview gives the fairness read and the players' public grades only, never anything private to them and never a guess at what they will decide. The preview is what the
AI would say now; the real answer comes later and is judged then. The block is the league's own `block` command (so it is refused in the five minutes before a game and for a stale
`expected_week`, and logged as `block_set` events: the log carries it and every seat sees it; a block is public). It is not available in a real or ranked league. Player rows are the solo
rows (`adp` and `ppg` are public numbers there too).

What the solo trades screen reads (`SimGameTrades`, `SimTradeBlock`, `SimTradeMarket`) and where a league serves it: the inbox, preview and block above; `getSimLineup` is
`GET /leagues/{id}/game/lineup`; the league rosters are `GET /leagues/{id}/game/league/rosters`; `game.settings.block_v` is in `GET /leagues/{id}/game`; `capabilities` there now also
says `ai_trades` and `block`. The ideas ("best fits") and the shoppers list are derived in the client from rosters and the block answer. Not served as the solo screen reads it: the immediate
`POST /games/{id}/trades` send (its `{verdict, executed, trade, roster, pending}` answer; a league sends with `POST trades/offer`, answered later) and picks (a friend league has none).
A person's team in `block.league` has `stance: null`, which the solo screen never sees.

## Daily Season (`SIM_DAILY_ENABLED`, default off; `docs/supabase_sim_daily.sql`)

Once a UTC day everyone gets the same ready-made team, schedule, bot teams and rules and plays one full season (no draft; on a Draft day the draft is part of the try, see below). Off: the
routes below answer 404 and nothing else changes. Free for every signed-in account: it never claims or reads the free season, never
counts against the game cap, and opens no Pro feature (dynasty and "start from my league" stay Pro). Pro keeps unlimited own seasons.

- Day = UTC calendar day, key `YYYY-MM-DD`. `day.opens_at`, `day.next_opens_at`, `day.counts_until` (day start + 48 hours).
- One attempt per person per day. `POST /daily/start` twice (double tap, two devices, two servers) returns the same `game_id`. A deleted
  game leaves the attempt used (`you.status: "abandoned"`, `scoring.reason: "game_deleted"`). No restart.
- A season finished after `counts_until` still finishes (and keeps the streak) but is not ranked: `scoring.reason: "finished_late"`.
- The day's definition (pool, every roster, your seat, schedule, byes, rules, theme, mode, secret seed) is stored once per day and never
  changes. The seed is in no response and no log. The mode comes from a small rotation table (`daily_core.ROTATION`) and is stored with
  the day. Modes: `takeover` (strong or average ready-made team), `rescue` (weak) and `draft`.

**Draft day** (`draft`): about once a week, from `daily_core.DRAFT_FIRST_DAY` (2027-01-06) on, on a different weekday each week (the weekday moves on by three; `is_draft_day`). No day before that date, and no stored day, ever changes. Everybody drafts from the same pool, in the same seat (`seat_for(day)`, shown as `theme.seat {pick, teams, rounds}` instead of `theme.strength`), against the same AI GMs and seed, then plays the season with the team they drafted. The same picks give the identical draft, league and season. `POST /daily/start` opens the draft (that is when the try starts, with the same 48 hour window): the AI GMs ahead of the seat have already picked, `you.status` is `playing` and the game is in `drafting`. Leaving mid-draft resumes there. The ordinary draft routes (`/games/{id}/draft`, `draft/pick`, `draft/auto`, `draft/auto-draft`, `draft/queue`) are used; in a daily game they stamp no pick clock (`draft.clock` is null) and there is no route that undoes, restarts or re-rolls a draft (`revert-week`, `undo-sim`, `realism-upgrade` stay `not_in_daily_season`; deleting the game leaves the try used). `draft/auto` is "finish the draft for me". Free and Pro alike, no free-season claim. Results, streaks, rank points, boards and `daily_play.metrics` (mode `draft`) work as for the other modes.
- Play with the ordinary `/v1/sim/games/{game_id}/...` routes. In a daily game `seed` is `null`, and `revert-week`, `undo-sim` and
  `realism-upgrade` answer `reason: "not_in_daily_season"` for everyone. The game view (`game`) carries `daily: true` for a daily game only (the key is absent otherwise), so screens hide those tools, a second season and Pro offers.
- Result order: finish (`champion` > `final` > `semifinal` > `playoffs` > `missed`), then wins, then points. Equal results share a place.

The screens name people on the Daily board by `username` only ("Player" without one) and never ask for a team name; `name` stays in the answer for
older app versions. Your own team inside your daily game carries your username. A username is reported with `POST /usernames/report`.

`GET /daily`, `POST /daily/start` (body `{"team_name"?}`, 422 for a refused name) both return:
`{ok, reason, day, mode:{key,label,blurb}, theme:{title,description,tier,strength:{rank,teams,points_per_week,league_average,points_vs_average}},
you:{status: not_started|starting|playing|finished|abandoned, game_id, team_name, started_at, result:{finish,finish_label,wins,losses,ties,points,finished_at}|null},
scoring:{state,counts,reason,message,counts_hours,counts_until}, streak:{days,finished_today}, yesterday:{day,you,scoring}|null,
rules:{one_attempt_per_day,free,finish_order,tools_off}}`; start adds `created`.
`GET /daily/leaderboard?which=today|yesterday&page=1` returns `{ok, reason, day, which, closes_at, note, scoring, rows:[{place,name,finish,
finish_label,wins,losses,ties,points,is_you,public_id,name_hidden}], page, pages, page_size, total, top, report_reasons, you: row|null}`;
top 100 in pages of 25, people only, your own row and place wherever you are. `public_id` is the opaque id of `sim_rank_profiles` (null while
the rank tables are not set up). Names pass the shared team-name filter and one shared hiding rule (`modules/sim/name_flags.py`): a name hidden
after reports or by a founder, no longer allowed, or reported by YOU reads `Hidden name` (`name_hidden: true`), on the daily boards and in the
ranks leaderboard and profile alike, for the same person and name, whichever place the report was made. No user ids, emails or usernames.
Missing tables answer 200 `{reason: "sim_storage_unavailable"}`. Messages carry no timestamps; use `counts_until` / `closes_at`.

`POST /daily/report-name` `{day_key, public_id, reason}` (same reasons as leagues; three different people hide a name until a founder keeps
it): `{ok, reason: ""|not_reportable, already_reported}`. You cannot report yourself; anybody who can see the board can report a name on it.
Founders: `python -m modules.sim.league_moderation list|hide|keep` lists daily names as league `daily:<day>` and team `<public id>`.

Rank points: a season that COUNTS writes one `sim_rank_results` row (`kind='daily'`, `source_key=day_key`, season = the rank season of the
day), all in the playoff part: champion +10, final +6, semifinal +3, playoffs +1, missed -3. Late and abandoned seasons pay nothing. The row is
idempotent and `ledger_at` on the attempt is marked last; a sweep (league worker pass, and your own `GET /daily`) pays any that were missed, and
missing rank tables never fail a finish. `you.result` and `yesterday.you.result` gain `points_change`, `rank_before`, `rank_after` (null until
written). "This season" on the ranks leaderboard is decided by league results exactly as before; daily rows of a newer season fold into
each person's total (with the one reset per season boundary) but do not move "this season" early. `GET /leagues/rank` adds `daily_finished`,
`daily_titles` and `last_daily {day_key, finish, points_change, rank}`; `last_result` and the league counts stay league only. The public profile
adds `daily_finished`, `daily_titles` (its `report` covers names from leagues and Daily Seasons alike); `best_finish` and `best_grade` are null for a person with no league yet.

Events (existing funnel path, `feature_use` `sim_game`): `daily_started` and `daily_finished`, once per person per day, with `daily_day`,
`daily_mode` (finish adds `daily_finish`, `daily_wins`, `daily_losses`, `daily_minutes`). Admin metrics: `daily_play.metrics(store, first, last, today)`
(per mode starts, finishes, finish rate, median minutes, next-day return rate, each rate beside its sample size); no route.
`daily_play.yield_finished_daily_result` returns each finished `DailyResult(day_key, user_id, finish, wins, losses)` exactly once.

### A league through the solo screens: recap, head-to-head, awards, season review, Wrapped

`GET /leagues/{id}/game/...` answers the solo game's own payloads from one member's seat (`modules/sim/league_game_view.py`, the solo builders reused,
never copied). Members only, read only, nothing is played or written; a league on real NFL players or a Gauntlet pool answers `reason: "not_available"`
on every one of them. `GET /game` carries `capabilities` (`kind: "league"`; `can_advance`, `can_undo`, `can_skip`, `can_revert` and `can_auto_manage`
are false), and the clients open the solo screens from those flags. Two more say what is on: `can_recap` (a played week's recap can be read on demand,
a solo game is handed it by Advance) and `can_review` (the season in review and Wrapped open when the league is complete). A private league's `capabilities.in_trade`
lists your own players who are in a trade two people agreed that has not gone through: `cut`, a claim or pickup that drops one of them, and a trade offer that gives one
away are refused with `player_in_trade`, and the screens leave the Cut button out. In a private league `game.trade_deadline_week` (and `can_trade`) follow the commissioner's
deadline rule, read from the league row, the last regular week when there is none.

The event log's recap is the one the engine wrote for the snapshot's own seat, so every other seat's is derived at read time (`modules/sim/league_recaps.py`).
Nothing the log stores, and nothing about how it replays, changes: leagues already running get all of it.

- **`GET /game/recap?week=N`** (the last played week by default; `reason: "no_recap"` for a week not played): the solo recap for this member. The
  league-wide parts are as written (scores, table, awards, injuries with `is_yours` for this seat, claims that settled, AI trades). This seat's own
  `your_game` (starters, bench, opponent starters, bench points, efficiency, optimal points, win chance, best and worst decision), `moves` and
  `rival` are the engine's own builders (`game_engine._your_game`, `game_moves`) run on the state the log holds just before the week was scored:
  one pass over the log (`apply_event`), one evaluator for the week asked for, no season replayed. The result equals the log's own recap for the
  seat it was written for, a stat line apart (`tests/test_sim_league_recaps.py`). Not in the log, so not here: a player's stat line for the week
  (`stats` is null) and the slots the engine filled for a person (`auto_filled_slots` is empty). A played week never changes, so a derived week is kept
  per league, seat and the names the viewer may see (not per log length); the log is read only when a week is missing.
- **Head-to-head and rivals**: every seat's own book (`state.h2h_user`, as the solo game keeps it for "you") is read from the season's played games
  (`game_state.h2h_from_history`, the same `record_h2h` the fold uses), against people and AI teams, so the home arc lists rivals and
  `rivals_since` for everybody. A league is one season, so `state.history` holds every game.
- **Awards** stay the league's (one set per week, in the recap and the home arc), under the team names this member may see (a reported, hidden name is
  "Team N" to everybody but its owner).
- **`GET /game/result`** (only when complete, else `reason: "not_complete"`): the solo result for this seat, `game_result.build_result` on the member's
  own snapshot and a log read as that member (`league_recaps.seat_log`: their moves carry actor "user", other people's claims, bids, queue and offers
  are gone, the draft recap is aimed at their team, every lineup is history once the season is over). Grade, decisions that mattered (what their own
  team would have done, `game_counterfactual`, no replay), the season review, the final table. `seed` is null. The grade is personal; the league's own
  results (final standings, trophy, ranked points on a Ranked league) stay on `GET /leagues/{id}` and `league_results`, and the two pages link to each
  other. Cost: one derivation of every played week (one pass, one evaluator per week), the counterfactual tape and the review's fold, then memoised.
- **`GET /game/wrapped`**: the whole-season deck when complete, "so far" while playing (every card unlocked, as the rest of a league is free).
- What stays out: undo, revert, skip ahead and auto-manage (the capabilities say so). Privacy: a derived week only reads state before its own
  `week_scored`, so nothing queued for a later week can reach it; a person never sees another's unplayed lineups, claims, bids or draft queue
  (`tests/test_sim_league_game.py` and `test_sim_league_recaps.py` sweep every answer).

### Season twists for ranked leagues (`SIM_TWISTS_ENABLED`, off by default)

One small rule change per rank season, the same for every ranked league and person in it; free, never random per person, announced before joining.
Rank season 1 is Classic (no twist); later seasons take the fixed server list in `modules/sim/league_twists.py` (`ROTATION`, six twists built only
from `GameSettings`: superflex, TE bonus, short bench, full point per catch, three receivers, RB/WR flex). The twist of the Monday a league opens is
frozen into the league row's existing `rules` JSON (`{"twist": {id, name, text, settings}}`, no new column; `docs/supabase_sim_twists.sql`, NOT RUN, only
adds `rules` where the commissioner file was never applied) and into its snapshot when it starts, so editing the list never changes a league that exists.
A database without the column opens leagues with no twist. Flag off: no twist is chosen, stored or sent; every answer is as before.

* `GET /leagues` and `GET /leagues/{id}` (lobby `league`, `league` of a started league), join: `twist: {id, name, text}` only when the league has one.
* `GET /leagues/rank` (flag on): `twists: {this: twist | null, next: {id, name, text, starts_on} | null}`; `this` is null in a Classic season.
* The lineup answer needs nothing new: its slots already come from the league (`SUPER_FLEX`, a third `WR`, `WRRB_FLEX`).

## Quick reactions in shared leagues (`SIM_REACTIONS_ENABLED`, default off)

`modules/sim/league_reactions.py` (routes in `league_api.py`), `docs/supabase_sim_reactions.sql` (NOT RUN anywhere yet). Ranked and friend leagues.
A person picks ONE short, fixed reaction for the matchup they are in. No free text, no emoji, no account id in any answer.

Off (the default): the three routes below answer 404, `GET /leagues/{id}` has no `reactions` field and the apps draw nothing. Reactions are
display data only: they are never events in the league log, never enter a digest, a result or a rank, so every ranked answer is the same with
the flag on or off (`tests/test_sim_reactions.py` checks the log tables are untouched and the home answer differs only by the added field).
Missing tables (`sim_league_reactions`, `sim_reaction_prefs`) hide the feature: the league page still answers without the field, and the routes
answer `reactions_unavailable`.

The list is owned by the server (ids are stable; send the id, never the text). Each has a part of the week it is for:

| id | text | when |
|---|---|---|
| `good_luck` | Good luck | before the game |
| `lets_go` | Let's go | before |
| `good_game` | Good game | after |
| `nice_win` | Nice win | after |
| `ouch` | Ouch | after |
| `lucky` | Lucky | after |
| `rematch` | Rematch? | after |

Where: your own game this week ("before") and last week's finished games ("after"). You react to the person you play; both of you see what
each sent (`mine`, `theirs` with the other seat's team name as the viewer reads it, so a hidden name stays "Team N"). Everybody in the league
gets `count` on every game of last week (how many of its two people reacted), nothing more. The apps show your game's two tags and one quiet
React control; they do not draw the league-wide count.

One reaction per person per matchup: a row per (league, week, seat). Sending another id replaces it, `reaction_id: null` takes it back (the row
stays so the change counter does). Sending the same id again is a no-op that answers ok (a double tap sends once). The seat owns the row: it
stays under the seat's team name after the person leaves or their account is deleted (`user_id` is set null). Both seats must belong to people
still in the league: AI GMs never react and cannot be reacted to (`opponent_is_ai`), and the apps draw no control for them. Rate limit: a
different answer inside 2 seconds is `slow_down`, and a matchup accepts at most 12 changes (`too_many_changes`).

`POST /v1/sim/leagues/reactions/mute` with `{"muted": true|false}` hides reactions for the caller: they see none (the block comes back with
`muted: true` and no matchups) and cannot send (`reactions_off`). It is one row in `sim_reaction_prefs`, not part of the account settings blob.

### `GET /v1/sim/leagues/{id}` (adds `reactions`)

```json
"reactions": {
  "options": [{"id": "good_luck", "text": "Good luck", "when": "before"}, "..."],
  "muted": false,
  "matchups": [
    {"week": 9, "when": "before", "home": "3", "away": "8", "count": 0, "you": true, "can_react": true,
     "choices": ["good_luck", "lets_go"], "mine": null, "theirs": null},
    {"week": 8, "when": "after", "home": "3", "away": "5", "count": 2, "you": true, "can_react": true,
     "choices": ["good_game", "nice_win", "ouch", "lucky", "rematch"],
     "mine": {"id": "good_game", "text": "Good game"}, "theirs": {"id": "nice_win", "text": "Nice win", "from": "Pike Street Owls"}},
    {"week": 8, "when": "after", "home": "1", "away": "2", "count": 1, "you": false, "can_react": false}
  ]
}
```

A game with no reactions and nothing to send (an AI GM across the table, a bye) is simply not listed.

### `POST /v1/sim/leagues/{id}/reactions`

Body `{"week": 9, "reaction_id": "good_luck"}` (`reaction_id` null takes it back). 200 with `{ok, reason, reactions}` (the new block above), or
`reason` one of `not_member`, `league_not_playing`, `reactions_off`, `no_matchup`, `opponent_is_ai`, `not_now` (an id for the other part of the
week), `slow_down`, `too_many_changes`, `reactions_unavailable`. 422 for a week that is not a whole number from 1 to 60 or an id that is not in
the list. `GET /v1/sim/leagues/{id}/reactions` answers `{ok, reason, reactions}` for a refresh (`league_not_found` for a non-member).

Web and app twins: `lib/simReactions.ts` (byte-identical, in `scripts/check_lib_twins.mjs`), `components/SimReactions.tsx`, drawn by the league
day page (`SimLeaguesContent.tsx`, `SimLeagueViews.tsx`).

## Usernames (`USERNAMES_ENABLED`, default off; `docs/supabase_usernames.sql`, NOT RUN anywhere yet)

`modules/sim/usernames.py`, `username_rules.py` (routes in `league_api.py`). The website and the app now ask (below); the server still enforces nothing. Off (the default): the routes
below answer 404 and no existing answer changes by a byte. With the tables missing, the routes answer `unavailable` and every other answer is served
without the field.

Rules: one per account, unique ignoring case, 3 to 15 characters (ASCII letters, digits, `_`), starts with a letter, no double or trailing `_`.
Shown with an `@` and in the capitals the person typed (the fields carry the name without the `@`; `handle` in `/usernames/me` has it). Chosen by the
person, never made from an email, a Sleeper name or a team name. Never in an answer: an email or an account id.

Only multiplayer and social actions should ask for one (joining or creating a league with other people, chat). Call `usernames.needs_username(user, store)`
there; it is False with the flag off, without storage, or when storage fails, so nothing is ever blocked by an outage. Single-player answers never change.
This slice blocks nothing yet.

| Route | What |
| --- | --- |
| `GET /v1/sim/usernames/me` | `username`, `handle`, `hidden`, `needs_username`, `can_change`, `can_change_at`, `free_correction_until`, `rules` |
| `GET /v1/sim/usernames/check?name=` | `available` true, or `reason` and a plain `message`. A taken name never says by whom and carries up to 3 free `suggestions` |
| `GET /v1/sim/usernames/suggestions` | up to 3 free names (two short neutral words joined by `_`, lower case, at most 15 characters), checked in one read |
| `POST /v1/sim/usernames/me` `{username}` | choose, change, correct or take an old name back; answers like `/me` |
| `POST /v1/sim/usernames/report` `{public_id}` or `{league_id, team_id}`, `reason` | report a username (reasons as for team names) |

A guest ("Continue as guest", `is_anonymous`) cannot check or choose a name: `account_required`. The pages ask for the account first, then the name.

Reasons: `account_required`, `too_short`, `too_long`, `bad_characters`, `bad_start`, `bad_underscore`, `not_allowed` (the name filter or the reserved list, also for look-alikes
such as `adm1n` or `fantasy_desk`; it never says which), `taken`, `unchanged`, `too_soon` (with `can_change_at`), `rate_limited`, `busy`, `unavailable`.

Changes: once every 30 days (the clock starts at a change, not at the first choice); a first choice can be corrected free for 24 hours (3 times, the clock
does not start). A hidden name can always be changed. The old name stays reserved 90 days; only its owner can take it back (that is a change like any other).
Only the capitals of the same name can be changed at any time.

Storage: one row per name (`sim_usernames`, primary key the name without capitals), so two people at once means exactly one insert wins; a reserved name is
claimed with one conditional update. Rate limits, each its own count (check 60 a minute and 1000 a day, suggestions 20 and 200, saving 10 and 100, reports 10 an hour) are rows with a unique
slot key, so several API processes share one count. Account deletion: `user_id` is `on delete set null` and a trigger turns the row into a 90 day reservation
with no `user_id`, no `reserved_for`, no capitals and no dates, so it cannot be linked to the person; nobody can take the name at once.

Reports: one reporter hides the name for themselves (it reads `Player`); 3 different reporters hide it for everybody until a founder decides. Founders:
`python -m modules.sim.league_moderation username list|hide <name>|keep <name>`. `keep` stops reports from hiding that name again.

Where `username` appears (only with the flag on, and only for people who have one; a hidden or reported name reads `Player`): the public profile, the ranked
leaderboard (entries and `you`), the lobby seats, the standings and the commissioner seat list of a league, the Daily board rows and the Gauntlet night board
rows. One read of `sim_usernames` serves a whole answer (plus one small read of the viewer's own reports), whatever the number of people; if it fails the
answer is served without usernames. Chat can use `usernames.lookup(store, viewer, user_ids)` the same way.

### The popup (web-next and mobile)

Text and logic live in one twin file, `lib/simUsername.ts` (same bytes on both sides). `requireUsername(action, buttonLabel)` (`useRequireUsername()`)
wraps the buttons that join or create a league with other people (ranked, friend, Gauntlet entry, an open seat, an invite link). With the flag off, or
when `GET /v1/sim/usernames/me` fails or answers 404, the action runs at once and nothing is shown. When `needs_username` is true the popup "Pick a
username" opens (a bottom sheet on a phone, a centered dialog on a computer); once a name is saved the same action carries on, exactly once, without a
second tap. Closing the popup cancels the action quietly. The server does NOT refuse a join without a username: the popup only asks. The profile has a
row to pick or change it (button "Save"), and `@username` shows under team names wherever the server sends `username`.

## The Gauntlet (`SIM_GAUNTLET_ENABLED`, default off; `docs/supabase_sim_gauntlet.sql`, NOT RUN anywhere yet)

The pages are built (web `/sim-gauntlet`, `/sim-gauntlet/night/N`; app screens `SimGauntlet`, `SimGauntletNight`; twin lib `lib/simGauntlet.ts`, fixtures `lib/simGauntletFixtures.ts`). One giant FREE tournament per rank season (`league_ranks.season_of`): nothing is sold, there is no cash or prize
of value. The champion's reward is a stored result (a finish per person); badges come later and will read it through
`gauntlet.yield_finished_result`. Code: `modules/sim/gauntlet_rules.py` (pure rules), `gauntlet.py` (worker, cuts, pool hooks),
`gauntlet_store.py`, `gauntlet_views.py` (the answers), routes in `league_api.py`. No second league engine: every pool is a shared league.

The approved picture (sheet C): "1,000 entered, 200 go on", a ladder 1,000, 200, 50, 10, 1, a pool table with a "Top 2 advance" line, "Day 10 of 14 . Free",
"Pool 37", a "Review lineup" button. Every number in it is a field below (`ladder`, `field`, `schedule.pool_day`, `you.pool.pool_no`,
`rules.summary`); the pool table is the existing `GET /leagues/{league_id}` answer for `you.pool.league_id`.

Off (the default): all six routes answer 404, `run_pass` and the worker do nothing extra (no `gauntlet` key in the pass answer, no query), and every existing
answer is byte for byte what it was (the ranked golden in `tests/test_sim_commissioner.py` is untouched). Missing tables hide the feature: the
routes answer 200 `{ok: false, reason: "gauntlet_unavailable"}` and the worker pass reports `gauntlet: {available: false}`; neither can stop a ranked or
friend league.

**SQL order.** Apply `docs/supabase_sim_leagues.sql` first (it makes `sim_leagues`, the members, events, ticks, checkpoints and snapshots every pool plays
on; `docs/supabase_sim_gauntlet.sql` then widens the `variant` check to allow `'gauntlet'`). Nothing else has to come first. Re-runnable, row level
security on, service role only, account deletion table by table at the bottom of the file.

### The rules as built

| Rule | Value |
|---|---|
| Season | one Gauntlet per rank season; sign-up opens that season's first Monday 00:00 UTC |
| Sign-up | free, one entry per person (`user_id` unique), a team name through the same name checks as a ranked league; closes 2 hours before the start (the pools are drawn then, so people can see their pool and set a draft queue); no sign-up change in the last minute before the draw |
| Minimum | 20 people (`MIN_ENTRANTS`). Fewer: the Gauntlet is put off, a status (`state: "put_off"`), not an error; nobody is put in a pool |
| Pools | `ceil(people / 10)` pools of 10 teams. The people are shuffled by a stored seed and dealt one at a time round the pools, so pool sizes differ by at most one person; AI GMs fill every empty seat |
| Pool stage | each pool is a league with `variant: "gauntlet"`, `ranked: false`, 10 teams, 14 regular nights: the same automatic draft (at the start), the same nightly tick at 01:00 UTC, the lineup sets itself when a person is away, an AI GM takes a seat after two missed nights |
| Start | Thursday 01:00 UTC of the first week; night 1 is a day later; pool night 14 is 14 days after the start |
| Cut 0 | after night 14 the top 2 of each pool go on (the existing standings order and tiebreakers: win percentage, points for, head to head, fewer points against, the fixed coin) |
| Knockout | 3 nights across ALL pools: a surviving team plays with its own pool roster and its score that night (the sum of its lineup's player points, the same sum the engine uses for a game) is its points; best scores go on |
| Ladder | `[F0, K1, K2, 1]` with `F0 = 2 * pools`, `K1 = min(F0 - 1, max(3, ceil(F0 / 4)))`, `K2 = min(K1 - 1, max(2, ceil(K1 / 5)))`. 1,000 people: 100 pools, 200, 50, 10, 1. 4 pools: 8, 3, 2, 1. 2 pools (the minimum): 4, 3, 2, 1. Always strictly falling, never ends early, never leaves nobody |
| Knockout ties | most important first, all fixed: higher night score (2 decimals); the better finish in the pool; more points across the pool nights; then a fixed hash of the Gauntlet seed, the night, the pool and the team. No coin flip a re-run could change |
| Last night | knockout night 3 is 17 days after the start (a Sunday 01:00 UTC), inside the rank season |
| AI GMs | they can advance; every count says how many people and how many AI GMs are in the field. A bot is never presented as a person (`is_person` is false, `ai_gms` is its own number) |
| Leaving | before the draw: free, the entry is deleted. After it: the team goes to an AI GM from the next night (the seat goes to autopilot as in ranked leagues), the person gets no finish and no longer sees the pool as theirs |
| Ranks | pool leagues are `ranked: false`: nothing finalises them, so they never reach ranks, ranked history, points or the leaderboard, and they never appear in `/leagues`, `/leagues/mine` or `/lobbies/mine`. A person can be in a ranked league and the Gauntlet at once |

Pool nights and knockout nights are the engine's weeks 1 to 17 (`season_days: 17`): weeks 15, 16 and 17 are knockout nights 1, 2 and 3. A pool never
plays or shows its own playoff bracket: its table is frozen after night 14, `playoff_status` on each standings row is `in` for the top 2 and `out`
for the rest (`playoff_seed` is null), `league.phase` is `regular`, then `knockout`, then `complete`, `tonight` is `{kind: "knockout"}`, and
`league.champion` is null. A pool whose teams are all out is closed (`status: "complete"`) when the cut is made.

### Times and the worker

All times are UTC instants (`2027-01-07T01:00:00Z`), never a clock time without a date. For season 0 (opens Mon 2027-01-04): sign-up opens Mon 00:00,
closes and draws Wed 23:00, pools start Thu 01:00, nights run 01:00 daily, pool night 14 is Thu Jan 21, knockout nights Fri Jan 22, Sat Jan 23, Sun Jan 24.

The league worker pass (`python -m modules.sim.league_worker`, the one-minute timer) does the rest when `SIM_GAUNTLET_ENABLED` is on:

1. opens the season's Gauntlet when missing (unique per season; two workers make one; nothing opens before rank season 0 or after a season's sign-up would be over);
2. while open, refreshes `entered_n` (so a read never counts every entrant);
3. at `closes_at`, puts it off (under 20) or draws: pool leagues (fixed ids: `uuid5(gauntlet id, pool no)`, `slot_key = gauntlet:<id>:<pool no>`), seats in
   batches, then marks it `playing` last. A draw that stopped halfway finds what it wrote. Pool drafts are spread over minutes (20 pools a minute) so one pass
   is never 100 drafts;
4. the ordinary league pass starts and ticks the pools (nothing new in `claim_due`); a pool's own tick writes its night's rows BEFORE its league row moves on
   (`gauntlet.after_tick`, from `league_core._bookkeep`): night 14 writes the pool's final table, a knockout night writes each surviving team's score. A pool
   does not play night N+1 until the cut of night N exists (`tick_gate`), and a pool with no team left stops;
5. the cut of a night is made only when EVERY pool still in has played it. It is a pure function of the stored rows; the cut row (unique per Gauntlet and
   night) is the commit point; its follow-up (results, closing dead pools, `cut_done`, champion) is idempotent and `cut_done` is written last. A pass killed
   anywhere resumes to the same rows (the tests kill a pass at each stage and compare every stored row with an unbroken run). A lagging pool holds the cut:
   `cuts: [{night, result: "waiting"}]` in the pass answer, and the page shows the night as not yet cut.

Two workers at once are safe: leases on pools (as for every league), unique keys on every row, conditional updates on `cut_done`.

### Tables

`sim_gauntlets` (one per season; `status` open, playing, complete, put_off; `entered_n`, `pools_n`, `teams_n`, `steps`, `counts`, `cut_done`, `champion`),
`sim_gauntlet_entrants` (who signed up: `entered` or `left`), `sim_gauntlet_scores` (night 0: each pool team's final table row; nights 1 to 3: each team's
score), `sim_gauntlet_cuts` (the ranked field of each cut, `order`, the first `keep` go on), `sim_gauntlet_results` (one finish per person). Pools are rows
in the existing `sim_leagues` with their members, events and checkpoints. Nothing else was added to an existing table.

### Finishes (stored results)

One row per person, written when they go out or win, never twice: `champion` ("Champion"), `final` ("Final 10" = reached knockout night 3, lost there; the number is
`steps[2]`), `night_2` ("Knockout night 2": went out on night 2), `night_1` ("Knockout night 1"), `pool` ("Pool stage"). Each carries `place` and `of` (place in the
last field they played: pool rank of 10, or rank of that night's field), the pool and pool rank, the pool record (pool finishes only) and the field counts
(`people_entered`, `teams`, `people_in_field`, `ai_gms_in_field`). People who left after the draw have none. `gauntlet.yield_finished_result(store, user_id, now)` returns
a person's unread finish to the ONE call that moves it from unread (`claimed_at` null) to read, and None to every later call, the same shape as
`daily_play.yield_finished_daily_result`; the routes never consume it, so the results page can always show it.

### Routes (all under `/v1/sim/gauntlet`, signed in; 404 when the flag is off)

Writes answer 200 `{ok, reason, message, ...}` in plain words, are safe to repeat and safe to double tap; a team name that is not allowed is 422 like a ranked
league. Answers contain no account id, no seed, no lineup. Names: a hidden or reported name reads `Team N` (N is the team id inside its pool), as in every league.

| Route | What |
|---|---|
| `GET /gauntlet` | the viewer's state: `state` one of `none`, `signup`, `waiting`, `pool_stage`, `knockout`, `finished`, `put_off`; `times`, `rules`, `field`, `ladder`, `schedule`, `you`, `next_night`, `champion`, `message` |
| `POST /gauntlet/enter` | `{team_name}` (optional; default "Your Team"). `ok` with `entered: true, changed`; reasons `gauntlet_not_open`, `gauntlet_put_off`, `signup_closed` |
| `POST /gauntlet/leave` | before the draw deletes the entry; after it hands the team to an AI GM. Reasons `starting_now` (the minute before the draw: "Try again in a minute"), `gauntlet_finished`. Leaving when not in is `ok` with `changed: false` |
| `GET /gauntlet/pool` | `{pool: {league_id, pool_no, name, team_id, team_name, status, day, next_due_at, started, advance_per_pool, pool_nights}}` or `reason: "no_pool"`; `league_id` is what the existing league home, lineup and players pages take |
| `GET /gauntlet/night/{1,2,3}?page=&page_size=` | the knockout night board, paged (size 1 to 50, default 25) with `me` (the viewer's own place, even off the page) and `cut_line`; reasons `night_not_found`, `night_not_ready` |
| `GET /gauntlet/results` | past Gauntlets, newest first: the champion team and the viewer's own finish |

Existing league routes work on a pool by `league_id` (home, lineup, free agents, commands, report-name). A pool is only ever shown to its members (a stranger gets
`league_not_found`, as for a friend league); `POST /leagues/{id}/leave` on a pool answers `leave_from_gauntlet`; `join` on a pool is refused. Name reporting works in a
pool exactly as in a ranked league (`POST /leagues/{league_id}/report-name`, three different people hide a name for everyone).

`state` fields: `field` is the honest count (`people`, `ai_gms`, `teams`, `pools`; `basis` is `signup` while open (a projection, `projected: true`, refreshed each minute, `counted_at`),
`draw` after the draw, `cut` after the first cut, when it counts who is still in). `ladder` is the picture's steps `pools, night_1, night_2, night_3, champion`, each
`{key, label, teams, people, ai_gms, status: done|current|upcoming, projected}` (`people` and `ai_gms` are null until a cut has counted them; an under-minimum field has no ladder).
`you.status` is `not_entered`, `entered` (sign-up), `in_pools`, `alive` (through a cut), `out`, `left`, `champion`, `put_off`; `you.pool` is the pool block above; `you.pool_result` is `{rank, wins, losses,
ties, advanced}` once the pools are cut; `you.finish` is the stored result. `next_night` says what the next cut is and when.

Example, a 1,000 person Gauntlet on pool night 14, signed in as a person in pool 73 (the picture's numbers):

```json
{
  "ok": true,
  "reason": "",
  "state": "pool_stage",
  "season": 0,
  "name": "The Gauntlet",
  "free": true,
  "times": {
    "opens_at": "2027-01-04T00:00:00Z",
    "closes_at": "2027-01-06T23:00:00Z",
    "starts_at": "2027-01-07T01:00:00Z",
    "first_night_at": "2027-01-08T01:00:00Z",
    "pool_stage_ends_at": "2027-01-21T01:00:00Z",
    "knockout_at": [
      "2027-01-22T01:00:00Z",
      "2027-01-23T01:00:00Z",
      "2027-01-24T01:00:00Z"
    ],
    "ends_at": "2027-01-24T01:00:00Z"
  },
  "rules": {
    "pool_size": 10,
    "pool_nights": 14,
    "advance_per_pool": 2,
    "knockout_nights": 3,
    "min_entrants": 20,
    "team_name_max": 40,
    "free": true,
    "steps": [
      200,
      50,
      10,
      1
    ],
    "summary": "Top 2 of each pool go on. Then 3 knockout nights."
  },
  "field": {
    "people": 1000,
    "ai_gms": 0,
    "teams": 1000,
    "pools": 100,
    "projected": false,
    "people_entered": 1000,
    "basis": "draw",
    "counted_at": null
  },
  "ladder": [
    {
      "key": "pools",
      "label": "Pools",
      "teams": 1000,
      "people": 1000,
      "ai_gms": 0,
      "status": "current",
      "projected": false
    },
    {
      "key": "night_1",
      "label": "Night 1",
      "teams": 200,
      "people": null,
      "ai_gms": null,
      "status": "upcoming",
      "projected": false
    },
    {
      "key": "night_2",
      "label": "Night 2",
      "teams": 50,
      "people": null,
      "ai_gms": null,
      "status": "upcoming",
      "projected": false
    },
    {
      "key": "night_3",
      "label": "Night 3",
      "teams": 10,
      "people": null,
      "ai_gms": null,
      "status": "upcoming",
      "projected": false
    },
    {
      "key": "champion",
      "label": "Champion",
      "teams": 1,
      "people": null,
      "ai_gms": null,
      "status": "upcoming",
      "projected": false
    }
  ],
  "pools": 100,
  "champion": null,
  "you": {
    "entered": true,
    "left": false,
    "team_name": "Team 7",
    "status": "in_pools",
    "pool": {
      "league_id": "daf3d6b8-9391-5108-84ff-749fa02fe146",
      "pool_no": 73,
      "name": "Gauntlet pool 73",
      "team_id": "4",
      "team_name": "Team 7",
      "status": "playing",
      "day": 14,
      "next_due_at": "2027-01-07T01:03:00Z",
      "started": true,
      "page": "league_home"
    },
    "alive": true,
    "pool_result": null,
    "finish": null
  },
  "schedule": {
    "pool_day": 10,
    "pool_nights": 14
  },
  "next_night": {
    "night": 0,
    "label": "Pool stage ends",
    "at": "2027-01-21T01:00:00Z"
  },
  "message": "Pool stage: top 2 of each pool go on."
}
```

Enter, repeat (a double tap), and closed:

```json
{
  "ok": true,
  "reason": "",
  "entered": true,
  "changed": true,
  "team_name": "Pike Street Owls",
  "entrants": 1,
  "message": "You are in The Gauntlet."
}
```
```json
{
  "ok": true,
  "reason": "",
  "entered": true,
  "changed": false,
  "team_name": "Pike Street Owls",
  "message": "You are in The Gauntlet."
}
```
```json
{
  "ok": false,
  "reason": "signup_closed",
  "message": "Sign-up for The Gauntlet has closed."
}
```

Put off (a status, 12 people entered, 20 needed): `state` is `put_off`, `put_off: {needed: 20, entered: 12}`, `message` says so in plain words and `you.status` is `put_off`.

Leave after the pools are drawn:

```json
{
  "ok": true,
  "reason": "",
  "left": true,
  "changed": true,
  "message": "You are out of The Gauntlet. An AI GM runs your team from the next night."
}
```

Knockout night board, provisional while the night is being played (`final: false`, `advanced: null`, 150 of 200 teams scored; a team not yet scored has `score: null` and sorts last), then final after the cut (`cut_line.score` is the lowest score that went on, `next_best_out` the best score that did not). `rank` is the position in the whole field, `pool_rank` the team's finish in its pool, `line` is `advance` or `out`:

```json
{
  "ok": true,
  "reason": "",
  "night": 1,
  "label": "Knockout night 1",
  "final": false,
  "played": 150,
  "field": 200,
  "keep": 50,
  "cut_line": {
    "after_rank": 50,
    "score": null,
    "next_best_out": null
  },
  "at": "2027-01-22T01:00:00Z",
  "total": 200,
  "page": 1,
  "page_size": 3,
  "items": [
    {
      "rank": 1,
      "pool_no": 4,
      "team_id": "6",
      "name": "P4 T6",
      "is_person": true,
      "is_you": false,
      "score": 149.9,
      "pool_rank": 2,
      "advanced": null,
      "line": "advance"
    },
    {
      "rank": 2,
      "pool_no": 3,
      "team_id": "4",
      "name": "P3 T4",
      "is_person": true,
      "is_you": false,
      "score": 146.48,
      "pool_rank": 2,
      "advanced": null,
      "line": "advance"
    }
  ],
  "me": null,
  "people": null,
  "ai_gms": null
}
```
```json
{
  "ok": true,
  "reason": "",
  "night": 1,
  "label": "Knockout night 1",
  "final": true,
  "played": 200,
  "field": 200,
  "keep": 50,
  "cut_line": {
    "after_rank": 50,
    "score": 108.47,
    "next_best_out": 105.54
  },
  "at": "2027-01-22T01:00:00Z",
  "total": 200,
  "page": 1,
  "page_size": 3,
  "items": [
    {
      "rank": 1,
      "pool_no": 4,
      "team_id": "6",
      "name": "P4 T6",
      "is_person": true,
      "is_you": false,
      "score": 149.9,
      "pool_rank": 2,
      "advanced": true,
      "line": "advance"
    },
    {
      "rank": 2,
      "pool_no": 85,
      "team_id": "1",
      "name": "P85 T1",
      "is_person": true,
      "is_you": false,
      "score": 146.94,
      "pool_rank": 2,
      "advanced": true,
      "line": "advance"
    }
  ],
  "me": null,
  "people": 200,
  "ai_gms": 0
}
```

Results (a champion of a 20 person Gauntlet; `record` is null for knockout finishes):

```json
{
  "ok": true,
  "reason": "",
  "results": [
    {
      "season": 0,
      "name": "The Gauntlet",
      "status": "complete",
      "finished_at": "2027-01-24T01:00:00Z",
      "people_entered": 20,
      "teams": 20,
      "pools": 2,
      "steps": [
        4,
        3,
        2,
        1
      ],
      "champion": {
        "pool_no": 1,
        "team_id": "6",
        "name": "Team 12",
        "is_person": true,
        "is_you": true,
        "score": 117.32
      },
      "you": {
        "season": 0,
        "finish": "champion",
        "label": "Champion",
        "place": 1,
        "of": 2,
        "pool_no": 1,
        "pool_rank": 1,
        "team_name": "Team 12",
        "record": null,
        "counts": {
          "people_entered": 20,
          "teams": 20,
          "people_in_field": 2,
          "ai_gms_in_field": 0
        }
      }
    }
  ]
}
```

### Scale and reads

A page never loads a pool's game state. Reads per answer, every `select` counted (in-memory backend, 1,000 people in 100 pools, knockout night 1 being played, viewer on the
board): `GET /gauntlet` 7, `/pool` 3, `/night/1` 6, `/results` 2 to 4; the same numbers as for a 20 person Gauntlet, so nothing grows with the number of pools
(`test_a_page_reads_a_bounded_number_of_rows_however_many_pools_there_are`). The cut reads the pools' league rows (25 per read), the stored night rows (200 pools per read) and the
members of the pools in the field, and takes about 0.2 seconds at 1,000 teams (in-memory).

Measured once, in-memory backend, synthetic player pool, one process, 1,000 people in 100 pools (a full Gauntlet, sign-up to champion, no errors): the draw 0.2 s; starting the pools
9 to 31 s per pass of 20 pools (6 passes); one pool night for all 100 pools 46 to 87 s per pass; knockout night 1 (100 pools) 67 s, night 2 (45 pools) 32 s, night 3 (8 pools) 5 s;
each cut about 0.2 s. The in-memory backend scans its lists on every read, so these grow as the tables fill and are pessimistic; the engine's own cost is about 0.16 s per pool and night
(2 pools, 0.33 s a pass). A night for 100 pools is therefore well inside the 120 second lease on a real database only if a tick takes under about a second; a slower night simply continues in the
next passes (leases lapse and are re-claimed, ticks are idempotent), it never double plays.

Known limit: the cut waits for EVERY pool. A pool that never plays its night (a stuck runner) holds the whole Gauntlet at that night until it does; the worker pass shows it as
`waiting`. There is deliberately no timeout that would cut without it.

## Earned card styles (`SIM_CARD_STYLES_ENABLED`, default off; `docs/supabase_sim_card_styles.sql`, NOT RUN anywhere yet)

Looks only: a style never changes play, a rank, a result or a price. Nothing is sold, no store, no packs. The card is the person's own Sim team (generated crest and
team name); AI GMs never have a style. The server alone decides what is unlocked (`modules/sim/card_styles.py`, one `STYLES` table); the client only sends the id it wants.

* Styles: `starter` (everyone), `bronze`, `steel` (Silver), `gold_edge` (Gold), `platinum`, `diamond` (the BEST total ever reached, so the season reset never takes one back),
  `gold_foil` (Pro, while Pro is active), `daily_champion` (a counted Daily Season result with finish `champion`), `gauntlet_champion` (a stored Gauntlet result with finish `champion`).
* The card shows the saved choice while it is unlocked, otherwise the best EARNED style. If Pro ends, Gold foil falls back to that and returns with Pro (the choice is kept).
  Other people's cards use the plan as the server last verified it (`sim_card_styles.pro`, refreshed when the owner reads or sets), because a plan is not readable across accounts.
* `GET /v1/sim/leagues/card-styles`: `{ok, styles:[{id, name, how, need, state: chosen|unlocked|locked, pro_only}], chosen, saved, looks_only, label, plan_checked}`.
* `POST /v1/sim/leagues/card-styles {style_id}`: idempotent. `style_locked` (with the plain reason in `message`), `unknown_style`, `plan_unverified` (a plan that cannot be read is never read as Free).
* Both answer 404 with the flag off, `card_styles_unavailable` when the table is missing (the section hides), `card_styles_failed` when a read fails (say so, Try again).
* With the flag on: the public profile gains `card: {id, name}` and, for a Gauntlet title, a `gauntlet_champion` badge; leaderboard entries gain `card` (two batched reads per page, never one per
  row); the Gauntlet state gains `prize`. With the flag off none of these keys exist and every answer is unchanged.

## Real NFL weeks (`REAL_LEAGUES_ENABLED`, default off; `docs/supabase_real_leagues.sql`, NOT RUN anywhere yet)

Slice 1 of leagues with friends on real NFL scores: a shared league whose weeks are the NFL's, scored from real stat lines, server only. There is no route and no screen
yet; a real league is a `sim_leagues` row with `real_season` set (created by a later slice). With the flag off the worker holds such a row untouched and every other league answers as before.

- **Calendar** (`modules/sim/real_clock.py`): from the `nfl_games` rows it gives each week's first kickoff, every team's kickoff, the byes (read from the schedule) and the settle moment:
  the first Wednesday 6:00 AM America/New_York that is at least 30 hours after the last kickoff (daylight saving follows the time zone). A week that is not complete does not settle: a game
  that is not final (`game_not_final:<id>`), stats not loaded or a team's stats missing (`stats_not_loaded`, `stats_missing:<TEAM>`) keep it waiting, re-checked every 15 minutes, and the
  league row's `real_phase` says why. Nobody settles a week early: the commissioner's clock tools, a command and a direct call all meet the same check. A game officially cancelled
  (`status = cancelled` with a reason) does not hold the week; its players score 0 and are marked `cancelled`.
- **Scoring** (`modules/sim/real_week.py`): `settle_real_week` scores every pool player from one frozen `WeekSnapshot` with `fantasy_scoring_engine` and the league's own scoring settings
  (its custom blob, or its preset plus the kicker and defense table and tight end premium), never clips a negative score, and writes one `week_scored` event in the existing shape, so
  standings, the bracket, awards and recaps work unchanged. The event also carries `real`: source, retrieval time, snapshot fingerprint, when it settled, the byes, cancelled games and, per rostered player,
  `played`, `bye`, `no_line` (his team played and he has no stat line) or `cancelled`. A settled week is the log: a later correction never changes it. Then `open_real_week` opens the next
  week (waivers, AI trades, lineups) with the same two helpers the nightly sim week uses (`game_engine._week_moves`, `_close_week`), so `run_week` output is unchanged byte for byte.
- **Data** (`modules/sim/real_data.py`): `FileSource` (nflverse files, tests and backfills) and `TableSource` (`nfl_games`, `nfl_week_stats`, insert-only, a correction is a new row with a new fingerprint,
  a row that does not hash to its own fingerprint is never scored). Only nflverse data (CC BY 4.0); player identity is the gsis id and a team defense is `DEF:<TEAM>`. The week's stats are read only
  once the clock allows the week to settle.
- **AI GMs** use public numbers only: the frozen pool, standings, real scores of weeks already settled and real byes. A real league's snapshot has no scoring model and no simulated defense, injury,
  depth-chart or usage model.
- **Worker**: `python -m modules.sim.league_worker` with `REAL_LEAGUES_ENABLED=1` also settles due real leagues. Two workers at once settle a week exactly once (the lease, then the log's seq rule).
- **Not in slice 1**: per-player lineup locks at kickoff (until then a lineup can change until 5 minutes before the settle moment), real injury and status feeds, the full player pool builder,
  creating and joining a real league, the live draft room, screens.

Proof: `tests/test_real_week_replay.py` replays 2025 weeks 1 to 17 for a 12 team league with a fake clock from a small attributed nflverse fixture (`tests/fixtures/real_week/`).

### Real leagues: waivers and mid-week trades (slice 5, server only)

- **Claims.** A manager puts claims in all week with the usual `claim` command (`add`, `drop`, `start_slot`, and `bid` in a bidding league). They run once, right after the week settles,
  in the Commissioner's waiver rule (`worst`, `rolling` or `bidding`, frozen into the snapshot like every friend league; ties, minimum bid 0, the budget checked again at every claim, a won claim
  sends a rolling team to the back). Free pickups between runs are a switch (below). The answers to `claim` and `cancel_claim`, `GET /leagues/{id}/lineup`, `.../free-agents` and `.../transactions`
  carry `claims_run_at` (ISO, UTC, the week's settle moment from the schedule) and `claims_run_text` ("Claims run on Wednesday, October 15 at 6:00 AM Eastern, right after week 6 settles. There are no free agent pickups before then.").
- **Results.** Every claim gets a result row in the recap of the week that just settled (`recaps[week].waivers`, additive: the keys are the ones the sim week writes plus `text`), written by one
  `real_recap` event. `reason` is one of `taken`, `drop_not_owned`, `roster_full`, `over_budget`, `no_team`, `drop_in_trade`, `held`. `text` is plain: "Outbid: another team got X with a bid of 30."
  (the winner's paid bid is already public; a loser's own bid is never repeated), "Another team was ahead of you in the claim order...", "Another team with a worse record got X first.",
  "Tied at 7: the team lower in the standings got X.", "Your roster was full...", "... was no longer on your roster...", "... is in a trade you accepted that goes through when the week settles...",
  "... already played this week, so this claim waits for the next waiver run." (a late settle). A claim with a result leaves the queue, so a repeated or resumed settle never runs it twice.
  `GET .../transactions` reads the same rows (`last_night` is the run that opened the current week).
- **Checked again at the run.** The player is still free and still on an NFL team, the dropped player is still on the roster and not in a trade somebody accepted that is still waiting, the roster
  stays legal, the budget covers the bid. A claim is also refused when it is put in if its dropped player is in such a trade (`player_in_trade`) or its player has no team.
- **Players.** Free agents are the pool's players nobody owns. A player the NFL cut (roster status `CUT`, `TRC`, `W`, `WAI`) keeps his fantasy owner and shows `team: ""` and `status: "out"`; if nobody
  owns him he is not claimable and no AI GM signs him. A player on an NFL roster (active, reserve or inactive) whom the pool does not have becomes claimable when the next week opens, never earlier: the
  `real_teams` event of the opening carries his row (name, position, team, age, and the replacement level of his position as his number, the 20th percentile of the pool at that position) under `signed`, and
  every snapshot of the league gets him from the log (`GameState.real_added`, `game_state.register_players`). A player who changes NFL teams is judged by both teams until the week settles.
  Nobody can drop, trade or lineup a player whose game started, so his points stay with the team that had him; a claim on a player who already played cannot count those points because claims run after the week is frozen.
- **Trades.** Accepting is allowed any time before the deadline. If a player in the trade already played this week (either side), the trade is agreed and `accept` answers `status: "held"`, `held_until` (ISO) and `held_text`
  ("A.J. Brown already played this week, so this trade goes through when week 6 settles on Wednesday, October 15 at 6:00 AM Eastern."); the row waits in the review state with `review_result: "held"`
  (no new column or status), the trade centre shows `held: {until, text}` instead of `review`, and the Commissioner has nothing to approve or veto (`not_in_review`). The settle puts it in the log AFTER the week is
  scored and BEFORE the claims run (`friend_trades.before_week`, also used for trades the Commissioner had not answered yet, so the review window ends at the settle at the latest, as "when the next game is played" does in the sim).
  A late settle holds it again if a player in it has a game of the new week that already started. The deadline is an NFL week number: the deadline week takes offers and accepts until it settles, a trade agreed in time
  goes through at that settle although the next week is past the deadline, and a bye is just a week in which a team's players are never locked. Offers still die when the second week after them has settled.
- **AI GMs** claim after the settle with the same public numbers as before (the frozen pool, standings, byes, the injury list in the log), never a result of the week that opens or later; on a bye week their lineups
  have nobody on his bye when a player who can play is on the bench. In a late settle they make no claim or trade.
- **Replays.** Every fact a decision used is in the log (`real_teams` with `signed`, `waiver_claim`, `waiver_result`, `real_recap`, `trade`), so folding the events with a snapshot that never heard of a new signing gives the
  same rosters, points, budgets and digest. Digest: a league without signings has the same digest as before (`real_added` is left out while empty).

### League switches and free pickups (friend leagues and real leagues; no SQL)

Three commissioner switches, all default ON, in `rules` only when OFF (a lobby, league row or answer that never changed one is exactly what it was):

- `ai_takeover` "AI GM takes over for people who are away". ON: as always (an AI GM runs a seat after 2 missed weeks in a row, or when its person leaves). OFF: nobody touches a seat that ever had a person once it is away or gone: no pickups, drops, claims or trades by an AI, ever; the seat stays as it is. A person who leaves or is removed leaves an open team (`state: "open"`, `untouched: true`, in the open seats list) until a new person takes it with the league code or the commissioner closes the seat (`POST .../commissioner/teams/{id}/close`), which hands it to an AI GM that keeps it whatever the switch says (`hand: true` on the `seat_set` event; `hand-to-ai` while OFF does the same). A seat already run by an AI GM when the switch goes OFF becomes untouched (and is opened); AI GM teams that never had a person are not affected. Switching ON again gives the seats back to their AI GM (except handed ones).
- `best_lineup` "Best lineup every week". ON: as always (a person who set no lineup for the week gets the best available players, no injured or bye players). OFF: their last lineup stays (only an empty slot is filled). A lineup a person set for the week always wins. Independent of `ai_takeover`.
- `free_pickups` "Free pickups after waivers" (real leagues only; refused with 422 elsewhere).
- `ai_team_trades` "Trades between AI GMs". ON: as always (AI teams make deals with other AI teams before the trade deadline). OFF: no deal between two AI teams; an AI GM still makes its own waiver claims and keeps its AI GM label. Default ON in a simulated friends league and in a solo game, default OFF in a real NFL league (`friend_rules.ACTS_BY_ITSELF`, so a real league writes it OFF into its log when it opens; a log from before it reads it as ON and replays unchanged). It covers only AI team to AI team deals: an AI team's answer to a person's offer and the offers an AI team makes to a person are not read from it (in a real league neither exists: an offer to an AI team is refused with `ai_trades_not_available`, and no AI offers to people are made). It is not the person's own "AI can trade my players while I'm away" choice (`ai_trades` in `my-settings`); that choice now shows `by_commissioner` when this switch is off. Counts from the next game that runs.

**Where they are read.** `rules.ai_takeover|best_lineup|free_pickups` = `{label, current, text}` (the long `detail` is in `options`) (plus `editable` and `choices: [{id: true|false, text}]` for the commissioner) on the lobby view (so before joining), `friend.rules` on a started league (its `current` is read from the league log), `friend.commissioner.switches`, `GET /lobbies/options` (`switches`) and the real preview (`rules.<key>` text). `free_pickups` is only there for a real league. Seats in `friend.commissioner.seats` carry `untouched`.

**Changing them.** Lobby: `POST /lobbies/{code}/settings` with `ai_takeover`, `best_lineup`, `free_pickups` booleans (change log line in `changes`). After the start: `POST /leagues/{id}/commissioner/rules` with any of the booleans (commissioner only; answer `{changed, switches, takes_effect}`). Each change is one `league_switch` event in the league log (`key`, `value`; the lobby's OFF values are the first events of the log), and one line in the change log ("The commissioner turned Best lineup every week off. It counts from the next game that runs."). A change counts from the next game that runs (free pickups: right away); games already played never change, and a replay gives the same league because every decision reads the log. `state.switches` is `{key: false}` for each OFF switch and is left out of the digest while empty.

**Free pickups (real leagues, server only).** `POST /leagues/{id}/commands` `{kind: "pickup", command_id, expected_week, add, drop?, start_slot?}`. After the weekly run a player nobody owns joins the roster at once, first come first served, until his own team's kickoff (the same per-player lock as lineups). Nothing is paid whatever the waiver rule. A pickup counts as being here. Answer `{added, dropped}`; refusals (200, `ok: false`): `pickups_off`, `player_taken` (the log's next-number gate decides two people adding one player at the same instant: one owner), `on_waivers` (dropped since the last weekly run, or his game has started: claims only until the next run), `player_locked` (the named drop's game has started), `roster_full` ("Name a player to drop."), `no_team`, `week_locked` (the settle cutoff), `player_in_trade`. Players released (cut, dropped by a claim or a trade) are in `state.waived` until the next `week_advanced`, then free. The `claim`/`cancel_claim` answers and the lineup answers carry `claims_run_text` (now says whether pickups are on) and `free_pickups: true|false`. A simulated friend league answers `pickup` with `not_available` and its waivers run exactly as before.

### Real leagues: playoffs and the end of the season (slice 6, server only)

- **Calendar.** NFL weeks 1 to 14 are the regular season and the playoff rounds follow (weeks 15 to 17 at most, from the league's own `playoff_teams`: 4 teams play 2 rounds and end after week 16, 6 or 8 teams play 3).
  Week 18 is never used. Seeding, byes for the top seeds and the bracket are the engine's, unchanged. League sizes are the friend sizes (8, 10, 12, 14).
- **Rules text, before it matters.** `real.layout.rules` (lobby, preview and the commissioner's `options` layouts) is a list of `{key, text}`: `ties`, `postponed`, `byes`, `away`, `corrections`, `season_end`, in plain words.
- **Ties.** A regular season tie stands as a tie in the standings. A tied playoff game goes to the better seed (the engine's rule). The week's recap has `ties: [{home, away, winner, pts, text}]` for every playoff game it decided
  ("Tied at 101.50: Team A (seed 2) goes through over Team B (seed 4) because a tied playoff game goes to the better seed."). The `real_recap` event carries it.
- **Moved games.** Locks follow the schedule row, so a game moved inside the week locks at its new kickoff and the settle moment follows the last kickoff. A game that is not final and kicks off more than 6 days after the week's first
  kickoff (`real_clock.WEEK_WINDOW_DAYS`) is postponed: the week does not wait for it, its players score 0 (their outcome in `week_scored.real.players` is `postponed`, and a line the stats file may hold is ignored), `real.postponed` has the plain
  note and the recap has `notes`. A game the schedule moves to another week is in that week only, so it never counts twice. A cancelled game scores 0 and never blocks a settle (unchanged).
- **Byes.** `GET /leagues/{id}/lineup` and the answer to a `lineup` command carry `bye_warnings: [{slot, player_id, name, text}]` for each starter on a bye. Nothing is changed for a person. An automatic lineup (an AI GM seat, or a lineup nobody set by
  hand) never starts a player on a bye when another player can start in his place.
- **People who stop playing.** Two weeks in a row with no command in the regular season hands the seat to an AI GM (labelled), and any command takes it back (the friend league rule, counted in weeks). Nobody is handed over during the playoffs: the settle
  of a playoff week does not move the count.
- **Corrections.** A settled week is read once. A later stat correction never changes it (the rules text says so).
- **Season end.** The final settle writes `season_complete` (champion), the standings, awards and history work as in every friend league, the league row becomes `status: complete` with `next_due_at` empty (the timer never looks at it again). A command
  answers `reason: "season_over"`, message "The season is over, so claims, lineups and trades are closed."; trades answer `league_complete` ("The season is over."); `claims_run_at` is not sent.

Proof: `tests/test_sim_real_playoffs.py` replays the full 2025 season for 8, 10 and 12 teams to a champion (and again from the log alone to the same digest), plus each rule above and a crash and restart at every playoff settle.

### Real and friend leagues: the live draft room (slice 7; `docs/supabase_real_draft.sql`, NOT RUN anywhere yet)

Behind the flags that already gate the league (`SIM_FRIEND_SHARED_ENABLED`, and `REAL_LEAGUES_ENABLED` for a real league), off by default. A ranked league never has a room (`league_not_found`); a league whose draft is `auto` answers
`draft_not_available`. The automatic draft (queues, one step at the start) is unchanged and stays the default; a lobby that never chose a live draft stores nothing and every existing answer is byte for byte what it was.

**Choosing it (commissioner, lobby, until the lobby starts).** `POST /lobbies/{code}/settings` (and `POST /real-leagues/{code}/settings`) take `draft`:
`{"type": "live" | "auto", "start_at": "2027-08-29T00:00:00Z" | "start_local": "2027-08-28 20:00" (Eastern), "seconds": 30 | 60 | 90 | 120}` (default 90). A live draft needs a start time. `start_local` is Eastern wall time and follows daylight saving: a time that does not
exist (clocks forward) or happens twice (clocks back) is refused, as is an ISO time with no zone. A start time must be at least 2 minutes ahead and within a year, and in a real league the draft has to be able to finish before the season's first kickoff with every pick taking its
whole clock (teams x rounds x seconds); otherwise 422 with a plain message. `draft_order` (random by default, or set by the commissioner) is the existing lobby rule. `rules.draft` in the lobby view (only when live) is
`{type, text, seconds, start_at (ISO UTC), start_text ("Saturday, Aug 28 at 8:00 PM ET"), editable}`; the change log says what changed. Starting a lobby whose draft time has passed answers `draft_time_passed`.
`GET /leagues/draft/options` and `GET /real-leagues/draft-options` (the latter adds `first_kickoff_at`) list the choices.

**The room** is the same shared log. The timer opens it right after the lobby starts (seats dealt, `draft_open`, state `scheduled`; the league row stays `status: "open"` and the league home shows `draft: {type, text, seconds, start_at, start_text, room}`).
States: `scheduled`, `live`, `paused`, `complete`. Snake order. When the last pick is in, the same write holds week 1 (lineups, offers, `draft_complete`) and the league starts exactly as after an auto draft (a friend league plays week 1 one week length later; a real league follows its calendar).

All under `/v1/sim/leagues/{id}/draft`, members only (a stranger gets `league_not_found`), 200 with `{ok, reason, message?}`, 422 for a malformed body, 429 (`rate_limited`) over 120 reads a minute or 30 writes per 10 seconds per person:

| Route | What |
|---|---|
| `GET /draft?q=&pos=&page=&page_size=` | the room: `state`, `seq`, `now` (server epoch seconds) and `now_iso`, `draft` (`seconds`, `start_at`, `start_text`), `clock`, `teams` (`team_id`, `name`, `is_you`, `is_ai`, `label` "AI GM" for every AI seat, `here`, `auto`, `ref`), `order`, `picks` (`n`, `round`, `pick_in_round`, `team_id`, `player`, `auto`), `next` (the next 8 picks), `here`, `you` (`team_id`, `auto`, `missed_in_a_row`, `on_the_clock`, `roster`, `counts`, `needs`, `flex_open`), `my_queue`, `best` (`items` with `fits` and `queued`, `total`, `page`), `commissioner` (`is_host`, `can`), `league_started` |
| `GET /draft/poll?since=<seq>&have=<picks held>` | light: `state`, `seq`, `now`, `clock`, `changed`; when `changed` also `picks` (from index `picks_from`: 0 means replace the whole list, sent when a pick was taken back since `since`), `my_queue`, `you`. Costs 3 reads (league, your seat, the log's tail) however many people are in |
| `POST /draft/pick` `{command_id, pid}` | only the seat on the clock; answers `{n, pid, seq, duplicate}`; reasons `not_your_turn`, `time_ran_out`, `draft_not_live`, `draft_paused`, `draft_over`, `player_taken`, `unknown_player`, `lineup_needs`, `position_limit` |
| `POST /draft/queue` `{pids}` or `{op: add\|remove\|move, pid, to?}` | before and during the draft; players taken by others drop out |
| `POST /draft/auto` `{on}` | your own autopick |
| `POST /draft/settings` `{seconds?, start_at?, start_local?, draft_order?}` | commissioner, until the draft starts |
| `POST /draft/pause`, `/resume`, `/undo`, `/add-time` `{seconds: 30 \| 60}`, `/start` | commissioner; undo only while paused; time once per pick; `start` only when everybody is in the room (`not_everyone_here` with `waiting_for`) |

`clock` is `{pick, round, pick_in_round, team_id, ends_at (epoch), ends_at_iso, seconds_left, paused_seconds_left, seconds, time_added, short_clock}`; a page corrects its own clock from `now`.

**The clock.** Every moment is stored in the event (`at`), never read from the wall clock when replayed. The clock is judged on every read and write and by the minute timer; each of them writes whatever was due, each event stamped with the time it was due, so any of them writes the same log and a long
gap is caught up in one write (tests compare read, write and timer on the same log). An expired pick is made for the person: their queue first, then the best player that fits (`via: "clock"`). Missing 2 picks in a row (`draft_room.MISS_LIMIT`) puts a person on autopick (`via: "auto"`, a 3 second pause) until their
own next action (a pick, a queue change or the toggle). AI GM seats pick 3 seconds after the pick before. A pause keeps the remaining time and ends by itself after 6 hours. A real league's room carries `finish_by`, the first kickoff: no clock, added time or pause runs past it, and picks still open then are made at that moment. Roster rules are the draft's own: a team can always still fill its starting lineup, and caps and the
kicker/defense rules apply. If nobody shows up, every pick is made by the clock and the draft still finishes.

**Events** (`draft_room.py`): `draft_open`, `draft_config`, `draft_order`, `draft_go`, `draft_pick` (adds `at`, `via`), `draft_pause`, `draft_resume`, `draft_extra`, `draft_undo`, `draft_auto`. `GameState.room` is None (and out of the digest) in every league that drafts in one step. Commissioner actions also write a
line to the change log. "Who is here" is a light heartbeat row (`sim_draft_presence`), not an event; without that table the room works and `here` is null.

Room rows (`best.items`, `my_queue`, the picks) also carry the public `age`, `projection` (points a game) and `bye_week`; a pick row carries `value_over_adp` (pick number minus ADP, rounded; never the ADP itself). `draft` also carries the roster shape the screens draw: `slots`, `rounds`, `roster_limit`, `bench`.

The pages: the site draws the room at `/sim-leagues/{id}/draft` and the app at the `SimLeagueDraft` screen, both from the SOLO draft's parts through one adapter (`lib/simLeagueDraft.ts`, a byte-identical twin on both platforms). They use the server's `now` for the clock (not the device clock), read `/draft/poll` only while visible (2 s live, 4 s paused, slower before the start, doubling to 30 s on errors, at least 15 s after a 429), and send each pick once with its own `command_id`.

Not built: a person who leaves during the draft keeps being played by the clock (2 misses, then autopick) until the season starts.

Proof: `tests/test_sim_live_draft.py`.

### A real league through the solo screens (`/leagues/{id}/game/...`, pages on web and app)

`league_game_view.is_supported` now accepts a real league (only a Gauntlet pool is still refused). The same builders answer; `real_week.decorate` (one copy of the answer per request, the memoised answers are never changed) then
takes the simulated model off and puts the real week on. Sim friend leagues, Ranked, Gauntlet and solo answers do not change (`decorate` only runs when the league row has `real_season`).

* **Taken out** of every player row: `projection`, `next_projection`, `ros_mean`, `floor`, `ceiling`, `adp`, `role`, `projection_note`, `projection_week`, `grade`, `grade_range`, `grade_uncertain`, `attributes`, and `headshot_id` is `null` (initials and our own helmets only).
  On teams, matchups and the season arc `you_projection`, `opp_projection`, `your_projection`, `opponent_projection`, `projection`, `win_prob`, `projected_total`, `odds`, `odds_note`, `power_rank`, `strength`, `ratio` are `null`. `game.seed` is `null`, `game.rules.pending` is empty.
  The capabilities say so: `real: true`, `projections: false`, `grades: false`, `live_scores: false`, `ai_trades: false`, `chat: null`, `calendar: "nfl"`, `lineup_locks: "player"`, `pickups` (the switch), `ai_label: "AI GM"`, `attribution`, and `real_week`.
* **Added** to every player row while a week is open: `kickoff_at`, `locked` (his game has started), `bye` (this week), `nfl_status` (`Active`, `Out`, `Doubtful`, `Injured reserve`, `Cut`; Questionable is not in the data),
  `points_state` (`not_played` or `provisional`; `final` is never sent for the open week because a settled week moves into the recaps) and `points` (null until a game is final).
* **Provisional points** are read from the newest stored `nfl_week_stats` row of the week (final or not; one read, cached 60 seconds per week), only for players whose NFL game is `final` in `nfl_games` and whose team's lines are loaded, scored with the league's own scoring
  (`real_week.provisional_points`). A player of such a team with no line shows 0. Nothing is written to the log, and the settle reads the stats again for itself. With no stored row the state stays `not_played`.
* **`real_week`** (on every answer, and inside `capabilities`): `week`, `phase` (`before_kickoff`, `games`, `waiting_for_settle`, `settling`, `schedule_pending`), `text`, `first_kickoff_at`, `last_kickoff_at`, `settles_at`, `claims_run_at`, `claims_run_text`, `free_pickups`, `waiting` (plain reasons when the
  league row's `real_phase` says it is waiting after its settle moment), `points_note` ("There is no live play-by-play ...") and `attribution` (nflverse, CC BY 4.0).
* **Teams.** AI seats read `owner: "AI GM"`, `persona_id: "ai_gm"`, `ai: true`; people read `owner: "Manager"`. No invented manager name or personality is sent.
* **Privacy.** Another person's lineup is theirs until each player locks: on `/teams/{id}` and on the matchup rows `opp`, a slot shows its real player only when that player's game has started, else `player: null` with `hidden: true` (`opp_hidden` on a matchup row).
  The server never fills in a best lineup for them. Claims, bids and queues are stripped as in every friend league (a won claim is public in the recap, `is_you` only for its team).
* **Pages.** Web and app create a real league from the sim create page (a "Kind of league" choice, shown only when `GET /real-leagues/options` answers), with the lobby page shared (a real code starts with `0`; `api.getSimLobby` and the other lobby calls route by the code and answer in the lobby's shape,
  `lib/simReal.ts` is the byte-identical twin). Age: the birth month and year step (`SimBirthFields`) is asked on create and on join when the server answers `age_needed`; only the 13+ yes/no is kept. In season the solo Home, Team, Players, League and recap screens run on `caps`:
  the week banner (`SimRealWeekNote`), a lock line and points line on each player row, no Move or Cut on a locked player, "Add now" (`pickup`) in the claim sheet when `caps.pickups`, and the people-only trades page (`SimLeagueTradesPeople`) instead of the AI trade builder.
* **Not done:** no live play-by-play (by design); commissioner tools page, chat and the live draft room pages are the sim friend league's and were not changed; the recap's per-player points for a settled week come from the log as in a friend league (no `final` flag on the open week).

## League chat (`SIM_CHAT_ENABLED`, default off)

`modules/sim/league_chat.py`, `chat_text.py` (what a message may say), `league_chat_moderation.py` (founders), routes in `league_api.py`,
`docs/supabase_sim_chat.sql` (NOT RUN anywhere yet). Server only: no web or app page uses it yet. Friend leagues first; ranked leagues and
Gauntlet pools are separate switches (`league_chat.KIND_ON`, both off).

Off (the default): every route below answers 404, `GET /leagues/{id}` has no `chat` field, and no other answer changes. Missing tables answer
`chat_unavailable`. Every answer is `{ok, reason, message?, ...}`; 422 for a malformed body. A person who is not an active member (a stranger, someone who left or
was removed, a league that does not exist, an id that is not an id) always gets the same `league_not_found`.

Rules: plain text, at most 300 characters, whitespace tidied; refused with a reason (`empty`, `too_long`, `no_links`, `no_contact`, `not_allowed`; never which word)
for links, emails, phone numbers and abuse (the team name filter plus real names and places such as "Dick Butkus"). No direct messages, images or links.
Terms (`GET /chat/terms`, `POST /chat/terms/accept {version, birth_month, birth_year}`) come before the first read or write; the version and time are stored.
`league_chat.can_chat` is the one check for whether a person may chat. Age is the ONE answer per account in `age_check` (table `sim_age_checks`, the same one real
leagues use; only the result, the date and the rule version are kept, never a birthday). Under 13 on file: never chat (`reason: "under_13"` on
terms, read and send). 13 or older on file: no box and no date needed. Nothing on file: `GET /chat/terms` has `age: {status: "needed", fields: ["birth_month",
"birth_year"], min_age: 13}` and `POST /chat/terms/accept` takes `birth_month` and `birth_year` (checked, stored as the one answer, 422 for an impossible date); a body
without them, for an account with nothing on file, answers `age_needed` and stores nothing (no tick box any more). `GET /chat/terms` also answers `age: {status: "ok"|"under_13"|"needed", ...}`. Blocks are ONE list for the whole Sim (`sim_chat_blocks`): a block made in chat or in a real league counts in both. Rate limits, shared by every API process through one compare-and-set row per person: 1 message per 2 seconds (`slow_down`), 20 per 10 minutes (`too_many`).

| Route | What |
|---|---|
| `GET /leagues/{id}/chat?before=&since=&limit=` | Newest page first (oldest first inside it), `next_before` cursor, `has_more`, `unread` (max 99, `unread_more`), `latest`, `can_send`, `muted`, `off`; for the commissioner only, on a full read, `muted_teams` (the team ids they muted). With `USERNAMES_ENABLED` each message's `from` also has `username` (as `usernames.lookup` reads it for the viewer; hidden names read `Player`) and `public_id` (when the person has a public profile; never for yourself): one username read and one profile read per page. `since=<latest>` answers only what is new, or `{unchanged: true}` with no messages read |
| `POST /leagues/{id}/chat {text, command_id}` | Send. `command_id` is 8 to 64 of `A-Za-z0-9_-`; the same one again answers the first message with `duplicate: true` |
| `POST /leagues/{id}/chat/read {up_to}` | Move the read point (forward only, never past the newest) |
| `POST /leagues/{id}/chat/{message_id}/delete` | Your own message, or any message as the commissioner of a friend league (logged as a change, never the text) |
| `POST /leagues/{id}/chat/{message_id}/report {reason}` | `offensive, sexual, hate, harassment, threat, spam, other`. Hidden for the reporter at once, for everyone after 3 different people, until a founder keeps or removes it |
| `POST /leagues/{id}/chat/{message_id}/block` | Block the author, in every league. Their messages and quick reactions are hidden from you and yours from them |
| `GET /chat/blocks`, `POST /chat/blocks/{id}/remove` | The list (by team name, no account) and unblock |
| `POST /leagues/{id}/chat/mute {team_id, muted}` | Commissioner of a friend league: a muted person can read but not write (`muted`). A founder mute cannot be lifted by the commissioner |
| `POST /leagues/{id}/chat/prefs {off}`, `POST /chat/prefs {off}` | Chat off in one league, or everywhere: no messages in any answer, none sent (`chat_off`) |

A message is `{id, deleted, text, at, you, from: {team_id, team_name}}`; a deleted one is `{id, deleted: true, at}` with no text. Team names follow the hidden-name rules ("Team N").
A deleted message keeps its text in the table for 30 days for moderation, then the worker (`league_chat.purge`, a step of `league_worker`) empties it for good.
Account deletion removes the person's messages, reports, blocks, terms, read points, switches and rate row (`on delete cascade`, see the SQL file). Founders:
`python -m modules.sim.league_moderation chat list|keep <id>|remove <id>|mute <league> <team>|unmute <league> <team>`.
Reads are a constant number whatever the number of members or messages. Message text never appears in a log, an error or an event.

Polling: every read answers `gone`, the ids among the newest 50 messages the viewer must no longer show (deleted, hidden by reports, or by a block), and a poll
(`since`) also answers `recent`, the newest 10 shown messages again. Clients merge `messages` and `recent` by id and drop every id in `gone`: removed abuse leaves
the screen without a reload, and a message that committed late with a lower id than one already read is picked up. The calm answer stays `{unchanged: true, messages: []}`.
In a friend league the commissioner still sees messages from people who blocked them (only their own blocks hide people from them), and can delete and mute them.
A message that a person sends with a `command_id` another request already stored answers that message with `duplicate: true`, never `slow_down`.

Founders: with chat on, the worker's printed result has `chat_reports: {open, oldest_hours}` (reports on messages nobody has kept or removed, and how long the oldest has
waited). A report must be handled within 24 hours (`chat list`, then `keep` or `remove`); no outside call is made, so someone has to read that line.

## Friends (`FRIENDS_ENABLED`, default off; needs `USERNAMES_ENABLED` too; `docs/supabase_friends.sql`, NOT RUN anywhere yet)

`modules/sim/friends.py` (people, requests, link, blocks), `friend_invites.py` (league invites), `friends_views.py` (the page, the count, suggestions, the invite
sheet); routes in `league_api.py`, all under `/v1/sim/friends`. Off, or with usernames off, every route answers 404. A missing table answers
`{ok: false, reason: "friends_unavailable", message}` (the pages hide); storage busy for a moment is a 503 with `Retry-After: 5`. Every answer is
`{ok, reason, message?, ...}`; a malformed body (no `command_id`, a name list that is not a list, `allow_requests` not a boolean) is a 422. People are shown only
as `{username, crest_seed}`: the crest seed is a short hash of the lower case username, so the same name always draws the same crest. No answer has an account
id, an email, a team name or a private setting. Friends features need the same 13+ answer as chat (`age_check`): under 13 answers `under_13`, nothing on file
`age_needed`; finding, sending, accepting, linking and inviting also need a username (`needs_username`, the field `/usernames/me` already uses; the server has no
older reason for it). The friend link PAGE is `/friends/add/<token>`; its API is `/friends/link/<token>`.

| Route | Answer |
|---|---|
| `GET /friends?page=1&page_size=25` (max 50) | ONE read for the page: `requests_in` and `requests_out` (`[{username, crest_seed, sub}]`), `league_invites` (`[{username, crest_seed, league: {name, code, seats_total, seats_filled, seats_open}, sub}]`, `sub` is `Thursday Lights, 6 of 10 seats`), `friends: {items: [{username, crest_seed, sub, leagues_together, rank}], total, page, page_size, has_more, max}`, `link: {token, path}` (made on first read), `allow_requests`, `badge` (requests in plus invites), `limits: {max_friends: 200, max_requests: 20}`. Friends are ordered by leagues together, then newest |
| `GET /friends/count` | the light read for the header people icon: `{count, requests, league_invites, chat_unread, total}`. `count`, `requests` and `league_invites` are as before and the same rows as the page, so they always agree; `chat_unread` is the unread chat messages over the person's friends leagues (what `GET /social/chats` adds up; 0 with `SIM_CHAT_ENABLED` off, with the chat tables missing, or for a person who has not accepted the chat terms); `total = count + chat_unread` is the one number on the icon. Under 13 or no age on file: zeros. Chat on adds a bounded set of reads (see the Chats tab) |
| `GET /social/chats` | the Chats tab of the Social page in ONE request: `{chats: [{league_id, name, last, at, unread}], unread, chat_on, terms_needed}`. Every friends league the person is an active member of that has chat, newest activity first (`at` is the newest shown message, else the league's creation). `last` is `"name: text"` or `"You: text"` (a username where the author has one, else their team name as the chat page reads it; at most 120 characters, one line). Never in a preview or the number: messages of people you blocked or who blocked you (a commissioner still sees the second kind, as in the chat), people muted in that league, removed messages, messages hidden by reports or reported by you, a name you reported, and everything of a league where you turned chat off. A person who has not accepted the chat terms (or is under 13, or turned chat off everywhere) gets the league rows with `last: null`, `unread: 0` and `terms_needed: true`: the app sends them to the chat's own first-time step. With chat off: `chats: []`, `chat_on: false`. A stranger or a person who left never gets a league (rows come from the person's own seats). Reads do not grow with the number of leagues: seats, leagues, seats of those leagues, chat settings and age, read points, mutes, blocks (two), name reports, the newest 400 messages of ALL the leagues in one read (one more read, 200 messages, only for leagues that read did not reach), the reports on those messages and one username read. A league with more than 99 unread reads as 99. Nothing is stored |
| `GET /friends/person?username=` | the person card behind any tapped name: `person: {username, crest_seed, state, facts, rank, public_id, trade_leagues}`. `state` is `you`, `friends`, `requested`, `requested_you`, `blocked` (you blocked them) or `none`. `facts` holds only what the server knows: `leagues_together` (your latest 60 leagues) and, only for a person with a public rank profile, `seasons_played`. `rank` is the public rank label or null; `public_id` is set only when a public profile exists (the "See profile" row); `trade_leagues` are up to 5 `{id, name}` of friends leagues you both are in that are playing (where an offer can be made; empty for a blocked person). Only people you already know get a card (friends, requests either way, people you blocked, people in a league with you): a stranger, a person who blocked you and a name nobody holds are ONE answer, `user_not_found`, so this is never a way to look people up. A fixed number of reads. There is no head-to-head record: it cannot be computed cheaply and truthfully yet |
| `GET /friends/blocks`, `POST /friends/blocks/remove` `{id}` or `{username}` | the people you blocked (`blocks: [{id, name, at, crest_seed?}]`, by username where they have one, else the latest team name as a stranger reads it; never an account) and unblock. The same `sim_chat_blocks` rows chat's `GET /chat/blocks` and `POST /chat/blocks/{id}/remove` use, but behind the friends flag only (they work with chat off). Unblocking by a name nobody blocked, or an id that is not yours, changes nothing (`block_not_found` for an id) |
| `POST /friends/report` `{username, reason}` | Report a name from the person card. Only a person the card would show can be reported (anyone else is `user_not_found`); then it is the same report, reasons, limits and hiding as `POST /usernames/report`. Behind the friends flag |
| `GET /friends/find?username=` | `person: {username, crest_seed, state}`, `state` one of `none`, `friends`, `requested`, `requested_you`, `you`. EXACT name only (case and a leading `@` ignored); no partial search, no list. Unknown, blocked either way, requests turned off, hidden by review and a malformed name are ONE answer: `user_not_found` ("We could not find that username."). 20 a minute, 300 a day (`rate_limited`) |
| `POST /friends/requests` `{username, command_id}` | `state: "requested"` (and `duplicate: true` for a repeat, also for a request they declined: the sender is never told), or `state: "friends"` when they had asked you too. Reasons: `user_not_found`, `cannot_add_self`, `already_friends`, `too_many_requests` (20 waiting), `friends_full` / `friends_full_them` (200), `rate_limited` (10 a minute, 40 a day). A declined request can be sent again only after 30 days |
| `POST /friends/requests/accept` `{username}` | `state: "friends"`, or `request_not_found`, `friends_full`, `friends_full_them` |
| `POST /friends/requests/decline` `{username}` | `{ok}`; silent: it vanishes for the receiver and still reads as waiting for the sender for 30 days |
| `POST /friends/requests/cancel` `{username}` | `{ok}` or `request_not_found`. Cancelling a request they had declined does not start the 30 days over: asking again reads as waiting and they are not asked |
| `POST /friends/remove` `{username}` | `{ok}` or `not_friends`; also drops invites between the two |
| `POST /friends/block` `{username}` | `{ok, blocked: true}`, the same for a name nobody holds; `cannot_block_self`. Writes the ONE block table (`sim_chat_blocks`) and ends the friendship, requests and league invites both ways, silently. A block made in chat does the same. Unblock with the chat route |
| `POST /friends/settings` `{allow_requests: bool}` | `{allow_requests}`. Off: strangers and people who blocked you get `user_not_found`; existing friends and requests are untouched; the link stops working |
| `GET /friends/link/<token>` | who the link belongs to: `person: {username, crest_seed, state}`; changes nothing. A reset, made up, blocked or switched off link is ONE answer: `link_not_found` |
| `POST /friends/link/<token>/add` `{command_id}` | friends at once (the owner shared the link; open requests between the two go): `state: "friends"`. `already_friends`, `cannot_add_self`, `friends_full(_them)`, `link_not_found` |
| `POST /friends/link/reset` | `link: {token, path}`; the old one stops working. The token is 32 random url-safe characters, never the account id |
| `GET /friends/suggestions` | up to 10 `[{username, crest_seed, sub, leagues_together, rank?}]`: people you finished or are playing a league with (friends and ranked leagues, never a Gauntlet pool), not you, not blocked, not friends, nobody asked either way, nobody you hid, only people who allow requests. Most leagues together first |
| `POST /friends/suggestions/hide` `{username}` | `{ok}` (a name nobody holds answers the same) |
| `POST /friends/age` `{birth_month, birth_year}` | the same one 13+ answer chat uses; an impossible date is a 422 |
| `GET /friends/invite-sheet/<code>` | for one lobby you are in: `lobby: {name, code, seats_total, seats_filled, seats_open}`, `friends: [{username, crest_seed, state, sub}]` with `state` `can_invite`, `invited` (anybody's invite stands) or `in` (`sub` is `Already in this league`, listed last), and `suggestions` as above. `lobby_not_found` (also for a stranger), `league_started` |
| `POST /friends/invites` `{code, usernames: [..1 to 20], command_id}` | `results: [{username, result}]` with `result` one of `invited`, `already_in`, `already_invited`, `league_full`, `not_allowed` (not a friend, blocked, or nobody by that name: one answer), plus `invited` (a count) and `lobby`. A repeated `command_id` answers as the first time. Top level `lobby_not_found`, `league_started`, `rate_limited` (10 a minute, 100 a day) |
| `POST /friends/invites/decline` `{code}` | `{ok}`; the inviter is not told |

League invites: any member of a lobby that has not started can invite their friends. The invited person joins through the normal `POST /lobbies/{code}/join` (a seat,
the start, everything that route checks); an invite only gives them the lobby `code` and never skips a rule. An invite ends when the league starts, fills or is closed,
when the inviter leaves and when the friend joins: every read checks the lobby (two reads for all invites) and deletes the ones that ended.

Reads are constant: the page is 13 to 20 reads of the league store whatever the number of friends, requests and leagues (the age answer, settings, requests, invites,
blocks, friendships, one username read per 100 people, the shared leagues in three reads, ranks in at most four); the count is 3 reads when nothing waits and at most 8 when
something does. Sub lines use only data both people already see: the leagues they are in
together (`In 2 leagues with you`, a request names the league: `In Sunday Crew`) or the rank of a public profile (`Gold II`).

Alerts: NOT wired. The alerts feed (`/v1/leagues/{id}/alerts`) is per real league and built from roster news; it has no entry point for a person-to-person item. Requests and
invites reach people through `badge` and `/friends/count` (the icon) and the page instead.

Storage (`docs/supabase_friends.sql`): `sim_friend_prefs`, `sim_friendships` (one row per pair, smaller id first), `sim_friend_requests`, `sim_friend_invites`, `sim_friend_hides`.
Blocks are `sim_chat_blocks` and rate limits are `sim_username_limits` rows (scopes `friend_find`, `friend_send`, `friend_invite` and their day windows). The 200 friends and 20
requests limits hold under two requests at once: the API inserts, reads the person's rows in id order and takes its row back out when it is not among the first N, and the SQL
adds a locked trigger as a second guard. Account deletion: every key to the account is `on delete cascade`, so no row naming the person is left;
`friends.on_account_deleted` writes the same out for tests. A username hidden by review (or reported by the viewer) never appears here: people with such names are left out of
every list and are not found.

## The draft choice of a friend or real league (live is the default)

`GET /v1/sim/leagues/draft/options` (and `/v1/sim/real-leagues/draft-options`): `types` (live first, then auto, each with plain text), `default_type` `live`,
`whens` (`manual` = "When I start it", `set` = "At a set time"), `default_when` `manual`, `seconds` and `default_seconds` (90).

The choice is a `draft` object: `{"type": "auto"}` or `{"type": "live", "when": "manual" | "set", "seconds": 30|60|90|120, "start_local"|"start_at": ...}`.
It is accepted by the create call itself (`POST /v1/sim/lobbies`, `POST /v1/sim/real-leagues`; a bad choice refuses the whole create, so there is never a
lobby with the wrong draft) and by the lobby edit route (`POST .../settings`, with `draft_order` beside it), until the lobby starts. A body with no `draft`
keeps the automatic draft. Only a live draft is stored (`rules.draft`); a live draft with `when: manual` has `start_at: null` in the LOBBY. When the
lobby starts the league gets a concrete `start_at` (the lobby's `started_at` plus 24 hours, for a real league early enough to finish before kickoff) and
`manual: true`: the commissioner starts it from the room, and if nobody does it starts by itself then.

Lobby answers always carry `rules.draft` `{type, text, seconds, when, when_text, start_at, start_text, editable}` (`type: auto` when nothing was chosen).
The room answer's `draft` carries `when` and `when_text` ("Starts when the commissioner starts it. If nobody does, it starts by itself ..."), and
`commissioner.can` gains `auto_all`.

In the room, until the first pick, the commissioner has: `POST /v1/sim/leagues/{id}/draft/settings` (`seconds`, `when`, `start_at`/`start_local`,
`draft_order`), `POST .../draft/start` (`{"anyway": true}` starts without the people who are not in the room: their seats go on autopick; without it the
call refuses with `not_everyone_here` and `waiting_for`) and `POST .../draft/auto-all` (every seat on autopick, the draft starts now). All three answer
`already_started` once the draft has begun.

## My team settings (friend leagues, simulated and real NFL)

A person's own three choices for their seat. `POST /v1/sim/leagues/{id}/commands` `{kind: "my_settings", command_id, expected_week, ai_cover?, ai_trades?, best_lineup?}` (booleans; only the keys sent change; at least one). Meaning, all on by default:

- `ai_cover` "AI runs my team when I'm away": off = when the person misses weeks the seat goes to autopilot as usual but no AI GM moves it (the league's existing "untouched" behaviour, for this seat only).
- `ai_trades` "AI can trade my players while I'm away": off = while an AI GM covers the seat it still sets the lineup and makes claims and drops, but no weekly AI trade involves the seat (neither side).
- `best_lineup` "Fix my lineup before games": off = the person's last lineup stays when they set none.

The league-wide Commissioner switches win: `ai_takeover` off turns `ai_cover` off, `best_lineup` off turns `best_lineup` off, for everyone; those two answer `ok: false, reason: "commissioner_off"` (plain message). A change counts from the next game that runs and, like every command, counts as being here (the seat comes back from autopilot). Idempotent by `command_id`. `season_over` (message "The season is over, so these settings can no longer change.") when the league is finished; `not_available` outside friend leagues (Ranked, Gauntlet, solo); the usual `week_locked` in the five minutes before a game. Answer `{ok, changed: [keys], settings}`.

Read: `GET /leagues/{id}/game` `capabilities.my_settings` (friend leagues only, the viewer's own seat only, and absent once the league is finished, which is what hides the card and the Mark Untouchable button): `{ai_cover: {on, by_commissioner}, ai_trades: {...}, best_lineup: {...}, ai_running}`; `ai_running` is true while an AI GM runs the seat now. Other people never see these values.

Storage: a `seat_prefs` event (`{tid, set: {key: false|true}}` or `{tid, clear: true}`) folded into the seat as `prefs`, present only while a choice is off, so a league nobody changed has the same log, digest and answers as before. The choices belong to the person: they are cleared in the same write when the person leaves, is removed, the seat is handed to an AI GM, a new manager takes the seat, or the account is deleted (at the next game).

### Untouchable players (friend leagues, simulated and real NFL)

`POST /v1/sim/leagues/{id}/commands` `{kind: "untouchable", command_id, expected_week, player, on}` marks one of your own players Untouchable (`on: true`) or takes the mark off. Marking takes him off your trade block, and an untouchable cannot be put on the block. Answer `{ok, changed, untouchable: [your marked players]}`; `not_your_player` for a player not on your roster; `season_over` / `not_available` as for `my_settings`.

What it means: the owner cannot cut him or name him as the drop of a claim or trade ("Take Untouchable off first."); an AI GM covering the seat never drops or trades him (a claim that needs a drop and has only untouchables or starters to drop is not made; the weekly run skips moves instead of overfilling or crashing, also when every player is marked); no offer may hold him in either direction: AI teams never ask for or send him, a person's offer asking for him is refused ("<player> is untouchable."), the owner offering him is refused ("Take Untouchable off first."). An open offer that holds him when he is marked is voided (`closed_reason: "untouchable"`); a trade already accepted and waiting for the commissioner still goes through. A commissioner's own explicit move still works. A player who leaves the roster any way loses the mark; the marks belong to the person and are cleared when the seat changes hands.

Storage: `seat_prefs` event with `untouchable: {add, remove}` (or `clear`), folded to `seat.untouchable` (a sorted list, present only while any is marked). Public on purpose: every player row in the league reads carries `untouchable: true`, `capabilities.untouchable` lists every marked player id, and `capabilities.my_settings.untouchable` your own. Absent everywhere when nobody marked anyone.
