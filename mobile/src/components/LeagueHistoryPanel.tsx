import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useIsRestoring, useQuery } from '@tanstack/react-query';

import AnimatedCard from './AnimatedCard';
import AppText from './AppText';
import EmptyState from './EmptyState';
import ErrorState from './ErrorState';
import { ViewSelect } from './PageControlRow';
import { Collapse } from './Presence';
import { SkeletonList } from './Skeleton';
import TeamNameLink from './TeamNameLink';
import { api, type HistoryTransaction } from '../lib/api';
import { gradeBand } from '../lib/colorMeaning';
import { toUserErrorMessage } from '../lib/errorMessages';
import { emptyFilterNote, HISTORY_FILTERS, matchesHistoryFilter } from '../lib/leagueRecapsPresentation';
import { historyGradeView, historyKicker, historySideLines, historyWhen, type HistoryGradeView } from '../lib/leagueHistoryView';
import { queryKeys } from '../lib/queryKeys';
import { useThemeMode } from '../context/ThemeModeContext';
import { FS, radii, spacing, type ThemeColors } from '../theme';
import Icon from './Icon';

function gradeColor(colors: ThemeColors, letter: string): string {
  const band = gradeBand(letter);
  return band === 'a' ? colors.gradeA : band === 'b' ? colors.gradeB : band === 'c' ? colors.gradeC : band === 'd' ? colors.gradeD : colors.gradeF;
}

function GradeBlock({ view, colors, styles }: { view: HistoryGradeView; colors: ThemeColors; styles: ReturnType<typeof createStyles> }) {
  const [open, setOpen] = useState(false);
  const hasMore = view.why.length > 0 || view.watch !== null;
  const face = (
    <View style={styles.gradeRow} testID="history-grade">
      <AppText style={styles.kicker}>{view.title}</AppText>
      {view.pending ? <AppText style={styles.muted}>{view.pending}</AppText> : null}
      {view.rows.map((row) => (
        <View key={`${row.team}-${row.letter}`} style={styles.gradeChip}>
          <AppText style={[styles.gradeLetter, { color: gradeColor(colors, row.letter) }]}>{row.letter}</AppText>
          <AppText style={styles.muted} numberOfLines={1}>
            {row.team}
          </AppText>
        </View>
      ))}
      {hasMore ? <Icon name={open ? 'chevron-up' : 'chevron-down'} size="sm" color={colors.textTertiary} /> : null}
    </View>
  );
  return (
    <View>
      {hasMore ? (
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityLabel={`${view.title}: ${open ? 'hide' : 'show'} why`} onPress={() => setOpen((v) => !v)} style={styles.press}>
          {face}
        </Pressable>
      ) : (
        face
      )}
      <Collapse open={open}>
        <View style={{ gap: spacing.xs }}>
          {view.why.map((line) => (
            <AppText key={line} style={styles.muted}>
              {line}
            </AppText>
          ))}
          {view.watch ? <AppText style={styles.muted}>Watch: {view.watch}</AppText> : null}
        </View>
      </Collapse>
    </View>
  );
}

function TransactionCard({ tx, leagueId, colors, styles }: { tx: HistoryTransaction; leagueId: string; colors: ThemeColors; styles: ReturnType<typeof createStyles> }) {
  const sides = historySideLines(tx);
  if (sides.length === 0) return null;
  const grade = historyGradeView(tx.grade);
  return (
    <AnimatedCard style={styles.card}>
      <View style={styles.headRow}>
        <AppText style={styles.kicker}>{historyKicker(tx)}</AppText>
        <AppText style={styles.muted}>{historyWhen(tx)}</AppText>
      </View>
      {sides.map((side) => (
        <View key={side.rosterId} style={styles.side}>
          <TeamNameLink leagueId={leagueId} rosterId={side.rosterId} name={side.team} textStyle={styles.teamName} numberOfLines={1} />
          {side.got.length > 0 ? (
            <AppText style={styles.line}>
              <AppText style={styles.muted}>{side.gotLabel}: </AppText>
              {side.got.join(', ')}
            </AppText>
          ) : null}
          {side.dropped.length > 0 ? (
            <AppText style={styles.line}>
              <AppText style={styles.muted}>Dropped: </AppText>
              {side.dropped.join(', ')}
            </AppText>
          ) : null}
          {side.faab ? <AppText style={styles.muted}>{side.faab}</AppText> : null}
        </View>
      ))}
      {grade ? <GradeBlock view={grade} colors={colors} styles={styles} /> : null}
    </AnimatedCard>
  );
}

