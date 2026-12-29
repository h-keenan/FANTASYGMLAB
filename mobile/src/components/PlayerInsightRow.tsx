import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';

import AppText from './AppText';
import CompactPlayerModule from './CompactPlayerModule';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { radii, spacing, type ThemeColors, FS } from '../theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * Player-aware sibling of InsightRow (see that component's docstring for the
 * shared "short analytical conclusion" row shape) — same icon/label/action-
 * chip chrome, but the headline/detail slot is replaced with
 * CompactPlayerModule so a Watch/Waiver Opportunity/League Movement item
 * that's actually about one player shows a real identity (portrait,
 * position, tier, value) instead of a bare name baked into a headline
 * string.
 *
 * Deliberately a separate component rather than a change to InsightRow
 * itself: InsightRow is shared with non-player rows (e.g. My Team's
 * Strengths/Risks), so its plain string headline/detail contract stays
 * untouched. A caller with a route_player_id renders this instead; every
 * other InsightRow caller is unaffected.
 */
export default function PlayerInsightRow({
  icon,
  color,
  label,
  headline,
  isNew,
  actionLabel,
  onActionPress,
  onPress,
  last,
  playerId,
  playerName,
  position,
  team,
  tier,
  value,
  valueLabel,
  detail,
  detailLines,
  trailing,
  children,
}: {
  icon: IconName;
  color: string;
  label?: string | null;
  /** The tile's own headline text, shown above the player module — omit
   * (pass null) when the headline is nothing more than the player's own
   * name, since CompactPlayerModule already shows that identity and
   * repeating it as a text line would just duplicate it. */
  headline?: string | null;
  isNew?: boolean;
  actionLabel?: string | null;
  onActionPress?: () => void;
  /** Row-level tap — navigates into the referenced player. */
  onPress?: () => void;
  last?: boolean;
  playerId: string | null | undefined;
  playerName: string | null | undefined;
  position?: string | null;
  team?: string | null;
  tier?: string | null;
  value?: number | null;
  valueLabel?: string | null;
  /** Same role as InsightRow's `detail` — the reason/note text, shown only
   * when provided. */
  detail?: string | null;
  /** Lines `detail` may wrap to (default: one line). */
  detailLines?: number;
  /** Optional right-side indicator (e.g. a real trend figure), before the chevron. */
  trailing?: React.ReactNode;
  /** Extra content under the player module (other mentioned players). */
  children?: React.ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const Wrapper = onPress ? PressableScale : View;

  return (
    <Wrapper
      style={[styles.row, !last && styles.rowDivider]}
      {...(onPress ? { onPress, activeOpacity: 0.7 } : null)}
    >
      <Ionicons name={icon} size={16} color={color} style={styles.icon} />
      <View style={styles.contentGroup}>
        {label ? (
          <View style={styles.labelRow}>
            <AppText style={[styles.label, { color }]} numberOfLines={1}>
              {label.toUpperCase()}
            </AppText>
            {isNew ? <ToneBadge solid size="xs" label="NEW" color={colors.accent} textColor={colors.onAccent} style={{ marginLeft: spacing.xs }} /> : null}
          </View>
        ) : null}
        {headline ? (
          <AppText style={styles.headline}>
            {headline}
          </AppText>
        ) : null}
        <CompactPlayerModule
          playerId={playerId}
          name={playerName}
          position={position}
          team={team}
          tier={tier}
          value={value}
          valueLabel={valueLabel}
          contextLine={detail}
          contextLines={detailLines}
          nonInteractive={onPress ? 'The whole insight row is a button that already opens its detail' : undefined}
        />
        {children}
      </View>
      {trailing}
      {actionLabel && onActionPress ? (
        <PressableScale style={styles.actionChip} onPress={onActionPress} hitSlop={6}>
          <AppText style={styles.actionChipText}>{actionLabel.toUpperCase()}</AppText>
        </PressableScale>
      ) : onPress ? (
        <Icon name="chevron-right" size="sm" color={colors.textTertiary} />
      ) : null}
    </Wrapper>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingVertical: spacing.md,
      gap: spacing.sm,
    },
    rowDivider: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.hairline,
    },
    icon: { alignSelf: 'flex-start', marginTop: 2 },
    contentGroup: { flex: 1, gap: 3 },
    labelRow: { flexDirection: 'row', alignItems: 'center' },
    label: { fontSize: FS.caption, fontWeight: '700', letterSpacing: 0.4 },
    headline: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    actionChip: {
      borderWidth: 1,
      borderColor: colors.accent,
      borderRadius: radii.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      alignSelf: 'center',
    },
    actionChipText: { fontSize: FS.caption, fontWeight: '700', color: colors.accent, letterSpacing: 0.3 },
  });
}
