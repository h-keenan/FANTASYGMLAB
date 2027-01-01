import React, { useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AccentCard from './AccentCard';
import AppText from './AppText';
import CompactModule from './CompactModule';
import DashboardStatRow, { type StatStripItem } from './DashboardStatRow';
import InfoMark, { type InfoMarkProps } from './InfoMark';
import PercentileBar from './PercentileBar';
import TrendChart from './TrendChart';
import { useThemeMode } from '../context/ThemeModeContext';
import type { ChartInputPoint } from '../lib/chartSeries';
import { compactAriaLabel, compactParts, type CompactPart, type CompactTone } from '../lib/compactModule';
import type { WhyMetricId } from '../lib/tapForWhyContent';
import { heroParts, statStripParts, trendModel, type TrendModel } from '../lib/moduleTemplates';
import { spacing, type ThemeColors, FS } from '../theme';
import Money from './Money';
import { Collapse } from './Presence';
import { Icon } from './Icon';

/**
 * The module template components (mirrors web-next/src/components/ui/ModuleTemplates.tsx; catalog in
 * lib/moduleTemplates.ts, docs/ui-patterns.md "Module templates"). CompactModule is the base; Hero, StatStripModule and
 * LinkModule are the shapes built on it or beside it.
 */

function toneColor(tone: CompactTone | undefined, colors: ThemeColors): string {
  switch (tone) {
    case 'success': return colors.success;
    case 'danger': return colors.danger;
    case 'warning': return colors.warning;
    case 'accent':
    case 'action': return colors.accent;
    case 'muted': return colors.textTertiary;
    default: return colors.textPrimary;
  }
}

export function Hero({
  label,
  value,
  context,
  trendPoints,
  trendHigherIsBetter = true,
  trendDigits = 1,
  tone = 'accent',
  badge,
  action,
  onPress,
  testID,
  trendName,
}: {
  label: string;
  value: string;
  context?: string | null;
  trendPoints?: ReadonlyArray<number | null | undefined>;
  trendHigherIsBetter?: boolean;
  trendDigits?: number;
  tone?: CompactTone;
  badge?: ReactNode;
  action?: ReactNode;
  onPress?: () => void;
  testID?: string;
  trendName?: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const trend: TrendModel | null = trendPoints ? trendModel(trendPoints, trendHigherIsBetter, trendDigits) : null;
  const chartPoints: ChartInputPoint[] | null =
    trendPoints && trend ? trendPoints.map((y, i) => ({ x: i, y: typeof y === 'number' ? y : null })) : null;
  const name = compactAriaLabel(label, heroParts({ label, value, context, trend }), false).replace(/\. (Expand|Collapse)$/, '');
  return (
    <AccentCard accent={toneColor(tone, colors)} onPress={onPress}>
      <View accessible accessibilityLabel={name} accessibilityRole={onPress ? 'button' : undefined} testID={testID ?? 'hero'}>
        <View style={styles.row}>
          <AppText style={styles.label}>{label}</AppText>
          {badge}
        </View>
        <View style={styles.valueRow}>
          <AppText style={styles.value} testID="hero-value">{value}</AppText>
          {trend ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingBottom: spacing.xs }} testID="hero-trend">
              {trend.direction === 'up' || trend.direction === 'down' ? (
                <Icon name={trend.direction === 'up' ? 'trend-up' : 'trend-down'} size="sm" color={toneColor(trend.tone, colors)} />
              ) : null}
              <AppText style={[styles.trend, { color: toneColor(trend.tone, colors), paddingBottom: 0 }]}>
                {trend.direction === 'up' || trend.direction === 'down' ? '' : '– '}
                {trend.label}
              </AppText>
            </View>
          ) : null}
          {chartPoints ? (
            <View style={styles.spark} accessibilityElementsHidden>
              <TrendChart points={chartPoints} name={trendName ?? label} variant="compact" height={40} />
            </View>
          ) : null}
        </View>
        {context ? <AppText style={styles.context} testID="hero-context">{context}</AppText> : null}
      </View>
      {action ? <View style={styles.action}>{action}</View> : null}
    </AccentCard>
  );
}

const SHORT: Record<string, string> = {
  'Starter Strength': 'Starters',
  'Bench Strength': 'Bench',
  'Avg Age': 'Age',
  'Average Age': 'Age',
  'Injured starters': 'Injured',
};

/** "Starter Strength" -> "Starters": the summary line uses the short noun. */
export function shortLabel(label: string): string {
  return SHORT[label] ?? label;
}

