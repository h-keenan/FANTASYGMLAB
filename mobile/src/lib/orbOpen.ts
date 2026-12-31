/**
 * What opening a row of the GM orb menu does (every opener: the menu rows, search hits, the orb itself). Pure, no react-native imports.
 *
 * A row that needs a league, opened with no league in view, used to pop to Home, which does nothing when Home is already open: it
 * looked like a dead tap. It now tries the league in view, then the last one used, then the first saved league the page can be built
 * from; only when there is none does it show the "Connect a league first" prompt (lib/noLeaguePrompt.ts).
 */
import { firstLeagueFor } from './leaguePlatform.ts';

export interface OrbLeague {
  leagueId: string;
  leagueName: string;
}

export type OrbOpenDecision =
  | { kind: 'open'; league: OrbLeague | null }
  /** `otherSitesOnly`: the person has leagues, but none this page can be built from. */
  | { kind: 'prompt'; otherSitesOnly: boolean };

export function decideOrbOpen(input: {
  route: string;
  needsLeague: boolean;
  league: OrbLeague | null;
  savedLeagues: ReadonlyArray<{ league_id: string; league_name: string }>;
}): OrbOpenDecision {
  if (!input.needsLeague) return { kind: 'open', league: null };
  if (input.league) return { kind: 'open', league: input.league };
  const saved = input.savedLeagues.map((row) => ({ leagueId: row.league_id, leagueName: row.league_name }));
  const usable = firstLeagueFor(input.route, saved);
  if (usable) return { kind: 'open', league: usable };
  return { kind: 'prompt', otherSitesOnly: saved.length > 0 };
}
