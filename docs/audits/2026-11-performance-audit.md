# Performance audit (2026-11-16): general performance pass

Request: "need to improve general performance". Earlier passes already exist and were NOT redone:
`docs/performance-audit-2026-11.md` (backend: trade ideas, waivers, analyzer), `docs/performance-audit-client-2026-11.md`
(web+mobile: supabase bundle, request dedupe, headshots, lazy screens), `docs/audits/2026-11-performance-audit-2.md`
(sim reads, CI), `docs/perf-budget.md` (phone harness + budget check). This pass re-measured the current `origin/main`
and went after what is still left.

All numbers are local (shared Apple M1 that other sessions were also loading, so wall times are noisy and CPU ms /
profile function time are the numbers to trust), against the stub Sleeper/Supabase harness `scripts/bench_endpoints.py`
(copy of `data/`, throwaway redis, real `data/players.db` never opened for write).

## Measured: backend (`bench_endpoints.py --profile`, 16 endpoints, current main)

| Endpoint | Cold (first hit for a league) | Warm p50 CPU | Response |
|---|---:|---:|---:|
| dashboard (full, with trade ideas) | 4,250 ms | 31.8 ms | 5.6 KB |
| dashboard `defer_trade_ideas` (what web/app call first) | 1,753 ms | 31.4 ms | 5.3 KB |
| leagues-glance | 2,729 ms | 1.0 ms | 0.6 KB |
| trade hub | 1,620 ms | 4.1 ms | 1.0 KB |
| waivers | 1,110 ms | 87.0 ms | 115 KB |
| gm plan | 950 ms | 12.9 ms | 2.6 KB |
| team rankings | 558 ms | 19.5 ms | 23 KB |
| my team | 441 ms | 24.9 ms | 12 KB |
| matchup | 424 ms | 49.8 ms | 22 KB |
| **rankings (limit 100)** | 140 ms | **47.6 ms** | 97 KB |
| **player search** | 140 ms | **48.0 ms** | 21 KB |
| **player rank** | 116 ms | **25.4 ms** | 0.3 KB |
| player quick view | 48 ms | 33.1 ms | 3 KB |
| 8 simultaneous cold users, whole session | 75.6 s wall, 12.4 CPU s/user | | |

Upstream call counts per endpoint were already checked by the earlier backend pass (no N+1 found); not re-litigated here.

### Where cold time goes (cProfile, repo functions, cumulative)
- Full dashboard cold 6.6 s profiled: `trade_ideas._build_trade_ideas_impl` 4.75 s (overflow/drop engine `plan_trade_overflow`
  3.3 s, `evaluate_swap` 2.2 s), `dashboard_engine._compute_trade_independent` 1.2 s, `build_news_tiles` 0.84 s
  (`contextual_news_alert` x166, `news_signal.phrase_index_matches` 0.37 s self). Trade ideas are already deferred
  off the first paint on both clients, which is why `dashboard_deferred` is the number users feel.
- `copy.deepcopy`: 2.0 M calls cold (1.25 s self, 2.4 s cum over a whole session), almost all pandas `__finalize__`
  attrs copies and `evaluate_swap` context copies. Candidate for a follow-up (not a one-line fix).
- **Warm /rankings, /players/search, /players/{id}/rank each re-ran `attach_canonical_ranks` + full-pool OVR rating +
  stat-percentile annotation on every request** (`services/mobile_api_service.py` rankings ~5403-5424, search ~5574-5581,
  player rank ~5503). Profile of one warm /rankings: 118 ms in the handler, of which 37 ms `annotate_rankings_stat_pool`,
  34 ms `attach_canonical_ranks`, 8 ms `overall_ratings_for_pool`. Players search fires this per keystroke. The fixture pool
  is 1.7 K rows; production pools are larger, so this cost scales up.

## Measured: web (`next build`, 46 routes)

Shared first-load JS is 137 KB gz on every route (11 chunks); the biggest app routes: `/gm-game` 270 KB gz,
`/trade-hub` 196, `/sample-league` 195, `/dashboard` 192, `/trade-analyzer/[leagueId]` 191. Sentry (440 KB raw), satori
(393 KB raw) and recharts (276 KB raw) are all lazy chunks, not on any route's first-load list (verified against
`.next/diagnostics/route-bundle-stats.json`), so there is no heavy top-level library import left to split.
`node scripts/perf/check_perf_budget.mjs` on current main fails one route: `/league-recaps/[leagueId]` first-load 1005 KB
vs budget 979 KB.

## Ranked findings

| # | Finding | Evidence | Status |
|--:|---|---|---|
| 1 | Rankings / search / player-rank recompute the ranked + rated + annotated pool per request | profile above | Fixed (see "After") |
| 2 | Dashboard cold: trade-idea search 4.75 s, news tiles 0.84 s, trade-independent 1.2 s | profile above | Follow-up (already deferred off first paint) |
| 3 | `deepcopy` of pandas attrs / swap contexts, 2.0 M calls cold | profile above | Follow-up |
| 4 | `/league-recaps/[leagueId]` over its first-load JS budget by 26 KB (CI budget step red on main) | `check_perf_budget.mjs` | Fixed (see "After") |
| 5 | Mobile: no `React.memo` anywhere; FlatList `renderItem` closures are inline (Players, Waivers, Trade Finder, Teams) so rows re-render on any parent state change | `mobile/src/screens/PlayersScreen.tsx:431` etc. | Follow-up (needs row prop stabilization, device check) |
| 6 | Web always-mounted chrome (TradeOutcomePrompt, PasswordRecoveryGate) is small (shared helpers); lazy-loading them would save little and delay the recovery gate, so not done | code | Not worth it |

## After

Method: same harness, `--only conc --endpoints rankings,player_search,player_rank,my_team,matchup --reps 8`, run with
`DERIVED_CACHE=0` (the kill switch, which computes exactly the old way) vs default; response hashes identical on all five
endpoints (rankings, search, player rank, my team, matchup).

| Endpoint (warm CPU p50) | Before | After | Change |
|---|---:|---:|---:|
| `/rankings?limit=100` | 48.9 ms | 18.3 ms | -63% |
| `/players/search` (every keystroke) | 49.4 ms | 18.9 ms | -62% |
| `/players/{id}/rank` | 20.7 ms | 7.2 ms | -65% |

Fix: `_ranked_pool()` in `services/mobile_api_service.py` memoizes the attach-ranks / full-pool OVR rating / stat-percentile
annotation per valued-pool content key (the existing `derived_cache.Memo`, 120 s TTL, single flight, private copy per
caller, untagged frames compute directly). Guard: `tests/test_ranked_pool_memo.py` asserts a second call does zero
rank/rate/annotate work, callers get private copies, and a different scoring context / pool / rating mode never shares.
Test isolation: `derived_cache.clear_all_memos()` plus an autouse conftest fixture, because valued-frame tags name a cache
entry, not content, and tests reuse league ids with different stubbed data (this also closes a latent leak for the other memos).

