import React, { useMemo, useState } from 'react';
import { StyleSheet, TextInput, View } from 'react-native';

import AppText from './AppText';
import FilterSheet from './FilterSheet';
import Icon from './Icon';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { TERMS } from '../lib/terms';
import { singleValue, valuesFromSingles, type FilterGroup } from '../lib/filterSheet';
import {
  PROJECTED_EXPLAINER,
  PROSPECT_POSITION_FILTERS,
  PROSPECT_SORT_OPTIONS,
  type ProspectSortKey,
} from '../lib/prospectProfile';
import { radii, spacing, type ThemeColors, FS } from '../theme';

const SHOW_GROUP: FilterGroup = {
  id: 'show',
  label: 'Show',
  anyValue: 'all',
  options: [
    { value: 'all', label: 'All' },
    { value: 'watchlist', label: TERMS.followedProspects },
  ],
};

const PROSPECT_FILTER_GROUPS: FilterGroup[] = [
  { id: 'position', label: 'Position', anyValue: 'All', options: PROSPECT_POSITION_FILTERS.map((p) => ({ value: p, label: p === 'All' ? 'Any' : p })) },
  { id: 'sort', label: 'Sort by', anyValue: 'projected', options: PROSPECT_SORT_OPTIONS.map((o) => ({ value: o.value, label: o.label })) },
];

/**
 * The Prospects list controls: ONE row with the search box (name or school) and a Filters button (position and sort in its
 * sheet, the same FilterSheet as Players; All / Following is a third group there for Pro viewers, counted on the button), and a one-line "What is the projected score?" that opens the explainer.
 * Web twin: web-next/src/components/ProspectListControls.tsx.
 */
export default function ProspectListControls({
  search,
  onSearchChange,
  position,
  onPositionChange,
  sort,
  onSortChange,
  show,
  onShowChange,
}: {
  search: string;
  onSearchChange: (next: string) => void;
  position: string;
  onPositionChange: (next: string) => void;
  sort: ProspectSortKey;
  onSortChange: (next: ProspectSortKey) => void;
  /** 'all' or 'watchlist'. Omit both for a viewer who cannot follow (the group is then left out of the sheet). */
  show?: 'all' | 'watchlist';
  onShowChange?: (next: 'all' | 'watchlist') => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [explainerOpen, setExplainerOpen] = useState(false);
  const canShow = show !== undefined && onShowChange !== undefined;
  const groups = useMemo(() => (canShow ? [...PROSPECT_FILTER_GROUPS, SHOW_GROUP] : PROSPECT_FILTER_GROUPS), [canShow]);
  const values = useMemo(() => valuesFromSingles(groups, { position: position || 'All', sort, ...(canShow ? { show } : {}) }), [groups, position, sort, canShow, show]);
  return (
    <View style={styles.panel} testID="prospect-controls">
      <View style={styles.row}>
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
        <FilterSheet
          title="Filter prospects"
          groups={groups}
          values={values}
          showChips={false}
          testID="prospect-filters"
          onApply={(next) => {
            onPositionChange(singleValue(PROSPECT_FILTER_GROUPS[0], next));
            onSortChange(singleValue(PROSPECT_FILTER_GROUPS[1], next) as ProspectSortKey);
            if (canShow) onShowChange(singleValue(SHOW_GROUP, next) === 'watchlist' ? 'watchlist' : 'all');
          }}
        />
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
    </View>
  );
}

function createStyles(colors: ThemeColors) {
  return StyleSheet.create({
    panel: { gap: spacing.sm, backgroundColor: colors.glass, borderRadius: radii.md, borderWidth: StyleSheet.hairlineWidth * 1.5, borderColor: colors.glassBorder, padding: spacing.sm },
    search: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radii.input, borderWidth: 1, borderColor: colors.glassInputBorder, backgroundColor: colors.glassInput },
    input: { flex: 1, minHeight: 44, fontSize: FS.body, color: colors.textPrimary },
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
    explainer: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.sm, borderRadius: radii.md, backgroundColor: colors.accentMuted },
    explainerText: { flex: 1, fontSize: FS.bodySm, color: colors.textSecondary },
    explainerToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 44 },
    explainerToggleText: { fontSize: FS.caption, fontWeight: '700', color: colors.accentOnTint },
  });
}
