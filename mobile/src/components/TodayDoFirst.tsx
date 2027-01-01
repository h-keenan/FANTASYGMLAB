import React, { useMemo } from 'react';
import { tradeHubRouteParams } from '../lib/tradeIdeaTarget';
import { StyleSheet, View } from 'react-native';

import SectionHeading from './SectionHeading';
import PlainList from './PlainList';
import { ListRow } from './kit';
import type { Decision } from '../lib/decisionQueue';
import { TODAY_COPY, todayHandledSub } from '../lib/todayHeroView';
import type { OverviewRow } from '../lib/todayOverview';
import { listRowDivider } from '../lib/uiPrimitives';
import { spacing } from '../theme';

/** Where a ranked decision's one button opens. Web twin: components/TodayDoFirst.tsx (decisionHref). */
export function decisionRoute(d: Decision, leagueId: string, leagueName: string): { name: string; params: object } {
  const base = { leagueId, leagueName };
  const p = d.primary;
  const swap = d.kind === 'lineup' ? d.swaps[0] : null;
  if (swap) return { name: 'Matchup', params: swap.out?.id && swap.replacement?.id ? { ...base, plan: 'swap', out: swap.out.id, in: swap.replacement.id } : { ...base, plan: 'all' } };
  if (p.target === 'matchup') return { name: 'Matchup', params: base };
  if (p.target === 'waivers') return { name: 'Waivers', params: { ...base, ...(p.playerId ? { playerId: p.playerId } : {}) } };
  if (p.target === 'trade_hub') return { name: 'Trades', params: tradeHubRouteParams(leagueId, leagueName, p.playerId) };
  if (p.target === 'draft_center' || p.target === 'live_draft') return { name: 'DraftCenter', params: base };
  return { name: 'GmPlan', params: base };
}

/** The rows that are already handled (an `ok` overview row that is not a standing or a feed), for the one "All clear" group. */
export function handledRows(rows: ReadonlyArray<OverviewRow>): OverviewRow[] {
  return rows.filter((r) => r.state === 'ok' && r.key !== 'playoffs' && r.key !== 'news');
}

/** Everything already handled, as one plain section under the hero. Renders nothing when nothing is handled. Web twin: TodayAllClear. */
export function TodayAllClear({ rows }: { rows: ReadonlyArray<OverviewRow> }) {
  const styles = useMemo(() => StyleSheet.create({ wrap: { gap: spacing.sm } }), []);
  const handled = handledRows(rows);
  if (handled.length === 0) return null;
  return (
    <View style={styles.wrap} testID="today-all-clear">
      <SectionHeading title={TODAY_COPY.allClear} icon="checkmark-circle-outline" topic="today" />
      <PlainList>
        {handled.map((r, i) => (
          <ListRow key={r.key} title={r.status} subtitle={todayHandledSub(r)} divider={listRowDivider(i, handled.length)} testID="today-all-clear-row" />
        ))}
      </PlainList>
    </View>
  );
}
