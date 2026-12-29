# Roster plan (server, first slice)

One connected plan for the user's roster: a goal, the state of every position group, the holes, and ordered steps
(lineup, waiver, trade, pick, hold) that are checked against each other.

Status: server only, behind `DYNASTYGM_ROSTER_PLAN_V1` (default OFF, registered in
`modules/experimental_graduation.py`). No web or app screen reads it yet. `GET /v1/leagues/{league_id}/roster-plan`
answers 404 while the flag is off. No plan limit, price or existing endpoint output changed.

Code: `modules/roster_plan.py` (pure builder), `services/mobile_api_service.py` (`get_roster_plan`,
`_build_roster_plan_payload`), tests in `tests/test_roster_plan.py` and `tests/test_roster_plan_endpoint.py`.

## Why

Lineup, waivers and trade ideas were computed independently, and `modules/desk_moves.py` only sorts their output
(`docs/audits/2026-11-advice-handshakes.md`, sections 2 to 4). Nothing held a shared plan, so a waiver add could fill a
hole while a trade idea opened the same hole, or sold a player another step relied on. The builder is that shared
picture. It adds no valuation and no new need, posture or age math.

## Endpoint

`GET /v1/leagues/{league_id}/roster-plan?lens=Dynasty`

* Flag off: 404.
* Not signed in: 401. Auth, league resolution and caching follow `get_gm_plan` (every input is an existing shared,
  cached read; nothing new is stored).
* Free account: `{"ok": true, "quiet": true, "plan": null, "is_premium": false, "upsell": {...}}`. Pro only, like GM Plan.
* Account with no roster in the league: the same quiet shape with a `reason`.
* Pro: `{"ok": true, "quiet": false, "is_premium": true, "plan": {...}, "trade_window": {...}}`.

## Plan shape

```
plan
  version, league_id, roster_id, season_phase, week
  status            ok | partial (something missing) | empty (nothing to do)
  goal
    posture         key, group (contender | retool | rebuild), label, source (declared | auto | client), confidence
    summary         one plain sentence
    evidence[]      facts (see below): posture and standing, core age and cliff / rising counts, pick capital, odds
    tension[]       facts where posture and playoff odds disagree (audit flag, never a verdict)
  roster
    size            active_count, active_limit, open_spots, ir_count, taxi_count
    lineup          open_slots now, open_slots_after_plan
    groups[]        per position: player_ids, healthy, state (need tier or "unknown"), need_type, starters,
                    weakest_slot, injured, cliff_ids, rising_ids, surplus_ids, holes[], sources[]
  holes[]           id, kind (need | open_slot | bye | future), position, severity, text, facts[], served_by
  steps[]           ordered, see below
  rejected[]        candidates dropped, with a machine-readable reason
  inputs            used[], not_connected[]
  missing[]         codes of inputs that were not available (same codes as model_status.reasons)
  model_status      {"degraded": bool, "reasons": [{"code", "message"}]}  (modules/model_status.py)
```

A fact is `{"source", "key", "value", "text"}`: `source` names the module that owns the number, `key` is a stable
path, `value` is the real number or object, `text` is short plain English.

### Step

```
id            stable: rp_<kind>_<sha1 of kind, player ids, pick keys>[:10]; same advice, same id
kind          lineup | waiver | trade | hold | pick
action        e.g. "Claim F. Agent and drop W. Three"
players_in, players_out, picks_in, picks_out
serves[]      hole ids this step fills
goal          the hole text, or "Depth and upgrade; no open hole"
because[]     at least two facts; a step with fewer is not emitted (rejected: insufficient_evidence)
depends_on[], enables[]   step ids (see Dependencies)
timing        when: before_next_waiver_run | kickoff | before_trade_deadline | before_playoffs | offseason | ongoing,
              label, deadline_week, weeks_left, kickoff_at
alternative   the best candidate that lost the same hole, or null
requires_partner   true for trade and pick steps
unverified[]  ["picks"] when pick holdings were not available
```

Order: holds, waivers, the lineup step, then trades and picks. Inside a tier the simulation order is kept, and a step
never precedes one it depends on. Trades come last because they need another manager to say yes; the lineup step is
built from the roster after the waiver steps only, never from a speculative trade.

## How consistency is enforced

Candidates are not compared pair by pair. They are put through one roster simulation (`_apply`), in execution order,
and a candidate becomes a step only if every check holds on the roster the earlier steps left behind:

| Reason code | Rule |
| --- | --- |
| `player_already_moved` | a player leaves the roster at most once; a later step cannot use a player an earlier step removed (`conflicts_with` names the earlier step) |
| `player_not_on_roster` | a step cannot give up a player who is not on the active roster |
| `player_already_acquired` | a step cannot add a player already on the roster |
| `pick_already_moved`, `pick_not_owned` | picks follow the same rule, checked against the team profile pick capital |
| `roster_full_no_drop`, `roster_over_limit` | active roster stays within the league limit; a full roster needs a named drop (waiver `drop_suggestion`, trade `roster_overflow`) |
| `no_legal_lineup` | after the step no starting slot is open that was filled before it. Run by `team_eval.suggest_optimal_lineup` on the simulated roster, so league slots, superflex, 2QB, TE premium leagues, WR/RB and REC flex, and IDP slots all count; a ruled-out player does not fill a slot (`injury_status`) |
| `trade_deadline_passed` | no trade or pick step once `league_calendar.trade_window` says the deadline passed |
| `hole_already_filled` | two steps do not fill the same hole (a static, single definition of "fills" in `_serves`). The loser becomes the winner's `alternative` |
| `reopens_hole` | a later step does not take away the healthy depth an earlier step added to fill a hole |
| `goal_mismatch` | the step agrees with the goal. Rebuild or tank: no sale of the protected young core for ageing players or for nothing. Contender or fringe contender: no sale of a protected starter without a starter coming back. Retool: no protected core |
| `insufficient_evidence` | fewer than two facts |
| `incomplete_trade_data` | a trade card shows fewer assets than the trade has (cannot be simulated honestly) |
| `order_conflict` | a final re-run of the whole sequence found a step that no longer fits |

