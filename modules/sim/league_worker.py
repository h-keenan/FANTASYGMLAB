"""The shared-league clock: ``python -m modules.sim.league_worker`` runs ONE pass and exits.

A timer on the server runs it every minute (no in-process thread, no GitHub cron). A pass opens this week's public league when it
is missing, starts leagues whose sign-up closed and plays one sim week for every league that is due. It is idempotent and safe to
overlap: leagues are leased, a lease that lapses (a killed pass) is simply picked up again, and a league moves at most one step per
pass. With ``SIM_LEAGUES_ENABLED`` off it does nothing and touches no database. Needs ``SUPABASE_URL`` and
``SUPABASE_SERVICE_ROLE_KEY`` in the environment (the same service role the API already uses).

Exit code 0 when the pass ran (or the flag is off), 1 when the league tables are not available or any league errored, so a timer
unit can alert on it.
"""

from __future__ import annotations

import json
import os
import sys
from datetime import datetime, timezone
from typing import Any, Callable, Mapping
from urllib.parse import urlparse

from modules.sim import friend_clock, friend_league, friend_trades, gauntlet_rules, league_alerts, league_chat, moderation_alert, real_data, real_pool, real_week
from modules.sim import league_core as core
from modules.sim.league_store import LeagueStore, ServiceRoleLeagueBackend
from modules.sim.store import SimStoreError


def real_pool_loader() -> core.PoolLoader:
    from modules.sim import game_api
    from modules.sim.inputs import RealSimInputs

    inputs = RealSimInputs()
    return lambda settings: game_api._pool_for(inputs, settings.scoring_settings)


def real_store(environ: Mapping[str, str]) -> LeagueStore:
    parsed = urlparse(environ.get("SUPABASE_URL", "").strip())  # a pasted .../rest/v1 URL reduces to the project origin
    url = f"{parsed.scheme}://{parsed.netloc}" if parsed.scheme and parsed.netloc else ""
    key = environ.get("SUPABASE_SERVICE_ROLE_KEY", "")
    if not url or not key:
        raise SimStoreError("Supabase tables are not set up yet.")
    return LeagueStore(ServiceRoleLeagueBackend(url, key))


def main(argv: list[str] | None = None, *, environ: Mapping[str, str] | None = None, store: LeagueStore | None = None,
         pool_loader: core.PoolLoader | None = None, now: Callable[[], datetime] | None = None, out: Any = None,
         real_source: Any = None, real_pool_data: Any = None) -> int:
    env = environ if environ is not None else os.environ
    out = out or sys.stdout
    ranked, friends, gauntlet = core.leagues_enabled(env), friend_league.enabled(env), gauntlet_rules.enabled(env)  # any of the flags keeps the clock running
    real = real_week.real_enabled(env)  # REAL_LEAGUES_ENABLED: leagues on real NFL weeks (real_week.py); off, a real league is never touched
    if not (ranked or friends or gauntlet or real):
        print(json.dumps({"enabled": False}), file=out)
        return 0
    try:
        league_store = store or real_store(env)
        league_store.ready()
        moment = (now or (lambda: datetime.now(timezone.utc)))()
        # a real league's players come from the nflverse tables, never from the sim pool (real_pool.py)
        # (a caller that hands in its own ``pool_loader`` and no ``real_pool_data`` is a test: the server never does)
        extra = {"real_on": True, "real_source": real_source or real_data.TableSource(league_store.b)} if real else {}
        if real and (pool_loader is None or real_pool_data is not None):
            extra["real_pool_loader"] = real_pool.real_pool_loader(real_pool_data or real_pool.TablePoolData(league_store.b), real_week.real_scoring)
        with league_alerts.sync_mode():  # SIM_ALERTS_ENABLED: this process ends with the pass, so its alerts are sent before it does
            result = core.run_pass(league_store, moment, pool_loader or real_pool_loader(), open_weekly=ranked, gauntlet_on=gauntlet, **extra)
    except SimStoreError:
        print(json.dumps({"enabled": True, "error": "league tables are not available yet"}), file=out)
        return 1
    # Friends leagues are on the same timer as ranked ones: ``run_pass`` plays every league that is due whichever flag is on, so the steps
    # below (hosts of deleted accounts, pauses that ran out, trade offers that ran out or are due for review) run on every pass too. Their results are reported only when the friend flag is on.
    for key, step in (("hosts_passed", friend_league.settle_hosts), ("lobby_hosts_passed", friend_league.settle_lobby_hosts), ("pauses_ended", friend_clock.resume_due), ("trades_settled", friend_trades.sweep)):
        try:  # a friend-league table or column that is not there yet never stops the leagues that just ticked
            done = step(league_store, moment)
        except SimStoreError:
            done = 0
        if friends:
            result[key] = done
    try:  # deleted chat messages lose their text for good after 30 days, also when the flag has since been turned off; a missing table is nothing to do
        purged = league_chat.purge(league_store, moment)
    except SimStoreError:
        purged = 0
    if purged or league_chat.enabled():
        result["chat_purged"] = purged
    if league_chat.enabled():  # one line of counts so reports do not wait unseen: a report is to be handled within 24 hours (docs/fantasy-sim-api.md)
        try:
            result["chat_reports"] = league_chat.open_reports(league_store, moment)
        except SimStoreError:
            result["chat_reports"] = None  # not read: never "nothing waiting"
    # Last, after the pass is done: tell the founders soon about new reports (one line per period, counts only; never raises, never blocks the pass).
    alert = moderation_alert.run(league_store, moment, env)
    if alert:
        result["moderation_alert"] = alert
    print(json.dumps({"enabled": True, **result}), file=out)
    return 1 if result["errors"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
