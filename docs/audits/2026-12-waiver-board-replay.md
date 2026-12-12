# Waiver Board season replay (2025 + 2026 to week 13)

Owner ask: "simulate waiver suggestions throughout the year. No band-aid fixes." This audit replays the merged Waiver
Board (PR #2318: `modules/waiver_board.py`, `waivers_logic`, `waiver_context`, `roster_value_model.wire_options`, playoff
odds, the drop engine) week by week and scores every suggestion on what then happened.

Reproduce: `python scripts/waiver_board_replay.py fetch|run|score|tune|report` (see the script docstring). The cache and all
generated data live outside the repo. Code: `modules/waiver_replay.py` (as-of data, leagues, outcome scoring),
`scripts/waiver_board_replay.py` (runner and reports), `tests/test_waiver_replay.py` (no-lookahead proofs).

## Method

**Data.** Sleeper weekly stats and the Sleeper pre-game weekly projections for 2024, 2025 and 2026 weeks 1-13 (the same
public endpoints `scripts/projection_walkforward.py` already uses, fetched into a throwaway cache). 2024 is used only as
history before 2025. Rows: player-games with a game played (PPR points, snaps, targets, carries, pass attempts, opponent).
Static facts (birth date, years of experience) come from `data/sleeper_players.json`.

**Leagues.** The repo has no public-Sleeper-league fixtures, so each season gets two synthetic 10-team leagues (one
Dynasty, one Redraft; 1QB, 2RB, 3WR, 1TE, 1 FLEX, 7 bench, PPR). Each is snake-drafted on PRIOR-season points with per-team
taste noise, then run week by week by a naive manager (one add per team per week: the best healthy free agent by
as-of projection over the weakest bench player; hurt stars are held, hurt scrubs are cut). Every team in the league gets a board
every week: 400 boards in all (2025 weeks 4-15, 2026 weeks 4-11, 2 leagues, 10 teams) and about 4,700 suggestions. The
horizon needs W..W+2 played, so 2026 stops at week 11.

