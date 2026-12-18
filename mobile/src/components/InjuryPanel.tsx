import React, { useMemo } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';

import AccentCard from './AccentCard';
import AppText from './AppText';
import { Collapse } from './Presence';
import { useThemeMode } from '../context/ThemeModeContext';
import type { InjuryPanelView } from '../lib/injuryChip';
import { spacing, type ThemeColors, FS } from '../theme';

function Row({ label, value, styles, testID }: { label: string; value: string; styles: ReturnType<typeof createStyles>; testID?: string }) {
  return (
    <View style={styles.row} testID={testID}>
      <AppText style={styles.muted}>{label}</AppText>
      <AppText style={styles.value}>{value}</AppText>
    </View>
  );
}

/**
 * The ONE injury panel of the Player quick view (twin of web-next components/InjuryPanel.tsx; replaces the availability
 * block and the "Injury history" card). Opened by the InjuryChip, collapsed by default. Expected return is "?" when
 * unknown (never invented); weeks we hold no snapshot for read as unknown, never healthy. Neutral glass: red lives on
 * the chip only.
 */
export default function InjuryPanel({ view, open }: { view: InjuryPanelView; open: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  return (
    <Collapse open={open} testID="injury-panel">
      <AccentCard accent={colors.borderStrong} compact>
        <Row label="Status" value={view.statusLabel} styles={styles} />
        {view.bodyPart ? <Row label="Body part" value={view.bodyPart} styles={styles} /> : null}
        {view.practice ? <Row label="Practice" value={view.practice} styles={styles} /> : null}
        <Row label="Expected return" value={view.expectedReturn} styles={styles} testID="injury-panel-return" />
        {view.report ? <AppText style={styles.body}>{view.report}</AppText> : null}
        {view.currentSeasonLine ? <AppText style={styles.strong} testID="injury-panel-current">{view.currentSeasonLine}</AppText> : null}
        {view.unknownWeeksLine ? <AppText style={styles.muted} testID="injury-panel-unknown">{view.unknownWeeksLine}</AppText> : null}
        {view.seasons.map((season) => (
          <View key={season.key} style={styles.row} accessible accessibilityLabel={`${season.label}, ${season.games} missed${season.weeks ? `, ${season.weeks}` : ''}`}>
            <AppText style={styles.body}>
              {season.label}
              {season.weeks ? ` · ${season.weeks}` : ''}
            </AppText>
            <AppText style={styles.body}>{season.games}</AppText>
          </View>
        ))}
        {view.careerLine ? <AppText style={styles.muted}>{view.careerLine}</AppText> : null}
        {view.news ? (
          <View testID="injury-panel-news">
            <AppText style={styles.muted}>Latest injury news</AppText>
            {view.news.link ? (
              <Pressable onPress={() => void Linking.openURL(view.news!.link as string)} accessibilityRole="link" accessibilityLabel={`Open story: ${view.news.title}`}>
                <AppText style={[styles.body, styles.link]}>{view.news.title}</AppText>
              </Pressable>
            ) : (
              <AppText style={styles.body}>{view.news.title}</AppText>
            )}
          </View>
        ) : null}
        {view.method ? <AppText style={styles.muted}>{view.method}</AppText> : null}
      </AccentCard>
    </Collapse>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', gap: spacing.md },
    muted: { color: colors.textTertiary, fontSize: FS.caption },
    value: { color: colors.textPrimary, fontSize: FS.bodySm, fontWeight: '700', flexShrink: 1, textAlign: 'right' },
    body: { color: colors.textPrimary, fontSize: FS.bodySm },
    strong: { color: colors.textPrimary, fontSize: FS.bodySm, fontWeight: '700' },
    link: { color: colors.accent },
  });
}
