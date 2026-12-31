import React, { useMemo } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import { reactionLabel } from '../lib/communityTrades';
import { radii, spacing, type ThemeColors, FS, fontWeights } from '../theme';

/**
 * The emoji reaction row: one 44pt button per emoji with its count, a selected state for the viewer's own.
 * Used under the craziest trades and under each shared trade, so both read and behave the same.
 * Mirrors web-next's components/ReactionRow.tsx.
 */
export default function ReactionRow({
  emoji,
  reactions,
  myReactions,
  onReact,
}: {
  emoji: string[];
  reactions: Record<string, number>;
  myReactions: string[];
  onReact: (emoji: string) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.reactions}>
      {emoji.map((symbol) => {
        const count = reactions[symbol] ?? 0;
        const active = myReactions.includes(symbol);
        return (
          <Pressable
            key={symbol}
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            accessibilityLabel={reactionLabel(symbol, count, active)}
            onPress={() => onReact(symbol)}
            style={[styles.reaction, active && styles.reactionActive]}
          >
            <AppText style={styles.reactionEmoji}>{symbol}</AppText>
            {count > 0 ? <AppText style={[styles.reactionCount, active && styles.reactionCountActive]}>{count}</AppText> : null}
          </Pressable>
        );
      })}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    reactions: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    reaction: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      minHeight: 44,
      minWidth: 44,
      paddingHorizontal: spacing.md,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: colors.border,
    },
    reactionActive: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
    reactionEmoji: { fontSize: FS.body },
    reactionCount: { fontSize: FS.label, fontWeight: fontWeights.bold, color: colors.textSecondary },
    reactionCountActive: { color: colors.accent },
  });
}
