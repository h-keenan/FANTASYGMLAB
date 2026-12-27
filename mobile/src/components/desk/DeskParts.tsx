import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from '../AppText';
import GlassCard from '../GlassCard';
import ListRow from '../ListRow';
import PlayerAvatar from '../PlayerAvatar';
import PressableScale from '../PressableScale';
import { SectionTitle } from '../TitleKit';
import { SkeletonRows } from '../Skeleton';
import { useThemeMode } from '../../context/ThemeModeContext';
import type { DeskActionItem, DeskIdeaItem, DeskLeagueRow, DeskPlayerOn } from '../../lib/desk';
import { listRowDivider } from '../../lib/uiPrimitives';
import { fontWeights, spacing, type ThemeColors, FS } from '../../theme';

/** A titled group: a plain heading in sentence case over ONE solid card of rows (the Apple grouped list). */
export function DeskSection({ title, children, testID }: { title: string; children: ReactNode; testID?: string }) {
  return (
    <View style={styles.section} testID={testID} accessibilityLabel={title}>
      <SectionTitle>{title}</SectionTitle>
      <GlassCard padding="none">{children}</GlassCard>
    </View>
  );
}

/** The rows of one list, each told whether it is the last (no hairline under it). */
export function deskRows<T>(items: readonly T[], render: (item: T, divider: boolean) => ReactNode): ReactNode[] {
  return items.map((item, i) => render(item, listRowDivider(i, items.length)));
}

/** A league: name, Winning/Losing/Tonight, both scores or the kickoff time. A failed league keeps its own row with Try again. */
export function LeagueRowView({ row, divider, onOpen, onRetry }: { row: DeskLeagueRow; divider: boolean; onOpen: (row: DeskLeagueRow) => void; onRetry: () => void }) {
  const { colors } = useThemeMode();
  const local = useMemo(() => createStyles(colors), [colors]);
  const subtitle = row.failed ? row.label : [row.label, row.detail].filter(Boolean).join(', ');
  let trailing: ReactNode = null;
  if (row.failed) {
    trailing = (
      <PressableScale onPress={onRetry} accessibilityRole="button" accessibilityLabel={`Try ${row.name} again`} style={local.retry} hitSlop={8}>
        <AppText style={local.retryText}>Try again</AppText>
      </PressableScale>
    );
  } else if (row.mine !== null && row.theirs !== null) {
    trailing = (
      <View style={local.scores}>
        <AppText style={local.mine}>{row.mine}</AppText>
        <AppText style={local.theirs}>{row.theirs}</AppText>
      </View>
    );
  } else if (row.kickoff) {
    trailing = <AppText style={local.kickoff}>{row.kickoff}</AppText>;
  }
  return (
    <ListRow
      testID="desk-league-row"
      title={row.name}
      subtitle={subtitle}
      trailing={trailing ?? undefined}
      onPress={row.opens && !row.failed ? () => onOpen(row) : undefined}
      chevron={row.opens && !row.failed && !trailing}
      divider={divider}
      accessibilityLabel={
        row.mine !== null && row.theirs !== null ? `${row.name}, ${row.label}, ${row.mine} to ${row.theirs}` : row.kickoff ? `${row.name}, kickoff ${row.kickoff}` : undefined
      }
    />
  );
}

export function ActionRowView({ item, divider, onOpen }: { item: DeskActionItem; divider: boolean; onOpen: (item: DeskActionItem) => void }) {
  return (
    <ListRow
      testID="desk-action-row"
      avatar={item.playerId ? <PlayerAvatar playerId={item.playerId} size={40} /> : undefined}
      title={item.headline}
      subtitle={item.leagueName}
      onPress={() => onOpen(item)}
      divider={divider}
    />
  );
}

export function IdeaRowView({ item, divider, onOpen }: { item: DeskIdeaItem; divider: boolean; onOpen: (item: DeskIdeaItem) => void }) {
  return <ListRow avatar={item.playerId ? <PlayerAvatar playerId={item.playerId} size={40} /> : undefined} title={item.title} subtitle={item.detail} onPress={() => onOpen(item)} divider={divider} />;
}

/** Players on now: your starters playing now or later today, a face, "J. Surname" in full, team and kickoff. */
export function PlayerOnRow({ player, divider }: { player: DeskPlayerOn; divider: boolean }) {
  return <ListRow testID="desk-player-row" avatar={<PlayerAvatar playerId={player.playerId} size={40} name={player.name} />} title={player.name} subtitle={player.detail} divider={divider} />;
}

export function DestinationRowView({ title, subtitle, onPress, divider = true, testID }: { title: string; subtitle?: string; onPress: () => void; divider?: boolean; testID?: string }) {
  return <ListRow testID={testID} title={title} subtitle={subtitle} onPress={onPress} divider={divider} />;
}

export function DeskSkeleton() {
  return (
    <View testID="desk-skeleton" accessibilityLabel="Loading your leagues">
      <SkeletonRows count={3} />
    </View>
  );
}

export function DeskNote({ children, testID }: { children: string; testID?: string }) {
  const { colors } = useThemeMode();
  return (
    <AppText testID={testID} accessibilityRole="text" style={{ fontSize: FS.body, lineHeight: 22, color: colors.textSecondary }}>
      {children}
    </AppText>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    scores: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.md },
    mine: { fontSize: FS.title, fontWeight: fontWeights.bold, color: colors.textPrimary },
    theirs: { fontSize: FS.title, fontWeight: fontWeights.bold, color: colors.textSecondary },
    kickoff: { fontSize: FS.titleSm, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    retry: { minHeight: 44, justifyContent: 'center' },
    retryText: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.accent },
  });
}

const styles = StyleSheet.create({
  section: { gap: spacing.md },
});
