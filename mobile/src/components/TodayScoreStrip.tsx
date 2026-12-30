import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import { teamLogoUrl } from '../lib/avatarFallback';
import type { DayGame } from '../lib/todayDay';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';

/**
 * The day's NFL games as one horizontal strip (twin of web-next components/TodayScoreStrip.tsx): per game the two teams (logo,
 * code) with their scores once the game has started, and "Q4 2:11", "Final" or the kickoff time under them. Renders nothing
 * without a game. The games come from lib/todayDay.ts todayGames (the players in this matchup).
 */
export default function TodayScoreStrip({ games }: { games: ReadonlyArray<DayGame> }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (games.length === 0) return null;
  return (
    <View accessibilityLabel="Today's games" testID="today-score-strip">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row}>
        {games.map((g) => (
          <View key={g.key} style={styles.game} testID="today-strip-game">
            {[g.away, g.home].map((side) => {
              const logo = g.fictional ? null : teamLogoUrl(side.code);
              return (
                <View key={side.code} style={styles.team}>
                  {logo ? <Image source={{ uri: logo }} style={styles.logo} contentFit="contain" cachePolicy="memory-disk" transition={0} recyclingKey={logo} accessible={false} /> : null}
                  <AppText style={styles.code}>{side.code}</AppText>
                  <AppText style={styles.score}>{side.score ?? ''}</AppText>
                </View>
              );
            })}
            {g.status ? <AppText style={[styles.status, g.state === 'live' ? { color: colors.success } : null]}>{g.status}</AppText> : null}
          </View>
        ))}
      </ScrollView>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { gap: spacing.md },
    game: { minWidth: 136, gap: spacing.xs, paddingVertical: spacing.sm, paddingRight: spacing.md, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.border },
    team: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    logo: { width: 20, height: 20, resizeMode: 'contain' },
    code: { flex: 1, fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    score: { fontSize: FS.bodySm, fontWeight: fontWeights.semibold, color: colors.textPrimary, fontVariant: ['tabular-nums'] },
    status: { fontSize: FS.caption, color: colors.textSecondary },
  });
}
