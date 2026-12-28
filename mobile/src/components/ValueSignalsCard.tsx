import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import { useQuery } from '@tanstack/react-query';

import AppText from './AppText';
import ErrorState from './ErrorState';
import PlayerIdentityRow from './PlayerIdentityRow';
import CompactModule from './CompactModule';
import { listSummaryParts } from '../lib/moduleTemplates';
import SegmentedTabBar from './SegmentedTabBar';
import { api, type RankedPlayer, type ValueSignalItem } from '../lib/api';
import { queryKeys } from '../lib/queryKeys';
import { formatRatingDelta, signalReason, signalsStatusMessage } from '../lib/valueHistoryPresentation';
import { usePlayerQuickView } from '../context/PlayerQuickViewContext';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';

type Tab = 'buy_low' | 'sell_high';

function toRankedPlayer(item: ValueSignalItem): RankedPlayer {
  return {
    player_id: item.player_id,
    name: item.name,
    position: item.position,
    team: item.team,
    age: item.age,
    status: null,
    injury_status: item.injury_status,
    tier: null,
    score: null,
    overall_rank: null,
    position_rank: null,
    rank_unavailable_reason: null,
    opportunity_label: null,
  };
}

/** Buy low / Sell high on Trade Hub: players whose value rating moved against
 * how they are producing, from the real daily rating snapshots. Hidden when
 * unreadable; states the real history span while it is still building.
 * Mirrors web's ValueSignalsCard. */
export default function ValueSignalsCard({ leagueId, leagueName }: { leagueId: string; leagueName: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { openPlayer } = usePlayerQuickView();
  const [tab, setTab] = useState<Tab>('buy_low');
  const query = useQuery({
    queryKey: queryKeys.playerValueSignals(),
    queryFn: () => api.getPlayerValueSignals(),
    staleTime: 30 * 60 * 1000,
    retry: false,
  });
  const data = query.data;
  // A failed load must not make the card silently vanish: say so and offer a retry.
  if (!data && query.isError) {
    return <ErrorState compact title="Could not load buy low and sell high" onRetry={() => void query.refetch()} />;
  }
  if (!data || data.status === 'unavailable') return null;
  const status = signalsStatusMessage(data);
  const buyLow = data.buy_low ?? [];
  const sellHigh = data.sell_high ?? [];
  const items = tab === 'buy_low' ? buyLow : sellHigh;
  // Both tabs empty: collapse to one line instead of tabs over two empty lists.
  if (!status && buyLow.length === 0 && sellHigh.length === 0) {
    return (
      <View style={styles.wrap} testID="value-signals">
        <CompactModule
          id="trades.signals"
          title="Buy low / Sell high"
          parts={[{ key: 'none', text: 'No buy-low or sell-high candidates' }]}
        >
          <AppText style={styles.note} testID="value-signals-none">
            No buy-low or sell-high candidates right now. Nobody clears both the value-trend and production bars.
          </AppText>
        </CompactModule>
      </View>
    );
  }
  return (
    <View style={styles.wrap} testID="value-signals">
      <CompactModule
        id="trades.signals"
        title="Buy low / Sell high"
        parts={
          status
            ? [{ key: 's', text: status }]
            : listSummaryParts({
                count: buyLow.length + sellHigh.length,
                noun: 'signal',
                highlights: [`${buyLow.length} buy low`, `${sellHigh.length} sell high`, buyLow[0]?.name ?? sellHigh[0]?.name],
                maxHighlights: 3,
              })
        }
      >
      <AppText style={styles.note}>Value rating trend against this season's production.</AppText>
      {status ? (
        <AppText style={styles.note}>{status}</AppText>
      ) : (
        <>
          <SegmentedTabBar
            options={[
              { key: 'buy_low' as Tab, label: `Buy low (${buyLow.length})` },
              { key: 'sell_high' as Tab, label: `Sell high (${sellHigh.length})` },
            ]}
            active={tab}
            onChange={setTab}
          />
          {items.length === 0 ? (
            <AppText style={styles.note}>Nobody currently clears both the value-trend and production bars.</AppText>
          ) : (
            items.map((item) => (
              <PressableScale
                key={item.player_id}
                style={styles.row}
                onPress={() => openPlayer(toRankedPlayer(item), { leagueId, leagueName })}
              >
                <View style={styles.rowMain}>
                  <PlayerIdentityRow
                    playerId={item.player_id}
                    name={item.name}
                    position={item.position}
                    team={item.team}
                    injuryLabel={item.injury_status}
                    contextLine={signalReason(item)}
                    nonInteractive="The whole row is a button that already opens the player quick view"
                  />
                </View>
                <AppText
                  style={[styles.delta, { color: item.signal === 'buy_low' ? colors.success : colors.danger }]}
                >
                  {formatRatingDelta(item.rating_change)}
                </AppText>
              </PressableScale>
            ))
          )}
          {data.method ? (
            <AppText style={styles.note}>
              {data.method} Based on {data.span_days} days of stored value history.
            </AppText>
          ) : null}
        </>
      )}
      </CompactModule>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: spacing.sm, marginTop: spacing.lg },
    note: { fontSize: FS.label, color: colors.textTertiary },
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      padding: spacing.sm,
      borderRadius: radii.md,
      backgroundColor: colors.surface,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    rowMain: { flex: 1 },
    delta: { fontSize: FS.bodyLg, fontWeight: '800' },
  });
}
