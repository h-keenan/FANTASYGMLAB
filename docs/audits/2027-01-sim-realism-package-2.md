# Sim realism package 2: player-model-10 (game-day status, rookies, breakouts, receivers, one flag list)

Source: the 2027-01 read-only realism audit of the Fantasy Sim and the "not in this package" list of package 1
(`docs/audits/2027-01-sim-realism-package-1.md`). New games in every mode use `player-model-10`; every saved game keeps the model it was created with.
`player_model_v9.py` is the frozen copy of `player-model-9`, and `tests/test_sim_game_model_versions.py` pins its file hash and the state digests of v9
games (old flags and every current flag) byte for byte. The v9 digests were produced by the unmodified `origin/main` code before any change here.

Method: as package 1. Full 12-team PPR seasons through the real engine, compared with the repo's real 2021-25 panel
(`modules/sim/calibration/data/panel.json.gz`, nflverse-derived) and the 2021-25 injury reports (`data/injury_history/`, read-only). Player-level results
(breakouts, reliability, game-day) use each real season's own pool, so sim and real compare at identical projections: 5 seasons x 8 seeds = 40 seasons per
version. League-level checks use the 2025 pool, 40 seasons (20 for the final receiver fit). Rookie classes come from 6 ten-season dynasty runs (54 classes).
Real numbers rest on five seasons (rookies: 11 to 41 players a bucket), so no target is tighter than that sample supports.

## What changed

1. Game-day status (`status_v` 1, fresh games only). A hurt player can be listed Questionable or Doubtful before kickoff. The label is a pure function of the
   hidden availability mask plus one stored uniform per week (`game_day_labels`, fitted to the 2021-25 reports: a first missed week is Questionable .29 / .15 /
   .03 for a 1 / 2-3 / 4+ game absence, Doubtful .08 / .07 / .015; later weeks of an absence Q .06, D .02; the return week Q .30; an ordinary week Q .04). Whether a
   Questionable player plays is decided only at kickoff, so a listed player can be a late scratch. Only the label is public: `state.gameday` holds
   {player: "questionable" | "doubtful"}, the `game_day` event carries labels only, and the scoring step alone asks the model for who is really out
   (`game_gameday.py`, the only code that does). Every view, projection, alert, lineup help and AI decision reads the label. The lineup projection of a listed
   player is his mean times .74 (Questionable) or .03 (Doubtful), so an AI GM with a better healthy option starts him, and one without keeps him. A Questionable
   player who plays scores .89 of his normal week (real .90). Autosub already replaces any starter who is not in the game, so a late scratch is covered
   (reason "inactive", shown as "Did not play"). An absence nobody listed is announced the moment it starts, exactly as before. Real NFL leagues skip all of it.
2. Rookies (fresh dynasty games). `ROOKIE_SLOT_FIT` rescales a generated class by position and class rank (1-6, 7-12, 13+): RB x .79 / .50 / .44, WR x .86 / 1.0 /
   .88, so the year-one opportunity by slot matches the real rookies. It runs in `rookie_class` only when the model carries the table and `rookie_v` is 1+.
   Tight ends and the WR 7-12 bucket are left alone (see limits). Redraft pools carry the real projection of their rookies and need nothing.
3. Breakouts. Running backs only: a breakout back's chance (`pb_rb`), his extra points (`gain_rb`) and the solid level of a depth back (`b_rb_depth`) are raised;
   the outcome for receivers and tight ends is unchanged (they already matched), and a rookie back keeps his own first-year terms.
4. Receivers of one team. Each pass catcher (WR1, WR2, WR3, TE1, RB1 by preseason projection) draws through his own normal per channel; the quarterback's is the
   unit-variance weighted sum of theirs (`QB_SLOT_WEIGHT`). The quarterback still moves with each receiver and the receivers do not move with each other.
