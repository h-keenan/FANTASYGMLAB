import React from 'react';
import { View, StyleSheet } from 'react-native';

import { useThemeMode } from '../context/ThemeModeContext';
import { spacing } from '../theme';
import GlassCard from './GlassCard';
import IconCircle from './IconCircle';
import ListRow from './ListRow';

/**
 * "Connect a league" row under the league list (web twin: AddLeagueRow in
 * PortfolioContent.tsx). One GlassCard with a single ListRow: plus circle,
 * title, whole row opens the add-a-league sheet.
 */
export default function AddLeagueRow({ onPress }: { onPress: () => void }) {
  const { colors } = useThemeMode();
  return (
    <View style={styles.wrap}>
      <GlassCard padding="none">
        <ListRow
          divider={false}
          avatar={<IconCircle name="add" color={colors.accentOnTint} size={36} iconSize={18} />}
          title="Connect a league"
          onPress={onPress}
        />
      </GlassCard>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { marginTop: spacing.md, paddingHorizontal: spacing.lg },
});
