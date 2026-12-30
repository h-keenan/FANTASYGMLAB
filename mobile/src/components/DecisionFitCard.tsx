import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import GlassCard from './GlassCard';
import IconCircle from './IconCircle';
import { useThemeMode } from '../context/ThemeModeContext';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';

/**
 * Decision Fit as its own card (owner's PQV concept, 2026-10-21): icon disc
 * on the left, an accent "DECISION FIT" label, then the backend's
 * one-sentence narrative. Mobile twin of web-next's DecisionFitCard
 * (PlayerHeroHeader.tsx).
 */
export default function DecisionFitCard({ narrative }: { narrative: string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <GlassCard>
      <View style={styles.card}>
        <IconCircle name="stats-chart" color={colors.accent} size={38} />
        <View style={styles.copy}>
          <AppText style={styles.label}>Decision fit</AppText>
          <AppText style={styles.narrative}>{narrative}</AppText>
        </View>
      </View>
    </GlassCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.md },
    copy: { flex: 1, gap: spacing.xs },
    label: { fontSize: FS.caption, fontWeight: fontWeights.bold, color: colors.accent },
    narrative: { fontSize: FS.bodySm, lineHeight: 20, color: colors.textSecondary },
  });
}
