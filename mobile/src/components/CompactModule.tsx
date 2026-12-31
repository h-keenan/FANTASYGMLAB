import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import AccentCard from './AccentCard';
import AppText from './AppText';
import { Sheet } from './Sheet';
import { useThemeMode } from '../context/ThemeModeContext';
import { haptic } from '../lib/haptic';
import { compactAriaLabel, compactParts, moduleIconFor, type CompactPart, type CompactTone } from '../lib/compactModule';
import type { TabIconName } from '../lib/tabIcons';
import type { Topic } from '../lib/topicColors';
import { EXPAND_ROW_MIN_HEIGHT, ExpandHeaderFace, ExpandPanel, expandToneColor } from './ExpandHeader';
import { simOpenKey, simParseOpen } from '../lib/simLayout';
import { spacing, type ThemeColors, FS } from '../theme';
import ModuleErrorBoundary from './ModuleErrorBoundary';
import Money from './Money';
import { SkeletonModule, SkeletonRegion } from './Skeleton';
import { Collapse } from './Presence';

const toneColor = expandToneColor;

/**
 * THE compact module (mirrors web-next/src/components/ui/CompactModule.tsx; docs/ui-patterns.md). Collapsed it is a
 * title plus a dense one-or-two-line summary of the key numbers and status (`parts`), with one optional trailing
 * `action` that works without expanding. Tap the header to expand inline (default) or into a shared Sheet
 * (`expandIn="sheet"`). The open state is remembered per `id` unless `persist` is false.
 */
/** A number and its unit never split across lines (an amount and FAAB, a count and its noun, points): a non-breaking space after a digit, before a word. */
export function keepUnits(text: string): string {
  return text.replace(/(\d)[ ](?=[A-Za-z%])/g, (_match, digit: string) => `${digit}\u00A0`);
}

/**
 * The summary line: parts side by side, wrapping as whole parts, with a dot BETWEEN parts on the same line only. A line never starts or
 * ends with a separator: the dot hangs in the gap left of a part and is hidden when that part is the first on its line (measured; the dot
 * takes no width, so hiding it can never change how the parts wrap).
 */
function SummaryParts({ parts }: { parts: ReadonlyArray<CompactPart> }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [tops, setTops] = useState<Record<string, number>>({});
  return (
    <View style={styles.partsRow}>
      {parts.map((part, i) => {
        const prev = i > 0 ? parts[i - 1] : null;
        const sameLine = prev != null && tops[prev.key] != null && tops[part.key] != null && Math.abs(tops[prev.key] - tops[part.key]) < 2;
        const color = part.tone ? toneColor(part.tone, colors) : colors.textTertiary;
        return (
          <View
            key={part.key}
            style={styles.partCell}
            onLayout={(e) => {
              const y = Math.round(e.nativeEvent.layout.y);
              setTops((cur) => (cur[part.key] === y ? cur : { ...cur, [part.key]: y }));
            }}
          >
            {sameLine ? <AppText style={styles.partDot} accessible={false}>{'\u00B7'}</AppText> : null}
            <AppText style={[styles.part, { color }, part.strong ? { fontWeight: '700' } : null]}>
              <Money>{keepUnits(part.text)}</Money>
            </AppText>
          </View>
        );
      })}
    </View>
  );
}