Web, first-load JS from `next build` (`.next/diagnostics/route-bundle-stats.json`, gzip from `scripts/web_bundle_report.mjs`):

| Route | Before | After |
|---|---:|---:|
| `/league-recaps/[leagueId]` | 1005 KB raw / 171 KB gz (over the 979 KB budget) | 957 KB raw / 160 KB gz |
| `/league-rankings/[leagueId]` | 1001 KB raw / 157 KB gz (at the budget) | 917 KB raw / 149 KB gz |

Fix: History, Storylines and Roundup (Recaps' non-default tabs, extracted to `LeagueHistoryTab.tsx` /
`LeagueStorylinesTab.tsx`, existing `LeagueRoundupTab.tsx`) and `ManagerProfileSheet` (mounts only after a tap, in Recaps
and League Rankings) are now `next/dynamic` chunks with a skeleton/no-op fallback. Same data, same UI. The budget file
ratchets `/league-rankings` to 963 KB so the win cannot silently regress; `check_perf_budget.mjs` now passes on all 46 routes.
Mobile twin: not applicable, mobile screens are already lazily evaluated (previous client audit) and RN has no first-load JS budget.

Not done this pass (ranked above as follow-ups): dashboard cold trade-idea search, deepcopy overhead, mobile row memoization.

## Round 2 (2026-11-16, same harness, current `origin/main` after the Today rebuild and PQV/team-sheet work)

Harness additions: `bench_endpoints.py` now also covers `team_sheet`, `depth_chart` and `injury_history` (the endpoints added with
the team sheet / PQV work). Numbers are local, noisy (shared M1); the profiled cumulative time and call counts are the ones to trust.
Response hashes: the volatile-stripped bodies from before and after are byte-identical for dashboard (full and deferred),
team sheet, my team and matchup (the only diff on an unstripped run is a "synced just now" / "N ago" age string, which the harness
strips). Same-league comparisons only (the harness numbers leagues by run order).

### Findings and results

| # | Finding | Before | After | Status |
|--:|---|---:|---:|---|
| 1 | `evaluate_swap` built the kept-rows frame slice (`before[~isin(...)]`, an astype over the whole roster frame plus attrs copies) on every uncached call even when the precomputed `after_profiles` made the frame unused | dashboard cold, profiled, 6.04 s; `passes` 3.54 s | 5.03 s; `passes` 2.69 s (-17% / -24%) | Fixed (lazy slice) |
| 2 | `run_weeks` rebuilt the free-agent pool's points once per availability scenario (per week x scenario x side), though they do not depend on who is present | `run_weeks` 1.03 s cum (1504 calls) | 0.93 s | Fixed (hoisted once per week; same floats) |
| 3 | `deepcopy`: 11.6 K pandas `__finalize__` attr copies per cold dashboard. Cause: the loader's provenance attrs (`public_player_*` cache status/timings, `structured_*` refresh fingerprints, 12-14 keys) ride on every derived frame and pandas deep-copies them each time a column is boxed or a frame sliced. Nothing downstream reads them (only the `load_players` caller and tests do) | 441 K deepcopy calls, 0.49 s cum | 162 K calls, 0.20 s cum (-63% / -59%) | Fixed (dropped when the valued frame is built; loader frame untouched) |
| 4 | Team sheet warm: `roster_value_model.league_needs` re-ran each request (its own cache is keyed by the frame *object* id, and the valued frame is a fresh copy per request); `/teams/{id}/profile` and `/my-team` had the same miss | team sheet warm p50 137 ms (0.17 s of it `league_needs`) | 62 ms (-54%) | Fixed (the content-keyed `_league_needs_memoized` the Analyzer already used) |
| 5 | Dashboard news tiles "0.84 s" (round 1) | 0.037 s on this fixture | | Not reproducible: it scales with the news feed size, not a code cost. No separate cache entry added |
| 6 | Trade-idea search itself (`plan_trade_overflow` -> `evaluate_swap`, 54 ideas x ~11 swaps) | 2.69 s of the 5.0 s full cold | | Follow-up. Remaining cost is real model work (4 `run_weeks` per swap); a further win needs a smarter candidate bound or sharing contexts across ideas, not a cache. Already deferred off first paint (`dashboard?defer_trade_ideas` cold 1.07 s) |
| 7 | Leagues-glance cold 2.8 s, trade hub cold ~4 s (first cold hit of a league, includes shared frame builds); warm 1.7 ms / 6 ms | | | Warm is fine; cold is dominated by the same shared valued-frame / needs builds, no new hotspot found |
| 8 | New endpoints: depth chart 7 ms warm, injury history 1.2 ms warm, team sheet see #4 | | | OK |

Warm / cold, same run (CPU ms p50, ms): dashboard cold 4,156 -> 3,560; dashboard_deferred cold 1,067 -> 1,027; team_sheet warm 137 -> 62;
matchup warm 50 -> 50 (unchanged; its cost is the projection pass).

