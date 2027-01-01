import React, { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Icon from './Icon';
import PlayerName from './PlayerName';
import PositionBadge from './PositionBadge';
import PressableScale from './PressableScale';
import ProspectAvatar from './ProspectAvatar';
import ToneBadge from './ToneBadge';
import { useThemeMode } from '../context/ThemeModeContext';
import type { CollegeProspect } from '../lib/api';
import { confidenceCaption, prospectListDetail, prospectStatColumns } from '../lib/prospectProfile';
import type { ProspectFit } from '../lib/scoutingLens';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/** The big projected number with its "Projected" tag and confidence. Shared by the list row and the Draft module. */
export function ProjectedScore({ prospect, compact = false, quietNoStats = false }: { prospect: CollegeProspect; compact?: boolean; /** The list already says once that nobody has stats yet, so this card stays silent. */ quietNoStats?: boolean }) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const rating = prospect.projected_rating;
  if (!rating && quietNoStats) return null;
  if (!rating) {
    return (
      <View style={styles.score} testID="prospect-projected-rating">
        <AppText style={styles.scoreTag}>No stats yet</AppText>
      </View>
    );
  }
  return (
    <View style={styles.score} testID="prospect-projected-rating" accessibilityLabel={`Projected score ${rating.value}, ${confidenceCaption(rating.confidence)}. An estimate, not a grade from scouts.`}>
      <AppText style={[styles.scoreValue, compact && styles.scoreValueSm]}>{rating.value}</AppText>
      <AppText style={styles.scoreTag}>Projected</AppText>
      {compact ? null : <AppText style={styles.scoreConfidence}>{confidenceCaption(rating.confidence)}</AppText>}
    </View>
  );
}

/**
 * One compact prospect row: school logo, "J. Surname" (never an ellipsis) + position chip, school and class, three
 * position-specific stat columns from last season, the projected score, and a short Scout action. Web twin: web-next/src/components/ProspectListRow.tsx.
 */
export default function ProspectListRow({
  prospect,
  canFollow,
  fit = null,
  onOpen,
  onToggleWatchlist,
  quietNoStats = false,
}: {
  /** True when no prospect in the list has stats: the list shows one note, so the card drops "No stats yet" and the per-card line. */
  quietNoStats?: boolean;
  prospect: CollegeProspect;
  /** Following is a Pro action; free viewers get the row without the star. */
  canFollow: boolean;
  fit?: ProspectFit | null;
  onOpen: () => void;
  onToggleWatchlist: () => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const scouts = prospect.aggregate.scout_count;
  const hasReport = prospect.my_report != null;
  const stats = prospect.last_season ?? null;
  const columns = prospectStatColumns(prospect.position, stats);
  return (
    <View style={styles.card} testID="prospect-row">
      <PressableScale style={styles.head} onPress={onOpen} accessibilityRole="button" accessibilityLabel={`Open ${prospect.name}`}>
        <ProspectAvatar logo={prospect.school_logo_url} position={prospect.position} />
        <View style={styles.identity}>
          <View style={styles.nameRow}>
            <PlayerName name={prospect.name} short style={styles.name} />
            <PositionBadge position={prospect.position} />
          </View>
          <AppText style={styles.detail}>{prospectListDetail(prospect.school, prospect.class_year, prospect.draft_year)}</AppText>
          <View style={styles.tags}>
            {scouts > 0 ? <ToneBadge label={`Scouted by ${scouts}`} color={colors.textTertiary} size="xs" /> : null}
            {fit?.needsPosition ? <ToneBadge label="Fits your need" color={colors.success} size="xs" /> : null}
            {fit?.pickNote ? <ToneBadge label={fit.pickNote} color={colors.accent} size="xs" /> : null}
          </View>
        </View>
        <ProjectedScore prospect={prospect} quietNoStats={quietNoStats} />
      </PressableScale>
      <View style={styles.footer}>
        {stats ? (
          <View style={styles.columns} testID="prospect-stat-columns">
            {columns.map((col) => (
              <View key={col.label} style={styles.column}>
                <AppText style={styles.colValue} numberOfLines={1}>{col.value}</AppText>
                <AppText style={styles.colLabel} numberOfLines={1}>{col.label}</AppText>
              </View>
            ))}
          </View>
        ) : quietNoStats ? (
          <View style={styles.noStatsSpacer} />
        ) : (
          <AppText style={styles.noStats} testID="prospect-no-stats">Stats appear after his first season.</AppText>
        )}
        <View style={styles.actions}>
          {canFollow ? (
            <PressableScale
              style={styles.star}
              onPress={onToggleWatchlist}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel={prospect.on_watchlist ? 'Unfollow' : 'Follow'}
              accessibilityState={{ selected: prospect.on_watchlist }}
            >
              <Icon name={prospect.on_watchlist ? 'star-filled' : 'star'} size="md" color={prospect.on_watchlist ? colors.premium : colors.textSecondary} />
            </PressableScale>
          ) : null}
          <PressableScale
            style={styles.scout}
            onPress={onOpen}
            accessibilityRole="button"
            accessibilityLabel={hasReport ? `Edit your grade: ${prospect.name}` : `Scout ${prospect.name}`}
          >
            {hasReport ? null : <Icon name="plus" size="sm" color={colors.accentOnTint} />}
            <AppText style={styles.scoutText}>{hasReport ? 'Edit grade' : 'Scout'}</AppText>
          </PressableScale>
        </View>
      </View>
      {prospect.my_report?.grade != null ? <AppText style={styles.myGrade}>Your grade: {prospect.my_report.grade}/5</AppText> : null}
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: { backgroundColor: colors.glass, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder, padding: spacing.sm, gap: spacing.sm },
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    identity: { flex: 1, minWidth: 0, gap: 2 },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, flexWrap: 'nowrap' },
    name: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary, flexShrink: 1 },
    detail: { fontSize: FS.caption, color: colors.textSecondary },
    tags: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
    score: { alignItems: 'flex-end' },
    scoreValue: { fontSize: FS.title, fontWeight: '800', color: colors.accent, lineHeight: 28 },
    scoreValueSm: { fontSize: FS.titleSm },
    scoreTag: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary },
    scoreConfidence: { fontSize: FS.caption, color: colors.textTertiary },
    footer: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm, paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
    columns: { flex: 1, flexDirection: 'row', gap: spacing.sm },
    column: { flex: 1, minWidth: 0 },
    colValue: { fontSize: FS.body, fontWeight: '800', color: colors.textPrimary },
    colLabel: { fontSize: FS.caption, fontWeight: '700', color: colors.textTertiary },
    noStatsSpacer: { flex: 1 },
    noStats: { flex: 1, fontSize: FS.bodySm, color: colors.textTertiary },
    actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
    star: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    scout: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.accent, backgroundColor: colors.accentMuted },
    scoutText: { fontSize: FS.label, fontWeight: '700', color: colors.accentOnTint },
    myGrade: { fontSize: FS.caption, fontWeight: '700', color: colors.accent },
  });
}
