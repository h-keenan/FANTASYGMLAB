import { api, ApiError } from './api';
import { getLastLeague } from './lastLeague';
import {
  buildHomeWidgetSnapshot,
  type Fetched,
  type HomeWidgetSnapshot,
} from './homeWidgetSnapshot';
import { clearHomeWidgetData, homeWidgetsEnabled, homeWidgetsNative, widgetGeneration } from './homeWidgetsNative';
import { pickLeague } from './homeWidgetSnapshot';
import { userStorage } from './userStorage';

const PREV_KEY = 'fgl:home-widget-prev';
const MIN_GAP_MS = 60_000;

let inFlight: Promise<void> | null = null;
let lastRun = 0;

async function attempt<T>(run: () => Promise<T>): Promise<Fetched<T>> {
  try {
    return { status: 'ok', data: await run() };
  } catch (e) {
    return e instanceof ApiError && e.status === 404 ? { status: 'missing' } : { status: 'failed' };
  }
}

async function readPrevious(): Promise<HomeWidgetSnapshot | null> {
  try {
    const raw = await userStorage.get(PREV_KEY);
    const parsed = raw ? (JSON.parse(raw) as HomeWidgetSnapshot) : null;
    return parsed && parsed.v === 1 ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Builds and writes the widget snapshot. Call when the app opens, refreshes or goes to the background. Never throws,
 * never blocks the app, and does nothing while the switch is off. Guests count as signed out (nothing is written).
 */
export function refreshHomeWidgets(opts: { signedIn: boolean; isGuest: boolean; force?: boolean }): Promise<void> {
  if (!homeWidgetsNative || !homeWidgetsEnabled) return Promise.resolve();
  if (!opts.signedIn || opts.isGuest) {
    clearHomeWidgetData();
    return Promise.resolve();
  }
  if (inFlight) return inFlight;
  if (!opts.force && Date.now() - lastRun < MIN_GAP_MS) return Promise.resolve();
  const native = homeWidgetsNative;
  const run = (async () => {
    const gen = widgetGeneration();
    try {
      const index = await api.getPortfolioIndex();
      const leagues = (index.saved_leagues ?? []).map((l) => ({ league_id: l.league_id, league_name: l.league_name }));
      const last = await getLastLeague();
      const league = pickLeague(leagues, last?.leagueId ?? null);
      const none = { status: 'failed' } as const;
      const [matchup, moves, alerts] = await Promise.all([
        league ? attempt(() => api.getLeagueMatchup(league.league_id)) : Promise.resolve(none),
        leagues.length ? attempt(() => api.getDeskMoves()) : Promise.resolve(none),
        league ? attempt(() => api.getLeagueAlerts(league.league_id, 10)) : Promise.resolve(none),
      ]);
      const snapshot = buildHomeWidgetSnapshot({
        now: Date.now(),
        signedIn: true,
        leagues,
        lastLeagueId: last?.leagueId ?? null,
        matchup,
        moves,
        alerts,
        previous: await readPrevious(),
      });
      // The account was cleared or switched while we were fetching: drop this result.
      if (gen !== widgetGeneration()) return;
      const json = JSON.stringify(snapshot);
      await native.write(json);
      await userStorage.set(PREV_KEY, json);
      lastRun = Date.now();
    } catch {
      // Best effort. A failed refresh leaves the last snapshot in place; it goes stale and the widget says so.
    }
  })();
  inFlight = run.finally(() => {
    inFlight = null;
  });
  return inFlight;
}
