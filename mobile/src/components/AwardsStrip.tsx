import { swipeLockProps } from './swipeLock';
import React, { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import PressableScale from './PressableScale';
import { Ionicons } from '@expo/vector-icons';
import Icon from './Icon';

import AppText from './AppText';
import { useThemeMode } from '../context/ThemeModeContext';
import type { PlayerAward } from '../lib/api';
import { awardTierColor, radii, spacing, type ThemeColors, scrim, FS } from '../theme';
import { SheetModal, SheetScrollView, SwipeDismissCard } from './SwipeDismissSheet';
import GlassCard from './GlassCard';
import { TapOutside } from './PopupBackdrop';

// Tier -> color mapping (gold/silver/bronze, with a visible neutral-accent
// fallback for untiered awards — modules/player_awards.py's tier=None case)
// lives in theme.ts as `awardTierColors`/`awardTierColorsLight` so it has a
// real light-mode counterpart: this component used to carry its own
// dark-only constant, which put gold/silver text at ~1.4:1/~1.3:1 contrast
// on a light-mode card (color-system audit, 2026-09-25).

// Award-family -> icon mapping, the mobile analogue of the web app's
// _accolade_kind/_accolade_emblem_svg special-casing (modules/player_quick
// _view.py). Every award used to render with the same flat "medal" glyph
// regardless of what it actually recognized (a 280-carry workhorse season
// looked identical to a top-10 PPR finish); this gives the usage-badge
// families — and any future one — their own at-a-glance icon, same as the
// web app's dedicated emblem per family. Falls back to "medal" for every
// family this map doesn't know about, so an unrecognized/new family never
// breaks rendering.
function awardIconName(family: string): keyof typeof Ionicons.glyphMap {
  const key = (family || '').toLowerCase();
  if (key === 'workhorse') return 'flash';
  if (key === 'bellcow') return 'star';
  if (key === 'targets' || key.includes('target')) return 'locate';
  if (key === 'positional-finish' || key === 'overall-finish') return 'ribbon';
  if (key.endsWith('-yards') || key.includes('yard')) return 'trending-up';
  if (key.endsWith('-td') || key.includes('touch')) return 'american-football';
  return 'medal';
}

/** Above this many awards, the horizontal strip gets a "View All" link that
 * opens the full vertical list — otherwise everything already fits in the
 * scroll and a link would be redundant chrome. */
const VIEW_ALL_THRESHOLD = 4;

function AwardDetailSheet({
  award,
  onClose,
}: {
  award: PlayerAward | null;
  onClose: () => void;
}) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tierColor = award ? awardTierColor(award.tier, isDark, colors.accentSoft) : colors.accentSoft;
  return (
    <SheetModal visible={award !== null} transparent animationType="fade" onRequestClose={onClose}>
      {/* Read-only card: the whole pop-up is one button that reads the award and closes on a double tap (no control inside to hide). */}
      <Pressable style={styles.sheetBackdrop} onPress={onClose} accessibilityRole="button" accessibilityHint="Closes this pop-up">
        <SwipeDismissCard style={styles.sheet} onDismiss={onClose}>
          {award ? (
            <>
              <View style={styles.sheetHeaderRow}>
                <View style={[styles.medal, { backgroundColor: `${tierColor}26` }]}>
                  <Ionicons name={awardIconName(award.family)} size={22} color={tierColor} />
                </View>
                <View style={styles.chipTextGroup}>
                  <AppText style={[styles.sheetTitle, { color: tierColor }]}>{award.title}</AppText>
                  {award.season ? <AppText style={styles.chipSeason}>{award.season}</AppText> : null}
                </View>
              </View>
              <AppText style={styles.sheetDescription}>{award.description}</AppText>
              {award.occurrence_count > 1 ? (
                <AppText style={styles.sheetMeta}>Earned {award.occurrence_count} times</AppText>
              ) : null}
            </>
          ) : null}
        </SwipeDismissCard>
      </Pressable>
    </SheetModal>
  );
}

function AwardChip({ award, onPress }: { award: PlayerAward; onPress: () => void }) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const tierColor = awardTierColor(award.tier, isDark, colors.accentSoft);
  return (
    <PressableScale style={[styles.chip, { borderLeftColor: tierColor }]} onPress={onPress}>
      <View style={[styles.medal, { backgroundColor: `${tierColor}26` }]}>
        <Ionicons name={awardIconName(award.family)} size={16} color={tierColor} />
      </View>
      <View style={styles.chipTextGroup}>
        <AppText style={[styles.chipLabel, { color: tierColor }]} numberOfLines={1}>
          {award.short_label}
          {award.occurrence_count > 1 ? ` ×${award.occurrence_count}` : ''}
        </AppText>
        {award.season ? <AppText style={styles.chipSeason}>{award.season}</AppText> : null}
      </View>
    </PressableScale>
  );
}

/**
 * Awards, redesigned as one compact card: a horizontal-scroll row of
 * achievement chips (icon, award, count when it recurs, season) instead of
 * the old large flex-wrap tile grid, plus a "View All" affordance once
 * there are more awards than comfortably fit in view. Same award data and
 * same tap-to-open detail sheet as before — no awards logic changed, only
 * how it's laid out.
 */