/**
 * League Recaps > History: every completed trade, waiver claim and free-agent add this season with the server's retrospective grade
 * (letters per side, "why" on tap). A filter select and, with more than one season, a season select. Twin of web-next's HistoryTab;
 * rows are built by lib/leagueHistoryView.ts.
 */
export default function LeagueHistoryPanel({ leagueId, bottomInset, leading = null, initialFilter }: { leagueId: string; bottomInset: number; leading?: React.ReactNode; initialFilter?: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const isRestoring = useIsRestoring();
  const [season, setSeason] = useState<string | undefined>(undefined);
  const [filter, setFilter] = useState<string>(initialFilter && HISTORY_FILTERS.includes(initialFilter) ? initialFilter : HISTORY_FILTERS[0]);
  const query = useQuery({
    queryKey: [...queryKeys.recap(leagueId), 'history', season ?? 'current'] as const,
    queryFn: async () => {
      const response = await api.getLeagueHistory(leagueId, season);
      // An answer without its lists is a failed read, so the page offers a retry instead of drawing it.
      if (!Array.isArray(response?.seasons) || !Array.isArray(response?.transactions)) throw new Error('Could not load League History.');
      return response;
    },
    enabled: !isRestoring,
  });
  const data = query.data;
  const seasons = data?.seasons ?? [];
  const activeSeason = season ?? data?.selected_league_id ?? '';
  const seasonLabels = seasons.map((s) => s.season || s.name);
  const shown = useMemo(() => (data?.transactions ?? []).filter((tx) => matchesHistoryFilter(tx, filter)), [data, filter]);

  const controls = (
    <View style={styles.controls}>
      {leading}
      {/* view-select-ok: five fixed history filters, too many for tabs */}
      <ViewSelect<string> label="Filter" options={HISTORY_FILTERS as readonly string[]} value={filter} onChange={setFilter} testID="history-filter" />
      {seasons.length > 1 ? (
        // view-select-ok: seasons
        <ViewSelect<string>
          label="Season"
          options={seasonLabels}
          value={seasons.find((s) => s.league_id === activeSeason)?.season ?? seasonLabels[0]}
          onChange={(label) => setSeason(seasons.find((s) => (s.season || s.name) === label)?.league_id)}
          testID="history-season"
        />
      ) : null}
    </View>
  );

  if (query.isError && !data) {
    return (
      <View style={styles.root}>
        {controls}
        <ErrorState title="Couldn't load league history" message={toUserErrorMessage(query.error, 'Failed to load history.')} onRetry={() => void query.refetch()} />
      </View>
    );
  }
  if (!data) {
    return (
      <View style={styles.root}>
        {controls}
        <SkeletonList label="League history" count={4} />
      </View>
    );
  }
  return (
    <View style={styles.root}>
      {controls}
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ gap: spacing.sm, paddingBottom: bottomInset, paddingTop: spacing.sm }}>
        {data.transactions.length === 0 ? (
          <EmptyState icon="time-outline" title="No history yet" subtitle={emptyFilterNote('')} />
        ) : shown.length === 0 ? (
          <EmptyState icon="time-outline" title="Nothing here" subtitle={emptyFilterNote(filter)} />
        ) : (
          shown.map((tx) => <TransactionCard key={tx.transaction_id} tx={tx} leagueId={leagueId} colors={colors} styles={styles} />)
        )}
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    root: { flex: 1 },
    controls: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    card: { padding: spacing.md, gap: spacing.sm },
    headRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.sm },
    kicker: { fontSize: FS.caption, fontWeight: '800', color: colors.textSecondary },
    muted: { fontSize: FS.label, color: colors.textTertiary },
    side: { gap: 2 },
    teamName: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    line: { fontSize: FS.bodySm, color: colors.textPrimary },
    gradeRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
    gradeChip: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, backgroundColor: colors.backgroundElevated, borderRadius: radii.sm, paddingHorizontal: spacing.sm, paddingVertical: 2 },
    gradeLetter: { fontSize: FS.body, fontWeight: '900' },
    press: { minHeight: 44, justifyContent: 'center' },
  });
}
