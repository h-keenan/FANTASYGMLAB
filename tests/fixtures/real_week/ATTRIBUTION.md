# Fixture attribution

These files are small excerpts of nflverse data (https://www.nflverse.com/), licensed CC BY 4.0
(https://creativecommons.org/licenses/by/4.0/). nflverse does not endorse this project.

- `stats_player_2025_trim.csv.gz`: the nflverse `stats_player` weekly file for the 2025 regular season, every row kept,
  only the columns the reader uses kept.
- `games_2024_2025_reg.csv`: the 2024 and 2025 regular-season rows of nflverse `games.csv` (nfldata), ten columns kept.
- `pool_2025_preseason.csv`: a small player pool made by us from the 2024 `stats_player` file only (average half-PPR points
  per game, our own scoring engine), so it holds nothing about how 2025 went. Changes: re-scored, re-grouped and trimmed by us.

Rebuilt by `scripts/build_real_week_fixture.py` from files downloaded by hand. Licence gate:
docs/advanced-stats-licensing-2026-11.md. No Sleeper or ESPN data is used anywhere in these fixtures.
