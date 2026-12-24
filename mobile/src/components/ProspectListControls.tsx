import React, { useMemo, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import AppText from './AppText';
import Icon from './Icon';
import PressableScale from './PressableScale';
import { Sheet } from './Sheet';
import { ViewTabs } from './PageControlRow';
import { useThemeMode } from '../context/ThemeModeContext';
import {
  PROJECTED_EXPLAINER,
  PROSPECT_POSITION_FILTERS,
  PROSPECT_SORT_OPTIONS,
  prospectSortLabel,
  type ProspectSortKey,
} from '../lib/prospectProfile';
import { radii, spacing, type ThemeColors, FS } from '../theme';

/**
 * The Prospects list controls: a search box (name or school), the position filter, a sort button that opens a sheet of
 * sort options, and a one-line explainer of the projected score that can be put away. Web twin: web-next/src/components/ProspectListControls.tsx.
 */
export default function ProspectListControls({
  search,
  onSearchChange,
  position,
  onPositionChange,
  sort,
  onSortChange,
}: {
  search: string;
  onSearchChange: (next: string) => void;
  position: string;
  onPositionChange: (next: string) => void;
  sort: ProspectSortKey;
  onSortChange: (next: ProspectSortKey) => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [sortOpen, setSortOpen] = useState(false);
  const [explainerOpen, setExplainerOpen] = useState(true);
  return (
    <View style={styles.panel} testID="prospect-controls">
      <View style={styles.search}>
        <Icon name="search" size="md" color={colors.textSecondary} />
        <TextInput
          value={search}
          onChangeText={onSearchChange}
          placeholder="Search name or school"
          placeholderTextColor={colors.textTertiary}
          accessibilityLabel="Search prospects by name or school"
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          clearButtonMode="while-editing"
          style={styles.input}
        />
      </View>
      <View style={styles.row}>
        <View style={styles.positions}>
          <ViewTabs label="Position" options={PROSPECT_POSITION_FILTERS} value={(position || 'All') as (typeof PROSPECT_POSITION_FILTERS)[number]} onChange={onPositionChange} />
        </View>
        <PressableScale style={styles.sortButton} onPress={() => setSortOpen(true)} accessibilityRole="button" accessibilityLabel={`Sort, ${prospectSortLabel(sort)}`} testID="prospect-sort-button">
          <Icon name="sort" size="sm" color={colors.textPrimary} />
          <AppText style={styles.sortText} numberOfLines={1}>{prospectSortLabel(sort)}</AppText>
          <Icon name="chevron-down" size="sm" color={colors.textTertiary} />
        </PressableScale>
      </View>
      {explainerOpen ? (
        <View style={styles.explainer} testID="prospect-explainer">
          <Icon name="info" size="md" color={colors.accent} />
          <AppText style={styles.explainerText}>{PROJECTED_EXPLAINER}</AppText>
          <PressableScale onPress={() => setExplainerOpen(false)} accessibilityRole="button" accessibilityLabel="Hide explanation" hitSlop={10}>
            <Icon name="close" size="sm" color={colors.textTertiary} />
          </PressableScale>
        </View>
      ) : (
        <PressableScale style={styles.explainerToggle} hitSlop={{ top: 6, bottom: 6 }} onPress={() => setExplainerOpen(true)} accessibilityRole="button">
          <Icon name="info" size="sm" color={colors.accent} />
          <AppText style={styles.explainerToggleText}>What is the projected score?</AppText>
        </PressableScale>
      )}
      <Sheet open={sortOpen} onClose={() => setSortOpen(false)} title="Sort prospects">
        <View style={styles.options} accessibilityRole="radiogroup">
          {PROSPECT_SORT_OPTIONS.map((option) => {
            const selected = option.value === sort;
            return (
              <PressableScale
                key={option.value}
                style={[styles.option, selected && styles.optionSelected]}
                onPress={() => {
                  onSortChange(option.value);
                  setSortOpen(false);
                }}
                accessibilityRole="radio"
                accessibilityState={{ checked: selected }}
              >
                <AppText style={[styles.optionText, selected && { color: colors.accent }]}>{option.label}</AppText>
                {selected ? <Icon name="check" size="md" color={colors.accent} /> : null}
              </PressableScale>
            );
          })}
        </View>
      </Sheet>
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    panel: { gap: spacing.sm, backgroundColor: colors.glass, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder, padding: spacing.sm },
    search: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radii.input, borderWidth: 1, borderColor: colors.glassInputBorder, backgroundColor: colors.glassInput },
    input: { flex: 1, minHeight: 44, fontSize: FS.body, color: colors.textPrimary },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    positions: { flex: 1, minWidth: 0 },
    sortButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, paddingHorizontal: spacing.sm, borderRadius: radii.pill, borderWidth: 1, borderColor: colors.cardBorder, backgroundColor: colors.background, flexShrink: 1 },
    sortText: { fontSize: FS.label, fontWeight: '700', color: colors.textPrimary, flexShrink: 1 },
    explainer: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.sm, borderRadius: radii.md, backgroundColor: colors.accentMuted },
    explainerText: { flex: 1, fontSize: FS.bodySm, color: colors.textSecondary },
    explainerToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 32 },
    explainerToggleText: { fontSize: FS.caption, fontWeight: '700', color: colors.accentOnTint },
    options: { gap: spacing.sm, paddingBottom: spacing.sm },
    option: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 48, paddingHorizontal: spacing.md, borderRadius: radii.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.glass },
    optionSelected: { borderColor: colors.accent },
    optionText: { fontSize: FS.body, fontWeight: '700', color: colors.textPrimary },
  });
}
