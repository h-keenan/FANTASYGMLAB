# Sim realism package 3: player-model-11

Scope: Python only, `modules/sim`. New model `player-model-11`, used by fresh games only (`default_model()`, the one list of new-game rules in
`game_types.new_game_flags`). `player_model_v10.py` is a frozen copy (sha256 pinned, golden digests pinned) so saved games, running leagues and stored Daily
days replay to the same digest. Real NFL leagues use no player model and are unchanged.

## Method

Same harness as package 2 (full engine, real 2021-25 player panels as pools, new-game rule flags). Before: the unmodified HEAD (player-model-10), 250 seasons
(seeds 100-149 x years 2021-25). After: player-model-11, the same 250 seasons. Real: the panel in `modules/sim/calibration/data`, 2021-25. Dynasty ageing:
6 runs x 10 seasons each, before and after. The "noise" column is one standard error of the sim mean.

## Real targets, recomputed, with sample sizes

| Measure | real | n | note |
|---|---|---|---|
| QB with WR1 / WR2 / WR3 / TE1 / RB1 weekly residual, mean of team-seasons | .302 / .285 / .231 / .239 / .087 | 125 / 121 / 118 / 126 / 128 team-seasons (se .025 to .029) | headline |
| the same, pooled over all player-weeks | .354 / .315 / .254 / .284 / .078 | about 1,600 pairs (se about .025) | the two estimators differ by up to .05 |
| WR1 with WR2 | -.027 (team mean), -.008 (pooled) | 131 team-seasons | not distinguishable from 0 |
| RB breakouts per season (proj 25th to 60th finishing top 12) | 2.6 | 13 events in 5 seasons (Poisson se .72) | 2.0 by ppg top 12; 2.6 vs 2.0 is not separable (P about .2) |
| Backs projected 25th to 60th ending above 1.5x projection | .201 | 164 back-seasons | the steadier target for the same mechanism |
| Rookie backs in the top 12 | 0.60 per season | 3 events | too noisy to chase to the decimal; direction only |
| RB top-12 hit / bust | .58 / .17 | 60 / 60 | bust se about .05 |
| RB backup ppg when the starter missed / played | 12.3 / 6.8 | | ratio 1.81 |

## Before | after | real (250 seasons each)

| Measure | before (v10) | after (v11) | real |
|---|---|---|---|
| QB-WR1 (team mean / pooled) | .273 / .280 | .288 / .298 | .302 / .354 |
| QB-WR2 | .250 / .259 | .271 / .277 | .285 / .315 |
| QB-WR3 | .048 / .046 | .239 / .240 | .231 / .254 |
| QB-TE1 | .217 / .220 | .242 / .247 | .239 / .284 |
| QB-RB1 | .049 / .049 | .087 / .087 | .087 / .078 |
| WR1-WR2 | -.006 / -.003 | -.003 / -.008 | -.027 / -.008 |
| Sim noise of these (team mean / pooled) | .004 / .003 | .004 / .003 | |
| RB breakouts per season | 1.94 (se .08) | 2.32 (se .09) | 2.6 (se .72) |
| RB rookies in the top 12 per class | .98 | .94 | .60 (3 events) |
| RB top-12 hit / bust | .562 / .214 | .546 / .228 | .58 / .17 |
| RB spearman (projection rank vs finish rank) | .750 | .745 | .66 |
| WR breakouts / hit / bust | 2.97 / .46 / .35 | 2.98 / .46 / .35 | 3.4 / .52 / .27 |
| TE breakouts / hit / bust | 1.70 / .60 / .16 | 1.76 / .60 / .17 | 1.8 / .55 / .18 |
| QB breakouts | 1.14 | 1.19 | 0.8 |
| Weekly spread, zero weeks, tier tables | unchanged within noise | | |
| Injuries, games missed, Questionable share (.051) and play rate (.73) | | identical | real .055 / .736 |
| Projection mean bias (projected minus actual, all skill) | +.57 ppg | +.53 ppg | real -.92 |
| Win-chance Brier (3,499 games; coin .25) | .2259 | .2323 | |
| Win-chance bin 0.2-0.3 / 0.7-0.8, predicted vs actual | .252 vs .252 / .739 vs .690 | .251 vs .320 / .743 vs .671 | |