5. One list of new-game flags (`game_types.new_game_flags`), used by solo, Friends leagues, Ranked and Gauntlet pools. Exceptions, each for a rule of its own:
   a real NFL league takes no simulated-week flags; `fill_v` (Auto-manage fills a hole from free agents) and `steady_v` (an AI team answers one offer the same way
   all week) are solo only, because a shared league has no auto-manage and people answer each other's offers; `dtrade_v` is solo, and shared only when the draft
   is live; `seat_reserve_v` is Friends leagues only. Daily does not use it: a day's game is rebuilt from its date for everybody, so its rules may not change
   under a day already under way. Before: Ranked got `oneseason_v` only, Gauntlet none, Friends `oneseason_v`, `seat_reserve_v`, `autosub_v`.
   Now Ranked, Gauntlet and Friends also get `autosub_v`, `status_v`, `credit_v`.

The client shows the label with the existing injury chip and tone badge (Questionable yellow, Doubtful and Out red) on the player rows, the matchup rows and the
player sheet, web and app from one byte-identical `simGame.ts` (`simGameDayLabel`, `simInjuryStatus`, `simPlayerStatusLabel`). No new design.

## Before, after and real

| Measure | v9 before | v10 after | Real (2021-25) |
|---|---|---|---|
| Listed Questionable: share of player-weeks / plays | 0 / n/a | .051 / .726 | .055 / .736 (n = 531) |
| Listed Doubtful: share / plays | 0 / n/a | .0045 / 0 | .005 / 0 (n = 44) |
| Questionable and played: points / own season mean | n/a | .92 (median .86) | .90 (median .83) |
| Games missed per season QB / RB / WR / TE | 2.44 / 2.28 / 2.43 / 2.19 | 2.44 / 2.33 / 2.43 / 2.19 | 2.66 / 2.43 / 2.29 / 2.29 |
| Missed-game runs per 100 played games | 5.91 | 5.92 | 5.72 |
| Length of absences 1 / 2-3 / 4-8 / 9+ | .40 / .32 / .24 / .04 | .40 / .31 / .24 / .05 | .40 / .31 / .24 / .05 |
| Rookies in the top 12 per class, RB / WR (dynasty, 54 classes) | 1.74 / 1.35 | 1.07 / .98 | .60 / 1.00 |
| Rookie year-one ppg, RB slots 1-6 / 7-12 / 13+ | 11.4 / 7.1 / 4.6 | 9.4 / 5.5 / 4.0 | 9.2 / 4.2 / 2.7 |
| Rookie year-one ppg, WR slots 1-6 / 7-12 | 11.7 / 6.3 | 10.4 / 6.6 | 9.9 / 7.2 |
| Breakouts per season (proj 25-60 to top 12) RB / WR / TE | 1.55 / 2.85 / 1.68 | 1.73 / 3.30 / 1.65 | 2.6 / 3.4 / 1.8 |
| Rank correlation, projection to finish RB / WR / TE | .73 / .50 / .73 | .71 / .51 / .74 | .66 / .56 / .70 |
| Top-12 hit rate RB / WR / TE | .60 / .46 / .60 | .57 / .45 / .61 | .58 / .52 / .55 |
| Top-12 bust rate (24th or worse) RB / WR / TE | .19 / .33 / .16 | .21 / .35 / .15 | .17 / .28 / .18 |
| Backs projected 25-60: share over 1.5x / over 2x their projection | .107 / .020 | .135 / .040 | .20 / .05 |
| Weekly correlation QB1 with RB1 / WR1 / WR2 / TE1 | .09 / .30 / .28 / .26 | .05 / .30 / .27 / .24 | .087 / .302 / .285 / .239 |
| Correlation WR1-WR2 / WR1-TE1 / RB1-WR1 | +.23 / +.19 / +.09 | -.03 / +.01 / -.02 | -.03 / -.02 / +.02 |
| Correlation QB1-WR3 | +.24 | +.05 | +.25 |
| Seconds to sim a week (solo, 12 teams) | .28 | .23 to .28 | n/a |
| Saved events of a 17-week game (bytes) | 601,791 | 598,883 | n/a |