**As of week W (no lookahead).** `History.through(season, W)` is the only accessor the board side uses and it returns rows
strictly before W. From it we rebuild: points per game and games played, a recency-weighted projection (decay 0.9 per game
over the last 16 games, 3 pseudo-games of shrinkage to the position mean), a value (`value_score` = monotone map of the
projection's position rank; `dynasty_score` = that times the repo's `age_multiplier`), games missed since last appearance
as the injury status proxy, depth order from as-of snap share (QB: pass attempts), the repo's own
`rankings.opportunity_profile` / `enrich_opportunity_context` labels, opponent-defense tiers from points allowed through W-1,
and the usage numbers via `usage_trends.build_usage_profile`. Opponent and bye week come from `Schedule`, the published
schedule read from the same table (no scores). The real production pieces run unmodified: `roster_value_model.build_context`,
`assess_needs`, `league_needs` (opponent needs for Block), `playoff_simulator.simulate_playoff_odds` (odds from a simulated
round-robin of the leagues' own results), the drop engine, and `waiver_board.build_waiver_board`.

**Proof.** `tests/test_waiver_replay.py` rewrites EVERY row at or after week W (values x37 + 911, plus a ghost player who
exists only in the future) and asserts the universe frame, defense tiers, usage numbers, the draft and the naive manager's moves
are byte-identical to the clean run, for several W; `through` is asserted strictly before W; scoring is asserted to ignore
week W+k.

**Outcomes** (`score_items`, the only code that reads weeks >= W). For each suggested add, over weeks W..W+2 (stashes
W..W+3, streamers week W only), a missed game counts as 0 so availability is priced in:

* *beat the drop*: realised points of the add over the player the board said to cut;
* *beat top-10 FA*: vs the mean of the 10 best same-position free agents by as-of projection ("random FA in the top N");
* *beat trending*: vs the 3 best same-position free agents by last-2-game average ("best trending add");
* *avg pts gained*: hindsight-optimal lineup points gained by making the move (roster otherwise held fixed), vs the same
  number for the top-10 FA baseline making the same swap;
* *became starter*: the add improved the hindsight-optimal lineup in at least one week; stashes also report whether the
  lead starter missed a game and whether the stash started in those weeks;
* *streamer win*: add's points that week vs the benched starter the board named;
* *Block*: would the named playoff opponent have started him (their lineup gain > 0);
* *next-year*: next season's PPG vs the baseline (only 2025 boards have a next season).

**Tuning.** Tune on the 2025 season, report on the 2026 season (held out, untouched while choosing). Adjacent weeks share
outcome windows, so interleaving weeks would leak; a different season, draft and rosters is a cleaner half (12 board-weeks
tune, 8 held out). The sweeps use a "wide" pass (`--config wide`: every candidate, no bars), then every change is confirmed
by an exact full rerun of the changed board (`baseline` = the merged board via `--board-ref origin/main`; `fixes_only`; `tuned`).
A constant moves only when the tune season supports it and the held-out season agrees.

## Results (held-out season 2026, before -> after)

"Before" is the board as merged (origin/main); "after" is this PR. n is suggestions. The top-10 FA baseline is the
strong, hindsight-free "just add the best projected free agent" move.

| Category | n (before->after) | Beat the drop | Beat top-10 FA | Beat trending | Avg pts gained (baseline) | Other |
|---|---|---|---|---|---|---|
| Upgrades | 187 -> 187 | 82% -> 82% | 67% -> 67% | 60% -> 60% | 22.9 -> 22.9 (16.0) | unchanged, see below |
| Stashes | 512 -> 512 | 46% -> 47% | 17% -> 17% | 13% -> 13% | 5.2 -> 5.2 (15.1) | became starter 47% -> 48% (random top FA 77%); lead missed a game 23% -> 26%; stash started when lead was out 59% -> 58% |
| Block | 6 -> 4 | n/a | 50% -> 50% | 83% -> 100% | 13.5 -> 11.0 (0.9) | opponent would start 67% -> 50% (n too small) |
| Streamers | 75 -> 58 | n/a | 44% -> 59% | 44% -> 57% | 3.4 -> 6.2 (2.9) | **win vs benched starter 57% -> 76%** |
| Next-year | 240 -> 239 | 72% -> 72% | 32% -> 32% | 27% -> 28% | 12.7 -> 12.7 (14.0) | next-season PPG not measurable for 2026 boards |
| Swap | 591 -> 595 | 81% -> 80% | 69% -> 70% | 64% -> 64% | 16.0 -> 16.1 (11.4) | |

Tune season (2025), same columns: Streamers beat top-10 FA 54% -> 65%, win vs benched 67% -> 80%, pts gained 4.6 -> 7.0;
Stashes beat the drop 43% -> 50%, pts gained 3.2 -> 4.0, started when the lead was out 67% -> 70%; the rest within 1 point.
(The streamer win-rate gain at n=58-75 has a roughly +/-11 point interval; the 2025 gain at n=278-300 is the firmer number.)

**"N of 6 signals agree" calibration** (suggestions that beat the top-10 FA baseline, held-out 2026):

| Signals agree | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|
| Before: hit rate (n) | 9% (172) | 12% (293) | 55% (251) | 57% (455) | 67% (427) |
| After: hit rate (n) | 8% (188) | 15% (337) | 57% (234) | 60% (458) | 72% (366) |

The count is monotone and well calibrated on both seasons (2025 before: 8%, 14%, 30%, 47%, 61%). Its AUC for "beats the
baseline" is 0.74 on both halves; a logistic reweighting of the six signals fit on 2025 scored 0.744 (tune) and 0.738
(held out) against 0.739 for the plain count, so the equal weights stay.

## What the replay found and what changed

1. **Streamers ignored availability (structural fix).** In the first replay, 73% of streamer suggestions were players with no
   recent game (or on a bye) who then scored 0: win rate vs the benched starter 25%, average -3.4 points. (Part of that was an
   unrealistic wire from my first naive manager; after fixing the manager the share fell to 11% and the win rate rose to
   65%, but the unavailable streamers were still 24% winners vs 70% for available ones.) `_streamer_candidates` now multiplies the
   projection by the lineup model's own availability for that player (bye, ruled out, estimated absence), the same figure that
   prices every roster player. Result above: 57% -> 76% win rate held out. `model_ctx.waiver` is only a top-N shortlist that
   drops ruled-out players, so availability is computed by profiling every candidate row (`_availability`), with a regression test.
2. **Handcuffs who were themselves hurt were insurance in name only** (10-20% started vs 53% healthy, baseline run).
   Stashes now require mean availability >= 0.5 over the next 4 weeks. Effect is small: +7 points of beat-the-drop and +0.9 pts
   gained on 2025, none on 2026 (the held-out set had few such cases). Kept because it removes a measured failure with the
   model's own signal, not a one-rule patch; it is the weakest of the changes.
3. **Backup transfer share, measured.** The share of the lead's projection the stash scored in weeks the lead was out
   (per position, tune season, shrunk toward the old constants by 30 pseudo-observations, rounded to 0.05, applied only when it
   moves >= 0.05): QB 0.9 -> 0.7 (n=8, thin), RB 0.7 -> 0.6 (n=117), WR 0.4 -> 0.35 (n=382), TE 0.5 -> 0.4 (n=67). Held out the
   realised shares were QB 0.13, RB 0.38, WR 0.33, TE 0.05, so every new constant is closer than the old one (RB error 0.32 -> 0.22,
   WR 0.08 -> 0.02, TE 0.45 -> 0.35, QB 0.78 -> 0.58). This changes the "inherits about X% of that work" copy and the stash ranking only.
4. **"Output" signal bar 7 -> 9 PPG.** Youden's J for "agrees" vs "beats the baseline": 7 PPG 0.369 (2025), 0.380 (2026);
   9 PPG 0.391 and 0.424, the best on both seasons. The held-out calibration at 6 of 6 rose from 67% to 72%.
5. **Tested, no change:** the upgrade bar (0.25 pts/wk) separates well (92-95% of suggestions improve the lineup vs 77% of all bar-0
   candidates; +3 (2025) and +7 (2026) pts over the baseline vs +0.4 to +0.7 at bar 0; higher bars add nothing on 2026); the streamer bar (1.5 pts) sits on the plateau (win rate 65% at 0,
   68% at 1.5-2.5, falling at 3; the held-out sample is too small to move it); the Role signal bar (30% scores 0.335/0.342 vs
   0.323/0.323 at 40%, inside noise).

## Findings that are NOT fixed (evidence for the owner)

* **Stashes are the weakest category.** Beat the top-10 FA baseline 17%, became a starter 48% vs 78% for just adding a top free
  agent, average gain 5.2 vs 15.1 pts. Insurance pays only when the lead misses time (26% of the time within four weeks) and
  then the stash started 58% of those weeks. As a category it costs real points versus a plain upgrade unless the roster has a
  spare spot; the copy should say so. Upside stashes were too rare (4 of 1,392) to judge.
* **Next-year stashes are no better than the best free agent.** Next season's PPG beat the baseline 47% of the time (n=362,
  2025 boards only). Not tunable: one season of outcomes, one Dynasty league.
