# Sim realism package 1: player-model-9 (teammates, backups, kickers, injuries)

Source: the 2027-01 read-only realism audit of the Fantasy Sim. New games in every mode (solo, friends, Ranked, Daily, Gauntlet) now use
`player-model-9`; every saved game keeps the model it was created with (`player_model_v8.py` is the frozen copy of `player-model-8`, and
`tests/test_sim_game_model_versions.py` pins its file hash and the state digests of v8 games byte for byte).

Method: full 12-team PPR seasons through the real engine with the current new-game defaults, a 2025 Sleeper panel pool (never `data/players.db`),
compared with the repo's real 2021-25 panel (`modules/sim/calibration/data/panel.json.gz`, nflverse-derived). Before = `player-model-8` on 100 seasons
(seeds 2000-2099) and 150 half-PPR seasons (1000-1149); after = `player-model-9` on 20 seasons (2000-2019) plus a second seed set of 20 (2100-2119) and 62
seasons (3000-3061) for league-level checks. Real numbers rest on five seasons, so no target is tighter than that sample supports.

## What changed

1. Teammates move together. The engine hands each player his NFL team's weekly shock (`ScoringSession._week_mapping`, three independent standard
   normals per seed, team and week: volume, yardage, touchdowns; `player_model.team_week_shocks`). The same seed, team and week give the same numbers for
   every player of the team in every mode. Only the scoring draw gets them: the hidden expected points, every projection and every AI decision read the
   plain mapping. The model applies them as a Gaussian copula per channel (`SHOCK_LOAD`), so each player's own weekly spread and tails stay where they
   were (measured below) and only the teammates' draws now move together.
2. Backups. Team roles follow a new "lead" scheme (`team_roles.py`, `ROLE_SCHEME = "lead"`): the next healthy player behind a vacated depth starter
   inherits his role (so the second back takes the lead role, where v8 left him a plain starter and handed a third back a small uplift). One inheritor
   per vacated starter, his level never passes the starter's, and the next player behind him sees a smaller committee share (`LEAD_SECOND`, no role, no
   label). The projection the user and the AI see uses the same resolver as the engine (`RoleBook(scheme)`), so "Filling in for X" stays true.
3. Kickers. Season level: a kicker no longer gets skill-player busts, slumps or role changes (`k_arch`, `role_k`), a wider solid season (`k_sigma`) and
   a level that matches the real 0.98 of projection. Weekly: field goals and extra points are binomial (a team can only attempt so many), not
   negative binomial. Injury hazard 0.6 to 0.38 of a skill player's.
4. Injuries. Per-position hazards `(QB .84, RB .89, WR .91, TE .81, K .38)` (v8 `1.2, 1.05, 1.0, 0.95, 0.6`), a slightly longer absence each so games
   missed and season enders stay where they were, and a two-game return ramp `0.88, 0.95` (v8 `0.91` for one game). The real return dip is 0.916
   of pre-injury points per game over the next three games but rests on n = 88; the model targets about 0.95 for the first two games (measured 0.964
   over three games, n = 502) and does not chase the real point estimate.

## Before, after and real