## Mechanism in plain words

The quarterback's weekly score is the sum of his five pass-catching slots' shared normals (WR1, WR2, WR3, TE1, RB1), weighted so his own spread does not move.
That is a budget: the squares of the weights sum to one. In v10 a receiver's points followed that normal only through the count of his stats, so each
slot answered weakly (about .51 for WR1, .44 for WR3, .26 for a back) and the five real links (which need about 1.4 to 1.7 units) did not fit. The third
receiver got what was left (.05).

Fix, structural: each slot's shared normal now drives six things, not three: volume, yardage, touchdowns (the whole count, mixing included), game script,
efficiency, and catches (completions and receptions as a binomial quantile). A slot answers about 20 percent more to it (WR1 .61, WR3 .54, TE .52, RB .30),
so the budget suffices, and the weights simply equal real link over slot response. Receivers stay independent of each other, so WR1-WR2 is unchanged
(receivers still compete for the same targets only through the existing usage caps). No WR3 special case exists: all five weights come from the one rule.

Breakout backs: the real breakouts are mostly lead backs of modest projection (7 of 13 had no back ahead of them), and a back projected below the 24th hits
jobs that open and close. In v11, backs below the 24th of the projections (log-tier 12.8 ppg) ramp toward the role-change rate and promotion size of a depth back
(`rb_deep_from`, `rb_deep_to`), and the back behind a hurt lead back inherits 48 percent of his work instead of 40 (`LEAD2_ABSORB`, real backup ratio 1.81).
Depth backs' solid-season lift is halved (`b_rb_depth` .10 to .05) since the job changes now carry the other half. No extra spread was added to top backs or rookies.

## Things that got a little worse

- RB top-12 bust .214 to .228 (one se is about .02): the mid-board backs are better, so the rank of a star who has a normal season falls a little. The top-12
  points per game is unchanged (16.0 to 15.9).
- RB top-12 hit .562 to .546 (inside the noise).
- RB 37th to 48th band mean ratio 1.12 of projection against a real 1.05: a little high.
- Dynasty: rookie backs in the top 12 of a class .98 to .94 in the league harness; in 10-season dynasty runs RB rookies fall 1.22 to 0.81, WR rise 1.06 to 1.26,
  TE .61 to .72, QB .94 to 1.06 (54 classes each, se about .12 so only the RB drop is clear, in the wanted direction).
- WR1-WR2 pooled -.003 to -.008 (real -.008 pooled, -.027 team mean): no change worth chasing.

- Win chance (the recap number, from projections and fixed player spreads): a little more overconfident, Brier .2259 to .2323. The difference between two
  independent runs has a standard error of about .005 (1.4 se), the two 125-season halves of v11 differ by .008 from each other (.2363, .2283) and v10's by .001,
  so this is a leaning, not a finding. A channels-only run (no back changes) gave .2326, so it is not the back work. Player-level marginals (mean and spread of a week)
  were checked equal to v10 for QB, RB, WR and TE, team weekly spread is 23.1 to 23.3, and the better team wins the week .561 to .558. The one thing that did change
  is correlation inside a lineup that holds a quarterback and his own receiver (0.22 such partners per lineup), which the fixed-spread win chance does not see.
- Speed: a simulated week, v10 against v11, 15 weeks each, median 0.1733 against 0.1658 s (and 0.1636 against 0.1508 s on another run): not slower.

## What is not verified

- A real breakout rate of 2.6 is not separable from 2.0 with five seasons, so 2.32 is "clearly closer" but not provably better.
- The real third-receiver link rests on 118 team-seasons (se .025): the sim sits inside one se.
- Real rookie-back counts rest on 3 events.