export default function CompactModule({
  id,
  title,
  label,
  parts,
  summary,
  tone,
  topic,
  icon,
  iconNode,
  value,
  valueTone,
  accent,
  action,
  info,
  defaultOpen = false,
  persist = true,
  expandIn = 'inline',
  children,
  testID,
  preview,
  loading = false,
  summaryWhenCollapsed = false,
  forceOpen = false,
}: {
  id: string;
  title: ReactNode;
  /** Plain-text name for screen readers and the sheet heading; defaults to `title` when it is a string. */
  label?: string;
  parts?: ReadonlyArray<CompactPart | null | undefined | false | ''>;
  /** Legacy right-aligned node (used when there are no `parts`). Prefer `parts`. */
  summary?: ReactNode;
  tone?: CompactTone;
  /** The page topic (lib/topicColors.ts) that colours the header glyph; a `tone` (a state) wins over it. */
  topic?: Topic;
  /** The tile icon (a tab-registry name). Defaults from the module id / title keywords. */
  icon?: TabIconName;
  /** A custom glyph drawn inside the tile instead of `icon` (the Fantasy Sim set). */
  iconNode?: ReactNode;
  /** The ONE value chip on the right ("TE -13.7", "42%", "3/9"). */
  value?: ReactNode;
  valueTone?: CompactTone;
  accent?: string;
  action?: ReactNode;
  /** The module's one InfoMark, inline directly after the title. */
  info?: ReactNode;
  defaultOpen?: boolean;
  persist?: boolean;
  expandIn?: 'inline' | 'sheet';
  children?: ReactNode;
  testID?: string;
  /** Always-visible line under the header (collapsed AND expanded): the pinned draft bar's best-available player. Sits outside the toggle, so interactive content is fine. */
  preview?: ReactNode;
  /** The data behind it is still loading: draws the module's own silhouette (SkeletonModule) so the page does not jump when it lands. */
  loading?: boolean;
  /** Show the summary line only while collapsed (its text repeats inside the body, e.g. a feed's newest headline). */
  summaryWhenCollapsed?: boolean;
  /** Expand now (a deep link or focus param asked for this module); the person can still collapse it. */
  forceOpen?: boolean;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [open, setOpen] = useState(defaultOpen);
  const [touched, setTouched] = useState(false);
  const shown = compactParts(summaryWhenCollapsed && open ? [] : (parts ?? []));
  const name = label ?? (typeof title === 'string' ? title : 'Details');
  const hasBody = children != null && children !== false;
  /** The chip's value as plain text, so it is part of the button's accessible name. */
  const valueText = typeof value === 'string' || typeof value === 'number' ? String(value) : '';

  useEffect(() => {
    if (!persist || expandIn === 'sheet') return;
    let cancelled = false;
    AsyncStorage.getItem(simOpenKey(id))
      .then((raw) => {
        if (!cancelled && !touched) setOpen(simParseOpen(raw, defaultOpen));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, defaultOpen]);

  useEffect(() => {
    if (forceOpen && !open) {
      setTouched(true);
      setOpen(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [forceOpen]);

  function toggle() {
    haptic('select');
    const next = !open;
    // The inline body animates itself (Collapse: measured height + opacity; none under Reduce Motion).
    setTouched(true);
    setOpen(next);
    if (persist && expandIn === 'inline') AsyncStorage.setItem(simOpenKey(id), next ? '1' : '0').catch(() => {});
  }

  if (loading) {
    return (
      <SkeletonRegion label={name}>
        <SkeletonModule lines={preview ? 2 : 1} />
      </SkeletonRegion>
    );
  }

  return (
    <AccentCard accent={accent ?? toneColor(tone ?? 'accent', colors)} compact style={styles.card}>
      <View style={styles.head}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={compactAriaLabel(name, valueText ? [...shown, { key: 'value', text: valueText }] : shown, open)}
          accessibilityState={{ expanded: hasBody ? open : undefined, disabled: !hasBody }}
          onPress={hasBody ? toggle : undefined}
          style={styles.toggle}
          testID={testID}
        >
          <ExpandHeaderFace
            icon={icon ?? (moduleIconFor(id, typeof title === 'string' ? title : name) as TabIconName)}
            iconNode={iconNode}
            tone={tone}
            topic={topic}
            title={title}
            info={info}
            value={value}
            valueTone={valueTone}
            open={open && expandIn === 'inline'}
            showChevron={hasBody}
            summary={
              shown.length > 0 ? (
                <SummaryParts parts={shown} />
              ) : summary ? summary : null
            }
          />
        </Pressable>
        {action ? <View style={styles.action}>{action}</View> : null}
      </View>
      {preview ? <View testID="compact-preview">{preview}</View> : null}
      {expandIn === 'inline' ? (
        <Collapse open={open && hasBody}>
          <ExpandPanel tone={tone ?? 'accent'}><ModuleErrorBoundary name={name}>{children}</ModuleErrorBoundary></ExpandPanel>
        </Collapse>
      ) : (
        <Sheet open={open} onClose={() => setOpen(false)} title={name}>
          <ModuleErrorBoundary name={name}>{children}</ModuleErrorBoundary>
        </Sheet>
      )}
    </AccentCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    // Dense card: 12 across, 4 above and below, 4 between header and body, so a closed module is 52 + 8 = 60pt (was 58 + 32 = 90).
    card: { paddingHorizontal: spacing.md, paddingVertical: spacing.xs, gap: spacing.xs },
    head: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    toggle: { flex: 1, minWidth: 0, minHeight: EXPAND_ROW_MIN_HEIGHT, flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    partsRow: { flexDirection: 'row', flexWrap: 'wrap', columnGap: spacing.md },
    partCell: { flexShrink: 1 },
    partDot: { position: 'absolute', left: -spacing.sm - 2, fontSize: FS.caption, color: colors.textTertiary },
    part: { fontSize: FS.caption, color: colors.textTertiary },
    action: { flexShrink: 0 },
  });
}
