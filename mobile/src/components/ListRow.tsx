import React, { useMemo, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Icon from './Icon';
import PlayerMetaLine from './PlayerMetaLine';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { KIT_MIN_TARGET, listRowSpoken, PRIMITIVE_TEST_IDS } from '../lib/uiPrimitives';
import { glueFacts } from '../lib/textGlue';
import type { MetaPart } from '../lib/playerMetaFit';
import { fontWeights, spacing, type ThemeColors, FS } from '../theme';

/** A value this short ("4-1", "+3.0", "$12") never breaks over two lines; a longer one may wrap. Same number in the web row. */
const SHORT_VALUE = 10;

/**
 * THE list row (kit foundation; twin of web-next/src/components/ui/ListRow.tsx, same props). Avatar slot, title, subtitle, a
 * trailing value (with a small label under it) or any trailing node such as a Tag or InjuryChip, an optional chevron, 44pt
 * minimum height, and a hairline divider.
 *
 * Usage: put the rows of one list inside ONE `<GlassCard padding="none">` and pass `divider={listRowDivider(i, rows.length)}`
 * (from lib/uiPrimitives) so the last row has none. Give a row `onPress` to make it tappable; a tappable row shows the
 * chevron unless `chevron={false}`. `valueTone="money"` is the one green (bids, salary, FAAB). Player rows keep using
 * `PlayerListRow`, which carries the player anatomy; ListRow is for everything else and takes a player avatar through
 * `avatar` when a list only needs a face.
 */
export interface ListRowProps {
  /** Crest, avatar or icon (40pt box). Decorative: the title names the row. */
  avatar?: ReactNode;
  title: string;
  subtitle?: string;
  /** A player row's one meta line (position in its colour, team, ...): replaces `subtitle` (module 3). */
  metaParts?: readonly MetaPart[];
  /** A status line under the meta line ("Questionable"), in the colour the caller took from the shared injury map. */
  statusNote?: { text: string; color: string } | null;
  /** Trailing value ("91", "$9"). Ignored when `trailing` is given. */
  value?: string;
  /** Small caption under the value ("OVR", "bid"). */
  valueLabel?: string;
  valueTone?: 'default' | 'money';
  /** Replaces the value: a chip, tag or any short node. */
  trailing?: ReactNode;
  /** One small button at the row's end (a Claim): sits in the row instead of under it, and replaces the chevron (the row still opens on tap). */
  action?: ReactNode;
  chevron?: boolean;
  onPress?: () => void;
  /** Hairline below the row. Default true. */
  divider?: boolean;
  /** One spoken label for the whole tappable row. Defaults to title, subtitle, value. */
  accessibilityLabel?: string;
  testID?: string;
}

export default function ListRow({
  avatar,
  title,
  subtitle,
  metaParts,
  statusNote,
  value,
  valueLabel,
  valueTone = 'default',
  trailing,
  action,
  chevron,
  onPress,
  divider = true,
  accessibilityLabel,
  testID = PRIMITIVE_TEST_IDS.listRow,
}: ListRowProps) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const showChevron = chevron ?? (Boolean(onPress) && !action);
  const body = (
    <>
      {avatar ? (
        <View style={styles.avatar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {avatar}
        </View>
      ) : null}
      <View style={styles.main}>
        <AppText style={styles.title}>{title}</AppText>
        {metaParts && metaParts.length > 0 ? <PlayerMetaLine parts={metaParts} /> : subtitle ? <AppText style={styles.subtitle}>{glueFacts(subtitle)}</AppText> : null}
        {statusNote ? <AppText style={[styles.subtitle, { color: statusNote.color }]} testID="row-status-note">{statusNote.text}</AppText> : null}
      </View>
      {trailing || value ? (
        <View style={[styles.trailing, !trailing && (value?.length ?? 0) <= SHORT_VALUE && styles.trailingShort]}>
          {trailing ?? (
            <>
              <AppText style={[styles.value, valueTone === 'money' && styles.money]}>{value}</AppText>
              {valueLabel ? <AppText style={styles.valueLabel}>{valueLabel}</AppText> : null}
            </>
          )}
        </View>
      ) : null}
      {action ? <View style={styles.action}>{action}</View> : null}
      {showChevron ? <Icon name="chevron-right" size="sm" color={colors.textTertiary} /> : null}
    </>
  );
  const rowStyle = [styles.row, divider && styles.divider];
  if (onPress) {
    return (
      <PressableScale
        testID={testID}
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? listRowSpoken([title, subtitle ?? metaParts?.map((m) => m.text).join(', '), statusNote?.text, value, valueLabel])}
        style={rowStyle}
      >
        {body}
      </PressableScale>
    );
  }
  return (
    <View testID={testID} style={rowStyle}>
      {body}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: { minHeight: KIT_MIN_TARGET, flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, paddingHorizontal: spacing.lg },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.border },
    avatar: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
    main: { flex: 1, minWidth: 0 },
    title: { fontSize: FS.bodyLg, fontWeight: fontWeights.semibold, color: colors.textPrimary },
    subtitle: { fontSize: FS.label, color: colors.textSecondary },
    // Shrinks (never past 60% of the row) so a long value wraps under its own width instead of drawing over the title.
    action: { flexShrink: 0 },
    trailing: { alignItems: 'flex-end', justifyContent: 'center', alignSelf: 'center', flexShrink: 1, maxWidth: '60%' },
    trailingShort: { flexShrink: 0 },
    value: { fontSize: FS.titleSm, fontWeight: fontWeights.bold, color: colors.textPrimary, textAlign: 'right' },
    money: { color: colors.success },
    valueLabel: { fontSize: FS.caption, color: colors.textTertiary },
  });
}
