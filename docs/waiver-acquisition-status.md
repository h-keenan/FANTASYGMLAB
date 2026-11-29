# Waiver acquisition status (free agent vs waivers)

Every unrostered player on `GET /v1/leagues/{id}/waivers` carries `acquisition`,
`acquisition_reason` and `acquisition_until` (`modules/acquisition_status.py`).

| acquisition | meaning | UI |
| --- | --- | --- |
| `free_agent_now` | Not on waivers and his game has not kicked off (or his team is on bye): add instantly, no claim, no bid. | "Free agent · add now" chip, "Add now" button, no bid |
| `on_waivers` | Dropped by a manager and still inside the league's `waiver_clear_days` hold. `acquisition_until` is the latest release time. | Existing "Claim" + bid chip |
| `locked_until_waivers` | His game has kicked off this week. Sleeper locks him until the league's waiver clear day. | Not a Priority Add this week |
| `unknown` | The data cannot settle it. The reason says why. | Existing claim UI, no "Add now" |

## Sleeper rules used (sources fetched 2026-11-28)

* Waivers for Regular Season and Playoffs, https://support.sleeper.com/en/articles/3978868-waivers-for-regular-season-playoffs
  Players are free agents until their game starts; a player whose game has begun "will lock at kickoff and remain on
  waivers until your selected waiver clear day". Dropped players wait the league's "Time Players Are On Waivers After
  Drop" (its example: 2 days is 47 hours). A free-agent add dropped inside 24 hours returns straight to free agency.
* After Game Waivers and Custom Daily Waivers, https://support.sleeper.com/en/articles/3242468-after-game-waivers-custom-daily-waivers
  Once a player has played he cannot be added until the league's clear day; daily waivers put players on waivers until a
  processing time.

## Inputs

* League settings: `waiver_clear_days` (drop hold), `daily_waivers`, `waiver_day_of_week`, `waiver_type`.
* Recent transactions (this week and last, `sleeper.get_transactions_or_none`): completed `free_agent` / `waiver` drops.
* Real kickoff times (`modules/nfl_schedule.py`, `game_has_started`).

## Never guessed

* Sleeper does not expose the clear time of day and does not document the `waiver_day_of_week` numbering, so a locked
  player's reason names "the league's next waiver clear day" and `acquisition_until` stays null. A drop hold's `until` is
  `drop time + waiver_clear_days` (an upper bound; Sleeper releases slightly earlier).
* `unknown` (with a reason) for: offseason, daily waivers, a transaction feed that could not be read, a recent drop in a
  league that does not report `waiver_clear_days`, a missing schedule or kickoff time.
* Sleeper documents no per-player "add" deep link, so "Add now" opens the league in Sleeper (the same handoff the claim
  note uses). We never submit adds.

## Ranking

`waivers_logic.free_agent_urgency` adds points, only for `free_agent_now`: starter-level (fills a need or is a bigger
upgrade per the lineup model, 2), covers a hurt starter of yours (2), Sleeper trending add (1), and a game still ahead
this week so he can start (1). The points reorder otherwise-comparable adds (same need rank, before the points-per-week
band); they never promote a player the model does not already call actionable. `steal_available` = starter-level AND can
start this week. Locked players are removed from Priority Adds; on-waivers players keep the bid advice.

## Push

`waiver_steal` ("Steal Available Now", `push_triggers.waiver_steal_push_item`) fires when the top ranked add is a
`steal_available` free agent. It follows the user's existing "Waiver reminders" category toggle, is deduped per
league / week / player, and goes through the sweep's quiet hours and daily / weekly caps. It is not a reserved
time-critical category. Today's tile shows "Steal available now" only when the waivers read Today already makes (when
the dashboard names a waiver add) contains a steal.
