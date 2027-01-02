import React, { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import { Collapse } from './Presence';
import PressableScale from './PressableScale';
import SkeletonBlock from './Skeleton';
import TapForWhy from './TapForWhy';
import { useThemeMode } from '../context/ThemeModeContext';
import type { UsageTrend } from '../lib/api';
import type { OverviewLine } from '../lib/playerQuickTop';
import { sentenceCase, usageTrendTone } from '../lib/usageTrendPresentation';
import { FS, fontWeights, layout, radii, spacing, type ThemeColors } from '../theme';

/**
 * The first thing in the Overview tab (twin of web PlayerQuickOverviewHead): one quiet line of facts (tier, role, owner ...) with "+N" for the
 * rest. Tapping "+N" opens the full chip row (every fact as its own badge, each with its own explanation), tapping again closes it. Notes (the
 * tier / role mismatch, the depth-chart move) sit under the line. The beginner "?" sits beside the line, the first label on the tab.
 */
export function PlayerQuickOverviewHead({ line, chips, notes, help }: { line: OverviewLine; chips: ReactNode; notes: readonly string[]; help?: ReactNode }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(false);
  if (line.parts.length === 0 && notes.length === 0) return null;
  return (
    <View style={styles.head} testID="pqv-ov-head">
      {line.parts.length > 0 ? (
        <View style={styles.lineRow}>
          <AppText style={styles.line} testID="pqv-ov-line">
            {line.parts.join('\u00a0·\u00a0')}
          </AppText>
          {line.more > 0 ? (
            <PressableScale
              onPress={() => setOpen((v) => !v)}
              accessibilityRole="button"
              accessibilityLabel={open ? 'Show fewer details' : `Show ${line.more} more details`}
              accessibilityState={{ expanded: open }}
              hitSlop={layout.touchMin / 4}
              style={styles.more}
            >
              <AppText style={styles.moreText}>{open ? 'Less' : `+${line.more}`}</AppText>
            </PressableScale>
          ) : null}
          {help}
        </View>
      ) : null}
      <Collapse open={open}>
        <View style={styles.chips} testID="pqv-signal-row">
          {chips}
        </View>
      </Collapse>
      {notes.map((note) => (
        <AppText key={note} style={styles.note}>
          {note}
        </AppText>
      ))}
    </View>
  );
}

/**
 * Usage trend as one row in the Overview ("Up 12% over his last 4 games"), coloured by direction and severity (usageTrendTone: green rising, amber for a
 * confirmed decline, neutral for a mild one, never red). Tapping it explains the read. Free players see "Pro"; while loading a skeleton holds the row's place.
 */
export function PlayerQuickUsageRow({ trend, loading, locked }: { trend: UsageTrend | null; loading: boolean; locked: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  if (!trend) {
    return (
      <View style={styles.usage} testID="pqv-usage-empty">
        <AppText style={styles.rowLabel}>Usage</AppText>
        {loading ? <SkeletonBlock width="60%" height={12} /> : <AppText style={[styles.usageText, { color: colors.textSecondary }]}>{locked ? 'Pro' : 'No clear trend'}</AppText>}
      </View>
    );
  }
  const tone = usageTrendTone(trend);
  const tint = tone === 'positive' ? colors.success : tone === 'warning' ? colors.warning : colors.textSecondary;
  const magnitude = Math.abs(trend.trend_pct);
  const games = Math.round(Number(trend.window ?? 0));
  const confidence = sentenceCase(trend.confidence_label);
  const text = `${trend.direction === 'up' ? 'Up' : 'Down'} ${magnitude}% ${games > 0 ? `over his last ${games} games` : 'recently'}`;
  return (
    <TapForWhy
      metric="usage_trend"
      variant="tile"
      spoken={`Usage ${trend.direction === 'up' ? 'up' : 'down'} ${magnitude}%, ${confidence.toLowerCase()}`}
      extra={trend.detail ? [trend.detail] : undefined}
      testID="pqv-usage-why"
    >
      <View style={styles.usage}>
        <AppText style={styles.rowLabel}>Usage</AppText>
        <AppText style={[styles.usageText, { color: tint }]}>
          {text}
          <AppText style={styles.conf}>{`\u00a0·\u00a0${confidence}`}</AppText>
        </AppText>
      </View>
    </TapForWhy>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    head: { gap: spacing.xs },
    lineRow: { flexDirection: 'row', alignItems: 'center', columnGap: spacing.sm },
    line: { fontSize: FS.label, color: colors.textSecondary, flexShrink: 1 },
    more: { paddingHorizontal: spacing.xs, borderRadius: radii.pill, backgroundColor: colors.glassInset },
    moreText: { fontSize: FS.label, fontWeight: fontWeights.bold, color: colors.textPrimary },
    chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.xs },
    note: { fontSize: FS.caption, lineHeight: 16, color: colors.textTertiary },
    usage: { gap: spacing.xs, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, borderRadius: radii.md, backgroundColor: colors.glassInset, alignItems: 'flex-start' },
    rowLabel: { fontSize: FS.label, fontWeight: fontWeights.bold, color: colors.textTertiary },
    usageText: { fontSize: FS.body, color: colors.textPrimary },
    conf: { fontSize: FS.body, color: colors.textTertiary },
  });
}