export default function AwardsStrip({ awards }: { awards: PlayerAward[] }) {
  const { colors, isDark } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [selectedAward, setSelectedAward] = useState<PlayerAward | null>(null);
  const [viewAllOpen, setViewAllOpen] = useState(false);
  if (awards.length === 0) return null;

  return (
    <GlassCard radius="md" padding="lg" style={styles.card}>
      <View style={styles.headerRow}>
        <View style={styles.headerTitleRow}>
          <Ionicons name="trophy-outline" size={15} color={colors.accent} style={styles.headerIcon} />
          <AppText style={styles.title}>Awards</AppText>
        </View>
        {awards.length > VIEW_ALL_THRESHOLD ? (
          <PressableScale onPress={() => setViewAllOpen(true)} hitSlop={8}>
            <View style={styles.viewAllRow}>
              <AppText style={styles.viewAllText}>View All</AppText>
              <Icon name="chevron-right" size="sm" color={colors.accent} />
            </View>
          </PressableScale>
        ) : null}
      </View>
      <ScrollView horizontal {...swipeLockProps} showsHorizontalScrollIndicator={false} contentContainerStyle={styles.scrollRow}>
        {awards.map((award) => (
          <AwardChip key={award.badge_id} award={award} onPress={() => setSelectedAward(award)} />
        ))}
      </ScrollView>

      <AwardDetailSheet award={selectedAward} onClose={() => setSelectedAward(null)} />

      <SheetModal visible={viewAllOpen} transparent animationType="fade" onRequestClose={() => setViewAllOpen(false)}>
        <TapOutside style={styles.sheetBackdrop} onPress={() => setViewAllOpen(false)}>
          <SwipeDismissCard style={styles.listSheet} onDismiss={() => setViewAllOpen(false)}>
            <View style={styles.listSheetHeaderRow}>
              <AppText style={styles.sheetTitle}>All Awards</AppText>
              <PressableScale onPress={() => setViewAllOpen(false)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Close all awards">
                <Icon name="close" size="lg" color={colors.textSecondary} />
              </PressableScale>
            </View>
            <SheetScrollView style={styles.listScroll}>
              {awards.map((award) => {
                const tierColor = awardTierColor(award.tier, isDark, colors.accentSoft);
                return (
                  <PressableScale
                    key={award.badge_id}
                    style={styles.listRow}
                    onPress={() => {
                      setViewAllOpen(false);
                      setSelectedAward(award);
                    }}
                  >
                    <View style={[styles.medal, { backgroundColor: `${tierColor}26` }]}>
                      <Ionicons name={awardIconName(award.family)} size={18} color={tierColor} />
                    </View>
                    <View style={styles.chipTextGroup}>
                      <AppText style={[styles.chipLabel, { color: tierColor }]}>
                        {award.short_label}
                        {award.occurrence_count > 1 ? ` ×${award.occurrence_count}` : ''}
                      </AppText>
                      {award.season ? <AppText style={styles.chipSeason}>{award.season}</AppText> : null}
                    </View>
                  </PressableScale>
                );
              })}
            </SheetScrollView>
          </SwipeDismissCard>
        </TapOutside>
      </SheetModal>
    </GlassCard>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    card: {
      marginTop: spacing.lg,
    },
    headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: spacing.sm },
    headerTitleRow: { flexDirection: 'row', alignItems: 'center' },
    headerIcon: { marginRight: spacing.xs },
    title: { fontSize: FS.bodyLg, fontWeight: '700', color: colors.textPrimary },
    viewAllRow: { flexDirection: 'row', alignItems: 'center', gap: 2 },
    viewAllText: { fontSize: FS.label, fontWeight: '700', color: colors.accent },
    scrollRow: { gap: spacing.sm, paddingRight: spacing.sm },
    chip: {
      borderWidth: 1,
      borderColor: colors.glassBorder,
      borderLeftWidth: 3,
      borderRadius: radii.sm,
      paddingHorizontal: spacing.sm,
      paddingVertical: spacing.xs,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: colors.glassInset,
      maxWidth: 190,
    },
    medal: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
    chipTextGroup: { flexShrink: 1 },
    chipLabel: { fontSize: FS.caption, fontWeight: '700', letterSpacing: 0.1 },
    chipSeason: { fontSize: FS.caption, color: colors.textTertiary, fontWeight: '600', marginTop: 1 },
    sheetBackdrop: { flex: 1, backgroundColor: scrim, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: colors.backgroundElevated,
      borderTopLeftRadius: radii.lg,
      borderTopRightRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
    },
    sheetHeaderRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, marginBottom: spacing.md },
    sheetTitle: { fontSize: FS.titleSm, fontWeight: '800', color: colors.textPrimary },
    sheetDescription: { fontSize: FS.body, color: colors.textSecondary, lineHeight: 22 },
    sheetMeta: { fontSize: FS.label, color: colors.textTertiary, marginTop: spacing.sm, fontWeight: '600' },
    listSheet: {
      backgroundColor: colors.backgroundElevated,
      borderTopLeftRadius: radii.lg,
      borderTopRightRadius: radii.lg,
      borderWidth: 1,
      borderColor: colors.border,
      padding: spacing.lg,
      maxHeight: '75%',
    },
    listSheetHeaderRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: spacing.md },
    listScroll: { flexGrow: 0 },
    listRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: colors.border,
    },
  });
}
