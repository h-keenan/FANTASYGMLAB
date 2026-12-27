/**
 * Where a tap on The Desk goes, as app routes (the web twin builds URLs in components/desk). Pure so it runs under node --test.
 * Read-only product: every destination is an existing screen; nothing here changes a lineup.
 */
import { leagueHomeRoute } from './leaguePlatform.ts';

export type DeskRouteKind = 'matchup' | 'waivers' | 'trade_hub' | 'news' | 'home';
export type DeskTarget = { name: string; params: Record<string, unknown> };

/** A league's own page for a Desk row: Matchup, Waivers (on the player when one is named), Trade Hub, its Today, or its home. */
export function deskTarget(kind: DeskRouteKind, leagueId: string, leagueName: string, playerId?: string): DeskTarget {
  const base = { leagueId, leagueName };
  switch (kind) {
    case 'matchup':
      return { name: 'Matchup', params: base };
    case 'waivers':
      return { name: 'Waivers', params: playerId ? { ...base, playerId } : base };
    case 'trade_hub':
      return { name: 'Trades', params: { ...base, initialTab: 'block' } };
    case 'news':
      return { name: 'Dashboard', params: { ...base, focus: 'alerts' } };
    default:
      return { name: leagueHomeRoute(leagueId), params: base };
  }
}
