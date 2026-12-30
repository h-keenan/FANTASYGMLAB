import React from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from '../AppText';
import Button from '../Button';
import GlassCard from '../GlassCard';
import PlayerAvatarSlot from '../PlayerAvatarSlot';
import { PlayerTap } from '../PlayerOpenContext';
import { SkeletonPlayerRows } from '../Skeleton';
import RefreshFailedStrip from '../RefreshFailedStrip';
import ToneBadge from '../ToneBadge';
import { useThemeMode } from '../../context/ThemeModeContext';
import type { KeyPlayerRow, KeyPlayersPlan } from '../../lib/gameKeyPlayers';
import { REFRESH_FAILED_RETRY } from '../../lib/loadState';
import { FS, fontWeights, spacing } from '../../theme';

/**
 * The "Key players" section of a game page: the best performers of both teams (names to watch before kickoff), one
 * glass card, one row per player. A tap opens the shared player quick view. The words and states come from
 * lib/gameKeyPlayers.ts; this file only draws them.
 */
export default function GameKeyPlayers({ plan, onRetry }: { plan: KeyPlayersPlan; onRetry: () => void }) {
  const { colors } = useThemeMode();
  if (plan.kind === 'hidden') return null;
  const heading = (text: string) => (
    <AppText style={[styles.section, { color: colors.textPrimary }]} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
      {text}
    </AppText>
  );
  if (plan.kind === 'loading') {
    return (
      <View style={styles.block} testID="game-key-players-loading">
        {heading('Key players')}
        <GlassCard padding="sm" accessibilityLabel="Loading the key players">
          <SkeletonPlayerRows count={3} />
        </GlassCard>
      </View>
    );
  }
  if (plan.kind === 'failed' || plan.kind === 'note') {
    return (
      <View style={styles.block} testID={plan.kind === 'failed' ? 'game-key-players-failed' : 'game-key-players-note'}>
        {heading(plan.title)}
        <AppText style={[styles.caption, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
          {plan.text}
        </AppText>
        {plan.kind === 'failed' ? <Button label={REFRESH_FAILED_RETRY} variant="secondary" size="sm" onPress={onRetry} testID="game-key-players-retry" /> : null}
      </View>
    );
  }
  return (
    <View style={styles.block} testID="game-key-players">
      {heading(plan.title)}
      {plan.caption ? (
        <AppText style={[styles.caption, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
          {plan.caption}
        </AppText>
      ) : null}
      {plan.refreshFailed ? <RefreshFailedStrip onRetry={onRetry} testID="game-key-players-refresh-failed" /> : null}
      <GlassCard padding="sm">
        {plan.rows.map((row, i) => (
          <Row key={row.id} row={row} first={i === 0} />
        ))}
      </GlassCard>
    </View>
  );
}

function Row({ row, first }: { row: KeyPlayerRow; first: boolean }) {
  const { colors } = useThemeMode();
  return (
    <PlayerTap player={row.player} style={[styles.row, !first && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border }]}>
      <View style={styles.rowInner} accessible accessibilityLabel={row.label} testID={`game-key-player-${row.id}`}>
        <PlayerAvatarSlot player={row.player} tier="row" />
        <View style={styles.words}>
          <View style={styles.nameLine}>
            <AppText style={[styles.name, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
              {row.name}
            </AppText>
            {row.yours ? <ToneBadge label="Yours" color={colors.accent} size="xs" /> : null}
          </View>
          {row.sub ? (
            <AppText style={[styles.sub, { color: colors.textSecondary }]} maxFontSizeMultiplier={1.3}>
              {row.sub}
            </AppText>
          ) : null}
          {row.statLine ? (
            <AppText style={[styles.sub, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.3}>
              {row.statLine}
            </AppText>
          ) : null}
        </View>
        {row.points ? (
          <AppText style={[styles.points, { color: colors.textPrimary }]} maxFontSizeMultiplier={1.2}>
            {row.points}
          </AppText>
        ) : null}
      </View>
    </PlayerTap>
  );
}

const styles = StyleSheet.create({
  block: { gap: spacing.sm },
  section: { fontSize: FS.title, lineHeight: 26, fontWeight: fontWeights.bold },
  caption: { fontSize: FS.bodySm },
  row: { paddingVertical: spacing.sm },
  rowInner: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  words: { flex: 1, minWidth: 0, gap: 2 },
  nameLine: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: spacing.xs },
  name: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, flexShrink: 1 },
  sub: { fontSize: FS.bodySm },
  points: { fontSize: FS.title, fontWeight: fontWeights.bold },
});
