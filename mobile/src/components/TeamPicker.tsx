import React, { useMemo, useState } from 'react';
import { StyleSheet, View, useWindowDimensions, type LayoutChangeEvent } from 'react-native';

import AppText from './AppText';
import PressableScale from './PressableScale';
import TeamHelmet from './TeamHelmet';
import { useThemeMode } from '../context/ThemeModeContext';
import { NFL_TEAMS } from '../lib/onboardingFlow';
import { radii, spacing, type ThemeColors, FS } from '../theme';

const COLUMNS = 6;

/**
 * The one favorite-team picker: all 32 teams as our own helmets with their codes, the chosen one framed. Used by the welcome steps and by
 * Settings, so the two can never look or behave differently. Every tile is a 44pt+ target. Twin: web-next components/TeamPicker.tsx.
 */
export default function TeamPicker({ value, onPick }: { value: string | null; onPick: (code: string) => void }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const { height } = useWindowDimensions();
  // Short phones (about 375x667): tighter rows, still a 44pt+ target, so all six rows fit above the button.
  const short = height <= 720;
  const [width, setWidth] = useState(0);
  const onLayout = (e: LayoutChangeEvent) => setWidth(e.nativeEvent.layout.width);
  const tile = width > 0 ? Math.floor(width / COLUMNS) : 0;
  return (
    <View style={styles.grid} onLayout={onLayout} accessibilityLabel="NFL teams">
      {tile > 0
        ? NFL_TEAMS.map((t) => {
            const selected = value === t.code;
            return (
              <PressableScale
                key={t.code}
                onPress={() => onPick(t.code)}
                accessibilityRole="button"
                accessibilityLabel={t.name}
                accessibilityState={{ selected }}
                style={[styles.tile, { width: tile }, short ? styles.tileShort : null, selected ? styles.tileSelected : null]}
              >
                <TeamHelmet team={t.code} size={34} />
                <AppText style={[styles.code, selected ? styles.codeSelected : null]}>{t.code}</AppText>
              </PressableScale>
            );
          })
        : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    grid: { flexDirection: 'row', flexWrap: 'wrap', alignSelf: 'stretch', marginTop: spacing.md },
    tile: { minHeight: 64, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: radii.md, borderWidth: 1.5, borderColor: 'transparent', paddingVertical: spacing.xs },
    tileShort: { minHeight: 50, paddingVertical: 0 },
    tileSelected: { borderColor: colors.accent, backgroundColor: colors.accentMuted },
    code: { fontSize: FS.caption, fontWeight: '600', color: colors.textSecondary },
    codeSelected: { color: colors.textPrimary },
  });
}
