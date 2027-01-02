import React, { useMemo, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import AppText from './AppText';
import Icon from './Icon';
import { ListToolbar } from './ListControls';
import PressableScale from './PressableScale';
import { useThemeMode } from '../context/ThemeModeContext';
import { TERMS } from '../lib/terms';
import { singleValue, valuesFromSingles, type FilterGroup } from '../lib/filterSheet';
import { PROJECTED_EXPLAINER, PROSPECT_POSITION_FILTERS } from '../lib/prospectProfile';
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

const SHOW_GROUPS: FilterGroup[] = [SHOW_GROUP];

/**
 * The Prospects list controls (Module 8): the shared list toolbar with one search pill (name or school), the one position control, and
 * the round Filters button only for a viewer who can follow prospects (All / Following is its group; sort is the page's sort line above
 * the list). A one-line "What is the projected score?" opens the explainer.
 * Web twin: web-next/src/components/ProspectListControls.tsx.
 */
export default function ProspectListControls({
  search,
  onSearchChange,
  position,
  onPositionChange,
  show,
  onShowChange,
}: {
  search: string;
  onSearchChange: (next: string) => void;
  position: string;
  onPositionChange: (next: string) => void;
  /** 'all' or 'watchlist'. Omit both for a viewer who cannot follow (there is then no Filters button). */
  show?: 'all' | 'watchlist';
  onShowChange?: (next: 'all' | 'watchlist') => void;
}) {
  const { colors } = useThemeMode();
  const styles = useMemo(() => createStyles(colors), [colors]);
  const [explainerOpen, setExplainerOpen] = useState(false);
  const values = useMemo(() => valuesFromSingles(SHOW_GROUPS, { show: show ?? 'all' }), [show]);
  return (
    <View style={styles.panel} testID="prospect-controls">
      <ListToolbar
        search={{ value: search, onChange: onSearchChange, label: 'Search prospects by name or school' }}
        filters={
          onShowChange
            ? {
                title: 'Filter prospects',
                groups: SHOW_GROUPS,
                values,
                testID: 'prospect-filters',
                onApply: (next) => onShowChange(singleValue(SHOW_GROUP, next) === 'watchlist' ? 'watchlist' : 'all'),
              }
            : undefined
        }
        position={{ options: PROSPECT_POSITION_FILTERS.map((p) => ({ value: p, label: p })), active: position || 'All', onChange: onPositionChange }}
        testID="prospect-toolbar"
      />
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
    explainer: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm, padding: spacing.sm, borderRadius: radii.md, backgroundColor: colors.accentMuted },
    explainerText: { flex: 1, fontSize: FS.bodySm, color: colors.textSecondary },
    explainerToggle: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', minHeight: 44 },
    explainerToggleText: { fontSize: FS.caption, fontWeight: '700', color: colors.accentOnTint },
  });
}
