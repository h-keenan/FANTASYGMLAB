import React, { useMemo } from 'react';
import { StyleSheet } from 'react-native';

import AppText from '../AppText';
import PressableScale from '../PressableScale';
import DeskWindow from './DeskWindow';
import { useThemeMode } from '../../context/ThemeModeContext';
import type { DeskPanel } from '../../lib/deskPanels';
import { fontWeights, spacing, type ThemeColors, FS } from '../../theme';

/** One home panel: title, one big fact, one short line. One button for screen readers, all three read together. */
export default function DeskPanelCard({ panel, onOpen, width }: { panel: DeskPanel; onOpen: (panel: DeskPanel) => void; width: number | string }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <DeskWindow style={{ width: width as never }} testID={`desk-panel-${panel.id}`}>
      <PressableScale onPress={() => onOpen(panel)} accessibilityRole="button" accessibilityLabel={`${panel.title}, ${panel.fact} ${panel.line}`} accessibilityHint="Opens the details" style={styles.body}>
        <AppText style={styles.title}>{panel.title}</AppText>
        <AppText style={styles.fact}>{panel.fact}</AppText>
        <AppText style={styles.line}>{panel.line}</AppText>
      </PressableScale>
    </DeskWindow>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    body: { minHeight: 120, padding: spacing.lg, gap: 2 },
    title: { fontSize: FS.body, color: colors.textSecondary },
    fact: { fontSize: FS.display, lineHeight: 40, fontWeight: fontWeights.bold, color: colors.textPrimary },
    line: { fontSize: FS.body, color: colors.textSecondary },
  });
}