* **Block is unproven.** The named opponent would have started the player in 28% (2025, n=18) and 50% (2026, n=4) of cases;
  the likely-opponent gate (playoff odds >= 20%) fires too rarely here to measure. n is far too small to tune.
* **Two of the six signals carry no information in free-agent leagues:** "Cost" is always agree (everyone is a free agent now)
  and "Lineup math" is agree for 99% of items, so "N of 6" is effectively "N-2 of 4" and the Schedule signal scores AUC 0.51 to
  0.53. The count is still calibrated, so it is unchanged; the denominator is a product decision.
* **Swap** (81% beat the cut) and **Upgrades** (82% beat the drop, +7 pts over the baseline) are the strong categories.

## Limitations and data gaps

* No historical value feed (ADP, KTC, FantasyCalc): `value_score` is a rank map of the as-of projection, and the draft uses prior-season points. Dynasty
  value dynamics (rookies, age) are therefore under-represented; players with no game yet cannot be priced until they play.
* No historical injury designations: status is inferred from games missed, a lagging proxy, so the model's absence estimates are
  generic ("Out" ~2 weeks, "IR" ~4). The availability gates are validated on that proxy; real designations arrive earlier and would help them more.
* No historical depth charts or ownership/trending data: depth order is inferred from as-of snap share; `roster_pct` and Sleeper trending adds are not replayed.
* No public-Sleeper fixture leagues in the repo: two synthetic leagues per season with a naive manager. Boards in one league share free agents, so
  suggestions are correlated and the effective sample is smaller than n; treat 3-5 point differences as noise.
* The naive manager makes free agents scarcer than a casual league and drafts on prior points; real league behaviour is more varied (and FAAB, waiver priority, claim races
  are not modelled; suggestions are scored as if the claim succeeded).
* Outcomes use hindsight-optimal lineups (an upper bound for every move and its baseline alike), 3-4 week horizons, and the Sleeper PPR score.
* Playoff odds use a simulated round-robin and roster projection as power, so Block rarely fires; K and D/ST are outside the universe (the board does not project them).
* 2026 covers weeks 1-13 played; byes after week 13 are unknown, and the 2026 held-out half is 8 board-weeks.
* Held-out = the next season, tuned once; with three constants moved and several tested, a small multiple-comparison risk remains.
  No threshold with weak evidence was changed.

## Addendum 2026-12-12: posture and calendar aware Best move, drop safety, four signals

`python scripts/waiver_board_replay.py run --seasons 2026` (weeks 4-11, 20 simulated rosters per week, baseline config), the
merged board (`--board-ref origin/main`) against the working tree. Percentages are "beat the top-10 same-position free
agents" unless noted; `n` is picks scored.

| Category | before n / beat top-10 | after n / beat top-10 |
|---|---|---|
| Upgrades | 187 / 67% | 200 / 63% |
| Streamers | 58 / 59% | 69 / 62% |
| Stashes (now handcuffs only) | 584 / 16% | 371 / 19% |
| Block | 4 / 50% | 4 / 25% |
| Next year | 267 / 32% | 268 / 34% |
| Dynasty upside | none | not measurable here (the replay universe holds only players with game history) |
| Swap | 595 / 70% | 597 / 70% |
| Best move only | 152 / 66% (hit 87%) | 160 / 78% (hit 90%) |

Signal selection (share of picks that beat the top-10 baseline, signal true vs false, before board): role 60 vs 26, volume
65 vs 21, output 66 vs 21, schedule 47 vs 42, lineup math 45 vs 26 (true for 97% of picks), cost constant. The four kept are
role, volume, output and outlook (this week's matchup, or the age-curve value trend for a future pick). Hit rate by signals
agreeing, after: 0: 16%, 1: 16%, 2: 60%, 3: 56%, 4: 71%.