| Measure | v8 before | v9 after | Real (2021-25) |
|---|---|---|---|
| Weekly residual correlation QB1 with RB1 / WR1 / WR2 / TE1 | +.007 / -.006 / -.004 / .000 | +.086 / +.304 / +.281 / +.268 (second set +.065 / +.281 / +.276 / +.225) | +.087 / +.302 / +.285 / +.239 |
| Correlation WR1-WR2, WR1-TE, RB1-WR1 (side effect, see limits) | about 0 | +.23 / +.18 / +.09 | -.03 / -.02 / +.02 |
| One player's weekly sd, QB 20 ppg / WR 16 ppg (model level) | 6.81 / 8.49 | 6.79 / 8.50 | n/a |
| Group keeps this share of its normal points when its lead player misses: RB / WR / TE / QB | .41 / .56 / .29 / .59 | .65 / .66 / .55 / .70 | .69 / .66 / .57 / .77 (QB n = 10) |
| Backup realized / projection when the starter missed: RB / WR / TE | .99 / .91 / 1.35 | 2.01 / 1.25 / 2.57 | 1.92 / 1.15 / 2.13 |
| Kicker weekly points: mean / sd | 7.09 / 5.21 | 8.16 / 4.76 | 7.89 / 4.64 |
| Kicker P(<=1) / P(<5) / P(>=20) / P(>=25) / max | .136 / .41 / .024 / .0053 / 44.2 | .070 / .283 / .017 / .0012 / 28.2 | .070 / .250 / .015 / .0011 / 26 |
| Kicker season points per game / projection (mean, sd, p5) | .84, .23, .48 | .975, .21, .64 | .983, .21, .68 |
| Kicker games missed | 11.6% | 6.6% | 7.3% |
| Kicker 17-week total K1 / K12 | 177 / 110 | 184 / 134 | 174 / 128 |
| Missed-game runs per 100 played games QB / RB / WR / TE | 8.6 / 6.7 / 6.5 / 6.9 | 5.8 / 5.6 / 6.4 / 5.8 | 6.0 / 5.6 / 5.7 / 5.7 |
| Games missed per season, skill players | 2.64 | 2.37 | 2.38 |
| Season enders per 100 player-seasons | 16.7 | 15.8 | 17.5 |
| Length of absences 1 / 2-3 / 4-8 / 9+ | .44 / .29 / .22 / .05 | .40 / .31 / .24 / .05 | .40 / .31 / .24 / .05 |
| Next three games after an absence / before | 1.007 | .964 | .916 (n = 88) |
| Team weekly score sd (12-team PPR) | 22.7 | 22.5 (62 seasons) | 23.8 (NFL team offense, not fantasy) |
| Playoff odds shown (Brier, n team-weeks) | .1685 (4,320) | .1729 (4,464) | calibrated when the bins match |
| Win chance shown (Brier, n) | .2268 (2,098) | .2197 (868) | same |

Weekly points by position and tier (mean, sd, P(>=30)) did not move beyond sampling noise (for example WR1-12: 16.05 / 8.16 / .086 before, 16.00 / 8.18 / .088
after, real 17.00 / 8.61 / .108; RB1-12 16.94 / 7.92 / .091 before, 17.21 / 8.06 / .096 after, real 16.23 / 7.74 / .078). Realized / projection by tier:
QB .79, RB .94, TE .96, WR .94 (real .83, .96, .90, .98; the pool's QB projections run hot, see the audit).

## Known limits (measured, not fixed here)

* Receivers of one team now move together with each other too (WR1-WR2 +.23), where real receivers do not (-.03): a real QB's passing is the sum of his
  receivers' yards and touchdowns, so a big day for one is a smaller day for another. A single shared game script cannot give QB-WR .30 and WR-WR 0. The
  fix is structural (draw the receivers, then build the quarterback's passing line from them) and is a separate package.
* The running-back group keeps .65 of its points when the lead back is out (real .69) and the backup uplift is 2.01 against 1.92; the quarterback group keeps .70
  against .77 (real n = 10). The top-12 kickers score 5 percent above the real top-12 (the harness projections for kickers run high).
* Playoff odds: the mid bins are 4 to 6 points more confident than the results (0.30-0.50 predicted .444 actual .397; 0.50-0.70 predicted
  .553 actual .613; 0.70-0.85 predicted .769 actual .721). The v8 run on the same seeds showed the same direction at 2 to 3 points; the difference is inside
  the sampling noise of 60 seasons and the odds module (`game_posture.playoff_odds`) was not changed. Team weekly score sd did not move, so the win-chance
  spread (`win_prob`) needed no change.

## Not in this package (notes for the next ones)

* Questionable and game-day inactives: the sim has no surprise inactives (0 of 176,800 player-weeks) and no Questionable tag; real Questionable players
  (5.5% of player-weeks) play 73.6% of the time (n = 531). Needs a game-day status layer and a lineup-lock decision.
* Rookies: rookie RBs finish top 12 1.5 times a class against 0.6 real; year-one ppg for the top six RB slots is 11.5 against 9.2. Dynasty only.
* Breakouts: players projected 25 to 60 who finish top 12 run 1.2 per season for RBs against 2.6 real.
* League-wide hot and cold seasons: the sim's realized / projection level by season has sd .020 against .049 real (`draw_environment` is still not wired).
* Mode flags: autosub, credit, fill and steady are on for solo and off for Ranked, Daily and Gauntlet; Gauntlet has no `oneseason_v`; the fill hole cover runs
  only when the league is not shared (`game_engine.py`); AI trade offers to people exist only in solo.
