/**
 * IDP (individual defensive player) presentation for Players - mirrors
 * web-next/src/lib/idpPresentation.ts so both clients treat the data the same.
 *
 * Rows come from GET .../idp/values, which returns rows only for leagues that
 * start DL/LB/DB/IDP_FLEX; any other league gets `idp: false` and everything
 * here returns "nothing", so non-IDP leagues see no change. Values are model
 * estimates on the offensive 0-10,000 scale (docs/idp-model-backtest.md), not
 * market prices.
 */
import { formatSigned } from './displayFormat.ts';
import type { LeagueIdpValuesResponse, RankedPlayer } from './api';

export const IDP_POSITION_FILTERS = ['DL', 'LB', 'DB'] as const;

export function isIdpPositionFilter(position: string): boolean {
  return (IDP_POSITION_FILTERS as readonly string[]).includes(position);
}

export function hasIdpValues(idp: LeagueIdpValuesResponse | null | undefined): boolean {
  return Boolean(idp && idp.idp && idp.players.length > 0);
}

/** Offense positions always; defense chips only in an IDP league. */
export function playersPositionOptions(
  base: readonly string[],
  idp: LeagueIdpValuesResponse | null | undefined,
): string[] {
  return hasIdpValues(idp) ? [...base, ...IDP_POSITION_FILTERS] : [...base];
}

/** IDP rows adapted to RankedPlayer: `score` is the model value, `position`
 * the DL/LB/DB lineup family, `overall_rank` the rank among this league's
 * defenders (shown as the leading slot chip). */
export function idpRowsAsRankedPlayers(idp: LeagueIdpValuesResponse | null | undefined): RankedPlayer[] {
  if (!idp || !hasIdpValues(idp)) return [];
  const familyCount: Record<string, number> = {};
  return idp.players.map((row) => ({
    player_id: row.player_id,
    name: row.name,
    position: row.family,
    team: row.team,
    age: row.age,
    status: 'Active',
    injury_status: row.injury_status,
    tier: null,
    score: row.value,
    overall_rank: row.idp_rank,
    position_rank: (familyCount[row.family] = (familyCount[row.family] ?? 0) + 1),
    rank_unavailable_reason: null,
    opportunity_label: null,
    overall_rating: null,
    stats: [
      { key: 'idp_ppg', label: 'Proj PPG', value: row.ppg, format: 'ppg', percentile: null },
      { key: 'idp_por', label: 'Pts vs repl', value: row.points_over_replacement, format: 'points', percentile: null },
    ],
  }));
}

/**
 * What a defender row adds to the one meta line and the expanded tile, the same on web and in the app: the projected points
 * per game (appended to the meta line as '8.4 ppg') and the points over replacement (an expanded fact). Null when absent.
 */
export function idpRowSummary(player: Pick<RankedPlayer, 'stats'>): { ppg: number | null; pointsOverReplacement: string | null } {
  const stat = (key: string) => player.stats?.find((s) => s.key === key)?.value;
  const ppg = stat('idp_ppg');
  const por = stat('idp_por');
  return {
    ppg: typeof ppg === 'number' && Number.isFinite(ppg) ? ppg : null,
    pointsOverReplacement: typeof por === 'number' && Number.isFinite(por) ? formatSigned(por, 1) : null,
  };
}

export const IDP_CONFIDENCE_LABEL: Record<string, string> = {
  high: 'Solid sample',
  medium: 'Some sample',
  low: 'Thin sample',
};

/** What the numbers are, and which scoring bonuses are not counted. */
export function idpMethodNote(idp: LeagueIdpValuesResponse | null | undefined): string | null {
  if (!idp || !hasIdpValues(idp)) return null;
  const keys = idp.unscored_keys ?? [];
  const unscored = keys.length ? ` Not counted: ${keys.join(', ')}.` : '';
  return `IDP values are model estimates from this league's own scoring, not market prices.${unscored}`;
}

/** Waivers / My Team position choices: defense chips only when the league
 * response actually carries defenders (IDP leagues), else `base` unchanged. */
export function withIdpPositionOptions(base: readonly string[], idpRows: readonly unknown[] | null | undefined): string[] {
  return idpRows && idpRows.length > 0 ? [...base, ...IDP_POSITION_FILTERS] : [...base];
}

/** Defenders as Trade Analyzer pool rows: valued ones at their model value,
 * below-replacement ones with `score: null` (shown as a dash, never a made-up
 * number). Empty for non-IDP leagues. Needs the response fetched with
 * `includeBelow` for the below-replacement rows. */
export function idpTradePoolPlayers(idp: LeagueIdpValuesResponse | null | undefined): RankedPlayer[] {
  if (!idp || !idp.idp) return [];
  const below: RankedPlayer[] = (idp.below_replacement_players ?? []).map((row) => ({
    player_id: row.player_id,
    name: row.name,
    position: row.family,
    team: row.team,
    age: row.age,
    status: 'Active',
    injury_status: row.injury_status,
    tier: null,
    score: null,
    overall_rank: null,
    position_rank: null,
    rank_unavailable_reason: null,
    opportunity_label: null,
    overall_rating: null,
  }));
  return [...idpRowsAsRankedPlayers(idp), ...below];
}

/** Trade Analyzer position chips: defense appears only when the pool has defenders. */
export function tradePositionOptions(base: readonly string[], pool: readonly { position?: string | null }[]): string[] {
  const hasIdp = pool.some((p) => isIdpPositionFilter((p.position ?? '').toUpperCase()));
  return hasIdp ? [...base, ...IDP_POSITION_FILTERS] : [...base];
}
