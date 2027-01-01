import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';

import AppText from './AppText';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import { sentenceCase } from '../lib/uiPrimitives';
import { radii, spacing, type ThemeColors, FS } from '../theme';

type IconName = React.ComponentProps<typeof Ionicons>['name'];

/**
 * The shared "short analytical conclusion" row — UI_MAGNA_CARTA.md §28's
 * Insight Row ("icon, insight headline, optional supporting context,
 * optional chevron... do not put every insight into a giant alert card").
 *
 * Introduced for the Dashboard V2 rebuild (PR #754): Watch/Waiver
 * Opportunity/League Movement items previously each rendered as their own
 * full AnimatedCard — identical visual weight to the Top Priority hero card,
 * which is exactly the "too many cards feel visually similar" problem
 * coridian_ flagged. Callers now group several InsightRows inside one
 * AnimatedCard surface with internal dividers (§12) instead of card-per-item.
 *
 * `label` is optional (extended for My Team's Analysis tab, which groups
 * several rows under one external section header — "Strengths"/"Risks"/
 * "Recommendations" — rather than repeating the same eyebrow on every row in
 * the group). Dashboard's existing callers always pass `label`, so that
 * usage is unaffected.
 *
 * Two independent tap targets, same nesting AlertsScreen's own AlertRow /
 * the pre-rebuild BriefingCard already relied on: the row itself (drill-down
 * — e.g. into the affected player) and an optional compact trailing action
 * button (a real destination, e.g. "Open Waivers"). Genuinely reusable
 * beyond Dashboard — AlertsScreen's local AlertRow follows the same
 * icon+label+headline+detail shape and could migrate to this component in a
 * later pass.
 */
export default function InsightRow({
  icon,
  leading,
  color,
  label,
  headline,
  detail,
  isNew,
  actionLabel,
  onActionPress,
  onPress,
  last,
  children,
}: {
  icon: IconName;
  /** A photo (PlayerAvatar) or crest shown in place of the icon, for rows that name a player. */
  leading?: React.ReactNode;
  /** Semantic accent for the icon/label — never a one-off hue per screen. */
  color: string;
  /** Eyebrow category, e.g. "WATCH" / "WAIVER OPPORTUNITY". Omit when the
   * caller already renders a shared section header above a group of rows
   * that all belong to the same category. */
  label?: string | null;
  headline: string;
  /** Optional supporting explanation, shown only when provided. */
  detail?: string | null;
  isNew?: boolean;
  /** Compact trailing CTA text, e.g. "OPEN WAIVERS". Rendered as its own
   * tap target, independent of `onPress` — mirrors the pre-rebuild
   * DestinationButton's own separate press handler. */
  actionLabel?: string | null;
  onActionPress?: () => void;
  /** Row-level tap (e.g. drill into the referenced player). Renders a
   * trailing chevron when there's no `actionLabel` to show instead. */
  onPress?: () => void;
  /** Suppresses the bottom divider — pass for the final row in a group. */
  last?: boolean;
  /** Extra content under the text (e.g. BriefingItemPlayers). */
  children?: React.ReactNode;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const Wrapper = onPress ? PressableScale : View;
  const [leadWidth, setLeadWidth] = useState(16);

  const lead = leading ?? <Ionicons name={icon} size={16} color={color} style={styles.icon} />;
  const texts = (
    <>
      {label ? (
        <View style={styles.labelRow}>
          <AppText style={[styles.label, { color }]}>
            {sentenceCase(label)}
          </AppText>
          {isNew ? <ToneBadge solid size="xs" label="NEW" color={colors.accent} textColor={colors.onAccent} style={{ marginLeft: spacing.xs }} /> : null}
        </View>
      ) : null}
      {/* Shown in full: it wraps, it is never clamped (a clamp cut "only #99 WR on the wire, ..." mid-sentence). */}
      <AppText style={styles.headline}>{headline}</AppText>
      {detail ? (
        <AppText style={styles.detail}>{detail}</AppText>
      ) : null}
    </>
  );
  const action = actionLabel && onActionPress;

  // A row with a second control in it (the action chip, or player links under the text) must not be ONE button around that control:
  // on iOS an accessible parent hides what is inside it, so the chip and the links could not be focused. The main area (icon and
  // text) is the button and opens the row with one tap and reads as one sentence; the chip sits beside it and the links below it.
  if (onPress && (action || children)) {
    return (
      <View style={!last && styles.rowDivider}>
        <View style={styles.splitTop}>
          {/* a11y-ok: the text group inside is this button's name. */}
          <PressableScale style={[styles.splitMain, !children && styles.splitMainPad]} onPress={onPress}>
            <View onLayout={(e) => setLeadWidth(e.nativeEvent.layout.width)}>{lead}</View>
            <View style={styles.textGroup}>{texts}</View>
            {action ? null : <Icon name="chevron-right" size="sm" color={colors.textTertiary} />}
          </PressableScale>
          {action ? (
            <PressableScale style={styles.actionChip} onPress={onActionPress} hitSlop={6}>
              <AppText style={styles.actionChipText}>{sentenceCase(actionLabel)}</AppText>
            </PressableScale>
          ) : null}
        </View>
        {children ? <View style={[styles.splitBelow, { paddingLeft: leadWidth + spacing.sm }]}>{children}</View> : null}
      </View>
    );
  }

  return (
    <Wrapper
      style={[styles.row, !last && styles.rowDivider]}
      {...(onPress ? { onPress, activeOpacity: 0.7 } : null)}
    >
      {lead}
      <View style={styles.textGroup}>
        {texts}
        {children}
      </View>
      {action ? (
        <PressableScale style={styles.actionChip} onPress={onActionPress} hitSlop={6}>
          <AppText style={styles.actionChipText}>{sentenceCase(actionLabel)}</AppText>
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
      alignItems: 'flex-start',
      paddingVertical: spacing.md,
      gap: spacing.sm,
    },
    rowDivider: {
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: colors.hairline,
    },
    splitTop: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    splitMain: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', paddingTop: spacing.md, gap: spacing.sm },
    splitMainPad: { paddingBottom: spacing.md },
    splitBelow: { paddingTop: 2, paddingBottom: spacing.md },
    icon: { marginTop: 2 },
    textGroup: { flex: 1, gap: 2 },
    labelRow: { flexDirection: 'row', alignItems: 'center' },
    label: { fontSize: FS.label, fontWeight: '600' },
    headline: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
    detail: { fontSize: FS.label, color: colors.textSecondary, lineHeight: 18 },
    actionChip: {
      borderWidth: 1,
      borderColor: colors.accent,
      borderRadius: radii.pill,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      alignSelf: 'center',
    },
    actionChipText: { fontSize: FS.label, fontWeight: '600', color: colors.accent },
  });
}
