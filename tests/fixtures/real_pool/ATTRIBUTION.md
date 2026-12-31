# Fixture attribution

These files are small excerpts of nflverse data (https://www.nflverse.com/), licensed CC BY 4.0
(https://creativecommons.org/licenses/by/4.0/). nflverse does not endorse this project.

- `players.csv`: the nflverse players file, 9 columns kept, 336 players kept (the best players of each position in 2022 to 2024 and the draft classes of 2022 to 2025 up to pick 130).
- `roster_2025.csv`: the nflverse 2025 roster file, 9 columns kept, the same players.
- `stats_player_week_2022.csv.gz`, `..._2023.csv.gz`, `..._2024.csv.gz`: the nflverse weekly player stats, regular season, only the columns the reader uses, rows of the kept players and of defenders with a defensive stat.
- `games.csv`: the 2022 to 2025 regular-season rows of nflverse `games.csv` (nfldata), ten columns kept.
- `injuries_2025.csv`: the nflverse weekly injury report (`injuries_2025.csv` in its release files), weeks 5 to 7, only the rows with a game status (Out, Doubtful, Questionable) of the kept players, 11 columns.

Changes: trimmed by us. Rebuilt by `scripts/build_real_pool_fixture.py` from files downloaded by hand. Licence gate:
docs/advanced-stats-licensing-2026-11.md. No data from any other provider is in these files.