/** Stat tiles as a module: collapsed shows "Power #3 · Starters #5 · Age 26.1", expanded the full tiles. */
export function StatStripModule({
  id,
  title,
  items,
  columns = 3,
  defaultOpen = false,
  tone = 'accent',
  action,
  extraParts,
  footer,
  info,
  testID,
}: {
  id: string;
  title: string;
  items: StatStripItem[];
  columns?: number;
  /** Starts with the rank bars open. */
  defaultOpen?: boolean;
  tone?: CompactTone;
  action?: ReactNode;
  /** Accessibility summary extras (kept for call-site compatibility). */
  extraParts?: ReadonlyArray<CompactPart | null | undefined | false | ''>;
  /** Shown under the bars when expanded (glossary, beginner help). */
  footer?: ReactNode;
  /** Extra content for the module's one "?" (glossary terms, lines); the tiles' `why` metrics merge into the same InfoMark. */
  info?: Omit<InfoMarkProps, 'label' | 'metrics'>;
  testID?: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(defaultOpen);
  const whyMetrics = items.map((i) => i.why).filter((w): w is WhyMetricId => Boolean(w));
  const parts = compactParts([
    ...statStripParts(
      items.map((i) => ({
        label: shortLabel(i.label),
        value: i.value,
        tone: i.tone === 'risk' ? ('danger' as const) : i.tone === 'positive' ? ('success' as const) : undefined,
      })),
    ),
    ...(extraParts ?? []),
  ]);
  const summary = parts.map((p) => p.text).join(' \u00b7 ');
  const hasBars = items.some((item) => item.fill != null);
  // COMPACT (V1): always-visible tiles (no meter; the bars live in the expanded view). Tiles tap through via `onPress`.
  const rows: StatStripItem[][] = [];
  for (let i = 0; i < items.length; i += columns) rows.push(items.slice(i, i + columns));
  return (
    <AccentCard accent={toneColor(tone, colors)} compact>
      <View testID={testID ?? `stat-strip-${id}`}>
        <View style={styles.stripHead}>
          <View style={styles.stripTitleRow}>
            <AppText style={styles.stripTitle}>{title}</AppText>
            <InfoMark label={title} metrics={whyMetrics} {...info} />
          </View>
          {action}
        </View>
        <View accessibilityLabel={`${title}: ${summary}`} testID="stat-strip-tiles">
          {rows.map((row, i) => (
            <DashboardStatRow key={i} items={row.map((item) => ({ ...item, label: shortLabel(item.label), fill: null, why: undefined }))} />
          ))}
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          onPress={() => setOpen(!open)}
          style={styles.stripToggle}
          testID="stat-strip-toggle"
        >
          <AppText style={styles.stripToggleText}>
            {hasBars ? (open ? 'Hide rank bars' : 'Rank bars') : open ? 'Hide details' : 'Details'} {open ? '\u25b4' : '\u25be'}
          </AppText>
        </Pressable>
        <Collapse open={open}>
          <View style={styles.bars} testID="stat-strip-bars">
            {items.map((item) => {
              const row = (
                <View style={styles.barRow}>
                  <AppText style={styles.barLabel}>{item.label}</AppText>
                  <View style={styles.barTrack}>
                    {item.fill != null ? <PercentileBar percentile={item.fill * 100} /> : null}
                  </View>
                  <AppText style={styles.barValue}>{item.value}</AppText>
                </View>
              );
              return item.onPress ? (
                <Pressable key={item.label} accessibilityRole="button" accessibilityLabel={[item.label, item.value, item.note].filter(Boolean).join(', ')} onPress={item.onPress}>
                  {row}
                </Pressable>
              ) : (
                <View key={item.label}>{row}</View>
              );
            })}
            {footer}
          </View>
        </Collapse>
      </View>
    </AccentCard>
  );
}

/** A compact summary that goes to another screen (a pointer, not an expander). */
export function LinkModule({
  title,
  parts,
  onPress,
  tone = 'accent',
  testID,
}: {
  title: string;
  parts: ReadonlyArray<CompactPart | null | undefined | false | ''>;
  onPress: () => void;
  tone?: CompactTone;
  testID?: string;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const shown = compactParts(parts);
  return (
    <AccentCard accent={toneColor(tone, colors)} compact>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`${title}: ${shown.map((p) => p.text).join(' · ')}. Open`}
        onPress={onPress}
        style={styles.link}
        testID={testID}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <AppText style={styles.linkTitle}>{title}</AppText>
          <AppText style={styles.parts} testID="compact-summary">
            {shown.map((part, i) => (
              <AppText key={part.key} style={[styles.part, part.tone ? { color: toneColor(part.tone, colors) } : null]}>
                {i > 0 ? <AppText style={styles.sep}>{' · '}</AppText> : null}
                <Money>{part.text}</Money>
              </AppText>
            ))}
          </AppText>
        </View>
        <Icon name="arrow-right" size="md" color={colors.accent} />
      </Pressable>
    </AccentCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    stripHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.sm, marginBottom: spacing.sm },
    stripTitleRow: { flexDirection: 'row', alignItems: 'center', flexShrink: 1 },
    stripTitle: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary },
    stripToggle: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    stripToggleText: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
    bars: { gap: spacing.xs },
    barRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44 },
    barLabel: { width: 104, fontSize: FS.bodySm, color: colors.textSecondary },
    barTrack: { flex: 1, minWidth: 0, justifyContent: 'center' },
    barValue: { width: 56, textAlign: 'right', fontSize: FS.bodySm, fontWeight: '800', color: colors.textPrimary },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    label: { fontSize: FS.caption, fontWeight: '800', letterSpacing: 0.1, color: colors.textTertiary },
    valueRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.md },
    value: { fontSize: FS.display, lineHeight: 36, fontWeight: '800', color: colors.textPrimary },
    trend: { fontSize: FS.bodySm, fontWeight: '800', paddingBottom: spacing.xs },
    spark: { marginLeft: 'auto', width: 96, height: 40 },
    context: { fontSize: FS.bodySm, color: colors.textSecondary },
    action: { flexDirection: 'row' },
    link: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    linkTitle: { fontSize: FS.titleSm, fontWeight: '600', color: colors.textPrimary },
    parts: { fontSize: FS.bodySm, lineHeight: 19, color: colors.textSecondary },
    part: { fontSize: FS.bodySm, fontWeight: '400', color: colors.textSecondary },
    sep: { color: colors.textTertiary, fontWeight: '400' },
  });
}