Who wins a hole: a waiver add wins when the need model says the wire holds a real upgrade there
(`wire_verdict == "upgrade"`); otherwise a trade that fills the hole goes first and the waiver becomes its
alternative. This only reads the need model's own verdict.

### Dependencies

Found by leave-one-out on the same simulation: step B depends on step A when B passes every check with A and fails
one without it. `enables` is the reverse edge. Two more edges come from the data: the lineup step depends on the
waiver steps whose players it starts, and a trade that sends a player the lineup step starts depends on the lineup step.

### Holds

A hold step names a player the goal protects: for a rebuild, the top rising players (age phase); for a contender, the
top starters in their prime. A trade that sends one of them is only kept if it passes the goal check above. Retool has
no holds. At most three.

## Inputs

Fed by the module that owns each one; the builder only reads.

| Input | Owner | Used for |
| --- | --- | --- |
| posture (declared > auto > client) | `trade_posture.resolve_posture` through `_resolve_trade_posture` | goal, hold and goal checks, `posture_default` when only a client default exists |
| need table | `roster_value_model.league_needs` / `assess_needs` (same call and strategy as `shared_waiver_adds`, and the waiver ranker receives this exact table) | need and future holes, wire verdict, group state |
| team profile | `team_profile.league_team_profiles_cached` | core age, cliff / rising ids, pick capital and holdings |
| lineup slots | `team_eval.suggest_optimal_lineup`, `lineup_open_slots` | legal lineup, open-slot holes, the lineup step |
| age phase | `age_profile.phase` | facts, holds, goal check, future holes |
| injuries | `injury_status.is_ruled_out` | lineup legality, depth guard |
| waiver adds | `waivers_logic.shared_waiver_adds` (top 3, in season) | waiver steps |
| trade ideas | `trade_hub_engine.generate_trade_idea_records_cached`, converted by `roster_plan.idea_from_card` (top 5, skipped once the deadline has passed) | trade and pick steps |
| bye cover | `bye_cover.build_bye_cover_tile` (`presentation.bye_cover`) | bye hole |
| playoff odds | `playoff_simulator.team_odds_row` via `_shared_playoff_odds_row` | goal evidence and tension |
| trade window | `league_calendar.trade_window` | deadline rule and timing |
| season phase | `gm_plan.derive_season_phase` | timing |

Missing input codes (in `missing` and `model_status.reasons`): `team_profile_missing`, `roster_needs_missing`,
`posture_default`, `roster_rows_missing`, `roster_limit_missing`, `trade_window_missing`, `current_lineup_missing`,
`picks_unverified`, `kickoff_time_unknown`, `waivers_unavailable`, `trades_unavailable`, `bye_cover_unavailable`,
`playoff_odds_unavailable`, `waiver_drop_not_connected`, `goal_thin`. A failed read is passed in as `unavailable` and
reported; it is never read as "nothing to do".

## Not connected yet

Listed in the payload as `inputs.not_connected`:

* **Vegas lines.** `nfl_schedule` stores game lines and totals; nothing reads them. Later slice: a read-only fact on
  lineup and waiver steps (implied team total for a start, a spread for a bye-week fill-in). Add it as a new `because`
  fact with source `nfl_schedule.lines` and never as a score change. Missing lines must add a code, not a guess.
* **Manager tendencies.** `team_profile` already carries a `tendency` block, nothing consumes it. Later slice: for
  trade steps, a fact (and a ranking tie-break inside `_contest`) from `manager_tendencies` once the sample minimum is
  met. Keep the existing Pro gate on manager-level text; the plan must not expose it to Free callers.
* **Decision and outcome history.** `decision_memory` and trade outcomes are not read. Later slice: a step whose
  advice was already followed or dismissed is marked, and a repeated rejected idea is not re-offered; facts cite the
  recorded outcome.
* **Usage roles.** `usage_trends` rising and shrinking roles feed GM Plan but not the plan. Later slice: a fact on
  waiver and hold steps, and a hold for a rising role.

Also not connected: waiver drops. The Waivers page builds `drop_suggestion` with a full roster value context; the
endpoint does not build one, so on a full roster a waiver add is rejected as `roster_full_no_drop` and
`waiver_drop_not_connected` is reported. The builder already reads `drop_suggestion` when a caller supplies it. The
next kickoff time is not passed either (`kickoff_time_unknown`).

## Adding a signal in a later slice

1. Get the number from the module that owns it; pass it in as an input of `build_roster_plan` (never compute it here).
2. Add it as a `_fact(source, key, value, text)` in `_add_facts` (or as hole facts in `_build_holes`).
3. If it should change which candidate wins or whether one is allowed, express that as a check inside `_apply` or the
   `_contest` preference, with a new reason code, so it stays one simulation and not a pairwise special case.
4. Add the input to `inputs.used`, add a `missing` code for when it is unavailable, and a test for each.
