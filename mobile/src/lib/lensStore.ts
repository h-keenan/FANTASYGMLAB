import { userStorage } from './userStorage';
import { registerAccountCacheReset } from './accountCaches';
import { api, type ValuationLens } from './api';

const KEY_PREFIX = 'fgl:league-lens:';

/**
 * The lens the server detected for a league on an earlier visit (redraft -> 'Non-Dynasty', dynasty/keeper -> 'Dynasty').
 * A league's type does not change, so the remembered value is the right lens for the first read of the next launch; the league
 * read still confirms it. Without it the launch-time Today prefetch could not know the lens and a redraft league would
 * flash Dynasty numbers. Web twin: readStoredLens in web-next/src/context/ValuationLensContext.tsx.
 */
export async function readStoredLens(leagueId: string): Promise<ValuationLens | null> {
  if (!leagueId) return null;
  try {
    const raw = await userStorage.get(KEY_PREFIX + leagueId);
    return raw === 'Dynasty' || raw === 'Non-Dynasty' || raw === 'Rebuild' ? raw : null;
  } catch {
    return null;
  }
}

export async function writeStoredLens(leagueId: string, lens: ValuationLens): Promise<void> {
  if (!leagueId) return;
  try {
    await userStorage.set(KEY_PREFIX + leagueId, lens);
  } catch {
    // Best-effort only.
  }
}

/**
 * The lens for a league when no screen (and so no context) is involved: what an earlier visit remembered, else the server's own
 * `default_lens` from the league read (redraft -> 'Non-Dynasty'). Used by background reads that run outside a league screen.
 */
export async function resolveLeagueLens(leagueId: string): Promise<ValuationLens> {
  const remembered = await readStoredLens(leagueId);
  if (remembered) return remembered;
  return detectLeagueLens(leagueId);
}

const inFlightDetection = new Map<string, Promise<ValuationLens>>();
registerAccountCacheReset(() => inFlightDetection.clear());

/**
 * Reads the league once for its server-decided lens. Callers asking while a read is in flight (Home's launch warm-up and the
 * lens provider on Today) share that one request; a failure is dropped at once so a retry asks again.
 */
export function detectLeagueLens(leagueId: string): Promise<ValuationLens> {
  const pending = inFlightDetection.get(leagueId);
  if (pending) return pending;
  const promise = api
    .getLeague(leagueId)
    .then((response) => {
      const detected: ValuationLens = response.default_lens === 'Non-Dynasty' ? 'Non-Dynasty' : 'Dynasty';
      void writeStoredLens(leagueId, detected);
      return detected;
    })
    .finally(() => {
      if (inFlightDetection.get(leagueId) === promise) inFlightDetection.delete(leagueId);
    });
  inFlightDetection.set(leagueId, promise);
  return promise;
}
