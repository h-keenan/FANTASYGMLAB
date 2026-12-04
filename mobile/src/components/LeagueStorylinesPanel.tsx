import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useIsRestoring, useQuery } from '@tanstack/react-query';

import AnimatedCard from './AnimatedCard';
import AppText from './AppText';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import PressableScale from './PressableScale';
import { SkeletonList } from './Skeleton';
import TeamNameLink from './TeamNameLink';
import { api } from '../lib/api';
import { toUserErrorMessage } from '../lib/errorMessages';
import { assetText, storylineCards } from '../lib/leagueHistoryView';
import { queryKeys } from '../lib/queryKeys';
import { useThemeMode } from '../context/ThemeModeContext';
import { FS, spacing, type ThemeColors } from '../theme';

/**
 * League Recaps > Storylines: the season's award cards (most active, trade market, biggest trade, biggest FAAB, most picks, roster
 * turnover, quietest desk, busiest week, most moved player), straight off GET .../storylines. An award the server did not pick is
 * absent. Cards with a history filter (biggest trade / FAAB) open History. Twin of web-next's StorylinesTab.
 */
export default function LeagueStorylinesPanel({
  leagueId,
  bottomInset,
  leading = null,
  onOpenHistory,
}: {
  leagueId: string;
  bottomInset: number;
  leading?: React.ReactNode;
  onOpenHistory?: (filter: 'Trades' | 'Waivers / Free Agents') => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isRestoring = useIsRestoring();
  const query = useQuery({
    queryKey: [...queryKeys.recap(leagueId), 'storylines'] as const,
    queryFn: () => api.getLeagueStorylines(leagueId),
    enabled: !isRestoring,
  });
  const controls = leading ? <View style={styles.controls}>{leading}</View> : null;

  if (query.isError && !query.data) {
    return (
      <View style={styles.root}>
        {controls}
        <ErrorState title="Couldn't load storylines" message={toUserErrorMessage(query.error, 'Failed to load storylines.')} onRetry={() => void query.refetch()} />
      </View>
    );
  }
  if (!query.data) {
    return (
      <View style={styles.root}>
        {controls}
        <SkeletonList label="League storylines" count={3} />
      </View>
    );
  }
  const report = query.data.storylines;
  const cards = storylineCards(report);
  return (
    <View style={styles.root}>
      {controls}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: spacing.sm, paddingBottom: bottomInset, paddingTop: spacing.sm }}>
        {!report ? (
          <EmptyState icon="ribbon-outline" title="No storylines yet" subtitle="Storylines need a loaded league." />
        ) : cards.length === 0 ? (
          <AppText style={styles.muted}>Not enough completed activity this season to form storylines.</AppText>
        ) : (
          <>
            <View style={{ gap: 2 }}>
              <AppText style={styles.kicker}>{report.season ? `${report.season} storylines` : 'Season storylines'}</AppText>
              <AppText style={styles.muted}>What this season&apos;s activity says, not a grade of old deals.</AppText>
            </View>
            {cards.map((card) => (
              <AnimatedCard key={card.key} style={styles.card} testID={`storyline-${card.key}`}>
                <AppText style={styles.kicker}>{card.kicker}</AppText>
                <AppText style={styles.muted}>{card.question}</AppText>
                {card.teams.map((team) => (
                  <TeamNameLink key={team.roster_id || team.team_name} leagueId={leagueId} rosterId={team.roster_id} name={team.team_name} textStyle={styles.teamName} numberOfLines={1} />
                ))}
                {card.player ? <AppText style={styles.line}>{assetText(card.player)}</AppText> : null}
                <AppText style={styles.headline}>{card.headline}</AppText>
                {card.note ? <AppText style={styles.muted}>{card.note}</AppText> : null}
                {card.route && onOpenHistory ? (
                  <PressableScale accessibilityRole="button" accessibilityLabel={`Open ${card.kicker} in League History`} onPress={() => onOpenHistory(card.route!)} style={styles.link}>
                    <AppText style={[styles.linkText, { color: colors.accent }]}>See it in History</AppText>
                  </PressableScale>
                ) : null}
              </AnimatedCard>
            ))}
          </>
        )}
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1 },
    controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    card: { padding: spacing.md, gap: spacing.xs },
    kicker: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.6, textTransform: 'uppercase', color: colors.textSecondary },
    muted: { fontSize: FS.label, color: colors.textTertiary },
    teamName: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    line: { fontSize: FS.bodySm, color: colors.textPrimary },
    headline: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    link: { minHeight: 44, justifyContent: 'center' },
    linkText: { fontSize: FS.label, fontWeight: '700' },
  });
}