Tests: `tests/test_perf_round2.py` (needs memo reuses work for the same content, accepts no status, a different frame does not share;
valued frame drops only load-provenance attrs and leaves the loader's own frame alone); the lazy slice and the pool hoist are guarded by
the existing `tests/test_performance_equivalence.py` (swap identical to the full-frame implementation) and `tests/test_trade_lineup_model.py`
(exact scenario enumeration).

### Mobile: FlatList row re-renders

Players, Waivers (explore list), Trade Finder (roster list) and Teams passed an inline `renderItem` that created fresh closures per row, so
every parent state change (search text, accordion, selection, sort) re-rendered every mounted row. Now each list has a stable
`renderItem` (`useCallback`) that hands the row only primitives plus stable callbacks; the row (`PlayerListItem`, `FreeAgentListItem`,
`RosterRow`, `TeamRowCard`) is `React.memo` and binds its own handlers. Only a row whose own props changed (e.g. the one accordion row that
opened) re-renders. Verified statically (tsc clean, 979 lib tests pass); no device profile (see the TestFlight-limit note: no rebuild).

### Web: first-load JS after today's UI work

`next build` + `scripts/web_bundle_report.mjs` (gz): /gm-game 270 -> 279, /dashboard 192 -> 202, /trade-hub 196 -> 202, /sample-league 195 -> 206,
/trade-analyzer 191 -> 197. `check_perf_budget.mjs` passes on all routes (no regression over budget). Dashboard growth is the Today
rebuild's page code (about 62 KB gz of route-only chunks, no heavy shared dependency). Trial: lazy-loading the two mini-game cards in
"More" saved only 1 KB gz, so it was not kept. No budget change.

## Round 3 (2026-11-17, after the UI batches #2031-#2045)

Method: same `scripts/bench_endpoints.py` harness, same machine and load; "base" is a clean `git archive` of the Round 2 commit
(8f1cf007) run on the same box, so regressions from the UI batches are real, not noise. Volatile-stripped response bodies for all 19 endpoints are
byte-identical before/after every backend change (`diff -rq`). Web numbers come from a production `next build` at 390px; the Today harness is new
(`scripts/perf/desk_cold.mjs`: 4x CPU, 4G or fast3g profile, API mocked from the bench bodies and delayed by each endpoint's measured cold/warm server time).

### Regressions found and fixed (PR #2046, merged 7b76d6b9)

| Endpoint | Round 2 base | main before | After | Cause |
|---|---:|---:|---:|---|
| my-team warm p50 | 22.6 ms | 49.6 ms | 25.4 ms | handcuff role (`_role_adjustment`) scanned the whole player pool per projected player; now a (team, position) index built once per lookup dict |
| matchup warm p50 | 50.4 ms | 78.5 ms | 38.1 ms | same |
| team sheet warm p50 | 60.0 ms | 72.1 ms | 60.7 ms | same |
| waivers warm p50 | 98.2 ms | 128.6 ms | 101.8 ms | shared waiver source built a `positive.loc[idx]` Series up to 3x per candidate; one `to_dict("records")` pass |
| dashboard cold (first league) | 3.65 s | 6.5 s | 4.2 s | waiver-alternative guardrail built the need model for all 12 rosters (480 uncached swaps) to read one; `league_needs(only_roster_ids=...)` |
| dashboard `defer_trade_ideas` cold | 1.0 s | 2.4 s | 1.2 s | same (the Today tile's waiver pick) |
| trade hub cold | 1.4 s | 2.6 s | 1.3 s | same |
| leagues-glance cold | 2.2 s | 4.4 s | 1.9 s | same |

Trade-idea search (the 2.5 s cold in `build_trade_ideas`): profile shows 2.0 s of it was `_waiver_alternative_for_need -> select_top_waiver_opportunity ->
shared_waiver_adds -> league_needs` (12 rosters x ~40 `evaluate_swap`), not the swap/overflow engine. League-wide calibration is unchanged; only the assessed
roster set shrinks, so the entry is identical (`tests/test_perf_round3.py`: subset equals the full table's entry, a cached full table serves a subset, and
`select_top_waiver_opportunity` returns identical rows). `build_trade_ideas` 2.5 s -> about 0.7 s. The `ranked.sort()` TypeError in
`_iter_blockbuster_send_packages` was already fixed on main (8386dc77, total-order key, `test_elite_acquisition_blockbuster.py`).

### Cold Today at 390px (PR #2050)

Cold waterfall (4G, 4x CPU): HTML + 22 scripts (335 KB gz) -> hydrate -> first API request at 0.87 s -> `GET /v1/leagues/{id}` (lens detection) -> only then the
four above-the-fold requests (team-rankings, matchup, needs, dashboard), +0.14 s later on the fixture and about +0.8 s with a realistic cold Sleeper league fetch.
Fix: those requests no longer wait for lens detection (Dynasty, the common case, keeps the lens; a redraft league remounts on the right lens on its first visit only, and the skeleton
holds until detection settles).

| Today, useful content, fast3g, median of 3 | main | #2050 |
|---|---:|---:|
| cold, league fetch 800 ms | 4685 ms | 3998 ms |
| cold, league fetch 150 ms | 4024 ms | 3972 ms |
| 4G, league fetch 150 ms | 2.28 s | 2.23 s |

Breakdown of the remaining fast3g cold (about 4.0 s): 2.6 s before the first API request (script download of 335 KB gz at 1.6 Mbps plus parse and hydrate), 1.2 s server time
of the deferred dashboard, the rest render. The 2.5 s target holds on 4G; on fast3g the JS download is the floor.

### Server verdict: latency/waterfall, not capacity

Local container (bench harness, stub Sleeper/Supabase at 30 ms nominal, 1 process, 431 MB max RSS for the whole run):

| Endpoint | cold ms (cpu ms) | warm p50 / p95 ms | cold upstream calls (Sleeper / Supabase REST) |
|---|---:|---:|---:|
| dashboard `defer_trade_ideas` | 1230 (982) | 31.4 / 69.1 | 8 / 3 |
| team rankings | 555 (428) | 21.0 / 24.4 | 18 / 1 |
| matchup | 417 (142) | 38.1 / 38.8 | 8 / 2 |
| my team | 438 (250) | 25.4 / 29.9 | 6 / 2 |
| trade hub | 1294 (1026) | 5.3 / 6.5 | 15 / 4 |
| waivers | 1081 (793) | 101.8 / 103.7 | 9 / 4 |
| leagues-glance | 1854 (1583) | 1.7 / 2.3 | 8 / 4 |

Warm is 20-100 ms and cold is 75-85% CPU (the Python is computing, not waiting on Sleeper or Supabase: even 8 serial 30 ms upstream calls are at most 240 ms of a 1.2 s cold).
With 4 workers and a quiet box (the owner's under 10% RAM / low CPU) there is spare capacity; what a user feels is that every visit is cold: the valued-frame and derived
caches expire after 120 s (`VALUED_PLAYERS_FRAME_TTL_SECONDS`, `derived_cache` TTL), so low traffic means nearly every visit recomputes (1.2 s deferred dashboard, 3.4 s for a worker's very
first request), then waits behind JS download and the fetch chain. Lead for a next pass: stale-while-revalidate plus a background precompute on league open, keyed on the players fingerprint instead of a 120 s bucket.

### Web bundles (`next build`, first-load JS raw KB; budget from `perf-budget.json`)

UI batches added about 10 KB raw (3 KB gz) to the shared chunks of every route (e.g. `/_not-found` 889 -> 900, `/dashboard` 1089 -> 1092); `/news` grew 982 -> 998 and was
over its 989 budget (CI red). PR #2047: the News League tab (pulls in all of Recaps) is a `next/dynamic` chunk: `/news` 998 -> 957, budget ratcheted 989 -> 985.
Checked statically (no regression found): `PageStatusLine` (65 lines, no state), `CompactModule` (two window listeners per module via `useSyncExternalStore`, cheap),
`PlayerAvatar` fallback (`pickAvatarSource`, per-id failure state), `verdictTone` (pure table lookups).

### App (static; no device build per the TestFlight limit) (PR #2051)

Eager import closure of `index.ts`: 263 project files, 1.6 MB source. `api.ts` pulled the 155 KB `simGame.ts` (221 runtime exports) onto the launch path through one helper
(`simDynastyPaths`); it moved to `simPaths.ts`. `App.tsx` imported the Inter barrel so Metro bundled all 18 weights (exported assets 10 MB -> 6.1 MB with the five used).
Already good: screens are lazy `require()`s, ads is a no-op shim. Remaining startup candidates (not changed, need a device to verify): `PlayerQuickViewSheet` (32 KB),
`PercentileExplorerSheet` (29 KB) and `PortfolioStanding` (31 KB) are eager though only mounted on tap; `configureRevenueCat()` runs in the first effect before fonts finish.
Mobile list re-render counts were not re-measured (no device); the Round 2 memoization is unchanged.

### Still slow

- Cold per-league CPU: `plan_trade_overflow` (about 31 `evaluate_swap` per idea, 24 ideas in leagues-glance cold = 3 s profiled) needs a candidate bound, not a cache.
- 120 s cache TTLs make every low-traffic visit cold (above).
- First-load JS 335 KB gz on Today; on fast3g the download alone is about 2 s.
- Web per-page cold/warm for Matchup, Team, League, Players, Waivers, Trades, Sim Home were not browser-measured (only Today has a harness); their API and bundle numbers are above.

## Round 4 (2026-11-17, after Round 3; the owner's first dashboard load on his phone took over 7 s)

Method: same `scripts/bench_endpoints.py` harness (quiet box, stub Sleeper/Supabase, redis-server), "base" is a clean `git archive` of `origin/main` before these PRs run
on the same box; web numbers from a production `next build` at 390px with `scripts/perf/desk_cold.mjs` (4x CPU, 4G, API mocked from the bench bodies and delayed by
the measured cold/warm server time). Volatile-stripped response bodies for all 8 endpoints below are byte-identical base vs new (`diff -rq`, no output).

### 1. Stale-while-revalidate for the expensive derived data (backend)

Why every visit was cold: the valued frame, league rankings, trade ideas, dashboard tiles and glance rows were cached under a clock bucket (`time // 120`). A bucket
is a staleness bound, not a fingerprint, so on low traffic nearly every visit found an expired entry and recomputed (3.4 s for a worker's first request, 4.2 s dashboard).

What changed:

- `modules/swr_cache.py`: `redis_swr_cache(cache_key, fresh_ttl, stale_ttl, compute)`. Fresh entry: served. Entry older than the fresh window but inside the stale window:
  served at once and one background thread (cluster-wide, Redis lock) recomputes and overwrites it. Miss: the same single-flight compute as before. Fail-open on any
  Redis error; a failing refresh keeps the stale entry and backs off 30 s. `SWR_CACHE=0` restores the plain TTL behaviour.
- The key now names the inputs: `league_value_settings.league_state_fingerprint` = league payload + rosters + traded picks + the versions of the players db, Sleeper
  metadata, FantasyCalc values, season stats and reconciled-valuation caches (`rankings.public_player_source_fingerprint`). A roster move, pick trade, setting change or
  values refresh is a different key, so it can only miss (synchronous compute); stale data is never served across a changed fingerprint. The stale window only bounds
  clock-dependent drift (week roll, risk by date) inside an unchanged data set (valued frame 1 h, rankings/trade ideas 30 min, tiles 15 min, glance 15 min).
- Applied to: the valued frame, the league rankings / summary + draft capital / roster-health frames, trade-hub ideas, the dashboard trade-independent tiles, the
  leagues-glance rows; the league-needs memo (`derived_cache.Memo(stale_ttl_seconds=...)`) serves stale in-process.
- `modules/league_prewarm.py`: league open (`GET /v1/leagues/{id}` and the dashboard) records the league in a Redis sorted set and warms its frames in the background; a
  scheduler re-warms leagues active in the last 24 h every 90 s (one worker per tick, Redis lock); every worker warms the same set at boot after the players load.
- Tests: `tests/test_swr_cache.py` (fresh hit, stale + one background refresh, changed fingerprint recomputes synchronously, failed refresh keeps stale, single refresher,
  valued frame identical fresh vs stale vs recomputed, tag still set), `tests/test_league_prewarm.py`.

First visit of a never-seen league (cold) and repeat visit after the fresh window expired ("revisit"; fresh TTLs shortened to 3 s and a 4 s pause in the bench, so the
expired-entry path is what is timed), ms:

| Endpoint | first visit base | first visit new | revisit base | revisit new |
|---|---:|---:|---:|---:|
| dashboard | 4060 | 4515 | 1690 | 948 |
| dashboard (deferred trade ideas) | 1214 | 773 | 476 | 121 |
| team rankings | 518 | 596 | 263 | 37 |
| trade hub | 2382 | 2544 | 2349 | 25 |
| my team | 515 | 501 | 236 | 159 |
| matchup | 417 | 359 | 96 | 94 |
| waivers | 941 | 965 | 548 | 596 |
| leagues glance | 3488 | 3633 | 3232 | 8.5 |

Warm p50 is unchanged (within 1-2 ms) on every endpoint. A truly first request in a fresh process is +3-6% (the fingerprint reads league/rosters/picks first; those are
the same Sleeper calls the compute makes and caches for 30 s); re-measured twice for team rankings and my team in isolation: base 2938/2988 and 820/849, new 3083/3047
and 871/890. Waivers and matchup are not behind these caches (their frames are shared but the per-request work is the 100 ms / 40 ms warm path), so they did not move.

### 2. `plan_trade_overflow`

`drops_for_overflow` evaluated up to 12 candidate cuts per needed cut with the full lineup-model verdict (`evaluate_trade`): the four weekly lineup solves, plus the
future-year lineups, the confidence model, the per-position story and the waiver pickup, none of which feeds `trade_score`. It now ranks candidates with
`roster_value_model.swap_score` (the identical `trade_score` expression, `evaluate_trade(score_only=True)` returns right after it) and builds the full verdict for the winner
only. A candidate-count bound was not used: `trade_score` is not monotone in the dropped asset's value under every posture (`(w_now-1)*k*dPts + k*F`, `w_future`), so a bound
cannot prove "no change in chosen results"; this one is exact by construction. Proof: `tests/test_overflow_score_only.py` compares the chosen cuts and the plan effect against
the pre-change selection (a full `evaluate_swap` per candidate) for 3 postures x 4 roster sizes (1-4 cuts), and asserts `swap_score == evaluate_swap(...)["trade_score"]`
bit for bit. `drops_for_overflow` for a 3-cut plan on the fixture: 37.7 -> 35.7 ms (-5%, median of 5, quiet box; an earlier run on a loaded box read 80 -> 66 ms,
the ratio is what to trust). That is a small win and the 3 s in leagues-glance cold is NOT fixed by it: profiling shows the time is the weekly lineup solves (`run_weeks`,
two scenario enumerations per candidate), not the informational work this skips. An exact candidate bound was not found, so none was shipped. Next step: share the
before-side lineup solve across the candidates of one cut (it is identical for all of them unless the dropped player is one of the uncertain-availability enumerated ones).

### 3. Today first-load JS (web)

`/dashboard/[leagueId]` first-load JS 1055 -> 1004 KB raw, 322 -> 305 KB gzip (-5%); every route shares the layout part: `/` 925 -> 894, `/_not-found` 862 -> 831, `/news` 920 -> 897,
`/matchup` 991 -> 977, `/my-team` 958 -> 944. What moved out of the first load (each is now its own chunk loaded after hydration): `StartHereCard`, `DirectionCheckinCard`,
`FirstValueOfferCard`, `DashboardAlerts`, `LeaguePulseCard` and both mini-games (all below the matchup card or conditional), the post-trade check-in sheet (loads only when a
pending outcome exists), the league-switcher sheet (loads on first tap of the crest) and the alert rows of the header bell (load on first open). Checked and already lean: auth
is `auth-js` + `postgrest-js` only, recharts is not in the shared chunks, no Stripe/Sentry on the route. What is left is the framework (react-dom 72 + next client 43 KB
gzip), supabase auth 30 KB, and the app shell/api client.
`perf-budget.json` ratcheted for 47 routes to the measured build + 3% (Today 1122 -> 1034).

Today on fast3g (4x CPU, median of 3): useful content 3998 -> 3879 ms; first API request at 2.5 s instead of 2.6 s. The deferred chunks still download after
hydration, so total bytes on the wire are about the same; the win is a smaller critical path, not fewer bytes.

### 4. Browser cold/warm per page (4G, 4x CPU, 390px, median of 3)

`scripts/perf/desk_cold.mjs` now takes any Desk path (`PAGE=/matchup/L1?...`): "useful" is a `<main>` with real text and no skeleton region; the mocked waivers / trade-hub /
glance endpoints use the bench cold/warm server times.

| Page | cold useful ms | warm useful ms | JS KB (transfer) |
|---|---:|---:|---:|
| Today (`/dashboard`) | 2123 | 940 | 329 |
| Matchup | 1535 | 1043 | 304 |
| League (`/league-rankings`) | 1567 | 895 | 274 |
| Players | 1005 | 842 | 287 |
| Waivers | 1922 | 1014 | 288 |
| Trades (`/trade-hub`) | 3385 | 970 | 331 |
| Sim Home (`/fantasy-sim`, shell only: the sim API is not mocked from real bodies) | 947 | 802 | 423 |
| Team (`/my-team`) | not measured: the page renders no content from the bench body, so the harness never sees "ready" | | 295 |

Worst page: Trades. Its cold time is the server (2.4 s cold `trade-hub`, the largest cold endpoint), and the request chain on the page was serial: the hub request, then
only after the hub rendered the 3-team ideas and the value-signals request. Fix: the page starts those two beside the hub request (coalesced and reused for 10 s by
`lib/requestCache.ts`, test in `trade-hub/[leagueId]/page.test.tsx`), so the sections fill about 150 ms earlier on a cold load, and the server side is the SWR above: the next
visit after the fresh window is served stale in 25 ms instead of 2.35 s. Cold-first Trade Hub is still bound by the 2.4 s of server compute.
Sim Home carries 423 KB of JS (the sim game bundle), the heaviest route measured; not changed here.

### 5. App (static: tsc, tests, `expo export`; no device build per the TestFlight limit)

- `PlayerQuickViewSheet` (32 KB) is a `React.lazy(require)` in `PlayerQuickViewContext`: evaluated on the first player tap, not at launch.
- `PercentileExplorerSheet` (29 KB) is lazy in `PlayerDetailScreen`: evaluated when a stat row is tapped.
- `PortfolioStanding` (31 KB) is lazy in `HomeScreen` and mounted after `InteractionManager.runAfterInteractions` (it sits below the fold; its ref `unlock()` is optional-chained).
- `configureRevenueCat()` moved after the first frame: `App.tsx` calls `scheduleRevenueCatConfigure()` (runs in `runAfterInteractions`). Every reader in `lib/revenuecat.ts`
  (`getEntitlementTier`, `getCurrentOffering`, `identifyRevenueCatUser`, `purchasePackage`, ...) now awaits `settled()` instead of reading `configured`, so a call made before
  the SDK is up waits for it rather than answering "Free" (a paying user's tags would flash) or dropping the `logIn`. Behaviour is unchanged, only later.
- Verified: `tsc --noEmit` clean, `npm test` 1000/1000, `expo export --platform ios` succeeds. Not verified on a device (startup time is not measured).

### Still slow

- First visit of a league nobody has opened (no prewarm, no stale entry): dashboard 4.5 s, leagues-glance 3.6 s, trade hub 2.5 s: the compute itself. Prewarm covers leagues that were
  opened before; a brand-new league still pays once. Trade ideas are not prewarmed (they depend on the user's roster, posture and GM targets).
- Waivers (about 100 ms warm, 0.95 s cold) and my-team/matchup were not behind these caches and did not move.
- `plan_trade_overflow` (about 3 s of leagues-glance cold): only -5% here; the weekly lineup solves dominate (see section 2). Needs the shared before-side solve, not a cache.
- Sim Home 423 KB JS; Today's critical path is still the framework + shell (about 250 KB gzip before any Today code).
- fast3g Today is download-bound (about 2.5 s to the first API request).

## Round 5 (2026-12-01): no real user should hit a cold per-league build

Method: `scripts/bench_endpoints.py` (stub Sleeper/Supabase at 30 ms, throwaway redis-server, throwaway `data/` copy, one process, `--only conc` = single user phase),
cold = first request for a never-seen league. New flags: `--prewarm` runs `league_prewarm.prewarm_league` for the league first (what the scheduler does to a league it
already knows); `--prewarm-seen` additionally models "this user opened the dashboard before" (the idea-search recipe is recorded) and the per-roster tile entries are gone.

### Why users still hit cold builds

1. Coverage: `league_prewarm` warmed at most 12 leagues per 90 s tick and at boot (most recent first). Every active league after the 12th was never warmed.
2. Scope: only the valued frame, rankings and draft capital were warmed. The waiver pool was a clock-bucket cache (`time // 120` in the key), so every Waivers visit after a
   2 minute lull was a cold 0.4 s rebuild and nothing could be stale-served; the Trade Hub / Dashboard idea search (2-3 s, per roster) was never warmed.
3. Fingerprint changes (an add, drop or trade) make a new key; nothing rebuilt it before the next user.
4. The "active" registry lives only in Redis, which is ephemeral here (no volume, `maxmemory 200mb` + `allkeys-lru`): after a Redis restart no league was known until each user returned.
5. Workers: each uvicorn worker has its own process-local memos (`league_needs`, QB pass-attempt memo, player dump); a restarted worker pays those on its first user.

### What changed

- `modules/league_prewarm.py`: the active set is fed by every league-scoped request (`resolve_league_path_id` -> `note_activity`) plus league open / dashboard, window 3 days
  (`LEAGUE_PREWARM_ACTIVE_DAYS`), up to 400 leagues (`LEAGUE_PREWARM_MAX_LEAGUES`). Each worker runs the same pass every 15 s; a per-league Redis lease (`lock:prewarm:lease:*`)
  makes one worker do each league per interval. Hot leagues (active in the last 30 min): every 60 s with refresh-ahead (an entry within 45 s of its 120 s fresh TTL is rebuilt
  inline, so a user only sees a fresh hit). Warm leagues: every 10 min in *ensure* mode (build a missing key only; an existing entry is left to stale-while-revalidate).
  Pacing: one low-priority thread per worker, 250 ms between leagues, 40 s budget per pass, and the pass stops while `sleeper_budget.over_soft_threshold()` (70% of 1000 calls/min).
- Per-roster idea searches: `trade_hub_engine.generate_trade_idea_records_cached` records its exact arguments (ids only) per league/roster; the scheduler replays them in the same
  mode. The cache key still embeds that roster's GM targets / untouchables, so a user's entry is never served to another user (test).
- `modules/swr_cache.py`: `warm_mode("ahead", s)` / `warm_mode("ensure")` (contextvar, only set by the scheduler).
- `modules/waivers_logic.py`: the waiver pool is now stale-while-revalidate keyed on `league_state_fingerprint`, not a clock bucket.
- Registry snapshot to `DYNASTYGM_STATS_CACHE_DIR` (already a named volume) every 2 min, restored at boot when Redis is empty.
- Boot: every worker builds the most recent league once in its own process, then the pass covers the rest.
- First request while cold: unchanged (and now 4.2 s -> 1.0 s once the league is warmed), the Dashboard's `defer_trade_ideas=true` first call (both clients already send it) returns without the idea search.

### Numbers (ms, cold first request; before = origin/main)

| Endpoint | never warmed (before) | league warmed by the scheduler | returning user (recipe recorded) |
|---|---:|---:|---:|
| dashboard | 5534 | 2313 | 295 |
| dashboard (deferred first call) | 4222 | 1009 | |
| waivers | 1512 | 946 | 346 |
| team-rankings | 668 | 221 | |
| my-team | 589 | 559 | |
| matchup | 595 | 493 | |

my-team and matchup do not move much: what is left there (about 0.12 s of 0.25-0.35 s) is the caller's own saved-league rollover lookup (per user, Supabase + Sleeper), which is
correctly not shared. Warm calls are unchanged (dashboard 35, waivers 96, my-team 23, matchup 43, team-rankings 16).

### Not covered (stated plainly)

- A brand-new (user, league) pair's FIRST ever dashboard idea search and Waivers bundle (about 1.5 s): nothing to replay yet. The deferred first call keeps the dashboard's first paint fast;
  Waivers has no deferred mode.
- The per-roster dashboard tile entry (`dashboard_trade_independent_tiles`) and the waiver roster bundle are keyed on the caller's roster and posture and are not replayed.

### Owner steps (none are code; not changed here: compose/Caddy/supabase are off limits for this change)

1. Redis memory: `docker-compose.yml` runs `redis-server --maxmemory 200mb --maxmemory-policy allkeys-lru` (`mem_limit 256m`). Pickled valued/waiver frames are MBs per league and lens;
   400 warmed leagues will not fit and LRU eviction turns warmed entries back into cold ones. Suggest `--maxmemory 768mb`, `mem_limit: 1g` (the 16 GB box has about 8 GB free by the
   compose header). Check `redis-cli info stats | grep evicted_keys` after a day; it should stay near 0.
2. Optional env on `mobile-api`: `LEAGUE_PREWARM_ACTIVE_DAYS` (default 3), `LEAGUE_PREWARM_MAX_LEAGUES` (default 400), `LEAGUE_PREWARM=0` kill switch.
3. After deploy, watch `sleeper_budget` calls/min: the warm pass stops at the soft threshold, so it can only borrow idle budget.

## Round 6 (2026-12-09): "first load is slow" on the owner's phone, signed in, opening Today

Method: Playwright Chrome, iPhone 390x844, DPR 3, CDP 4x CPU, 4G 9/1.5 Mbps with 150 ms RTT, against a local production build
(`next build && next start`, API origin and Supabase on different localhost origins like production) talking to a local API
(`services.mobile_api_service` behind a stub Sleeper/Supabase at 30 ms, throwaway Redis at the production 200 MB / allkeys-lru,
copy of `data/`) with fixture leagues. Signed-in session seeded in localStorage. "usable" = the Today `<main>` has real text and no
skeleton region left. Median of 1 to 4 loads per cell (cold-server cells are single loads of distinct never-seen leagues). The harness is a throwaway local script, not committed; `scripts/perf/desk_cold.mjs` and `scripts/bench_endpoints.py` are the committed equivalents.
Every API response carries `Server-Timing: app;dur=<ms>` (already present), captured per request.

### What the waterfall showed (first visit, warm server, before)

| t (ms) | event |
|---:|---|
| 150 | HTML (TTFB), FCP about 450 |
| 373 | early-fetch script sends the dashboard request (done at about 540) |
| 1140 | the 23 initial JS chunks (about 350 KB wire) are downloaded and hydrate |
| 1180-1320 | only now do team-rankings, matchup, my-team-needs, the league record and 5 other reads leave |
| 1760 | matchup (the hero) answers: 150 ms RTT + 477 ms of server time. Today is usable |

So with a warm server the first paint was bound by hydration plus a SECOND round trip for the hero's reads, and the matchup read itself
was 320-480 ms warm (it is live, so never response-cached). With a cold server (no warmed league, evicted Redis) the dashboard compute
(2.2-3.4 s, cProfile: news article player-identity scans 0.5 s, waiver pick 0.6 s, league needs 0.5 s, rankings frame 0.4 s) is the
whole wait, and the page shows a skeleton for all of it.

### Root causes and fixes

1. Hero reads left after hydration. `lib/earlyFetch.ts` already started the dashboard request from an inline script in `<head>`; the other
   first-paint reads (team rankings, matchup, team needs, the league record that settles the valuation lens) waited for the bundle. The
   script now starts all five in the same tick (same token, same API origin, exact URLs `lib/api.ts` asks for, single use, same
   user/league/URL binding and TTL; kept in a second global `__fdEarlyMore` so the dashboard entry keeps its shape). On `/` it does the same
   for the remembered league. All five are in flight at about 0.4 s instead of 1.2 s.
2. Matchup re-parsed the 5 MB season aggregate a dozen times per request (`sleeper._load_cached_season_stats`, 33 ms each; 0.4 s of the
   0.52 s request). Memoised by (path, mtime_ns, size); callers get row copies, so the shared object cannot be edited. Matchup warm p50
   322 -> 40 ms. This also speeds every other endpoint that reads weekly rows without fetching.
3. A cold server shows a skeleton, and so did every first paint of a returning user. Today now keeps a last-known copy per account on the
   device (`lib/todaySnapshot.ts`): dashboard body plus the matchup / needs / rankings reads, painted in a layout effect at hydration with
   a small "Updating" pill, replaced when the live answer lands. If the server cannot be reached (offline, timeout, 5xx) the view stays
   and the pill says so with a retry; any other answer (league gone, access ended) drops the copy and shows the error. Isolation: stored
   under `u:<userId>:fgl:today-snapshot:v1:<league>:<lens>` (the account-isolation scope, purged on sign-out and user change), every
   entry also carries the user id, reads need the id, 6 h maximum age, 450 KB cap per entry, 4 entries per user, never written in privacy mode.

### Before / after (ms, "usable" unless noted)

| Scenario | before | after |
|---|---:|---:|
| First visit, warm server | 2288 (LCP 1860) | 1443 (LCP 1452) |
| First visit, never-seen league (cold server), median of 3 | 2890 | 2679 |
| Returning visit (cached shell), warm server | 1563 | 605 |
| Returning visit, cold server (Redis flushed between visits), snapshot on / off | 2401 and 3521 (off) | 631 to 731 (on, 5 loads) |
| Time the hero's reads leave | 1180-1320 | 370-410 |
| `/matchup` warm p50 (bench) | 322 | 40 |

The returning/cold "before" is the same build with the snapshot removed from storage (the true pre-change number is at least that: it also
lacked the early companions). First visit with a cold server is still bound by the server (dashboard compute 2.2 s on one worker while the
other reads compete for it); the fix for that is prewarm coverage and Redis headroom (Round 5 owner steps), not client work.

### Not changed, and why

- The shared shell (about 350 KB wire, hydrate at about 1.15 s on this profile) is the floor of a first visit. `lib/api.ts` (220 KB of
  source: one object literal, so nothing tree-shakes) is imported by the auth context, header and shell nav and is the largest single
  piece; splitting it per domain is the next shell cut (not done here: it touches every page).
- Today's waivers read (`/waivers?limit=25`, feeds the waiver card's cut / bid / board tile) does not gate first paint (it starts after the
  queue names a waiver add) but its per-roster board is 0.1 s warm and 1.1-2.3 s cold. A per-(league fingerprint, roster, lens) cache or
  warming it in `league_prewarm` is the next step; the board is per user (drop suggestions use the caller's untouchables) so it must stay per user.
- `news_signal.phrase_index_matches` scans every rostered name against every article (0.5 s on a process's first dashboard build): an
  Aho-Corasick or word n-gram index would remove it; the multi-word case is a raw substring match today, so the replacement needs an equivalence test.

### Owner steps (no code)

1. Redis memory (Round 5 step 1) is still the main lever for cold first visits: `--maxmemory 768mb`, `mem_limit: 1g`; check `evicted_keys`.
2. Caddy: gzip/zstd for `application/json` from the API origin, and `Cache-Control: public, max-age=31536000, immutable` for `/_next/static/*`
   on the web origin (verify with `curl -sI`); confirm HTTP/2 or 3 between phone and both origins (the early fetches share one connection).
3. After deploy, spot-check `Server-Timing` on `/v1/leagues/<id>/matchup` (expect tens of ms warm).

Mobile: no change needed. The app's react-query cache is persisted (24 h gcTime) and already paints the last-known Today on launch; there is no
equivalent of the first-visit shell or the head-script early fetch on a native client.

## Round 7 (2026-12-12): first open of an unwarmed league

Method: `services.mobile_api_service` in-process (ASGI transport), LIVE Sleeper reads (public league 1325866097718620160, roster 3, about
120 ms RTT from the dev box), throwaway copy of `data/`, throwaway in-memory-style Redis, Supabase stub, real `players.db` copy never
opened for write. "Boot" = what `_lifespan` does before traffic. Every cell is a separate process with a fresh Redis, so "cold" is a league
nobody opened recently.

### Root causes (cold first call, boot already done)

1. Each endpoint walked its upstream reads serially in its own request thread: league, user, rosters, users, traded picks, then ONE
   transaction feed per week (14 serial round trips, 1.9 s on the waivers read) and one matchup feed per week. About 3-4 s of pure waiting.
2. `nfl_schedule` (games.csv) had no single-flight: the first-paint reads (matchup, My Team, waivers, dashboard) each downloaded it at the
   same moment (3 concurrent 0.5-0.9 s fetches) and nothing loaded it at boot.
3. Boot warmed the player universe only; the season aggregate and the schedule were paid by the first requests after a deploy.
4. Nothing started the league warm before the first league request: `/v1/me` (sent at app start) knew the account but warmed nothing.

### Fixes

- `modules/league_bundle.py`: one bounded (8 threads, process-wide) parallel fan-out of the independent reads, started from
  `resolve_league_path_id` BEFORE the rollover check, from `/v1/me` (default league, with the governor-checked `league_prewarm.touch`) and
  from league save. Same cached / single-flight / budget-aware calls the endpoints make, so outputs cannot change; debounced 45 s per
  league; does nothing over the Sleeper soft threshold; per-week feeds only when nothing (not even a stale copy) is cached, so re-opening
  a league never multiplies Sleeper calls. `LEAGUE_BUNDLE=0` turns it off.
- `sleeper.get_transactions_for_weeks`: the serial season scan on the waivers path now overlaps (same results, same order).
- `nfl_schedule._load_games_uncached`: one fetch at a time per process.
- Boot: season aggregate, then player frame (that order: a rebuilt aggregate is part of the frame fingerprint), in parallel with the schedule.

### Before / after (seconds, same league, same data; response hashes identical for waivers, my-team, dashboard, team-rankings, needs)

See the PR description for the table. Not changed: the waiver board itself (1.0-1.4 s, cached + prewarmed by #2332) and the playoff-odds
simulation behind it (not in the league prewarm steps on purpose: it is the most expensive step and #2325 made the loop CPU-bound by design).

## Round 8 (2026-12-13): what the phone downloads and animates (web only)

Method: production (https://app.fantasygmlab.com) and a local production build of the same code, one headless Chrome, iPhone 390x844 DPR 3,
4x CPU, 1.6 Mbps / 150 ms RTT (CDP). Lighthouse 13 (simulated throttling) for a second opinion. Medians of 2 runs. Signed-in routes cannot be
reached from the harness, so `/sample-league` stands in for the shell.

### Findings

- The shell is not the problem: about 330 KB gzip of JS per route (react-dom + Next are 115 KB of it), 20-29 chunks, no chart / date / icon
  library on first load, supabase-js only through the auth context. `lib/api.ts` compiles to one 38 KB (10 KB gzip) chunk (220 KB is types and
  comments), so splitting it per domain would save a few KB and touch 223 files: not done.
- `/dynasty-rankings/<pos>` rendered 54 `<img>` with `loading="eager"` (the first 50 rows) and React 19 turned 51 of them into `<link rel=preload
  as=image>` in `<head>`: about 1.5 MB of Sleeper JPEGs (23-110 KB each, drawn at 36 px) requested before the first script, on one shared
  connection. The last JS chunk finished at 11.7 s on this profile (hydration, navigation, everything interactive).
- The player page hero photo (opacity 0 until hydration confirms it loaded) is the LCP element; Sleeper's 100 KB JPEG made that 3.3 s.
- 25 glowing avatars on the rankings page = 50 infinite compositor animations running all the time, most of them off screen.
- Lighthouse reports a 5 s "unattributable" long task on `/` under simulated throttling; real Chrome with 4x CPU shows TBT 35 ms and no such task
  (trace: nothing above 250 ms of script, GPU/raster tasks tiny), so it is a headless software-raster artifact, not a page cost.
- Not changed: aurora layers (3 gradient layers + field + sweep, transform-only, no blur filters, 8 or fewer visible backdrop-filter elements on
  every route measured). Cannot be measured without a real GPU; the glow change above is the part that can.

### Fixes

- `PlayerAvatar` requests headshots through `/_next/image` (WebP, width = circle x 3 rounded up to 64/96/128/256/384), `images.remotePatterns`
  allows only `sleepercdn.com/content/nfl/players/**`, 30 day cache. Mobile and the shared `avatarFallback` twin are untouched.
- Ranked list: 12 eager rows instead of 50; the hero avatar is eager with `fetchPriority=high`.
- `prestige-glow` pauses while scrolled out of view (one shared IntersectionObserver).

### Before / after (local production build, same machine, same throttle)

| Route | metric | before | after |
|---|---|---:|---:|
| /dynasty-rankings/wr | head `<link rel=preload as=image>` | 51 | 16 |
| | image KB on the wire | 1555 | 78 |
| | last JS chunk done (ms) | 11700 | 4100 |
| | LCP (ms) | 1612 | 1672 |
| | running animations | 50 + 5 | 12 + 5 |
| /dynasty-players/<slug> | LCP (ms) | 3300 | 3000 |
| | image KB | 86 | 22 |
| JS gzip KB, every route | | unchanged (+0.5 KB raw) | |
## Round 9 (2026-12-13): signed-in cold start of Today (the owner's "initial load takes too long")

Round 8 could only measure public routes. This round signed in (anonymous guest session through the app's own connect flow, public Sleeper
league 1325866097718620160 saved as default) and measured production https://app.fantasygmlab.com in one headless Chrome: 390x844,
4x CPU, 1.6 Mbps / 150 ms RTT, cache disabled (cold) or on (warm). Marks: first skeleton, Today's first real content (shell + hero tiles).

Cold waterfall for the owner's entry, the bare site "/" (PWA `start_url`), signed in with a remembered league:

| t (ms) | event |
|---:|---|
| 0-280 | HTML (skeleton is already in it; first paint ~700 with CSS) |
| 285-2500 | the 20 shell chunks, ~220 KB gz, in parallel: the critical path (bandwidth bound) |
| 666-1500 | first-paint reads (dashboard, league, rankings, matchup, needs) already in flight from the early-fetch script |
| ~2700 | hydration; LandingAuthIsland redirects "/" to the league |
| 2765-3620 | SECOND chunk wave: the dashboard route's own chunks (about 95 KB gz), discoverable only after the redirect |
| 3688-3900 | third wave (3 small lazy chunks), then Today paints at ~3800 |

Root cause: on "/" the redirect to Today waited for the landing bundle to download and hydrate, and only then did the browser learn which
route chunks it needed. A direct /dashboard/<id> open paints at ~2900, so the redirect cost ~0.9 s on a phone.

Fix: the inline early-fetch script (already reading the persisted session and `fgl.lastLeague.v1`) now does the island's own fast-path redirect
itself (`location.replace`, same `?name=`), under the same conditions (same user, clean "/" with only utm_* params, no held trade bridge or
return path) plus a 15 s sessionStorage loop guard; otherwise it keeps the old behavior (start the reads, let the island redirect).

| Scenario (ms, 2 runs) | first skeleton | Today real content |
|---|---:|---:|
| "/" cold, before | 673 / 681 | 3784 / 3804 |
| "/" cold, after | 592 / 644 | 2798 / 2879 |
| "/" warm, before | 282 | 1003 |
| "/" warm, after | 327 | 843 |
| direct /dashboard/<id> cold (unchanged) | 648 | 2936 |

("After" was measured on production by injecting the new script at head-parse time, since the change is not deployed yet.)

Already fine, not changed: skeleton is in the server HTML; auth does not gate the reads (the stored session is read synchronously by the
inline script and by supabase.ts' fast path); the API is same-origin (`/__api`), so there is no separate API connection to preconnect;
the Supabase preconnect is already emitted. What remains is bandwidth: ~340 KB gz of JS at 1.6 Mbps is 1.7 s of pure transfer.

Also fixed in this round (not performance): Today's overlay layering on iOS Safari (page content is now one isolated stacking context
under all portaled overlays) and the Waiver adds tile saying "No adds worth it" with a best move on the board (the waivers read only ran
when the dashboard queue named a lead add; it now always runs, and the row says "Checking the waiver board" / "Waiver board unavailable
right now" until it can truthfully say "No adds").
