import type { LeaguesGlanceResponse } from './leaguesGlance.ts';
import { glanceRecordParts } from './leaguesGlance.ts';
import type { SwitcherStanding } from './placeSwitcher.ts';

/**
 * The league switcher's record and place per league, from the leagues glance the app already holds in memory (lib/glanceCache.ts
 * `peek`, never a read of its own): "7-3" and "2nd of 12". A league the glance has no record for gets no entry, so its row keeps its
 * old "12 teams" line. Web twin in spirit: web-next/src/lib/switcherStandings.ts (the site has the saved Your leagues snapshot instead).
 */
export function standingsFromGlance(glance: LeaguesGlanceResponse | null | undefined): Record<string, SwitcherStanding> {
  const out: Record<string, SwitcherStanding> = {};
  for (const l of glance?.leagues ?? []) {
    if (!l.record) continue;
    const { record, rank } = glanceRecordParts(l.record);
    if (record || rank) out[l.league_id] = { record: record || null, place: rank || null };
  }
  return out;
}
