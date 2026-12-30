import { registerAccountCacheReset } from './accountCaches.ts';

/**
 * Lenses that were only a GUESS (league detection failed or timed out, so reads went out under the default). Anything read under
 * one of them must never be written to the persisted cache, or the next launch would restore a wrong-lens page as if it were
 * right. Pure and RN-free; the persist filter and the lens provider share it.
 */
const guessed = new Set<string>();

const keyOf = (leagueId: string, lens: string) => `${leagueId}|${lens}`;

export function markLensGuessed(leagueId: string, lens: string): void {
  if (leagueId) guessed.add(keyOf(leagueId, lens));
}

/** The real lens arrived: that lens is no longer a guess (data read under it was right all along). */
export function markLensConfirmed(leagueId: string, lens: string): void {
  guessed.delete(keyOf(leagueId, lens));
}

export function isLensGuessed(leagueId: string, lens: string): boolean {
  return guessed.has(keyOf(leagueId, lens));
}

export function resetLensGuesses(): void {
  guessed.clear();
}

registerAccountCacheReset(resetLensGuesses);
