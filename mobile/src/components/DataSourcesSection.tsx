import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import FreshnessLabel from './FreshnessLabel';
import { useThemeMode } from '../context/ThemeModeContext';
import { DATA_SOURCES_COPY } from '../lib/dataSourcesCopy';
import { spacing, typography, type ThemeColors } from '../theme';

/**
 * "Data sources and freshness" for How We Evaluate: each data type, how often it refreshes (lib/dataSourcesCopy.ts) and its
 * live "as of" line from the shared FreshnessLabel (silent when the report cannot say). Web twin: web-next DataSourcesSection.tsx.
 */
export default function DataSourcesSection() {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <View style={styles.wrap} testID="data-sources">
      <AppText style={styles.title}>{DATA_SOURCES_COPY.title}</AppText>
      <AppText style={styles.body}>{DATA_SOURCES_COPY.intro}</AppText>
      {DATA_SOURCES_COPY.rows.map((row) => (
        <View key={row.label} style={styles.row}>
          <AppText style={styles.label}>{row.label}</AppText>
          <AppText style={styles.body}>{row.cadence}</AppText>
          {row.dataset ? <FreshnessLabel datasets={[row.dataset]} style={styles.fresh} /> : null}
        </View>
      ))}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    wrap: { marginTop: spacing.lg, gap: spacing.sm },
    title: { ...typography.title, color: colors.textPrimary },
    row: { gap: 2 },
    label: { ...typography.body, color: colors.textPrimary },
    body: { ...typography.body, color: colors.textSecondary },
    fresh: { textAlign: 'left' },
  });
}