Rookie buckets are the class slot by position (real: RB 30 / 26 / 13, WR 30 / 30). Breakouts and hit and bust rates use the real projections of each season, so
the only difference between the two columns is the model. The correlation rows are measured the way package 1 measured them (weekly residual against the
player's own season mean). Package 1's own table: the injury, backup and teammate rows above were re-measured (backup ppg when a starter missed: RB 11.1 against
6.0 played, WR 12.3 / 9.1, TE 5.7 / 2.7, as before). The kicker rows, team-level rows and Brier scores were not re-run; nothing in the kicker, weekly-spread or
odds code changed, and the kicker assertions of `tests/test_sim_teammates_backups_kickers.py` pass on v10.

## Known limits (measured, not fixed here)

* Running-back breakouts: 1.73 a season against 2.6 real (13 players in five seasons, so a sampling error near .7 either way); the share of backs who pass 1.5x
  their projection is .135 against .20. A wider reach needs the usage caps of `game_usage.py` (`USAGE_CAP`, `TIER_A/B`), shared by every saved game, and
  loosening them only moved the count to 1.85 in a trial, so they were left alone. Receivers and tight ends match within noise. Busts did not move beyond noise.
* Rookies: the RB classes still put 1.07 rookies a class in the top 12 against .60 real (six ten-season runs against five real classes); the 7-12 and 13+ RB
  buckets run 1.3 ppg above real. The TE class (1-6 year-one ppg 4.8 against 6.4 real, 27 players) and the WR 7-12 bucket were not raised: raising them lifts the
  league's tight-end level over ten seasons past what `tests/test_sim_rookie_v.py` allows, and the real sample is too small to justify it.
* Receivers: one unit of variance is shared between the quarterback's five slots, so each link is a budget. QB with WR1, WR2, TE1 and RB1 are near real (RB1 .05
  against .087, inside the sampling noise of n = 128), and the third receiver gets what is left (.05 against a real .25).
* A backup quarterback can be listed Questionable or Doubtful (the label is drawn for every player); it changes nothing he does.
* League-wide hot and cold seasons (`draw_environment`) are still not wired; AI trade offers to people exist only in solo.

## Tests

`tests/test_sim_package_two.py` (no answer carries the hidden outcome: listed players who play and who are scratched have the same public row, same status, same
keys; the `game_day` event has labels only; autosub covers a late scratch and never uses a scratched player as the sub; slot shocks; the flag list),
`tests/test_sim_game_model_versions.py` (v9 hash and digests, v10 resumes and replays).

Changed assertions (each for a changed requirement, none relaxed): the newest model is v10 (`default_model`, `player_model.MODEL_VERSION`, the routing test);
`test_sim_isolation.py` lists `player_model_v9.py` among the pure engine files (a purity check, not an allow-list); the shock mechanics tests in
`test_sim_teammates_backups_kickers.py` now run against the frozen v9 module, which still has that shock; `test_sim_rookie_v.py` builds its "a save from before
rookie_v" pool with the v9 model a real such save has (later seasons play under the save's model); the stored settings of a new Friends league and a new Ranked
league in `test_sim_commissioner.py`, `test_sim_friend_waivers.py`, `test_sim_friend_leagues.py`, `test_sim_oneseason_v.py` list the shared flags (`autosub_v`,
`status_v`, `credit_v`); the digest pins of `test_sim_stability_v.py` and `test_sim_longrun_regression.py` (saves from before player-model-10) and the seed-2
empty-slot count of `test_sim_cover_v.py` (30 to 5 on v10, under the bound of 3 only on v9; seeds 3 to 5 on v10 give 22 to 1, 21 to 0, 19 to 0) now name the v9 model
they were fitted under (`realism_p1_report._new_game` gained an optional `model_id`). The new test file is `test_sim_package_two.py` because
`test_sim_isolation.py` only recognises letters and underscores in a sim test name.
`tests/fixtures/posture_golden.json` was not touched; the page-fixture files were regenerated with `scripts/sim_page_fixtures.py` (the claim ids in the
answers shift by one).
